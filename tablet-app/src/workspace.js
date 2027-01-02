// The writing screen: toolbars and one or two documents side by side.

import { askFormula, formulaItem, split } from "./formulas.js";
import { Tryout } from "./tryout.js";
import { isElectric } from "./solver.js";
import { isLogic } from "./logic.js";
import { changedItems } from "./atlas.js";
import { beside, groupOf, leave, tabStrip } from "./tabs.js";
import { arranged, cutOut, grouped } from "./clips.js";
import { Doc, newPage, PAPERS } from "./doc.js";
import { Editor } from "./editor.js";
import { Exam } from "./exam.js";
import { importImage, toPdf, toPicture } from "./export.js";
import { contentOf, openNebo } from "./nebo.js";
import { grow, uid, union } from "./geometry.js";
import { cardsOf } from "./paper.js";
import { ExamPanel } from "./exampanel.js";
import { pickFromBoard, removedList } from "./boardpicker.js";
import { boxOf, removedPieces } from "./chunks.js";
import { boundsOf, moved, PENS, scaled } from "./ink.js";
import { openPdf, pdfContents, pdfText, previewPdf } from "./pdf.js";
import { pickFromPdf, pickPart } from "./picker.js";
import { COMMON } from "./circuit.js";
import { pocket } from "./pocket.js";
import { calculator, drawFigureInto } from "./gadgets.js";
import { figure, FIGURES, newFigure, turned } from "./figures.js";
import { design } from "./designer.js";
import { barOf, insets, OWN, place } from "./layout.js";
import { ACTIONS, actionButton, actionsOf, GROUPS } from "./actions.js";
import { chooseTools, orderedTools, TOOLS } from "./toolchoice.js";
import { icon } from "./icons.js";
import { closeWindow, isOpen, toggleWindow } from "./windows.js";
import { closeWheel, openWheel, paste, quickMenu } from "./quick.js";
import { Flow } from "./flow.js";
import { Pins } from "./pins.js";
import { Highlights, Marks } from "./lists.js";
import { MARKS } from "./pieces.js";
import { Ruler } from "./ruler.js";
import { all as allFolds } from "./fold.js";
import { ZoomStrip } from "./zoomwrite.js";
import { BLACK, GROUNDS, drawItem, drawPage, drawScene, HEADER, OPEN, shown, textHeight } from "./render.js";
import { canRecognize, copyText, languageReady, openWeb, penPointer, shareText } from "./shell.js";
import { onSetting, settings } from "./settings.js";
import { canRecord, playing, Recorder } from "./sound.js";
import { store } from "./store.js";
import { askText, button, closeTop, colorDots, dialog, h, iconButton, menu, palette, pickFiles, popover, reveal, segments, slider, time, toast } from "./ui.js";
import { addVersion, allVersions, keepVersion, letter, removeVersion, showVersion, startVersions } from "./versions.js";
import { addElement, loadElements, saveElements } from "./elements.js";
import { parseFormula } from "./formula.js";
import { convertToText, correct, lineWith, prepareLanguage, readOne, readWriting } from "./writing.js";

TOOLS.push(...[
  ["pen", "Pen"], ["marker", "Marker"], ["eraser", "Eraser"], ["lasso", "Lasso Select"], ["shape", "Shape"], ["wire", "Circuit"], ["text", "Text"], ["note", "Note"],
  ["tape", "Cover"], ["room", "Make Room"], ["snip", "Snippet"], ["laser", "Pointer"], ["hand", "Hand"],
]);
const SHAPES = { line: "Line", arrow: "Arrow", rect: "Rectangle", ellipse: "Ellipse", triangle: "Triangle", axes: "Axes" };
const MORE_SHAPES = { right: "Right Triangle", diamond: "Diamond", slanted: "Parallelogram", hexagon: "Hexagon", star: "Star" };
const INK = ["#1e1e1e", "#1e66f5", "#d62828", "#2e9e44", "#f77f00", "#7c3aed", "#0e9f9a", "#8b5e34"];
const MARKERS = ["#ffe600", "#a5f28f", "#8fd8ff", "#ffb3d1", "#ffc078", "#d5b8ff"];
const COVERS = ["#f2a65a", "#8ab6d6", "#9ccc9c", "#d9a5c7", "#c9ccd1", "#1e1e1e"];
const NOTES = ["#fff2a8", "#ffd6d6", "#d7f5d0", "#cfe8ff", "#e9dcff", "#ffffff"];
let clipboard = [], copiedAt = 0; // items that were copied, for all documents, and when
const copied = (items) => { copiedAt = Date.now(); return items; };

const SHORT = [[/\s*\(.*\)/, ""], [/ gate/, ""], [/, (\d) inputs?/, " $1"], [/^Operational amplifier with supply/, "Op-amp, supply"], [/^Operational amplifier/, "Op-amp"], [/^Transistor /, ""], [/^MOSFET, (.).*/, "MOSFET $1"], [/ source/, " src"], [/^Multiplexer (\d) to 1/, "MUX $1:1"], [/^Demultiplexer 1 to (\d)/, "DEMUX 1:$1"], [/^Decoder (\d) to (\d)/, "Decoder $1:$2"], [/flip-flop with set and reset/, "FF, set/reset"], [/flip-flop/, "FF"], [/^Dependent voltage/, "Dep. V"], [/^Dependent current/, "Dep. I"], [/^Karnaugh map, (\d) variables/, "K-map $1"], [/^Truth table, (\d) inputs/, "Table $1"]];
/** Names that fit below a small picture. */
const shortName = (name) => SHORT.reduce((n, [from, to]) => n.replace(from, to), name);

let catalogue = null; // comes when there is time, or when it is asked for
const loadCatalogue = async () => (catalogue ??= (await import("./catalogue.js")).catalogue);
/** What fills the window of the catalogue, now or as soon as it is loaded. */
const catalogueBody = (ws, start) => (body) => {
  if (catalogue) return catalogue(ws, start)(body);
  let stop = null, closed = false;
  loadCatalogue().then(() => { if (!closed) stop = catalogue(ws, start)(body); }, (error) => body.append(h("p", { class: "info" }, `The catalogue could not be loaded: ${error.message}`)));
  return () => { closed = true; stop?.(); };
};

export class Workspace {
  constructor(app) {
    this.app = app;
    this.panes = [];
    this.recorder = new Recorder();
    this.flow = new Flow(this);
    this.own = Object.fromEntries(OWN.map((id) => [id, h("div", { class: "float own-bar", role: "toolbar", "aria-label": "My Buttons", hidden: true })]));
    this.pins = new Pins(this);
    this.marks = new Marks(this);
    this.highlights = new Highlights(this);
    this.ruler = null;
    this.zoom = null; // the strip in which one writes large
    this.left = h("div", { class: "float corner-tl" });
    this.right = h("div", { class: "float corner-tr" });
    this.tools = h("div", { class: "tools", role: "toolbar", "aria-label": "Tools" });
    this.position = h("div", { class: "float corner-bl" });
    this.gadgets = h("div", { class: "float corner-br", role: "toolbar", "aria-label": "Windows" });
    this.nexts = h("div", { class: "nexts" });
    this.tryout = new Tryout(this);
    // A window that is closed by itself switches off its button
    addEventListener("layers", () => { for (const b of this.root?.querySelectorAll("[data-window]") || []) { const on = isOpen(b.dataset.window); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); } if (this.root && !this.root.hidden && this.doc) this.showOwn(); });
    this.parts = h("aside", { class: "float parts-panel", "aria-label": "Parts", hidden: true });
    this.rail = h("aside", { class: "float rail", "aria-label": "Bookmarks" });
    this.map = h("canvas", { class: "float map", width: 320, height: 220, "aria-label": "Overview" });
    this.options = h("div", { class: "options", role: "toolbar", "aria-label": "Options" });
    this.area = h("div", { class: "panes" });
    this.panel = h("aside", { class: "pages", hidden: true, "aria-label": "Pages" });
    this.selectionBar = h("div", { class: "selection", hidden: true, role: "toolbar", "aria-label": "Selection" });
    this.examBar = h("div", { class: "exam", hidden: true, role: "toolbar", "aria-label": "Practice" });
    setInterval(() => this.tick(), 1000);
    this.dock = h("div", { class: "dock", role: "toolbar", "aria-label": "Favorite pens" });
    this.calm = iconButton("fit", "Show Tools", () => this.setCalm(false), { class: "calm-button" });
    this.top = h("div", { class: "float toolbar" }, this.tools, this.options);
    this.apart = h("div", { class: "float options-bar", hidden: true }); // for the options if they are away from the tools
    this.roof = h("div", { class: "roof", hidden: true });
    this.questions = new ExamPanel(this);
    this.stage = h("div", { class: "stage" }, this.area, this.roof, this.questions.element, this.left, this.top, this.apart, this.right, this.dock, this.nexts, this.tryout.layer, this.parts, this.rail, this.map, this.position, this.gadgets, ...Object.values(this.own), this.examBar, this.flow.bar, this.panel);
    this.root = h("section", { class: "workspace", hidden: true }, this.stage, this.selectionBar, this.calm);
    this.mapDragging();
    penPointer(settings.penCursor);
    addEventListener("layers", () => this.panes.forEach((p) => p.editor.tellPen()));
    addEventListener("resize", () => { if (!this.root.hidden && this.doc) this.showTools(); });
    this.bars = { title: this.left, actions: this.right, tools: this.top, options: this.apart, position: this.position, gadgets: this.gadgets, dock: this.dock, rail: this.rail, parts: this.parts, map: this.map, ...this.own };
    const sizes = new ResizeObserver(() => { this.measured = {}; this.arrangeSoon(); });
    for (const bar of [...Object.values(this.bars), this.stage, this.examBar, this.flow.bar, this.panel, this.questions.element]) sizes.observe(bar);
    // Touching the options must not close the keyboard while typing
    this.options.addEventListener("pointerdown", (e) => { if (this.editor?.typing && e.target.tagName !== "INPUT") e.preventDefault(); });
    onSetting((key) => {
      if (key === "penCursor") penPointer(settings.penCursor);
      if (this.root.hidden) return;
      if (["pen", "marker", "shape", "tool", "darkPages", "eraser", "text", "note", "lasso", "tape", "options", "dock", "favorites", "hiddenTools", "toolOrder", "layout", "rail", "map"].includes(key)) this.showTools();
      if (["pen", "marker", "ahead", "directInk", "calm", "touch", "darkPages", "darkPdf"].includes(key)) this.panes.forEach((p) => p.editor.tellPen());
      if (key === "darkPages" || key === "darkPdf" || key === "ground") this.panes.forEach((p) => p.editor.redraw());
    });
    document.addEventListener("keydown", (e) => this.key(e));
  }

  measured = {};
  /**
   * The size of something on the screen. Measuring makes the browser lay out the whole page, so
   * while notes move the answer is kept. Whoever changes bars forgets it: `measured = {}`.
   */
  measure(what, look) {
    return (this.measured[what] ??= look());
  }

  /** How far the bars at the top reach down. */
  get reach() {
    return this.measure("top", () => this.top.offsetTop + this.top.offsetHeight);
  }

  get editor() {
    return this.active?.editor;
  }

  get doc() {
    return this.editor?.doc;
  }

  // Panes ------------------------------------------------------------------------------

  addPane(doc, side = false) {
    const host = h("div", { class: "host" }), title = side ? button("", () => this.changeSide(), { title: "Choose another PDF", class: "title" }) : h("span"), page = h("span", { class: "side-page" });
    const scrub = this.scrubber(() => pane.editor);
    const pane = { host, title, scrub, side, page };
    pane.head = h("div", { class: "head" }, title, side && page, iconButton("close", side ? "Close PDF" : "Close", () => (side ? this.toggleSide() : this.closePane(pane))));
    pane.root = h("div", { class: "pane" }, pane.head, host);
    pane.root.addEventListener("pointerdown", () => this.activate(pane), true);
    host.addEventListener("dragover", (e) => e.preventDefault());
    host.addEventListener("drop", (e) => { e.preventDefault(); this.activate(pane); this.insertFiles([...e.dataTransfer.files]); });
    if (side) this.area.prepend(pane.root, this.divider());
    else this.area.append(pane.root);
    this.panes.push(pane);
    pane.stack = []; // whiteboards that lead to the document shown here
    pane.editor = new Editor(host, (id, ready) => this.app.linked(id, ready), {
      change: () => { if (pane === this.active) this.changed(); },
      follow: (link) => this.follow(link),
      overlays: () => [...this.root.querySelectorAll(".roof, .exam-panel, .float:not(.toolbar.vertical), .toolbar.vertical > *, .dock, .exam, .selection, .versions, .window, .pages, .wheel, .zoom-strip, .zoom-grip, .ruler-cell")].filter((e) => e.offsetParent !== null || e.getClientRects().length).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0),
      convert: (stroke) => this.convertLine(pane.editor, stroke),
      quick: (x, y) => {
        if (!settings.quick) return false;
        const box = pane.host.getBoundingClientRect();
        this.activate(pane);
        quickMenu(this, pane.editor, { x: box.left + x, y: box.top + y }, { x, y }, { items: clipboard, time: copiedAt });
        return true;
      },
      view: () => { this.placeScrub(pane); if (this.zoom?.main === pane.editor) this.zoom.placeFrame(); if (this.ruler?.editor === pane.editor) this.ruler.place(); if (side && pane.editor) page.textContent = pane.editor.doc?.isBoard ? "" : `${pane.editor.currentPage + 1} / ${pane.editor.doc.pages.length}`; if (pane === this.active) { this.showPosition(); this.tryout.place(); this.placeSelectionBar(); this.placeNexts(); this.showMap(); } },
      selection: (moving) => { this.showSelection(moving); if (moving !== true && pane.editor.selection.size) queueMicrotask(() => this.flow.selected(pane.editor.selected())); if (pane === this.active) this.showNexts(moving === true); },
      label: (item) => this.labelOf(pane.editor, item),
      tool: () => { const { tool } = pane.editor; this.panes.forEach((p) => { p.editor.tool = tool; }); if (tool !== "stamp") this.used = [tool, ...(this.used || []).filter((t) => t !== tool)].slice(0, 3); this.zoom?.sync(); },
      gesture: (kind, worked) => this.gestured(pane.editor, kind, worked),
      box: (item, x, y) => { const b = host.getBoundingClientRect(); this.flow.tapped(item, { x: b.left + x, y: b.top + y }); },
      mark: (x, y) => { pane.editor.landAt({ x, y }); this.marks.put(settings.mark); },
      edge: (x, y, width) => (this.ruler?.editor === pane.editor ? this.ruler.edge(x, y, width) : null),
      tap: (item, x, y) => {
        if (!this.zoom || this.zoom.main !== pane.editor || item) return false;
        const [wx, wy] = pane.editor.toWorld(x, y);
        this.zoom.moveTo({ x: wx, y: wy });
        return true;
      },
      margins: () => {
        const [left, right, low = 0] = this.insets ? [this.insets[0], this.insets[1], this.insets[3]] : [this.partsShown && !settings.partsRight && pane === this.active ? this.partsLeft + 150 : !this.panel.hidden ? this.measure("panel", () => this.panel.offsetWidth) + 16 : this.dockShown && settings.side !== "right" ? 58 : 0, this.railShown && pane.editor?.doc?.marks.length ? 92 : this.partsShown && settings.partsRight && pane === this.active ? 156 : this.dockShown && settings.side === "right" ? 58 : 0];
        return [left, right, low + (this.zoom?.main === pane.editor ? this.zoom.height : 0)];
      },
      turnCard: (item, step) => this.turnCard(pane.editor, item, step),
      openCard: (item) => this.app.openCard(pane.editor, item),
      snip: (page, box) => this.snipped(pane.editor, page, box),
      arranged: (items, layout) => arranged(grouped(items), layout),
      sides: () => this.taken,
      room: () => (this.panes.length > 1 || this.root.classList.contains("calm") ? 0 : this.insets ? this.insets[2] : this.tools.childElementCount ? this.reach : innerWidth > 1180 ? 98 : 152),
      typing: () => this.showTools(),
      ink: (item) => this.inkOf(pane.editor, item),
      versions: (frame) => this.versionBar(pane.editor, frame),
    });
    host.append(scrub);
    this.active = pane;
    pane.editor.open(doc);
    this.root.classList.toggle("split", this.panes.length > 1);
    this.root.classList.toggle("with-side", this.panes.some((p) => p.side));
    return pane;
  }

  /** What a line that was just written becomes. */
  inkOf(editor, item) {
    this.guideSoon(editor, item);
    return this.recorder.stamp(item);
  }

  gestured(editor, kind, worked) {
    if (kind === "scratch") toast("Deleted.", { label: "Undo", action: () => editor.doc.undo() });
    else if (worked) toast(kind === "undo" ? "Undone" : "Redone");
  }

  /** The strip at the lower end in which one writes large. */
  toggleZoom() {
    if (this.zoom) { const { zoom } = this; this.zoom = null; zoom.close(); }
    else { this.setCalm(false); this.editor.finishText(); this.editor.select([]); this.editor.landing = null; if (!["pen", "marker"].includes(this.editor.tool)) this.editor.setTool("pen"); this.zoom = new ZoomStrip(this); }
    this.showTools();
    this.editor?.soon();
  }

  toggleRuler() {
    if (this.ruler) { this.ruler.close(); this.ruler = null; } else this.ruler = new Ruler(this);
    this.showOwn();
    this.editor?.tellPen();
  }

  openWheel() {
    openWheel(this, { x: innerWidth * 0.7, y: innerHeight * 0.55 });
  }

  /** An item somewhere else. */
  shifted(item, dx, dy) {
    return moved(item, dx, dy);
  }

  activate(pane) {
    if (pane === this.active || !this.panes.includes(pane)) return;
    this.editor?.finishText();
    this.editor?.select([]);
    this.active = pane;
    this.show();
  }

  closePane(pane) {
    if (this.ruler?.editor === pane.editor) { this.ruler.close(); this.ruler = null; }
    if (this.zoom?.main === pane.editor) { const { zoom } = this; this.zoom = null; zoom.close(); }
    pane.editor.destroy();
    pane.root.remove();
    if (pane.side) { this.area.querySelector(".divider")?.remove(); this.root.classList.remove("with-side"); }
    this.panes = this.panes.filter((p) => p !== pane);
    this.root.classList.toggle("split", this.panes.length > 1);
    if (pane === this.active) this.active = this.panes[0] || null;
    this.app.released();
    if (this.active) this.show();
  }

  closeAll() {
    closeWheel();
    this.pins.hide();
    this.flow.wish = null;
    for (const id of ["boxes", "marks", "highlights"]) closeWindow(id);
    closeWindow("calculator");
    closeWindow("figures");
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
    if (!catalogue) setTimeout(() => requestIdleCallback(() => loadCatalogue().catch(() => {}), { timeout: 4000 }), 1200);
    const side = settings.sides[doc.meta.id];
    if (side?.open && this.panes.length === 1) store.doc(side.id).then((meta) => { if (meta && !meta.deleted && this.doc === doc && this.panes.length === 1) this.openSide(side.id); });
  }

  show() {
    this.panes.forEach((p) => {
      p.root.classList.toggle("active", p === this.active);
      p.title.textContent = p.editor.doc?.meta.title ?? "";
    });
    this.showTools();
    this.showSelection();
    this.showPosition();
    this.tryout.read();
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
    const [left, right] = editor.events.margins(), free = editor.width - left - right, middle = left + free / 2; // beside the favorite pens
    const wide = Math.min(1.7, (free - 32) / box.w), scale = this.upright ? wide : Math.max(0.3, Math.min(wide, height / Math.max(box.h + 120, 260)));
    const view = { scale, x: middle - (box.x + box.w / 2) * scale, y: editor.top + 6 - box.y * scale };
    // Upright, a solution lies at the end: if not all of it fits, show the end
    if (this.upright && this.exam?.solutionShown) view.y = Math.min(view.y, editor.height - room - (box.y + box.h) * scale);
    if (smooth) editor.glide(view, 320);
    else { editor.view = view; editor.soon(); }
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
    this.questions.tick();
    const { exam } = this;
    if (!exam || this.root.hidden || document.hidden || exam.data.phase !== "solve" || exam.solutionShown || document.querySelector(".cover, .picker")) return;
    exam.question.time++;
    this.clock.textContent = time(exam.question.time);
    if (exam.question.time % 10 === 0) this.app.changed(this.doc);
  }

  changed() {
    const { guide } = this.editor;
    if (guide && !this.doc.items.some((i) => i.t === "pen" && (i.p ?? null) === (guide.page ?? null))) this.editor.showGuide(null);
    if (this.editor.tool === "tape") this.showOptions();
    this.showRailSoon();
    this.flow.changed();
    this.marks.window.soon();
    this.highlights.window.soon();
    this.undoButton.disabled = !this.doc.undoStack.length;
    this.redoButton.disabled = !this.doc.redoStack.length;
    this.showSelection();
    this.showPosition();
    if (!this.panel.hidden) {
      clearTimeout(this.pagesTimer);
      // The list must never offer pages in an order that is no longer true
      if (this.listed !== this.doc.pages) this.showPages();
      else this.pagesTimer = setTimeout(() => !this.panel.hidden && this.doc && this.freshPages(), 500);
    }
  }

  showPosition() {
    const { doc, currentPage, view } = this.editor;
    if (!doc) return;
    this.markPage();
    const zoom = `${Math.round(view.scale * 100) || 1}%`;
    let page = "";
    if (!doc.isBoard) {
      // Side by side, several pages are in view
      const row = currentPage - (currentPage % doc.columns), last = Math.min(doc.pages.length, row + doc.columns);
      page = `${doc.columns > 1 && last > row + 1 ? `${row + 1}-${last}` : currentPage + 1} / ${doc.pages.length}`;
    }
    if (this.position.zoom?.textContent !== zoom || this.position.page?.textContent !== page) {
      if (!this.position.zoom || Boolean(this.position.page) !== Boolean(page)) {
        const step = (k) => () => { const e = this.editor; e.zoomAt(e.view.scale * k, e.span.middle, e.height / 2); e.rest(); };
        this.position.zoom = button("", (e) => this.zoomMenu(e.currentTarget), { class: "label", title: "Zoom" });
        this.position.page = page ? button("", async () => { const n = Number(await askText(`Page (1 to ${this.doc.pages.length})`, "", { inputMode: "numeric" })); if (n >= 1) this.editor.goToPage(n - 1); }, { class: "page-number", title: "Go to page" }) : null;
        this.position.pdf = iconButton("sidepdf", "PDF on the Left", () => this.toggleSide());
        this.position.side = undefined;
        this.position.replaceChildren(...[this.position.pdf, h("i", { class: "bar-line" }), this.position.page, page && h("i", { class: "bar-line" }), iconButton("minus", "Smaller", step(1 / 1.25)), this.position.zoom, iconButton("plus", "Larger", step(1.25))].filter(Boolean));
      }
      this.position.zoom.textContent = zoom;
      if (page) this.position.page.textContent = page;
    }
    const side = this.panes.some((p) => p.side);
    if (this.position.side !== side) {
      this.position.side = side;
      this.position.pdf.classList.toggle("on", side);
      this.position.pdf.setAttribute("aria-pressed", String(side));
    }
  }

  // Overview of a whiteboard ------------------------------------------------------------------------

  /** Everything on the board as small boxes, with a frame around what is in view. */
  showMap() {
    const { doc } = this;
    const away = this.editing ? !doc?.isBoard : !settings.map || !doc?.isBoard || doc.meta.kind === "exam" || !doc.items.length || this.panes.length > 1;
    if (this.map.hidden !== away) this.map.hidden = away;
    if (away || !doc.items.length) return;
    const { items } = doc;
    if (this.mapped !== items && !this.mapTimer) this.mapTimer = setTimeout(() => { this.mapTimer = null; if (this.doc?.isBoard) { this.mapBoard(); this.showMap(); } }, this.mapped && this.mappedDoc === doc ? 700 : 0);
    this.mapFrame ??= requestAnimationFrame(() => {
      this.mapFrame = null;
      const { editor, map } = this, picture = this.mapPicture;
      if (map.hidden || !this.doc?.isBoard || !picture || this.mappedDoc !== this.doc) return;
      const { view } = editor, { all } = picture, seen = { x: -view.x / view.scale, y: -view.y / view.scale, w: editor.width / view.scale, h: editor.height / view.scale };
      const [l, u] = [Math.max(seen.x, all.x - all.w), Math.max(seen.y, all.y - all.h)], box = grow(union(all, { x: l, y: u, w: Math.max(1, Math.min(seen.x + seen.w, all.x + 2 * all.w) - l), h: Math.max(1, Math.min(seen.y + seen.h, all.y + 2 * all.h) - u) }), 20);
      const scale = Math.min(map.width / box.w, map.height / box.h), [ox, oy] = [(map.width - box.w * scale) / 2 - box.x * scale, (map.height - box.h * scale) / 2 - box.y * scale], ctx = map.getContext("2d");
      this.mapView = { scale, ox, oy };
      ctx.clearRect(0, 0, map.width, map.height);
      ctx.drawImage(picture, all.x * scale + ox, all.y * scale + oy, all.w * scale, all.h * scale);
      ctx.strokeStyle = settings.theme === "light" ? "#1f6feb" : "#6ea8ff";
      ctx.lineWidth = 3;
      ctx.strokeRect(seen.x * scale + ox, seen.y * scale + oy, seen.w * scale, seen.h * scale);
    });
  }

  /** The boxes on the overview are painted once, not again with every movement. */
  mapBoard() {
    const { doc } = this, all = grow(doc.extent() || { x: 0, y: 0, w: 1, h: 1 }, 40), k = Math.min(400 / all.w, 300 / all.h), picture = this.mapPicture ??= document.createElement("canvas"), ctx = picture.getContext("2d");
    [picture.width, picture.height] = [Math.max(1, Math.round(all.w * k)), Math.max(1, Math.round(all.h * k))];
    Object.assign(picture, { all });
    ctx.fillStyle = settings.theme === "light" ? "#9aa3ae" : "#6d747e";
    for (const item of doc.items) if (item.t !== "alt") { const b = boundsOf(item); ctx.fillRect((b.x - all.x) * k, (b.y - all.y) * k, Math.max(1.5, b.w * k), Math.max(1.5, b.h * k)); }
    [this.mapped, this.mappedDoc] = [doc.items, doc];
  }

  mapDragging() {
    const go = (e) => {
      const box = this.map.getBoundingClientRect(), { scale, ox, oy } = this.mapView || {}, { editor } = this;
      if (!scale) return;
      const x = (((e.clientX - box.left) / box.width) * this.map.width - ox) / scale, y = (((e.clientY - box.top) / box.height) * this.map.height - oy) / scale;
      editor.view = { ...editor.view, x: editor.width / 2 - x * editor.view.scale, y: editor.height / 2 - y * editor.view.scale };
      editor.quick();
    };
    this.map.addEventListener("pointerdown", (e) => { e.preventDefault(); this.map.setPointerCapture(e.pointerId); go(e); });
    this.map.addEventListener("pointermove", (e) => { if (this.map.hasPointerCapture(e.pointerId)) go(e); });
  }

  // Questions of an exam at the side ----------------------------------------------------------------

  /** From one question to the next, beside its name. */
  stepButtons(paper) {
    if (!paper || paper === this.doc) return [];
    const cards = cardsOf(paper), at = cards.findIndex((c) => c.doc === this.doc.meta.id), to = (i) => () => this.app.openQuestion(cards[i].doc);
    return [iconButton("back", "Question Before", to(at - 1), { disabled: at < 1 }), h("span", { class: "steps" }, `${at + 1} / ${cards.length}`), iconButton("next", "Question After", to(at + 1), { disabled: at < 0 || at >= cards.length - 1 })];
  }

  icon(name) {
    return icon(name);
  }

  /** What the snippet tool offers on an exam paper. */
  paperOptions() {
    const { doc } = this, count = cardsOf(doc).length;
    return [
      h("span", { class: "hint" }, "Drag over a question"), count > 0 && segments([[false, "Next Question"], [true, "Same Question"]], Boolean(this.samePart), (same) => { this.samePart = same; this.showOptions(); }),
      button("Find Questions", () => this.app.findQuestions(), { class: "chip" }), count > 0 && h("hr"),
      count > 0 && segments([["column", "In a Column"], ["beside", "Beside the Question"]], doc.meta.cards || "column", (side) => this.app.arrangeCards(side).then(() => this.showOptions())),
    ];
  }

  // Bookmarks at the side ----------------------------------------------------------------------------

  /** Bars at the sides need some room. Known without measuring, which would hold up the page. */
  get wideEnough() {
    return innerWidth > 600;
  }

  get railShown() {
    return (settings.rail || this.editing) && !this.app.paperOf(this.doc) && this.panes.length < 2 && this.wideEnough && !this.root.classList.contains("calm");
  }

  /** Bookmarked pages, or places of a whiteboard, as small pictures. */
  showRail() {
    const { doc, editor } = this;
    this.rail.hidden = !this.railShown;
    if (this.rail.hidden) return;
    const spots = doc.isBoard ? doc.spots : doc.pages.map((p, i) => ({ id: p.id, index: i, ...doc.rects.get(p.id) })).filter((s) => doc.marks.includes(s.id));
    const key = JSON.stringify([doc.meta.id, spots.map((s) => [s.id, s.name]), settings.darkPages, settings.darkPdf]);
    if (key === this.railKey && this.railItems === doc.items) return;
    [this.railKey, this.railItems] = [key, doc.items];
    this.rail.replaceChildren(iconButton("plus", "Add Bookmark", () => this.addSpot()), h("div", { class: "spots" }, spots.map((spot) => {
      const canvas = h("canvas", { width: 124, height: 92 }), element = button(canvas, () => (doc.isBoard ? editor.glide(editor.viewFor(spot, 10, 4), 360) : editor.goToPage(spot.index)), {
        "aria-label": spot.name || `Page ${spot.index + 1}`, title: spot.name || `Page ${spot.index + 1}`,
        oncontextmenu: (e) => { e.preventDefault(); menu(element, [
          doc.isBoard && { icon: "pen", label: "Rename...", action: async () => { const name = await askText("Name", spot.name || ""); if (name) this.setSpots(doc.spots.map((o) => (o === spot ? { ...o, name } : o))); } },
          { icon: "trash", label: "Remove Bookmark", danger: true, action: () => (doc.isBoard ? this.setSpots(doc.spots.filter((o) => o !== spot)) : this.setMarks(doc.marks.filter((m) => m !== spot.id))) },
        ]); },
      });
      this.paintSpot(doc, spot, canvas);
      return element;
    })));
    if (spots.length) this.rail.append(iconButton("up", "To the Start", () => (doc.isBoard ? editor.glide(editor.zoomedOut()) : editor.goToPage(0))));
  }

  async paintSpot(doc, spot, canvas) {
    const scale = Math.max(canvas.width / spot.w, canvas.height / (doc.isBoard ? spot.h : spot.w * 0.74)), env = { ...this.editor.env, hidden: null, frames: false, ratio: 1, grid: false };
    const page = doc.pages.find((p) => p.id === spot.id);
    if (page?.pdf) await previewPdf(page.pdf, canvas.width, () => canvas.isConnected, settings.darkPages && Boolean(settings.darkPdf || page.pdf.night));
    const view = { scale, x: canvas.width / 2 - (spot.x + spot.w / 2) * scale, y: doc.isBoard ? canvas.height / 2 - (spot.y + spot.h / 2) * scale : -spot.y * scale };
    drawScene(canvas.getContext("2d"), doc, view, canvas.width, canvas.height, env);
  }

  showRailSoon() {
    clearTimeout(this.railTimer);
    this.railTimer = setTimeout(() => this.doc && !this.root.hidden && this.showRail(), 900);
  }

  addSpot() {
    const { doc, editor } = this, { view } = editor;
    if (!doc.isBoard) {
      const page = doc.pages[editor.currentPage], there = doc.marks.includes(page.id);
      this.setMarks(there ? doc.marks.filter((m) => m !== page.id) : [...doc.marks, page.id]);
      return toast(there ? "Bookmark removed." : `Page ${editor.currentPage + 1} is bookmarked.`);
    }
    this.setSpots([...doc.spots, { id: uid(), x: -view.x / view.scale, y: (editor.top - view.y) / view.scale, w: editor.width / view.scale, h: (editor.height - editor.top) / view.scale }]);
    toast("This place is bookmarked.");
  }

  setSpots(spots) {
    this.doc.spots = spots;
    this.doc.changed({ painted: this.editor });
    this.showRail();
  }

  setMarks(marks) {
    this.doc.marks = marks;
    this.doc.changed({ painted: this.editor });
    this.showRail();
  }

  /** A handle at the edge to get quickly through a long document. */
  scrubber(editor) {
    const handle = h("span", {}), scrub = h("div", { class: "scrub", hidden: true, "aria-hidden": "true" }, handle);
    const go = (e) => {
      const { doc, height } = editor(), box = scrub.getBoundingClientRect(), all = doc.extent(), part = Math.max(0, Math.min(1, (e.clientY - box.top - 24) / (box.height - 48)));
      const ed = editor();
      ed.view = { ...ed.view, y: ed.top - part * Math.max(0, all.h * ed.view.scale - height + ed.top + 40) };
      ed.quick();
    };
    scrub.addEventListener("pointerdown", (e) => { e.preventDefault(); scrub.setPointerCapture(e.pointerId); scrub.classList.add("on"); go(e); });
    scrub.addEventListener("pointermove", (e) => { if (scrub.classList.contains("on")) go(e); });
    for (const type of ["pointerup", "pointercancel"]) scrub.addEventListener(type, () => scrub.classList.remove("on"));
    return scrub;
  }

  placeScrub({ editor, scrub }) {
    if (!editor?.doc) return;
    const { doc, view, height, top } = editor, away = doc.isBoard || doc.pages.length < 3, handle = scrub.firstChild;
    if (scrub.hidden !== away) { scrub.hidden = away; this.measured = {}; }
    if (away) return;
    const length = Math.max(1, doc.extent().h * view.scale - height + top + 40), part = Math.max(0, Math.min(1, (top - view.y) / length)), tall = this.measure(`scrub ${this.panes.findIndex((p) => p.scrub === scrub)}`, () => scrub.clientHeight);
    handle.style.transform = `translateY(${part * (tall - 48)}px)`;
    const text = scrub.classList.contains("on") ? String(editor.currentPage + 1) : "";
    if (handle.textContent !== text) handle.textContent = text;
  }

  zoomMenu(anchor) {
    const { editor, doc } = this, to = (scale) => () => { const x = editor.width / 2, y = editor.height / 2, [wx, wy] = editor.toWorld(x, y); editor.glide({ scale, x: x - wx * scale, y: y - wy * scale }); };
    menu(anchor, [
      { icon: "fit", label: doc.isBoard ? "Show Everything" : "Fit Width", action: () => editor.glide(editor.zoomedOut()) }, { label: "100%", action: to(1) }, { label: "200%", action: to(2) },
      { label: "Lock Zoom", checked: settings.lockZoom, action: () => { settings.lockZoom = !settings.lockZoom; toast(settings.lockZoom ? "Two fingers now only move the page." : "Two fingers zoom again."); } },
      !doc.isBoard && doc.pages.length > 1 && { icon: "pages", label: "Go to Page...", action: async () => { const n = Number(await askText(`Page (1 to ${doc.pages.length})`, "", { inputMode: "numeric" })); if (n >= 1) editor.goToPage(n - 1); } },
    ]);
  }

  // Favorite pens -------------------------------------------------------------------------------

  /** Pens that were saved, one tap away. */
  savedPens(anchor) {
    popover(anchor, (close) => [h("div", { class: "saved" }, settings.favorites.map((f, i) => button(h("i", { style: { background: shown(f.c, { dark: settings.theme !== "light" }), height: `${Math.max(3, Math.min(15, f.tool === "marker" ? 12 : f.w * 1.9))}px` } }), () => { close(); const { tool, ...style } = f; settings[tool] = { ...settings[tool], ...style }; this.editor.setTool(tool); this.showTools(); }, { "aria-label": `Saved pen ${i + 1}` }))),
      button("Save This Pen", () => { close(); settings.favorites = [...settings.favorites, this.currentPen()].slice(-12); toast("Pen saved."); }, { class: "entry" }), button(settings.dock ? "Hide from the Side" : "Always Show at the Side", () => { close(); settings.dock = !settings.dock; }, { class: "entry" })]);
  }

  /** Wire and the parts one needs most, in one row. Tapping chooses, dragging places at once. */
  partsBar(stamp) {
    const { recentFigures: recent, favoriteFigures: favorites } = settings, wide = this.root.clientWidth, room = wide > 1180 ? wide - 2 * 226 : wide - 24, fits = Math.max(4, Math.floor((room - (stamp ? 352 : 268)) / 52));
    const chosen = stamp?.fig, list = [...new Set([...favorites, ...COMMON, ...recent])].filter((id) => figure(id) && !figure(id).art);
    if (chosen && !list.includes(chosen)) list.unshift(chosen);
    const chip = (id) => {
      const canvas = h("canvas", { width: 96, height: 72 }), on = id === chosen, item = button([canvas], () => this.useFigure(id), { class: on ? "part on" : "part", title: figure(id).n, "aria-label": figure(id).n, "aria-pressed": String(on) });
      drawFigureInto(canvas, id, settings.theme !== "light", 6);
      this.draggable(item, id);
      return item;
    };
    const change = (next) => () => { this.editor.stamp = next(this.editor.stamp); this.showOptions(); };
    const toggleArrow = () => iconButton("arrow", settings.arrows[settings.partsGroup] ? "Lines without Arrows" : "Lines with Arrows", () => { settings.arrows = { ...settings.arrows, [settings.partsGroup]: !settings.arrows[settings.partsGroup] }; this.showOptions(); }, { class: settings.arrows[settings.partsGroup] ? "on" : "", "aria-pressed": String(Boolean(settings.arrows[settings.partsGroup])) });
    const colour = () => h("div", { class: "dots-row" }, button("", (e) => popover(e.currentTarget, (close) => palette(settings.shape.c, (c) => { close(); if (this.editor.stamp) this.editor.stamp = { ...this.editor.stamp, c }; settings.shape = { ...settings.shape, c }; })), { class: "dot on", style: { background: shown(settings.shape.c, { dark: settings.darkPages }) }, "aria-label": "Color" }));
    // The row can be pushed sideways; it stays where it was and shows the chosen part
    const bar = !this.partsShown && h("div", { class: "parts", style: { maxWidth: `${fits * 52}px` }, onscroll: (e) => { this.partsAt = e.target.scrollLeft; } }, list.map(chip));
    if (bar) requestAnimationFrame(() => { bar.scrollLeft = this.partsAt || 0; bar.querySelector(".on")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); });
    if (!bar) return [h("span", { class: "hint" }, stamp ? figure(chosen).n : "Wire"), h("hr"), ["Circuit", "Logic", "Mine"].includes(settings.partsGroup) && button("R1, R2", () => { settings.numbered = !settings.numbered; }, { class: settings.numbered ? "chip on" : "chip", "aria-label": settings.numbered ? "Do Not Name Parts" : "Name Parts R1, R2...", title: "Name new parts by themselves", "aria-pressed": String(settings.numbered) }), toggleArrow(), iconButton("hint", "How Circuits Work", () => this.circuitHelp()), colour()];
    return [button("Wire", () => this.choose("wire"), { class: stamp ? "chip" : "chip on", "aria-pressed": String(!stamp) }), bar, iconButton("more", "All Parts", () => isOpen("figures") || (this.openFigures(), this.showTools())), h("hr"),
      ...(stamp ? [iconButton("turnright", "Turn", change(turned)), iconButton("mirror", "Mirror", change((i) => ({ ...i, m: !i.m })))] : []),
      button("R1, R2", () => { settings.numbered = !settings.numbered; }, { class: settings.numbered ? "chip on" : "chip", "aria-label": settings.numbered ? "Do Not Name Parts" : "Name Parts R1, R2...", title: "Name new parts by themselves", "aria-pressed": String(settings.numbered) }),
      iconButton("hint", "How Circuits Work", () => this.circuitHelp()),
      colour()];
  }

  circuitHelp() {
    const row = (what, does) => [h("dt", {}, what), h("dd", {}, does)];
    dialog("Circuits", h("dl", { class: "gestures" },
      row("Drag from a pin or wire", "Draw a wire. Drawn corners stay, a straight drag finds its own way."), row("Tap a pin, then another", "Also a wire. Tap on empty paper for a corner in between."), row("Drag a part", "Move it. Its wires come along."),
      row("Tap a part or wire", "Turn, mirror, label or delete it. A chosen wire can be pushed sideways."), row("Choose a part, tap", "Place it. Over a wire it turns by itself and cuts the wire."), row("Choose a part, drag", "Draw it with its wires: a resistor from pin to pin in one line."), row("Tap +", "The next part, already connected. Hold it to choose which one, pull at it for a wire."), row("Tap a part twice", "Give it a name or a value."), row("Drag a part from the side", "Place one and go on with what you were doing."), row("Scribble with the pen", "Delete it."),
    ), [["Close", true]]);
  }

  /** Dragging a part from the bar or the library shows it on the page, letting go places it. */
  draggable(element, id) {
    element.addEventListener("pointerdown", (down) => {
      const { editor } = this;
      let dragged = false;
      const move = (e) => {
        if (e.pointerId !== down.pointerId) return;
        if (!dragged && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 14) return;
        if (!dragged) { dragged = true; this.before = editor.stamp; editor.stamp = newFigure(id, settings.shape.c); }
        editor.previewPart(e.clientX, e.clientY);
      };
      const end = (e) => {
        if (e.pointerId !== down.pointerId) return;
        removeEventListener("pointermove", move, true);
        removeEventListener("pointerup", end, true);
        removeEventListener("pointercancel", end, true);
        if (!dragged) return;
        const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".host") === editor.host;
        editor.previewPart(over && e.type === "pointerup" ? e.clientX : -1e6, e.clientY, over && e.type === "pointerup");
        editor.stamp = this.before;
        // The click that follows does not choose it as well
        element.addEventListener("click", (click) => { click.stopImmediatePropagation(); click.preventDefault(); }, { capture: true, once: true });
        setTimeout(() => this.showOptions(), 0);
      };
      addEventListener("pointermove", move, true);
      addEventListener("pointerup", end, true);
      addEventListener("pointercancel", end, true);
    });
  }

  /** A sample of a pen, drawn by the pen itself. */
  sample(pen, w = 150, height = 34) {
    const canvas = h("canvas", { width: w * 2, height: height * 2, class: "sample" }), pts = Array.from({ length: 60 }, (_, i) => { const t = i / 59; return [8 + (w - 16) * t, height / 2 + height * 0.27 * Math.sin(t * 2 * Math.PI), Math.min(1, Math.max(0, 0.5 + 0.38 * Math.sin(t * 9) * (pen.s ?? 1)))]; }).flat();
    const ctx = canvas.getContext("2d");
    ctx.scale(2, 2);
    drawItem(ctx, { t: "pen", ...pen, w: Math.min(pen.w, height * 0.5), pts }, { dark: settings.theme !== "light", pixels: 2 });
    return canvas;
  }

  morePens(anchor) {
    popover(anchor, (close) => Object.entries(PENS).map(([k, label]) => button([this.sample({ ...settings.pen, k, w: 3.2 }, 110), h("span", { class: "text" }, label)], () => { close(); settings.pen = { ...settings.pen, k }; }, { class: settings.pen.k === k ? "entry on" : "entry", "aria-label": label })));
  }

  /** How a color of the pen looks on the paper. */
  inkLook(color) {
    return shown(color, { dark: settings.darkPages });
  }

  /** Everything that changes how the pen draws, with a line that shows the result. */
  penOptions(anchor, kind = "pen") {
    if (kind === "marker") return popover(anchor, () => {
      const set = (values) => { settings.marker = { ...settings.marker, ...values }; }, check = (label, on, change) => h("label", { class: "tick" }, h("input", { type: "checkbox", checked: on, onchange: (e) => change(e.target.checked) }), label);
      return [slider("Width", settings.marker.w, 2, 40, 1, (w) => set({ w })), check("Always straight", settings.marker.straight, (straight) => set({ straight })), check("Round tip", settings.marker.tip === "round", (on) => set({ tip: on ? "round" : "flat" })), check("Follow the text of PDFs", settings.snapMarker, (on) => { settings.snapMarker = on; })];
    });
    popover(anchor, () => {
      const shownLine = h("div", { class: "preview" }), draw = () => shownLine.replaceChildren(this.sample(settings.pen, 270, 56)), set = (values) => { settings.pen = { ...settings.pen, ...values }; draw(); };
      const check = (key, label) => h("label", { class: "tick" }, h("input", { type: "checkbox", checked: settings[key], onchange: (e) => { settings[key] = e.target.checked; } }), label);
      draw();
      return [shownLine, slider("Width", settings.pen.w, 0.3, 20, 0.1, (w) => set({ w })), slider("Opacity %", Math.round((settings.pen.o ?? 1) * 100), 10, 100, 5, (v) => set({ o: v / 100 })), slider("Pressure %", Math.round((settings.pen.s ?? 1) * 100), 0, 100, 5, (v) => set({ s: v / 100 })),
        h("p", { class: "info" }, "Your line stays exactly as you draw it. These change that:"),
        h("div", { class: "slider" }, "Smoothing", segments([["off", "Off"], ["light", "Light"], ["normal", "Normal"], ["strong", "Strong"]], settings.calm, (calm) => { settings.calm = calm; })), check("holdShapes", "Hold still for a clean shape"), check("scratch", "Scribble over something to delete it"), check("ahead", "Draw slightly ahead of the pen (less delay)")];
    });
  }

  get dockShown() {
    return (settings.dock || this.editing) && this.panes.length < 2 && this.wideEnough;
  }

  get partsShown() {
    return (this.editing?.parts || ["wire", "stamp"].includes(this.editor?.tool)) && !this.root.classList.contains("calm") && this.wideEnough;
  }
  /** Beside the list of pages, if that is open. */
  get partsLeft() {
    return this.panel.hidden ? 0 : this.panel.offsetWidth + 16;
  }

  /**
   * Parts and gates in large buttons at the side: one hand chooses, the other one draws. With a
   * tap one takes a part, dragging places it at once.
   */
  showParts() {
    const { parts } = this, was = parts.hidden;
    parts.hidden = !this.partsShown;
    if (!parts.hidden) {
      const { stamp, tool } = this.editor, chosen = tool === "stamp" ? stamp?.fig : null, box = this.active.host.getBoundingClientRect(), root = this.root.getBoundingClientRect();
      if (!this.layout) Object.assign(parts.style, settings.partsRight ? { left: "auto", right: `${root.right - box.right + 10}px` } : { right: "auto", left: `${box.left - root.left + this.partsLeft + 10}px` }, { bottom: this.map.hidden || settings.partsRight ? "66px" : "186px", top: this.panes.length > 1 ? `${box.top - root.top + 8}px` : "" });
      const group = settings.partsGroup, key = `${group} ${settings.theme} ${settings.favoriteFigures} ${group === "Mine" ? settings.recentFigures : ""}`;
      if (this.partsKey !== key) {
        this.partsKey = key;
        const list = this.partsOf(group), side = settings.partsRight ? "left" : "right";
        this.partsList = h("div", { class: "parts-list" }, list.map((id) => {
          const canvas = h("canvas", { width: 116, height: 76 }), f = figure(id), item = button([canvas, h("span", {}, shortName(f.n))], () => this.useFigure(id), { "data-part": id, "aria-label": f.n, title: f.n });
          drawFigureInto(canvas, id, settings.theme !== "light", 10);
          this.draggable(item, id);
          return item;
        }), !list.length && h("p", { class: "info" }, "Parts you used or marked with a star appear here."));
        parts.replaceChildren(
          h("div", { class: "parts-tabs" }, [["Circuit", "Circuit"], ["Logic", "Logic"], ["Computer", "CPU"], ["Diagram", "Flow"], ["Mine", "\u2605"]].map(([id, name]) => button(name, () => { settings.partsGroup = id; this.showParts(); this.showOptions(); }, { class: id === group ? "on" : "", "aria-label": { Computer: "Computer", Diagram: "Diagrams", Mine: "Mine" }[id] || name, "aria-pressed": String(id === group) }))),
          h("div", { class: "parts-tools" }, button([icon("wire"), "Wire"], () => this.choose("wire"), { class: "parts-wire", "aria-label": "Wire" }), iconButton("turnright", "Turn Part", () => this.turnPart(turned)), iconButton("mirror", "Mirror Part", () => this.turnPart((i) => ({ ...i, m: !i.m })))),
          this.partsList,
          h("div", { class: "parts-foot" }, iconButton("play", "Try the Circuit", () => this.openTryout()), iconButton("search", "All Parts", () => isOpen("figures") || (this.openFigures(), this.showTools())), iconButton(side === "left" ? "back" : "next", side === "left" ? "Move to the Left Side" : "Move to the Right Side", () => {
            this.partsKey = null;
            if (this.layout) this.changeBar("parts", { a: `${barOf(this.layout[this.held], "parts").a[0] === "l" ? "r" : "l"}m`, x: 0 });
            else settings.partsRight = !settings.partsRight;
            this.showParts();
            this.editor.resize();
          })));
        this.partsList.addEventListener("scroll", () => { this.partsScroll = { ...this.partsScroll, [group]: this.partsList.scrollTop }; });
        this.partsList.scrollTop = this.partsScroll?.[group] || 0;
      }
      parts.querySelector(".parts-wire").classList.toggle("on", !chosen);
      this.partsList.querySelectorAll("[data-part]").forEach((b) => { const on = b.dataset.part === chosen; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    }
    if (was !== parts.hidden) { this.editor?.soon(); this.editor?.tellPen(); }
  }

  partsOf(group) {
    const own = FIGURES.filter((f) => f.g === { Circuit: "Circuit components", Logic: "Digital logic", Computer: "Computer architecture", Diagram: "Diagrams" }[group]).map((f) => f.id);
    if (group === "Diagram") return [...new Set(["process", "decision", "start", "io", "state", "state2", ...own])];
    return group === "Mine" ? [...new Set([...settings.favoriteFigures, ...settings.recentFigures])].filter((id) => figure(id) && !figure(id).art) : [...new Set([...COMMON.filter((id) => own.includes(id)), ...own])];
  }

  // What follows a part ------------------------------------------------------------------------------

  /** Round buttons with a plus at the sides of the last part: one tap adds the next one, connected. */
  showNexts(hidden = false) {
    const open = hidden ? null : this.editor?.openPorts();
    this.nexts.replaceChildren();
    this.nextPorts = open;
    if (!open) return;
    for (const [i, side] of open.sides.entries()) {
      const plus = button("+", () => this.follow_(open, side, plus), { class: "next", "aria-label": `Next Part ${{ "1,0": "Right", "0,1": "Below", "-1,0": "Left", "0,-1": "Above" }[`${side[2]},${side[3]}`] || i + 1}` });
      plus.addEventListener("contextmenu", (e) => { e.preventDefault(); this.pickNext(open, side, plus); });
      // Pulling at the button draws a wire from there
      plus.addEventListener("pointerdown", (down) => {
        let timer = setTimeout(() => { timer = null; plus.taken = true; this.pickNext(open, side, plus); }, 450);
        const stop = () => { clearTimeout(timer); removeEventListener("pointermove", move, true); removeEventListener("pointerup", stop, true); removeEventListener("pointercancel", stop, true); };
        const move = (e) => {
          if (e.pointerId !== down.pointerId || Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 12) return;
          stop();
          plus.taken = true;
          this.nexts.replaceChildren();
          this.editor.pullWire(open, side, e);
        };
        addEventListener("pointermove", move, true);
        addEventListener("pointerup", stop, true);
        addEventListener("pointercancel", stop, true);
      });
      this.nexts.append(plus);
    }
    this.placeNexts();
  }

  placeNexts() {
    const { nextPorts: open } = this;
    if (!open || !this.nexts.childElementCount) return;
    const area = this.active.host.getBoundingClientRect(), root = this.stage.getBoundingClientRect();
    [...this.nexts.children].forEach((b, i) => {
      const [wx, wy, dx, dy] = open.ports[i], [x, y] = this.editor.toScreen(wx, wy);
      b.style.transform = `translate(${x + area.left - root.left + dx * 26 - 14}px, ${y + area.top - root.top + dy * 26 - 14}px)`;
      b.hidden = x < 0 || y < 0 || x > area.width || y > area.height;
    });
  }

  /** The part that is held; without one the same kind again, or a choice at the end of a wire. */
  follow_(open, side, anchor) {
    if (anchor.taken) return void (anchor.taken = false);
    const { editor } = this, id = editor.tool === "stamp" ? editor.stamp?.fig : open.item?.fig;
    if (!id) return this.pickNext(open, side, anchor);
    editor.addNext(open, side, id);
  }

  pickNext(open, side, anchor) {
    popover(anchor, (close) => h("div", { class: "next-choice" }, [...new Set([...settings.recentFigures.slice(0, 4), ...this.partsOf(settings.partsGroup)])].slice(0, 16).map((id) => {
      const canvas = h("canvas", { width: 116, height: 76 }), f = figure(id);
      drawFigureInto(canvas, id, settings.theme !== "light", 10);
      return button([canvas, h("span", {}, shortName(f.n))], () => { close(); this.editor.addNext(open, side, id); }, { "aria-label": f.n });
    })));
  }

  async labelOf(editor, item) {
    const cap = await askText("Name or value", item.cap || "", { placeholder: "R1 = 4.7 k\u03a9" });
    if (cap !== null) { editor.select([item.id]); editor.alter((i) => ({ ...i, cap })); }
  }

  /** The part that is held, or else the one that is selected. */
  turnPart(change) {
    const { editor } = this;
    if (editor.tool === "stamp" && editor.stamp && !editor.selection.size) { editor.stamp = change(editor.stamp); toast({ 0: "Lies", 1: "Stands", 2: "Lies, turned round", 3: "Stands, turned round" }[editor.stamp.r || 0] + (editor.stamp.m ? ", mirrored" : "")); } else if (editor.selected().some((i) => i.t === "fig")) editor.alter((i) => (i.t === "fig" ? change(i) : i));
    else toast("Choose a part first.");
  }

  showDock() {
    this.dock.hidden = !this.dockShown;
    this.dock.classList.toggle("right", settings.side === "right");
    if (this.dock.hidden) return;
    const { tool } = this.editor, same = (f) => f.tool === tool && ["k", "c", "w"].every((k) => f[k] === undefined || f[k] === settings[tool][k]);
    const use = ({ tool: name, ...style }) => { settings[name] = { ...settings[name], ...style }; this.editor.setTool(name); this.showTools(); };
    this.dock.replaceChildren(...settings.favorites.map((f, i) => {
      const line = h("i", { style: { background: shown(f.c, { dark: settings.darkPages }), height: `${Math.max(3, Math.min(15, f.tool === "marker" ? 12 : f.w * 1.9))}px`, borderRadius: f.tool === "marker" ? "2px" : "9px" } });
      const element = button(line, () => use(f), {
        class: same(f) ? "on" : "", "aria-label": `Favorite ${i + 1}`, title: f.tool === "marker" ? "Marker" : PENS[f.k],
        oncontextmenu: (e) => {
          e.preventDefault();
          menu(element, [
            ["pen", "marker"].includes(tool) && { icon: "check", label: "Replace with Current Pen", action: () => { settings.favorites = settings.favorites.map((o) => (o === f ? this.currentPen() : o)); } },
            { icon: "trash", label: "Remove", danger: true, action: () => { settings.favorites = settings.favorites.filter((o) => o !== f); } },
          ]);
        },
      });
      return element;
    }), ...(settings.favorites.length < 9 ? [iconButton("plus", "Save This Pen", () => {
      if (!["pen", "marker"].includes(tool)) return toast("Choose a pen or the marker first.");
      settings.favorites = [...settings.favorites, this.currentPen()];
      toast("Pen saved. Touch and hold it to remove it.");
    })] : []));
  }

  currentPen() {
    const { tool } = this.editor, { k, c, w } = settings[tool];
    return { tool, ...(k ? { k } : {}), c, w };
  }

  chooseTools() {
    return chooseTools();
  }

  // Layout -------------------------------------------------------------------------------------------

  /** How the tablet is held: each way has its own places. */
  get held() {
    return this.stage.clientWidth >= this.stage.clientHeight ? "land" : "port";
  }

  /** While the layout is being designed, all bars can be seen; in its preview only those one will have. */
  get editing() {
    return this.designing && !this.designing.preview ? this.designing : null;
  }

  /** The bars with one's own buttons. */
  showOwn() {
    const { layout } = this, side = layout?.[this.held];
    for (const [id, element] of Object.entries(this.own)) {
      const list = (layout?.own?.[id] || []).filter((a) => ACTIONS[a]), names = barOf(side, id).names !== 0;
      element.hidden = !list.length;
      element.classList.toggle("named", names);
      element.replaceChildren(...list.map((a) => actionButton(this, a, names)));
    }
  }

  actionGroups() { return GROUPS; }
  actionsOf(group) { return actionsOf(group); }

  /** Back to the tool that was used before this one. */
  swapTool() {
    const { editor } = this, [before] = (this.used || []).filter((t) => t !== editor.tool);
    this.choose(before || (editor.tool === "pen" ? "eraser" : "pen"));
  }

  newPage() {
    const { doc, editor } = this;
    if (doc.isBoard) return editor.glide(editor.zoomedOut());
    const i = editor.currentPage;
    doc.addPage(doc.pages[i].id);
    editor.goToPage(i + 1);
  }

  /** What was copied last, here or in another app. */
  paste() {
    return paste(this, this.editor, { items: clipboard, time: copiedAt });
  }

  /** The layout that counts here, or null for the usual one. */
  get layout() {
    if (this.designing) return this.designing.layout;
    const own = this.doc?.meta.layout;
    return own === "classic" ? null : own || settings.layout;
  }

  /** The usual places as a layout, with what is switched on. */
  classicLayout() {
    const one = () => ({ ...(settings.side === "right" ? { dock: { a: "rm" } } : {}), ...(settings.partsRight ? { parts: { a: "rm" } } : {}) });
    const layout = { land: one(), port: one() };
    for (const side of Object.values(layout)) for (const id of ["dock", "rail", "map"]) if (!settings[id]) side[id] = { ...side[id], off: 1 };
    return layout;
  }

  /** Changes one bar of the layout that is in use. */
  async changeBar(id, values) {
    const own = this.doc.meta.layout, layout = structuredClone(this.layout) || this.classicLayout(), side = layout[this.held] ||= {};
    side[id] = { ...side[id], ...values };
    if (own) await this.app.updateMeta(this.doc.meta.id, { layout }); else settings.layout = layout;
    this.showTools();
  }

  /** Switches a bar on or off, in the usual layout as well as in an own one. */
  toggleBar(id) {
    const hidden = this.layout && barOf(this.layout[this.held], id).off;
    if (hidden) { settings[id] = true; this.changeBar(id, { off: 0 }); } else settings[id] = !settings[id];
  }

  barOn(id) {
    return settings[id] && !(this.layout && barOf(this.layout[this.held], id).off);
  }

  arrangeSoon() {
    this.arranging ??= requestAnimationFrame(() => { this.arranging = null; if (!this.root.hidden && this.doc) this.arrange(); });
  }

  /** What bars and the questions of an exam take of the note at the left and at the right. */
  get taken() {
    return this.panes.length > 1 ? [0, 0] : this.insets ? this.insets.slice(0, 2) : [0, this.questions.width];
  }

  /** Puts all bars to their places. */
  arrange() {
    const { layout, root, bars } = this, was = root.classList.contains("arranged");
    if (!layout) {
      if (!was) return;
      root.classList.remove("arranged");
      this.insets = this.rects = null;
      this.roof.hidden = true;
      this.top.append(this.options);
      this.apart.hidden = true;
      for (const bar of Object.values(bars)) { bar.classList.remove("vertical", "at-right", "put-away", "roofed"); bar.removeAttribute("style"); }
      this.area.removeAttribute("style");
      this.showParts();
      this.measured = {};
      root.style.setProperty("--below", `${this.reach + 8}px`);
      this.editor?.resize();
      return;
    }
    root.classList.add("arranged");
    const area = { w: this.stage.clientWidth, h: this.stage.clientHeight }, side = layout[this.held], items = [];
    if (!area.w || !area.h) return;
    const options = barOf(side, "options");
    if (options.own) { if (this.options.parentNode !== this.apart) this.apart.append(this.options); } else if (this.options.parentNode !== this.top) this.top.append(this.options);
    this.apart.hidden = !options.own || this.options.hidden;
    for (const [id, element] of Object.entries(bars)) {
      const bar = barOf(side, id), v = Boolean(bar.v), corners = [area.h - 2 * 60, area.w - 20];
      element.classList.toggle("vertical", v);
      element.classList.toggle("at-right", bar.a[0] === "r");
      element.classList.toggle("put-away", Boolean(bar.off));
      if (element.hidden || bar.off) continue;
      element.style.setProperty("--most", `${(v ? corners[0] : corners[1]) / bar.s}px`);
      if (id === "tools" && v) {
        // If all tools do not fit one below the other, they stand in two rows
        const count = this.tools.children.length - this.tools.querySelectorAll(".bar-line").length, fit = Math.max(4, Math.floor((corners[0] / bar.s - 8) / 39));
        element.style.setProperty("--rows", String(count > fit ? Math.ceil(count / Math.ceil(count / fit)) : count));
      }
      items.push({ id, bar, element, w: element.offsetWidth * bar.s, h: element.offsetHeight * bar.s });
    }
    this.besideName(items, area);
    const root_ = this.stage.getBoundingClientRect(), blocked = [this.panel, this.examBar, this.flow.bar, this.zoom?.root, this.questions.element].filter((e) => e && !e.hidden && e.offsetWidth).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left - root_.left, y: r.top - root_.top, w: r.width, h: r.height }; });
    this.rects = place(items, area, blocked);
    const { roof } = this.rects;
    this.roof.hidden = !roof;
    this.roof.style.height = `${roof}px`;
    for (const { id, bar, element } of items) { const r = this.rects[id]; element.classList.toggle("roofed", r.y + r.h <= roof); element.style.transform = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px)${bar.s === 1 ? "" : ` scale(${bar.s})`}`; }
    // Windows and pages side by side get what the bars leave free
    const slim = (id, bar) => (id === "tools" && bar.v ? { ...this.rects.tools, w: this.tools.offsetWidth * bar.s, x: this.rects.tools.x + (bar.a[0] === "r" ? this.rects.tools.w - this.tools.offsetWidth * bar.s : 0) } : this.rects[id]), counted = items.filter(({ id, bar }) => !bar.off && id !== "map").map(({ id, bar }) => slim(id, bar)), before = String(this.insets);
    const list = this.questions.width, sides = insets([...counted, ...(this.panel.hidden ? [] : blocked.slice(0, 1))], { w: area.w - list, h: area.h });
    this.insets = [sides[0], sides[1] + list, sides[2], sides[3]];
    const [left, right, above, below] = this.insets;
    root.style.setProperty("--below", `${Math.max(above, roof) + 8}px`);
    Object.assign(this.area.style, this.panes.length > 1 ? { paddingLeft: `${left}px`, paddingRight: `${right}px`, paddingBottom: `${below}px` } : { padding: "" });
    if (before !== String(this.insets) || !was) {
      if (this.editor?.doc) this.editor.view = this.editor.limited(this.editor.view); // no gap above the page
      this.editor?.soon(); if (this.panes.length > 1) this.panes.forEach((p) => p.editor.resize()); }
    this.editor?.tellPen();
  }

  /**
   * The tools at the top have two rows, and the upper one is short: the name of the note and the menu
   * stand beside it, not above. If the name is long, the tools move over a little.
   */
  besideName(items, area) {
    const [bar, title, menu] = ["tools", "title", "actions"].map((id) => items.find((i) => i.id === id)), { tools, options } = this;
    tools.style.transform = "";
    if (!bar || bar.bar.v || bar.bar.a !== "ct" || bar.bar.x || options.hidden || options.parentNode !== this.top) return;
    const { s } = bar.bar, own = tools.offsetWidth * s, upper = (tools.offsetTop + tools.offsetHeight) * s, left = (bar.w - own) / 2, at = (area.w - bar.w) / 2 + left;
    const from = title?.bar.a === "lt" && !title.bar.v ? title.w + 14 : 0, to = area.w - (menu?.bar.a === "rt" && !menu.bar.v ? menu.w + 14 : 0), by = Math.max(0, Math.min(from - at, to - own - at, left));
    if (by) tools.style.transform = `translateX(${Math.round(by / s)}px)`;
    // Names are a little higher than the upper row, but nothing is drawn there
    bar.rows = [{ x: left + by, y: 0, w: own, h: upper }, { x: 0, y: Math.max(upper, title?.bar.a === "lt" ? title.h : 0, menu?.bar.a === "rt" ? menu.h : 0) + 1, w: bar.w, h: 8 }];
  }

  design() {
    this.setCalm(false);
    this.panel.hidden = true;
    design(this);
  }


  gestures() {
    const row = (what, does) => h("tr", {}, h("td", {}, what), h("td", {}, does));
    dialog("Gestures", h("div", { class: "results" }, h("table", {},
      row("Tap with two fingers", "Undo"), row("Tap with three fingers", "Redo"), row("Hold the pen still at the end of a line", "Clean line, circle, rectangle or triangle"), row("Scribble over writing", "Delete it"),
      row("Button on the pen", "Lasso while it is pressed"), row("Other end of the pen", "Eraser"), row("Tap the active tool again", "Hide or show its options"), row("Tap a cover", "Look below it"),
      row("Tap twice on an empty place", settings.quick ? "Menu with photo, file, paste, pen wheel and more" : "Whole page or whiteboard"), row("Touch and hold a card, page or favorite pen", "More options"), row("Tap the triangle of a fold", "Open or close it"), row("Turn the ruler with two fingers", "It jumps to every 15 degrees"), row("Tap the name of a box, or a gap", "Its kind and content, or the sound of what you missed"), row("Tap the page number or zoom", "Zoom menu"))), [["Close", true]], "wide");
  }

  // Links -----------------------------------------------------------------------------------------

  linkMenu(items) {
    const set = (link) => this.doc.replace(new Map(items.map((i) => [i.id, { ...i, link }])));
    menu(this.selectionBar, [
      { icon: "notebook", label: "To a Document...", action: async () => { const meta = await this.app.chooseDocument("Link to", (d) => d.id !== this.doc.meta.id); if (meta) { set({ doc: meta.id }); toast(`Linked. Tap it with a finger to open "${meta.title}".`); } } },
      !this.doc.isBoard && { icon: "pages", label: "To a Page Here...", action: async () => { const n = Number(await askText(`Page (1 to ${this.doc.pages.length})`, "", { inputMode: "numeric" })), page = this.doc.pages[n - 1]; if (page) set({ page: page.id }); } },
      { icon: "link", label: "To a Web Page...", action: async () => { const address = await askText("Web address", "https://"); if (address && address !== "https://") set({ web: /^https?:/i.test(address) ? address : `https://${address}` }); } },
      items.some((i) => i.link) && { icon: "close", label: "Remove Link", action: () => set(undefined) },
    ]);
  }

  async follow({ doc: id, page, web, box }) {
    const { editor, doc } = this;
    if (web) return openWeb(web);
    if (page && box && doc.pages.some((p) => p.id === page)) return this.goTo({ page, box });
    if (page) return editor.goToPage(doc.pages.findIndex((p) => p.id === page));
    const target = await this.app.load(id);
    if (!target) return toast("This document was deleted.");
    this.active.stack.push({ id: doc.meta.id, view: { ...editor.view } });
    this.open(target);
  }

  // Tables, graphs and elements ----------------------------------------------------------------------

  async insertTable() {
    const size = { r: 4, k: 3 };
    const ok = await dialog("Table", h("div", {}, slider("Rows", size.r, 1, 20, 1, (n) => { size.r = n; }), slider("Columns", size.k, 1, 12, 1, (n) => { size.k = n; })), [["Cancel", null], ["Insert", true]]);
    if (ok) this.editor.insert([{ id: uid(), t: "shape", s: "table", ...size, c: settings.shape.c, w0: 1.2, f: null, x: 0, y: 0, w: Math.min(540, size.k * 110), h: size.r * 34 }]);
  }

  async editGraph(item = null) {
    const plot = item || { f: ["x^2"], x0: -5, x1: 5 };
    const lines = h("textarea", { rows: 3, value: plot.f.join("\n"), spellcheck: false, "aria-label": "Functions" }), problem = h("p", { class: "info" }, "One function in each line, such as x^2 - 1 or 2sin(x).");
    const number = (label, value) => h("input", { type: "text", inputMode: "decimal", value: value ?? "", placeholder: "auto", "aria-label": label });
    const [x0, x1, y0, y1] = [number("x from", plot.x0), number("x to", plot.x1), number("y from", plot.y0), number("y to", plot.y1)];
    const value = (field) => (field.value.trim() === "" ? undefined : Number(field.value.replace(",", ".")));
    for (;;) {
      const ok = await dialog("Graph", h("div", { class: "graph" }, lines, problem, h("div", { class: "row" }, "x from", x0, "to", x1), h("div", { class: "row" }, "y from", y0, "to", y1)), [["Cancel", null], [item ? "Change" : "Insert", true]]);
      if (!ok) return;
      const f = lines.value.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5), range = { x0: value(x0) ?? -5, x1: value(x1) ?? 5, y0: value(y0), y1: value(y1) };
      try {
        if (!f.length) throw new Error("Please enter a function.");
        f.forEach((text) => parseFormula(text));
        if (!(range.x1 > range.x0) || ((range.y0 === undefined) !== (range.y1 === undefined)) || (range.y0 !== undefined && !(range.y1 > range.y0))) throw new Error("The second number of a range has to be larger.");
        const next = { ...(item || { id: uid(), t: "plot", x: 0, y: 0, w: 420, h: 300 }), f, ...range };
        if (item) this.doc.replace(new Map([[item.id, next]]));
        else this.editor.insert([next]);
        return;
      } catch (error) {
        problem.textContent = error.message;
        problem.className = "problem";
      }
    }
  }

  async elements(anchor) {
    const list = await loadElements();
    popover(anchor, (close) => {
      if (!list.length) return h("p", { class: "info pad" }, "Nothing here yet. Select something and choose \"Save as Element\".");
      return h("div", { class: "elements" }, list.map((element) => {
        const scale = Math.min(220 / element.w, 150 / element.h, 4), canvas = h("canvas", { width: 240, height: 170 }), ctx = canvas.getContext("2d");
        ctx.setTransform(scale, 0, 0, scale, (240 - element.w * scale) / 2, (170 - element.h * scale) / 2);
        for (const item of element.items) drawItem(ctx, item, { pixels: scale, dark: settings.theme === "dark" });
        const card = button(canvas, () => { close(); this.editor.insert(element.items); this.showTools(); }, {
          "aria-label": "Insert Element", oncontextmenu: (e) => { e.preventDefault(); menu(card, [{ icon: "trash", label: "Delete", danger: true, action: async () => { await saveElements(list.filter((o) => o !== element)); close(); } }]); },
        });
        return card;
      }));
    });
  }

  /** Hide everything but the page. */
  setCalm(on) {
    this.root.classList.toggle("calm", on);
    if (this.editor && this.doc) this.showTools();
  }

  // What was recognised ---------------------------------------------------------------------------

  /** After a short pause in writing, show how the line is read. */
  guideSoon(editor, item) {
    clearTimeout(this.guideTimer);
    if (!settings.preview || !canRecognize() || item.t !== "pen") return;
    this.guideTimer = setTimeout(async () => {
      const { doc } = editor, strokes = () => (doc ? lineWith(doc.itemsOn(item.p).filter((i) => i.t === "pen"), item.id) : []);
      const line = strokes();
      if (!line.length || editor.action || !(await this.languageThere())) return;
      const read = await readOne(doc, item.p, line).catch(() => null);
      if (read?.text && editor.doc === doc && strokes().length === line.length) this.showGuide(editor, item.p, line, read);
    }, 550);
  }

  /** Never downloads anything by itself; offers it once. */
  async languageThere() {
    if (this.known === settings.language) return true;
    const there = (await languageReady(settings.language).catch(() => "no")) === "yes";
    if (there) this.known = settings.language;
    else if (settings.offered !== settings.language) {
      settings.offered = settings.language;
      toast("See your handwriting as text while you write?", { label: "Turn On (20 MB)", action: () => prepareLanguage(toast).then(() => toast("Handwriting recognition is ready."), (error) => this.app.failed("The download did not work", error)) });
    }
    return there;
  }

  showGuide(editor, page, strokes, read) {
    const { doc } = editor, size = Math.max(13, Math.min(19, read.box.h * editor.view.scale * 0.32));
    const choose = (text) => { const next = correct(doc, page, read, text); doc.changed({ painted: editor }); this.showGuide(editor, page, strokes, next); };
    const text = button(read.text, (e) => menu(e.currentTarget, [
      ...read.others.slice(0, 5).map((other) => ({ label: other, action: () => choose(other) })), read.others.length > 0 && "-",
      { icon: "pen", label: "Write It Differently...", action: async () => { const next = await askText("What does it say?", read.text); if (next) choose(next); } },
    ]), { class: "reading", "aria-label": "Recognized text", style: { fontSize: `${size}px` } });
    const more = iconButton("more", "Line Options", (e) => menu(e.currentTarget, [
      { icon: "text", label: "Convert", action: () => this.convert(strokes, editor) },
      { icon: "all", label: "Copy as Text", action: () => { copyText(read.text); toast("Text copied."); } },
      { icon: "lasso", label: "Select Line", action: () => { editor.showGuide(null); editor.setTool("lasso"); editor.select(strokes.map((s) => s.id)); this.showTools(); } },
      { icon: "room", label: "Make Room Below", action: () => this.roomBelow(editor, page, read.box) },
      "-", { icon: "close", label: "Turn Off Preview", action: () => { settings.preview = false; editor.showGuide(null); toast("Turn it on again in the settings."); } },
    ]));
    editor.showGuide({ element: h("div", { class: "guide" }, text, more), box: read.box, page, ids: new Set(strokes.map((s) => s.id)) });
  }

  roomBelow(editor, page, box) {
    const below = editor.below(page, box.y + box.h * 0.9);
    if (below.length) editor.doc.replace(new Map(below.map((i) => [i.id, moved(i, 0, 48)])));
  }

  /** Tapping twice on writing makes text of its line. */
  convertLine(editor, stroke) {
    if (!canRecognize()) return false;
    this.convert(lineWith(editor.doc.itemsOn(stroke.p).filter((i) => i.t === "pen"), stroke.id), editor);
    return true;
  }

  // Toolbars ---------------------------------------------------------------------------------

  showTools() {
    if (!this.doc) return;
    const { doc } = this, parent = this.app.parentTitle();
    const paper = this.app.paperOf(doc), isPaper = paper === doc;
    if (doc.isBoard && !isPaper && this.editor.tool === "snip") this.editor.setTool("pen"); // snippets are cut out of pages
    const { tool } = this.editor;
    this.undoButton = iconButton("undo", "Undo", () => this.doc?.undo(), { disabled: !doc.undoStack.length });
    this.redoButton = iconButton("redo", "Redo", () => this.doc?.redo(), { disabled: !doc.redoStack.length });
    this.left.replaceChildren(...[
      iconButton(parent ? "back" : "home", parent ? `Back to ${parent}` : "Back", () => this.app.back()), !doc.isBoard && iconButton("side", "Pages", () => this.togglePages(), { class: this.panel.hidden ? "" : "on" }),
      this.names(doc, paper && !isPaper), ...this.stepButtons(paper), iconButton("search", "Find", (e) => this.find(e.currentTarget)),
    ].filter(Boolean));
    this.right.replaceChildren(...[
      paper && !isPaper && iconButton("check", doc.meta.state === "done" ? "Question Is Done" : "Mark as Done", () => this.app.setState(doc.meta.id, doc.meta.state === "done" ? "" : "done"), { class: doc.meta.state === "done" ? "on finished" : "", "aria-pressed": String(doc.meta.state === "done") }),
      !doc.isBoard && doc.pages.length > 1 && iconButton(doc.columns > 1 ? "single1" : "columns", doc.columns > 1 ? "One Page Wide" : "Pages Side by Side", () => this.setColumns(doc.columns > 1 ? 1 : 2)),
      iconButton("share", "Share", (e) => this.shareMenu(e.currentTarget)), iconButton("eye", "Hide Tools", () => this.setCalm(true)), iconButton("more", "More", (e) => this.moreMenu(e.currentTarget)),
    ].filter(Boolean));
    this.tools.replaceChildren(this.undoButton, this.redoButton, h("i", { class: "bar-line" }), ...orderedTools().filter(([name]) => (!settings.hiddenTools.includes(name) || name === tool) && !(doc.isBoard && !isPaper && name === "snip")).map(([name, label]) => iconButton(name, label, () => this.choose(name), {
      class: tool === name ? "on" : "", "aria-pressed": String(tool === name), "data-tool": name,
      ...(["pen", "marker", "tape"].includes(name) ? { style: { "--ink": shown(settings[name].c, { dark: settings.theme !== "light" }) } } : {}),
    })), iconButton("plus", "Insert", (e) => this.insertMenu(e.currentTarget)), iconButton("bolt", "Note Helpers", (e) => this.flow.menu(e.currentTarget)), h("i", { class: "bar-line" }), iconButton(settings.options ? "up" : "down", settings.options ? "Hide Options" : "Show Options", () => { settings.options = !settings.options; }));
    const gadget = (id, picture, label, action) => iconButton(picture, label, () => { action(); this.showTools(); }, { class: isOpen(id) ? "on" : "", "aria-pressed": String(isOpen(id)), "data-window": id });
    this.gadgets.replaceChildren(gadget("figures", "book", "Catalogue", () => this.openFigures()), gadget("calculator", "calc", "Calculator", () => this.openCalculator()), iconButton("graph", "Graph", () => this.editGraph()), iconButton("element", "My Elements", (e) => this.elements(e.currentTarget)),
      iconButton(this.panes.length > 1 ? "single" : "split", this.panes.length > 1 ? "Close Other Side" : "Side by Side", () => this.split()));
    this.showOptions();
    this.zoom?.sync();
    this.pins.show();
    this.flow.showBar();
    this.showOwn();
    this.showParts();
    this.questions.show();
    this.showDock();
    this.showRail();
    this.showMap();
    this.measured = {};
    this.root.style.setProperty("--below", `${this.reach + 8}px`);
    this.arrange();
    this.makeRoom();
    this.measured = {};
    this.editor.tellPen();
  }

  /** The name of the note, and beside it the notes that belong to it. */
  names(doc, alone) {
    const name = button(doc.meta.title, (e) => this.titleMenu(e.currentTarget), { class: "name", title: "Name and recent notes" });
    if (alone) return name;
    const wide = this.root.clientWidth || innerWidth, free = this.layout ? 360 : wide > 1180 ? wide - (this.toolsWide || 680) - 150 : wide - 230;
    return tabStrip(this.app, doc, { name, show: () => this.doc && this.showToolsSoon(), side: (id) => this.openSide(id), room: Math.max(2, Math.floor((free - 90) / 110)) });
  }

  showToolsSoon() {
    this.toolsSoon ??= requestAnimationFrame(() => { this.toolsSoon = null; if (!this.root.hidden) this.showTools(); });
  }

  /** The tools are in the middle, unless the names need that place. */
  makeRoom() {
    const { tools, left, right, root } = this, wide = root.clientWidth, own = tools.offsetWidth, middle = (wide - own) / 2;
    this.toolsWide = own;
    const by = this.layout || wide <= 1180 ? 0 : Math.max(0, Math.min(left.offsetLeft + left.offsetWidth + 8 - middle, middle - right.offsetWidth - 14));
    tools.style.transform = by ? `translateX(${Math.round(by)}px)` : "";
  }

  setColumns(count) {
    const { doc, editor } = this, page = editor.currentPage;
    doc.columns = count;
    doc.arrange();
    doc.changed({ painted: editor });
    editor.fit();
    editor.redraw();
    editor.goToPage(page);
    this.showTools();
  }

  openCalculator() {
    const insert = (text) => { this.editor.insert([this.plainText(text)]); this.showTools(); };
    toggleWindow("calculator", "Calculator", { w: 392, h: 790, least: [230, 250], right: true }, pocket(insert, { circuit: calculator(insert, "normal"), bits: calculator(insert, "bits") }), this.stage);
  }

  plainText(text) {
    const item = { id: uid(), t: "text", x: 0, y: 0, w: 320, h: 0, text, size: settings.text.size, c: BLACK };
    return { ...item, h: textHeight(item) };
  }

  openFigures(start = null) {
    const { clientWidth: w, clientHeight: height } = this.stage;
    toggleWindow("figures", "Catalogue", { w: Math.min(800, w - 40), h: Math.min(height > w ? 920 : 660, height - 130), least: [320, 300], x: this.partsShown && !settings.partsRight ? this.partsLeft + 158 : 16 }, catalogueBody(this, typeof start === "string" ? start : null), this.stage);
  }

  /** Course material comes beside the note, at the right page. */
  async openMaterial(id, page = null) {
    const { main } = this, own = main.editor.doc.meta.id, meta = await store.doc(id);
    if (!meta) return toast("This file is not there any more.");
    if (id === own) { closeWindow("figures"); if (page !== null) main.editor.goToPage(page); return; }
    if (meta.kind === "board") return this.app.switchTo(id);
    settings.sides = Object.fromEntries([...Object.entries(settings.sides).filter(([key]) => key !== own), [own, { id, open: true }]].slice(-60));
    settings.lastSide = id;
    closeWindow("figures");
    if (this.panes.find((p) => p.side)?.editor.doc.meta.id !== id) await this.openSide(id);
    const side = this.panes.find((p) => p.side);
    if (side && page) side.editor.goToPage(page);
    this.showTools();
  }

  /** Pages or snippets of course material for this note. */
  async materialPieces(id) {
    const doc = await this.app.load(id);
    if (!doc) return;
    if (doc.isBoard) return this.takeBoard(doc);
    await this.take([{ title: doc.meta.title, doc }]);
  }

  /** Things from the catalogue come to a free place on the page. */
  placeItems(items) {
    this.editor.insert(items);
    this.showTools();
  }

  /** Notes may be longer than a page: then they go on in the next column, or on new pages. */
  placeNotes(items) {
    const { doc, editor } = this, box = items.reduce((b, i) => union(b, boundsOf(i)), null), shift = (list, dx, dy, p) => list.map((i) => ({ ...moved(i, dx, dy), id: uid(), ...(p ? { p } : {}) }));
    if (doc.isBoard) {
      const parts = box.h > 1800 ? split(items, 1500) : [items];
      return this.placeItems(parts.flatMap((part, i) => shift(part, i * (box.w + 80), items[0].y - part[0].y)));
    }
    const at = doc.pages[editor.currentPage], k = Math.min(1, (at.w - 80) / box.w), tall = (at.h - 80) / k;
    if (box.h <= tall) return this.placeItems(items);
    const parts = split(items, tall), empty = !doc.itemsOn(at.id).length && !at.pdf, fresh = parts.slice(empty ? 1 : 0).map(() => newPage(at.pdf ? "blank" : at.paper, at)), pages = [...(empty ? [at] : []), ...fresh], index = editor.currentPage + 1;
    const put = parts.flatMap((part, i) => shift(k < 1 ? part.map((item) => scaled(item, box.x, part[0].y, k, k)) : part, 40 - box.x, 40 - part[0].y, pages[i].id));
    doc.apply({ pages: [...doc.pages.slice(0, index), ...fresh, ...doc.pages.slice(index)], items: [...doc.items, ...put] });
    editor.goToPage(doc.pages.findIndex((p) => p.id === pages[0].id));
    toast(`${pages.length} pages of notes.`);
    this.showTools();
  }

  /** A ready circuit; `run` tries it out at once. */
  async placeReady(id, run = false) {
    const { build } = await import("./catalog/ready.js");
    this.placeItems(build(id, settings.shape.c));
    if (!run) return;
    closeWindow("figures");
    if (isOpen("tryout")) closeWindow("tryout");
    const ids = new Set(this.editor.selected().map((i) => i.id));
    this.openTryout();
    this.lookAtCircuit(ids);
  }

  /** The circuit comes beside the window, as large as it fits. */
  lookAtCircuit(ids) {
    const { editor, doc } = this, items = doc.items.filter((i) => ids.has(i.id));
    editor.select([]);
    if (!items.length) return;
    const box = items.map((i) => doc.worldBounds(i)).reduce((a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; }), window_ = this.stage.querySelector(".window[aria-label='Try the Circuit']"), right = window_ && window_.offsetWidth < editor.width * 0.6 ? window_.offsetWidth + 24 : 0;
    const width = editor.width - right - 90, height = editor.height - editor.top - 90, scale = Math.min(1.6, width / (box.w + 60), height / (box.h + 40));
    editor.glide({ scale, x: 45 + width / 2 - (box.x + box.w / 2) * scale, y: editor.top + 20 + height / 2 - (box.y + box.h / 2) * scale }, 260);
  }

  openTryout() {
    toggleWindow("tryout", "Try the Circuit", { w: 390, h: Math.min(640, this.stage.clientHeight - 130), least: [280, 240], right: true }, (body) => this.tryout.start(body), this.stage);
    this.showTools();
  }

  /** A formula in LaTeX: a new one, or one that is changed. */
  async editFormula(item = null) {
    const { editor } = this, tex = await askFormula(item?.tex || "");
    if (!tex) return;
    try {
      const made = await formulaItem(tex, { size: 22, color: item?.c || settings.shape.c });
      if (!item) return this.placeItems([made]);
      const k = (item.h / item.own.h) || 1;
      editor.doc.replace(new Map([[item.id, { ...item, tex, own: made.own, w: made.own.w * k, h: made.own.h * k }]]));
      editor.select([item.id]);
    } catch (error) { toast(error.message); }
  }

  /** The chosen figure follows the pen until another tool is taken. */
  useFigure(id) {
    settings.recentFigures = [id, ...settings.recentFigures.filter((o) => o !== id)].slice(0, 24);
    this.editor.stamp = newFigure(id, settings.shape.c);
    this.editor.setTool("stamp");
    this.showTools();
  }

  /** Touching the active tool again hides or shows its options. */
  choose(tool) {
    if (this.editor.typing) {
      this.editor.finishText();
      if (this.editor.tool === tool) return;
    }
    if (this.editor.tool === tool) settings.options = !settings.options;
    else {
      if (tool === "snip" && this.doc.isBoard && this.doc.meta.kind !== "exam") return this.insertPdf();
      this.editor.setTool(tool);
      settings.options = true;
      this.showTools();
    }
  }

  /** Rename, or jump to what was used lately. */
  async titleMenu(anchor) {
    const own = new Set(this.panes.map((p) => p.editor.doc.meta.id)), recent = (await store.docs()).filter((d) => !d.deleted && !d.exam && !own.has(d.id)).sort((a, b) => b.modified - a.modified).slice(0, 6);
    menu(anchor, [
      { icon: "pen", label: "Rename...", action: () => this.rename() }, { icon: "star", label: this.doc.meta.fav ? "Remove from Favorites" : "Add to Favorites", action: () => this.app.updateMeta(this.doc.meta.id, { fav: !this.doc.meta.fav }) },
      groupOf(this.doc.meta.id).length > 1 && { icon: "close", label: "Take Out of This Group", action: () => { leave(this.doc.meta.id); this.showTools(); } },
      recent.length > 0 && "-", ...recent.map((d) => ({ icon: d.kind, label: d.title, action: () => this.app.switchTo(d.id) })),
    ].filter(Boolean));
  }

  async rename() {
    const title = await askText("Rename", this.doc.meta.title);
    if (!title) return;
    this.doc.meta.title = title;
    this.doc.meta.unnamed = false;
    this.doc.changed({ painted: this.editor });
    this.show();
  }

  showOptions() {
    const tool = this.editor.typing ? "text" : this.editor.tool, dark = settings.darkPages;
    const set = (key, values) => { settings[key] = { ...settings[key], ...values }; };
    const colors = (key, list, use = (c) => set(key, { c })) => colorDots(list, settings[key].c, use, (c) => shown(c, { dark }));
    const widths = (key, list) => h("div", { class: "widths" }, list.map((w) => button(h("i", { style: { height: `${Math.max(2, Math.min(18, key === "tape" ? w * 0.42 : w * 1.6))}px` } }), () => set(key, { w }), {
      class: settings[key].w === w ? "on" : "", "aria-label": `Width ${w}`, "aria-pressed": String(settings[key].w === w),
    })), key !== "pen" && button("...", (e) => popover(e.currentTarget, () => slider("Width", settings[key].w, 0.5, { marker: 40, tape: 80 }[key] || 14, 0.5, (w) => set(key, { w }))), { "aria-label": "Other width" }));
    const toggle = (label, on, action) => button(label, action, { class: on ? "chip on" : "chip", "aria-pressed": String(Boolean(on)) });
    const line = () => h("hr");
    const style = (values) => { set("text", values); this.editor.styleText(values); };
    const build = {
      wire: () => this.partsBar(null),
      stamp: () => this.partsBar(this.editor.stamp),
      pen: () => [iconButton("penset", "Saved Pens", (e) => this.savedPens(e.currentTarget)), segments(Object.entries(PENS).filter(([k], i) => i < 4 || k === settings.pen.k).map(([k, label]) => [k, label.split(" ")[0]]), settings.pen.k, (k) => set("pen", { k })),
        iconButton("down", "More Pens", (e) => this.morePens(e.currentTarget)), iconButton("sliders", "Pen Options", (e) => this.penOptions(e.currentTarget)), line(), widths("pen", [1, 2, 3.5, 6]), line(), colors("pen", INK)],
      marker: () => [widths("marker", [8, 16, 26]), line(), colors("marker", MARKERS), line(), toggle("Straight", settings.marker.straight, () => set("marker", { straight: !settings.marker.straight })), toggle("Round Tip", settings.marker.tip === "round", () => set("marker", { tip: settings.marker.tip === "round" ? "flat" : "round" }))],
      eraser: () => [segments([["stroke", "Whole Strokes"], ["part", "Precise"]], settings.eraser.mode, (mode) => set("eraser", { mode })), line(),
        segments([[1, "S"], [2, "M"], [3, "L"]], settings.eraser.size, (size) => set("eraser", { size })), line(),
        toggle("Only Marker", settings.eraser.markers, () => set("eraser", { markers: !settings.eraser.markers })), toggle("Back to Pen", settings.eraser.back, () => set("eraser", { back: !settings.eraser.back })), button("Clear All", () => this.clear(), { class: "chip danger" })],
      lasso: () => [h("span", { class: "hint" }, "Draw around things, or tap one."), segments([["free", "Lasso"], ["box", "Rectangle"]], settings.lasso, (kind) => { settings.lasso = kind; }), line(), toggle("Add More", this.editor.adding, () => { this.editor.adding = !this.editor.adding; this.showOptions(); }), button("Select All", () => this.selectAll(), { class: "chip" }),
        clipboard.length > 0 && button("Paste", () => this.editor.insert(clipboard), { class: "chip" })],
      shape: () => [h("div", { class: "row tight" }, Object.entries(SHAPES).map(([s, label]) => iconButton(s, label, () => set("shape", { s }), { class: settings.shape.s === s ? "on" : "", "aria-pressed": String(settings.shape.s === s) })), iconButton(MORE_SHAPES[settings.shape.s] ? settings.shape.s : "down", MORE_SHAPES[settings.shape.s] ? `${MORE_SHAPES[settings.shape.s]}, More Shapes` : "More Shapes", (e) => menu(e.currentTarget, Object.entries(MORE_SHAPES).map(([s, label]) => ({ icon: s, label, action: () => set("shape", { s }) }))), { class: MORE_SHAPES[settings.shape.s] ? "on" : "" })), line(), widths("shape", [1, 2, 4]), line(), colors("shape", INK.slice(0, 6)), line(),
        h("div", { class: "pair" }, toggle("Fill", settings.shape.fill, () => set("shape", { fill: !settings.shape.fill })), toggle("Dashed", settings.shape.d, () => set("shape", { d: !settings.shape.d })))],
      text: () => [iconButton("box", "Checklist", () => this.editor.toggleLineStart(OPEN), { disabled: !this.editor.typing }), iconButton("dot", "List", () => this.editor.toggleLineStart("\u2022 "), { disabled: !this.editor.typing }), line(),
        segments([[13, "Small"], [16, "Normal"], [24, "Title"]], settings.text.size, (size) => style({ size })), toggle("Bold", settings.text.b, () => style({ b: !settings.text.b })), line(), colors("text", INK.slice(0, 6), (c) => style({ c }))],
      note: () => [colorDots(NOTES, settings.note, (c) => { settings.note = c; }, (c) => c)],
      tape: () => [segments([[false, "Pen"], [true, "Box"]], settings.tape.box, (box) => set("tape", { box })), line(), !settings.tape.box && widths("tape", [16, 26, 40]), !settings.tape.box && line(), colors("tape", COVERS), line(),
        ...this.coverButtons()],
      snip: () => this.doc.meta.kind === "exam" ? this.paperOptions() : [h("span", { class: "hint" }, "Drag over the part that you want to use somewhere else.")],
      room: () => [h("span", { class: "hint" }, "Drag down to make room, or up to close a gap.")],
      laser: () => [h("span", { class: "hint" }, "Point at things. The line fades away.")],
      mark: () => [h("span", { class: "hint" }, "Tap beside a line."), segments(MARKS.map(([k, n, s]) => [k, `${s} ${n}`]), settings.mark, (k) => { settings.mark = k; this.showOptions(); }), line(), button("All Marks", () => this.marks.window.open(), { class: "chip" })],
      hand: () => [button(this.doc.isBoard ? "Show Everything" : "Fit Width", () => this.editor.glide(this.editor.zoomedOut()), { class: "chip" }), button("100%", () => { const e = this.editor; e.zoomAt(1, e.width / 2, e.height / 2); e.redraw(); }, { class: "chip" })],
    }[tool];
    this.options.dataset.tool = tool;
    this.options.hidden = !settings.options && !this.editor.typing;
    this.options.replaceChildren(...build().filter(Boolean));
    this.measured = {};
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
      { icon: "board", label: "Whiteboard or notes from my library...", action: () => this.insertFromLibrary() },
      "-",
      { icon: "image", label: "Picture...", action: async () => this.insertFiles(await pickFiles("image/*")) },
      { icon: "camera", label: "Take a photo...", action: async () => this.insertFiles(await pickFiles("image/*", false, true)) },
      { icon: "import", label: "Nebo file or SVG...", action: async () => this.insertFiles(await pickFiles("*/*")) },
      "-",
      { icon: "graph", label: "Graph of a function...", action: () => this.editGraph() },
      { icon: "table", label: "Table...", action: () => this.insertTable() },
      { icon: "formula", label: "Formula (LaTeX)...", action: () => this.editFormula() },
      { icon: "book", label: "From the catalogue...", action: () => isOpen("figures") || (this.openFigures(), this.showTools()) },
      board && { icon: "text", label: "Section title...", action: async () => { const text = await askText("Title"); if (text) this.editor.insert([{ id: uid(), t: "title", text, size: 30, c: BLACK, x: 0, y: 0, w: 400, h: 44 }]); } },
      { icon: "element", label: "My elements...", action: () => this.elements(anchor) },
      canRecord() && !this.recorder.active && { icon: "mic", label: "Record sound", action: () => this.record() },
      !board && "-",
      !board && { icon: "plus", label: "Page below this one", action: () => { const i = this.editor.currentPage; this.doc.addPage(this.doc.pages[i].id); this.editor.goToPage(i + 1); } },
      clipboard.length > 0 && "-",
      clipboard.length > 0 && { icon: "all", label: "Paste", action: () => this.editor.insert(clipboard) },
    ]);
  }

  /** All ink of a Nebo file goes to this board or page as one group. */
  async insertNebo(file) {
    try {
      const [entry] = openNebo(new Uint8Array(await file.arrayBuffer()), file.name.replace(/\.nebo\w*$/i, "")), { content, report } = await contentOf(entry.read(), "board", { uid, black: BLACK, picture: importImage });
      if (!content.items.length) throw new Error(report.problems[0] || "nothing in it");
      this.editor.insert(content.items);
      toast(report.unread ? `${report.lines} lines inserted. ${report.unread} parts could not be read.` : `${report.lines} lines inserted.`);
    } catch (error) { toast(`"${file.name}" could not be read: ${error.message}`); }
  }

  async insertPdf() {
    const files = await pickFiles("application/pdf");
    if (files.length) await this.insertFiles(files);
  }

  /** Text from another app, as typed text. */
  insertText(text) {
    const item = { id: uid(), t: "text", text: text.trim().slice(0, 20000), size: settings.text.size, c: settings.text.c, x: 0, y: 0, w: text.length > 40 ? 460 : 260, h: 24 };
    if (item.text) this.editor.insert([{ ...item, h: textHeight(item) }]);
  }

  /** Files from the tablet: pictures go in directly, for PDFs one chooses what to take. */
  async insertFiles(files) {
    for (const file of files.filter((f) => /\.svg$/i.test(f.name) || /svg/.test(f.type))) {
      try { const items = await this.app.readSvgFile(file); if (items) this.editor.insert(items); else toast(`There are no lines in "${file.name}".`); } catch { toast(`"${file.name}" could not be read.`); }
    }
    for (const file of files.filter((f) => /\.nebo\w*$/i.test(f.name))) await this.insertNebo(file);
    files = files.filter((f) => !/\.(svg|nebo\w*)$/i.test(f.name) && !/svg/.test(f.type));
    const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name)), pictures = files.filter((f) => f.type.startsWith("image/"));
    const items = [], unknown = files.filter((f) => !pdfs.includes(f) && !pictures.includes(f));
    if (unknown.length) toast(`"${unknown[0].name}" cannot be shown on a page. Save it as a PDF first.`);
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

  /** Another whiteboard, or the part of it that was chosen. */
  async takeBoard(doc) {
    const { editor } = this, into = editor.doc;
    if (!doc.items.length) return toast("This whiteboard is empty.");
    await this.app.loadLinks(doc);
    const result = await pickFromBoard(doc, into.meta.title, (id, ready) => this.app.linked(id, ready));
    if (!result || editor.doc !== into) return;
    if (result.card) { editor.insert([{ id: uid(), t: "pdf", doc: doc.meta.id, page: 0, x: 0, y: 0, w: 420, h: 280 + HEADER }]); return this.showTools(); }
    const items = result.items.map(({ lock, ...i }) => i), all = into.isBoard && result.where === "beside" ? into.extent() : null;
    if (all) {
      // To the right of everything, in one step that can be undone
      const box = boxOf(items), added = items.map((i) => { const { g, ...rest } = moved(i, all.x + all.w + 60 - box.x, all.y - box.y); return { ...rest, id: uid() }; });
      into.add(added);
      editor.setTool("lasso");
      editor.select(added.map((i) => i.id));
      editor.glide(editor.viewFor(editor.selectionBox(), 60, 1.2));
    } else editor.insert(items);
    this.showTools();
  }

  /** What was deleted on this whiteboard, piece by piece. */
  openRemoved() {
    toggleWindow("removed", "Removed Pieces", { w: 236, h: 470, least: [190, 180], right: true }, removedList(() => this.doc, () => this.editor?.env, removedPieces), this.stage);
  }

  async insertFromLibrary() {
    const own = this.doc.meta.id, meta = await this.app.chooseDocument("Take from my library", (d) => d.id !== own);
    if (!meta) return;
    const doc = await this.app.load(meta.id);
    if (doc.isBoard) return this.takeBoard(doc);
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
    if (board && result.items.filter((i) => i.t === "clip" && !i.crop).length > 1) {
      // A name above a group of pages, readable from any distance
      const box = result.items.reduce((all, i) => union(all, boundsOf(i)), null);
      result.items.push({ id: uid(), t: "title", text: sources.map((s_) => s_.title).join(", ").slice(0, 80), size: 30, c: BLACK, x: box.x, y: box.y - 62, w: box.w, h: 44 });
    }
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
    if (editor.doc.meta.kind === "exam") {
      const cards = cardsOf(editor.doc), same = this.samePart && cards.find((c) => c.doc === this.lastPart);
      return this.app.addQuestion(editor.doc, [box], { same: same || null }).then((id) => { this.lastPart = id || this.lastPart; this.showTools(); }).catch((error) => this.app.failed("The question could not be cut out", error));
    }
    const { doc } = editor, page = doc.pages.find((p) => p.id === pageId), o = doc.origin(pageId), area = this.active.host.getBoundingClientRect();
    const [x, y] = editor.toScreen(o.x + box.x, o.y + box.y), s = editor.view.scale;
    const rect = new DOMRect(area.left + x, area.top + y, box.w * s, box.h * s);
    const cut = (notes) => cutOut(doc, page, box, { notes, source: doc.meta.id });
    menu({ getBoundingClientRect: () => rect }, [
      { icon: "snip", label: "Copy", action: async () => { clipboard = copied(await cut(true)); toast("Copied. Paste it with Insert."); } },
      page.pdf && { icon: "pdf", label: "Copy without my notes", action: async () => { clipboard = copied(await cut(false)); toast("Copied. Paste it with Insert."); } },
      page.pdf && { icon: "text", label: "Copy its text", action: async () => { const text = await pdfText({ ...page.pdf, crop: box }); if (text) copyText(text); toast(text ? "Text copied." : "There is no text here."); } },
      this.panes.length > 1 && { icon: "split", label: "Put into the note beside", action: async () => { const items = await cut(true), other = this.panes.find((p) => p.editor !== editor); this.activate(other); other.editor.insert(items); } },
      { icon: "pin", label: "Pin above the page", action: async () => this.pins.add(await cut(true), { page: page.id, at: box }) },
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
        this.flow.showBar();
        toast("Recording saved. Find it under More.");
      });
      this.flow.showBar();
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

  shareMenu(anchor) {
    menu(anchor, [
      { icon: "import", label: "Save as PDF...", action: () => this.exportPdf("save") },
      { icon: "pdf", label: "Share as PDF...", action: () => this.exportPdf("share") },
      { icon: "image", label: this.doc.isBoard ? "Share as Picture..." : "Share This Page as Picture...", action: () => this.exportPicture() },
      canRecognize() && { icon: "text", label: "Share as Text...", action: () => this.exportText() },
    ]);
  }

  moreMenu(anchor) {
    const { doc, editor } = this, page = doc.pages[editor.currentPage], pens = () => doc.itemsOn(page?.id).filter((i) => i.t === "pen");
    menu(anchor, [
      canRecognize() && { icon: "text", label: doc.isBoard ? "Handwriting to Text" : "Handwriting on This Page to Text", action: () => this.convert(pens()) },
      canRecognize() && { label: "Text Preview while Writing", checked: settings.preview, action: () => { settings.preview = !settings.preview; if (!settings.preview) editor.showGuide(null); } },
      { icon: this.panes.length > 1 ? "single" : "split", label: this.panes.length > 1 ? "Close Other Side" : "Side by Side...", action: () => this.split() },
      !doc.isBoard && { icon: "exam", label: "Make an Exam with Whiteboards", action: () => this.app.newExam({ title: doc.meta.title, doc }, doc.meta.folder) },
      !doc.isBoard && { icon: "exam", label: "Practice as Exam...", action: () => this.app.practiceExam({ title: doc.meta.title, doc }, doc.meta.folder) },
      doc.audio.length > 0 && { icon: "mic", label: "Recordings...", action: () => this.recordings(anchor) },
      "-",
      { icon: "undo", label: "Removed Pieces...", action: () => this.openRemoved() },
      { icon: "layout", label: "Design Layout...", action: () => this.design() },
      { icon: "tools", label: "Choose Tools...", action: () => this.chooseTools() },
      { icon: "hint", label: "Gestures...", action: () => this.gestures() },
      { label: "Show Hovering Pen", checked: settings.penCursor, action: () => { settings.penCursor = !settings.penCursor; } },
      { icon: "fit", label: "Hide Tools", action: () => this.setCalm(true) },
      { label: "Dark Mode", checked: settings.theme === "dark", action: () => { const dark = settings.theme !== "dark"; settings.theme = dark ? "dark" : "light"; settings.darkPages = dark; } },
      { label: "Dark Pages", checked: settings.darkPages, action: () => { settings.darkPages = !settings.darkPages; } },
      settings.darkPages && !settings.darkPdf && (doc.pages.some((p) => p.pdf) || doc.atlas.of("clip").size > 0) && { label: doc.isBoard ? "PDFs Here on Black" : "This PDF on Black", checked: [...doc.pages.map((p) => p.pdf), ...doc.atlas.of("clip")].some((r) => r?.night), action: () => {
        const now = [...doc.pages.map((p) => p.pdf), ...doc.atlas.of("clip")].some((r) => r?.night);
        doc.setNight(!now);
        this.app.changed(doc);
      } },
      settings.darkPages && { label: "All PDFs on Black", checked: settings.darkPdf, action: () => { settings.darkPdf = !settings.darkPdf; } },
      { label: "Bookmarks at the Side", checked: this.barOn("rail"), action: () => this.toggleBar("rail") },
      doc.isBoard && { icon: "dots", label: "Background...", action: () => menu(anchor, [...Object.entries(GROUNDS).map(([key, label]) => ({ label, checked: (doc.meta.ground ?? settings.ground) === key, action: async () => { await this.app.updateMeta(doc.meta.id, { ground: key }); editor.redraw(); } })), "-", { label: "Use for All Whiteboards", action: async () => { settings.ground = doc.meta.ground ?? settings.ground; for (const d of await store.docs()) if (d.ground) await this.app.updateMeta(d.id, { ground: undefined }); editor.redraw(); toast(`All whiteboards: ${GROUNDS[settings.ground]}.`); } }]) },
      doc.isBoard && { label: "Overview Map", checked: this.barOn("map"), action: () => this.toggleBar("map") },
      { label: "Favorite Pens at the Side", checked: this.barOn("dock"), action: () => this.toggleBar("dock") },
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
      // What is folded away is there in the PDF
      const open = allFolds(doc, true), whole = open.items === doc.items ? doc : new Doc(doc.meta, { ...doc.content, items: open.items, pages: open.pages });
      const bytes = await toPdf(whole, (id) => this.app.linked(id), (n, all) => all > 20 && n % 10 === 0 && toast(`Page ${n} of ${all}...`));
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

  async convert(strokes, editor = this.editor) {
    if (!strokes.length) return toast("There is no handwriting here.");
    const { doc } = editor;
    editor.showGuide(null);
    try {
      await prepareLanguage(toast);
      const made = await convertToText(doc, strokes);
      if (!made.length) return toast("The handwriting could not be read.");
      toast("Converted to text.", { label: "Undo", action: () => doc.undo() });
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

  // A PDF on the left ------------------------------------------------------------------------------

  /** The note that is written in, not the PDF beside it. */
  get main() {
    return this.panes.find((p) => !p.side) || this.active;
  }

  /** One button shows and hides the PDF. Every note remembers its own. */
  async toggleSide() {
    const side = this.panes.find((p) => p.side), own = this.main.editor.doc.meta.id, remember = (id, open) => { settings.sides = Object.fromEntries([...Object.entries(settings.sides).filter(([key]) => key !== own), [own, { id, open }]].slice(-60)); };
    if (side) {
      remember(side.editor.doc.meta.id, false);
      return this.closePane(side);
    }
    let id = settings.sides[own]?.id ?? this.main.editor.doc.meta.exam ?? settings.lastSide; // beside a question: its exam
    const meta = id && id !== own ? await store.doc(id) : null;
    if (!meta || meta.deleted) id = await this.chooseSide(own);
    if (!id) return;
    remember(id, true);
    settings.lastSide = id;
    await this.openSide(id);
  }

  async chooseSide(own) {
    const meta = await this.app.chooseDocument("Which PDF?", (d) => d.kind === "pdf" && d.id !== own, "From This Tablet...");
    if (meta !== "new") return meta?.id;
    const [file] = await pickFiles("application/pdf", false);
    return file ? (await this.app.importPdf(file, this.main.editor.doc.meta.folder))?.id : null;
  }

  async changeSide() {
    const own = this.main.editor.doc.meta.id, id = await this.chooseSide(own);
    if (!id) return;
    settings.sides = { ...settings.sides, [own]: { id, open: true } };
    settings.lastSide = id;
    const doc = await this.app.load(id), side = this.panes.find((p) => p.side);
    if (!doc || !side) return;
    side.editor.open(doc);
    side.editor.fillWidth();
    this.app.released();
    this.show();
  }

  async openSide(id) {
    const { main } = this, doc = await this.app.load(id);
    if (!doc || !main || !this.panes.includes(main) || main.editor.doc === doc) return;
    this.panes.filter((p) => p !== main).forEach((p) => this.closePane(p));
    this.root.style.setProperty("--side", `${settings.sideWidth}%`);
    const pane = this.addPane(doc, true);
    this.active = main;
    this.show();
    pane.editor.resize();
    const question = doc.meta.kind === "exam" && cardsOf(doc).find((c) => c.doc === main.editor.doc.meta.id);
    if (question) pane.editor.glide(pane.editor.viewFor(question.q.box, 24, 2), 1);
    else pane.editor.fillWidth();
  }

  /** Between the PDF and the note; dragging it changes the widths. */
  divider() {
    const bar = h("div", { class: "divider", role: "separator", "aria-label": "Width of the PDF" }, h("i"));
    bar.addEventListener("pointerdown", (e) => { e.preventDefault(); bar.setPointerCapture(e.pointerId); });
    bar.addEventListener("pointermove", (e) => {
      if (!bar.hasPointerCapture(e.pointerId)) return;
      const box = this.area.getBoundingClientRect();
      this.sideWidth = Math.round(Math.max(22, Math.min(72, ((e.clientX - box.left) / box.width) * 100)) * 10) / 10;
      this.root.style.setProperty("--side", `${this.sideWidth}%`);
    });
    bar.addEventListener("pointerup", () => { if (this.sideWidth) settings.sideWidth = this.sideWidth; });
    return bar;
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
    this.measured.selection = this.measured.note = undefined;
    if (this.selectionBar.hidden) return;
    const { editor } = this, strokes = items.filter((i) => i.t === "pen"), only = items.length === 1 ? items[0] : null;
    if (items.every((i) => i.lock)) {
      this.selectionBar.replaceChildren(button("Unlock", () => editor.lock(false)));
      return this.placeSelectionBar();
    }
    const sound = items.find((i) => i.a && this.doc.audio.some((s) => s.id === i.a[0]));
    this.selectionBar.replaceChildren(...[
      only?.t === "pdf" && button("Open", () => this.app.openCard(editor, only), { class: "main" }),
      only?.link && button("Open Link", () => this.follow(only.link), { class: "main" }),
      only?.text !== undefined && button("Edit", () => editor.editText(only)),
      only?.t === "plot" && button("Edit", () => this.editGraph(only)),
      only?.tex && button("Edit", () => this.editFormula(only), { class: "main" }),
      items.length > 1 && items.some((i) => isLogic(i.fig) || isElectric(i.fig)) && !isOpen("tryout") && button("Try It", () => { const ids = new Set(items.map((i) => i.id)); this.openTryout(); this.lookAtCircuit(ids); }, { class: "main" }),
      only?.t === "fig" && only.fig && isOpen("figures") === false && button("About", () => this.openFigures(only.fig)),
      only?.t === "fig" && !only.own && button("Label", async () => { const cap = await askText("Name or value", only.cap || "", { placeholder: "such as R1 = 4.7 k\u03a9" }); if (cap !== null) editor.alter((i) => ({ ...i, cap })); }),
      items.every((i) => i.t === "fig" && !i.tex) && button("Turn", () => editor.alter(turned)), only?.t === "fig" && !only.own && button("Mirror", () => editor.alter((i) => ({ ...i, m: !i.m }))),
      this.app.cards.question && button("Answer", () => this.flow.card(), { class: "main" }),
      strokes.length > 0 && canRecognize() && button("To Text", () => this.convert(strokes)),
      strokes.length > 2 && button("Tidy Up", () => this.flow.tidy()),
      sound && button("Play", () => playing(this.doc.audio.find((s) => s.id === sound.a[0]), sound.a[1])),
      only && ["clip", "image"].includes(only.t) && button("Crop", () => this.crop(only)),
      items.some((i) => i.c) && button("Color", (e) => popover(e.currentTarget, (close) => palette(only?.t === "note" ? only.f : items.find((i) => i.c).c, (c) => { editor.recolor(c); close(); }))),
      button("Pin", () => { this.pins.add(items); editor.select([]); }), button("Box", (e) => this.flow.boxMenu(e.currentTarget)),
      button("Copy", () => { clipboard = copied(items); toast("Copied. Paste it with Insert."); }),
      button("Cut", () => { clipboard = copied(items); editor.deleteSelection(); }),
      !items.some((i) => i.g || i.t === "tape") && button("Versions", () => this.startVersions(items)),
      button("Duplicate", () => editor.duplicate()),
      iconButton("more", "More for Selection", (e) => menu(e.currentTarget, [
        items.length > 1 && { icon: "fold", label: "Fold Below Its First Line", action: () => this.flow.fold() },
        { icon: "cardask", label: this.app.cards.question ? "Use as Answer of the Card" : "Make a Card: This Is the Question", action: () => this.flow.card() },
        ...MARKS.map(([k, n, s]) => ({ label: `${s}  Mark: ${n}`, action: () => this.marks.put(k) })), "-",
        only?.src && { icon: "pdf", label: "Open Its PDF", action: () => this.app.openSource(editor, only.src) },
        only?.words && { icon: "text", label: "Copy Its Text", action: () => { copyText(only.words); toast("Text copied."); } },
        !this.doc.isBoard && { icon: "board", label: "Put on a Whiteboard...", action: () => this.app.sendToBoard(items) },
        { icon: "link", label: items.some((i) => i.link) ? "Change Link..." : "Link to...", action: () => this.linkMenu(items) },
        { icon: "element", label: "Save as Element", action: async () => { await addElement(items); toast("Saved. You find it under Insert > My elements."); } },
        items.length > 1 && { icon: "all", label: "Arrange in a Grid", action: () => editor.arrange("grid") },
        items.length > 1 && { label: "Arrange in a Row", action: () => editor.arrange("row") },
        items.length > 1 && { label: "Arrange in a Column", action: () => editor.arrange("column") },
        "-", { label: "To the Front", action: () => editor.reorder(true) }, { label: "To the Back", action: () => editor.reorder(false) },
        { label: "Lock", action: () => { editor.lock(true); toast("Locked. Tap it with Lasso Select to unlock it."); } },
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
    const area = this.measure("note", () => this.active.host.getBoundingClientRect()), bar = this.measure("selection", () => this.selectionBar.getBoundingClientRect());
    const [x, y] = this.editor.toScreen(box.x, box.y), bottom = this.editor.toScreen(0, box.y + box.h)[1];
    let top = area.top + y - bar.height - (this.nextPorts?.item ? 48 : 12);
    if (top < area.top + 6) top = Math.min(area.top + bottom + (this.nextPorts?.item ? 52 : 18), area.bottom - bar.height - 8);
    this.selectionBar.style.left = `${Math.max(8, Math.min(area.left + x, innerWidth - bar.width - 8))}px`;
    this.selectionBar.style.top = `${Math.max(area.top + 6, top)}px`;
  }

  // Pages ---------------------------------------------------------------------------------------------

  togglePages() {
    this.panel.hidden = !this.panel.hidden;
    if (!this.panel.hidden) this.showPages();
    this.measured = {};
    this.editor.resize();
    if (!this.doc.isBoard) this.editor.glide(this.editor.zoomedOut(), 180);
    this.showTools();
  }

  showPages() {
    const { doc, editor } = this;
    if (doc.isBoard) {
      this.panel.hidden = true;
      return;
    }
    const scroll = this.panel.scrollTop;
    this.listedItems = doc.items;
    if (this.contentsOf !== doc) { this.contentsOf = doc; this.contents = []; this.readContents(doc); }
    this.listed = doc.pages;
    this.seen?.disconnect();
    this.seen = new IntersectionObserver((entries) => entries.filter((e) => e.isIntersecting).forEach((e) => { this.seen.unobserve(e.target); this.paintSmall(doc, e.target); }), { root: this.panel, rootMargin: "300px" });
    const jump = (label, index, depth = 0) => button(label, () => editor.goToPage(index), { class: "entry jump", style: { paddingLeft: `${10 + depth * 12}px` } });
    const marks = doc.pages.flatMap((p, i) => (doc.marks.includes(p.id) ? [jump(`\u2605 Page ${i + 1}`, i)] : []));
    const contents = this.contents.flatMap(({ title, page, depth }) => { const i = doc.pages.findIndex((p) => p.pdf?.page === page); return i < 0 ? [] : [jump(title, i, depth)]; });
    const top = [marks.length > 0 && h("details", { open: true }, h("summary", {}, "Bookmarks"), marks), contents.length > 0 && h("details", { open: true }, h("summary", {}, "Contents"), contents)].filter(Boolean);
    this.panel.classList.toggle("wide", contents.length > 0);
    this.panel.replaceChildren(...top, ...doc.pages.map((page, i) => {
      const canvas = h("canvas", { width: 260, height: Math.round((260 * page.h) / page.w) });
      canvas.page = page;
      const element = h("div", { class: i === editor.currentPage ? "small on" : "small", oncontextmenu: (e) => { e.preventDefault(); this.pageMenu(element, page, i); } },
        button(canvas, () => editor.goToPage(i), { "aria-label": `Page ${i + 1}` }), h("span", {}, doc.marks.includes(page.id) && h("b", {}, "\u2605 "), String(i + 1)),
        iconButton("more", `Page ${i + 1} options`, (e) => this.pageMenu(e.currentTarget, page, i)));
      this.seen.observe(canvas);
      return element;
    }), button("Add Page", () => { doc.addPage(null); editor.goToPage(doc.pages.length - 1); }, { class: "chip" }));
    this.panel.scrollTop = scroll;
    this.rows = [...this.panel.querySelectorAll(".small")];
    this.marked = editor.currentPage;
  }

  /** The page in view is marked in the list, and the list follows. */
  markPage() {
    const at = this.editor.currentPage, { rows } = this;
    if (this.panel.hidden || !rows || this.marked === at || this.listed !== this.doc.pages) return;
    rows[this.marked]?.classList.remove("on");
    this.marked = at;
    rows[at]?.classList.add("on");
    rows[at]?.scrollIntoView({ block: "nearest" });
  }

  /** After writing, only the small pictures of the pages that changed are painted again, and only if they can be seen. */
  freshPages() {
    const { doc } = this, before = this.listedItems;
    if (this.listed !== doc.pages || !before) return this.showPages();
    const changed = new Set(changedItems(before, doc.items).map((i) => i.p));
    this.listedItems = doc.items;
    for (const canvas of this.panel.querySelectorAll("canvas")) if (changed.has(canvas.page?.id)) { this.seen.unobserve(canvas); this.seen.observe(canvas); }
  }

  async readContents(doc) {
    const file = doc.pages.find((p) => p.pdf)?.pdf.file;
    if (!file) return;
    const contents = await pdfContents(file).catch(() => []);
    if (this.contentsOf !== doc || !contents.length) return;
    this.contents = contents;
    if (!this.panel.hidden && this.doc === doc) this.showPages();
  }

  async paintSmall(doc, canvas) {
    const { page } = canvas, scale = canvas.width / page.w, ctx = canvas.getContext("2d");
    if (page.pdf) await previewPdf(page.pdf, canvas.width, () => canvas.isConnected, settings.darkPages && Boolean(settings.darkPdf || page.pdf.night));
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawPage(ctx, doc, page, { pixels: scale, dark: settings.darkPages });
  }

  pageMenu(anchor, page, index) {
    const { doc, editor } = this, marked = doc.marks.includes(page.id);
    menu(anchor, [
      { icon: "star", label: marked ? "Remove Bookmark" : "Bookmark", action: () => { this.setMarks(marked ? doc.marks.filter((m) => m !== page.id) : [...doc.marks, page.id]); this.showPages(); } },
      { icon: "plus", label: "Add Page Below", action: () => doc.addPage(page.id) },
      { icon: "all", label: "Duplicate Page", action: () => doc.copyPage(page.id) },
      { icon: "board", label: "Put on a Whiteboard...", action: async () => this.app.sendToBoard(await cutOut(doc, page, null, { source: doc.meta.id })) },
      { label: "Move Up", disabled: index === 0, action: () => doc.movePage(page.id, -1) },
      { label: "Move Down", disabled: index === doc.pages.length - 1, action: () => doc.movePage(page.id, 1) },
      !page.pdf && { icon: "turn", label: page.w > page.h ? "Upright" : "Landscape", action: () => doc.turnPage(page.id) },
      !page.pdf && { icon: "notebook", label: "Paper...", action: () => menu(anchor, Object.entries(PAPERS).map(([key, label]) => ({ label, checked: page.paper === key, action: () => doc.setPaper(page.id, key) }))) },
      "-", { icon: "trash", label: "Delete Page", danger: true, disabled: doc.pages.length < 2, action: () => { doc.removePage(page.id); toast("Page deleted.", { label: "Undo", action: () => doc.undo() }); } },
    ]);
  }

  // Keyboard, for tablets with one -----------------------------------------------------------------------

  key(event) {
    if (this.root.hidden || !this.doc || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || document.querySelector(".cover, .picker")) return;
    const { editor, doc } = this, key = event.key.toLowerCase(), control = event.ctrlKey || event.metaKey;
    const actions = control ? {
      ...Object.fromEntries([["tab", event.shiftKey ? -1 : 1], ["pagedown", 1], ["pageup", -1]].map(([k, step]) => [k, () => { const next = beside(doc.meta.id, step); if (next) this.app.switchTo(next); }])),
      z: () => (event.shiftKey ? doc.redo() : doc.undo()), y: () => doc.redo(), d: () => editor.duplicate(), f: () => this.find(this.top),
      c: () => { clipboard = copied(editor.selected()); }, x: () => { clipboard = copied(editor.selected()); editor.deleteSelection(); },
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
