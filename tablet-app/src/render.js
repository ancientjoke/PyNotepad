// Paints documents. The same code draws the screen, thumbnails and exports.

import { grow, intersects } from "./geometry.js";
import { boundsOf, hasPath, opacityOf, pathOf } from "./ink.js";
import { ThinLines } from "./penpath.js";
import { hasPdfPicture, pdfPicture, preparePdfPicture, SHARPEST } from "./pdf.js";
import { goodRange, parseFormula, tick } from "./formula.js";
import { placeIn, shapeOf, traceFigure } from "./figures.js";
import { words as foldWords } from "./fold.js";
import { store } from "./store.js";

export const CANVAS = { light: "#e9ebee", dark: "#000000" };
export const HEADER = 30;
export const BLACK = "#1e1e1e";
const BOARD = { light: "#ffffff", dark: "#000000" };
const TABLE = { light: "#f7f8fa", dark: "#000000" }; // whiteboards, below pages and notes
export const FONT = "Arial, 'Helvetica Neue', sans-serif", MONO = "'Roboto Mono', 'Droid Sans Mono', 'DejaVu Sans Mono', Consolas, monospace";
const LINE = 1.32;
const PAD = 10;

// Pictures ------------------------------------------------------------------

const images = new Map();
const waiting = new Set();
export const onImage = (listener) => (waiting.add(listener), () => waiting.delete(listener));

export function imageFor(file) {
  const entry = images.get(file);
  if (entry) return entry.bitmap || null;
  const next = { bitmap: null };
  images.set(file, next);
  store.file(file).then(async (stored) => {
    if (stored) next.bitmap = await createImageBitmap(stored.blob);
    waiting.forEach((listener) => listener());
  }).catch(() => {});
  return null;
}

export async function loadImages(items) {
  for (const { file } of items.filter((i) => i.t === "image")) {
    imageFor(file);
    for (let i = 0; i < 200 && !images.get(file).bitmap; i++) await new Promise((r) => setTimeout(r, 10));
  }
}

// Text ------------------------------------------------------------------------

const measure = document.createElement("canvas").getContext("2d");
const layouts = new WeakMap();

export const fontOf = (item) => `${item.b ? "bold " : ""}${item.size}px ${item.mono ? MONO : FONT}`;

export function wrapText(text, size, width, bold = false) {
  measure.font = fontOf({ size, b: bold });
  const lines = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (let word of paragraph.split(/(?<=\s)/)) {
      while (measure.measureText(word.trimEnd()).width > width && word.length > 1) {
        // A word that is wider than the box is broken where it has to be
        let fits = word.length - 1;
        while (fits > 1 && measure.measureText(line + word.slice(0, fits)).width > width) fits--;
        lines.push(line + word.slice(0, fits));
        line = "";
        word = word.slice(fits);
      }
      if (line && measure.measureText(line + word.trimEnd()).width > width) {
        lines.push(line.trimEnd());
        line = word;
      } else line += word;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

const padding = (item) => (item.t === "note" ? PAD : 0);
export const linesOf = (item) => wrapText(item.text, item.size, item.w - 2 * padding(item), item.b);

/** Distance of lines. On ruled paper, text keeps to the rules. */
export const spacing = (item) => item.lh || item.size * LINE;

export function textHeight(item) {
  return linesOf(item).length * spacing(item) + 2 * padding(item);
}

/** Where typed text has to go so that it sits on the lines of the paper. */
export function onRules(page, y, size) {
  const step = { lined: RULE, grid: RULE, narrow: 18, cornell: RULE }[page?.paper];
  if (!step || page.pdf || size > step * 0.84) return null;
  const rule = Math.max(1, Math.ceil((y + 10) / step - 0.15)) * step; // the next rule below the touched place
  return { y: rule - 1.5 - 0.905 * size - (step - size) * 0.44, lh: step };
}

export const OPEN = "\u2610 ", TICKED = "\u2611 "; // boxes of a checklist

/** Tick the box at a point, if there is one. Returns the changed item or null. */
export function toggleBox(item, x, y) {
  if (!item.text || x > item.x + padding(item) + item.size * 1.5) return null;
  let row = Math.floor((y - item.y - padding(item)) / spacing(item));
  const paragraphs = item.text.split("\n");
  for (const [i, paragraph] of paragraphs.entries()) {
    const rows = wrapText(paragraph, item.size, item.w - 2 * padding(item), item.b).length;
    if (row >= 0 && row < rows) {
      const next = paragraph.startsWith(OPEN) ? TICKED : paragraph.startsWith(TICKED) ? OPEN : null;
      if (!next) return null;
      paragraphs[i] = next + paragraph.slice(OPEN.length);
      return { ...item, text: paragraphs.join("\n") };
    }
    row -= rows;
  }
  return null;
}

function drawText(ctx, item, color) {
  let lines = layouts.get(item);
  if (!lines) layouts.set(item, (lines = linesOf(item)));
  ctx.font = fontOf(item);
  ctx.textBaseline = "top";
  ctx.fillStyle = color;
  lines.forEach((line, i) => ctx.fillText(line, item.x + padding(item), item.y + padding(item) + i * spacing(item) + (spacing(item) - item.size) * 0.44));
}

export function readableOn(color) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#1e1e1e" : "#f0f0f0";
}

// Items ------------------------------------------------------------------------

const lightness = (color) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ON_DARK = new Map([[BLACK, "#ffffff"]]), PAPER = lightness(BOARD.dark);

/**
 * How ink looks on dark pages: black becomes white, and colors that are too dark to
 * read (contrast below 6) get lighter, while red stays red and blue stays blue.
 */
export function shown(color, env) {
  if (!env.dark || !color) return color;
  let light = ON_DARK.get(color);
  if (!light) {
    light = color;
    // First as bright as the color can get, and only then paler
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)), most = Math.max(...rgb), full = 255 / Math.max(most, 1);
    // Every kind of black is ink, so it becomes white
    if (most < 64 && most - Math.min(...rgb) < 16) light = "#ffffff";
    for (let k = 0.1; k <= 2 && (lightness(light) + 0.05) / (PAPER + 0.05) < 6.2; k += 0.1) {
      const bright = 1 + (full - 1) * Math.min(1, k), pale = Math.max(0, k - 1);
      light = `#${rgb.map((v) => Math.round(Math.min(255, v * bright) + (255 - Math.min(255, v * bright)) * pale).toString(16).padStart(2, "0")).join("")}`;
    }
    ON_DARK.set(color, light);
  }
  return light;
}

/** `env.linked(id)` returns another open document, for PDFs that lie on a board. */
export function drawItem(ctx, item, env = {}) {
  ctx.save();
  if (item.t === "pen") {
    ctx.fillStyle = shown(item.c, env);
    ctx.globalAlpha = opacityOf(item);
    ctx.fill(pathOf(item));
  } else if (item.t === "marker") {
    if (env.onPaper !== false && !env.dark) ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = item.c;
    ctx.lineWidth = item.w;
    ctx.lineCap = item.tip === "round" ? "round" : "butt";
    ctx.lineJoin = "round";
    ctx.stroke(pathOf(item));
  } else if (item.t === "tape") {
    drawCover(ctx, item, env);
  } else if (item.t === "box") {
    drawBox(ctx, item, env);
  } else if (item.t === "fold") {
    if (env.frames !== false) drawFold(ctx, item, env);
  } else if (item.t === "mark") {
    drawMark(ctx, item, env);
  } else if (item.t === "alt") {
    if (env.frames) drawFrame(ctx, item, env);
  } else if (item.t === "shape") {
    if (item.f) {
      ctx.fillStyle = item.f;
      ctx.globalAlpha = item.mark ? 0.13 : 0.35;
      ctx.fill(pathOf(item));
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = shown(item.c, env);
    ctx.lineWidth = item.w0;
    ctx.lineCap = ctx.lineJoin = "round";
    if (item.d) ctx.setLineDash([item.w0 * 3, item.w0 * 2.6]);
    ctx.stroke(pathOf(item));
    if (item.label) drawLabel(ctx, item);
  } else if (item.t === "note") {
    ctx.fillStyle = "rgba(0,0,0,.12)";
    ctx.beginPath();
    ctx.roundRect(item.x + 1, item.y + 3, item.w, item.h, 4);
    ctx.fill();
    ctx.fillStyle = item.f;
    ctx.beginPath();
    ctx.roundRect(item.x, item.y, item.w, item.h, 4);
    ctx.fill();
    drawText(ctx, item, item.c);
  } else if (item.t === "text") {
    drawText(ctx, item, shown(item.c, env));
  } else if (item.t === "image") {
    const bitmap = imageFor(item.file);
    const part = item.crop ? [item.crop.x, item.crop.y, item.crop.w, item.crop.h] : [];
    if (bitmap) ctx.drawImage(bitmap, ...part, item.x, item.y, item.w, item.h);
    else { ctx.fillStyle = "#8883"; ctx.fillRect(item.x, item.y, item.w, item.h); }
  } else if (item.t === "clip") {
    drawClip(ctx, item, env);
  } else if (item.t === "fig") {
    drawFigure(ctx, item, env);
  } else if (item.t === "title") {
    drawTitle(ctx, item, env);
  } else if (item.t === "plot") {
    drawPlot(ctx, item, env);
  } else if (item.t === "pdf") {
    drawCard(ctx, item, env);
  }
  ctx.restore();
  if (item.link && env.frames) drawLink(ctx, item, env);
}

const inParts = new WeakMap();
/** A picture with several colors: [color or null for that of the item, width, path, filled, how strongly] */
function partsOf(item) {
  let parts = inParts.get(item);
  if (!parts) inParts.set(item, (parts = item.own.parts.map(([c, width, d, fill, strength]) => [c, width, traceFigure(item, d), fill, strength])));
  return parts;
}

function drawFigure(ctx, item, env) {
  const f = shapeOf(item);
  if (!f) return;
  const at = placeIn(item, f), color = shown(item.c, env), straight = !item.r && !item.m;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = item.w0 * (f.k || 1);
  ctx.lineCap = ctx.lineJoin = "round";
  if (item.o) ctx.globalAlpha = item.o;
  if (item.own?.parts) {
    for (const [c, width, path, fill, strength = 1] of partsOf(item)) {
      ctx.globalAlpha = strength * (item.o || 1);
      ctx.strokeStyle = ctx.fillStyle = c ? shown(c, env) : color;
      ctx.lineWidth = width * at.scale;
      if (fill) ctx.fill(path); else ctx.stroke(path);
    }
    ctx.globalAlpha = item.o || 1;
  } else if (!item.own || item.own.line) ctx.stroke(pathOf(item));
  if (f.f) ctx.fill(pathOf(item));
  for (const [text, x, y, size, align, bold, c, mono] of f.t || []) {
    ctx.fillStyle = c ? shown(c, env) : color;
    ctx.font = fontOf({ size: size * at.scale, b: bold, mono });
    ctx.textAlign = straight ? align : "center";
    ctx.textBaseline = "middle";
    const [px, py] = at(x, y);
    ctx.fillText(text, px, py + size * at.scale * 0.06);
  }
  if (item.cap) {
    // The value goes above parts that lie, and beside parts that stand
    const lies = item.w >= item.h, size = 13 * Math.min(1.6, Math.max(0.8, at.scale));
    ctx.font = `${size}px ${FONT}`;
    ctx.textAlign = lies ? "center" : "left";
    ctx.textBaseline = lies ? "bottom" : "middle";
    ctx.fillText(item.cap, lies ? item.x + item.w / 2 : item.x + item.w + 4, lies ? item.y - 2 : item.y + item.h / 2);
  }
}

/** The name of a section on a whiteboard. It never gets smaller than one can read. */
function drawTitle(ctx, item, env) {
  const size = Math.max(item.size, (14 * (env.ratio || 1)) / (env.pixels || 1)), x = item.x + item.w / 2, y = item.y + item.h;
  ctx.font = `bold ${size}px ${FONT}`;
  const w = ctx.measureText(item.text).width + size * 1.1, h = size * 1.7;
  ctx.fillStyle = env.dark ? "#26282d" : "#e8ebf0";
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h, w, h, size * 0.45);
  ctx.fill();
  ctx.fillStyle = shown(item.c, env);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(item.text, x, y - h / 2 + size * 0.05);
}

/** A small sign on everything that leads somewhere else. */
function drawLink(ctx, item, env) {
  const b = boundsOf(item), s = (env.ratio || 1) / (env.pixels || 1);
  ctx.save();
  ctx.fillStyle = "#1f6feb";
  ctx.beginPath();
  ctx.arc(b.x + b.w, b.y, 8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.6 * s;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(b.x + b.w - 3 * s, b.y + 3 * s);
  ctx.lineTo(b.x + b.w + 3 * s, b.y - 3 * s);
  ctx.moveTo(b.x + b.w - 1.5 * s, b.y - 3 * s);
  ctx.lineTo(b.x + b.w + 3 * s, b.y - 3 * s);
  ctx.lineTo(b.x + b.w + 3 * s, b.y + 1.5 * s);
  ctx.stroke();
  ctx.restore();
}

const CURVES = ["#1e66f5", "#d62828", "#2e9e44", "#7c3aed", "#f77f00"];
const plots = new WeakMap(); // item -> curves that are already computed

/** Graphs of functions: { f: ["x^2"], x0, x1, y0, y1 }. */
function drawPlot(ctx, item, env) {
  const { x, y, w, h, x0, x1 } = item;
  let plot = plots.get(item);
  if (!plot) {
    const functions = item.f.map((text) => { try { return parseFormula(text); } catch { return () => NaN; } });
    const [y0, y1] = item.y0 === undefined ? goodRange(functions, x0, x1) : [item.y0, item.y1], steps = 480;
    plot = { y0, y1, curves: functions.map((f) => Array.from({ length: steps + 1 }, (_, i) => f(x0 + ((x1 - x0) * i) / steps))) };
    plots.set(item, plot);
  }
  const { y0, y1, curves } = plot, X = (v) => x + ((v - x0) / (x1 - x0)) * w, Y = (v) => y + h - ((v - y0) / (y1 - y0)) * h;
  ctx.fillStyle = env.dark ? BOARD.dark : "#ffffff";
  ctx.fillRect(x, y, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.font = `11px ${FONT}`;
  const [dx, dy] = [tick(x1 - x0, w / 55), tick(y1 - y0, h / 42)], round = (v) => String(Number(v.toPrecision(6)));
  const line = (ax, ay, bx, by, color, width) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); };
  const [grid, axis, ink] = env.dark ? ["#34383d", "#9aa1a9", "#c3c8ce"] : ["#e6eaee", "#5b636c", "#4a525b"], ax = Math.max(x, Math.min(x + w, X(0))), ay = Math.max(y, Math.min(y + h, Y(0)));
  for (let v = Math.ceil(x0 / dx) * dx; v <= x1 + 1e-9; v += dx) line(X(v), y, X(v), y + h, grid, 0.8);
  for (let v = Math.ceil(y0 / dy) * dy; v <= y1 + 1e-9; v += dy) line(x, Y(v), x + w, Y(v), grid, 0.8);
  line(x, ay, x + w, ay, axis, 1.3);
  line(ax, y, ax, y + h, axis, 1.3);
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = ay + 16 > y + h ? "bottom" : "top";
  for (let v = Math.ceil(x0 / dx) * dx; v <= x1; v += dx) if (Math.abs(v) > dx / 2 && X(v) > x + 12 && X(v) < x + w - 12) ctx.fillText(round(v), X(v), ay + (ctx.textBaseline === "top" ? 4 : -4));
  ctx.textBaseline = "middle";
  ctx.textAlign = ax - 30 < x ? "left" : "right";
  for (let v = Math.ceil(y0 / dy) * dy; v <= y1; v += dy) if (Math.abs(v) > dy / 2 && Y(v) > y + 8 && Y(v) < y + h - 8) ctx.fillText(round(v), ax + (ctx.textAlign === "left" ? 5 : -5), Y(v));
  ctx.lineJoin = "round";
  curves.forEach((values, n) => {
    ctx.strokeStyle = shown(CURVES[n % CURVES.length], env);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    let before = null;
    values.forEach((v, i) => {
      const px = x + (w * i) / (values.length - 1), py = Number.isFinite(v) ? Math.max(y - h, Math.min(y + 2 * h, Y(v))) : null;
      // No line across a place where the curve jumps, as in 1/x
      if (py === null || before === null || Math.abs(py - before) > h * 1.5) { if (py !== null) ctx.moveTo(px, py); } else ctx.lineTo(px, py);
      before = py;
    });
    ctx.stroke();
  });
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = `bold 13px ${FONT}`;
  const legend = item.f.map((text) => `y = ${text.replace(/^\s*y\s*=\s*/i, "")}`), widest = Math.max(...legend.map((text) => ctx.measureText(text).width));
  ctx.globalAlpha = 0.86;
  ctx.fillStyle = env.dark ? BOARD.dark : "#ffffff";
  ctx.fillRect(x + 4, y + 3, widest + 12, legend.length * 18 + 6);
  ctx.globalAlpha = 1;
  legend.forEach((text, n) => { ctx.fillStyle = shown(CURVES[n % CURVES.length], env); ctx.fillText(text, x + 10, y + 8 + n * 18); });
  ctx.restore();
  ctx.strokeStyle = env.dark ? "#4a4d52" : "#d5d8dd";
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
}

/** The number of a question that is marked in a paper. */
function drawLabel(ctx, { x, y, label, c, of, mark }) {
  ctx.setLineDash([]);
  ctx.font = `bold 13px ${FONT}`;
  const w = Math.max(22, ctx.measureText(label).width + 12);
  if (of || mark) x = mark ? Math.max(1, x - w) : x - w; // beside the question, so that nothing of it is covered
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 20, 3);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + w / 2, y + 10.5);
}

/** The triangle beside a heading, and how much is hidden below it. */
function drawFold(ctx, item, env) {
  const c = shown(item.c, env), x = item.x + 10, y = item.y + item.h / 2;
  ctx.fillStyle = c;
  ctx.beginPath();
  for (const [u, v] of item.open ? [[-6, -4], [6, -4], [0, 5]] : [[-4, -6], [5, 0], [-4, 6]]) ctx.lineTo(x + u, y + v);
  ctx.closePath();
  ctx.fill();
  if (item.open) return;
  const text = foldWords(item), left = item.x + item.tx;
  ctx.font = `10.5px ${FONT}`;
  const w = ctx.measureText(text).width + 14;
  ctx.globalAlpha = 0.16;
  ctx.beginPath();
  ctx.roundRect(left, y - 9, w, 18, 4);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + 7, y + 0.5);
}

/** A round mark at the margin: to ask, for the exam, to do. */
function drawMark(ctx, { x, y, w, k, c, done }, env) {
  const color = shown(c, env), r = w / 2 - 1, [cx, cy] = [x + w / 2, y + w / 2];
  if (done) ctx.globalAlpha = 0.45;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ctx.fillStyle = env.dark ? "#000000" : "#ffffff";
  if (k === "do") { ctx.lineWidth = 2.6; ctx.lineCap = ctx.lineJoin = "round"; ctx.beginPath(); for (const [u, v] of CHECK) ctx.lineTo(cx + u, cy + v); ctx.stroke(); return; }
  ctx.font = `bold 15px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(k === "ask" ? "?" : "!", cx, cy + 1);
}
export const CHECK = [[-5, 0.5], [-1.5, 4], [5, -4]];

/** A box with a name: a strong line at the left, a thin one around it. Gaps are dashed and can be heard. */
function drawBox(ctx, item, env) {
  const { x, y, w, h, k, n } = item, c = shown(item.c, env), gap = k === "gap";
  ctx.fillStyle = ctx.strokeStyle = c;
  if (gap) { ctx.globalAlpha = 0.09; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1; }
  ctx.lineWidth = 1.2;
  if (gap) ctx.setLineDash([6, 4]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);
  if (!gap) ctx.fillRect(x - 0.6, y - 0.6, 4, h + 1.2);
  const words = wordsOf(item);
  ctx.textBaseline = "top";
  for (const { text, x: tx, y: ty, size, b } of words) { ctx.font = fontOf({ size, b }); ctx.fillText(text, tx, ty); }
  if (item.a) { ctx.beginPath(); ctx.moveTo(x + 13, y + 11); ctx.lineTo(x + 24, y + 18); ctx.lineTo(x + 13, y + 25); ctx.closePath(); ctx.lineWidth = 1.6; ctx.lineJoin = "round"; ctx.stroke(); }
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** The words on a box, for the screen and for PDFs. */
export function wordsOf({ x, y, n, k, when, a }) {
  if (k !== "gap") return [{ text: n, x: x + 12, y: y + 7, size: 11, b: true }];
  const left = x + (a ? 34 : 12);
  return [{ text: `${n} at ${when}`, x: left, y: y + 7, size: 11.5, b: true }, ...(a ? [{ text: `Play from ${clock(a[1])}`, x: left, y: y + 22, size: 10.5, b: false }] : [])];
}

/** A thick line that hides what is below. Lifted, only a trace of it is left. */
function drawCover(ctx, item, env) {
  const lifted = env.revealed?.has(item.id);
  if (lifted && !env.frames) return;
  ctx.lineCap = item.b ? "butt" : "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = item.c;
  ctx.lineWidth = item.w;
  if (lifted) ctx.globalAlpha = 0.16;
  ctx.stroke(pathOf(item));
  if (lifted) return;
  // A lighter middle, so that it looks like a strip of tape and not like ink
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = item.w * 0.74;
  ctx.stroke(pathOf(item));
}

/** The place where several versions take turns. */
function drawFrame(ctx, { x, y, w, h }, env) {
  const s = 1 / (env.pixels || 1) * (env.ratio || 1);
  ctx.strokeStyle = env.dark ? "#6ea8ff" : "#1f6feb";
  ctx.lineWidth = 1.4 * s;
  ctx.setLineDash([6 * s, 5 * s]);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.stroke();
}

const lying = new WeakMap(); // item -> the pictures it was compared with, and whether it lies on one
const onPaper = (item, papers) => { let known = lying.get(item); if (known?.papers !== papers) lying.set(item, (known = { papers, on: middleIn(item, papers) })); return known.on; };
const middleIn = (item, papers) => { const b = boundsOf(item), x = b.x + b.w / 2, y = b.y + b.h / 2; return papers.some((p) => x > p.x && y > p.y && x < p.x + p.w && y < p.y + p.h); };
const THIN = 1.2, ROUGH = 5; // pixels; the shape of a line that is not wider cannot be seen, or does not matter
export const isPaper = (item) => item.t === "clip" || item.t === "image";

const STEP = 24; // so much is drawn before one can stop; the shape of a line that is known counts 1
/** How an item looks where it lies: dark ink on a white piece of a PDF stays dark, also on a dark whiteboard. */
const lookOf = (env, papers) => { const bright = { ...env, dark: false }; return papers ? (item) => (!isPaper(item) && onPaper(item, papers) ? bright : env) : () => env; };
const papersOf = (env) => (env.dark && !env.darkPdf && env.papers?.length ? env.papers : null);

/**
 * Covers come last, whatever was drawn after them. It stops after every few things, so that one can go
 * on later. Writing that a thread has drawn already comes as `pictures`, see inkOf().
 */
function* itemSteps(ctx, items, env, { runs, pictures, area } = {}) {
  const covers = [], titles = [], look = lookOf(env, papersOf(env)), thin = new ThinLines(ctx, env.pixels || 1), least = env.rough ? ROUGH : THIN;
  let pen = "", done = 0; // the look of the last line; most lines look the same
  for (let i = 0; i < items.length; i++) {
    const run = pictures && runs?.get(i);
    if (run) {
      thin.flush();
      for (let k = i; k < run.to; k++) { const { t } = items[k]; if (t === "title") titles.push(items[k]); else if (t === "tape" && !env.hidden?.has(items[k].id)) covers.push(items[k]); }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(pictures[run.at], area.x, area.y);
      ctx.restore();
      i = run.to - 1;
      yield;
      continue;
    }
    const item = items[i];
    if (item.t === "title") { titles.push(item); continue; }
    if (env.hidden?.has(item.id)) continue;
    if (item.t === "tape") { covers.push(item); continue; }
    if (item.t === "pen") {
      const color = shown(item.c, look(item)), alpha = opacityOf(item);
      if (item.w * thin.pixels < least) { thin.add(item.pts, item.w, item.k, color, alpha); done += 0.3; } else {
        thin.flush();
        const next = `${color}${alpha}`;
        if (next !== pen) { ctx.fillStyle = color; ctx.globalAlpha = alpha; pen = next; }
        done += hasPath(item) ? 1 : 4;
        ctx.fill(pathOf(item));
      }
      if (item.link && env.frames) { thin.flush(); drawLink(ctx, item, env); pen = ""; }
    } else {
      thin.flush();
      if (pen) { ctx.globalAlpha = 1; pen = ""; }
      drawItem(ctx, item, look(item));
      done += 6;
    }
    if (done > STEP) { done = 0; yield; }
  }
  thin.flush();
  ctx.globalAlpha = 1;
  for (const title of titles) if (!env.hidden?.has(title.id)) drawItem(ctx, title, env);
  for (const cover of covers) { drawItem(ctx, cover, env); if (++done > STEP / 4) { done = 0; yield; } }
}

const ALONE = 40, RUN = 16; // so few lines are drawn at once, without asking a thread
/** The writing in a plan (see planOf) as an order for the threads that draw, or null if there is only little. */
export function inkOf({ view, area, parts }) {
  const order = { w: area.w, h: area.h, runs: [] };
  let total = 0;
  for (const part of parts) {
    const { items, env } = part, { hidden } = env;
    part.runs = new Map();
    let from = -1, count = 0, size = 0;
    const close = (to) => {
      if (count >= RUN) {
        const looks = [], known = new Map(), data = new Float32Array(size), look = lookOf(env, papersOf(env));
        let at = 0, last = null, same = null, number = 0;
        for (let i = from; i < to; i++) {
          const item = items[i];
          if (item.t !== "pen" || hidden?.has(item.id)) continue;
          // Most lines look like the one before
          const own = look(item);
          if (!last || own !== same || item.c !== last.c || item.w !== last.w || item.k !== last.k || item.o !== last.o) {
            const color = shown(item.c, own), alpha = opacityOf(item), key = `${color} ${alpha} ${item.w} ${item.k}`;
            if (!known.has(key)) known.set(key, looks.push([color, alpha, item.w, item.k]) - 1);
            number = known.get(key);
            [last, same] = [item, own];
          }
          data[at] = number;
          data[at + 1] = item.pts.length / 3;
          data.set(item.pts, at + 2);
          at += 2 + item.pts.length;
        }
        part.runs.set(from, { to, at: order.runs.length });
        order.runs.push({ scale: view.scale, x: view.x + part.x * view.scale - area.x, y: view.y + part.y * view.scale - area.y, least: env.rough ? ROUGH : THIN, looks, data });
        total += count;
      }
      [from, count, size] = [-1, 0, 0];
    };
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.t === "title" || item.t === "tape" || hidden?.has(item.id)) continue;
      if (item.t === "pen" && !item.link && item.pts.length) { if (from < 0) from = i; count++; size += 2 + item.pts.length; } else close(i);
    }
    close(items.length);
  }
  return total < ALONE ? null : order;
}

/** A page of a PDF, or a piece of one, that lies on a board or page. */
function drawClip(ctx, item, env) {
  const { x, y, w, h } = item;
  ctx.fillStyle = "rgba(0,0,0,.10)";
  ctx.fillRect(x + 1, y + 2, w, h);
  const dark = env.dark && (env.darkPdf || item.night);
  ctx.fillStyle = dark ? BOARD.dark : "#fff";
  ctx.fillRect(x, y, w, h);
  const picture = pdfPicture(item, w * (env.pixels || 1), dark, env.rough);
  if (picture) ctx.drawImage(picture, x, y, w, h);
  ctx.strokeStyle = env.dark ? "#4a4d52" : "#d5d8dd";
  ctx.lineWidth = Math.min(1, 1.2 / (env.pixels || 1));
  ctx.strokeRect(x, y, w, h);
}

const boards = new WeakMap(); // whiteboard -> its small pictures by size
/** A whiteboard as a small picture. It is drawn again only if something changed on it. */
export function boardPicture(doc, w, h, env) {
  const all = doc.extent(), pixels = Math.min(3, env.pixels || 1), size = [150, 240, 480, 960, 1440].find((s) => s >= w * pixels * 0.9) || 1440, key = `${size} ${env.dark} ${env.darkPdf}`;
  if (!all) return null;
  if (!boards.has(doc)) boards.set(doc, new Map());
  const known = boards.get(doc).get(key), high = Math.round((h * size) / w);
  if (known && known.items === doc.items && known.sharp && known.height === high) return known;
  const canvas = known || document.createElement("canvas"), k = size / w, box = grow(all, 14), scale = Math.min(w / box.w, h / box.h, 1.1) * k;
  [canvas.width, canvas.height] = [size, high]; // also makes it empty
  const ctx = canvas.getContext("2d");
  ctx.translate(-box.x * scale + Math.max(0, (canvas.width - box.w * scale) / 2), -box.y * scale + Math.max(0, (canvas.height - box.h * scale) / 2));
  ctx.scale(scale, scale);
  for (const item of doc.items) if (item.t !== "pdf") drawItem(ctx, item, { ...env, frames: false, onPaper: false, pixels: scale, linked: null });
  canvas.items = doc.items;
  canvas.sharp = doc.items.every((i) => i.t !== "clip" || hasPdfPicture(i, i.w * scale, env.dark && Boolean(env.darkPdf || i.night)));
  boards.get(doc).set(key, canvas);
  return canvas;
}

const STATE = { "": ["", "#4c8dff"], again: ["Practice again", "#f77f00"], done: ["Done", "#2e9e44"] };
/** The card of a question: its number, what is on its whiteboard, and how far one is. */
function drawQuestion(ctx, item, env) {
  const { x, y, w, h, q } = item, doc = env.linked?.(item.doc), state = doc?.meta?.state || "", [label, color] = STATE[state], spent = doc?.meta?.spent >= 60 ? `${Math.floor(doc.meta.spent / 60)} min` : "";
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fillStyle = env.dark ? BOARD.dark : "#fff";
  ctx.fill();
  ctx.clip();
  const picture = doc && boardPicture(doc, w, h - HEADER, env);
  if (picture) ctx.drawImage(picture, x, y + HEADER, w, h - HEADER);
  ctx.fillStyle = env.dark ? "#1d1f23" : "#eef1f5";
  ctx.fillRect(x, y, w, HEADER);
  ctx.textBaseline = "middle";
  ctx.font = `bold 14px ${FONT}`;
  const wide = Math.max(HEADER, ctx.measureText(q.name).width + 16), badge = /^\w{1,4}$/.test(q.name) ? wide : 6;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, badge, HEADER);
  if (badge > 6) { ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.fillText(q.name, x + badge / 2, y + HEADER / 2 + 0.5); ctx.textAlign = "left"; }
  const side = [label, spent].filter(Boolean).join(", ");
  ctx.font = `13px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillStyle = label ? (env.dark && state === "done" ? "#5fc474" : color) : env.dark ? "#a3aab3" : "#6b727b";
  ctx.fillText(side, x + w - 10, y + HEADER / 2);
  const room = w - badge - 30 - (side ? ctx.measureText(side).width : 0);
  ctx.textAlign = "left";
  ctx.font = `14px ${FONT}`;
  ctx.fillStyle = env.dark ? "#eceef1" : "#22262b";
  let title = doc?.meta.title ?? `Question ${q.name}`;
  while (title.length > 4 && ctx.measureText(title).width > room) title = `${title.replace(/\.\.\.$/, "").slice(0, -1)}...`;
  ctx.fillText(title, x + badge + 10, y + HEADER / 2);
  ctx.restore();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.strokeStyle = state ? color : env.dark ? "#3a3f46" : "#cfd4da";
  ctx.lineWidth = state ? 1.6 : 1;
  ctx.stroke();
}

function drawCard(ctx, item, env) {
  if (item.q) return drawQuestion(ctx, item, env);
  const { x, y, w, h } = item;
  ctx.fillStyle = "rgba(0,0,0,.14)";
  ctx.fillRect(x + 1, y + 3, w, h);
  ctx.fillStyle = env.dark ? BOARD.dark : "#fff";
  ctx.fillRect(x, y + HEADER, w, h - HEADER);
  const doc = env.linked?.(item.doc), picture = doc?.isBoard && boardPicture(doc, w, h - HEADER, env);
  if (picture) ctx.drawImage(picture, x, y + HEADER, w, h - HEADER);
  const page = doc?.pages[Math.min(item.page || 0, doc.pages.length - 1)];
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y + HEADER, w, h - HEADER);
  ctx.clip();
  if (page) {
    const scale = w / page.w;
    ctx.translate(x, y + HEADER);
    ctx.scale(scale, scale);
    drawPage(ctx, doc, page, { ...env, onPaper: true, frames: false, region: null, pixels: (env.pixels || 1) * scale });
  }
  ctx.restore();
  ctx.fillStyle = env.dark ? "#34373b" : "#eef1f5";
  ctx.fillRect(x, y, w, HEADER);
  ctx.strokeStyle = env.dark ? "#4a4d52" : "#d5d8dd";
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = env.dark ? "#e4e6ea" : "#33383f";
  ctx.font = `14px ${FONT}`;
  ctx.textBaseline = "middle";
  let title = doc?.meta.title ?? (doc === false ? "This document was deleted" : "Loading...");
  while (title.length > 4 && ctx.measureText(title).width > w - 130) title = `${title.replace(/\.\.\.$/, "").slice(0, -1)}...`;
  ctx.fillText(title, x + 10, y + HEADER / 2);
  if (doc && doc.pages.length > 1) {
    ctx.textAlign = "center";
    ctx.fillText("\u25C0", x + w - 96, y + HEADER / 2);
    ctx.fillText(`${item.page + 1}/${doc.pages.length}`, x + w - 56, y + HEADER / 2);
    ctx.fillText("\u25B6", x + w - 16, y + HEADER / 2);
  }
}

// Pages --------------------------------------------------------------------------

const RULE = 24;

/** What is printed on a page: lines [x1, y1, x2, y2] and the distance of dots, if any. */
export function ruling({ w, h, paper }) {
  const lines = [], across = (y) => lines.push([0, y, w, y]);
  if (paper === "dots") return { lines, dots: RULE };
  if (paper === "lined" || paper === "narrow") for (let y = 72; y < h; y += paper === "narrow" ? 18 : RULE) across(y);
  if (paper === "grid") {
    for (let y = RULE; y < h; y += RULE) across(y);
    for (let x = RULE; x < w; x += RULE) lines.push([x, 0, x, h]);
  }
  if (paper === "cornell") {
    // Questions on the left, notes on the right, a summary below
    const foot = Math.round(h * 0.8), side = Math.round(w * 0.3);
    for (let y = 96; y < foot; y += RULE) lines.push([side, y, w, y]);
    lines.push([0, 72, w, 72], [side, 72, side, foot], [0, foot, w, foot]);
  }
  if (paper === "music") for (let y = 80; y + 32 < h - 30; y += 84) for (let i = 0; i < 5; i++) lines.push([36, y + i * 8, w - 36, y + i * 8]);
  if (paper === "planner") {
    const top = 70, row = (h - top - 30) / 4;
    for (let i = 0; i <= 4; i++) lines.push([30, top + i * row, w - 30, top + i * row]);
    lines.push([30, top, 30, h - 30], [w - 30, top, w - 30, h - 30], [w / 2, top, w / 2, h - 30]);
  }
  return { lines, dots: 0 };
}

const PRINTS = new Map(); // finished paths, one for each kind and size of paper
function printOf(page) {
  const key = `${page.paper}:${page.w}:${page.h}`;
  let print = PRINTS.get(key);
  if (!print) {
    print = new Path2D();
    const { lines, dots } = ruling(page);
    for (const [ax, ay, bx, by] of lines) { print.moveTo(ax, ay); print.lineTo(bx, by); }
    if (dots) for (let y = dots; y < page.h; y += dots) for (let x = dots; x < page.w; x += dots) print.rect(x - 0.7, y - 0.7, 1.4, 1.4);
    PRINTS.set(key, print);
  }
  return print;
}

export function drawPaper(ctx, page, env = {}) {
  const { pixels = 1, dark = false, region } = env;
  ctx.fillStyle = dark ? BOARD.dark : "#fff";
  ctx.fillRect(0, 0, page.w, page.h);
  if (page.pdf) {
    const picture = pdfPicture(page.pdf, page.w * pixels, dark, env.rough);
    if (picture) ctx.drawImage(picture, 0, 0, page.w, page.h);
    // Very close up, the visible part is rendered on its own to stay sharp
    if (region && page.w * pixels > SHARPEST * 1.15) {
      const size = page.w / 4;
      for (let y = Math.max(0, Math.floor(region.y / size)) * size; y < Math.min(page.h, region.y + region.h); y += size) {
        for (let x = Math.max(0, Math.floor(region.x / size)) * size; x < Math.min(page.w, region.x + region.w); x += size) {
          const crop = { x, y, w: Math.min(size, page.w - x), h: Math.min(size, page.h - y) };
          if (crop.w < 1 || crop.h < 1) continue;
          const tile = pdfPicture({ ...page.pdf, crop }, crop.w * pixels, dark);
          if (tile) ctx.drawImage(tile, crop.x, crop.y, crop.w, crop.h);
        }
      }
    }
    return;
  }
  if (pixels < 0.16 || page.paper === "blank") return;
  if (page.paper === "dots") {
    ctx.fillStyle = dark ? "#5a6470" : "#b9c2cc";
    ctx.fill(printOf(page));
  } else {
    ctx.strokeStyle = dark ? "#3a424b" : "#d3dee9";
    ctx.lineWidth = 0.7;
    ctx.stroke(printOf(page));
  }
}

/** One page with everything on it, at the origin of the context. PDFs keep their colors, unless asked otherwise. */
export function drawPage(ctx, doc, page, env = {}) {
  for (const _ of pageSteps(ctx, doc, page, env)); // all at once
}

function* pageSteps(ctx, doc, page, env) {
  env = onSheet(page, env);
  drawPaper(ctx, page, env);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, page.w, page.h);
  ctx.clip();
  yield* itemSteps(ctx, doc.itemsOn(page.id), { ...env, revealed: doc.revealed, papers: doc.atlas.papers.filter((i) => i.p === page.id) });
  ctx.restore();
}
const onSheet = (page, env) => (page.pdf && env.dark && !env.darkPdf && !page.pdf.night ? { ...env, dark: false } : env);

/** What can lie behind a whiteboard. */
export const GROUNDS = { none: "Plain", dots: "Dots", grid: "Grid", lines: "Lines" };

function drawGrid(ctx, region, scale, dark, kind) {
  if (!GROUNDS[kind] || kind === "none") return;
  let step = 24;
  while (step * scale < 14) step *= 4; // from far away only some of them
  const x0 = Math.floor(region.x / step) * step, y0 = Math.floor(region.y / step) * step, right = region.x + region.w, bottom = region.y + region.h;
  ctx.beginPath();
  if (kind === "dots") {
    const size = 1.5 / scale;
    for (let y = y0; y < bottom; y += step) for (let x = x0; x < right; x += step) ctx.rect(x - size / 2, y - size / 2, size, size);
    ctx.fillStyle = dark ? "#ffffff3a" : "#0000002e";
    ctx.fill();
    return;
  }
  for (let y = y0; y < bottom; y += step) { ctx.moveTo(region.x, y); ctx.lineTo(right, y); }
  if (kind === "grid") for (let x = x0; x < right; x += step) { ctx.moveTo(x, region.y); ctx.lineTo(x, bottom); }
  ctx.strokeStyle = dark ? "#ffffff17" : "#00000014";
  ctx.lineWidth = 1 / scale;
  ctx.stroke();
}

export const background = (doc, env) => (doc?.isBoard ? TABLE : CANVAS)[env.dark ? "dark" : "light"];

/**
 * Paint what is visible. `view` maps world units to pixels of the context:
 * pixel = world * scale + offset. With `env.area` (in pixels), only that part is painted.
 */
export function drawScene(ctx, doc, view, width, height, env = {}) {
  for (const _ of planSteps(ctx, planOf(doc, view, env.area || { x: 0, y: 0, w: width, h: height }, env))); // all at once
}

/** What there is to paint in an area: one part for a board, and one for each page that can be seen. */
export function planOf(doc, view, area, env) {
  const region = { x: (area.x - view.x) / view.scale, y: (area.y - view.y) / view.scale, w: area.w / view.scale, h: area.h / view.scale }, details = { ...env, pixels: view.scale, revealed: doc.revealed }, { atlas } = doc;
  const parts = doc.isBoard ? [{ x: 0, y: 0, items: atlas.near(null, grow(region, 8)), env: { ...details, papers: atlas.papers } }] : doc.pagesIn(region).map((page) => {
    const { x, y } = doc.rects.get(page.id), part = grow({ ...region, x: region.x - x, y: region.y - y }, 4);
    return { page, x, y, items: atlas.near(page.id, part), env: { ...onSheet(page, details), region: part, papers: atlas.papers.length ? atlas.papers.filter((i) => i.p === page.id) : [] } };
  });
  return { doc, view, area, region, env, parts };
}

/** Paint a plan in small steps: after each, one can stop and go on later. */
export function* planSteps(ctx, { doc, view, area, region, env, parts }, pictures = null) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(area.x, area.y, area.w, area.h);
  ctx.clip();
  ctx.fillStyle = background(doc, env);
  ctx.fillRect(area.x, area.y, area.w, area.h);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
  if (doc.isBoard && env.grid) drawGrid(ctx, region, view.scale / (env.ratio || 1), env.dark, env.grid);
  for (const { page, x, y, items, env: own, runs } of parts) {
    if (!page) { yield* itemSteps(ctx, items, own, { runs, pictures, area }); continue; }
    // On black, the edge of the paper is a thin line instead of a shadow
    ctx.fillStyle = env.dark ? "#303338" : "rgba(0,0,0,.09)";
    ctx.fillRect(x - 1, y - (env.dark ? 1 : 0), page.w + 2, page.h + (env.dark ? 2 : 3));
    ctx.save();
    ctx.translate(x, y);
    drawPaper(ctx, page, own);
    ctx.beginPath();
    ctx.rect(0, 0, page.w, page.h);
    ctx.clip();
    yield* itemSteps(ctx, items, own, { runs, pictures, area });
    ctx.restore();
  }
  ctx.restore();
}

/** The names of sections, which do not get smaller from far away. `view` and `area` as above. */
export function drawTitles(ctx, doc, view, area, env) {
  const titles = [...doc.atlas.of("title")].filter((t) => !env.hidden?.has(t.id));
  if (!titles.length) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(area.x, area.y, area.w, area.h);
  ctx.clip();
  ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
  for (const title of titles) drawItem(ctx, title, { ...env, pixels: view.scale });
  ctx.restore();
}

/** Small picture of the first page or the whole board. */
export async function thumbnail(doc, env, width = 320, height = 420) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const ctx = canvas.getContext("2d");
  const box = doc.isBoard ? doc.extent() && grow(doc.extent(), 40) : doc.rects.get(doc.pages[0].id);
  if (!box) return null; // an empty whiteboard
  const first = doc.isBoard ? null : doc.pages[0];
  if (first?.pdf) await preparePdfPicture(first.pdf, width);
  await loadImages(doc.itemsOn(first?.id));
  const near = doc.isBoard && box ? Math.min(width / box.w, 1) : 1;
  for (const clip of doc.itemsOn(first?.id).filter((i) => i.t === "clip").slice(0, 60)) await preparePdfPicture(clip, clip.w * near).catch(() => {});
  const scale = doc.isBoard ? Math.min(width / box.w, height / box.h, 1) : width / box.w;
  const view = { scale, x: width / 2 - (box.x + box.w / 2) * scale, y: doc.isBoard ? height / 2 - (box.y + box.h / 2) * scale : 0 };
  drawScene(ctx, doc, view, width, height, env);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}
