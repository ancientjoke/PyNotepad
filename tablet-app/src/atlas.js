// Finds what lies at a place without looking at everything: a board can hold tens of
// thousands of lines. The atlas follows the list of items from one change to the next.

import { intersects, union } from "./geometry.js";
import { paintedBounds } from "./ink.js";

const CELL = 256, MANY = 60; // items that cover more cells than this are always looked at
const SPECIAL = ["tape", "alt", "title", "image", "clip", "pdf", "box", "fold", "mark"];

let known = null; // the last answer: several parts of the app ask the same question after each line
/** Where two lists differ: what was between the same start and the same end. */
export function difference(before, after) {
  if (known?.before === before && known.after === after) return known;
  let start = 0, a = before.length, b = after.length;
  while (start < a && start < b && before[start] === after[start]) start++;
  while (a > start && b > start && before[a - 1] === after[b - 1]) { a--; b--; }
  return (known = { before, after, start, end: a, removed: before.slice(start, a), added: after.slice(start, b) });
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
    this.entries = new Map(); // item -> { item, key, page, box, cells }
    this.pages = new Map(); // page id or null -> { cells, all, wide, waiting }
    this.special = Object.fromEntries(SPECIAL.map((t) => [t, new Set()]));
    this.worded = new Set(); // what has words in it, for the search
    this.box = undefined;
    this.paperList = null;
    items.forEach((item, i) => this.enter(item, i));
  }

  /** Follow a change. Keys give the order; new items get keys between their neighbors. */
  follow(items) {
    if (items === this.items) return this;
    const { start, end, removed, added } = difference(this.items, items), before = this.items, stay = new Set(added), gone = removed.filter((item) => !stay.has(item)), fresh = [];
    // What stays keeps its key, if the order is the same; what is new gets one between its neighbors
    let low = start ? this.entries.get(before[start - 1])?.key : -1, next = [], good = low !== undefined;
    const upTo = (high) => { const step = (high - low) / (next.length + 1); if (next.length && !(step > 1e-7)) good = false; next.forEach((item, i) => fresh.push([item, low + step * (i + 1)])); next = []; low = high; };
    for (const item of added) { const key = this.entries.get(item)?.key; if (key === undefined) next.push(item); else if (key > low) upTo(key); else { good = false; break; } }
    if (good) upTo(end < before.length ? this.entries.get(before[end])?.key : low + next.length + 1);
    if (!good || gone.length + fresh.length > 400 + before.length / 2) { this.rebuild(items); return this; }
    this.items = items;
    for (const item of gone) this.leave(item);
    for (const [item, key] of fresh) this.enter(item, key);
    // What was only added makes the extent larger; anything else needs a new look
    if (gone.length) this.box = undefined;
    return this;
  }

  enter(item, key) {
    const id = item.p || null;
    let page = this.pages.get(id);
    if (!page) this.pages.set(id, (page = { cells: new Map(), all: new Set(), wide: new Set(), waiting: [], list: null }));
    const entry = { item, key, page, box: null, cells: [] };
    this.entries.set(item, entry);
    page.all.add(entry);
    page.list = null;
    page.waiting.push(entry);
    this.special[item.t]?.add(item);
    if (item.text || item.words || item.v) this.worded.add(item);
    if (item.t === "image" || item.t === "clip") this.paperList = null;
  }

  /** A page with everything on it at its place. That is worked out when one asks for the page, so a thick notebook opens as fast as a thin one. */
  page(id) {
    const page = this.pages.get(id || null);
    if (!page?.waiting.length) return page;
    for (const entry of page.waiting) {
      if (!entry.page) continue; // gone again
      const { item, cells } = entry, b = (entry.box = paintedBounds(item)), [x0, y0, x1, y1] = [cellOf(b.x), cellOf(b.y), cellOf(b.x + b.w), cellOf(b.y + b.h)];
      // Titles are drawn larger than they are when one looks from far away
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > MANY || item.t === "title") page.wide.add(entry);
      else for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const name = nameOf(x, y);
        let cell = page.cells.get(name);
        if (!cell) page.cells.set(name, (cell = new Set()));
        cell.add(entry);
        cells.push(name);
      }
      if (this.box !== undefined) this.box = union(this.box, b); // null is an empty board, undefined not known
    }
    page.waiting = [];
    return page;
  }

  leave(item) {
    const entry = this.entries.get(item);
    if (!entry) return;
    const { page } = entry;
    this.entries.delete(item);
    entry.page = null;
    page.all.delete(entry);
    page.list = null;
    page.wide.delete(entry);
    for (const name of entry.cells) { const cell = page.cells.get(name); cell.delete(entry); if (!cell.size) page.cells.delete(name); }
    this.special[item.t]?.delete(item);
    this.worded.delete(item);
    if (item.t === "image" || item.t === "clip") this.paperList = null;
  }

  /** Items on a page (null for a board) that touch an area, in the order in which they are drawn. */
  near(id, area) {
    const page = this.page(id);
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

  /** Everything on a page (null for a board), in the order in which it is drawn. */
  on(id) {
    const page = this.pages.get(id || null);
    if (!page) return [];
    return (page.list ??= page.all.size === this.items.length ? this.items : [...page.all].sort((a, b) => a.key - b.key).map((entry) => entry.item));
  }

  /** About how many things lie in an area: those in several cells count several times. Quick, also for a whole board. */
  about(id, area) {
    const page = this.page(id);
    if (!page) return 0;
    const [x0, y0, x1, y1] = [cellOf(area.x), cellOf(area.y), cellOf(area.x + area.w), cellOf(area.y + area.h)];
    let n = page.wide.size;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) < page.cells.size) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) n += page.cells.get(nameOf(x, y))?.size || 0; return n; }
    for (const [name, cell] of page.cells) { const x = Math.floor(name / 65536) - 32768, y = (name % 65536) - 32768; if (x >= x0 && x <= x1 && y >= y0 && y <= y1) n += cell.size; }
    return Math.min(n, page.all.size);
  }

  /** Whether anything touches an area. */
  any(id, area) {
    const page = this.page(id);
    if (!page) return false;
    const [x0, y0, x1, y1] = [cellOf(area.x), cellOf(area.y), cellOf(area.x + area.w), cellOf(area.y + area.h)];
    for (const { item, box } of page.wide) if (item.t === "title" || intersects(box, area)) return true;
    // Cells that lie inside completely settle it at once; only those at the edge need a closer look
    const look = (x, y, cell) => { if (x > x0 && x < x1 && y > y0 && y < y1) return true; for (const { box } of cell) if (intersects(box, area)) return true; return false; };
    if ((x1 - x0 + 1) * (y1 - y0 + 1) < page.cells.size) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const cell = page.cells.get(nameOf(x, y)); if (cell && look(x, y, cell)) return true; } return false; }
    for (const [name, cell] of page.cells) { const x = Math.floor(name / 65536) - 32768, y = (name % 65536) - 32768; if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && look(x, y, cell)) return true; }
    return false;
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
    for (const id of this.pages.keys()) this.page(id);
    if (this.box === undefined) {
      let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const { box } of this.entries.values()) { l = Math.min(l, box.x); t = Math.min(t, box.y); r = Math.max(r, box.x + box.w); b = Math.max(b, box.y + box.h); }
      this.box = l > r ? null : { x: l, y: t, w: r - l, h: b - t };
    }
    return this.box;
  }
}
