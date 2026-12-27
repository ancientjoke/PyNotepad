// Code documents: write, paste or import Python and C, run it here, and see what it says.

import { uid } from "./geometry.js";
import { icon } from "./icons.js";
import { Runner } from "./runner.js";
import { settings } from "./settings.js";
import { copyText, FileWriter } from "./shell.js";
import { groupOf, leave, tabStrip } from "./tabs.js";
import { askText, button, dialog, h, iconButton, menu, pickFiles, reveal, segments, time, toast } from "./ui.js";

let library = null;
const editorOf = () => (library ??= import(new URL("codemirror.js", import.meta.url).href).catch((error) => { library = null; throw error; }));

export const STARTS = {
  py: "name = input(\"What is your name? \")\nprint(f\"Hello {name}!\")\n",
  c: "#include <stdio.h>\n\nint main(void) {\n    int n;\n    printf(\"How many? \");\n    scanf(\"%d\", &n);\n    for (int i = 1; i <= n; i++)\n        printf(\"%d squared is %d\\n\", i, i * i);\n    return 0;\n}\n",
};
export const EXAMPLES = [
  ["Euler's method with a graph", "euler.py", "import numpy as np\nimport matplotlib.pyplot as plt\n\n# y' = f(x, y) with y(0) = 1, solved with Euler's method\ndef f(x, y):\n    return x - y\n\nfor h in (0.5, 0.1):\n    x = np.arange(0, 4 + h, h)\n    y = np.zeros_like(x)\n    y[0] = 1\n    for n in range(len(x) - 1):\n        y[n + 1] = y[n] + h * f(x[n], y[n])\n    plt.plot(x, y, \"o-\", label=f\"h = {h}\")\n\nt = np.linspace(0, 4, 200)\nplt.plot(t, t - 1 + 2 * np.exp(-t), \"k--\", label=\"exact\")\nplt.xlabel(\"x\"); plt.ylabel(\"y\"); plt.legend(); plt.grid()\nplt.show()\n"],
  ["Bits of a number", "bits.c", "#include <stdio.h>\n#include <stdint.h>\n\nvoid show(uint8_t v) {\n    for (int i = 7; i >= 0; i--)\n        putchar((v >> i) & 1 ? '1' : '0');\n}\n\nint main(void) {\n    int n;\n    printf(\"A number from -128 to 127: \");\n    if (scanf(\"%d\", &n) != 1) return 1;\n    int8_t v = (int8_t)n;\n    printf(\"%d = \", v); show((uint8_t)v);\n    printf(\" = 0x%02X\\n\", (uint8_t)v);\n    printf(\"%d = \", -v); show((uint8_t)(~v + 1));\n    printf(\"  (inverted, plus 1)\\n\");\n    return 0;\n}\n"],
  ["Linked list with pointers", "list.c", "#include <stdio.h>\n#include <stdlib.h>\n\ntypedef struct Node {\n    int value;\n    struct Node *next;\n} Node;\n\nNode *push(Node *head, int value) {\n    Node *n = malloc(sizeof *n);\n    n->value = value;\n    n->next = head;\n    return n;\n}\n\nint main(void) {\n    Node *head = NULL;\n    for (int i = 1; i <= 5; i++) head = push(head, i * i);\n    for (Node *n = head; n; n = n->next) printf(\"%d -> \", n->value);\n    printf(\"NULL\\n\");\n    while (head) {\n        Node *next = head->next;\n        free(head);\n        head = next;\n    }\n    return 0;\n}\n"],
  ["RC low-pass, Bode plot", "bode.py", "import numpy as np\nimport matplotlib.pyplot as plt\n\nR, C = 1e3, 159e-9\nf = np.logspace(1, 5, 200)\nH = 1 / (1 + 2j * np.pi * f * R * C)\n\nprint(f\"Cut-off: {1 / (2 * np.pi * R * C):.0f} Hz\")\nplt.semilogx(f, 20 * np.log10(abs(H)))\nplt.title(\"RC low-pass\"); plt.xlabel(\"Hz\"); plt.ylabel(\"dB\"); plt.grid()\nplt.show()\n"],
];
const extension = (name) => name.split(".").pop().toLowerCase();
const runs = (name) => ["py", "c"].includes(extension(name));
/** Which language pasted text is written in. */
export const guess = (text) => (/^\s*#\s*(?:include|define|ifndef|pragma)\b|\bint\s+main\s*\(|;\s*$[\s\S]*;\s*$|^\s*(?:typedef|struct)\b/m.test(text) && !/^\s*(?:def|import|from|print\()/m.test(text) ? "c" : "py");
const clean = (name) => name.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^\.+/, "").slice(0, 60);
const KEYS = [["\u21e5", null], ["(", "(", ")"], ["[", "[", "]"], ["{", "{", "}"], ["\"", "\"", "\""], ["'", "'", "'"], [":"], [";"], ["="], ["_"], ["*"], ["&"], ["#"], ["<"], [">"], ["+"], ["-"], ["/"], ["%"], ["!"], ["|"], ["\\"], ["."], [","]];

export const codeContent = (files) => ({ layout: "code", pages: [], items: [], code: { files, main: files.find((f) => runs(f.name))?.name || files[0].name, open: files[0].name } });

export class CodeRoom {
  constructor(app) {
    this.app = app;
    this.left = h("div", { class: "code-left" });
    this.right = h("div", { class: "code-right" });
    this.files = h("div", { class: "file-tabs", role: "tablist", "aria-label": "Files" });
    this.host = h("div", { class: "code-host" });
    this.keys = h("div", { class: "code-keys", role: "toolbar", "aria-label": "Symbols" });
    this.console = h("div", { class: "console", "aria-label": "Output" });
    this.divider = h("div", { class: "code-divider", role: "separator", "aria-label": "Size of the output" });
    this.body = h("div", { class: "code-body" }, h("div", { class: "code-main" }, this.host, this.keys), this.divider, this.console);
    this.root = h("section", { class: "code-room", hidden: true }, h("header", { class: "code-bar" }, this.left, this.right), this.files, this.body);
    this.runner = new Runner(() => this.tell());
    this.buildKeys();
    this.drag();
    addEventListener("resize", () => this.root.hidden || this.layout());
  }

  get shown() {
    return !this.root.hidden;
  }

  get code() {
    return this.doc.code;
  }

  get file() {
    return this.code.files.find((f) => f.name === this.code.open) || this.code.files[0];
  }

  // Opening and closing ---------------------------------------------------------------------------------

  async open(doc) {
    if (this.doc && this.doc !== doc) this.leave();
    this.doc = doc;
    this.root.hidden = false;
    this.showBar();
    this.layout();
    this.tell();
    try {
      const { makeEditor } = await editorOf();
      if (this.doc !== doc) return;
      this.editor ??= makeEditor(this.host, { change: (text) => this.changed(text), run: () => this.run(), state: () => this.soon() });
      this.editor.clear();
      this.editor.letters(settings.codeSize);
      this.editor.wrap(settings.codeWrap);
      this.showFile(this.file.name);
    } catch (error) { return this.app.failed("The editor could not be loaded", error); }
    clearTimeout(this.cooling);
    this.runner.warm(extension(this.code.main)); // so that the first run is quick
  }

  /** Another document takes this place: what runs is stopped. */
  leave() {
    this.runner.stop();
    this.runner.reset();
    this.sent = null;
  }

  close() {
    if (!this.doc) return;
    this.leave();
    this.root.hidden = true;
    document.body.classList.remove("with-code");
    this.doc = null;
    // Clang and Python need much memory; they go when nobody comes back soon
    clearTimeout(this.cooling);
    this.cooling = setTimeout(() => this.runner.close(), 90000);
  }

  changed(text) {
    if (!this.doc || this.quiet) return;
    this.file.text = text;
    this.doc.changed({ painted: null });
  }

  soon() {
    this.barSoon ??= requestAnimationFrame(() => { this.barSoon = null; if (this.doc) this.showBar(); });
  }

  // The bar above -----------------------------------------------------------------------------------------

  showBar() {
    const { doc, app, runner } = this, can = this.editor?.can || {}, name = button(doc.meta.title, (e) => this.titleMenu(e.currentTarget), { class: "name", title: "Name" }), beside = !app.workspace.root.hidden, wide = this.root.clientWidth || innerWidth;
    this.left.replaceChildren(...[!beside && iconButton("home", "Back", () => app.back()), beside && iconButton("close", "Close This Side", () => app.closeCode()), tabStrip(app, doc, { name, show: () => this.soon(), room: Math.max(2, Math.floor((wide - 470) / 130)) })].filter(Boolean));
    this.right.replaceChildren(...[
      iconButton("undo", "Undo", () => { this.editor.undo(); this.editor.focus(); }, { disabled: !can.undo }), iconButton("redo", "Redo", () => { this.editor.redo(); this.editor.focus(); }, { disabled: !can.redo }), iconButton("search", "Find in the Code", () => this.editor?.find()),
      runner.busy || runner.state === "waiting" ? button([icon("stop"), "Stop"], () => runner.stop(), { class: "run stop" }) : button([icon("play"), "Run"], () => this.run(), { class: "run", disabled: !this.runnable, title: "Run (Ctrl+Enter)" }),
      iconButton("split", "A Whiteboard Beside It", () => (beside ? app.workspace.root.hidden || app.closeBeside() : this.beside()), { class: beside ? "on" : "" }), iconButton("more", "More", (e) => this.moreMenu(e.currentTarget)),
    ]);
    this.showFiles();
  }

  /** What is started: the open file if it can run, or the one that is chosen as the main file. */
  get runnable() {
    const { files, main } = this.code, own = this.file;
    if (extension(own.name) === "py") return own.name;
    if (extension(own.name) === "c") { const c = files.filter((f) => extension(f.name) === "c"); return c.find((f) => /\bmain\s*\(/.test(f.text) && f === own)?.name || c.find((f) => /\bmain\s*\(/.test(f.text))?.name || own.name; }
    return files.find((f) => f.name === main && runs(f.name))?.name || files.find((f) => runs(f.name))?.name || null;
  }

  showFiles() {
    const { files, open } = this.code, key = JSON.stringify([files.map((f) => f.name), open, this.runner.problems.map((p) => [p.file, p.severity]), this.place]);
    if (key === this.filesKey) return;
    this.filesKey = key;
    const bad = new Set(this.runner.problems.filter((p) => p.severity === "error").map((p) => p.file));
    this.files.replaceChildren(...files.map((f) => {
      const tab = button([h("i", { class: `file-kind ${extension(f.name)}` }, { py: "Py", c: "C", h: "H" }[extension(f.name)] || "\u2261"), f.name], (e) => (f.name === this.code.open ? this.fileMenu(e.currentTarget, f) : this.showFile(f.name)), { class: `file-tab ${f.name === open ? "on" : ""} ${bad.has(f.name) ? "bad" : ""}`, role: "tab", "aria-selected": String(f.name === open) });
      tab.addEventListener("contextmenu", (e) => { e.preventDefault(); this.fileMenu(tab, f); });
      return tab;
    }), iconButton("plus", "Add a File", (e) => this.addMenu(e.currentTarget)));
    reveal(this.files.querySelector(".on"), this.files);
  }

  showFile(name) {
    this.code.open = name;
    this.quiet = true;
    this.editor.show(name, this.file.text);
    this.quiet = false;
    this.mark();
    this.showBar();
  }

  // Files ----------------------------------------------------------------------------------------------------

  add(name, text, show = true) {
    const { files } = this.code, [stem, tail] = [name.replace(/\.[^.]*$/, ""), extension(name)];
    let free = clean(name), n = 2;
    while (files.some((f) => f.name === free)) free = clean(`${stem}${n++}.${tail}`);
    files.push({ name: free, text });
    this.doc.changed({ painted: null });
    if (show) this.showFile(free);
    return free;
  }

  addMenu(anchor) {
    const kind = extension(this.code.main);
    menu(anchor, [
      { icon: "code", label: `New ${kind === "py" ? "Python" : "C"} File...`, action: () => this.newFile(kind) }, kind === "c" && { label: "New Header (.h)...", action: () => this.newFile("h") }, { label: kind === "py" ? "New C File..." : "New Python File...", action: () => this.newFile(kind === "py" ? "c" : "py") }, { label: "New Text File...", action: () => this.newFile("txt") }, "-",
      { icon: "import", label: "Import Files...", action: () => this.importFiles() }, { icon: "copy", label: "Paste as a New File", action: () => this.pasteFile() }, "-",
      ...EXAMPLES.map(([label, name, text]) => ({ label, action: () => this.add(name, text) })),
    ].filter(Boolean));
  }

  async newFile(kind) {
    const name = await askText("Name of the file", { py: "module.py", c: "part.c", h: "part.h", txt: "data.txt" }[kind]);
    if (!name) return;
    const full = /\.\w+$/.test(name) ? name : `${name}.${kind}`, guard = clean(full).toUpperCase().replace(/\W/g, "_");
    this.add(full, kind === "h" ? `#ifndef ${guard}\n#define ${guard}\n\n\n\n#endif\n` : "");
  }

  async importFiles() {
    for (const file of await pickFiles("*/*")) {
      if (file.size > 2e6) { toast(`"${file.name}" is too large.`); continue; }
      this.add(file.name, (await file.text()).replace(/\r\n?/g, "\n"));
    }
  }

  async pasteFile() {
    const text = await askCode();
    if (text) this.add(guess(text) === "c" ? "pasted.c" : "pasted.py", text);
  }

  fileMenu(anchor, file) {
    const { code } = this;
    menu(anchor, [
      { icon: "pen", label: "Rename...", action: async () => { const name = await askText("Name of the file", file.name); if (!name || name === file.name) return; const next = clean(name); if (code.files.some((f) => f.name === next)) return toast("There is a file with this name already."); this.editor.forget(file.name); if (code.main === file.name) code.main = next; if (code.open === file.name) code.open = next; file.name = next; this.doc.changed({ painted: null }); this.showFile(code.open); } },
      { icon: "copy", label: "Copy All", action: () => { copyText(file.text); toast("Copied."); } }, { icon: "share", label: "Save as a File...", action: () => this.save(file, "save") }, { icon: "share", label: "Share...", action: () => this.save(file, "share") },
      { icon: "board", label: "Put on a Whiteboard...", action: () => this.toBoard(file) },
      code.files.length > 1 && { icon: "trash", label: "Delete", danger: true, action: () => {
        const at = code.files.indexOf(file);
        code.files.splice(at, 1);
        if (code.open === file.name) code.open = code.files[Math.max(0, at - 1)].name;
        if (code.main === file.name) code.main = code.files.find((f) => runs(f.name))?.name || code.files[0].name;
        this.doc.changed({ painted: null });
        this.showFile(code.open);
        toast(`"${file.name}" was deleted.`, { label: "Undo", action: () => { code.files.splice(at, 0, file); this.doc.changed({ painted: null }); this.showFile(file.name); } });
      } },
    ].filter(Boolean));
  }

  async save(file, how) {
    const writer = new FileWriter(file.name, "text/plain");
    writer.write(new TextEncoder().encode(file.text));
    if (await writer.finish(how)) how === "save" && toast("Saved.");
  }

  /** The chosen lines, or the whole file, as a picture that stays sharp. */
  async toBoard(file = this.file) {
    const chosen = file === this.file && this.editor.chosen, { colored } = await editorOf();
    await this.app.sendToBoard([codeItem(colored((chosen || file.text).replace(/\s+$/, "").replaceAll("\t", "    "), file.name), file.name)]);
  }

  titleMenu(anchor) {
    const { doc, app } = this;
    menu(anchor, [
      { icon: "pen", label: "Rename...", action: async () => { const title = await askText("Rename", doc.meta.title); if (title) { await app.updateMeta(doc.meta.id, { title, unnamed: false }); this.showBar(); } } }, { icon: "star", label: doc.meta.fav ? "Remove from Favorites" : "Add to Favorites", action: () => app.updateMeta(doc.meta.id, { fav: !doc.meta.fav }) },
      groupOf(doc.meta.id).length > 1 && { icon: "close", label: "Take Out of This Group", action: () => { leave(doc.meta.id); this.showBar(); } },
    ].filter(Boolean));
  }

  moreMenu(anchor) {
    menu(anchor, [
      { icon: "import", label: "Import Files...", action: () => this.importFiles() }, { icon: "copy", label: "Paste as a New File", action: () => this.pasteFile() }, { icon: "board", label: this.editor?.chosen ? "Put the Chosen Lines on a Whiteboard..." : "Put on a Whiteboard...", action: () => this.toBoard() }, { icon: "share", label: "Share...", action: () => this.save(this.file, "share") }, "-",
      { label: "Comment Lines In or Out", action: () => this.editor.comment() }, { label: "Move Lines to the Right", action: () => this.editor.indent() }, { label: "Move Lines to the Left", action: () => this.editor.outdent() }, "-",
      h("div", { class: "entry-row" }, h("span", {}, "Output"), segments([["right", "Right"], ["below", "Below"], ["off", "Off"]], this.where, (v) => { settings.codeOutput = v; this.layout(); this.root.dispatchEvent(new Event("resized")); })),
      h("div", { class: "entry-row" }, h("span", {}, "Size"), iconButton("minus", "Smaller Letters", () => this.letters(-1)), iconButton("plus", "Larger Letters", () => this.letters(1))),
      { label: "Wrap Long Lines", checked: settings.codeWrap, action: () => { settings.codeWrap = !settings.codeWrap; this.editor.wrap(settings.codeWrap); } }, { label: "Row of Symbols", checked: settings.codeKeys, action: () => { settings.codeKeys = !settings.codeKeys; this.layout(); } }, { label: "C: All Warnings", checked: settings.codeStrict, action: () => { settings.codeStrict = !settings.codeStrict; } },
      { label: "C: Arguments of the Program...", action: async () => { const text = await askText("Arguments, as after the name of a program", (this.code.args || []).join(" ")); if (text !== null) { this.code.args = text.split(/\s+/).filter(Boolean); this.doc.changed({ painted: null }); } } },
    ]);
  }

  letters(by) {
    settings.codeSize = Math.max(10, Math.min(28, settings.codeSize + by));
    this.editor.letters(settings.codeSize);
    this.console.style.fontSize = `${settings.codeSize - 1}px`;
  }

  buildKeys() {
    this.keys.replaceChildren(...KEYS.map(([label, open, close]) => button(label, () => (open === null ? this.editor?.indent() : this.editor?.type(open || label, close)), { "aria-label": open === null ? "Indent" : `Type ${label}` })), iconButton("back", "Cursor Left", () => this.editor?.move(-1)), iconButton("next", "Cursor Right", () => this.editor?.move(1)));
    // The keyboard of the tablet stays open
    this.keys.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  }

  // Where things are -----------------------------------------------------------------------------------------

  get where() {
    return settings.codeOutput === "auto" ? ((this.root.clientWidth || innerWidth) > 900 ? "right" : "below") : settings.codeOutput;
  }

  layout() {
    const { where } = this;
    this.body.classList.toggle("below", where === "below");
    this.console.hidden = this.divider.hidden = where === "off";
    this.keys.hidden = !settings.codeKeys;
    this.console.style.fontSize = `${settings.codeSize - 1}px`;
    this.body.style.setProperty("--output", `${where === "below" ? settings.codeLow : settings.codeWide}%`);
  }

  drag() {
    let from = null;
    this.divider.addEventListener("pointerdown", (e) => { e.preventDefault(); this.divider.setPointerCapture(e.pointerId); from = this.body.getBoundingClientRect(); });
    this.divider.addEventListener("pointermove", (e) => {
      if (!from) return;
      const below = this.where === "below", part = below ? (from.bottom - e.clientY) / from.height : (from.right - e.clientX) / from.width;
      settings[below ? "codeLow" : "codeWide"] = Math.round(Math.max(15, Math.min(75, part * 100)));
      this.layout();
    });
    for (const type of ["pointerup", "pointercancel"]) this.divider.addEventListener(type, () => { from = null; });
  }

  /** The whiteboard of the same group, or one that is chosen, beside the code. */
  async beside() {
    const { app, doc } = this, others = groupOf(doc.meta.id).filter((id) => id !== doc.meta.id), metas = (await app.allNotes()).filter((d) => others.includes(d.id) && d.kind !== "code" && !d.deleted);
    const chosen = metas[0] || (await app.chooseDocument("Which note beside the code?", (d) => d.kind !== "code", "New Whiteboard"));
    if (!chosen) return;
    await app.showBeside(chosen === "new" ? await app.makeNote("board", doc.meta.folder) : chosen.id);
  }

  // Running ------------------------------------------------------------------------------------------------------

  run(extra = {}) {
    const main = this.runnable;
    if (!main) return toast("There is no Python or C file to run.");
    if (this.where === "off") { settings.codeOutput = "auto"; this.layout(); }
    this.code.main = main;
    this.runner.start({ files: Object.fromEntries(this.code.files.map((f) => [f.name, f.text])), main, args: this.code.args || [], strict: settings.codeStrict, ...extra });
    this.editor?.mark([]);
  }

  /** The errors of the last run, marked in the open file. */
  mark() {
    const { problems, where } = this.runner, own = problems.filter((p) => p.file === this.code.open && p.line).map((p) => ({ line: p.line, column: p.column, severity: p.severity === "error" ? "error" : "warning", message: p.message }));
    if (where?.file === this.code.open) own.push({ line: where.line, column: where.column || 1, severity: "error", message: "Here" });
    this.editor?.mark(own);
  }

  tell() {
    if (!this.doc) return;
    this.telling ??= requestAnimationFrame(() => { this.telling = null; if (this.doc) this.showOutput(); });
  }

  jump(place) {
    if (this.code.open !== place.file && this.code.files.some((f) => f.name === place.file)) this.showFile(place.file);
    this.editor.goTo(place.line, place.column || 1);
  }

  showOutput() {
    const { runner, console: out } = this, { state, output, problems, status } = runner, near = out.scrollHeight - out.scrollTop - out.clientHeight < 60, typed = out.querySelector(".console-input input")?.value ?? "";
    this.showBar();
    if (state === "done" && this.finished !== runner.job) { this.finished = runner.job; this.mark(); for (const [name, text] of Object.entries(runner.made)) { const old = this.code.files.find((f) => f.name === name); if (old) old.text = text; else this.code.files.push({ name, text }); this.doc.changed({ painted: null }); if (name === this.code.open) this.showFile(name); } if (Object.keys(runner.made).length) this.showBar(); const error = problems.find((p) => p.severity === "error" && p.line); if (error && runner.failed) this.jump(error); }
    if (state === "idle") return out.replaceChildren(h("p", { class: "info" }, "Output appears here. Tap Run, or press Ctrl+Enter."));
    const parts = problems.map((p) => h("div", { class: `diagnosis ${p.severity}` }, button([h("b", {}, p.severity === "error" ? "Error" : "Warning"), p.line ? ` ${p.file}, line ${p.line}: ` : ": ", p.message], () => p.line && this.jump(p), { disabled: !p.line }), p.rest.length > 0 && h("pre", {}, p.rest.join("\n"))));
    if (output.length) parts.push(h("div", { class: "console-text" }, output.map(([text, kind]) => (kind === "plot" ? plot(text) : h("span", { class: `out-${kind}` }, text)))));
    if (state === "translating" || state === "running") parts.push(h("p", { class: "console-state" }, status || (state === "translating" ? "Translating..." : "Running...")));
    if (state === "waiting") {
      const input = h("input", { type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: false, enterKeyHint: "send", "aria-label": "Input for the Program", value: typed, placeholder: "The program waits for input" });
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const { value } = input; input.value = ""; runner.answer(value); } else if (e.key === "d" && e.ctrlKey) { e.preventDefault(); runner.answer(null); } });
      parts.push(h("div", { class: "console-input" }, h("span", {}, "\u203a"), input, button("Enter", () => { const { value } = input; input.value = ""; runner.answer(value); }, { class: "main" }), button("End", () => runner.answer(null), { title: "No more input (Ctrl+D)" })));
      requestAnimationFrame(() => input.focus());
    }
    if (state === "done") {
      const { code, trouble, where, missing, stopped, failed } = runner;
      if (trouble) parts.push(h("p", { class: "problem" }, trouble));
      const known = missing && !["matplotlib", "numpy"].includes(missing);
      parts.push(h("p", { class: `console-state ${code === 0 ? "good" : code || trouble || failed ? "bad" : ""}` }, stopped ? "Stopped." : failed ? "It could not be translated." : code === null ? "Ended." : `${code === 0 ? "Finished" : `Ended with code ${code}`} after ${runner.time < 1000 ? `${Math.max(1, Math.round(runner.time))} ms` : time(runner.time / 1000)}.`, where && button(`Go to line ${where.line}`, () => this.jump(where), { class: "chip" }), known && button(`Download "${missing}"`, () => this.run({ packages: [missing] }), { class: "chip", title: "From PyPI, the collection of Python packages" })));
    }
    out.replaceChildren(...parts);
    if (near || state === "waiting") out.scrollTop = out.scrollHeight;
  }
}

/** Asks for a text to paste: from the clipboard if that is allowed, or by hand. */
export async function askCode() {
  const area = h("textarea", { class: "tex-input", rows: 12, spellcheck: false, autocapitalize: "off", "aria-label": "Code", placeholder: "Paste the code here" });
  const answer = dialog("Paste code", area, [["Cancel", null], ["Use It", true]], "wide");
  try { const text = await navigator.clipboard.readText(); if (text && !area.value) area.value = text; } catch { /* pasted by hand */ }
  area.focus();
  return (await answer) && area.value.trim() ? `${area.value.replace(/\r\n?/g, "\n").replace(/\s+$/, "")}\n` : null;
}

const CODE = { "": "#1e1e1e", key: "#a626a4", type: "#0e7490", text: "#2b8a3e", number: "#b45309", note: "#6b7280", call: "#1e66f5", pre: "#9a5b13", wrong: "#d62828" };
/** Colored code as one figure on the page. */
export function codeItem(lines, name) {
  const size = 13, step = 18, advance = size * 0.6, long = Math.max(20, ...lines.map((l) => l.reduce((n, [t]) => n + t.length, 0))), edge = 12, digits = String(lines.length).length, left = edge + (digits + 1.6) * advance, w = Math.ceil(left + long * advance + edge), high = lines.length * step + 2 * edge, t = [];
  lines.forEach((line, i) => {
    const y = edge + (i + 0.5) * step;
    t.push([String(i + 1), left - advance * 1.4, y, size * 0.85, "right", false, "#9aa1aa", true]);
    let at = 0;
    for (const [text, kind] of line) { if (text.trim()) t.push([text.trimEnd(), left + at * advance, y, size, "left", kind === "key", CODE[kind] || CODE[""], true]); at += text.length; }
  });
  return { id: uid(), t: "fig", own: { w, h: high, d: `M0 4Q0 0 4 0H${w - 4}Q${w} 0 ${w} 4V${high - 4}Q${w} ${high} ${w - 4} ${high}H4Q0 ${high} 0 ${high - 4}Z`, t, flat: true, line: true }, x: 0, y: 0, w, h: high, c: "#9aa1aa", w0: 1, words: `${name}\n${lines.map((l) => l.map(([s]) => s).join("")).join("\n")}` };
}

/** A small picture of the first lines, for the library. */
export async function codeThumb(doc, dark) {
  const { colored } = await editorOf(), file = doc.code.files.find((f) => f.name === doc.code.open) || doc.code.files[0], canvas = document.createElement("canvas"), look = getComputedStyle(document.documentElement);
  [canvas.width, canvas.height] = [420, 300];
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = dark ? "#000000" : "#ffffff";
  ctx.fillRect(0, 0, 420, 300);
  const colors = Object.fromEntries(["key", "type", "text", "number", "note", "call", "pre"].map((k) => [k, look.getPropertyValue(`--hl-${k}`)]));
  colored(file.text.slice(0, 3000), file.name).slice(0, 14).forEach((line, i) => { let x = 16; for (const [text, kind] of line) { ctx.font = "15px 'Roboto Mono', Consolas, monospace"; ctx.fillStyle = colors[kind] || (dark ? "#eceef1" : "#22262b"); ctx.fillText(text, x, 28 + i * 20); x += ctx.measureText(text).width; } });
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

// Graphs of matplotlib --------------------------------------------------------------------------------------

const LINES = ["#4c8dff", "#f77f00", "#2e9e44", "#e0544c", "#9b6bdf", "#8b5e34", "#d946ef", "#6b7280"], LETTERS = { r: "#e0544c", g: "#2e9e44", b: "#4c8dff", c: "#0e9f9a", m: "#d946ef", y: "#d9a400", o: "#f77f00" };
function plot(d) {
  const W = 640, H = 420, canvas = h("canvas", { width: W * 2, height: H * 2, class: "plot", title: d.title || "Graph" }), ctx = canvas.getContext("2d"), light = settings.theme === "light" || (settings.theme === "system" && matchMedia("(prefers-color-scheme: light)").matches), ink = light ? "#22262b" : "#eceef1", soft = light ? "#c9ced4" : "#3a3f46";
  const lx = d.log.includes("x"), ly = d.log.includes("y"), X = (v) => (lx ? Math.log10(v) : v), Y = (v) => (ly ? Math.log10(v) : v), ok = (v) => Number.isFinite(v);
  const xs = d.lines.flatMap((l) => l.x.map(X)).filter(ok), ys = d.lines.flatMap((l) => l.y.map(Y)).filter(ok), bars = d.lines.some((l) => l.kind === "bar" || l.kind === "stem");
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys, ...(bars ? [0] : [])), Math.max(...ys, ...(bars ? [0] : []))];
  if (!ok(x0)) [x0, x1] = [0, 1];
  if (!ok(y0)) [y0, y1] = [0, 1];
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const px = (x1 - x0) * (bars ? 0.08 : 0.04), py = (y1 - y0) * 0.06;
  [x0, x1, y0, y1] = [d.xlim ? X(d.xlim[0]) : x0 - px, d.xlim ? X(d.xlim[1]) : x1 + px, d.ylim ? Y(d.ylim[0]) : y0 - (bars && y0 === 0 ? 0 : py), d.ylim ? Y(d.ylim[1]) : y1 + py];
  const left = 66, right = W - 16, top = d.title ? 38 : 16, bottom = H - (d.x ? 56 : 36), at = (v) => left + ((v - x0) / (x1 - x0)) * (right - left), up = (v) => bottom - ((v - y0) / (y1 - y0)) * (bottom - top);
  const ticks = (a, b, log) => { if (log && b - a >= 1) return Array.from({ length: Math.floor(b) - Math.ceil(a) + 1 }, (_, i) => Math.ceil(a) + i); const raw = (b - a) / 6, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw) * p, out = []; for (let v = Math.ceil(a / s) * s; v <= b + s * 1e-9; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : v); return out; };
  const write = (v, log) => { const n = log ? 10 ** v : v; return (Math.abs(n) >= 1e5 || (n && Math.abs(n) < 1e-3) ? n.toExponential(0).replace("e+", "e") : String(Number(n.toPrecision(5)))).replace("-", "\u2212"); };
  ctx.scale(2, 2);
  ctx.font = "13px Inter, Roboto, sans-serif";
  ctx.lineWidth = 1;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  if (d.names) d.names.forEach((n, i) => ctx.fillText(n, at(i), bottom + 17)); else for (const v of ticks(x0, x1, lx)) { if (d.grid) { ctx.strokeStyle = soft; ctx.beginPath(); ctx.moveTo(at(v), top); ctx.lineTo(at(v), bottom); ctx.stroke(); } ctx.fillText(write(v, lx), at(v), bottom + 17); }
  ctx.textAlign = "right";
  for (const v of ticks(y0, y1, ly)) { if (d.grid) { ctx.strokeStyle = soft; ctx.beginPath(); ctx.moveTo(left, up(v)); ctx.lineTo(right, up(v)); ctx.stroke(); } ctx.fillText(write(v, ly), left - 7, up(v) + 4); }
  ctx.strokeStyle = ink;
  ctx.strokeRect(left, top, right - left, bottom - top);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  let next = 0;
  const legend = [];
  for (const l of d.lines) {
    const letter = l.fmt.match(/[rgbcmyk]/)?.[0] || (l.color.length === 1 ? l.color : ""), color = letter === "k" || l.color === "black" ? ink : LETTERS[letter] || (l.color && l.color.length > 1 && CSS.supports("color", l.color) ? l.color : ["h", "v"].includes(l.kind) ? ink : LINES[next++ % LINES.length]), style = l.style || l.fmt.replace(/[rgbcmykos^*x+.]/g, ""), dots = l.marker || l.fmt.match(/[o.s^*x+]/)?.[0] || (l.kind === "dots" ? "o" : ""), line = l.kind !== "dots" && !(dots && l.kind === "line" && !style && !l.marker);
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(/^(--|dashed)$/.test(style) ? [8, 5] : /^(:|dotted)$/.test(style) ? [2, 4] : /^(-\.|dashdot)$/.test(style) ? [8, 4, 2, 4] : []);
    if (l.kind === "h") { ctx.beginPath(); ctx.moveTo(left, up(Y(l.y[0]))); ctx.lineTo(right, up(Y(l.y[0]))); ctx.stroke(); } else if (l.kind === "v") { ctx.beginPath(); ctx.moveTo(at(X(l.x[0])), top); ctx.lineTo(at(X(l.x[0])), bottom); ctx.stroke(); } else if (l.kind === "bar") {
      const gap = l.x.length > 1 ? Math.abs(at(X(l.x[1])) - at(X(l.x[0]))) : 60;
      l.x.forEach((v, i) => ctx.fillRect(at(X(v)) - gap * 0.4, up(Math.max(0, l.y[i])), gap * 0.8, Math.abs(up(l.y[i]) - up(0))));
    } else {
      if (line) { ctx.beginPath(); let pen = false; l.x.forEach((v, i) => { const [a, b] = [at(X(v)), up(Y(l.y[i]))]; if (!ok(a) || !ok(b)) { pen = false; return; } if (l.kind === "stem") { ctx.moveTo(a, up(0)); ctx.lineTo(a, b); return; } if (!pen) ctx.moveTo(a, b); else { if (l.kind === "step") ctx.lineTo(at(X(l.x[i - 1])), b); ctx.lineTo(a, b); } pen = true; }); ctx.stroke(); }
      if (dots || l.kind === "stem") for (const [i, v] of l.x.entries()) { ctx.beginPath(); ctx.arc(at(X(v)), up(Y(l.y[i])), dots === "." ? 2 : 3.6, 0, 7); ctx.fill(); }
    }
    ctx.setLineDash([]);
    if (l.label) legend.push([l.label, color]);
  }
  ctx.restore();
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  if (d.x) ctx.fillText(d.x, (left + right) / 2, H - 14);
  if (d.title) { ctx.font = "600 15px Inter, Roboto, sans-serif"; ctx.fillText(d.title, (left + right) / 2, 24); ctx.font = "13px Inter, Roboto, sans-serif"; }
  if (d.y) { ctx.save(); ctx.translate(15, (top + bottom) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(d.y, 0, 0); ctx.restore(); }
  if (d.legend && legend.length) { const w = Math.max(...legend.map(([t]) => ctx.measureText(t).width)) + 46, high = legend.length * 20 + 8; ctx.fillStyle = light ? "#ffffffdd" : "#000000cc"; ctx.fillRect(right - w - 8, top + 8, w, high); ctx.strokeStyle = soft; ctx.lineWidth = 1; ctx.strokeRect(right - w - 8, top + 8, w, high); ctx.textAlign = "left"; legend.forEach(([t, color], i) => { const y = top + 26 + i * 20; ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(right - w, y - 4); ctx.lineTo(right - w + 24, y - 4); ctx.stroke(); ctx.fillStyle = ink; ctx.fillText(t, right - w + 32, y); }); }
  return canvas;
}
