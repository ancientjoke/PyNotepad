// The list of pages at the left: go to a page, or choose some of them to move, copy, share or delete.

import { changedItems } from "./atlas.js";
import { cutOut } from "./clips.js";
import { PAPERS } from "./doc.js";
import { icon } from "./icons.js";
import { pdfContents, previewPdf } from "./pdf.js";
import { drawPage } from "./render.js";
import { settings } from "./settings.js";
import { button, h, iconButton, menu, toast } from "./ui.js";

const WIDTH = 260; // of a small picture, in pixels

export class PageList {
  constructor(ws, panel) {
    Object.assign(this, { ws, panel, chosen: null, listed: null, items: null, rows: [], contents: [], contentsOf: null, marked: -1 });
  }

  get shown() {
    return !this.panel.hidden;
  }

  show() {
    const { ws, panel } = this, { doc, editor } = ws;
    if (doc.isBoard) { panel.hidden = true; return; }
    const scroll = panel.scrollTop;
    if (this.contentsOf !== doc) { this.contentsOf = doc; this.contents = []; this.chosen = null; this.readContents(doc); }
    [this.listed, this.items] = [doc.pages, doc.items];
    if (this.chosen) this.chosen = new Set([...this.chosen].filter((id) => doc.pages.some((p) => p.id === id)));
    this.seen?.disconnect();
    this.seen = new IntersectionObserver((entries) => entries.filter((e) => e.isIntersecting).forEach((e) => { this.seen.unobserve(e.target); this.paint(doc, e.target); }), { root: panel, rootMargin: "300px" });
    const jump = (label, index, depth = 0) => button(label, () => editor.goToPage(index), { class: "entry jump", style: { paddingLeft: `${10 + depth * 12}px` } });
    const marks = doc.pages.flatMap((p, i) => (doc.marks.includes(p.id) ? [jump(`\u2605 Page ${i + 1}`, i)] : []));
    const contents = this.contents.flatMap(({ title, page, depth }) => { const i = doc.pages.findIndex((p) => p.pdf?.page === page); return i < 0 ? [] : [jump(title, i, depth)]; });
    const top = this.chosen ? [] : [marks.length > 0 && h("details", { open: true }, h("summary", {}, "Bookmarks"), marks), contents.length > 0 && h("details", { open: true }, h("summary", {}, "Contents"), contents)].filter(Boolean);
    panel.classList.toggle("wide", contents.length > 0 && !this.chosen);
    panel.classList.toggle("choosing", Boolean(this.chosen));
    this.rows = doc.pages.map((page, i) => this.row(page, i));
    panel.replaceChildren(this.head(), ...top, ...this.rows, this.chosen ? "" : button("Add Page", () => { doc.addPage(null); editor.goToPage(doc.pages.length - 1); }, { class: "chip" }));
    panel.scrollTop = scroll;
    this.marked = editor.currentPage;
  }

  /** What can be done with the pages that are chosen. */
  head() {
    const { doc } = this.ws, { chosen } = this;
    if (!chosen) return h("div", { class: "pages-head" }, h("b", {}, `${doc.pages.length} ${doc.pages.length === 1 ? "Page" : "Pages"}`), button("Select", () => this.choose(new Set()), { class: "chip" }));
    const ids = () => doc.pages.filter((p) => chosen.has(p.id)).map((p) => p.id), none = { disabled: !chosen.size }, all = chosen.size === doc.pages.length;
    return h("div", { class: "pages-head" },
      h("b", {}, `${chosen.size} chosen`), button(all ? "None" : "All", () => this.choose(new Set(all ? [] : doc.pages.map((p) => p.id))), { class: "chip" }), button("Done", () => this.choose(null), { class: "chip primary" }),
      h("div", { class: "pages-do" },
        iconButton("pdf", "Share as PDF", (e) => menu(e.currentTarget, [{ icon: "pdf", label: "Share as PDF...", action: () => this.ws.exportPdf("share", ids()) }, { icon: "import", label: "Save as PDF...", action: () => this.ws.exportPdf("save", ids()) }]), none),
        iconButton("copy", "Duplicate", () => { const fresh = doc.copyPages(ids()); this.choose(new Set(fresh)); }, none),
        iconButton("trash", "Delete", () => { const list = ids(); doc.removePages(list); this.choose(null); toast(`${list.length} ${list.length === 1 ? "page" : "pages"} deleted.`, { label: "Undo", action: () => doc.undo() }); }, { disabled: !chosen.size || all })));
  }

  choose(chosen) {
    this.chosen = chosen;
    this.show();
  }

  row(page, i) {
    const { ws } = this, { doc, editor } = ws, on = this.chosen?.has(page.id), canvas = h("canvas", { width: WIDTH, height: Math.round((WIDTH * page.h) / page.w) });
    canvas.page = page;
    const pick = () => { if (this.chosen.has(page.id)) this.chosen.delete(page.id); else this.chosen.add(page.id); this.show(); };
    const element = h("div", { class: `small${i === editor.currentPage ? " on" : ""}${on ? " chosen" : ""}`, oncontextmenu: (e) => { e.preventDefault(); if (!this.chosen) this.menu(element, page, i); } },
      button(canvas, () => (this.chosen ? pick() : editor.goToPage(i)), this.chosen ? { "aria-label": `Choose page ${i + 1}`, "aria-pressed": String(Boolean(on)) } : { "aria-label": `Page ${i + 1}` }),
      h("span", {}, doc.marks.includes(page.id) && h("b", {}, "\u2605 "), String(i + 1)),
      this.chosen ? h("span", { class: "grip", title: "Drag to another place", onpointerdown: (e) => this.drag(e, element, page) }, icon("grip")) : iconButton("more", `Page ${i + 1} options`, (e) => this.menu(e.currentTarget, page, i)));
    this.seen.observe(canvas);
    return element;
  }

  /** Pages are dragged by their grip; all that are chosen come along. */
  drag(event, element, page) {
    event.preventDefault();
    const { doc } = this.ws, { panel, rows } = this, ids = this.chosen.has(page.id) ? doc.pages.filter((p) => this.chosen.has(p.id)).map((p) => p.id) : [page.id], line = h("div", { class: "drop-line" }), grip = event.currentTarget;
    let at = null, y = event.clientY, rolling = 0;
    const place = () => {
      const box = panel.getBoundingClientRect(), top = y - box.top, edge = top < 50 ? top - 50 : top > box.height - 50 ? top - box.height + 50 : 0;
      if (edge) panel.scrollTop += edge / 5;
      at = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
      const beside = rows[at < 0 ? rows.length - 1 : at];
      line.style.top = `${(at < 0 ? beside.offsetTop + beside.offsetHeight + 4 : beside.offsetTop - 6)}px`;
      rolling = requestAnimationFrame(place);
    };
    const move = (e) => { y = e.clientY; }, end = (e) => {
      cancelAnimationFrame(rolling);
      grip.removeEventListener("pointermove", move);
      for (const name of ["pointerup", "pointercancel"]) grip.removeEventListener(name, end);
      line.remove();
      for (const r of rows) r.classList.remove("moving");
      if (e.type === "pointerup" && at !== null) doc.movePages(ids, at < 0 ? null : doc.pages[at].id);
    };
    grip.setPointerCapture(event.pointerId);
    grip.addEventListener("pointermove", move);
    for (const name of ["pointerup", "pointercancel"]) grip.addEventListener(name, end);
    rows.forEach((r, i) => r.classList.toggle("moving", ids.includes(doc.pages[i].id)));
    panel.append(line);
    place();
  }

  /** The page in view is marked, and the list follows. */
  mark() {
    const at = this.ws.editor.currentPage, { rows } = this;
    if (!this.shown || !rows.length || this.marked === at || this.listed !== this.ws.doc.pages) return;
    rows[this.marked]?.classList.remove("on");
    this.marked = at;
    rows[at]?.classList.add("on");
    rows[at]?.scrollIntoView({ block: "nearest" });
  }

  /** After a change. The list must never offer pages in an order that is no longer true; small pictures can wait. */
  changed() {
    clearTimeout(this.timer);
    if (!this.shown) return;
    if (this.listed !== this.ws.doc.pages) this.show();
    else this.timer = setTimeout(() => this.shown && this.ws.doc && this.fresh(), 500);
  }

  /** Only the small pictures of the pages that changed are painted again, and only if they can be seen. */
  fresh() {
    const { doc } = this.ws, before = this.items;
    if (this.listed !== doc.pages || !before) return this.show();
    const changed = new Set(changedItems(before, doc.items).map((i) => i.p));
    this.items = doc.items;
    for (const canvas of this.panel.querySelectorAll("canvas")) if (changed.has(canvas.page?.id)) { this.seen.unobserve(canvas); this.seen.observe(canvas); }
  }

  async readContents(doc) {
    const file = doc.pages.find((p) => p.pdf)?.pdf.file;
    if (!file) return;
    const contents = await pdfContents(file).catch(() => []);
    if (this.contentsOf !== doc || !contents.length) return;
    this.contents = contents;
    if (this.shown && this.ws.doc === doc) this.show();
  }

  async paint(doc, canvas) {
    const { page } = canvas, scale = canvas.width / page.w, ctx = canvas.getContext("2d");
    if (page.pdf) await previewPdf(page.pdf, canvas.width, () => canvas.isConnected, settings.darkPages && Boolean(settings.darkPdf || page.pdf.night));
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawPage(ctx, doc, page, { pixels: scale, dark: settings.darkPages });
  }

  menu(anchor, page, index) {
    const { ws } = this, { doc } = ws, marked = doc.marks.includes(page.id);
    menu(anchor, [
      { icon: "star", label: marked ? "Remove Bookmark" : "Bookmark", action: () => { ws.setMarks(marked ? doc.marks.filter((m) => m !== page.id) : [...doc.marks, page.id]); this.show(); } },
      { icon: "check", label: "Select Pages", action: () => this.choose(new Set([page.id])) },
      { icon: "plus", label: "Add Page Below", action: () => doc.addPage(page.id) },
      { icon: "all", label: "Duplicate Page", action: () => doc.copyPage(page.id) },
      { icon: "board", label: "Put on a Whiteboard...", action: async () => ws.app.sendToBoard(await cutOut(doc, page, null, { source: doc.meta.id })) },
      { icon: "pdf", label: "Share This Page as PDF...", action: () => ws.exportPdf("share", [page.id]) },
      { label: "Move Up", disabled: index === 0, action: () => doc.movePage(page.id, -1) },
      { label: "Move Down", disabled: index === doc.pages.length - 1, action: () => doc.movePage(page.id, 1) },
      !page.pdf && { icon: "turn", label: page.w > page.h ? "Upright" : "Landscape", action: () => doc.turnPage(page.id) },
      !page.pdf && { icon: "notebook", label: "Paper...", action: () => menu(anchor, Object.entries(PAPERS).map(([key, label]) => ({ label, checked: page.paper === key, action: () => doc.setPaper(page.id, key) }))) },
      "-", { icon: "trash", label: "Delete Page", danger: true, disabled: doc.pages.length < 2, action: () => { doc.removePage(page.id); toast("Page deleted.", { label: "Undo", action: () => doc.undo() }); } },
    ]);
  }
}
