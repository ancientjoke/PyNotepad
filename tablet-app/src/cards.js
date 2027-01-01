// Cards from one's own notes: a question and its answer, drawn around with the lasso. They come back
// until one knows them, alone or together with the cards of the catalogue.

import { uid, union } from "./geometry.js";
import { boundsOf, moved, packed } from "./ink.js";
import { boxOf, forget, isDue, isNew, keep, queued } from "./learn.js";
import { pieceCanvas } from "./lists.js";
import { allCourses } from "./material.js";
import { loadImages } from "./render.js";
import { store } from "./store.js";
import { button, h, iconButton, layer, menu, toast } from "./ui.js";
import { cloned } from "./versions.js";

let list = []; // all cards: { id, ask, answer, doc, title, page, at, course, made }, a side is { items, w, h }
export const keyOf = (card) => `own|${card.id}`;
/** The cards of some courses, for the practice of the catalogue. */
export const ownCards = (courses) => list.filter((c) => courses.includes(c.course)).map((card) => ({ key: keyOf(card), card }));
const courseOf = (meta) => meta.course || allCourses().find((c) => `${meta.title} ${meta.folder || ""}`.toUpperCase().includes(c.id.toUpperCase()))?.id || "";
/** One side of a card as a picture. */
export const face = ({ items, w, h: height }, width = 560) => { const canvas = pieceCanvas({ isBoard: true }, items, { x: -8, y: -6, w: Math.max(w + 16, 200), h: height + 12 }, { width, most: 420, large: 1.5 }); loadImages(items).catch(() => {}); return canvas; };

export class Cards {
  constructor(app) {
    this.app = app;
    this.question = null; // waits for its answer
  }

  async load() {
    const pack = (i) => (i.pts ? { ...i, pts: packed(i.pts) } : i), side = (s) => ({ ...s, items: s.items.map(pack) });
    list = ((await store.content("cards"))?.list || []).map((c) => ({ ...c, ask: side(c.ask), answer: side(c.answer) }));
  }

  get all() { return list; }
  get due() { return list.filter((c) => isDue(keyOf(c)) || isNew(keyOf(c))).length; }

  /** `items` as in a document, so that pictures on cards are not cleaned up. */
  save() {
    this.saved = store.saveContent("cards", { pages: [], items: list.flatMap((c) => [...c.ask.items, ...c.answer.items]), list }).catch((error) => this.app.failed("The card could not be saved", error));
    this.app.todo.showNote();
  }

  /** Items as one side of a card. */
  side(items) {
    const b = items.reduce((all, i) => union(all, boundsOf(i)), null);
    return { w: b.w, h: b.h, items: cloned(items).map(({ p, g, lock, link, a, fo, ...i }) => moved(i, -b.x, -b.y)) };
  }

  ask(items, doc) {
    const box = items.reduce((all, i) => union(all, boundsOf(i)), null);
    this.question = { ask: this.side(items), doc: doc.meta.id, title: doc.meta.title, page: items[0].p || null, at: box, course: courseOf(doc.meta) };
    toast("That is the question. Now draw around the answer.", { label: "Cancel", action: () => { this.question = null; } });
  }

  answer(items) {
    const card = { id: uid(), made: Date.now(), ...this.question, answer: this.side(items) };
    this.question = null;
    list = [...list, card];
    this.save();
    toast(`Card ${list.length} is made${card.course ? ` for ${card.course}` : ""}.`, { label: "Learn", action: () => this.open() });
  }

  remove(card) {
    list = list.filter((c) => c.id !== card.id);
    forget([keyOf(card)]);
    this.save();
  }

  async go(card) {
    this.close?.();
    const { app } = this, meta = await store.doc(card.doc);
    if (!meta || meta.deleted) return toast("The note of this card is not there any more.");
    if (app.workspace.root.hidden) await app.open(card.doc); else if (app.workspace.doc?.meta.id !== card.doc) await app.switchTo(card.doc);
    if (!card.page || app.workspace.doc.pages.some((p) => p.id === card.page)) app.workspace.goTo({ page: card.page, box: card.at });
  }

  // Learning -------------------------------------------------------------------------------------------------------

  /** A panel of its own, so that it can be used on the home screen as well. */
  open() {
    if (this.close) return;
    this.course = null;
    this.root = h("div", { class: "cards-panel", role: "dialog", "aria-label": "Cards" });
    const cover = h("div", { class: "cover shade", onpointerdown: (e) => { if (e.target === cover) { e.preventDefault(); entry.close(); } } }, this.root), entry = layer(cover, () => { this.close = this.root = null; this.app.todo.showNote(); });
    this.close = entry.close;
    this.overview();
  }

  head(left, right) {
    return h("div", { class: "cards-head" }, left, h("span", { class: "space" }), right, iconButton("close", "Close Cards", () => this.close()));
  }

  overview() {
    const courses = [...new Set(list.map((c) => c.course))].sort(), shown = list.filter((c) => this.course === null || c.course === this.course), now = shown.filter((c) => isDue(keyOf(c)) || isNew(keyOf(c))).length, known = shown.filter((c) => boxOf(keyOf(c)) > 0).length;
    const chip = (c, label) => button(label, () => { this.course = c; this.overview(); }, { class: this.course === c ? "chip on" : "chip", "aria-pressed": String(this.course === c) });
    this.root.replaceChildren(this.head(h("h2", {}, "Cards"), courses.length > 1 ? h("div", { class: "row tight" }, chip(null, "All"), courses.map((c) => chip(c, c || "Other"))) : ""),
      ...(shown.length ? [
        h("div", { class: "cards-start" }, h("p", {}, now ? `${now} to learn now, ${known} of ${shown.length} known` : `All ${shown.length} known for now. They come back after some days.`), button(now ? "Start" : "Repeat Anyway", () => this.start(shown), { class: "main" })),
        h("div", { class: "cards-grid" }, shown.map((card) => button([face(card.ask, 250), h("span", { class: "piece-page" }, [card.course || card.title, ["new", "1 day", "3 days", "1 week", "2 weeks", "1 month"][isNew(keyOf(card)) ? 0 : boxOf(keyOf(card))] || "again"].join(", "))], (e) => this.options(card, e.currentTarget), { class: "box-card", "aria-label": "Card" }))),
      ] : [h("p", { class: "info pad" }, "There are no cards yet. Draw around a question with the lasso, tap the three dots and \"Make a Card\", then draw around its answer.")]));
  }

  options(card, anchor) {
    menu(anchor, [
      { icon: "play", label: "Learn This One", action: () => this.start([card]) }, { icon: "next", label: "Go to Its Place", action: () => this.go(card) },
      { icon: "trash", label: "Delete Card", danger: true, action: () => { this.remove(card); this.overview(); toast("Card deleted.", { label: "Undo", action: () => { list = [...list, card]; this.save(); if (this.root) this.overview(); } }); } },
    ]);
  }

  start(cards) {
    this.queue = queued(cards.map((card) => ({ key: keyOf(card), card })), 20);
    this.count = [0, this.queue.length];
    this.next();
  }

  next() {
    const c = this.queue.shift();
    if (!c) return this.overview();
    this.count[0]++;
    const { card } = c, back = h("div", { class: "cards-answer" }), foot = h("div", { class: "cards-foot" }), rate = (known) => { keep(c.key, known); if (!known) { this.queue.splice(Math.min(3, this.queue.length), 0, c); this.count[1]++; } this.next(); };
    const show = () => { back.replaceChildren(face(card.answer)); foot.replaceChildren(button("Again", () => rate(false)), button("Knew It", () => rate(true), { class: "main" })); };
    foot.append(button("Show Answer", show, { class: "main" }));
    this.root.replaceChildren(this.head(h("span", { class: "info" }, `${card.course ? `${card.course}, ` : ""}from "${card.title}"`), h("span", { class: "info" }, `${this.count[0]} of ${this.count[1]}`)), h("div", { class: "cards-body" }, face(card.ask), h("hr"), back), foot);
  }
}
