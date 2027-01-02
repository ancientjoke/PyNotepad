// A document: pages stacked below each other, or one endless board.
// Items on pages use page coordinates, items on boards use board coordinates.

import { Atlas } from "./atlas.js";
import { contains, uid, union } from "./geometry.js";
import { boundsOf, packed } from "./ink.js";
import { cloned } from "./versions.js";

export const GAP = 26;
export const A4 = { w: 595, h: 842 };
export const PAPERS = {
  lined: "Lined", narrow: "Narrow lines", grid: "Grid", dots: "Dots", blank: "Blank", cornell: "Cornell notes", music: "Music", planner: "Week planner",
};
const UNDO_LIMIT = 200;

export const newPage = (paper = "lined", size = A4) => ({ id: uid(), w: size.w, h: size.h, paper });

export const newContent = (kind, paper = "lined") => ({
  layout: kind === "board" ? "board" : "pages",
  pages: kind === "board" ? [] : [newPage(paper)],
  items: [],
});

export class Doc {
  constructor(meta, content) {
    this.meta = meta;
    this.layout = content.layout;
    this.pages = content.pages;
    const pack = (item) => (item.v ? { ...item, v: item.v.map((version) => version && version.map(pack)) }
      : item.pts && !(item.pts instanceof Float32Array) ? { ...item, pts: packed(item.pts) } : item);
    this.items = content.items.map(pack);
    this.view = content.view || null;
    this.writing = content.writing || {}; // recognised handwriting: page id -> [{ text, box }]
    this.texts = content.texts || {}; // text of imported PDF pages: page id -> text
    this.marks = content.marks || []; // bookmarked page ids
    this.columns = content.columns || 1; // pages side by side
    this.spots = content.spots || []; // bookmarked places of a whiteboard: { id, x, y, w, h }
    this.revealed = new Set(content.revealed || []); // covers that are lifted at the moment
    this.exam = content.exam || null; // questions to practice, see exam.js
    this.audio = content.audio || []; // recordings: { id, file, name, length, at }
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.arrange();
  }

  get content() {
    const { layout, pages, items, view, writing, texts, marks, audio, revealed, exam, columns, spots } = this;
    return { layout, pages, items, view, writing, texts, marks, audio, revealed: [...revealed], exam, columns, spots };
  }

  get isBoard() {
    return this.layout === "board";
  }

  /** Where each page lies: one below the other, centered. */
  arrange() {
    this.rects = new Map();
    let y = 0;
    for (let i = 0; i < this.pages.length; i += this.columns) {
      const row = this.pages.slice(i, i + this.columns), space = 8;
      // A short last row starts on the left like the others
      const width = Math.max(row.reduce((sum, p) => sum + p.w + space, -space), i ? this.rowWidth : 0);
      this.rowWidth = width;
      let x = -width / 2;
      for (const page of row) {
        this.rects.set(page.id, { x, y, w: page.w, h: page.h });
        x += page.w + space;
      }
      y += Math.max(...row.map((p) => p.h)) + GAP;
    }
  }
  origin(pageId) {
    return this.rects.get(pageId) || { x: 0, y: 0 };
  }

  pageAt(x, y) {
    return this.pagesIn({ x, y, w: 0, h: 0 }, 1).find((p) => contains(this.rects.get(p.id), x, y)) || null;
  }

  /** Pages that touch an area. They lie in rows, so those far away need not be looked at. */
  pagesIn({ x, y, w, h }, more = 4) {
    const { pages, rects, columns } = this, found = [], rows = Math.ceil(pages.length / columns);
    let low = 0, high = rows;
    while (low < high) { const middle = (low + high) >> 1, r = rects.get(pages[middle * columns].id), tall = columns === 1 ? r.h : Math.max(...pages.slice(middle * columns, (middle + 1) * columns).map((p) => p.h)); if (r.y + tall + more < y) low = middle + 1; else high = middle; }
    for (let i = low * columns; i < pages.length; i++) {
      const r = rects.get(pages[i].id);
      if (r.y - more > y + h) break;
      if (r.y + r.h + more > y && r.x - more < x + w && r.x + r.w + more > x) found.push(pages[i]);
    }
    return found;
  }

  /** The page at a point, even if it is next to it or in a gap. */
  nearestPage(y, x = -Infinity) {
    const row = this.pages.findIndex((p) => y < this.rects.get(p.id).y + p.h + GAP / 2), first = row < 0 ? Math.floor((this.pages.length - 1) / this.columns) * this.columns : row - (row % this.columns);
    const pages = this.pages.slice(first, first + this.columns);
    return pages.find((p) => x < this.rects.get(p.id).x + p.w + 4) || (x === Infinity || x > 0 ? pages[pages.length - 1] : pages[0]) || null;
  }

  /** Where everything is, always up to date with the items. */
  get atlas() {
    return (this.atlas_ ??= new Atlas()).follow(this.items);
  }

  itemsOn(pageId) {
    return this.atlas.on(pageId).slice();
  }

  worldBounds(item) {
    const b = boundsOf(item), o = this.origin(item.p);
    return { x: b.x + o.x, y: b.y + o.y, w: b.w, h: b.h };
  }

  /** Everything there is, in world coordinates. */
  extent() {
    if (this.isBoard) return this.atlas.extent;
    let box = null;
    for (const rect of this.rects.values()) box = union(box, rect);
    return box;
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  changed(info = {}) {
    this.meta.modified = Date.now();
    this.meta.pages = this.pages.length;
    this.listeners.forEach((listener) => listener(info));
  }

  /** Make a change that can be undone. */
  apply(change, info) {
    const before = { items: this.items, pages: this.pages };
    this.items = change.items ?? this.items;
    this.pages = change.pages ?? this.pages;
    if (this.items === before.items && this.pages === before.pages) return;
    this.undoStack.push({ before, after: { items: this.items, pages: this.pages } });
    // Each step remembers the whole list, so a very full note remembers fewer of them
    const most = Math.max(60, Math.min(UNDO_LIMIT, Math.round(3e6 / Math.max(1, this.items.length))));
    while (this.undoStack.length > most) this.undoStack.shift();
    this.redoStack = [];
    if (change.pages) this.arrange();
    this.changed(info);
  }

  /**
   * Change the items without a step to undo: the change is made in the whole history
   * as well. Questions and solutions come and go this way, while undo keeps its meaning.
   */
  patch(change) {
    const done = new Map(), once = (items) => done.get(items) || done.set(items, change(items)).get(items);
    this.items = once(this.items);
    for (const entry of [...this.undoStack, ...this.redoStack]) {
      entry.before = { ...entry.before, items: once(entry.before.items) };
      entry.after = { ...entry.after, items: once(entry.after.items) };
    }
    this.changed({});
  }

  /** Pages and pieces of PDFs in white on black, or as they are. Not a step to undo. */
  setNight(night, which = () => true) {
    const page = (p) => (p.pdf && which(p.pdf) ? { ...p, pdf: { ...p.pdf, night } } : p), item = (i) => (i.t === "clip" && which(i) ? { ...i, night } : i);
    const done = new Map(), once = (list, change) => { if (!done.has(list)) done.set(list, list.some((x) => change(x) !== x) ? list.map(change) : list); return done.get(list); };
    this.pages = once(this.pages, page);
    this.items = once(this.items, item);
    for (const entry of [...this.undoStack, ...this.redoStack]) for (const side of ["before", "after"]) entry[side] = { items: once(entry[side].items, item), pages: once(entry[side].pages, page) };
    this.listeners.forEach((listener) => listener({ night: true }));
  }

  add(items, info) {
    this.apply({ items: [...this.items, ...items] }, info);
  }

  replace(changes) {
    this.apply({ items: this.items.map((item) => changes.get(item.id) ?? item) });
  }

  remove(ids) {
    this.apply({ items: this.items.filter((item) => !ids.has(item.id)) });
  }

  step(from, to, state) {
    const entry = from.pop();
    if (!entry) return false;
    to.push(entry);
    ({ items: this.items, pages: this.pages } = entry[state]);
    this.arrange();
    this.changed({ history: true });
    return true;
  }

  undo() {
    return this.step(this.undoStack, this.redoStack, "before");
  }

  redo() {
    return this.step(this.redoStack, this.undoStack, "after");
  }

  addPage(after, paper, size) {
    const index = after ? this.pages.findIndex((p) => p.id === after) + 1 : this.pages.length;
    const model = this.pages[Math.max(0, index - 1)] || { ...A4, paper: "lined" };
    const page = newPage(paper || model.paper || "blank", size || model);
    this.apply({ pages: [...this.pages.slice(0, index), page, ...this.pages.slice(index)] });
    return page;
  }

  copyPage(id) {
    return this.copyPages([id])[0];
  }

  /** Copies come right after the last of these pages. Returns their ids. */
  copyPages(ids) {
    const old = this.pages.filter((p) => ids.includes(p.id)), fresh = old.map((p) => ({ ...p, id: uid() })), at = this.pages.indexOf(old.at(-1)) + 1;
    if (!old.length) return [];
    const items = old.flatMap((p, i) => cloned(this.itemsOn(p.id), { p: fresh[i].id }));
    this.texts = { ...this.texts, ...Object.fromEntries(old.map((p, i) => [fresh[i].id, this.texts[p.id]])) };
    this.apply({ pages: [...this.pages.slice(0, at), ...fresh, ...this.pages.slice(at)], items: [...this.items, ...items] });
    return fresh.map((p) => p.id);
  }

  removePage(id) {
    return this.removePages([id]);
  }

  /** One page always stays. */
  removePages(ids) {
    const gone = new Set(ids), pages = this.pages.filter((p) => !gone.has(p.id));
    if (!pages.length || pages.length === this.pages.length) return false;
    this.apply({ pages, items: this.items.filter((item) => !gone.has(item.p)) });
    return true;
  }

  movePage(id, step) {
    const from = this.pages.findIndex((p) => p.id === id), to = from + step;
    if (from < 0 || to < 0 || to >= this.pages.length) return;
    this.movePages([id], this.pages[step > 0 ? to + 1 : to]?.id ?? null);
  }

  /** Pages go together to another place: before the page with this id, or to the end. */
  movePages(ids, before) {
    const going = this.pages.filter((p) => ids.includes(p.id)), rest = this.pages.filter((p) => !ids.includes(p.id));
    // If the place itself belongs to them, the next page that stays counts
    let next = before === null ? null : this.pages.findIndex((p) => p.id === before);
    while (next !== null && next < this.pages.length && ids.includes(this.pages[next].id)) next++;
    const at = next === null || next >= this.pages.length ? rest.length : rest.indexOf(this.pages[next]), pages = [...rest.slice(0, at), ...going, ...rest.slice(at)];
    if (pages.some((p, i) => p !== this.pages[i])) this.apply({ pages });
  }

  /** Upright or lying. PDF pages stay as they are. */
  turnPage(id) {
    this.apply({ pages: this.pages.map((p) => (p.id === id && !p.pdf ? { ...p, w: p.h, h: p.w } : p)) });
  }

  setPaper(id, paper) {
    this.apply({ pages: this.pages.map((p) => (p.id === id ? { ...p, paper } : p)) });
  }

  /** Lift covers or put them back. That is no change of the notes, so it is not undone. */
  reveal(ids, on) {
    const next = new Set(this.revealed);
    for (const id of ids) if (on ?? !next.has(id)) next.add(id); else next.delete(id);
    this.revealed = next;
    this.changed({ covers: ids });
  }

  /** Covers in reading order. */
  covers() {
    const order = new Map(this.pages.map((p, i) => [p.id, i])), at = (i) => boundsOf(i);
    return this.items.filter((i) => i.t === "tape")
      .sort((a, b) => (order.get(a.p) ?? 0) - (order.get(b.p) ?? 0) || Math.round((at(a).y - at(b).y) / 14) || at(a).x - at(b).x);
  }

  /** Text that search should find. */
  searchText() {
    const every = [...this.atlas.worded].flatMap((i) => (i.v ? i.v.flat().filter(Boolean) : [i]));
    const typed = every.filter((i) => i.text || i.words).map((i) => i.text || i.words);
    const written = Object.values(this.writing).flat().map((line) => line.text);
    return [...typed, ...written, ...Object.values(this.texts)].join("\n").slice(0, 400000);
  }

  /** Where a word occurs: [{ page, box, text }], from the first page to the last. */
  find(query) {
    const wanted = query.trim().toLowerCase(), results = [];
    if (!wanted) return results;
    const snippet = (text) => {
      const at = text.toLowerCase().indexOf(wanted), start = Math.max(0, at - 24);
      return (start ? "..." : "") + text.slice(start, at + wanted.length + 40).replace(/\s+/g, " ");
    };
    for (const page of this.isBoard ? [null] : this.pages) {
      const id = page?.id ?? null;
      for (const item of this.itemsOn(id)) {
        const text = item.text || item.words; // words: what a piece of a PDF says
        if (text?.toLowerCase().includes(wanted)) results.push({ page: id, box: boundsOf(item), text: snippet(text) });
      }
      for (const line of this.writing[id ?? "board"] || []) {
        if (line.text.toLowerCase().includes(wanted)) results.push({ page: id, box: line.box, text: snippet(line.text) });
      }
      const text = this.texts[id];
      if (text?.toLowerCase().includes(wanted)) results.push({ page: id, box: null, text: snippet(text) });
    }
    return results;
  }
}
