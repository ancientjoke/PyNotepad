// The writing screen: toolbars and one or two documents side by side.

import { arranged, cutOut, grouped } from "./clips.js";
import { Doc, PAPERS } from "./doc.js";
import { Editor } from "./editor.js";
import { Exam } from "./exam.js";
import { importImage, toPdf, toPicture } from "./export.js";
import { grow, uid } from "./geometry.js";
import { PENS } from "./ink.js";
import { openPdf, previewPdf } from "./pdf.js";
import { pickFromPdf, pickPart } from "./picker.js";
import { drawItem, drawPage, HEADER, OPEN, shown } from "./render.js";
import { canRecognize, copyText, shareText } from "./shell.js";
import { onSetting, settings } from "./settings.js";
import { canRecord, playing, Recorder } from "./sound.js";
import { store } from "./store.js";
import { askText, button, closeTop, colorDots, dialog, h, iconButton, menu, palette, pickFiles, popover, segments, slider, time, toast } from "./ui.js";
import { addVersion, allVersions, keepVersion, letter, removeVersion, showVersion, startVersions } from "./versions.js";
import { convertToText, prepareLanguage, readWriting } from "./writing.js";

const TOOLS = [
  ["pen", "Pen"], ["marker", "Marker"], ["eraser", "Eraser"], ["lasso", "Select"], ["shape", "Shape"], ["text", "Text"], ["note", "Note"],
  ["tape", "Cover"], ["snip", "Snippet"], ["laser", "Pointer"], ["hand", "Hand"],
];
const SHAPES = { line: "Line", arrow: "Arrow", rect: "Rectangle", ellipse: "Ellipse", triangle: "Triangle", axes: "Axes" };
const INK = ["#1e1e1e", "#1e66f5", "#d62828", "#2e9e44", "#f77f00", "#7c3aed", "#0e9f9a", "#8b5e34"];
const MARKERS = ["#ffe600", "#a5f28f", "#8fd8ff", "#ffb3d1", "#ffc078", "#d5b8ff"];
const COVERS = ["#f2a65a", "#8ab6d6", "#9ccc9c", "#d9a5c7", "#c9ccd1", "#1e1e1e"];
const NOTES = ["#fff2a8", "#ffd6d6", "#d7f5d0", "#cfe8ff", "#e9dcff", "#ffffff"];
let clipboard = []; // items that were copied, for all documents

export class Workspace {
  constructor(app) {
    this.app = app;
    this.panes = [];
    this.recorder = new Recorder();
    this.top = h("div", { class: "bar top" });
    this.options = h("div", { class: "options", role: "toolbar", "aria-label": "Options" });
    this.area = h("div", { class: "panes" });
    this.panel = h("aside", { class: "pages", hidden: true, "aria-label": "Pages" });
    this.selectionBar = h("div", { class: "selection", hidden: true, role: "toolbar", "aria-label": "Selection" });
    this.examBar = h("div", { class: "exam", hidden: true, role: "toolbar", "aria-label": "Practice" });
    setInterval(() => this.tick(), 1000);
    this.calm = iconButton("fit", "Show Tools", () => this.setCalm(false), { class: "calm-button" });
    this.root = h("section", { class: "workspace", hidden: true }, this.top, h("div", { class: "columns" }, this.panel, h("div", { class: "stage" }, this.area, this.options, this.examBar)), this.selectionBar, this.calm);
    // Touching the options must not close the keyboard while typing
    this.options.addEventListener("pointerdown", (e) => { if (this.editor?.typing && e.target.tagName !== "INPUT") e.preventDefault(); });
    onSetting((key) => {
      if (this.root.hidden) return;
      if (["pen", "marker", "shape", "tool", "darkPages", "eraser", "text", "note", "lasso", "tape", "options"].includes(key)) this.showTools();
      if (key === "darkPages") this.panes.forEach((p) => p.editor.redraw());
    });
    document.addEventListener("keydown", (e) => this.key(e));
  }

  get editor() {
    return this.active?.editor;
  }

  get doc() {
    return this.editor?.doc;
  }

  // Panes ------------------------------------------------------------------------------

  addPane(doc) {
    const host = h("div", { class: "host" }), label = h("span", { class: "label" }), title = h("span");
    const pane = { host, label, title };
    pane.head = h("div", { class: "head" }, title, iconButton("close", "Close", () => this.closePane(pane)));
    pane.root = h("div", { class: "pane" }, pane.head, host);
    pane.root.addEventListener("pointerdown", () => this.activate(pane), true);
    host.addEventListener("dragover", (e) => e.preventDefault());
    host.addEventListener("drop", (e) => { e.preventDefault(); this.activate(pane); this.insertFiles([...e.dataTransfer.files]); });
    this.area.append(pane.root);
    this.panes.push(pane);
    pane.stack = []; // whiteboards that lead to the document shown here
    pane.editor = new Editor(host, (id, ready) => this.app.linked(id, ready), {
      change: () => { if (pane === this.active) this.changed(); },
      view: () => { if (pane === this.active) { this.showPosition(); this.placeSelectionBar(); } },
      selection: (moving) => this.showSelection(moving),
      tool: () => this.panes.forEach((p) => { p.editor.tool = pane.editor.tool; }),
      gesture: (kind, worked) => worked && kind !== "scratch" && toast(kind === "undo" ? "Undone" : "Redone"),
      turnCard: (item, step) => this.turnCard(pane.editor, item, step),
      openCard: (item) => this.app.openCard(pane.editor, item),
      snip: (page, box) => this.snipped(pane.editor, page, box),
      arranged: (items, layout) => arranged(grouped(items), layout),
      room: () => (this.panes.length > 1 ? 0 : 54),
      typing: () => this.showTools(),
      ink: (item) => this.recorder.stamp(item),
      versions: (frame) => this.versionBar(pane.editor, frame),
    });
    host.append(label);
    this.active = pane;
    pane.editor.open(doc);
    this.root.classList.toggle("split", this.panes.length > 1);
    return pane;
  }

  activate(pane) {
    if (pane === this.active || !this.panes.includes(pane)) return;
    this.editor?.finishText();
    this.editor?.select([]);
    this.active = pane;
    this.show();
  }

  closePane(pane) {
    pane.editor.destroy();
    pane.root.remove();
    this.panes = this.panes.filter((p) => p !== pane);
    this.root.classList.toggle("split", this.panes.length > 1);
    if (pane === this.active) this.active = this.panes[0] || null;
    this.app.released();
    if (this.active) this.show();
  }

  closeAll() {
    this.setCalm(false);
    this.panel.hidden = true;
    this.selectionBar.hidden = true;
    [...this.panes].forEach((pane) => this.closePane(pane));
  }

  /** Show another document in the active pane. */
  open(doc) {
    this.root.hidden = false;
    if (this.active) this.editor.open(doc);
    else this.addPane(doc);
    this.app.released();
    this.show();
  }

  show() {
    this.panes.forEach((p) => {
      p.root.classList.toggle("active", p === this.active);
      p.title.textContent = p.editor.doc?.meta.title ?? "";
    });
    this.showTools();
    this.showSelection();
    this.showPosition();
    this.openExam();
    if (!this.panel.hidden) this.showPages();
  }

  // Practicing an exam ------------------------------------------------------------------------------

  openExam() {
    const { doc } = this;
    if (this.exam?.doc === doc) return;
    this.exam = doc.exam ? new Exam(doc) : null;
    this.root.classList.toggle("practicing", Boolean(this.exam));
    if (this.exam && !Object.keys(doc.exam.placed).length) this.lookAt(this.exam.place(), false);
    this.showExam();
  }

  /** Question at the top, with room to write below it. */
  lookAt(box, smooth = true) {
    const { editor } = this, room = 90, height = editor.height - editor.top - room;
    const wide = Math.min(1.7, (editor.width - 40) / box.w), scale = this.upright ? wide : Math.max(0.3, Math.min(wide, height / Math.max(box.h + 120, 260)));
    const view = { scale, x: editor.width / 2 - (box.x + box.w / 2) * scale, y: editor.top + 6 - box.y * scale };
    // Upright, a solution lies at the end: if not all of it fits, show the end
    if (this.upright && this.exam?.solutionShown) view.y = Math.min(view.y, editor.height - room - (box.y + box.h) * scale);
    if (smooth) editor.glide(view, 320);
    else { editor.view = view; editor.redraw(); }
  }

  get upright() {
    return this.editor.height > this.editor.width * 1.1;
  }

  showExam() {
    const { exam } = this;
    this.examBar.hidden = !exam;
    if (!exam) return;
    const { data, question } = exam, checking = exam.solutionShown, has = question.s.length > 0, sealed = data.phase === "solve" && data.check === "end";
    const next = async () => { if (exam.last) await this.finishExam(); else this.lookAt(exam.go(data.pos + 1, this.upright)); this.showExam(); };
    const rate = (result) => () => { exam.rate(result); if (data.phase === "solve" || data.phase === "check") next(); else this.showExam(); };
    const toggle = () => { this.lookAt(exam.toggleSolution(undefined, this.upright)); this.showExam(); };
    this.clock = h("span", { class: "clock" }, time(question.time));
    this.examBar.replaceChildren(...[
      iconButton("back", "Previous Question", () => { this.lookAt(exam.go(data.pos - 1, this.upright)); this.showExam(); }, { disabled: data.pos === 0 }),
      button([h("span", {}, `Question ${question.name}`), h("small", {}, `${data.pos + 1} of ${exam.count}`)], (e) => this.examList(e.currentTarget), { class: "where", "aria-label": "All Questions" }), this.clock,
      checking && has && button("Hide Solution", toggle, { class: "chip" }),
      checking && button("Again", rate("again"), { class: `chip again${question.result === "again" ? " on" : ""}` }),
      checking && button("Got It", rate("good"), { class: "main good" }),
      !checking && has && !sealed && button("Check Solution", toggle, { class: "main" }),
      !checking && (has && !sealed ? iconButton("next", "Next Question", next) : button(exam.last ? "Finish" : "Next Question", next, { class: "main" })),
    ].filter(Boolean));
  }

  examList(anchor) {
    const { exam } = this, mark = { good: "\u2713 ", again: "\u21BB " };
    menu(anchor, [...exam.summary.round.map((question, i) => ({
      label: `${mark[question.result] || ""}Question ${question.name}${question.time ? `  (${time(question.time)})` : ""}`, checked: i === exam.data.pos,
      action: () => { this.lookAt(exam.go(i, this.upright)); this.showExam(); },
    })), "-", { icon: "check", label: "Finish and See Results", action: async () => { exam.data.phase = exam.data.phase === "solve" && exam.data.check === "end" ? "solve" : "check"; await this.finishExam(); this.showExam(); } }]);
  }

  async finishExam() {
    const { exam } = this;
    if (!exam.finish()) {
      toast("Now compare your work with the solutions.");
      this.lookAt(exam.go(0, this.upright));
      return;
    }
    const { round, time: total, good, again, open } = exam.summary, all = exam.data.questions.map((_, i) => i);
    const rows = round.map(({ name, result, time: t }) => h("tr", { class: result || "" }, h("td", {}, `Question ${name}`), h("td", {}, { good: "Got it", again: "Again" }[result] || "Not rated"), h("td", {}, time(t))));
    const missed = [...again, ...open];
    const choice = await dialog(`${good.length} of ${round.length} right`, h("div", { class: "results" }, h("p", {}, `Time: ${time(total)}, ${time(total / round.length)} per question.`), h("table", {}, rows)),
      [["Close", null], ...(missed.length && missed.length < all.length ? [["Practice All", all]] : []), missed.length ? [`Practice ${missed.length} Again`, missed] : ["Practice All Again", all]]);
    if (choice) this.lookAt(exam.again(choice));
  }

  /** Time runs while a question is being worked on. */
  tick() {
    const { exam } = this;
    if (!exam || this.root.hidden || document.hidden || exam.data.phase !== "solve" || exam.solutionShown || document.querySelector(".cover, .picker")) return;
    exam.question.time++;
    this.clock.textContent = time(exam.question.time);
    if (exam.question.time % 10 === 0) this.app.changed(this.doc);
  }

  changed() {
    if (this.editor.tool === "tape") this.showOptions();
    this.undoButton.disabled = !this.doc.undoStack.length;
    this.redoButton.disabled = !this.doc.redoStack.length;
    this.showSelection();
    this.showPosition();
    if (!this.panel.hidden) {
      clearTimeout(this.pagesTimer);
      // The list must never offer pages in an order that is no longer true
      if (this.listed !== this.doc.pages) this.showPages();
      else this.pagesTimer = setTimeout(() => !this.panel.hidden && this.doc && this.showPages(), 500);
    }
  }

  showPosition() {
    const { doc, currentPage } = this.editor;
    if (!doc) return;
    const text = doc.isBoard ? `${Math.round(this.editor.view.scale * 100)}%` : `${currentPage + 1} / ${doc.pages.length}`;
    if (this.active.label.textContent !== text) this.active.label.textContent = text;
  }

  /** Hide everything but the page. */
  setCalm(on) {
    this.root.classList.toggle("calm", on);
  }

  // Toolbars ---------------------------------------------------------------------------------

  showTools() {
    if (!this.doc) return;
    const { doc } = this, parent = this.app.parentTitle(), { tool } = this.editor;
    this.undoButton = iconButton("undo", "Undo", () => this.doc?.undo(), { disabled: !doc.undoStack.length });
    this.redoButton = iconButton("redo", "Redo", () => this.doc?.redo(), { disabled: !doc.redoStack.length });
    this.top.replaceChildren(...[
      h("div", { class: "side-group" }, iconButton("back", parent ? `Back to ${parent}` : "Back", () => this.app.back()),
        button(doc.meta.title, () => this.rename(), { class: "name", title: "Rename" })),
      h("div", { class: "tools", role: "toolbar", "aria-label": "Tools" }, TOOLS.map(([name, label]) => iconButton(name, label, () => this.choose(name), {
        class: tool === name ? "on" : "", "aria-pressed": String(tool === name),
        ...(["pen", "marker", "tape"].includes(name) ? { style: { "--ink": shown(settings[name].c, { dark: settings.darkPages }) } } : {}),
      }))),
      h("div", { class: "side-group end" }, this.undoButton, this.redoButton, iconButton("plus", "Insert", (e) => this.insertMenu(e.currentTarget)),
        !doc.isBoard && iconButton("pages", "Pages", () => this.togglePages()), iconButton("search", "Find", (e) => this.find(e.currentTarget)),
        iconButton("more", "More", (e) => this.moreMenu(e.currentTarget))),
    ]);
    [...this.top.querySelectorAll(".side-group")].forEach((group) => [...group.childNodes].filter((n) => n.nodeType === 3).forEach((n) => n.remove()));
    this.showOptions();
  }

  /** Touching the active tool again hides or shows its options. */
  choose(tool) {
    if (this.editor.typing) {
      this.editor.finishText();
      if (this.editor.tool === tool) return;
    }
    if (this.editor.tool === tool) settings.options = !settings.options;
    else {
      if (tool === "snip" && this.doc.isBoard) return this.insertPdf();
      this.editor.setTool(tool);
      settings.options = true;
      this.showTools();
    }
  }

  async rename() {
    const title = await askText("Rename", this.doc.meta.title);
    if (!title) return;
    this.doc.meta.title = title;
    this.doc.changed({ painted: this.editor });
    this.show();
  }

  showOptions() {
    const tool = this.editor.typing ? "text" : this.editor.tool, dark = settings.darkPages;
    const set = (key, values) => { settings[key] = { ...settings[key], ...values }; };
    const colors = (key, list, use = (c) => set(key, { c })) => colorDots(list, settings[key].c, use, (c) => shown(c, { dark }));
    const widths = (key, list) => h("div", { class: "widths" }, list.map((w) => button(h("i", { style: { height: `${Math.max(2, Math.min(18, key === "tape" ? w * 0.42 : w * 1.6))}px` } }), () => set(key, { w }), {
      class: settings[key].w === w ? "on" : "", "aria-label": `Width ${w}`, "aria-pressed": String(settings[key].w === w),
    })), button("...", (e) => popover(e.currentTarget, () => slider("Width", settings[key].w, 0.5, { marker: 40, tape: 80 }[key] || 14, 0.5, (w) => set(key, { w }))), { "aria-label": "Other width" }));
    const toggle = (label, on, action) => button(label, action, { class: on ? "chip on" : "chip", "aria-pressed": String(Boolean(on)) });
    const line = () => h("hr");
    const style = (values) => { set("text", values); this.editor.styleText(values); };
    const build = {
      pen: () => [segments(Object.entries(PENS).map(([k, label]) => [k, label.split(" ")[0]]), settings.pen.k, (k) => set("pen", { k })), line(), widths("pen", [1, 2, 3.5, 6]), line(), colors("pen", INK)],
      marker: () => [widths("marker", [8, 16, 26]), line(), colors("marker", MARKERS), line(), toggle("Straight", settings.marker.straight, () => set("marker", { straight: !settings.marker.straight }))],
      eraser: () => [segments([["stroke", "Whole Strokes"], ["part", "Precise"]], settings.eraser.mode, (mode) => set("eraser", { mode })), line(),
        segments([[1, "S"], [2, "M"], [3, "L"]], settings.eraser.size, (size) => set("eraser", { size })), line(),
        toggle("Only Marker", settings.eraser.markers, () => set("eraser", { markers: !settings.eraser.markers })), button("Clear All", () => this.clear(), { class: "chip danger" })],
      lasso: () => [segments([["free", "Lasso"], ["box", "Rectangle"]], settings.lasso, (kind) => { settings.lasso = kind; }), line(), button("Select All", () => this.selectAll(), { class: "chip" }),
        clipboard.length > 0 && button("Paste", () => this.editor.insert(clipboard), { class: "chip" })],
      shape: () => [h("div", { class: "row tight" }, Object.entries(SHAPES).map(([s, label]) => iconButton(s, label, () => set("shape", { s }), { class: settings.shape.s === s ? "on" : "", "aria-pressed": String(settings.shape.s === s) }))), line(), widths("shape", [1, 2, 4]), line(), colors("shape", INK.slice(0, 6)), line(),
        toggle("Fill", settings.shape.fill, () => set("shape", { fill: !settings.shape.fill })), toggle("Dashed", settings.shape.d, () => set("shape", { d: !settings.shape.d }))],
      text: () => [iconButton("box", "Checklist", () => this.editor.toggleLineStart(OPEN), { disabled: !this.editor.typing }), iconButton("dot", "List", () => this.editor.toggleLineStart("\u2022 "), { disabled: !this.editor.typing }), line(),
        segments([[13, "Small"], [16, "Normal"], [24, "Title"]], settings.text.size, (size) => style({ size })), toggle("Bold", settings.text.b, () => style({ b: !settings.text.b })), line(), colors("text", INK.slice(0, 6), (c) => style({ c }))],
      note: () => [colorDots(NOTES, settings.note, (c) => { settings.note = c; }, (c) => c)],
      tape: () => [segments([[false, "Pen"], [true, "Box"]], settings.tape.box, (box) => set("tape", { box })), line(), !settings.tape.box && widths("tape", [16, 26, 40]), !settings.tape.box && line(), colors("tape", COVERS), line(),
        ...this.coverButtons()],
      snip: () => [h("span", { class: "hint" }, "Drag over the part that you want to use somewhere else.")],
      laser: () => [h("span", { class: "hint" }, "Point at things. The line fades away.")],
      hand: () => [button(this.doc.isBoard ? "Show Everything" : "Fit Width", () => this.editor.glide(this.editor.zoomedOut()), { class: "chip" }), button("100%", () => { const e = this.editor; e.zoomAt(1, e.width / 2, e.height / 2); e.redraw(); }, { class: "chip" })],
    }[tool];
    this.options.hidden = !settings.options && !this.editor.typing;
    this.options.replaceChildren(...build().filter(Boolean));
    if (this.recorder.active) this.options.prepend(this.recorder.button, line());
  }

  /** For practicing: lift all covers, put them back, or go from one to the next. */
  coverButtons() {
    const { doc, editor } = this, covers = doc.covers(), lifted = covers.filter((c) => doc.revealed.has(c.id)).length;
    if (!covers.length) return [h("span", { class: "hint" }, "Draw over what you want to hide. Tap a cover to look below it.")];
    const all = lifted < covers.length;
    return [
      button(all ? "Show All" : "Hide All", () => { doc.reveal(covers.map((c) => c.id), all); this.showOptions(); }, { class: "chip" }),
      lifted > 0 && all && button("Hide All", () => { doc.reveal(covers.map((c) => c.id), false); this.showOptions(); }, { class: "chip" }),
      all && button("Show Next", () => { editor.revealNext(); this.showOptions(); }, { class: "chip on" }),
      h("span", { class: "hint" }, `${lifted} / ${covers.length}`),
    ].filter(Boolean);
  }

  // Versions --------------------------------------------------------------------------------------

  /** The buttons above a place with several versions: A, B, C ... */
  versionBar(editor, frame) {
    const { doc } = editor, act = (action) => () => { editor.finishText(); editor.select([]); action(); };
    return h("div", { class: "versions", role: "group", "aria-label": "Versions" },
      frame.v.map((_, i) => button(letter(i), act(() => showVersion(doc, frame, i)), { class: i === frame.cur ? "on" : "", "aria-label": `Version ${letter(i)}`, "aria-pressed": String(i === frame.cur) })),
      button("+", act(() => addVersion(doc, frame)), { "aria-label": "New Version" }),
      iconButton("more", "Version Options", (e) => menu(e.currentTarget, [
        { icon: "check", label: `Keep ${letter(frame.cur)}, Drop the Others`, action: () => { keepVersion(doc, frame); toast(`Version ${letter(frame.cur)} kept.`, { label: "Undo", action: () => doc.undo() }); } },
        { icon: "split", label: "Compare Side by Side...", action: () => this.compare(editor, frame) },
        { icon: "plus", label: "New Empty Version", action: () => addVersion(doc, frame) },
        { icon: "versions", label: "New Version from a Copy", action: () => addVersion(doc, frame, true) },
        "-", { icon: "trash", label: `Delete Version ${letter(frame.cur)}`, danger: true, action: () => { removeVersion(doc, frame); toast("Version deleted.", { label: "Undo", action: () => doc.undo() }); } },
      ])));
  }

  async compare(editor, frame) {
    const { doc } = editor, versions = allVersions(doc, frame), width = Math.min(420, (innerWidth - 120) / Math.min(versions.length, innerWidth > 900 ? 3 : 2));
    const cards = versions.map((items, i) => {
      const scale = width / frame.w, canvas = h("canvas", { width: Math.round(width * 2), height: Math.round(frame.h * scale * 2) }), ctx = canvas.getContext("2d");
      ctx.fillStyle = settings.darkPages ? "#202020" : "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale * 2, 0, 0, scale * 2, -frame.x * scale * 2, -frame.y * scale * 2);
      for (const item of items) drawItem(ctx, item, { dark: settings.darkPages, pixels: scale * 2 });
      canvas.style.width = `${width}px`;
      return h("div", { class: i === frame.cur ? "version on" : "version" }, canvas, h("div", { class: "row" }, h("strong", {}, `Version ${letter(i)}`), h("span", { class: "space" }),
        button("Show", () => { closeTop(); showVersion(doc, frame, i); }, { class: "chip" }), button("Keep This", () => { closeTop(); keepVersion(doc, frame, i); toast(`Version ${letter(i)} kept.`, { label: "Undo", action: () => doc.undo() }); }, { class: "chip on" })));
    });
    await dialog("Which one do you like?", h("div", { class: "compare" }, cards), [["Close", null]], "wide");
  }

  startVersions(items) {
    const { doc, editor } = this;
    menu(this.selectionBar, [
      { icon: "versions", label: "Put Aside and Try Again", action: () => { startVersions(doc, items); editor.select([]); editor.setTool("pen"); this.showTools(); toast("Version A is put aside. Write version B in its place."); } },
      { icon: "all", label: "Change a Copy", action: () => { startVersions(doc, items, true); editor.select([]); this.showTools(); toast("This is version B now. A stays as it was."); } },
    ]);
  }

  clear() {
    const { doc, editor } = this, page = doc.pages[editor.currentPage]?.id ?? null, { markers } = settings.eraser;
    const gone = doc.itemsOn(page).filter((i) => !i.lock && (markers ? i.t === "marker" : ["pen", "marker", "shape"].includes(i.t)));
    if (!gone.length) return;
    doc.remove(new Set(gone.map((i) => i.id)));
    toast("Drawings cleared.", { label: "Undo", action: () => doc.undo() });
  }

  selectAll() {
    const { doc, editor } = this;
    editor.setTool("lasso");
    editor.select(doc.itemsOn(doc.pages[editor.currentPage]?.id).filter((i) => !i.lock).map((i) => i.id));
    this.showTools();
  }

  // Insert ----------------------------------------------------------------------------------------

  insertMenu(anchor) {
    const board = this.doc.isBoard;
    menu(anchor, [
      { icon: "pdf", label: "PDF: pages or snippets...", action: () => this.insertPdf() },
      { icon: "notebook", label: "From my library...", action: () => this.insertFromLibrary() },
      "-",
      { icon: "image", label: "Picture...", action: async () => this.insertFiles(await pickFiles("image/*")) },
      { icon: "camera", label: "Take a photo...", action: async () => this.insertFiles(await pickFiles("image/*", false, true)) },
      canRecord() && !this.recorder.active && { icon: "mic", label: "Record sound", action: () => this.record() },
      !board && "-",
      !board && { icon: "plus", label: "Page below this one", action: () => { const i = this.editor.currentPage; this.doc.addPage(this.doc.pages[i].id); this.editor.goToPage(i + 1); } },
      clipboard.length > 0 && "-",
      clipboard.length > 0 && { icon: "all", label: "Paste", action: () => this.editor.insert(clipboard) },
    ]);
  }

  async insertPdf() {
    const files = await pickFiles("application/pdf");
    if (files.length) await this.insertFiles(files);
  }

  /** Files from the tablet: pictures go in directly, for PDFs one chooses what to take. */
  async insertFiles(files) {
    const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name)), pictures = files.filter((f) => f.type.startsWith("image/"));
    const items = [];
    for (const file of pictures) {
      try {
        items.push({ ...(await importImage(file)), x: items.length * 24, y: items.length * 24 });
      } catch {
        toast(`"${file.name}" could not be read.`);
      }
    }
    if (items.length) this.editor.insert(items);
    if (!pdfs.length) return;
    const sources = [], release = [];
    for (const file of pdfs) {
      const source = await this.app.borrow(file);
      if (source) { sources.push(source); release.push(source.release); }
    }
    if (sources.length) await this.take(sources);
    release.forEach((r) => r());
  }

  async insertFromLibrary() {
    const own = this.doc.meta.id, meta = await this.app.chooseDocument("Take from my library", (d) => d.kind !== "board" && d.id !== own);
    if (!meta) return;
    const doc = await this.app.load(meta.id);
    await this.take([{ title: meta.title, doc }]);
  }

  async take(sources) {
    const board = this.doc.isBoard, { editor } = this, result = await pickFromPdf(sources, { board });
    if (!result) return;
    if (result.whole) {
      const { whole } = result, id = whole.borrowed ? (await this.app.importPdf(whole.blob, this.doc.meta.folder, whole.title))?.id : whole.doc.meta.id;
      if (id) await this.addCard(id);
      return;
    }
    if (!board && result.items.every((i) => i.t === "clip" && !i.crop)) return this.addPdfPages(result.items);
    editor.insert(result.items);
    this.showTools();
  }

  /** In a notebook, whole pages become real pages to write on. */
  addPdfPages(items) {
    const { doc, editor } = this, at = editor.currentPage + 1;
    const pages = items.map(({ file, page, w, h: height }) => ({ id: uid(), w, h: height, paper: "blank", pdf: { file, page } }));
    doc.texts = { ...doc.texts, ...Object.fromEntries(pages.map((p, i) => [p.id, items[i].words])) };
    doc.apply({ pages: [...doc.pages.slice(0, at), ...pages, ...doc.pages.slice(at)] });
    editor.goToPage(at);
  }

  async addCard(id) {
    const doc = await this.app.load(id), page = doc.pages[0], w = 420;
    this.editor.insert([{ id: uid(), t: "pdf", doc: id, page: 0, x: 0, y: 0, w, h: Math.round((w * page.h) / page.w) + HEADER }]);
    this.showTools();
  }

  turnCard(editor, item, step) {
    const doc = this.app.linked(item.doc);
    if (!doc) return;
    const page = item.page + step;
    if (page < 0 || page >= doc.pages.length) return;
    const height = Math.round((item.w * doc.pages[page].h) / doc.pages[page].w) + HEADER;
    editor.doc.replace(new Map([[item.id, { ...item, page, h: height }]]));
  }

  /** A part of a page was cut out: what should happen with it? */
  snipped(editor, pageId, box) {
    const { doc } = editor, page = doc.pages.find((p) => p.id === pageId), o = doc.origin(pageId), area = this.active.host.getBoundingClientRect();
    const [x, y] = editor.toScreen(o.x + box.x, o.y + box.y), s = editor.view.scale;
    const rect = new DOMRect(area.left + x, area.top + y, box.w * s, box.h * s);
    const cut = (notes) => cutOut(doc, page, box, { notes, source: doc.meta.id });
    menu({ getBoundingClientRect: () => rect }, [
      { icon: "snip", label: "Copy", action: async () => { clipboard = await cut(true); toast("Copied. Paste it with Insert."); } },
      page.pdf && { icon: "pdf", label: "Copy without my notes", action: async () => { clipboard = await cut(false); toast("Copied. Paste it with Insert."); } },
      { icon: "board", label: "Put on a whiteboard...", action: async () => this.app.sendToBoard(await cut(true)) },
    ]);
  }

  // Sound ---------------------------------------------------------------------------------------------

  async record() {
    const { doc } = this;
    try {
      await this.recorder.start(async (blob, length, id) => {
        const file = await store.addFile(blob, "Recording");
        doc.audio = [...doc.audio, { id, file, name: `Recording ${doc.audio.length + 1}`, length, at: Date.now() }];
        doc.changed({});
        if (this.doc) this.showOptions();
        toast("Recording saved. Find it under More.");
      });
      this.showOptions();
    } catch (error) {
      this.app.failed("The microphone cannot be used", error);
    }
  }

  recordings(anchor) {
    const { doc } = this;
    popover(anchor, (close) => doc.audio.map((sound) => h("div", { class: "row sound" }, button(`${sound.name} (${time(sound.length)})`, () => { close(); playing(sound); }, { class: "entry" }),
      iconButton("trash", `Delete ${sound.name}`, () => {
        close();
        const before = doc.audio;
        doc.audio = before.filter((other) => other !== sound);
        doc.changed({});
        toast("Recording deleted.", { label: "Undo", action: () => { doc.audio = before; doc.changed({}); } });
      }))));
  }

  // More -------------------------------------------------------------------------------------------------

  moreMenu(anchor) {
    const { doc, editor } = this, page = doc.pages[editor.currentPage], pens = () => doc.itemsOn(page?.id).filter((i) => i.t === "pen");
    menu(anchor, [
      { icon: "import", label: "Save as PDF...", action: () => this.exportPdf("save") },
      { icon: "pdf", label: "Share as PDF...", action: () => this.exportPdf("share") },
      { icon: "image", label: doc.isBoard ? "Share as Picture..." : "Share This Page as Picture...", action: () => this.exportPicture() },
      "-",
      canRecognize() && { icon: "text", label: doc.isBoard ? "Handwriting to Text" : "Handwriting on This Page to Text", action: () => this.convert(pens()) },
      canRecognize() && { icon: "text", label: "Share as Text...", action: () => this.exportText() },
      { icon: this.panes.length > 1 ? "single" : "split", label: this.panes.length > 1 ? "Close Other Side" : "Side by Side...", action: () => this.split() },
      !doc.isBoard && { icon: "exam", label: "Practice as Exam...", action: () => this.app.practiceExam({ title: doc.meta.title, doc }, doc.meta.folder) },
      doc.audio.length > 0 && { icon: "mic", label: "Recordings...", action: () => this.recordings(anchor) },
      { icon: "fit", label: "Hide Tools", action: () => this.setCalm(true) },
      { label: "Dark Pages", checked: settings.darkPages, action: () => { settings.darkPages = !settings.darkPages; } },
      "-", { icon: "settings", label: "Settings...", action: () => this.app.showSettings() },
    ]);
  }

  async exportText() {
    const { doc } = this;
    try {
      await prepareLanguage(toast);
      const parts = [];
      for (const page of doc.isBoard ? [null] : doc.pages) {
        const items = doc.itemsOn(page?.id), lines = await readWriting(items.filter((i) => i.t === "pen"), doc.writing[page?.id ?? "board"]);
        const all = [...lines.map((l) => [l.box.y, l.text]), ...items.filter((i) => i.text).map((i) => [i.y, i.text])].sort((a, b) => a[0] - b[0]);
        if (all.length) parts.push(all.map(([, text]) => text).join("\n"));
      }
      if (parts.length) await shareText(doc.meta.title, parts.join("\n\n"));
      else toast("There is no text yet.");
    } catch (error) {
      this.app.failed("The text could not be read", error);
    }
  }

  async exportPdf(how) {
    const { doc } = this;
    this.editor.finishText();
    toast("Preparing the PDF...");
    try {
      await this.app.loadLinks(doc);
      const bytes = await toPdf(doc, (id) => this.app.linked(id), (n, all) => all > 20 && n % 10 === 0 && toast(`Page ${n} of ${all}...`));
      await this.app.deliver(`${doc.meta.title}.pdf`, "application/pdf", bytes, how);
    } catch (error) {
      this.app.failed("The PDF could not be made", error);
    }
  }

  async exportPicture() {
    const { doc, editor } = this;
    editor.finishText();
    try {
      await this.app.loadLinks(doc);
      const blob = await toPicture(doc, doc.pages[editor.currentPage]?.id, (id) => this.app.linked(id));
      await this.app.deliver(`${doc.meta.title}.png`, "image/png", new Uint8Array(await blob.arrayBuffer()), "share");
    } catch (error) {
      this.app.failed("The picture could not be made", error);
    }
  }

  async convert(strokes) {
    if (!strokes.length) return toast("There is no handwriting here.");
    const { doc, editor } = this;
    try {
      await prepareLanguage(toast);
      const made = await convertToText(doc, strokes);
      if (!made.length) return toast("The handwriting could not be read.");
      editor.setTool("lasso");
      editor.select(made.map((i) => i.id));
      this.showTools();
    } catch (error) {
      this.app.failed("The handwriting could not be read", error);
    }
  }

  find(anchor) {
    const list = h("div", { class: "results" });
    const input = h("input", { type: "search", placeholder: "Find in this document" });
    popover(anchor, (close) => {
      input.addEventListener("input", () => {
        const results = this.doc.find(input.value).slice(0, 100);
        list.replaceChildren(...results.map((r) => button(`${r.page ? `Page ${this.doc.pages.findIndex((p) => p.id === r.page) + 1}: ` : ""}${r.text}`, () => { close(); this.goTo(r); }, { class: "entry" })));
        if (input.value.trim() && !results.length) list.append(h("p", {}, "Nothing found."));
      });
      return h("div", { class: "find" }, input, list);
    });
    input.focus();
  }

  goTo({ page, box }) {
    const { doc, editor } = this;
    if (!box) return editor.goToPage(doc.pages.findIndex((p) => p.id === page));
    const o = doc.origin(page), target = grow({ x: box.x + o.x, y: box.y + o.y, w: box.w, h: box.h }, 40);
    editor.glide(editor.viewFor(target, 30, Math.max(1.5, editor.view.scale)), 320, () => editor.flash(target));
  }

  async split() {
    if (this.panes.length > 1) return this.closePane(this.panes.find((p) => p !== this.active));
    const current = this.doc.meta.id;
    const meta = await this.app.chooseDocument("Open next to this document", (d) => d.id !== current);
    if (!meta) return;
    this.addPane(await this.app.load(meta.id));
    this.panes.forEach((p) => p.editor.resize());
    this.show();
  }

  // Selection --------------------------------------------------------------------------------------

  showSelection(moving = false) {
    const items = this.editor?.selected() || [];
    this.selectionBar.hidden = !items.length || moving === true;
    if (this.selectionBar.hidden) return;
    const { editor } = this, strokes = items.filter((i) => i.t === "pen"), only = items.length === 1 ? items[0] : null;
    if (items.every((i) => i.lock)) {
      this.selectionBar.replaceChildren(button("Unlock", () => editor.lock(false)));
      return this.placeSelectionBar();
    }
    const sound = items.find((i) => i.a && this.doc.audio.some((s) => s.id === i.a[0]));
    this.selectionBar.replaceChildren(...[
      only?.t === "pdf" && button("Open", () => this.app.openCard(editor, only), { class: "main" }),
      only?.text !== undefined && button("Edit", () => editor.editText(only)),
      strokes.length > 0 && canRecognize() && button("To Text", () => this.convert(strokes)),
      sound && button("Play", () => playing(this.doc.audio.find((s) => s.id === sound.a[0]), sound.a[1])),
      only && ["clip", "image"].includes(only.t) && button("Crop", () => this.crop(only)),
      items.some((i) => i.c) && button("Color", (e) => popover(e.currentTarget, (close) => palette(only?.t === "note" ? only.f : items.find((i) => i.c).c, (c) => { editor.recolor(c); close(); }))),
      button("Copy", () => { clipboard = items; toast("Copied. Paste it with Insert."); }),
      button("Cut", () => { clipboard = items; editor.deleteSelection(); }),
      !items.some((i) => i.g || i.t === "tape") && button("Versions", () => this.startVersions(items)),
      button("Duplicate", () => editor.duplicate()),
      iconButton("more", "More for Selection", (e) => menu(e.currentTarget, [
        only?.src && { icon: "pdf", label: "Open Its PDF", action: () => this.app.openSource(editor, only.src) },
        only?.words && { icon: "text", label: "Copy Its Text", action: () => { copyText(only.words); toast("Text copied."); } },
        !this.doc.isBoard && { icon: "board", label: "Put on a Whiteboard...", action: () => this.app.sendToBoard(items) },
        items.length > 1 && { icon: "all", label: "Arrange in a Grid", action: () => editor.arrange("grid") },
        items.length > 1 && { label: "Arrange in a Row", action: () => editor.arrange("row") },
        items.length > 1 && { label: "Arrange in a Column", action: () => editor.arrange("column") },
        "-", { label: "To the Front", action: () => editor.reorder(true) }, { label: "To the Back", action: () => editor.reorder(false) },
        { label: "Lock", action: () => { editor.lock(true); toast("Locked. Tap it with Select to unlock it."); } },
      ])),
      iconButton("trash", "Delete", () => editor.deleteSelection(), { class: "danger" }),
    ].filter(Boolean));
    this.placeSelectionBar();
  }

  /** Show only a part of a picture or piece of a PDF. */
  async crop(item) {
    let page, full;
    if (item.t === "clip") {
      const { width, height } = (await (await openPdf(item.file)).getPage(item.page + 1)).getViewport({ scale: 1 });
      [page, full] = [{ id: "crop", w: width, h: height, paper: "blank", pdf: { file: item.file, page: item.page } }, []];
    } else {
      const bitmap = await createImageBitmap((await store.file(item.file)).blob);
      page = { id: "crop", w: bitmap.width, h: bitmap.height, paper: "blank" };
      full = [{ id: "whole", t: "image", file: item.file, x: 0, y: 0, w: bitmap.width, h: bitmap.height, p: "crop" }];
    }
    const part = await pickPart("Crop", new Doc({ kind: "pdf" }, { layout: "pages", pages: [page], items: full }));
    if (!part) return;
    const scale = item.w / (item.crop?.w ?? page.w), old = item.crop || { x: 0, y: 0 };
    const next = { ...item, crop: part, x: item.x + (part.x - old.x) * scale, y: item.y + (part.y - old.y) * scale, w: part.w * scale, h: part.h * scale };
    this.doc.replace(new Map([[item.id, next]]));
  }

  placeSelectionBar() {
    if (this.selectionBar.hidden) return;
    const box = this.editor.selectionBox();
    if (!box) return;
    const area = this.active.host.getBoundingClientRect(), bar = this.selectionBar.getBoundingClientRect();
    const [x, y] = this.editor.toScreen(box.x, box.y), bottom = this.editor.toScreen(0, box.y + box.h)[1];
    let top = area.top + y - bar.height - 12;
    if (top < area.top + 6) top = Math.min(area.top + bottom + 18, area.bottom - bar.height - 8);
    this.selectionBar.style.left = `${Math.max(8, Math.min(area.left + x, innerWidth - bar.width - 8))}px`;
    this.selectionBar.style.top = `${Math.max(area.top + 6, top)}px`;
  }

  // Pages ---------------------------------------------------------------------------------------------

  togglePages() {
    this.panel.hidden = !this.panel.hidden;
    if (!this.panel.hidden) this.showPages();
  }

  showPages() {
    const { doc, editor } = this;
    if (doc.isBoard) {
      this.panel.hidden = true;
      return;
    }
    const scroll = this.panel.scrollTop;
    this.listed = doc.pages;
    this.seen?.disconnect();
    this.seen = new IntersectionObserver((entries) => entries.filter((e) => e.isIntersecting).forEach((e) => { this.seen.unobserve(e.target); this.paintSmall(doc, e.target); }), { root: this.panel, rootMargin: "300px" });
    this.panel.replaceChildren(...doc.pages.map((page, i) => {
      const canvas = h("canvas", { width: 260, height: Math.round((260 * page.h) / page.w) });
      canvas.page = page;
      const element = h("div", { class: i === editor.currentPage ? "small on" : "small", oncontextmenu: (e) => { e.preventDefault(); this.pageMenu(element, page, i); } },
        button(canvas, () => editor.goToPage(i), { "aria-label": `Page ${i + 1}` }), h("span", {}, doc.marks.includes(page.id) && h("b", {}, "\u2605 "), String(i + 1)),
        iconButton("more", `Page ${i + 1} options`, (e) => this.pageMenu(e.currentTarget, page, i)));
      this.seen.observe(canvas);
      return element;
    }), button("Add Page", () => { doc.addPage(null); editor.goToPage(doc.pages.length - 1); }, { class: "chip" }));
    this.panel.scrollTop = scroll;
  }

  async paintSmall(doc, canvas) {
    const { page } = canvas, scale = canvas.width / page.w, ctx = canvas.getContext("2d");
    if (page.pdf) await previewPdf(page.pdf, canvas.width, () => canvas.isConnected);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawPage(ctx, doc, page, { pixels: scale, dark: settings.darkPages });
  }

  pageMenu(anchor, page, index) {
    const { doc, editor } = this, marked = doc.marks.includes(page.id);
    menu(anchor, [
      { icon: "star", label: marked ? "Remove Bookmark" : "Bookmark", action: () => { doc.marks = marked ? doc.marks.filter((m) => m !== page.id) : [...doc.marks, page.id]; doc.changed({ painted: editor }); this.showPages(); } },
      { icon: "plus", label: "Add Page Below", action: () => doc.addPage(page.id) },
      { icon: "all", label: "Duplicate Page", action: () => doc.copyPage(page.id) },
      { icon: "board", label: "Put on a Whiteboard...", action: async () => this.app.sendToBoard(await cutOut(doc, page, null, { source: doc.meta.id })) },
      { label: "Move Up", disabled: index === 0, action: () => doc.movePage(page.id, -1) },
      { label: "Move Down", disabled: index === doc.pages.length - 1, action: () => doc.movePage(page.id, 1) },
      !page.pdf && { icon: "notebook", label: "Paper...", action: () => menu(anchor, Object.entries(PAPERS).map(([key, label]) => ({ label, checked: page.paper === key, action: () => doc.setPaper(page.id, key) }))) },
      "-", { icon: "trash", label: "Delete Page", danger: true, disabled: doc.pages.length < 2, action: () => { doc.removePage(page.id); toast("Page deleted.", { label: "Undo", action: () => doc.undo() }); } },
    ]);
  }

  // Keyboard, for tablets with one -----------------------------------------------------------------------

  key(event) {
    if (this.root.hidden || !this.doc || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || document.querySelector(".cover, .picker")) return;
    const { editor, doc } = this, key = event.key.toLowerCase(), control = event.ctrlKey || event.metaKey;
    const actions = control ? {
      z: () => (event.shiftKey ? doc.redo() : doc.undo()), y: () => doc.redo(), d: () => editor.duplicate(), f: () => this.find(this.top),
      c: () => { clipboard = editor.selected(); }, x: () => { clipboard = editor.selected(); editor.deleteSelection(); },
      v: () => clipboard.length && editor.insert(clipboard), a: () => this.selectAll(),
    } : {
      delete: () => editor.deleteSelection(), backspace: () => editor.deleteSelection(), escape: () => editor.select([]),
      pagedown: () => editor.goToPage(editor.currentPage + 1), pageup: () => editor.goToPage(editor.currentPage - 1),
      ...Object.fromEntries([["p", "pen"], ["m", "marker"], ["e", "eraser"], ["l", "lasso"], ["t", "text"], ["n", "note"], ["h", "hand"]].map(([k, tool]) => [k, () => { editor.setTool(tool); this.showTools(); }])),
    };
    if (!actions[key]) return;
    event.preventDefault();
    actions[key]();
  }
}
