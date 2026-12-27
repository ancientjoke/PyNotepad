// Things on a whiteboard in pieces that belong together, and what was removed from it.

import { encloses, grow, intersects, union } from "./geometry.js";
import { boundsOf } from "./ink.js";
import { drawItem } from "./render.js";
import { h } from "./ui.js";

export const boxOf = (items) => items.reduce((box, item) => union(box, boundsOf(item)), null);

/** Items in groups: what is near each other, and everything that lies on a page or picture. */
export function chunksOf(items, gap = 26, most = 80) {
  const shown = items.filter((i) => i.t !== "alt"), boxes = shown.map(boundsOf);
  for (; ; gap *= 1.7) {
    // Joined from left to right, so that only neighbours are compared
    const parent = shown.map((_, i) => i), root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const order = shown.map((_, i) => i).sort((a, b) => boxes[a].x - boxes[b].x);
    let active = [];
    for (const i of order) {
      const box = grow(boxes[i], gap);
      active = active.filter((k) => boxes[k].x + boxes[k].w >= box.x);
      for (const k of active) if (intersects(boxes[k], box)) parent[root(k)] = root(i);
      active.push(i);
    }
    const groups = new Map();
    shown.forEach((item, i) => { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(item); });
    if (groups.size <= most || gap > 2000) return [...groups.values()].sort((a, b) => { const p = boxOf(a), q = boxOf(b); return p.y - q.y || p.x - q.x; });
  }
}

/** What is meant by an area: everything that is mostly in it. */
export function within(items, area) {
  return items.filter((item) => {
    const b = boundsOf(item);
    if (encloses(area, b)) return true;
    const w = Math.min(area.x + area.w, b.x + b.w) - Math.max(area.x, b.x), t = Math.min(area.y + area.h, b.y + b.h) - Math.max(area.y, b.y);
    return w > 0 && t > 0 && w * t >= 0.5 * b.w * b.h;
  });
}

/** What was deleted from a document and is not there any more, step by step, the last one first. */
export function removedPieces(doc) {
  const present = new Set(doc.items.map((i) => i.id)), pages = new Set(doc.pages.map((p) => p.id)), seen = new Set(), pieces = [];
  for (const { before, after } of [...doc.undoStack].reverse()) {
    if (before.items === after.items) continue;
    const left = new Set(after.items.map((i) => i.id)), known = new Set(before.items.map((i) => i.id));
    // Lines that were cut into parts are not a piece: their parts are still there
    if (after.items.some((i) => !known.has(i.id))) continue;
    const items = before.items.filter((i) => !left.has(i.id) && !present.has(i.id) && !seen.has(i.id) && (!i.p || pages.has(i.p)));
    items.forEach((i) => seen.add(i.id));
    if (items.length) pieces.push(items);
    if (pieces.length >= 60) break;
  }
  return pieces;
}

/** A small picture of some items. */
export function pictureOfItems(items, env, w = 148, height = 92) {
  const canvas = h("canvas", { width: w * 2, height: height * 2, style: { width: `${w}px`, height: `${height}px` } }), box = boxOf(items);
  if (!box) return canvas;
  const ctx = canvas.getContext("2d"), room = grow(box, 8), scale = Math.min((w * 2) / room.w, (height * 2) / room.h, 3);
  canvas.draw = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, w - (room.x + room.w / 2) * scale, height - (room.y + room.h / 2) * scale);
    for (const item of items) drawItem(ctx, item, { ...env, pixels: scale, onPaper: false, hidden: null });
  };
  canvas.draw();
  return canvas;
}
