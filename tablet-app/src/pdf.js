// PDF pages as pictures, rendered by pdf.js and kept as long as there is room.
//
// A reference is { file, page, crop }: `crop` is a part of the page in points, or
// missing for the whole page. Parts are rendered on their own, so they are sharp. The pages are
// drawn by a thread of its own, see pdfpaint.js. `night` is a page in white on black.

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { store } from "./store.js";

pdfjs.GlobalWorkerOptions.workerSrc = "pdf.worker.mjs";
const OPTIONS = { cMapUrl: "cmaps/", cMapPacked: true, standardFontDataUrl: "standard_fonts/", isEvalSupported: false };
const WIDTHS = [180, 420, 900, 1500, 2200];
const MAX_PIXELS = 48e6, MAX_WAITING = 40;

const documents = new Map();
const borrowed = new Map(); // PDFs that are only looked at and not stored: id -> blob
const pictures = new Map(); // key -> canvas, oldest first
const queue = new Map(), later = new Map(); // what one is looking at, and coarse pictures of the pages around
const listeners = new Set();
let busy = false;

export const SHARPEST = WIDTHS[WIDTHS.length - 1];
export const onPdfPicture = (listener) => (listeners.add(listener), () => listeners.delete(listener));

/** Look at a PDF without storing it. Call the result to forget it again. */
export function borrowPdf(id, blob) {
  borrowed.set(id, blob);
  return () => {
    borrowed.delete(id);
    documents.get(id)?.then((pdf) => pdf.destroy(), () => {});
    documents.delete(id);
    for (const key of [...pictures.keys()]) if (key.startsWith(`${id}:`)) pictures.delete(key);
    for (const list of [queue, later]) for (const key of [...list.keys()]) if (key.startsWith(`${id}:`)) list.delete(key);
  };
}

export function openPdf(file) {
  if (!documents.has(file)) {
    const loading = (async () => {
      const blob = borrowed.get(file) || (await store.file(file))?.blob;
      if (!blob) throw new Error("The PDF file is missing.");
      return pdfjs.getDocument({ data: await blob.arrayBuffer(), ...OPTIONS }).promise;
    })();
    loading.catch(() => documents.delete(file));
    documents.set(file, loading);
    // Those that were not used for long are closed, a while later so that nobody is still reading
    while (documents.size > 6) {
      const [[old, first]] = documents;
      documents.delete(old);
      setTimeout(() => first.then((pdf) => pdf.destroy(), () => {}), 30000);
    }
  } else {
    const known = documents.get(file);
    documents.delete(file);
    documents.set(file, known);
  }
  return documents.get(file);
}

/** Page sizes of a PDF that is about to be imported. Asks for a password if needed. */
export async function inspectPdf(bytes, askPassword) {
  let locked = false;
  const task = pdfjs.getDocument({ data: bytes.slice(0), ...OPTIONS });
  task.onPassword = async (answer, reason) => {
    locked = true;
    const password = await askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    if (password === null) task.destroy();
    else answer(password);
  };
  const pdf = await task.promise;
  try {
    // Later the file is opened again without anyone there to type the password
    if (locked) throw new Error("Password protected PDFs cannot be imported. Save a copy without a password first.");
    const night = await isHandwritten(pdf).catch(() => false);
    return await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => {
      const { width, height } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
      return { w: width, h: height, night };
    }));
  } finally {
    await pdf.destroy();
  }
}

/** The thread that draws. Without it, or if it does not answer, pages are drawn here. */
const painter = {
  worker: undefined, waiting: new Map(), next: 0, answered: false,
  start() {
    if (this.worker !== undefined) return this.worker;
    try {
      if (typeof OffscreenCanvas !== "function" || !new OffscreenCanvas(1, 1).getContext("2d")) throw new Error("no OffscreenCanvas");
      this.worker = new Worker("pdfpaint.js", { type: "module" });
      this.worker.onmessage = ({ data }) => {
        if (data.picture) this.answered = true;
        else if (data.error && !this.answered) return this.stop(); // it does not work on this tablet
        this.waiting.get(data.id)?.(data);
        this.waiting.delete(data.id);
      };
      this.worker.onerror = (e) => { e.preventDefault?.(); this.stop(); };
    } catch { this.worker = null; }
    return this.worker;
  },
  stop() {
    this.worker?.terminate();
    this.worker = null;
    this.waiting.forEach((done) => done({ dom: true }));
    this.waiting.clear();
  },
  /** Resolves to a picture, or null if the page has to be drawn here. */
  async paint(ref, width, night) {
    if (!this.start()) return null;
    const blob = borrowed.get(ref.file) || (await store.file(ref.file))?.blob;
    if (!blob || !this.worker) return null;
    const id = ++this.next, { file, page, crop } = ref;
    // The first answer tells whether it works on this tablet at all
    const timer = setTimeout(() => { if (!this.answered) this.stop(); }, 6000);
    const { picture } = await new Promise((resolve) => { this.waiting.set(id, resolve); this.worker.postMessage({ id, file, blob, page, crop, width, night }); });
    clearTimeout(timer);
    return picture || null;
  },
};

function remember(key, canvas) {
  pictures.delete(key);
  pictures.set(key, canvas);
  let pixels = 0;
  for (const c of pictures.values()) pixels += c.width * c.height;
  for (const [old, c] of pictures) {
    if (pixels <= MAX_PIXELS || old === key) break;
    pixels -= c.width * c.height;
    pictures.delete(old);
    c.close?.();
  }
}

const cropKey = (crop) => (crop ? [crop.x, crop.y, crop.w, crop.h].map(Math.round).join("_") : "");
const keyOf = ({ file, page, crop }, width, night) => `${file}:${page}:${cropKey(crop)}:${width}${night ? "n" : ""}`;
const step = (width) => WIDTHS.find((w) => w >= width * 0.95) || SHARPEST;

let passing = false, skipped = false;
/** While pages only fly by, none are ordered. Returns whether one was missing in the meantime. */
export function flyBy(on) {
  const missed = skipped;
  passing = on;
  if (!on) skipped = false;
  return missed;
}

/** The best picture there is right now; a sharper one is ordered if necessary. With `spare`, when nothing else is to be done. */
export function pdfPicture(ref, width, night = false, spare = false) {
  const wanted = step(width), key = keyOf(ref, wanted, night), exact = pictures.get(key);
  if (exact) {
    remember(key, exact);
    return exact;
  }
  if (passing) skipped = true;
  else if (spare) { if (!sharper(ref, wanted, night)) { later.set(key, { ref, width: wanted, night }); work(); } }
  else { queue.set(key, { ref, width: wanted, night }); later.delete(key); work(); }
  for (const w of [...WIDTHS].reverse()) {
    const other = pictures.get(keyOf(ref, w, night));
    if (other) return other;
  }
  return null;
}

const sharper = (ref, width, night) => WIDTHS.some((w) => w > width && pictures.has(keyOf(ref, w, night)));

/** Whether pdfPicture() would give the sharp one right now. */
export const hasPdfPicture = (ref, width, night) => pictures.has(keyOf(ref, step(width), night));

export async function renderPdfPage(ref, width, night = false) {
  const { file, page, crop } = ref, painted = await painter.paint(ref, width, night);
  if (painted) return painted;
  const source = await (await openPdf(file)).getPage(page + 1), whole = source.getViewport({ scale: 1 });
  const area = crop || { x: 0, y: 0, w: whole.width, h: whole.height };
  const scale = Math.min(width / area.w, Math.sqrt(16e6 / (area.w * area.h)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(area.w * scale));
  canvas.height = Math.max(1, Math.round(area.h * scale));
  const viewport = source.getViewport({ scale, offsetX: -area.x * scale, offsetY: -area.y * scale });
  await source.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport, background: "white" }).promise;
  if (!night) return canvas;
  const dark = document.createElement("canvas");
  [dark.width, dark.height] = [canvas.width, canvas.height];
  const ctx = dark.getContext("2d");
  ctx.filter = "invert(1) hue-rotate(180deg)"; // black paper, but red stays red
  ctx.drawImage(canvas, 0, 0);
  return dark;
}

let turn = Promise.resolve();
/** Previews are made one after the other, with room for taps and typing in between. */
export function previewPdf(ref, width, wanted = () => true, night = false) {
  const job = async () => {
    if (wanted()) await preparePdfPicture(ref, width, night).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve));
  };
  return (turn = turn.then(job));
}

/** Wait until there is a picture, for thumbnails and exports. */
export async function preparePdfPicture(ref, width, night = false) {
  const key = keyOf(ref, step(width), night);
  if (!pictures.has(key)) remember(key, await renderPdfPage(ref, step(width), night));
}

async function work() {
  if (busy) return;
  busy = true;
  while (queue.size || later.size) {
    // The latest order comes first: that is what the user is looking at
    const list = queue.size ? queue : later, [key, { ref, width, night }] = queue.size ? [...queue].pop() : later.entries().next().value;
    list.delete(key);
    if (pictures.has(key)) continue;
    try {
      remember(key, await renderPdfPage(ref, width, night));
      listeners.forEach((listener) => listener(ref));
    } catch (error) {
      console.warn("PDF page could not be shown", error);
    }
    for (const list of [queue, later]) if (list.size > MAX_WAITING) for (const old of [...list.keys()].slice(0, list.size - MAX_WAITING)) list.delete(old);
  }
  busy = false;
}

/** The table of contents of a PDF: [{ title, page, depth }]. */
export async function pdfContents(file) {
  const pdf = await openPdf(file), found = [];
  const walk = async (entries, depth) => {
    for (const entry of entries || []) {
      const target = typeof entry.dest === "string" ? await pdf.getDestination(entry.dest) : entry.dest;
      const page = target?.[0] && typeof target[0] === "object" ? await pdf.getPageIndex(target[0]).catch(() => null) : null;
      if (page !== null) found.push({ title: entry.title.trim(), page, depth });
      if (depth < 3) await walk(entry.items, depth + 1);
    }
  };
  await walk(await pdf.getOutline(), 0);
  return found;
}

/** Lines of text with their place on the visible page: { x, y, w, h, text }. */
export async function pdfLines({ file, page }) {
  const source = await (await openPdf(file)).getPage(page + 1), { items } = await source.getTextContent();
  const { transform } = source.getViewport({ scale: 1 }), lines = [];
  for (const item of items) {
    if (!item.str.trim()) continue;
    const [, , , , x, base] = pdfjs.Util.transform(transform, item.transform), h = item.height || 10;
    const line = lines.find((l) => Math.abs(l.base - base) < 3);
    if (line) line.parts.push({ x, w: item.width, text: item.str });
    else lines.push({ base, h, parts: [{ x, w: item.width, text: item.str }] });
  }
  return lines.map(({ base, h, parts }) => {
    parts.sort((a, b) => a.x - b.x);
    // Borders of words, from the average width of the letters of each part
    const edges = parts.flatMap(({ x, w, text }) => { const found = [x, x + w]; for (const m of text.matchAll(/\s+/g)) found.push(x + (w * m.index) / text.length, x + (w * (m.index + m[0].length)) / text.length); return found; });
    const last = parts[parts.length - 1];
    const text = parts.reduce((all, part, i) => all + (i && part.x - parts[i - 1].x - parts[i - 1].w > 1.5 ? " " : "") + part.text, "");
    return { x: parts[0].x, y: base - h, w: last.x + last.w - parts[0].x, h, text: text.trim(), edges };
  }).sort((a, b) => a.y - b.y);
}

const lineCache = new Map();
/** The lines of a page if they are known already; otherwise they are looked up for the next time. */
export function knownLines(ref) {
  const key = `${ref.file}:${ref.page}`, known = lineCache.get(key);
  if (!known) {
    lineCache.set(key, "loading");
    pdfLines(ref).then((lines) => lineCache.set(key, lines), () => lineCache.delete(key));
    if (lineCache.size > 60) lineCache.delete(lineCache.keys().next().value);
  }
  return Array.isArray(known) ? known : null;
}

/** The part of an area in which there is anything at all, or null. */
export async function inkedPart(ref, page, area) {
  const width = 420, drawn = await renderPdfPage({ file: ref.file, page: ref.page }, width), canvas = drawn.getContext ? drawn : document.createElement("canvas"), scale = drawn.width / page.w;
  if (canvas !== drawn) { [canvas.width, canvas.height] = [drawn.width, drawn.height]; canvas.getContext("2d", { willReadFrequently: true }).drawImage(drawn, 0, 0); drawn.close(); }
  const [x0, y0] = [Math.max(0, Math.floor(area.x * scale)), Math.max(0, Math.floor(area.y * scale))];
  const w = Math.min(canvas.width - x0, Math.ceil(area.w * scale)), h = Math.min(canvas.height - y0, Math.ceil(area.h * scale));
  if (w < 1 || h < 1) return null;
  const { data } = canvas.getContext("2d").getImageData(x0, y0, w, h);
  let [left, top, right, bottom] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i] + data[i + 1] + data[i + 2] > 690) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = y;
    }
  }
  if (right < 0) return null;
  const pad = 7, x = Math.max(0, (x0 + left) / scale - pad), y = Math.max(0, (y0 + top) / scale - pad);
  return { x, y, w: Math.min(page.w, (x0 + right + 1) / scale + pad) - x, h: Math.min(page.h, (y0 + bottom + 1) / scale + pad) - y };
}

/** Text of a page, or only of a part of it. */
export async function pdfText({ file, page, crop }) {
  const source = await (await openPdf(file)).getPage(page + 1);
  const { items } = await source.getTextContent();
  const { transform } = source.getViewport({ scale: 1 });
  const inside = (item) => {
    if (!crop) return true;
    // The middle of the first letters decides, in coordinates of the visible page
    const [, , , , e, f] = pdfjs.Util.transform(transform, item.transform);
    const [x, y] = [e, f - item.height / 2];
    return x + item.width > crop.x && x < crop.x + crop.w && y > crop.y && y < crop.y + crop.h;
  };
  return items.filter(inside).map((item) => item.str + (item.hasEOL ? "\n" : "")).join("").trim();
}

/**
 * Whether a PDF is somebody's handwriting on white paper, as Nebo exports it: then it is shown in
 * white on black like other notes. Nebo names itself in the file; other apps are recognized by
 * pages that have neither text nor pictures. What is dark already stays as it is.
 */
export async function isHandwritten(pdf) {
  const { info, metadata } = await pdf.getMetadata().catch(() => ({})), told = [info?.Creator, info?.Producer, info?.Title, info?.Author, info?.Subject, info?.Keywords, metadata?.getRaw?.()].join(" ");
  const count = Math.min(3, pdf.numPages);
  let drawn = 0, own = /\b(nebo|myscript)\b/i.test(told);
  for (let n = 1; n <= count && !own; n++) {
    const page = await pdf.getPage(n), { items } = await page.getTextContent();
    if (items.some((i) => i.str.trim())) return false;
    const { fnArray } = await page.getOperatorList(), { OPS } = pdfjs;
    if (fnArray.some((f) => [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat].includes(f))) return false;
    drawn += fnArray.filter((f) => f === OPS.constructPath).length;
  }
  if (!own && drawn < 12) return false;
  // The paper has to be white: seen at the edges of the first page
  const page = await pdf.getPage(1), viewport = page.getViewport({ scale: 1 }), scale = 120 / viewport.width, canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [120, Math.max(1, Math.round(viewport.height * scale))];
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale }), background: "white" }).promise;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let bright = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 660) bright++;
  return bright > (data.length / 4) * 0.55;
}
const handwritten = new Map(); // file -> answer
/** The same for a stored or borrowed file. */
export function isNight(file) {
  if (!handwritten.has(file)) handwritten.set(file, openPdf(file).then(isHandwritten).catch(() => false));
  return handwritten.get(file);
}
