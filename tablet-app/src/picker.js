// Choose what to take from PDFs: some pages, or snippets that are cut out of them.

import { arranged, cutOut, keepUsedPages, namePages, parsePages } from "./clips.js";
import { Doc } from "./doc.js";
import { Editor } from "./editor.js";
import { uid } from "./geometry.js";
import { previewPdf } from "./pdf.js";
import { drawPage } from "./render.js";
import { settings } from "./settings.js";
import { button, h, iconButton, layer, segments, toast } from "./ui.js";

const MARK = "#1f6feb";

/**
 * Sources are { title, doc, blob, borrowed }: `borrowed` is the id of a PDF that is
 * not stored yet. Resolves to { items }, { whole: source } or null.
 */
export function pickFromPdf(sources, { board = true, start = "pages" } = {}) {
  return new Promise((resolve) => new Picker(sources, board, start, resolve));
}

/** Let the user mark a part of one page. Resolves to the part, or null. */
export function pickPart(title, doc) {
  return new Promise((resolve) => {
    let result = null, editor = null;
    const host = h("div", { class: "host" });
    const entry = layer(h("section", { class: "picker", role: "dialog", "aria-label": title },
      h("div", { class: "bar" }, iconButton("close", "Cancel", () => entry.close()), h("strong", {}, title), h("span", { class: "space" }), h("span", { class: "info" }, "Drag over the part to keep")), host),
    () => { editor.destroy(); resolve(result); });
    editor = new Editor(host, null, { snip: (_, box) => { result = box; entry.close(); }, tap: () => true });
    editor.temporary = true;
    editor.tool = "snip";
    editor.open(doc);
    editor.view = editor.viewFor(doc.extent(), 24, 4);
  });
}

class Picker {
  constructor(sources, board, start, resolve) {
    this.board = board;
    this.mode = start;
    this.layout = "grid";
    this.notes = true;
    // A copy to look at and mark in: the documents themselves are not changed
    this.sources = sources.map((source) => ({
      ...source, chosen: new Set(), view: new Doc({ ...source.doc.meta }, { layout: "pages", pages: source.doc.pages, items: source.doc.items }), written: source.doc.items.length,
    }));
    this.current = this.sources[0];
    this.result = null;
    this.head = h("div", { class: "bar" });
    this.tools = h("div", { class: "bar tools" });
    this.body = h("div", { class: "body" });
    this.root = h("section", { class: "picker", role: "dialog", "aria-label": "Take from PDF" }, this.head, this.tools, this.body);
    this.entry = layer(this.root, () => {
      this.editor?.destroy();
      this.seen?.disconnect();
      resolve(this.result);
    });
    this.show();
  }

  marks(source = this.current) {
    return source.view.items.filter((item) => item.mark);
  }

  show() {
    this.showBody();
    this.showBars();
  }

  showBars() {
    const { current } = this, pages = this.sources.reduce((n, s) => n + s.chosen.size, 0), snips = this.sources.reduce((n, s) => n + this.marks(s).length, 0);
    const what = [pages && `${pages} ${pages === 1 ? "Page" : "Pages"}`, snips && `${snips} ${snips === 1 ? "Snippet" : "Snippets"}`].filter(Boolean).join(" and ");
    this.head.replaceChildren(...[
      iconButton("close", "Cancel", () => this.entry.close()),
      this.sources.length > 1
        ? h("select", { "aria-label": "PDF", onchange: (e) => { this.current = this.sources[e.target.value]; this.show(); } }, this.sources.map((s, i) => h("option", { value: i, selected: s === current }, s.title)))
        : h("strong", { class: "name" }, current.title),
      h("span", { class: "space" }), segments([["pages", "Pages"], ["snippets", "Snippets"]], this.mode, (mode) => { this.mode = mode; this.show(); }), h("span", { class: "space" }),
      this.board && button("Whole PDF", () => { this.result = { whole: current }; this.entry.close(); }),
      button(what ? `Add ${what}` : "Add", () => this.finish(), { class: "main", disabled: !what }),
    ].filter(Boolean));
    const arrange = this.board && segments([["grid", "Grid"], ["row", "Row"], ["column", "Column"]], this.layout, (l) => { this.layout = l; this.showBars(); });
    const notes = current.written > 0 && h("label", {}, h("input", { type: "checkbox", checked: this.notes, onchange: (e) => { this.notes = e.target.checked; } }), "With my notes");
    if (this.mode === "pages") {
      const range = h("input", { type: "text", value: namePages(current.chosen), placeholder: "Pages, such as 1-3, 7", inputMode: "text", "aria-label": "Pages",
        onchange: () => { current.chosen = new Set(parsePages(range.value, current.doc.pages.length)); this.showChosen(); this.showBars(); } });
      this.tools.replaceChildren(...[range, button("All", () => this.choose(current.doc.pages.map((_, i) => i))), button("None", () => this.choose([])), h("span", { class: "space" }), notes, arrange].filter(Boolean));
    } else {
      this.tools.replaceChildren(...[h("span", { class: "info" }, "Drag over what you need. Tap a snippet to remove it."), h("span", { class: "space" }), notes, arrange].filter(Boolean));
    }
  }

  choose(pages) {
    this.current.chosen = new Set(pages);
    this.showChosen();
    this.showBars();
  }

  showBody() {
    this.editor?.destroy();
    this.editor = null;
    this.seen?.disconnect();
    if (this.mode === "pages") this.showPages();
    else this.showSnippets();
  }

  showPages() {
    const { current } = this;
    this.seen = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) if (isIntersecting) { this.seen.unobserve(target); this.paint(current, target); }
    }, { root: this.body, rootMargin: "400px" });
    this.cards = current.doc.pages.map((page, i) => {
      const canvas = h("canvas", { width: 300, height: Math.round((300 * page.h) / page.w) });
      canvas.page = page;
      this.seen.observe(canvas);
      return button([canvas, h("span", {}, String(i + 1))], () => {
        if (!current.chosen.delete(i)) current.chosen.add(i);
        this.showChosen();
        this.showBars();
      }, { class: "page", "aria-label": `Page ${i + 1}` });
    });
    this.body.className = "body choose";
    this.body.replaceChildren(...this.cards);
    this.showChosen();
  }

  showChosen() {
    if (this.mode !== "pages") return;
    this.cards.forEach((card, i) => {
      card.classList.toggle("on", this.current.chosen.has(i));
      card.setAttribute("aria-pressed", String(this.current.chosen.has(i)));
    });
  }

  async paint(source, canvas) {
    const { page } = canvas, scale = canvas.width / page.w, ctx = canvas.getContext("2d");
    if (page.pdf) await previewPdf(page.pdf, canvas.width, () => canvas.isConnected, settings.darkPages && Boolean(settings.darkPdf || page.pdf.night));
    if (!canvas.isConnected) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawPage(ctx, source.doc, page, { pixels: scale, dark: settings.darkPages });
  }

  showSnippets() {
    const { view } = this.current, host = h("div", { class: "host" });
    this.body.className = "body";
    this.body.replaceChildren(host);
    this.editor = new Editor(host, null, {
      snip: (page, box) => {
        view.add([{ id: uid(), t: "shape", s: "rect", c: MARK, w0: 2, f: MARK, ...box, p: page, mark: true }]);
        this.showBars();
      },
      tap: (item) => {
        if (item?.mark) { view.remove(new Set([item.id])); this.showBars(); }
        return true;
      },
    });
    this.editor.temporary = true;
    this.editor.tool = "snip";
    this.editor.open(view);
    if (this.current.chosen.size) this.editor.goToPage(Math.min(...this.current.chosen));
  }

  async finish() {
    this.head.querySelector(".main").disabled = true;
    let groups = [];
    try {
      for (const source of this.sources) {
        const { doc, chosen, borrowed, blob, title } = source, options = { notes: this.notes, source: borrowed ? null : doc.meta.id };
        let own = [];
        for (const i of [...chosen].sort((a, b) => a - b)) own.push(await cutOut(doc, doc.pages[i], null, options));
        const order = new Map(doc.pages.map((p, i) => [p.id, i]));
        const marks = this.marks(source).sort((a, b) => order.get(a.p) - order.get(b.p) || a.y - b.y);
        for (const { p, x, y, w, h: height } of marks) own.push(await cutOut(doc, doc.pages[order.get(p)], { x, y, w, h: height }, options));
        if (borrowed) own = await keepUsedPages(own, borrowed, blob, title);
        groups = groups.concat(own);
      }
      this.result = { items: arranged(groups, this.board ? this.layout : "column") };
    } catch (error) {
      console.error(error);
      toast(`The pages could not be added. ${error.message || ""}`);
    }
    this.entry.close();
  }
}
