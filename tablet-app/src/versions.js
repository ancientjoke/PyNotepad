// Several versions of the same thing in one place.
//
// The version that is shown consists of ordinary items, marked with `g`, so every
// tool works on it. A frame { t: "alt", cur, v } remembers the others: v[i] holds
// the items of version i, and v[cur] is null because those are on the page.

import { grow, uid, union } from "./geometry.js";
import { boundsOf } from "./ink.js";

const PAD = 10;

export const letter = (index) => (index < 26 ? String.fromCharCode(65 + index) : String(index + 1));
export const membersOf = (doc, frame) => doc.items.filter((item) => item.g === frame.id);
export const framesOf = (doc) => [...doc.atlas.of("alt")];
const box = (items) => items.reduce((all, item) => union(all, boundsOf(item)), null);
const sameBox = (frame, b) => ({ ...frame, x: b.x, y: b.y, w: b.w, h: b.h });

/** Put items aside as version A. Version B starts empty, or as a copy to change. */
export function startVersions(doc, items, copy = false) {
  const id = uid(), area = grow(box(items), PAD), inside = items.map((item) => ({ ...item, g: id })), gone = new Set(items.map((i) => i.id));
  const frame = { id, t: "alt", ...area, cur: 1, v: [inside, null], ...(items[0].p ? { p: items[0].p } : {}) };
  const shown = copy ? inside.map((item) => ({ ...item, id: uid() })) : [];
  doc.apply({ items: [...doc.items.filter((i) => !gone.has(i.id)), frame, ...shown] });
  return frame;
}

function change(doc, frame, next, shown) {
  doc.apply({ items: [...doc.items.flatMap((i) => (i.id === frame.id ? (next ? [next] : []) : i.g === frame.id ? [] : [i])), ...shown] });
}

/** Everything that belongs to each version, the shown one included. */
export const allVersions = (doc, frame) => frame.v.map((items, i) => (i === frame.cur ? membersOf(doc, frame) : items));

export function showVersion(doc, frame, index) {
  if (index === frame.cur || !frame.v[index]) return;
  const v = allVersions(doc, frame), shown = v[index];
  v[index] = null;
  change(doc, frame, { ...frame, cur: index, v }, shown);
}

export function addVersion(doc, frame, copy = false) {
  const v = allVersions(doc, frame), shown = copy ? v[frame.cur].map((item) => ({ ...item, id: uid() })) : [];
  change(doc, frame, { ...frame, cur: v.length, v: [...v, null] }, shown);
}

const free = (items) => items.map(({ g, ...item }) => item);

/** Decide for one version; the others go away (undo brings them back). */
export function keepVersion(doc, frame, index = frame.cur) {
  change(doc, frame, null, free(allVersions(doc, frame)[index]));
}

export function removeVersion(doc, frame) {
  const v = allVersions(doc, frame).filter((_, i) => i !== frame.cur), index = Math.min(frame.cur, v.length - 1), shown = v[index];
  if (v.length < 2) return change(doc, frame, null, free(shown));
  v[index] = null;
  change(doc, frame, { ...frame, cur: index, v }, shown);
}

/**
 * New items that were made inside of a frame belong to the version that is shown.
 * Returns the items to add and the frames that have to grow with them.
 */
export function adopt(doc, items) {
  const frames = framesOf(doc), grown = new Map();
  if (!frames.length) return { items, grown };
  const next = items.map((item) => {
    const b = boundsOf(item), [x, y] = [b.x + b.w / 2, b.y + b.h / 2];
    const frame = frames.map((f) => grown.get(f.id) || f).reverse()
      .find((f) => (f.p || null) === (item.p || null) && x >= f.x - PAD && y >= f.y - PAD && x <= f.x + f.w + PAD && y <= f.y + f.h + PAD);
    if (!frame) return item;
    grown.set(frame.id, sameBox(frame, union(frame, grow(b, PAD / 2))));
    return { ...item, g: frame.id };
  });
  return { items: next, grown };
}

/** Copies for somewhere else: new names, and versions and folds stay together with what belongs to them. */
export function cloned(items, values = {}) {
  const names = new Map(items.map((i) => [i.id, uid()]));
  const copy = (item) => {
    const { g, fo, next, ...rest } = item, group = names.get(g), fold = names.get(fo), after = names.get(next);
    return { ...rest, ...values, id: names.get(item.id) || uid(), ...(group ? { g: group } : {}), ...(fold ? { fo: fold } : {}), ...(after ? { next: after } : {}), ...(item.v ? { v: item.v.map((v) => v && v.map(copy)) } : {}) };
  };
  return items.map(copy);
}
