// Handwriting to text: for search in the background, and to convert on request.

import { boundsOf, linesOfWriting, pointsOf } from "./ink.js";
import { uid, union } from "./geometry.js";
import { textHeight, wrapText } from "./render.js";
import { settings } from "./settings.js";
import { canRecognize, downloadLanguage, languageReady, recognizeLine } from "./shell.js";

const ready = new Set();

/** Make sure the language is on the tablet. `tell` gets a message if it takes a while. */
export async function prepareLanguage(tell) {
  const language = settings.language;
  if (ready.has(language)) return;
  const slow = setTimeout(() => tell?.("Preparing handwriting recognition..."), 1200);
  const there = await languageReady(language).finally(() => clearTimeout(slow));
  if (there !== "yes") {
    tell?.("Downloading handwriting recognition once (about 20 MB)...");
    await downloadLanguage(language);
  }
  ready.add(language);
}

const boxOf = (strokes) => strokes.reduce((box, s) => union(box, boundsOf(s)), null);

async function readLine(strokes) {
  const box = boxOf(strokes);
  const texts = (await recognizeLine(settings.language, strokes.map((s) => pointsOf(s)), box.h)).map((t) => t.trim()).filter(Boolean);
  return { text: texts[0] || "", others: texts.slice(1), box };
}

const keyOf = (strokes) => {
  const { x, y, w } = boxOf(strokes);
  return [settings.language, ...strokes.map((s) => s.id.slice(0, 8)).sort(), Math.round(x), Math.round(y), Math.round(w)].join(":");
};

/** The line of writing to which a stroke belongs. */
export const lineWith = (strokes, id) => linesOfWriting(strokes).find((line) => line.some((s) => s.id === id)) || [];

/** Read one line; what is already known, or was corrected, is used again. */
export async function readOne(doc, page, strokes) {
  const place = page ?? "board", key = keyOf(strokes), known = doc.writing[place]?.find((line) => line.key === key);
  return known || { ...(await readLine(strokes)), key };
}

/** The user chose another reading of a line. */
export function correct(doc, page, line, text) {
  const place = page ?? "board", rest = (doc.writing[place] || []).filter((l) => l.key !== line.key);
  const next = { ...line, text, others: [line.text, ...line.others.filter((t) => t !== text)] };
  doc.writing = { ...doc.writing, [place]: [...rest, next].sort((a, b) => a.box.y - b.box.y) };
  return next;
}

/** Text of handwriting, one entry per line. Lines that did not change are not read again. */
export async function readWriting(strokes, known = []) {
  const before = new Map(known.map((line) => [line.key, line]));
  const lines = [];
  for (const line of linesOfWriting(strokes)) {
    const key = keyOf(line);
    lines.push(before.get(key) || { ...(await readLine(line)), key });
  }
  return lines.filter((line) => line.text);
}

/** Read pages again on which something was written, so that search finds it. */
export async function updateWriting(doc) {
  if (!canRecognize()) return false;
  if ((await languageReady(settings.language)) !== "yes") return false; // never download unasked
  let changed = false;
  for (const id of doc.isBoard ? [null] : doc.pages.map((p) => p.id)) {
    const strokes = doc.itemsOn(id).filter((i) => i.t === "pen"), key = id ?? "board";
    const known = doc.writing[key] || [];
    if (!strokes.length && !known.length) continue;
    const lines = await readWriting(strokes, known);
    if (lines.length !== known.length || lines.some((line, i) => line.key !== known[i].key)) {
      doc.writing = { ...doc.writing, [key]: lines };
      changed = true;
    }
  }
  return changed;
}

/** Replace strokes by typed text of about the same size in the same place. */
export async function convertToText(doc, strokes) {
  const lines = await readWriting(strokes, doc.writing[strokes[0].p ?? "board"]);
  if (!lines.length) return [];
  const box = boxOf(strokes), page = strokes[0].p;
  const middle = lines.map((l) => l.box.h).sort((a, b) => a - b)[Math.floor(lines.length / 2)];
  const size = Math.max(10, Math.min(48, Math.round(middle * 0.72)));
  const text = lines.map((l) => l.text).join("\n");
  const room = doc.isBoard ? Infinity : doc.pages.find((p) => p.id === page).w - box.x - 4;
  let width = Math.max(box.w, 60);
  while (width < room && wrapText(text, size, width).length > lines.length) width += 20;
  const item = {
    id: uid(), t: "text", x: box.x, y: box.y, w: Math.round(Math.min(width, room)), h: 0, text, size, c: strokes[0].c,
    ...(page ? { p: page } : {}), ...(strokes[0].g ? { g: strokes[0].g } : {}),
  };
  item.h = textHeight(item);
  const gone = new Set(strokes.map((s) => s.id));
  doc.apply({ items: [...doc.items.filter((i) => !gone.has(i.id)), item] });
  return [item];
}
