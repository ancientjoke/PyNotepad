// Finds what lies at a place without looking at everything: a board can hold tens of
// thousands of lines. The atlas follows the list of items from one change to the next.

import { intersects, union } from "./geometry.js";
import { paintedBounds } from "./ink.js";

const CELL = 256, MANY = 60; // items that cover more cells than this are always looked at
const SPECIAL = ["tape", "alt", "title", "image", "clip", "pdf", "box", "fold", "mark"];

/** Where two lists differ: what was between the same start and the same end. */
export function difference(before, after) {
  let start = 0, a = before.length, b = after.length;
  while (start < a && start < b && before[start] === after[start]) start++;
  while (a > start && b > start && before[a - 1] === after[b - 1]) { a--; b--; }
  return { start, end: a, removed: before.slice(start, a), added: after.slice(start, b) };
}

/** Items that are in only one of two lists. */
export function changedItems(before, after) {
  const { removed, added } = difference(before, after), old = new Set(removed), fresh = new Set(added);
  return [...removed.filter((i) => !fresh.has(i)), ...added.filter((i) => !old.has(i))];
}

const cellOf = (v) => Math.max(-32768, Math.min(32767, Math.floor(v / CELL)));
const nameOf = (cx, cy) => (cx + 32768) * 65536 + cy + 32768;

export class Atlas {
  constructor() {
    this.rebuild([]);
  }

  rebuild(items) {
    this.items = items;
    this.entries = new Map(); // item -> { item, key, page, cells }
    this.pages = new Map(); // page id or null -> { cells, all, wide }
    this.special = Object.fromEntries(SPECIAL.map((t) => [t, new Set()]));
    this.box = undefined;
    this.paperList = null;
    items.forEach((item, i) => this.enter(item, i));
  }

  /** Follow a change. Keys give the order; new items get keys between their neighbors. */
  follow(items) {
    if (items === this.items) return this;
    const { start, end, removed, added } = difference(this.items, items), before = this.items;
    const low = start ? this.entries.get(before[start - 1])?.key : -1, high = end < before.length ? this.entries.get(before[end])?.key : low + added.length + 1, step = (high - low) / (added.length + 1);
    if (removed.length + added.length > 200 + before.length / 2 || !(step > 1e-7)) { this.rebuild(items); return this; }
    this.items = items;
    for (const item of removed) this.leave(item);
    added.forEach((item, i) => this.enter(item, low + step * (i + 1)));
    // What was only added makes the extent larger; anything else needs a new look
    if (removed.length) this.box = undefined;
    return this;
  }

  enter(item, key) {
    const id = item.p || null, b = paintedBounds(item);
    let page = this.pages.get(id);
    if (!page) this.pages.set(id, (page = { cells: new Map(), all: new Set(), wide: new Set() }));
    const entry = { item, key, page, box: b, cells: [] }, [x0, y0, x1, y1] = [cellOf(b.x), cellOf(b.y), cellOf(b.x + b.w), cellOf(b.y + b.h)];
    this.entries.set(item, entry);
    page.all.add(entry);
    // Titles are drawn larger than they are when one looks from far away
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MANY || item.t === "title") page.wide.add(entry);
    else for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const name = nameOf(x, y);
      let cell = page.cells.get(name);
      if (!cell) page.cells.set(name, (cell = new Set()));
      cell.add(entry);
      entry.cells.push(name);
    }
    this.special[item.t]?.add(item);
    if (item.t === "image" || item.t === "clip") this.paperList = null;
    if (this.box !== undefined) this.box = union(this.box, b); // null is an empty board, undefined not known
  }

  leave(item) {
    const entry = this.entries.get(item);
    if (!entry) return;
    this.entries.delete(item);
    entry.page.all.delete(entry);
    entry.page.wide.delete(entry);
    for (const name of entry.cells) { const cell = entry.page.cells.get(name); cell.delete(entry); if (!cell.size) entry.page.cells.delete(name); }
    this.special[item.t]?.delete(item);
    if (item.t === "image" || item.t === "clip") this.paperList = null;
  }

  /** Items on a page (null for a board) that touch an area, in the order in which they are drawn. */
  near(id, area) {
    const page = this.pages.get(id || null);
    if (!page) return [];
    const found = new Set(), [x0, y0, x1, y1] = [cellOf(area.x), cellOf(area.y), cellOf(area.x + area.w), cellOf(area.y + area.h)];
    const touches = (entry) => { if (entry.item.t === "title" || intersects(entry.box, area)) found.add(entry); };
    if ((x1 - x0 + 1) * (y1 - y0 + 1) >= page.cells.size) {
      // Nearly everything is in view: the list is already in order
      if (page.all.size === this.items.length) return this.items.filter((item) => item.t === "title" || intersects(this.entries.get(item).box, area));
      page.all.forEach(touches);
    } else {
      page.wide.forEach(touches);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) page.cells.get(nameOf(x, y))?.forEach(touches);
    }
    return [...found].sort((a, b) => a.key - b.key).map((entry) => entry.item);
  }

  /** All items of a kind that is rare but matters: covers, versions, titles, pictures. */
  of(kind) {
    return this.special[kind];
  }

  /** Pictures and pieces of PDFs; the same list until one of them changes. */
  get papers() {
    return (this.paperList ??= [...this.special.image, ...this.special.clip].filter((i) => !i.night));
  }

  /** What a board covers, or null if it is empty. */
  get extent() {
    if (this.box === undefined) {
      let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const { box } of this.entries.values()) { l = Math.min(l, box.x); t = Math.min(t, box.y); r = Math.max(r, box.x + box.w); b = Math.max(b, box.y + box.h); }
      this.box = l > r ? null : { x: l, y: t, w: r - l, h: b - t };
    }
    return this.box;
  }
}
