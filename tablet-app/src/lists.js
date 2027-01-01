// What stands out in a note, as lists: everything that was highlighted, and the marks beside lines.
// A tap on a piece leads to its place. What they are is found out in pieces.js.

import { uid, union } from "./geometry.js";
import { boundsOf, moved, scaled } from "./ink.js";
import { preparePdfPicture } from "./pdf.js";
import { highlighted, lineBeside, markFor, MARKS, marked } from "./pieces.js";
import { background, BLACK, drawItem, shown } from "./render.js";
import { settings } from "./settings.js";
import * as T from "./tasks.js";
import { button, h, menu, toast } from "./ui.js";
import { closeWindow, isOpen, toggleWindow } from "./windows.js";

/** A picture of some items of a document, as wide as its place. */
export function pieceCanvas(doc, items, area, { width = 330, most = 260, large = 1.4 } = {}) {
  const k = Math.min(large, width / area.w), canvas = h("canvas", { width: width * 2, height: Math.ceil(Math.min(most, Math.max(26, area.h * k))) * 2, style: { width: "100%" } });
  const draw = () => {
    const ctx = canvas.getContext("2d"), env = { dark: settings.darkPages, darkPdf: settings.darkPdf, pixels: 2 * k, linked: () => null };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = background(doc, env);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(2 * k, 0, 0, 2 * k, -area.x * 2 * k, -area.y * 2 * k);
    for (const item of items) drawItem(ctx, item, env);
  };
  draw();
  // Pieces of PDFs are drawn beside the interface and come a moment later
  const clips = items.filter((i) => i.t === "clip");
  if (clips.length) Promise.all(clips.map((c) => preparePdfPicture(c, c.w * k * 2).catch(() => {}))).then(draw);
  return canvas;
}

/** A window with a list that follows the note. */
class ListWindow {
  constructor(ws, id, title, fill) {
    Object.assign(this, { ws, id, title, fill });
  }

  open(toggle = false) {
    if (isOpen(this.id)) return toggle ? closeWindow(this.id) : this.show();
    toggleWindow(this.id, this.title, { w: 380, h: 560, least: [260, 220], right: true, aside: this.ws.pins.wide }, (body) => { this.body = body; this.show(); return () => { this.body = null; }; }, this.ws.stage);
  }

  soon() {
    if (!this.body) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.show(), 450);
  }

  show() {
    if (!this.body || !this.ws.doc) return;
    const top = this.body.querySelector(".box-list")?.scrollTop || 0;
    this.body.replaceChildren(...this.fill(this.ws.doc).filter(Boolean));
    const list = this.body.querySelector(".box-list");
    if (list) list.scrollTop = top;
  }
}

// What was highlighted ---------------------------------------------------------------------------------------

export class Highlights {
  constructor(ws) {
    this.ws = ws;
    this.color = null; // all colors
    this.window = new ListWindow(ws, "highlights", "Marked", (doc) => this.fill(doc));
  }

  fill(doc) {
    const all = highlighted(doc), colors = [...new Set(all.map((p) => p.c))];
    if (this.color && !colors.includes(this.color)) this.color = null;
    this.shown = all.filter((p) => !this.color || p.c === this.color);
    const chip = (c, n) => button([c ? h("i", { class: "box-dot", style: { background: c } }) : "All ", String(n)], () => { this.color = c; this.window.show(); }, { class: this.color === c ? "chip on" : "chip", "aria-pressed": String(this.color === c), "aria-label": c ? `Color ${c}, ${n}` : `All ${n}` });
    return [
      all.length > 0 && h("div", { class: "row tight wrap" }, chip(null, all.length), colors.length > 1 && colors.map((c) => chip(c, all.filter((p) => p.c === c).length))),
      all.length ? h("div", { class: "box-list" }, this.shown.map((p) => this.card(doc, p))) : h("p", { class: "info pad" }, "Nothing is highlighted in this note yet. What you mark with the highlighter comes together here."),
      all.length > 0 && h("div", { class: "row wrap" }, !doc.isBoard && button("Put on a New Page", () => this.onPage(), { class: "main" }), button("Copy to a Whiteboard...", () => this.onBoard(), { class: "chip" })),
    ];
  }

  card(doc, piece) {
    const n = piece.page ? doc.pages.findIndex((p) => p.id === piece.page) + 1 : 0;
    return button([pieceCanvas(doc, piece.items, { x: piece.box.x - 8, y: piece.box.y - 4, w: piece.box.w + 16, h: piece.box.h + 8 }), n > 0 && h("span", { class: "piece-page" }, `page ${n}`)].filter(Boolean), () => this.ws.goTo({ page: piece.page, box: piece.box }), { class: "box-card piece", style: { borderLeftColor: piece.c }, "aria-label": `Marked${n ? `, page ${n}` : ""}` });
  }

  /** The pieces below each other: [{ items, h }], each with a strong line in its color that leads back. */
  stacked(width, link, names) {
    return this.shown.map((p) => {
      const k = Math.min(1, width / p.box.w), items = p.items.map(({ p: _, g, a, lock, fo, link: __, ...i }) => ({ ...scaled(moved({ ...i }, -p.box.x, -p.box.y), 0, 0, k, k), id: uid() })), tall = p.box.h * k;
      return { h: tall + 14, items: [{ id: uid(), t: "shape", s: "line", c: p.c, w0: 4, x: -14, y: 0, w: 0, h: tall, poly: [[-14, 0], [-14, tall]] }, ...items, { id: uid(), t: "text", x: 0, y: tall + 1, w: 90, h: 14, size: 9.5, c: "#1f6feb", text: names(p), link: link(p) }] };
    });
  }

  /** A page at the end of the notebook with everything on it, or as many pages as it needs. */
  onPage() {
    const { doc } = this.ws, last = doc.pages.at(-1), { pdf, ...like } = last, paper = pdf ? "blank" : last.paper, w = like.w - 110, pages = [], items = [];
    let page = null, y = 0;
    const turn = () => { page = { ...like, id: uid(), paper }; pages.push(page); y = 96; if (pages.length === 1) items.push({ id: uid(), t: "text", p: page.id, x: 46, y: 40, w, h: 32, size: 22, b: true, c: BLACK, text: `Marked in "${doc.meta.title}"` }); else y = 48; };
    for (const piece of this.stacked(w, (p) => ({ page: p.page, box: p.box }), (p) => `page ${doc.pages.findIndex((o) => o.id === p.page) + 1}`)) { if (!page || y + piece.h > like.h - 30) turn(); items.push(...piece.items.map((i) => ({ ...moved(i, 60, y), p: page.id }))); y += piece.h + 22; }
    // Before an empty page at the end, which is there to go on writing
    const empty = !last.pdf && !doc.itemsOn(last.id).length && doc.pages.length > 1, at = empty ? doc.pages.length - 1 : doc.pages.length;
    doc.apply({ pages: [...doc.pages.slice(0, at), ...pages, ...doc.pages.slice(at)], items: [...doc.items, ...items] });
    this.ws.editor.goToPage(at);
    toast("A tap with a finger on \"page ...\" leads back to its place.", { label: "Undo", action: () => doc.undo() });
  }

  onBoard() {
    const { doc } = this.ws;
    let y = 0;
    this.ws.app.sendToBoard(this.stacked(620, () => ({ doc: doc.meta.id }), (p) => (p.page ? `${doc.meta.title}, page ${doc.pages.findIndex((o) => o.id === p.page) + 1}` : doc.meta.title).slice(0, 60)).flatMap((p) => { const items = p.items.map((i) => moved(i, 0, y)); y += p.h + 24; return items; }));
  }
}

// Marks at the margin --------------------------------------------------------------------------------------------

export class Marks {
  constructor(ws) {
    this.ws = ws;
    this.filter = null;
    this.window = new ListWindow(ws, "marks", "Marks", (doc) => this.fill(doc));
  }

  /** Beside what is selected, the line where one tapped, or the one that was written last. */
  put(kind, line = null) {
    const { ws } = this, { editor } = ws, { doc } = editor, chosen = editor.selected().filter((i) => !["mark", "marker", "fold"].includes(i.t));
    if (!line && editor.landing) { const [wx, wy] = editor.landing, page = doc.isBoard ? null : doc.nearestPage(wy, wx), o = doc.origin(page?.id); line = lineBeside(doc, page?.id ?? null, wy - o.y, wx - o.x); }
    editor.landing = null;
    line ||= chosen.length ? chosen : lineBeside(doc, ...lastPlace(doc));
    if (!line.length) return toast("There is no line here yet. The mark stands beside the line you wrote last.");
    const old = [...doc.atlas.of("mark")].find((m) => m.k === kind && lineBeside(doc, m.p || null, m.y + m.h / 2, m.x + m.w).some((i) => line.includes(i)));
    if (old) return this.remove(old);
    const mark = markFor(doc, line, MARKS.find(([k]) => k === kind));
    if (kind === "do") mark.todo = this.toDo(line);
    doc.add([mark]);
    if (chosen.length) editor.select([]);
  }

  /** A line of the note as an entry for today in the to-do list. Returns its id. */
  toDo(line) {
    const { todo } = this.ws.app, day = T.today(), id = uid(), ink = line.filter((i) => i.t === "pen"), text = line.filter((i) => i.text).map((i) => i.text).join(" ").slice(0, 300), b = ink.reduce((all, i) => union(all, boundsOf(i)), null);
    const entry = { id, ...(text ? { text } : {}), from: this.ws.doc.meta.id };
    if (b) { const k = Math.min(1.4, 26 / b.h); entry.ink = ink.map(({ p, a, g, fo, link, ...i }) => ({ ...scaled(moved(i, -b.x, -b.y), 0, 0, k, k), id: uid(), c: BLACK, w: 1.9 })).map((i) => moved(i, 1, 19 - (b.h * k) / 2)); }
    if (!b && !text) entry.text = `See "${this.ws.doc.meta.title}"`;
    todo.set(T.add(todo.data, day, entry));
    toast("On your to-do list for today.", { label: "Another Day", action: () => this.otherDay(id) });
    return id;
  }

  /** Where an entry of the to-do list is now: [day, entry] or null. */
  entry(id) {
    for (const [day, list] of Object.entries(this.ws.app.todo.data.days)) { const e = list.find((o) => o.id === id); if (e) return [day, e]; }
    return null;
  }

  otherDay(id) {
    const { todo } = this.ws.app, found = this.entry(id);
    if (!found) return;
    menu({ getBoundingClientRect: () => new DOMRect(innerWidth / 2 - 90, innerHeight - 90, 180, 10) }, Array.from({ length: 8 }, (_, i) => T.addDays(T.today(), i)).filter((d) => d !== found[0]).map((d) => ({ label: `${T.dayName(d)}${d === T.today() ? ", Today" : ""}`, action: () => { todo.set(T.move(todo.data, found[0], id, d)); this.window.soon(); } })));
  }

  remove(mark) {
    const { todo } = this.ws.app, found = mark.todo && this.entry(mark.todo);
    this.ws.doc.remove(new Set([mark.id]));
    if (found && !found[1].done) todo.set(T.remove(todo.data, found[0], mark.todo));
  }

  /** A tap on a mark, on the page or in the list. */
  tapped(mark, at) {
    const { doc } = this.ws, { todo } = this.ws.app, found = mark.todo && this.entry(mark.todo), line = lineBeside(doc, mark.p || null, mark.y + mark.h / 2, mark.x + mark.w);
    const change = (values) => doc.replace(new Map([[mark.id, { ...mark, ...values }]]));
    menu({ getBoundingClientRect: () => new DOMRect(at.x, at.y - 10, 1, 20) }, [
      { icon: "check", label: mark.done ? "Open Again" : mark.k === "ask" ? "Answered" : "Done", action: () => { change({ done: mark.done ? undefined : true }); if (found) todo.set(T.change(todo.data, found[0], mark.todo, { done: !mark.done })); } },
      found && !mark.done && { icon: "right", label: `To-Do, ${T.dayName(found[0])}...`, action: () => this.otherDay(mark.todo) }, "-",
      ...MARKS.filter(([k]) => k !== mark.k).map(([k, n, , c]) => ({ label: n, icon: k === "ask" ? "hint" : k === "exam" ? "exam" : "check", action: () => { if (found) todo.set(T.remove(todo.data, found[0], mark.todo)); change({ k, c, done: undefined, todo: k === "do" && line.length ? this.toDo(line) : undefined }); } })), "-",
      { icon: "list", label: "All Marks...", action: () => this.window.open() }, { icon: "trash", label: "Remove Mark", danger: true, action: () => this.remove(mark) },
    ]);
  }

  fill(doc) {
    const all = marked(doc);
    if (this.filter && !all.some((m) => m.mark.k === this.filter)) this.filter = null;
    const list = all.filter((m) => !this.filter || m.mark.k === this.filter), chip = (k, label) => button(label, () => { this.filter = k; this.window.show(); }, { class: this.filter === k ? "chip on" : "chip", "aria-pressed": String(this.filter === k) }), here = this.ws.editor.currentPage;
    return [
      h("div", { class: "row tight wrap" }, chip(null, `All ${all.length}`), MARKS.map(([k, n, sign]) => { const count = all.filter((m) => m.mark.k === k).length; return count > 0 && chip(k, `${sign} ${count}`); })),
      list.length ? h("div", { class: "box-list" }, list.map(({ mark, page, items, box }) => {
        const n = page ? doc.pages.findIndex((p) => p.id === page) : -1, found = mark.todo && this.entry(mark.todo), sign = h("i", { class: `mark-sign${mark.done ? " done" : ""}`, style: { background: shown(mark.c, { dark: settings.theme !== "light" }) } }, MARKS.find(([k]) => k === mark.k)[2]);
        return button([sign, pieceCanvas(doc, items, { x: box.x - 4, y: box.y - 4, w: Math.max(150, box.w + 8), h: box.h + 8 }, { width: 230, most: 70, large: 1.1 }), h("span", { class: "piece-page" }, [found ? `To-Do, ${T.dayName(found[0])}${found[1].done ? ", done" : ""}` : mark.done ? "done" : "", n < 0 ? "" : n === here ? "this page" : `page ${n + 1}`].filter(Boolean).join(", "))], () => this.ws.goTo({ page, box: { ...box, x: mark.x, w: box.x + box.w - mark.x } }), { class: "box-card mark-row", "aria-label": `${MARKS.find(([k]) => k === mark.k)[1]}${mark.done ? ", done" : ""}`, oncontextmenu: (e) => { e.preventDefault(); this.tapped(mark, { x: e.clientX, y: e.clientY }); } });
      })) : h("p", { class: "info pad" }, "No marks in this note yet."),
    ];
  }
}
/** Page and height of the line that was written last. */
function lastPlace(doc) {
  const last = [...doc.items].reverse().find((i) => ["pen", "text"].includes(i.t) && !i.lock), b = last && boundsOf(last);
  return last ? [last.p || null, b.y + b.h / 2, b.x + b.w / 2] : [null, NaN];
}
