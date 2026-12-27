// The questions of an exam at the right edge: where one is, what is done, and the way to each of
// them. Wide with small pictures, or narrow with numbers only.

import { cardsOf, minutes, STATES } from "./paper.js";
import { boardPicture } from "./render.js";
import { settings } from "./settings.js";
import { button, h, iconButton, menu, reveal, segments, time, toast } from "./ui.js";

const WIDE = 222, SLIM = 58;

export class ExamPanel {
  constructor(ws) {
    this.ws = ws;
    this.element = h("aside", { class: "exam-panel", hidden: true, "aria-label": "Questions" });
    this.active = 0; // when something was done the last time, for the time of a question
    addEventListener("pointerdown", () => { this.active = Date.now(); }, true);
  }

  get wide() {
    return settings.examPanel !== "slim" && this.ws.panes.length < 2 && innerWidth > 900;
  }

  get width() {
    return this.element.hidden ? 0 : this.wide ? WIDE : SLIM;
  }

  get paper() {
    return this.ws.app.paperOf(this.ws.doc);
  }

  show() {
    const { ws, element, paper } = this, { app, doc } = ws, was = this.width;
    element.hidden = !paper || ws.root.classList.contains("calm") || !ws.wideEnough;
    ws.root.style.setProperty("--exam", `${this.width}px`);
    if (was !== this.width) ws.editor?.soon();
    if (element.hidden) { this.key = null; return; }
    const cards = cardsOf(paper), docs = cards.map((c) => app.linked(c.doc, () => ws.showRailSoon())), { wide } = this, states = docs.map((d) => d?.meta.state || "");
    const key = JSON.stringify([paper.meta.id, paper.meta.title, doc.meta.id, wide, settings.darkPages, Boolean(paper.meta.timer), paper.meta.timer?.on, cards.map((c, i) => [c.id, c.q.name, states[i], minutes(docs[i]?.meta.spent)])]);
    if (key !== this.key) { this.key = key; this.build(paper, cards, docs, states); }
    this.paint(docs);
    this.showClock();
  }

  build(paper, cards, docs, states) {
    const { ws, element, wide } = this, { app, doc } = ws, done = states.filter((s) => s === "done").length, onPaper = paper === doc, scrolled = this.list?.scrollTop;
    const rows = cards.map((card, i) => {
      const here = card.doc === doc.meta.id, [label, color] = STATES[states[i]], spent = minutes(docs[i]?.meta.spent), name = docs[i]?.meta.title || `Question ${card.q.name}`;
      const row = button(wide ? [h("canvas", { width: 144, height: 104 }), h("span", { class: "q-text" }, h("b", {}, name), h("small", { style: { color: color || "" } }, [states[i] ? label : "", spent].filter(Boolean).join(", ") || label))] : h("b", {}, card.q.name), () => app.openQuestion(card.doc), {
        class: `q-row ${here ? "on" : ""} ${states[i]}`, "aria-label": `Question ${card.q.name}`, title: name, "aria-current": here ? "page" : undefined, style: { "--state": color || "transparent" },
        oncontextmenu: (e) => { e.preventDefault(); this.menu(row, card, states[i]); },
      });
      // What one wants to say about the question that is open
      return here && wide ? h("div", { class: "q-open" }, row, h("div", { class: "q-tools" }, segments([["", "To Do"], ["again", "Again"], ["done", "Done"]], states[i], (s) => app.setState(card.doc, s)), iconButton("more", "Question Options", (e) => this.menu(e.currentTarget, card, states[i])))) : row;
    });
    this.list = h("div", { class: "q-list" }, rows, !cards.length && wide && h("p", { class: "info" }, "Drag over a question on the paper to give it its own whiteboard."));
    this.clock = button("", (e) => this.timer(e.currentTarget), { class: "q-clock", "aria-label": "Exam Timer", title: "Exam timer" });
    element.classList.toggle("slim", !wide);
    element.replaceChildren(...[
      h("div", { class: "q-head" }, wide && h("span", { class: "q-count" }, cards.length ? `${done} of ${cards.length} done` : "No questions yet"), iconButton(wide ? "next" : "back", wide ? "Narrow List" : "Wide List", () => { settings.examPanel = wide ? "slim" : "wide"; this.show(); ws.arrange(); })),
      h("div", { class: "q-progress", role: "progressbar", "aria-valuenow": String(done), "aria-valuemax": String(cards.length) }, states.map((s) => h("i", { style: { background: STATES[s][1] || "" } }))),
      button([h("span", { class: "q-paper" }, ws.icon("exam")), wide && h("b", {}, "Exam Paper")], () => app.openPaper(), { class: `q-row paper ${onPaper ? "on" : ""}`, "aria-label": "Exam Paper", "aria-current": onPaper ? "page" : undefined }),
      this.list,
      h("div", { class: "q-foot" }, button([ws.icon("plus"), wide && "Question"], () => this.cutOut(), { "aria-label": "Cut Out a Question", title: "Cut out a question" }), this.clock),
    ].filter(Boolean));
    this.list.scrollTop = scrolled || 0;
    requestAnimationFrame(() => reveal(this.list.querySelector(".on"), this.list));
  }

  /** Small pictures of the whiteboards. They are made only if something changed. */
  paint(docs) {
    if (!this.wide) return;
    const { ws } = this, canvases = [...this.list.querySelectorAll("canvas")];
    canvases.forEach((canvas, i) => {
      const doc = docs[i];
      if (!doc) return;
      const picture = boardPicture(doc, 72, 52, { ...ws.editor.env, pixels: 2 });
      if (canvas.items === doc.items && canvas.sharp) return;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = settings.darkPages ? "#000" : "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (picture) ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      [canvas.items, canvas.sharp] = [doc.items, picture?.sharp];
    });
  }

  menu(anchor, card, state) {
    const { app, doc } = this.ws, paper = this.paper;
    menu(anchor, [
      card.doc !== doc.meta.id && { icon: "board", label: "Open", action: () => app.openQuestion(card.doc) }, { icon: "search", label: "Show on the Paper", action: async () => { if (paper !== this.ws.doc) await app.openPaper(); setTimeout(() => app.lookAtPaper(card.q.box), 380); } }, "-",
      ...Object.entries(STATES).map(([key, [label]]) => ({ label, checked: state === key, action: () => app.setState(card.doc, key) })), "-",
      { icon: "pen", label: "Rename...", action: () => app.renameQuestion(card) }, { icon: "trash", label: "Remove Question", danger: true, action: () => app.removeQuestion(card) },
    ]);
  }

  async cutOut() {
    await this.ws.app.openPaper();
    this.ws.editor.setTool("snip");
    settings.options = true;
    this.ws.showTools();
  }

  // Time ----------------------------------------------------------------------------------------------

  timer(anchor) {
    const { ws, paper } = this, { timer } = paper.meta, set = (value) => ws.app.updateMeta(paper.meta.id, { timer: value }).then(() => { this.key = null; this.show(); });
    menu(anchor, [
      timer && { icon: timer.on ? "pause" : "play", label: timer.on ? "Pause" : timer.left === timer.minutes * 60 ? "Start" : "Go On", action: () => set({ ...timer, on: !timer.on }) },
      timer && timer.left < timer.minutes * 60 && { label: "Start Again", action: () => set({ ...timer, left: timer.minutes * 60, on: true }) }, timer && "-",
      ...[30, 60, 90, 120, 180].map((n) => ({ label: `${n} Minutes`, checked: timer?.minutes === n, action: () => set({ minutes: n, left: n * 60, on: true }) })),
      timer && "-", timer && { label: "No Timer", action: () => set(null) },
    ]);
  }

  showClock() {
    const { timer } = this.paper?.meta || {}, { clock } = this;
    if (!clock) return;
    const left = timer?.left ?? 0, text = !timer ? (this.wide ? "Timer" : "") : left >= 3600 && this.wide ? `${Math.floor(left / 3600)}:${String(Math.floor(left / 60) % 60).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}` : this.wide ? time(left) : `${Math.ceil(left / 60)}'`;
    if (clock.text !== text || !clock.firstChild) { clock.text = text; clock.replaceChildren(...[(!timer || this.wide) && this.ws.icon("clock"), text].filter(Boolean)); }
    clock.classList.toggle("on", Boolean(timer?.on));
    clock.classList.toggle("late", Boolean(timer) && left < 300);
  }

  /** Every second: the time of the exam, and of the question somebody is working on. */
  tick() {
    const { ws, paper } = this, { doc } = ws;
    if (!paper || ws.root.hidden || document.hidden) return;
    const { timer } = paper.meta, keep = (id, values) => { values.at = Date.now(); return ws.app.updateMeta(id, values).catch(() => {}); };
    if (timer?.on && timer.left > 0) {
      timer.left--;
      this.showClock();
      if (!timer.left) { timer.on = false; toast("Time is up."); }
      if (timer.left % 15 === 0) ws.app.updateMeta(paper.meta.id, { timer });
    }
    if (doc !== paper && Date.now() - this.active < 90000) {
      doc.meta.spent = (doc.meta.spent || 0) + 1;
      if (doc.meta.spent % 15 === 0) keep(doc.meta.id, { spent: doc.meta.spent });
      if (doc.meta.spent % 60 === 0) this.show();
    }
  }
}
