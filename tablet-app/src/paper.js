// Exams: the paper lies on a whiteboard of its own. Each question that is cut out of it gets
// another whiteboard, and a card at the right of the paper that shows it and leads there.
//
// Items on the paper: pages are locked clips with `sheet`; a card is a "pdf" item with
// `q: { name, box }`; the frame around a question on the paper has `of`, the id of its whiteboard.

import { encloses, grow, intersects, uid, union } from "./geometry.js";
import { boundsOf, moved } from "./ink.js";
import { HEADER } from "./render.js";

export const CARD = { w: 330, h: 150 + HEADER };
const GAP = 22, AWAY = 70;
export const STATES = { "": ["To Do", ""], again: ["Practice Again", "#f77f00"], done: ["Done", "#2e9e44"] };

/** Groups (a page and what is written on it) below each other. */
export function sheets(groups) {
  const items = [];
  let y = 0;
  for (const [piece, ...notes] of groups) {
    const b = boundsOf(piece), dy = y - b.y, id = uid();
    items.push({ ...moved(piece, -b.x, dy), id, lock: true, sheet: true }, ...notes.map((n) => ({ ...moved(n, -b.x, dy), id: uid() })));
    y += b.h + GAP;
  }
  return items;
}

export const cardsOf = (doc) => doc.items.filter((i) => i.t === "pdf" && i.q).sort((a, b) => a.q.box.y - b.q.box.y || a.q.box.x - b.q.box.x);
export const paperBox = (doc) => doc.items.filter((i) => i.sheet).reduce((box, i) => union(box, boundsOf(i)), null) || { x: 0, y: 0, w: 595, h: 842 };

/** Cards at the right of the paper: evenly one below the other, or each beside its question. */
export function placedCards(cards, paper, side = "column", heights = new Map()) {
  const x = paper.x + paper.w + AWAY, placed = new Map();
  let y = paper.y;
  for (const card of [...cards].sort((a, b) => a.q.box.y - b.q.box.y || a.q.box.x - b.q.box.x)) {
    const top = side === "beside" ? Math.max(y, card.q.box.y) : y;
    const tall = heights.get(card.doc) || CARD.h;
    placed.set(card.id, { ...card, x, y: top, w: CARD.w, h: tall });
    y = top + tall + GAP;
  }
  return placed;
}

/** What lies under some boxes of a whiteboard with pages of PDFs, one piece below the other. */
export function cutBoard(doc, boxes, { notes = true } = {}) {
  const result = [];
  let y = 0;
  for (const box of boxes) {
    for (const sheet of doc.items.filter((i) => ["clip", "image"].includes(i.t) && intersects(boundsOf(i), box)).sort((a, b) => a.y - b.y)) {
      const l = Math.max(box.x, sheet.x), t = Math.max(box.y, sheet.y), w = Math.min(box.x + box.w, sheet.x + sheet.w) - l, h = Math.min(box.y + box.h, sheet.y + sheet.h) - t;
      if (w < 12 || h < 12) continue;
      const whole = sheet.crop || sheet.size || { x: 0, y: 0, w: sheet.w, h: sheet.h }, k = whole.w / sheet.w, area = { x: l, y: t, w, h };
      const { lock, g, sheet: _, words, ...rest } = sheet;
      result.push({ ...rest, id: uid(), x: 0, y, w, h, crop: { x: whole.x + (l - sheet.x) * k, y: whole.y + (t - sheet.y) * k, w: w * k, h: h * k } });
      if (notes) for (const item of doc.items) if (!item.sheet && !item.q && !item.of && item.t !== "alt" && encloses(grow(area, 6), boundsOf(item))) { const { g: __, lock: ___, ...own } = moved(item, -l, y - t); result.push({ ...own, id: uid() }); }
      y += h + 4;
    }
  }
  return result;
}

/** The frame that shows on the paper what belongs to a question. */
export const COLOR = { "": "#4c8dff", again: "#f77f00", done: "#2e9e44" };
export const frameOf = (box, name, of, state = "") => ({ id: uid(), t: "shape", s: "rect", c: COLOR[state], w0: 1.4, ...box, mark: true, lock: true, label: name, of });

/** The next number, after the highest one there is. */
export const nextName = (cards) => String(Math.max(0, ...cards.map((c) => parseInt(c.q.name, 10) || 0)) + 1);

/** A card is as high as what is on the whiteboard needs, within limits. */
export const heightFor = (extent) => (extent ? Math.round(Math.max(76, Math.min(300, ((extent.h + 28) / (extent.w + 28)) * CARD.w))) + HEADER : CARD.h);

/** "4 min", or nothing before the first minute is over. */
export const minutes = (seconds = 0) => (seconds >= 3600 ? `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min` : seconds >= 60 ? `${Math.floor(seconds / 60)} min` : "");
