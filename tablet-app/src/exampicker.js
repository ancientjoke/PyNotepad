// Set up practice with an exam paper: find or cut out the questions and their solutions.

import { arranged, cutOut, keepUsedPages } from "./clips.js";
import { Doc } from "./doc.js";
import { Editor } from "./editor.js";
import { newExam } from "./exam.js";
import { uid } from "./geometry.js";
import { inkedPart, pdfLines } from "./pdf.js";
import { findQuestions, findSolutions } from "./questions.js";
import { button, h, iconButton, layer, segments, toast } from "./ui.js";

/** Questions on pages { w, h, pdf }: [{ name, areas: [{ page, box }] }] */
export async function findIn(pages) {
  const parts = findQuestions(await Promise.all(pages.map(async ({ w, h, pdf }) => ({ w, h, lines: await pdfLines(pdf) })))), found = [];
  for (const { name, areas } of parts) {
    const list = [];
    for (const area of areas) { const page = pages[area.page], box = await inkedPart(page.pdf, page, area); if (box && box.h > 20) list.push({ page: area.page, box }); }
    if (list.length) found.push({ name, areas: list });
  }
  return found;
}

const COLORS = { q: "#1f6feb", s: "#2e9e44" };

/** `choosePdf` lets the user pick another PDF. Resolves to { title, exam } or null. */
export const setUpExam = (paper, choosePdf) => new Promise((resolve) => new ExamPicker(paper, choosePdf, resolve));

class ExamPicker {
  constructor(paper, choosePdf, resolve) {
    this.choosePdf = choosePdf;
    this.sides = { q: this.look(paper), s: null };
    this.side = "q";
    this.questions = []; // { id, name }
    this.current = null; // id of the question that gets the next snippet
    this.same = false; // whether the next snippet still belongs to it
    this.check = "each";
    this.result = null;
    this.head = h("div", { class: "bar" });
    this.tools = h("div", { class: "bar tools" });
    this.list = h("nav", { class: "side questions", "aria-label": "Questions" });
    this.main = h("div", { class: "body" });
    this.entry = layer(h("section", { class: "picker", role: "dialog", "aria-label": "Practice an exam" }, this.head, this.tools, h("div", { class: "body" }, this.list, this.main)), () => {
      this.editor?.destroy();
      resolve(this.result);
    });
    this.show();
    this.find();
  }

  look(source) {
    return { ...source, view: new Doc({ ...source.doc.meta }, { layout: "pages", pages: source.doc.pages, items: [] }) };
  }

  marks(side, id) {
    const found = this.sides[side]?.view.items.filter((item) => item.q === id) || [];
    const { pages } = this.sides[side]?.view || {}, order = new Map(pages?.map((p, i) => [p.id, i]));
    return found.sort((a, b) => order.get(a.p) - order.get(b.p) || a.y - b.y);
  }

  show() {
    this.showMain();
    this.showBars();
  }

  showBars() {
    const count = this.questions.length, solved = this.questions.filter(({ id }) => this.marks("s", id).length).length;
    this.head.replaceChildren(
      iconButton("close", "Cancel", () => this.entry.close()), h("strong", { class: "name" }, this.sides.q.title), h("span", { class: "space" }),
      segments([["q", `Questions${count ? ` (${count})` : ""}`], ["s", `Solutions${solved ? ` (${solved})` : ""}`]], this.side, (side) => { this.side = side; this.show(); if (side === "s" && !solved) this.find(); }),
      h("span", { class: "space" }), button("Start Practice", () => this.finish(), { class: "main", disabled: !count }),
    );
    const ready = this.sides[this.side];
    this.tools.replaceChildren(...[
      ready && button(this.busy ? "Searching..." : "Find Automatically", () => this.find(), { class: "chip", disabled: this.busy }),
      ready && button("Clear", () => this.clear(), { class: "chip" }),
      this.side === "q" && segments([[false, "Next Question"], [true, "Same Question"]], this.same, (same) => { this.same = same; this.showBars(); }),
      h("span", { class: "info" }, this.side === "q" ? "Drag over each question. Tap one to remove it." : ready ? `Drag over the solution of question ${this.questions.find((q) => q.id === this.current)?.name ?? ""}.` : ""),
      h("span", { class: "space" }),
      solved > 0 && segments([["each", "Check Each"], ["end", "Check at the End"]], this.check, (check) => { this.check = check; this.showBars(); }),
    ].filter(Boolean));
    this.list.replaceChildren(...this.questions.map((question) => {
      const [parts, solution] = [this.marks("q", question.id).length, this.marks("s", question.id).length];
      return button([h("span", { class: "text" }, `Question ${question.name}`), h("span", { class: "count" }, `${parts > 1 ? `\u00d7${parts} ` : ""}${solution ? "\u2713" : ""}`)], () => {
        this.current = question.id;
        this.same = this.side === "q";
        const [mark] = this.marks(this.side, question.id);
        if (mark && this.editor) this.editor.glide(this.editor.viewFor(this.sides[this.side].view.worldBounds(mark), 40, 1.6));
        this.showBars();
      }, { class: question.id === this.current ? "on" : "" });
    }));
    if (!count) this.list.append(h("p", { class: "info" }, this.busy ? "Looking for questions..." : "No questions yet."));
    this.list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }

  showMain() {
    this.editor?.destroy();
    this.editor = null;
    const side = this.sides[this.side];
    if (!side) {
      this.main.replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Where are the solutions?"), h("p", {}, "They appear next to your work when you check a question."), h("div", { class: "row" },
        button("In Another PDF...", () => this.addSolutions(), { class: "main" }), button("In the Same PDF", () => this.setSolutions(this.sides.q)))));
      return;
    }
    const host = h("div", { class: "host" });
    this.main.replaceChildren(host);
    this.editor = new Editor(host, null, {
      snip: (page, box) => this.snipped(page, box),
      tap: (item) => { if (item?.q) this.remove(item); return true; },
    });
    this.editor.temporary = true;
    this.editor.tool = "snip";
    this.editor.open(side.view);
  }

  async addSolutions() {
    const source = await this.choosePdf();
    if (source) this.setSolutions(source);
  }

  setSolutions(source) {
    this.sides.s = this.look(source);
    this.current ??= this.questions[0]?.id;
    this.show();
    this.find();
  }

  mark(side, question, page, box) {
    return { id: uid(), t: "shape", s: "rect", c: COLORS[side], w0: 1.6, f: COLORS[side], ...box, p: page, mark: true, q: question.id, label: question.name };
  }

  snipped(page, box) {
    const { side } = this, { view } = this.sides[side];
    let question = this.questions.find((q) => q.id === this.current);
    if (side === "q" && (!this.same || !question)) {
      const names = this.questions.map((q) => Number(q.name)).filter(Boolean);
      question = { id: uid(), name: String(Math.max(0, ...names) + 1) };
      this.questions.push(question);
    }
    if (!question) return toast("Mark the questions first.");
    this.current = question.id;
    view.add([this.mark(side, question, page, box)]);
    if (side === "s") {
      // On to the next question that has no solution yet
      const at = this.questions.indexOf(question), next = [...this.questions.slice(at + 1), ...this.questions].find((q) => !this.marks("s", q.id).length);
      if (next) this.current = next.id;
    }
    this.showBars();
  }

  remove(item) {
    this.sides[this.side].view.remove(new Set([item.id]));
    this.dropEmpty();
    this.current = this.side === "s" ? item.q : this.current;
    this.showBars();
  }

  dropEmpty() {
    this.questions = this.questions.filter(({ id }) => this.marks("q", id).length);
    if (!this.questions.some(({ id }) => id === this.current)) this.current = this.questions[this.questions.length - 1]?.id ?? null;
  }

  clear() {
    const { view } = this.sides[this.side];
    view.apply({ items: [] });
    if (this.side === "q") this.questions = [];
    this.dropEmpty();
    this.showBars();
  }

  /** Look for numbers of questions and mark what belongs to them. */
  async find() {
    const { side } = this, source = this.sides[side];
    if (!source || this.busy || source.view.pages.some((p) => !p.pdf)) return;
    this.busy = true;
    this.showBars();
    let found = 0;
    try {
      const pages = await Promise.all(source.view.pages.map(async (page) => ({ w: page.w, h: page.h, lines: await pdfLines(page.pdf) })));
      const parts = side === "q" ? findQuestions(pages) : findSolutions(pages, source.doc === this.sides.q.doc), marks = [], questions = side === "q" ? [] : this.questions;
      for (const { name, areas } of parts) {
        let question = questions.find((q) => q.name === name);
        if (side === "s" && !question) continue;
        if (!question) questions.push((question = { id: uid(), name }));
        for (const area of areas) {
          const page = source.view.pages[area.page], box = await inkedPart(page.pdf, page, area);
          if (box && box.h > 20) marks.push(this.mark(side, question, page.id, box));
          if (!this.root?.isConnected && !this.head.isConnected) return; // closed in the meantime
        }
        found++;
      }
      if (found) {
        source.view.apply({ items: marks });
        if (side === "q") this.questions = questions;
        this.dropEmpty();
        this.current = this.questions[0]?.id ?? null;
      }
    } catch (error) {
      console.error(error);
    } finally {
      this.busy = false;
    }
    if (!this.head.isConnected) return;
    if (found) toast(`${found} ${side === "q" ? "questions" : "solutions"} found. Please have a quick look at them.`);
    else toast(side === "q" ? "Nothing was found by itself. Drag over each question instead." : "No solutions were found by themselves. Drag over them instead.");
    this.showBars();
  }

  async finish() {
    this.head.querySelector(".main").disabled = true;
    toast("Preparing the questions...");
    try {
      const cut = [];
      for (const question of this.questions) {
        for (const side of ["q", "s"]) {
          const source = this.sides[side];
          for (const { p, x, y, w, h: height } of this.marks(side, question.id)) {
            const page = source.view.pages.find((one) => one.id === p);
            cut.push({ question, side, group: await cutOut(source.doc, page, { x, y, w, h: height }, { source: source.borrowed ? null : source.doc.meta.id }) });
          }
        }
      }
      let groups = cut.map(({ group }) => group);
      const files = new Map([this.sides.q, this.sides.s].filter((s) => s?.borrowed).map((s) => [s.borrowed, s]));
      for (const [file, { blob, title }] of files) groups = await keepUsedPages(groups, file, blob, title);
      const pieces = (question, side) => arranged(cut.flatMap((c, i) => (c.question === question && c.side === side ? [groups[i]] : [])), "column", 4);
      const questions = this.questions.map((question) => ({ name: question.name, q: pieces(question, "q"), s: pieces(question, "s") }));
      this.result = { title: this.sides.q.title, exam: newExam(questions, this.check) };
    } catch (error) {
      console.error(error);
      toast(`The questions could not be prepared. ${error.message || ""}`);
    }
    this.entry.close();
  }
}
