// PDF, picture, text and backup files.

import {
  appendBezierCurve, clip, closePath, concatTransformationMatrix, endPath, fill, lineTo, moveTo, PDFDocument, popGraphicsState,
  pushGraphicsState, rgb, setCharacterSqueeze, setDashPattern, setFillingColor, setGraphicsState, setLineCap, setLineJoin, setLineWidth,
  setStrokingColor, StandardFonts, stroke, beginText, endText, setFontAndSize, setTextMatrix, showText, drawObject,
} from "pdf-lib";
import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { Atlas } from "./atlas.js";
import { Doc } from "./doc.js";
import { loadElements, saveElements } from "./elements.js";
import { empty, merged } from "./tasks.js";
import { placeIn, shapeOf, traceFigure } from "./figures.js";
import { grow, uid } from "./geometry.js";
import { opacityOf, round, trace } from "./ink.js";
import { preparePdfPicture } from "./pdf.js";
import { drawScene, fontOf, linesOf, loadImages, ruling, spacing, CHECK, wordsOf } from "./render.js";
import { filesOf, store } from "./store.js";

// PDF ------------------------------------------------------------------------------

/** Takes the drawing calls of a canvas path and writes them as PDF operators. */
class PdfPath {
  constructor() {
    this.ops = [];
    this.at = null;
  }

  moveTo(x, y) {
    this.ops.push(moveTo(x, y));
    this.at = [x, y];
  }

  lineTo(x, y) {
    this.ops.push(this.at ? lineTo(x, y) : moveTo(x, y));
    this.at = [x, y];
  }

  quadraticCurveTo(cx, cy, x, y) {
    const [ax, ay] = this.at;
    this.ops.push(appendBezierCurve(ax + ((cx - ax) * 2) / 3, ay + ((cy - ay) * 2) / 3, x + ((cx - x) * 2) / 3, y + ((cy - y) * 2) / 3, x, y));
    this.at = [x, y];
  }

  bezierCurveTo(...p) {
    this.ops.push(appendBezierCurve(...p));
    this.at = p.slice(-2);
  }

  arc(x, y, r, from, to) {
    this.ellipse(x, y, r, r, 0, from, to);
  }

  ellipse(x, y, rx, ry, _rotation, from, to) {
    const parts = Math.max(1, Math.ceil(Math.abs(to - from) / (Math.PI / 2) - 1e-9)), step = (to - from) / parts;
    const k = (4 / 3) * Math.tan(step / 4);
    this.lineTo(x + rx * Math.cos(from), y + ry * Math.sin(from));
    for (let i = 0; i < parts; i++) {
      const a = from + i * step, b = a + step;
      const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
      this.ops.push(appendBezierCurve(
        x + rx * (ca - k * sa), y + ry * (sa + k * ca), x + rx * (cb + k * sb), y + ry * (sb - k * cb), x + rx * cb, y + ry * sb,
      ));
      this.at = [x + rx * cb, y + ry * sb];
    }
  }

  rect(x, y, w, h) {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }

  closePath() {
    this.ops.push(closePath());
  }
}

const ruler = document.createElement("canvas").getContext("2d");
const widthOf = (item) => { ruler.font = fontOf({ ...item, b: item.b || item.t === "title" }); return ruler.measureText(item.text).width; };
const colorOf = (hex) => rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

/** The opposite of a matrix [a, b, c, d, e, f]. */
function inverse([a, b, c, d, e, f]) {
  const n = a * d - b * c;
  return [d / n, -b / n, -c / n, a / n, (c * f - d * e) / n, (b * e - a * f) / n];
}

/** A PDF that holds only some pages of another one. */
export async function extractPages(bytes, numbers) {
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }), pdf = await PDFDocument.create();
  for (const page of await pdf.copyPages(source, numbers)) pdf.addPage(page);
  return pdf.save();
}

/** Maps page coordinates (from the top left, as displayed) to those of a PDF page. */
export function pageMatrix(angle, { x, y, width, height }) {
  switch (((angle % 360) + 360) % 360) {
    case 90: return [0, 1, 1, 0, x, y];
    case 180: return [-1, 0, 0, 1, x + width, y];
    case 270: return [0, -1, -1, 0, x + width, y + height];
    default: return [1, 0, 0, -1, x, y + height];
  }
}

class PdfPainter {
  constructor(pdf) {
    this.pdf = pdf;
    this.images = new Map();
    this.sources = new Map();
  }

  async page(page, matrix, all, revealed = new Set()) {
    // Covers lie on top; lifted ones and the frames of versions are not part of the result
    const items = [...all.filter((i) => i.t !== "tape" && i.t !== "alt"), ...all.filter((i) => i.t === "tape" && !revealed.has(i.id))];
    this.font ??= await this.pdf.embedFont(StandardFonts.Helvetica);
    this.bold ??= await this.pdf.embedFont(StandardFonts.HelveticaBold);
    this.mono ??= await this.pdf.embedFont(StandardFonts.Courier);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    this.look = new Map();
    for (const item of items) await this.item(page, item);
    page.pushOperators(popGraphicsState());
  }

  /** Transparency and mixing are looks that a page has to define by name. */
  transparency(page, opacity, blend = "Normal") {
    const key = `${opacity}${blend}`;
    if (!this.look.has(key)) {
      this.look.set(key, page.node.newExtGState("Look", this.pdf.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity, BM: blend })));
    }
    return setGraphicsState(this.look.get(key));
  }

  async item(page, item) {
    const ops = [pushGraphicsState()];
    if (item.t === "pen") {
      const path = new PdfPath();
      trace(item, path);
      if (opacityOf(item) < 1) ops.push(this.transparency(page, opacityOf(item)));
      ops.push(setFillingColor(colorOf(item.c)), ...path.ops, fill());
    } else if (item.t === "clip") {
      ops.push(...(await this.clip(page, item)));
    } else if (item.t === "tape") {
      const path = new PdfPath();
      trace(item, path);
      ops.push(setStrokingColor(colorOf(item.c)), setLineWidth(item.w), setLineCap(item.b ? 0 : 1), setLineJoin(1), ...path.ops, stroke());
    } else if (item.t === "fig") {
      ops.push(...(await this.figure(page, item)));
    } else if (item.t === "title") {
      ops.push(...(await this.text(page, { ...item, t: "text", b: true, x: item.x + (item.w - widthOf(item)) / 2, w: widthOf(item) + 4 })));
    } else if (item.t === "marker" || item.t === "shape") {
      const path = new PdfPath(), width = item.w0 ?? item.w;
      trace(item, path);
      if (item.f) {
        ops.push(pushGraphicsState(), this.transparency(page, 0.35), setFillingColor(colorOf(item.f)), ...path.ops, fill(), popGraphicsState());
      }
      if (item.t === "marker") ops.push(this.transparency(page, 0.5, "Multiply"));
      if (item.d) ops.push(setDashPattern([width * 3, width * 2.6], 0));
      ops.push(setStrokingColor(colorOf(item.c)), setLineWidth(width), setLineCap(item.t === "marker" ? 0 : 1), setLineJoin(1), ...path.ops, stroke());
    } else if (item.t === "mark") {
      const path = new PdfPath(), r = item.w / 2 - 1, [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
      path.ellipse(cx, cy, r, r, 0, 0, Math.PI * 2);
      ops.push(setFillingColor(colorOf(item.c)), ...path.ops, fill());
      if (item.k === "do") { const tick = new PdfPath(); CHECK.forEach(([u, v]) => tick.lineTo(cx + u, cy + v)); ops.push(setStrokingColor(rgb(1, 1, 1)), setLineWidth(2.6), setLineCap(1), setLineJoin(1), ...tick.ops, stroke()); }
      else { const text = item.k === "ask" ? "?" : "!"; ops.push(...(await this.text(page, { t: "text", text, size: 15, b: true, c: "#ffffff", x: cx - widthOf({ text, size: 15, b: true }) / 2, y: cy - 10, w: 30 }))); }
    } else if (item.t === "fold") {
      // Everything is open in a PDF, so there is nothing to tap
    } else if (item.t === "box") {
      const path = new PdfPath(), bar = new PdfPath(), gap = item.k === "gap";
      path.rect(item.x, item.y, item.w, item.h);
      bar.rect(item.x - 0.6, item.y - 0.6, 4, item.h + 1.2);
      ops.push(setStrokingColor(colorOf(item.c)), setFillingColor(colorOf(item.c)), setLineWidth(1.2), ...(gap ? [setDashPattern([6, 4], 0)] : []), ...path.ops, stroke(), ...(gap ? [] : [...bar.ops, fill()]));
      for (const { text, x, y, size, b } of wordsOf(item)) ops.push(...(await this.text(page, { t: "text", text, size, b, c: item.c, x, y: y - size * 0.15, w: 400 })));
    } else if (item.t === "note" || item.t === "text") {
      if (item.t === "note") {
        const path = new PdfPath();
        path.rect(item.x, item.y, item.w, item.h);
        ops.push(setFillingColor(colorOf(item.f)), ...path.ops, fill());
      }
      ops.push(...(await this.text(page, item)));
    } else if (item.t === "image" || item.t === "pdf" || item.t === "plot") {
      ops.push(...(await this.picture(page, item, item.t === "image" ? item.file : await this.card(item))));
    }
    page.pushOperators(...ops, popGraphicsState());
  }

  async figure(page, item) {
    const f = shapeOf(item), path = new PdfPath();
    if (!f) return [];
    trace(item, path);
    const ops = [setStrokingColor(colorOf(item.c)), setFillingColor(colorOf(item.c)), setLineWidth(item.w0 * (f.k || 1)), setLineCap(1), setLineJoin(1), ...(f.parts ? [] : [...path.ops, f.f ? fill() : stroke()])];
    const at = placeIn(item, f), words = (f.t || []).map(([text, x, y, size, align, b, c, mono]) => ({ text, place: at(x, y), size: size * at.scale, align: item.r || item.m ? "center" : align, b, c, mono }));
    for (const [c, width, d, filled, strength = 1] of f.parts || []) {
      const part = new PdfPath();
      traceFigure(item, d, part);
      ops.push(setStrokingColor(colorOf(c || item.c)), setFillingColor(colorOf(c || item.c)), setLineWidth(width * at.scale), ...(strength < 1 ? [pushGraphicsState(), this.transparency(page, strength)] : []), ...part.ops, filled ? fill() : stroke(), ...(strength < 1 ? [popGraphicsState()] : []));
    }
    if (item.cap) words.push(item.w >= item.h ? { text: item.cap, place: [item.x + item.w / 2, item.y - 9], size: 13, align: "center" } : { text: item.cap, place: [item.x + item.w + 4, item.y + item.h / 2], size: 13, align: "left" });
    for (const { text, place: [x, y], size, align, b, c, mono } of words) {
      const w = widthOf({ text, size, b, mono });
      ops.push(...(await this.text(page, { t: "text", text, size, b, mono, c: c || item.c, x: align === "center" ? x - w / 2 : align === "right" ? x - w : x, y: y - size * 0.6, w: w + 4 })));
    }
    return ops;
  }

  async text(page, item) {
    const pad = item.t === "note" ? 10 : 0, ops = [], lines = linesOf(item), font = item.mono ? this.mono : item.b ? this.bold : this.font;
    const measure = document.createElement("canvas").getContext("2d");
    measure.font = fontOf(item);
    const name = page.node.newFontDictionary("Text", font.ref);
    for (const [i, line] of lines.entries()) {
      if (!line) continue;
      const x = item.x + pad, start = item.y + pad + i * spacing(item) + (spacing(item) - item.size) * 0.44, y = start + 0.905 * item.size;
      const wanted = measure.measureText(line).width;
      let encoded;
      try {
        encoded = font.encodeText(line);
      } catch {
        // Letters outside of Western Europe: the line goes in as a sharp picture
        ops.push(...(await this.textPicture(page, line, item, x, start - 0.14 * item.size, wanted)));
        continue;
      }
      const squeeze = (wanted / font.widthOfTextAtSize(line, item.size)) * 100;
      ops.push(
        beginText(), setFillingColor(colorOf(item.c)), setFontAndSize(name, item.size), setCharacterSqueeze(squeeze),
        setTextMatrix(1, 0, 0, -1, x, y), showText(encoded), endText(),
      );
    }
    return ops;
  }

  async textPicture(page, line, item, x, y, width) {
    const zoom = 4, canvas = document.createElement("canvas");
    canvas.width = Math.ceil((width + 2) * zoom);
    canvas.height = Math.ceil(item.size * 1.5 * zoom);
    const ctx = canvas.getContext("2d");
    ctx.scale(zoom, zoom);
    ctx.font = fontOf(item);
    ctx.fillStyle = item.c;
    ctx.textBaseline = "top";
    ctx.fillText(line, 0, item.size * 0.14);
    const image = await this.pdf.embedPng(canvas.toDataURL("image/png"));
    return this.place(page, image, x, y, canvas.width / zoom, canvas.height / zoom);
  }

  place(page, image, x, y, w, h) {
    const name = page.node.newXObject("Picture", image.ref);
    return [pushGraphicsState(), concatTransformationMatrix(w, 0, 0, -h, x, y + h), drawObject(name), popGraphicsState()];
  }

  async picture(page, item, file) {
    if (!file) return [];
    const key = item.crop ? `${file}:${Object.values(item.crop)}` : file;
    let image = this.images.get(key);
    if (!image) {
      let blob = file instanceof Blob ? file : (await store.file(file))?.blob;
      if (!blob) return [];
      if (item.crop) blob = await cutImage(blob, item.crop);
      const bytes = await blob.arrayBuffer();
      image = blob.type === "image/jpeg" ? await this.pdf.embedJpg(bytes) : await this.pdf.embedPng(bytes);
      this.images.set(key, image);
    }
    return this.place(page, image, item.x, item.y, item.w, item.h);
  }

  /** A piece of another PDF stays text and lines, it does not become a picture. */
  async clip(page, item) {
    if (!this.sources.has(item.file)) {
      const entry = await store.file(item.file);
      if (!entry) return [];
      this.sources.set(item.file, await PDFDocument.load(await entry.blob.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false }));
    }
    const source = this.sources.get(item.file).getPage(item.page), box = source.getCropBox();
    const key = `${item.file}:${item.page}`;
    if (!this.images.has(key)) {
      const bounds = { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height };
      this.images.set(key, await this.pdf.embedPage(source, bounds, [1, 0, 0, 1, 0, 0]));
    }
    const turned = source.getRotation().angle % 180 !== 0;
    const crop = item.crop || { x: 0, y: 0, w: turned ? box.height : box.width, h: turned ? box.width : box.height };
    const name = page.node.newXObject("Piece", this.images.get(key).ref), frame = new PdfPath();
    frame.rect(item.x, item.y, item.w, item.h);
    const [sx, sy] = [item.w / crop.w, item.h / crop.h];
    return [
      pushGraphicsState(), ...frame.ops, clip(), endPath(),
      concatTransformationMatrix(sx, 0, 0, sy, item.x - crop.x * sx, item.y - crop.y * sy),
      concatTransformationMatrix(...inverse(pageMatrix(source.getRotation().angle, box))), drawObject(name), popGraphicsState(),
      setStrokingColor(colorOf("#d5d8dd")), setLineWidth(0.7), ...frame.ops, stroke(),
    ];
  }

  /** A document on a board, as it looks there. */
  async card(item) {
    const scale = Math.min(3, 2400 / item.w), doc = item.t === "pdf" ? this.linked?.(item.doc) : null;
    const page = item.t === "pdf" ? doc?.pages[item.page] : null;
    if (page?.pdf) await preparePdfPicture(page.pdf, item.w * scale);
    if (page) await loadImages(doc.itemsOn(page.id));
    const only = { isBoard: true, items: [item], atlas: new Atlas().follow([item]) };
    return canvasBlob(paint(only, item, scale, { linked: this.linked, grid: false }), "image/jpeg");
  }
}

function paint(doc, box, scale, env) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.w * scale));
  canvas.height = Math.max(1, Math.round(box.h * scale));
  drawScene(canvas.getContext("2d"), doc, { scale, x: -box.x * scale, y: -box.y * scale }, canvas.width, canvas.height, env);
  return canvas;
}

const canvasBlob = (canvas, type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.92));

function rulings(page) {
  const path = new PdfPath(), { lines, dots } = ruling(page);
  for (const [ax, ay, bx, by] of lines) { path.moveTo(ax, ay); path.lineTo(bx, by); }
  // A line of length zero with round ends is a dot
  if (dots) for (let y = dots; y < page.h; y += dots) for (let x = dots; x < page.w; x += dots) { path.moveTo(x, y); path.lineTo(x, y); }
  return path.ops;
}

async function cutImage(blob, { x, y, w, h }) {
  const bitmap = await createImageBitmap(blob, x, y, w, h), canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  return canvasBlob(canvas, blob.type);
}

/** A PDF that every program can show. Pages of imported PDFs keep their text and links. */
export async function toPdf(doc, linked, progress) {
  const pdf = await PDFDocument.create(), painter = new PdfPainter(pdf);
  painter.linked = linked;
  pdf.setTitle(doc.meta.title);
  pdf.setProducer("Notepad+++");
  if (doc.isBoard) {
    const box = grow(doc.extent() || { x: 0, y: 0, w: 400, h: 300 }, 30);
    const scale = Math.min(1, 14000 / Math.max(box.w, box.h));
    const page = pdf.addPage([box.w * scale, box.h * scale]);
    await painter.page(page, [scale, 0, 0, -scale, -box.x * scale, (box.y + box.h) * scale], doc.items, doc.revealed);
    return pdf.save();
  }
  const sources = new Map();

  for (const [index, page] of doc.pages.entries()) {
    progress?.(index + 1, doc.pages.length);
    const items = doc.itemsOn(page.id);
    let target;
    if (page.pdf) {
      const { file } = page.pdf;
      if (!sources.has(file)) {
        const entry = await store.file(file);
        if (!entry) throw new Error("A PDF file that belongs to this document is missing.");
        const source = await PDFDocument.load(await entry.blob.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false });
        // Copied together, so that fonts and pictures shared by pages are stored once
        const wanted = [...new Set(doc.pages.filter((p) => p.pdf?.file === file).map((p) => p.pdf.page))];
        const copies = await pdf.copyPages(source, wanted);
        sources.set(file, { source, copies: new Map(wanted.map((n, i) => [n, copies[i]])), used: new Set() });
      }
      const entry = sources.get(file), number = page.pdf.page;
      const copy = entry.used.has(number) ? (await pdf.copyPages(entry.source, [number]))[0] : entry.copies.get(number);
      entry.used.add(number);
      target = pdf.addPage(copy);
      await painter.page(target, pageMatrix(target.getRotation().angle, target.getCropBox()), items, doc.revealed);
    } else {
      const waiting = index === doc.pages.length - 1 && !items.length && doc.pages.length > 1 && doc.meta.kind === "notebook";
      if (waiting) continue; // the empty page that waits at the end of a notebook
      target = pdf.addPage([page.w, page.h]);
      const matrix = [1, 0, 0, -1, 0, page.h], lines = rulings(page);
      if (lines.length) {
        target.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix), setStrokingColor(colorOf("#ccd9e6")), setLineWidth(page.paper === "dots" ? 1.4 : 0.7), setLineCap(1), ...lines, stroke(), popGraphicsState());
      }
      await painter.page(target, matrix, items, doc.revealed);
    }
  }
  return pdf.save();
}

/** Picture of one page or of the whole board. */
export async function toPicture(doc, pageId, linked) {
  const page = doc.pages.find((p) => p.id === pageId);
  await loadImages(doc.itemsOn(pageId));
  for (const piece of doc.itemsOn(pageId).filter((i) => i.t === "clip")) await preparePdfPicture(piece, piece.w * 2);
  if (page) {
    const scale = Math.min(3, 4000 / Math.max(page.w, page.h));
    if (page.pdf) await preparePdfPicture(page.pdf, page.w * scale);
    return canvasBlob(paint(doc, doc.rects.get(page.id), scale, { linked }), "image/png");
  }
  const box = grow(doc.extent() || { x: 0, y: 0, w: 400, h: 300 }, 30);
  for (const card of doc.items.filter((i) => i.t === "pdf")) {
    const target = linked(card.doc), shownPage = target?.pages?.[card.page];
    if (shownPage?.pdf) await preparePdfPicture(shownPage.pdf, 1500);
  }
  const scale = Math.min(2, 8000 / Math.max(box.w, box.h), Math.sqrt(36e6 / (box.w * box.h)));
  return canvasBlob(paint(doc, box, scale, { linked, grid: false }), "image/png");
}

/** Part of a page as a picture that is stored and can be put somewhere else. */
export async function pictureOf(doc, page, crop) {
  await loadImages(doc.itemsOn(page.id));
  const rect = doc.rects.get(page.id), scale = Math.min(3, 3000 / Math.max(crop.w, crop.h));
  const blob = await canvasBlob(paint(doc, { x: rect.x + crop.x, y: rect.y + crop.y, w: crop.w, h: crop.h }, scale, {}), "image/png");
  return { id: uid(), t: "image", file: await store.addFile(blob, "Snippet"), x: 0, y: 0, w: crop.w, h: crop.h };
}

// Import ---------------------------------------------------------------------------------

/** Photos get a sensible size and the right way up. */
export async function importImage(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const stored = await canvasBlob(canvas, blob.type === "image/jpeg" ? "image/jpeg" : "image/png");
  const shownAt = Math.min(1, 380 / Math.max(canvas.width, canvas.height));
  return {
    id: uid(), t: "image", file: await store.addFile(stored, blob.name || ""), x: 0, y: 0,
    w: Math.round(canvas.width * shownAt), h: Math.round(canvas.height * shownAt),
  };
}

// Backup ----------------------------------------------------------------------------------

const BACKUP = "notepad+++ tablet backup";

const compact = (key, value) => (value instanceof Float32Array ? Array.from(value, round) : value);

/** Write everything into one zip file, piece by piece, so that memory is no limit. */
export async function writeBackup(writer, progress) {
  let failed;
  const zip = new Zip((error, chunk) => { if (error) failed = error; else writer.write(chunk); });
  const add = (name, bytes, compress) => {
    const entry = compress ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
    zip.add(entry);
    entry.push(bytes, true);
    if (failed) throw failed;
  };
  const docs = await store.docs(), files = new Map();
  add("backup.json", strToU8(JSON.stringify({ type: BACKUP, version: 1, folders: JSON.parse(localStorage.getItem("settings") || "{}").folders || [] })), true);
  for (const [i, meta] of docs.entries()) {
    progress?.(i + 1, docs.length);
    const content = await store.content(meta.id);
    if (!content) continue;
    add(`documents/${meta.id}.json`, strToU8(JSON.stringify({ meta, content }, compact)), true);
    for (const file of filesOf(content)) files.set(file, "");
  }
  for (const place of ["elements", "pins", "cards"]) for (const file of filesOf((await store.content(place)) || { pages: [], items: [] })) files.set(file, "");
  for (const id of files.keys()) {
    const entry = await store.file(id);
    if (!entry) continue;
    add(`files/${id}`, new Uint8Array(await entry.blob.arrayBuffer()), false);
    files.set(id, { name: entry.name, type: entry.blob.type });
  }
  const elements = await store.content("elements");
  if (elements) add("elements.json", strToU8(JSON.stringify(elements, compact)), true);
  const pins = await store.content("pins");
  if (pins?.list?.length) add("pins.json", strToU8(JSON.stringify({ list: pins.list }, compact)), true);
  const cards = await store.content("cards");
  if (cards?.list?.length) add("cards.json", strToU8(JSON.stringify({ list: cards.list, learn: JSON.parse(localStorage.getItem("settings") || "{}").learn || {} }, compact)), true);
  const todo = await store.content("todo");
  if (todo) add("todo.json", strToU8(JSON.stringify({ days: todo.days, weekly: todo.weekly }, compact)), true);
  add("files.json", strToU8(JSON.stringify(Object.fromEntries(files))), true);
  zip.end();
  if (failed) throw failed;
}

/** Bring back documents. What is on the tablet stays; the newer of two versions wins. */
export async function readBackup(blob) {
  let parts;
  try {
    parts = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  } catch {
    throw new Error("This file is damaged or not a backup.");
  }
  const json = (name) => JSON.parse(strFromU8(parts[name]));
  if (!parts["backup.json"] || json("backup.json").type !== BACKUP) throw new Error("This is not a backup of the tablet app.");
  const files = parts["files.json"] ? json("files.json") : {}, present = new Map((await store.docs()).map((d) => [d.id, d]));
  for (const [id, { name, type }] of Object.entries(files)) {
    if (parts[`files/${id}`]) await store.addFile(new Blob([parts[`files/${id}`]], { type }), name, id);
  }
  if (parts["elements.json"]) {
    const mine = await loadElements(), known = new Set(mine.map((e) => e.id));
    await saveElements([...mine, ...json("elements.json").list.filter((e) => !known.has(e.id))]);
  }
  let learn = null;
  if (parts["cards.json"]) {
    const mine = (await store.content("cards"))?.list || [], known = new Set(mine.map((c) => c.id)), more = json("cards.json"), list = [...mine, ...more.list.filter((c) => !known.has(c.id))];
    await store.saveContent("cards", { pages: [], items: list.flatMap((c) => [...c.ask.items, ...c.answer.items]), list });
    learn = more.learn;
  }
  if (parts["pins.json"]) {
    const mine = (await store.content("pins"))?.list || [], known = new Set(mine.map((p) => p.id)), list = [...mine, ...json("pins.json").list.filter((p) => !known.has(p.id))];
    await store.saveContent("pins", { pages: [], items: list.flatMap((p) => p.items), list });
  }
  if (parts["todo.json"]) await store.saveContent("todo", { pages: [], items: [], ...merged((await store.content("todo")) || empty(), json("todo.json")) });
  let count = 0;
  for (const name of Object.keys(parts).filter((n) => n.startsWith("documents/"))) {
    const { meta, content } = json(name);
    if (!meta?.id || !Array.isArray(content?.pages) || !Array.isArray(content?.items)) continue;
    const doc = new Doc(meta, content); // throws if the content makes no sense
    if ((present.get(meta.id)?.modified ?? -1) >= meta.modified && !present.get(meta.id).deleted) continue;
    await store.save({ ...meta, text: doc.searchText() }, doc.content);
    count++;
  }
  return { count, folders: json("backup.json").folders || [], learn };
}

