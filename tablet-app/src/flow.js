// What helps while one takes notes: the next line of a calculation, boxes, gaps for what one missed
// with the bar of a recording, and the window that shows all of them. What happens to the items is
// in boxes.js.

import { boxesIn, contentOf, GAP, KINDS, newBox, nextLine, roomFor, wrapped } from "./boxes.js";
import { all as allFolds, closed, folded, foldsIn, followed, opened, unfolded } from "./fold.js";
import { union } from "./geometry.js";
import { icon } from "./icons.js";
import { boundsOf, moved } from "./ink.js";
import { lineBeside, MARKS } from "./pieces.js";
import { background, drawItem } from "./render.js";
import { settings } from "./settings.js";
import { canRecord, playing } from "./sound.js";
import { remarked, tidied } from "./tidy.js";
import { askText, button, h, iconButton, menu, palette, popover, time, toast } from "./ui.js";
import { closeWindow, isOpen, toggleWindow } from "./windows.js";

const WRITES = ["pen", "marker"];
export const allKinds = () => [...KINDS, ...settings.boxKinds];
const dot = (c) => h("i", { class: "box-dot", style: { background: c } });

export class Flow {
  constructor(ws) {
    this.ws = ws;
    this.filter = "all";
    this.clock = h("span", { class: "rec-clock" });
    this.gaps = button("", () => this.nextGap(), { class: "chip" });
    this.bar = h("div", { class: "float recbar", role: "toolbar", "aria-label": "Recording", hidden: true }, h("i", { class: "rec-dot" }), this.clock,
      button("Missed It", () => this.missed(), { class: "rec-missed" }), this.gaps, button("Stop", () => ws.recorder.stop(), { class: "chip", "aria-label": "Stop recording" }));
  }

  get editor() { return this.ws.editor; }

  /** After something was put on the page one goes on writing. */
  write() {
    const { editor } = this;
    editor.landing = null;
    editor.select([]);
    if (!WRITES.includes(editor.tool)) editor.setTool(WRITES.includes(editor.drawnWith) ? editor.drawnWith : "pen");
    this.ws.showTools();
  }

  show(page, box) {
    const { editor } = this, o = editor.doc.origin(page), area = { ...box, x: box.x + o.x, y: box.y + o.y };
    editor.bring(area);
    this.ws.zoom?.moveTo(area);
  }

  // The next line ------------------------------------------------------------------------------------

  next() {
    const { editor } = this, { doc } = editor, chosen = editor.selected().filter((i) => !i.lock && !["tape", "alt", "box", "clip", "pdf", "fold", "mark"].includes(i.t)), made = nextLine(doc, chosen);
    if (!made) return toast("Write a line first. This copies it below itself, so that you only change what changes.");
    doc.apply({ items: made.items, ...(made.pages ? { pages: made.pages } : {}) });
    const page = made.line[0].p || null, box = made.line.reduce((all, i) => union(all, boundsOf(i)), null);
    this.write();
    this.show(page, box);
  }

  // Boxes ----------------------------------------------------------------------------------------------

  /** `id` of a kind: around what is selected, where one tapped twice, or below the last writing. */
  box(id) {
    const { editor } = this, { doc } = editor, kind = allKinds().find(([k]) => k === id), chosen = editor.selected().filter((i) => !i.lock && i.t !== "box" && i.t !== "alt");
    if (!kind) return;
    if (chosen.length && chosen.every((i) => (i.p || null) === (chosen[0].p || null))) {
      const { items, box } = wrapped(doc, chosen, kind);
      doc.apply({ items });
      this.write();
      return this.show(box.p, box);
    }
    this.put(kind, 92);
  }

  put(kind, height, more = {}) {
    const { editor } = this, { doc } = editor, { page, area, moves, pages } = roomFor(doc, height, { at: editor.landing, seen: editor.seen }), box = newBox(kind, area, page, more);
    doc.apply({ items: [...doc.items.map((i) => moves.get(i.id) || i), box], ...(pages ? { pages } : {}) });
    this.write();
    this.show(page, box);
    return box;
  }

  boxMenu(anchor) {
    const entry = menu(anchor, [
      ...allKinds().map(([id, n, c]) => {
        const one = button([dot(c), n], () => { entry.close(); this.box(id); }, { class: "entry", "aria-label": n });
        // Own kinds go away again when one holds them
        if (settings.boxKinds.some(([k]) => k === id)) one.addEventListener("contextmenu", (e) => { e.preventDefault(); entry.close(); settings.boxKinds = settings.boxKinds.filter(([k]) => k !== id); toast(`"${n}" is no longer offered.`); });
        return one;
      }),
      "-", { icon: "plus", label: "New Kind...", action: () => this.newKind(anchor) },
      { icon: "list", label: "All Boxes...", action: () => this.overview() },
    ]);
  }

  async newKind(anchor) {
    const name = await askText("Name of the new kind of box");
    if (!name) return;
    popover(anchor, (close) => palette("", (c) => { close(); const id = `own-${name.toLowerCase()}`; settings.boxKinds = [...settings.boxKinds.filter(([k]) => k !== id), [id, name.slice(0, 24), c]]; this.box(id); }));
  }

  /** A tap on the name of a box, or on a gap. */
  tapped(box, at) {
    if (box.t === "fold") return this.toggleFold(box);
    if (box.t === "mark") return this.ws.marks.tapped(box, at);
    const { doc } = this.editor, sound = box.a && doc.audio.find((s) => s.id === box.a[0]);
    if (box.k === "gap" && sound) return playing(sound, box.a[1], [["Filled In", () => this.filled(box)], ["Next Gap", () => this.nextGap(box)]]);
    if (box.k === "gap" && box.a && this.ws.recorder.active?.id === box.a[0]) toast("You can listen to it as soon as the recording has ended.");
    const content = contentOf(doc, box), anchor = { getBoundingClientRect: () => new DOMRect(at.x, at.y - 8, 1, 16) };
    menu(anchor, box.k === "gap" ? [
      { icon: "check", label: "Filled In", action: () => this.filled(box) }, { icon: "next", label: "Next Gap", action: () => this.nextGap(box) }, { icon: "list", label: "All Gaps...", action: () => this.overview("gap") },
    ] : [
      ...allKinds().map(([id, n, c]) => ({ label: n, checked: box.k === id, action: () => doc.replace(new Map([[box.id, { ...box, k: id, n, c }]])) })), "-",
      { icon: "lasso", label: "Select It", action: () => { this.editor.setTool("lasso"); this.editor.select([box.id, ...content.map((i) => i.id)]); this.ws.showTools(); } },
      content.length > 0 && { icon: "pin", label: "Pin It", action: () => this.ws.pins.add([box, ...content]) },
      { icon: "list", label: `All ${box.n} Boxes...`, action: () => this.overview(box.k) }, "-",
      { icon: "close", label: "Remove Only the Box", action: () => doc.remove(new Set([box.id])) },
      { icon: "trash", label: "Delete with Content", danger: true, action: () => doc.remove(new Set([box.id, ...content.map((i) => i.id)])) },
    ]);
  }

  // Tidy Up ------------------------------------------------------------------------------------------------

  /** What is selected, or what one draws around next. */
  chosen(what, then) {
    const { editor } = this, items = editor.selected().filter((i) => !i.lock);
    if (items.length) return then(items);
    if (editor.tool !== "lasso") this.ws.choose("lasso");
    this.wish = then;
    toast(what);
  }
  /** Something was selected: whoever asked for it gets it. */
  selected(items) {
    const { wish } = this;
    if (!wish || !items.length) return;
    this.wish = null;
    wish(items);
  }

  tidy() {
    this.chosen("Draw around the writing that should be tidied up.", (items) => {
      const { doc } = this.editor, pages = new Set(items.map((i) => i.p || null)), changes = new Map();
      for (const page of pages) {
        const ink = items.filter((i) => i.t === "pen" && (i.p || null) === page), paper = doc.pages.find((p) => p.id === page), rule = paper && !paper.pdf ? { lined: 24, grid: 24, cornell: 24, narrow: 18 }[paper.paper] || 0 : 0, found = tidied(ink, rule), all = [...found.values()].map(boundsOf);
        // It stays on its page
        const over = paper && all.length ? Math.max(...all.map((b) => b.y + b.h)) - paper.h + 4 : 0, up = over > 0 ? (rule ? Math.ceil(over / rule) * rule : over) : 0, after = up ? new Map([...found].map(([id, s]) => [id, moved(s, 0, -up)])) : found;
        for (const [id, s] of [...after, ...remarked(items.filter((i) => i.t === "marker" && (i.p || null) === page), new Map(ink.map((s) => [s.id, s])), after)]) changes.set(id, s);
      }
      // The triangle of a fold and the marks beside a line go with it
      const on = (kind) => [...doc.atlas.of(kind)].filter((i) => pages.has(i.p || null)), follow = followed(on("fold"), changes, doc.items), box = (list) => list.reduce((b, i) => union(b, boundsOf(i)), null);
      for (const m of on("mark")) { const line = lineBeside(doc, m.p || null, m.y + m.h / 2, m.x + m.w), [a, b] = [box(line), box(line.map((i) => changes.get(i.id) || i))]; if (line.some((i) => changes.has(i.id))) follow.set(m.id, moved(m, b.x - a.x, b.y + b.h / 2 - a.y - a.h / 2)); }
      for (const [id, i] of follow) changes.set(id, i);
      if (!changes.size) return toast("There is no handwriting in it.");
      doc.replace(changes);
      toast("Tidied up.", { label: "Undo", action: () => doc.undo() });
    });
  }

  // Folding ------------------------------------------------------------------------------------------------------

  fold() {
    this.chosen("Draw around a heading and what belongs to it.", (items) => {
      const { editor } = this, { doc } = editor, made = new Set(items.map((i) => i.p || null)).size === 1 && folded(doc, items);
      if (!made) return toast("The first line is the heading. There has to be something below it, on the same page.");
      doc.apply({ items: made.items, ...(made.pages ? { pages: made.pages } : {}) });
      this.write();
    });
  }

  /** The triangle: open or close. */
  toggleFold(fold) {
    const { doc } = this.editor;
    const next = fold.open ? closed(doc, fold) : opened(doc, fold);
    if (!next) return this.foldMenu(fold);
    doc.apply({ items: next.items, ...(next.pages ? { pages: next.pages } : {}) });
  }

  foldMenu(fold) {
    const { doc } = this.editor, [x, y] = this.editor.toScreen(fold.x + doc.origin(fold.p).x, fold.y + doc.origin(fold.p).y), b = this.editor.host.getBoundingClientRect();
    menu({ getBoundingClientRect: () => new DOMRect(b.left + x, b.top + y, 20, 24) }, [{ icon: "close", label: "Remove the Fold", action: () => { const { items, pages } = unfolded(doc, fold); doc.apply({ items, ...(pages ? { pages } : {}) }); } }]);
  }

  allFolds(open) {
    const { doc } = this.editor, { items, pages } = allFolds(doc, open);
    if (items !== doc.items) doc.apply({ items, ...(pages !== doc.pages ? { pages } : {}) });
  }

  /** Without folds one is made; with some, one can open or close all of them. */
  foldChoice(anchor) {
    const folds = foldsIn(this.editor.doc);
    if (!folds.length || this.editor.selection.size) return this.fold();
    menu(anchor, [
      { icon: "plus", label: "Fold Something Else", action: () => this.fold() }, folds.some((f) => f.open) && { icon: "up", label: "Close All", action: () => this.allFolds(false) }, folds.some((f) => !f.open) && { icon: "down", label: "Open All", action: () => this.allFolds(true) },
    ]);
  }

  // What one missed ---------------------------------------------------------------------------------------

  missed() {
    const { active } = this.ws.recorder, seconds = active && (performance.now() - active.start) / 1000, now = new Date();
    this.put(GAP, 74, active ? { when: time(seconds), a: [active.id, Math.max(0, Math.round(seconds) - 12)] } : { when: `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}` });
    this.showBar();
  }

  /** The frame goes, what was written into it stays. */
  filled(gap) {
    this.editor.doc.remove(new Set([gap.id]));
    this.showBar();
  }

  nextGap(from = null) {
    const list = boxesIn(this.editor.doc).filter((b) => b.k === "gap");
    if (!list.length) return toast("There are no gaps in this note.");
    const at = from ? list.findIndex((b) => b.id === from.id) : list.findIndex((b) => b.id === this.lastGap), next = list[(at + 1) % list.length];
    this.lastGap = next.id;
    this.ws.goTo({ page: next.p || null, box: next });
  }

  /** The bar of a recording: how long it runs, gaps, and its end. */
  showBar() {
    const { active } = this.ws.recorder, on = Boolean(active) && !this.ws.root.hidden && Boolean(this.editor?.doc);
    if (this.bar.hidden === on) { this.bar.hidden = !on; this.ws.arrangeSoon(); this.editor?.tellPen(); }
    clearInterval(this.ticking);
    if (!on) return;
    const tick = () => { this.clock.textContent = time((performance.now() - active.start) / 1000); };
    tick();
    this.ticking = setInterval(tick, 500);
    const n = [...this.editor.doc.atlas.of("box")].filter((b) => b.k === "gap").length;
    this.gaps.textContent = n === 1 ? "1 gap" : `${n} gaps`;
    this.gaps.hidden = !n;
  }

  record() { return this.ws.recorder.active ? this.ws.recorder.stop() : canRecord() ? this.ws.record() : toast("This device has no microphone that can be used."); }

  // All of them ----------------------------------------------------------------------------------------------

  overview(filter = "all") {
    this.filter = filter;
    if (isOpen("boxes")) return this.list();
    toggleWindow("boxes", "Boxes", { w: 380, h: 560, least: [260, 220], right: true, aside: this.ws.pins.wide }, (body) => { this.body = body; this.list(); return () => { this.body = null; }; }, this.ws.stage);
  }

  changed() {
    if (this.bar.hidden === false) this.showBar();
    if (!this.body) return;
    clearTimeout(this.listing);
    this.listing = setTimeout(() => this.list(), 400);
  }

  /** Every box as a small picture; a tap leads to it. */
  list() {
    const doc = this.editor?.doc;
    if (!this.body || !doc) return;
    const all = boxesIn(doc), kinds = [...new Map(all.map((b) => [b.k, b])).values()];
    if (this.filter !== "all" && !kinds.some((b) => b.k === this.filter)) this.filter = "all";
    const shown = all.filter((b) => this.filter === "all" || b.k === this.filter), chip = (id, label, n, c) => button([c && dot(c), `${label} ${n}`], () => { this.filter = id; this.list(); }, { class: this.filter === id ? "chip on" : "chip", "aria-pressed": String(this.filter === id) });
    const scroll = this.body.querySelector(".box-list")?.scrollTop || 0, list = h("div", { class: "box-list" }, shown.map((box) => {
      const content = contentOf(doc, box), used = content.length ? content.reduce((a, i) => union(a, boundsOf(i)), { x: box.x, y: box.y, w: 60, h: 24 }) : { ...box, h: 50 }, area = { x: box.x - 6, y: box.y - 4, w: Math.min(box.w, used.w + 26) + 12, h: Math.min(box.h, used.y + used.h - box.y + 12) + 8 };
      const width = 330, k = Math.min(1.3, width / area.w), canvas = h("canvas", { width: width * 2, height: Math.ceil(Math.min(260, area.h * k)) * 2, style: { width: "100%" } }), ctx = canvas.getContext("2d"), env = { dark: settings.darkPages, pixels: 2 * k };
      ctx.fillStyle = background(doc, env);
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(2 * k, 0, 0, 2 * k, -area.x * 2 * k, -area.y * 2 * k);
      for (const item of [box, ...content]) drawItem(ctx, item, env);
      const page = doc.isBoard ? "" : `, page ${doc.pages.findIndex((p) => p.id === box.p) + 1}`;
      return button(canvas, () => { this.lastGap = box.id; this.ws.goTo({ page: box.p || null, box }); }, { class: "box-card", "aria-label": `${box.n}${box.when ? ` at ${box.when}` : ""}${page}` });
    }));
    this.body.replaceChildren(h("div", { class: "row tight wrap" }, chip("all", "All", all.length), kinds.map((b) => chip(b.k, b.k === "gap" ? "Gaps" : b.n, all.filter((o) => o.k === b.k).length, b.c))),
      shown.length ? list : h("p", { class: "info pad" }, "No boxes in this note yet."),
      shown.length > 0 && h("div", { class: "row" }, button("Copy to a Whiteboard...", () => this.together(shown), { class: "chip" }), this.filter === "gap" && button("Next Gap", () => this.nextGap(), { class: "chip" })) || "");
    list.scrollTop = scroll;
  }

  /** The chosen boxes below each other on a whiteboard, such as all formulas of a notebook. */
  together(boxes) {
    const { doc } = this.editor;
    let y = 0;
    const items = boxes.flatMap((box) => { const dx = -box.x, dy = y - box.y; y += box.h + 24; return [box, ...contentOf(doc, box)].map((i) => { const { p, g, a, ...rest } = this.ws.shifted(i, dx, dy); return rest; }); });
    this.ws.app.sendToBoard(items);
  }

  /** All of this in one menu. */
  menu(anchor) {
    const tile = (picture, label, action, on = false, color = null) => { const t = button([typeof picture === "string" ? icon(picture) : picture, h("span", {}, label)], () => { entry.close(); action(); }, { class: `quick-tile${on ? " on" : ""}`, "aria-label": label }); if (color) t.firstChild.style.color = color; return t; };
    const sign = ([, , s, c]) => h("i", { class: "mark-sign", style: { background: c } }, s), { ws } = this, narrow = innerWidth < 560, entry = popover(anchor, () => h("div", { class: "quick-grid", style: { gridTemplateColumns: `repeat(${narrow ? 4 : 6}, 1fr)` } }, [
      tile("zoomwrite", "Zoom Writing", () => ws.toggleZoom(), Boolean(ws.zoom)), tile("nextline", "Next Line", () => this.next()), tile("tidy", "Tidy Up", () => this.tidy()), tile("fold", "Fold", () => this.foldChoice(anchor)), tile("ruler", "Ruler", () => ws.toggleRuler(), Boolean(ws.ruler)), tile("wheel", "Pen Wheel", () => ws.openWheel()),
      ...KINDS.map(([id, n, c]) => tile("box2", n, () => this.box(id), false, c)), tile("plus", "Other Box", () => this.boxMenu(anchor)), tile("list", "All Boxes", () => this.overview()),
      ...MARKS.map((m) => tile(sign(m), `Mark: ${m[1]}`, () => ws.marks.put(m[0]))), tile("list", "All Marks", () => ws.marks.window.open()), tile("marker", "Marked Text", () => ws.highlights.window.open()), tile("check", "To-Do", () => ws.app.openTodo()),
      tile("missed", "Missed It", () => this.missed()), tile("mic", ws.recorder.active ? "Stop Sound" : "Record", () => this.record(), Boolean(ws.recorder.active)), tile("cardask", ws.app.cards.question ? "Answer" : "Make a Card", () => this.card()), tile("cards", "Learn Cards", () => ws.app.cards.open()),
    ]));
    return entry;
  }

  /** The question of a card, or its answer if there is a question already. */
  card() {
    const { cards } = this.ws.app, waits = cards.question;
    this.chosen(waits ? "Draw around the answer." : "Draw around the question.", (items) => {
      const used = items.filter((i) => !["fold", "mark", "box", "alt"].includes(i.t));
      if (!used.length) return;
      if (waits) cards.answer(used); else cards.ask(used, this.editor.doc);
      this.editor.select([]);
      // The answer usually follows at once
      if (!waits) this.wish = (more) => { if (cards.question) { const back = more.filter((i) => !["fold", "mark", "box", "alt"].includes(i.t)); if (back.length) { cards.answer(back); this.editor.select([]); } } };
    });
  }
}

export const closeBoxes = () => closeWindow("boxes");
