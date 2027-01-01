// What stands out in a note: everything that was highlighted, and lines with a mark beside them.

import { contains, grow, uid, union } from "./geometry.js";
import { boundsOf } from "./ink.js";
import { lineOf } from "./boxes.js";

const pageOf = (i) => i.p || null, boxOf = (items) => items.reduce((all, i) => union(all, boundsOf(i)), null);
/** Marks for the margin: to ask, for the exam, to do. */
export const MARKS = [["ask", "Ask", "?", "#f77f00"], ["exam", "Exam", "!", "#d62828"], ["do", "To Do", "\u2713", "#2e9e44"]];
export const MARK = 24;

const order = (doc) => { const at = new Map(doc.pages.map((p, i) => [p.id, i])); return (a, b) => (at.get(a.page) ?? 0) - (at.get(b.page) ?? 0) || a.box.y - b.box.y || a.box.x - b.box.x; };

/** Everything below a highlighter: [{ page, c, box, items }], the color as it was chosen. Lines that follow each other are one piece. */
export function highlighted(doc) {
  const pieces = [];
  for (const m of doc.items.filter((i) => i.t === "marker").sort((a, b) => boundsOf(a).y - boundsOf(b).y)) {
    const b = grow(boundsOf(m), -0.3 * m.w - 1), page = pageOf(m), near = pieces.find((p) => p.page === page && p.c === m.c && p.parts.some((o) => {
      const across = Math.min(o.x + o.w, b.x + b.w) - Math.max(o.x, b.x), down = Math.min(o.y + o.h, b.y + b.h) - Math.max(o.y, b.y);
      return down > 0.5 * Math.min(o.h, b.h) ? across > -40 : across > 0.3 * Math.min(o.w, b.w) && down > -0.75 * m.w; // the next line, not the one after it
    }));
    if (near) { near.parts.push(b); near.box = union(near.box, b); } else pieces.push({ page, c: m.c, box: b, parts: [b] });
  }
  for (const piece of pieces) {
    const { page, parts } = piece, sheet = page && doc.pages.find((p) => p.id === page);
    piece.items = doc.atlas.near(page, piece.box).filter((i) => !["marker", "box", "fold", "mark", "tape", "alt"].includes(i.t) && !(i.lock && i.sheet) && parts.some((p) => { const b = boundsOf(i); return contains(grow(p, 2), b.x + b.w / 2, b.y + b.h / 2) || (["clip", "image"].includes(i.t) && contains(b, p.x + p.w / 2, p.y + p.h / 2)); }));
    const papers = piece.items.filter((i) => ["clip", "image"].includes(i.t) && boundsOf(i).h > piece.box.h * 2), ink = piece.items.filter((i) => !papers.includes(i));
    piece.box = grow(ink.length ? union(piece.box, boxOf(ink)) : piece.box, 3);
    // Of a PDF or picture only the part that was highlighted
    piece.items = [...papers.map((i) => part(i, piece.box)), ...(sheet?.pdf ? [{ id: uid(), t: "clip", file: sheet.pdf.file, page: sheet.pdf.page, ...(sheet.pdf.night === undefined ? {} : { night: sheet.pdf.night }), ...piece.box, crop: { ...piece.box } }] : []), ...ink];
  }
  return pieces.filter((p) => p.items.length).sort(order(doc)).map(({ parts, ...p }) => p);
}
/** A part of a piece of a PDF or of a picture, where it lies. */
function part(item, box) {
  const x = Math.max(item.x, box.x), y = Math.max(item.y, box.y), w = Math.min(item.x + item.w, box.x + box.w) - x, h = Math.min(item.y + item.h, box.y + box.h) - y;
  if (item.t !== "clip" && !item.size) return item;
  const whole = item.crop || item.size || { x: 0, y: 0, w: item.w, h: item.h }, k = (whole.w ?? item.w) / item.w, { lock, g, words, ...rest } = item;
  return { ...rest, id: uid(), x, y, w, h, crop: { x: (whole.x || 0) + (x - item.x) * k, y: (whole.y || 0) + (y - item.y) * k, w: w * k, h: h * k } };
}

/** The line of writing (or what else) at a height: what a mark beside it is about. */
export function lineBeside(doc, page, y, x = null) {
  const all = doc.itemsOn(page).filter((i) => !i.lock && !["marker", "box", "fold", "mark", "tape", "alt"].includes(i.t)), far = (i) => { const b = boundsOf(i), off = x === null ? 0 : x < b.x ? b.x - x : x > b.x + b.w ? x - b.x - b.w : 0; return Math.abs(b.y + b.h / 2 - y) + 0.25 * off; };
  const near = all.filter((i) => { const b = boundsOf(i); return y > b.y - 16 && y < b.y + b.h + 16; }).sort((a, b) => far(a) - far(b))[0];
  return near ? (near.t === "pen" ? lineOf(doc, near) : [near]) : [];
}

/** Where a mark for a line stands: at the left of it, beside other marks there. */
export function markFor(doc, line, [k, , , c]) {
  const b = boxOf(line), page = pageOf(line[0]), y = b.y + b.h / 2 - MARK / 2, taken = doc.itemsOn(page).filter((i) => i.t === "mark" && Math.abs(i.y - y) < MARK * 0.8).map((i) => i.x);
  let x = b.x - MARK - 14;
  while (taken.some((o) => Math.abs(o - x) < MARK)) x -= MARK + 4;
  return { id: uid(), t: "mark", k, c, x: page ? Math.max(3, x) : x, y, w: MARK, h: MARK, ...(page ? { p: page } : {}) };
}
/** All marks: [{ mark, page, box, items }] with the line beside each. */
export const marked = (doc) => [...doc.atlas.of("mark")].map((mark) => { const items = lineBeside(doc, pageOf(mark), mark.y + mark.h / 2, mark.x + mark.w), page = pageOf(mark); return { mark, page, items, box: items.length ? boxOf(items) : { x: mark.x, y: mark.y, w: 120, h: MARK } }; }).sort(order(doc));
