// Folding: what belongs to a heading disappears below it and comes back with a tap. The heading gets
// an item { t: "fold", x, y, w, h, open, v: [hidden items], by, n: lines, m: drawings }. While it is
// closed, `v` holds what is hidden, in its places relative to the heading, and everything below has
// moved up by `by`. What belongs to an open one carries its id in `fo`, and `next` is the first item
// that comes after it: what is written before that one belongs to the fold as well. A fold can lie
// in another one, whose id it then has in `fo`; it is closed before that one closes.
//
// What has no room on a page any more goes on to pages that were made for it. Such a page has
// `over`: [its own id, the first page, how far below it would be there]. Together they are one long
// page that is laid out again whenever a fold opens or closes, and pages that are empty then go.
// (A copy of such a page has another id, and so it is a page like any other.)

import { ruledOf } from "./boxes.js";
import { uid } from "./geometry.js";
import { boundsOf, linesOfWriting, moved } from "./ink.js";

const pageOf = (i) => i.p || null, low = (b) => b.y + b.h;
const join = (boxes) => { const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y)); return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map(low)) - y }; };
const boxOf = (items) => join(items.map(boundsOf));
export const SIGN = 26; // room for the triangle at the left
export const foldsIn = (doc) => [...doc.atlas.of("fold")];

/** "14 lines", "9 lines, 1 drawing": what is in a fold. */
export function countOf(items) {
  const ink = items.filter((i) => i.t === "pen"), drawn = items.filter((i) => ["image", "clip", "pdf", "plot", "fig", "shape"].includes(i.t) && !i.tex).length, tall = ink.map((i) => boundsOf(i).h).sort((a, b) => a - b)[Math.floor(ink.length / 2)] || 0, lines = (ink.length ? linesOfWriting(ink).filter((l) => l.some((i) => boundsOf(i).h > 0.5 * tall)).length : 0) + items.filter((i) => i.t === "text" || i.t === "note" || i.tex).length;
  const inner = items.filter((i) => i.t === "fold" && !i.open);
  return { n: lines + inner.reduce((sum, i) => sum + i.n, 0), m: drawn + inner.reduce((sum, i) => sum + i.m, 0) };
}
export const words = ({ n, m }) => [n && `${n} ${n === 1 ? "line" : "lines"}`, m && `${m} ${m === 1 ? "drawing" : "drawings"}`].filter(Boolean).join(", ") || "empty";

/** What is below a height in the same column; on a page the whole width counts. */
function under(column, page, box, from, without) {
  const all = column.filter((i) => !i.lock && !without.has(i.id) && boundsOf(i).y + boundsOf(i).h / 2 > from);
  if (page) return all;
  let [left, right, count, found] = [box.x - 20, box.x + box.w + 20, -1, []];
  while (found.length !== count) {
    count = found.length;
    found = all.filter((i) => { const b = boundsOf(i); return b.x < right && b.x + b.w > left; });
    for (const i of found) { const b = boundsOf(i); left = Math.min(left, b.x); right = Math.max(right, b.x + b.w); }
  }
  return found;
}

const top = (i) => boundsOf(i).y, middle = (i) => { const b = boundsOf(i); return b.y + b.h / 2; }, TOP = 48;

/** A page with those that were made for what had no room on it, the first one first. */
function sheetsOf(doc, page) {
  const get = (id) => doc.pages.find((p) => p.id === id), first = (p) => (p.over?.[0] === p.id && get(p.over[1])) || p, root = first(get(page));
  return [root, ...doc.pages.filter((p) => p !== root && first(p) === root)];
}

/** What can move on a page and the ones made for it, as if it were one page without an end. `far`: what is not on the first one. */
function columnOf(doc, page) {
  if (!page) return { sheets: null, step: 0, column: doc.itemsOn(null) };
  const sheets = sheetsOf(doc, page), step = ruledOf(sheets[0]), column = [], far = new Set();
  let end = -Infinity;
  for (const sheet of sheets) {
    const own = doc.itemsOn(sheet.id).filter((i) => !i.lock), less = sheet === sheets[0] || !own.length ? 0 : Math.max(sheet.over[2], upTo(end + 4 - Math.min(...own.map(top)), step));
    for (const i of own) { const here = less ? { ...moved(i, 0, less), p: sheets[0].id } : i; column.push(here); if (sheet !== sheets[0]) far.add(i.id); end = Math.max(end, low(boundsOf(here))); }
  }
  return { sheets, step, column, far };
}
const upTo = (v, step) => (step ? Math.ceil(v / step) * step : v), downTo = (v, step) => (step ? Math.floor(v / step + 0.001) * step : v);

/** What does not end above a height. Lines stay in one piece; the second answer is for a page that hangs together as a whole. */
function beyond(items, end, least) {
  const over = items.filter((i) => low(boundsOf(i)) > end), together = new Set(over);
  for (let count = -1; count !== together.size && together.size;) {
    count = together.size;
    const cut = Math.min(...[...together].map(top));
    for (const i of items) if (middle(i) > cut) together.add(i);
  }
  return [[...together], over.filter((i) => top(i) >= least)].find((list) => list.length && Math.min(...list.map(top)) >= least);
}

/** Puts a long page back on real ones. What is above the fold on the first one stays. Returns { items, pages } of the document. */
function laid(doc, { sheets, step, far }, column, gone, { id: fold, y: from }) {
  const put = new Map();
  let { pages } = doc;
  if (!sheets) for (const i of column) put.set(i.id, i);
  else {
    const [root, ...spare] = sheets, { pdf, over: _, ...like } = root, used = new Set();
    let [sheet, here, less] = [root, column, 0];
    for (let n = 0; n < 60; n++) {
      const out = beyond(here.filter((i) => n || far.has(i.id) || middle(i) > from), sheet.h - 2, TOP + Math.max(1, step)), on = new Set((out || []).map((i) => i.id));
      for (const i of here) if (!on.has(i.id)) put.set(i.id, i.p === sheet.id || (!i.p && !sheet.id) ? i : { ...i, p: sheet.id });
      used.add(sheet.id);
      if (!out) break;
      const up = step ? downTo(Math.min(...out.map(top)) - TOP, step) : Math.min(...out.map(top)) - TOP, old = spare.shift(), id = old?.id || uid(), next = { ...(old || { ...like, ...(pdf ? { paper: "blank" } : {}) }), id, over: [id, root.id, less += up] }, at = pages.findIndex((p) => p.id === sheet.id) + 1;
      pages = old ? pages.map((p) => (p.id === id ? next : p)) : [...pages.slice(0, at), next, ...pages.slice(at)];
      here = out.map((i) => moved(i, 0, -up));
      sheet = next;
    }
    const empty = new Set(spare.filter((p) => !used.has(p.id) && !doc.itemsOn(p.id).some((i) => i.lock)).map((p) => p.id));
    if (empty.size) pages = pages.filter((p) => !empty.has(p.id));
  }
  const known = new Set(doc.items.map((i) => i.id)), more = [...put.values()].filter((i) => !known.has(i.id));
  return { items: doc.items.filter((i) => !gone.has(i.id)).flatMap((i) => (i.id === fold ? [put.get(i.id), ...more] : [put.get(i.id) || i])).concat(known.has(fold) ? [] : more), pages: pages === doc.pages ? null : pages };
}

/** The first line of some items is the heading, the rest is what folds. Null if there is nothing below it. */
export function parted(items) {
  const ink = items.filter((i) => i.t === "pen"), typed = items.filter((i) => i.t === "text" || i.t === "title" || i.tex), top = [...typed].sort((a, b) => a.y - b.y)[0], lines = ink.length ? linesOfWriting(ink) : [], first = lines[0], ahead = top && (!first || low(boundsOf(top)) < boxOf(first).y + boxOf(first).h / 2);
  const head = ahead ? [top] : first || [];
  if (!head.length) return null;
  const b = boxOf(head), middle = b.y + b.h / 2, more = items.filter((i) => !head.includes(i) && boundsOf(i).y + boundsOf(i).h / 2 > low(b) - 2), beside = items.filter((i) => !head.includes(i) && !more.includes(i));
  return more.length ? { head: [...head, ...beside], rest: more, middle } : null;
}

/** Makes a fold out of chosen items and closes it. Returns { items, pages, fold } or null. */
export function folded(doc, chosen) {
  const pick = new Set(chosen.filter((i) => !i.lock).map((i) => i.id)), page = pageOf(chosen[0] || {});
  let now = shown(doc, doc.items);
  const take = (next) => { if (next) now = shown({ pages: next.pages || now.pages }, next.items); return Boolean(next); };
  for (let n = 0; n < 60; n++) {
    const long = columnOf(now, page), { column, sheets } = long, parts = parted(column.filter((i) => pick.has(i.id)));
    if (!parts) return null;
    const b = boxOf(parts.head), whole = boxOf([...parts.head, ...parts.rest]), folds = column.filter((i) => i.t === "fold");
    // A fold this heading has already becomes part of the new one, and folds further down stay one piece
    const same = folds.find((f) => f.y < parts.middle && low(f) > parts.middle && f.x < b.x + b.w && f.x + f.tx > b.x);
    if (same) { const had = (same.open ? inside(column, same) : same.v[0]).map((i) => i.id); take(unfolded(now, same)); had.forEach((id) => pick.add(id)); pick.delete(same.id); continue; }
    const within = folds.filter((f) => pick.has(f.id) || (f.y > b.y && middle(f) < low(whole) && f.x < whole.x + whole.w && f.x + f.w > whole.x)), open = within.find((f) => f.open);
    within.forEach((f) => pick.add(f.id));
    if (open) { if (!take(closed(now, open))) take(unfolded(now, open)); continue; }
    if (within.some((f) => !parts.rest.includes(f) && f.y > b.y)) continue;
    const id = uid(), rest = new Set(parts.rest.map((i) => i.id)), owner = folds.find((f) => f.open && inside(column, f).includes(parts.head[0]))?.id;
    // Only what was chosen, even if the next line is close
    const next = under(column, sheets, whole, low(whole) - 2, new Set([...rest, ...parts.head.map((i) => i.id)])).sort((m, o) => top(m) - top(o))[0]?.id;
    const fold = { id, next, t: "fold", c: "#1f6feb", x: b.x - SIGN, y: b.y - 3, w: b.w + SIGN + 118, h: b.h + 6, tx: b.w + SIGN + 8, open: true, by: 0, v: [[]], n: 0, m: 0, ...(sheets ? { p: sheets[0].id } : {}), ...(owner ? { fo: owner } : {}) };
    return { fold, ...shut(now, long, [...column.map((i) => (rest.has(i.id) ? { ...i, fo: id } : i)), fold], fold, now.pages === doc.pages ? null : now.pages) };
  }
  return null;
}
/** Folds whose heading was changed: where they are then, with what is hidden in them. */
export function followed(folds, changes, items) {
  const next = new Map();
  for (const f of folds) {
    const head = items.filter((i) => i.t === "pen" && pageOf(i) === pageOf(f) && middle(i) > f.y && middle(i) < low(f) && boundsOf(i).x > f.x && boundsOf(i).x < f.x + f.tx);
    if (!head.some((i) => changes.has(i.id))) continue;
    const b = boxOf(head.map((i) => changes.get(i.id) || i)), was = boxOf(head);
    next.set(f.id, { ...moved(f, b.x - was.x, low(b) - low(was)), y: b.y - 3, w: f.w - was.w + b.w, h: b.h + 6, tx: b.w + SIGN + 8 });
  }
  return next;
}

/** A view of a document with other items, for several changes one after the other. */
const shown = (doc, items) => ({ itemsOn: (page) => items.filter((i) => pageOf(i) === (page || null)), items, pages: doc.pages });

/** What belongs to an open fold: what it had, and what was written there since. */
export const contentOf = (doc, fold) => { const { column } = columnOf(doc, pageOf(fold)); return inside(column, column.find((i) => i.id === fold.id)); };
function inside(column, fold) {
  const mine = column.filter((i) => i.fo === fold.id);
  if (!mine.length) return [];
  const b = boxOf(mine), next = Math.min(Infinity, ...column.filter((i) => i.t === "fold" && i.id !== fold.id && i.fo !== fold.id && i.y > fold.y + fold.h / 2 && i.x < b.x + b.w && i.x + i.w > b.x).map((i) => i.y));
  const after = fold.next && column.find((i) => i.id === fold.next), stop = after ? top(after) : Infinity;
  const here = (i) => { const o = boundsOf(i), x = o.x + o.w / 2, y = o.y + o.h / 2; return y > fold.y + fold.h - 2 && y < Math.min(next, stop, low(b) + 34) && x > Math.min(b.x, fold.x) - 20 && x < Math.max(b.x + b.w, fold.x + fold.w) + 160; };
  // A fold between the heading and the end of what belongs to it does as well
  const between = (i) => i.t === "fold" && i.y > fold.y + fold.h / 2 && middle(i) < low(b) && i.x < b.x + b.w && i.x + i.w > b.x;
  return column.filter((i) => i.id !== fold.id && !i.lock && (i.fo === fold.id || (!i.fo && i.t !== "fold" && here(i)) || between(i)));
}

/** The items (and pages) of the document after a fold was closed, or null if there is nothing in it. */
export function closed(doc, { id, p }) {
  let now = doc, pages = null;
  for (;;) {
    const long = columnOf(now, p || null), fold = long.column.find((i) => i.id === id), inner = inside(long.column, fold).find((i) => i.t === "fold" && i.open);
    if (!inner) return shut(now, long, long.column, fold, pages);
    const next = closed(now, { ...inner, p }) || unfolded(now, inner);
    pages = next.pages || pages;
    now = shown({ pages: pages || doc.pages }, next.items);
    p = pageOf(now.items.find((i) => i.id === id));
  }
}
function shut(doc, long, column, fold, pages) {
  const { sheets, step } = long, content = inside(column, fold), gone = new Set(content.map((i) => i.id));
  if (!content.length) return null;
  const end = low(boxOf(content)), after = under(column, sheets, boxOf([fold, ...content]), end - 2, new Set([fold.id, ...gone])), start = fold.y + fold.h, up = new Set(after.map((i) => i.id));
  const by = after.length ? Math.max(0, downTo(Math.min(end - start + 4, Math.min(...after.map(top)) - start - 6), step)) : Math.max(0, upTo(end - start, step));
  const made = { ...fold, open: false, by, v: [content.map(({ fo, ...o }) => o)], ...countOf(content) };
  const next = laid(doc, long, column.filter((i) => !gone.has(i.id)).map((i) => (i.id === fold.id ? made : up.has(i.id) ? moved(i, 0, -by) : i)), gone, fold);
  return { items: next.items, pages: next.pages || pages };
}

/** The items (and pages) of the document after a fold was opened. */
export function opened(doc, { id, p }) {
  const long = columnOf(doc, p || null), { column, sheets, step } = long, fold = column.find((i) => i.id === id), content = (fold.v[0] || []).map((o) => ({ ...o, fo: id, ...(sheets ? { p: sheets[0].id } : {}) }));
  const after = under(column, sheets, boxOf([fold, ...content]), fold.y + fold.h - 2, new Set([id])), down = new Set(after.map((i) => i.id)), first = [...after].sort((a, b) => top(a) - top(b))[0];
  // If something was written close below it meanwhile, that goes further down
  const short = first && content.length ? low(boxOf(content)) - middle(first) - fold.by : 0, by = fold.by + (short > 0 ? upTo(short + boundsOf(first).h / 2 + 6, step) : 0);
  return laid(doc, long, [...column.map((i) => (i.id === id ? { ...fold, open: true, v: [[]], by: 0, next: first?.id } : down.has(i.id) ? moved(i, 0, by) : i)), ...content], new Set(), fold);
}

/** All folds open or closed, such as before something is saved as a PDF. Returns { items, pages }. */
export function all(doc, open) {
  let now = { items: doc.items, pages: doc.pages };
  const done = new Set();
  // Those inside of others show up when these open
  for (let fold; (fold = now.items.find((i) => i.t === "fold" && Boolean(i.open) !== open && !done.has(i.id)));) {
    done.add(fold.id);
    const next = (open ? opened : closed)(shown({ pages: now.pages }, now.items), fold);
    if (next) now = { items: next.items, pages: next.pages || now.pages };
  }
  return now;
}
/** The fold goes, what belongs to it stays. */
export function unfolded(doc, fold) {
  const { items, pages } = fold.open ? { items: doc.items, pages: null } : opened(doc, fold);
  return { items: items.filter((i) => i.id !== fold.id).map((i) => { if (i.fo !== fold.id) return i; const { fo, ...rest } = i; return fold.fo ? { ...rest, fo: fold.fo } : rest; }), pages };
}
