// Boxes for definitions, formulas, examples and exam hints, gaps for what one missed, and the next
// line of a calculation. Only what happens to the items; the bars and windows are in flow.js.
//
// A box: { t: "box", k: kind, n: name, c: color, x, y, w, h }. A gap is a box of the kind "gap" with
// `when`, and `a: [recording, seconds]` if sound was recorded.

import { contains, encloses, uid, union } from "./geometry.js";
import { boundsOf, linesOfWriting, moved } from "./ink.js";

export const KINDS = [["definition", "Definition", "#2f7de1"], ["formula", "Formula", "#2e9e44"], ["example", "Example", "#7c3aed"], ["exam", "Exam", "#d62828"]];
export const GAP = ["gap", "Missed", "#f77f00"];
export const RULE = 24;
const FREE = 34, SIDE = 36, FOOT = 16; // a free line in a box, the border of a page, and its lower end

const pageOf = (item) => item.p || null;
const boxOf = (items) => items.reduce((all, i) => union(all, boundsOf(i)), null);
const paperOf = (doc, page) => (page ? doc.pages.find((p) => p.id === page) : null);
const below = (b) => b.y + b.h;

/** What was written last. */
export const lastWritten = (doc) => { for (let i = doc.items.length - 1; i >= 0; i--) if (doc.items[i].t === "pen" && !doc.items[i].lock) return doc.items[i]; return null; };

/** The line of writing around a stroke, with everything in it; a column beside it is something else. */
export function lineOf(doc, stroke) {
  if (!stroke) return [];
  const b = boundsOf(stroke), page = pageOf(stroke), near = doc.atlas.near(page, { x: b.x - 1500, y: b.y - 50, w: 3000 + b.w, h: b.h + 100 }).filter((i) => i.t === "pen" && !i.lock);
  const line = linesOfWriting(near).find((l) => l.some((s) => s.id === stroke.id)) || [], at = line.findIndex((s) => s.id === stroke.id), gap = Math.max(46, 2.2 * median(line.map((s) => boundsOf(s).h)));
  if (at < 0) return [stroke];
  let [from, to, left, right] = [at, at, b.x, b.x + b.w];
  while (from > 0 && left - (boundsOf(line[from - 1]).x + boundsOf(line[from - 1]).w) < gap) { from--; left = Math.min(left, boundsOf(line[from]).x); }
  while (to < line.length - 1 && boundsOf(line[to + 1]).x - right < gap) { to++; right = Math.max(right, boundsOf(line[to]).x + boundsOf(line[to]).w); }
  const ink = line.slice(from, to + 1), box = boxOf(ink), have = new Set(ink.map((s) => s.id));
  // Typed text, formulas and marks in the same line belong to it
  const more = doc.atlas.near(page, box).filter((i) => !have.has(i.id) && !i.lock && !["tape", "box", "image", "clip", "pdf", "alt", "pen", "fold", "mark"].includes(i.t) && boundsOf(i).h < box.h * 2 && contains(box, boundsOf(i).x + boundsOf(i).w / 2, boundsOf(i).y + boundsOf(i).h / 2));
  return [...ink, ...more];
}
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1] || 0;

/** On ruled paper boxes begin and end on a line. */
export const ruledOf = (paper) => (paper && !paper.pdf ? { lined: RULE, grid: RULE, cornell: RULE, narrow: 18 }[paper.paper] || 0 : 0);
const onLine = (v, step) => (step ? Math.ceil(v / step - 0.01) * step : v);

/** What lies below a height in the same column. On a page the whole width is one column. */
function column(doc, page, box, from, without = new Set()) {
  const all = doc.itemsOn(page).filter((i) => !i.lock && !without.has(i.id) && boundsOf(i).y + boundsOf(i).h / 2 > from);
  if (page) return all;
  let [left, right] = [box.x - 20, box.x + box.w + 20], count = -1, found = [];
  while (found.length !== count) {
    count = found.length;
    found = all.filter((i) => { const b = boundsOf(i); return b.x < right && b.x + b.w > left; });
    for (const i of found) { const b = boundsOf(i); left = Math.min(left, b.x); right = Math.max(right, b.x + b.w); }
  }
  return found;
}

/**
 * Pushes away what is in the way of an area, down to a free place. Returns the moved items, or null
 * if the page is too full for that.
 */
export function cleared(doc, page, area, without = new Set(), space = 10) {
  const items = column(doc, page, area, area.y, without), top = Math.min(...items.map((i) => boundsOf(i).y)), by = below(area) + space - top;
  if (!items.length || by <= 0) return new Map();
  const paper = paperOf(doc, page), step = onLine(by, ruledOf(paper));
  if (paper && Math.max(...items.map((i) => below(boundsOf(i)))) + step > paper.h - 4) return null;
  return new Map(items.map((i) => [i.id, moved(i, 0, step)]));
}

/** The page after this one if there is room for something so high; otherwise the list of pages with a new one. */
function pageAfter(doc, page, height) {
  const i = doc.pages.findIndex((p) => p.id === page), next = doc.pages[i + 1];
  if (next && !next.pdf && endOf(doc, next.id) + height < next.h - FOOT) return { id: next.id, pages: null };
  const { pdf, ...like } = doc.pages[i], made = { ...like, id: uid(), ...(pdf ? { paper: "blank" } : {}) };
  return { id: made.id, pages: [...doc.pages.slice(0, i + 1), made, ...doc.pages.slice(i + 1)] };
}

/** The first height on a page below everything that is there. */
const endOf = (doc, page) => Math.max(48, ...doc.itemsOn(page).filter((i) => !i.lock).map((i) => below(boundsOf(i)) + 14));

/**
 * A place for something as wide as the page: where one tapped (`at`, in the world), below the last
 * writing if that can be seen (`seen` is what is on the screen), or below everything.
 */
export function roomFor(doc, h, { at = null, seen, width = 560 }) {
  // A box that was made after the last writing comes before the next one
  const newest = doc.items[doc.items.length - 1], last = newest?.t === "box" ? newest : lastWritten(doc), shown = last && !at && inView(doc, last, seen);
  const line = shown ? (last.t === "box" ? [last] : lineOf(doc, last)) : null, inside = line && (last.t === "box" ? last : holder(doc, line[0])), from = line && (inside || boxOf(line));
  if (doc.isBoard) {
    const w = Math.min(width, Math.max(260, seen.w * 0.75)), x = at ? at[0] : from ? (inside ? from.x : from.x - 16) : seen.x + (seen.w - w) / 2, y = at ? at[1] : from ? below(from) + 18 : seen.y + seen.h * 0.3, area = { x, y, w: inside ? inside.w : w, h };
    return { page: null, area, moves: cleared(doc, null, area) || new Map(), pages: null };
  }
  let page = at ? doc.nearestPage(at[1], at[0]) : from ? paperOf(doc, pageOf(last)) : doc.nearestPage(seen.y + seen.h / 2, seen.x + seen.w / 2), pages = null;
  const o = doc.origin(page.id), left = page.paper === "cornell" ? Math.round(page.w * 0.3) + 12 : SIDE;
  const step = ruledOf(page);
  h = onLine(h, step);
  let y = onLine(at ? at[1] - o.y : from ? below(from) + (step ? 4 : 14) : endOf(doc, page.id), step), area = { x: left, y, w: page.w - left - SIDE, h }, moves = y + h < page.h - FOOT ? cleared(doc, page.id, area) : null;
  if (!moves) {
    // No room here: below everything on this page, or on the next one
    y = onLine(endOf(doc, page.id), step);
    if (y + h > page.h - FOOT) { const next = pageAfter(doc, page.id, h + step); pages = next.pages; page = (pages || doc.pages).find((p) => p.id === next.id); y = pages ? 48 : onLine(endOf(doc, page.id), step); if (y + h > page.h - FOOT) y = Math.max(20, page.h - FOOT - h); }
    area = { ...area, y, w: page.w - left - SIDE };
    moves = new Map();
  }
  return { page: page.id, area, moves, pages };
}

const inView = (doc, item, seen) => { const b = doc.worldBounds(item); return b.x < seen.x + seen.w && b.x + b.w > seen.x && b.y < seen.y + seen.h && b.y + b.h > seen.y; };

/** The box in which something lies: the smallest one. */
export function holder(doc, item) {
  const b = boundsOf(item), [x, y] = [b.x + b.w / 2, b.y + b.h / 2];
  return [...doc.atlas.of("box")].filter((i) => pageOf(i) === pageOf(item) && i.id !== item.id && contains(i, x, y)).sort((a, c) => a.w * a.h - c.w * c.h)[0] || null;
}
/** Everything in a box. */
export const contentOf = (doc, box) => doc.atlas.near(pageOf(box), box).filter((i) => i.id !== box.id && encloses({ x: box.x - 4, y: box.y - 4, w: box.w + 8, h: box.h + 8 }, boundsOf(i)));

export const newBox = ([k, n, c], area, page, more = {}) => ({ id: uid(), t: "box", k, n, c, ...area, ...(page ? { p: page } : {}), ...more });

/** A box around things that are there; it lies below them. */
export function wrapped(doc, items, kind) {
  const page = pageOf(items[0]), b = boxOf(items), area = { x: b.x - 16, y: b.y - 30, w: Math.max(150, b.w + 32), h: b.h + 42 }, box = newBox(kind, area, page), at = doc.items.indexOf(items.reduce((first, i) => (doc.items.indexOf(i) < doc.items.indexOf(first) ? i : first)));
  return { box, items: [...doc.items.slice(0, at), box, ...doc.items.slice(at)] };
}

/** Writing in the last line of a box makes it longer, and what is below moves down. Returns what changes. */
export function grown(doc, item) {
  if (!["pen", "marker", "text", "shape", "fig"].includes(item.t) || !doc.atlas.of("box").size) return null;
  const box = holder(doc, item);
  if (!box || box.lock) return null;
  const paper = paperOf(doc, pageOf(box)), most = paper ? paper.h - 6 - box.y : Infinity, h = Math.min(most, onLine(below(boundsOf(item)) + (box.k === "gap" ? 10 : FREE), ruledOf(paper)) - box.y);
  if (h < box.h + 5) return null;
  const inside = new Set([box.id, item.id, ...contentOf(doc, box).map((i) => i.id)]), area = { x: box.x, y: box.y + box.h, w: box.w, h: h - box.h }, moves = cleared(doc, pageOf(box), area, inside) || new Map();
  return new Map([[box.id, { ...box, h }], ...moves]);
}

/** Copies a line below itself. Returns { items, pages, line } for the document, or null if there is none. */
export function nextLine(doc, chosen = []) {
  const line = chosen.length ? chosen : lineOf(doc, lastWritten(doc));
  if (!line.length) return null;
  const page = pageOf(line[0]), b = boxOf(line), paper = paperOf(doc, page), ruled = ruledOf(paper), ids = new Set(line.map((i) => i.id));
  // As far below as this line is below the one before, if that was a line of the same kind
  const before = doc.atlas.near(page, { x: b.x - 30, y: b.y - b.h * 2.6 - 10, w: b.w + 60, h: b.h * 2.6 + 10 }).filter((i) => i.t === "pen" && !ids.has(i.id) && below(boundsOf(i)) < b.y + b.h * 0.5), gap = before.length ? b.y - Math.max(...before.map((i) => below(boundsOf(i)))) : 0;
  const by = Math.max(b.h + 12, Math.min(b.h * 2.2, b.h + (gap > 4 ? gap : b.h * 0.45))), dy = ruled ? Math.ceil((by - 5) / ruled) * ruled : by;
  let area = { ...b, y: b.y + dy }, target = page, pages = null, moves = paper && below(area) > paper.h - 8 ? null : cleared(doc, page, area, ids, 4), move = [0, dy];
  if (!moves) {
    const to = (y) => [0, onLine(y - b.y, ruled)], end = to(endOf(doc, page)), fits = !paper || below(b) + end[1] < paper.h - 8;
    if (fits) move = end; else { const next = pageAfter(doc, page, b.h + ruled); [target, pages] = [next.id, next.pages]; move = to(pages ? 60 : endOf(doc, target)); }
    moves = new Map();
  }
  const copies = line.map((i) => { const { a, g, ...rest } = moved(i, ...move); return { ...rest, id: uid(), ...(target ? { p: target } : {}) }; }), copied = { items: doc.items.map((i) => moves.get(i.id) || i).concat(copies), pages, line: copies };
  // In a box, the box grows with it
  const box = !pages && target === page && holder(doc, line[0]);
  if (box) { const h = onLine(below(boxOf(copies)) + FREE, ruled) - box.y; if (h > box.h) copied.items = copied.items.map((i) => (i.id === box.id ? { ...i, h: Math.min(h, paper ? paper.h - 6 - box.y : h) } : i)); }
  return copied;
}

/** Boxes and gaps in the order in which one reads. */
export function boxesIn(doc) {
  const order = new Map(doc.pages.map((p, i) => [p.id, i]));
  return [...doc.atlas.of("box")].sort((a, b) => (order.get(a.p) ?? 0) - (order.get(b.p) ?? 0) || a.y - b.y || a.x - b.x);
}
