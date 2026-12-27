// Starts the app and connects library, workspace, storage and tablet.

import { askCode, codeContent, CodeRoom, codeThumb, EXAMPLES, guess, STARTS } from "./codepad.js";
import { groupOf } from "./tabs.js";
import { Doc, newContent } from "./doc.js";
import { uid, union } from "./geometry.js";
import { boundsOf, moved } from "./ink.js";
import { findIn, setUpExam } from "./exampicker.js";
import { cardsOf, COLOR, cutBoard, frameOf, heightFor, nextName, paperBox, placedCards, sheets } from "./paper.js";
import { importImage, readBackup, writeBackup } from "./export.js";
import { contentOf, openNebo } from "./nebo.js";
import { readSvg } from "./svg.js";
import { layoutPicture } from "./designer.js";
import { PRESETS, readyLayout } from "./layout.js";
import { cutOut } from "./clips.js";
import { icon } from "./icons.js";
import { Library } from "./library.js";
import { borrowPdf, inspectPdf, isNight, pdfText, previewPdf } from "./pdf.js";
import { BLACK, drawPage, GROUNDS, HEADER, thumbnail } from "./render.js";
import { onSetting, settings } from "./settings.js";
import { canRecognize, canStayAwake, keepAwake, nativePen, FileWriter, incomingFiles, languages, shellTheme } from "./shell.js";
import { store } from "./store.js";
import { askText, button, closeTop, dialog, h, pickFiles, segments, toast } from "./ui.js";
import { Workspace } from "./workspace.js";
import { updateWriting } from "./writing.js";

const SAVE_AFTER = 500, READ_AFTER = 2500; // ms without a change

/** A picture that is written into a drawing itself. */
function blobOf(url) {
  const [, type, coded, data] = url.match(/^data:([^;,]*)[^,]*?(;base64)?,(.*)$/s), text = coded ? atob(data) : decodeURIComponent(data);
  return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type });
}

/** For chooseDocument: also code. */
export const every = () => true;

class App {
  constructor() {
    this.open_ = new Map(); // id -> { doc, busy, saving, reading } of loaded documents
    this.loading = new Map();
    this.library = new Library(this);
    this.workspace = new Workspace(this);
    this.coder = new CodeRoom(this);
    document.body.append(this.library.root, this.workspace.root, this.coder.root);
  }

  async start() {
    navigator.storage?.persist?.().catch(() => {});
    document.addEventListener("visibilitychange", () => { if (document.hidden) { this.rememberPlace(); this.saveAll(); } });
    window.addEventListener("pagehide", () => { this.rememberPlace(); this.saveAll(); });
    this.dress();
    onSetting((key) => ["motion", "theme", "darkPages"].includes(key) && this.dress());
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => this.dress());
    window.nppBack = () => this.back();
    window.nppIncoming = () => this.takeIncoming();
    this.chooseLanguage();
    await this.library.refresh();
    const { session } = settings; // before anything is opened
    await this.takeIncoming();
    if (this.workspace.root.hidden) await this.goOn(session);
    this.remindOfBackup();
  }

  /** The note that is open, and the place in it: Android may close the app while another one is used. */
  rememberPlace() {
    if (this.coder.doc) { settings.session = { id: this.coder.doc.meta.id, view: null, at: Date.now() }; return; }
    const { root, main } = this.workspace, editor = !root.hidden && main?.editor;
    if (editor?.doc) settings.session = { id: editor.doc.meta.id, view: { ...(editor.goal || editor.view) }, at: Date.now() };
  }

  /** Back to that note, unless it was long ago. */
  async goOn(session) {
    if (!settings.resume || !session || Date.now() - session.at > 12 * 36e5) return;
    const meta = await store.doc(session.id);
    if (!meta || meta.deleted) return;
    const doc = await this.load(meta.id);
    if (!doc || !this.workspace.root.hidden) return;
    doc.view = session.view;
    await this.open(meta.id);
  }

  /** Notes exist only on this tablet, so once in a while there should be a copy. */
  remindOfBackup() {
    const DAYS = 864e5, now = Date.now(), { docs } = this.library, first = Math.min(now, ...docs.map((d) => d.created));
    if (docs.length < 3 || now - Math.max(first, settings.lastBackup || 0) < 14 * DAYS || now - (settings.reminded || 0) < 3 * DAYS) return;
    settings.reminded = now;
    toast(settings.lastBackup ? "Your last backup is more than two weeks old." : "There is no backup of your notes yet.", { label: "Back Up", action: () => this.backup() });
  }

  /** Colors and transitions as chosen in the settings. */
  dress() {
    const light = settings.theme === "light" || (settings.theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
    document.documentElement.dataset.theme = light ? "light" : "dark";
    document.body.classList.toggle("still", !settings.motion);
    document.body.classList.toggle("dark-pages", settings.darkPages);
    shellTheme(light);
  }

  /** The language of the tablet, or the closest one that can be recognised. */
  chooseLanguage() {
    const known = languages().map(([tag]) => tag), wanted = settings.language;
    if (!known.length || known.includes(wanted)) return;
    const [base] = wanted.split("-");
    settings.language = known.find((tag) => tag === base) || known.find((tag) => tag.startsWith(`${base}-`)) || (known.includes("en-US") ? "en-US" : known[0]);
  }

  failed(what, error) {
    console.error(error);
    toast(`${what}. ${error?.message || ""}`.trim());
  }

  // Loading and saving ------------------------------------------------------------------

  async load(id) {
    if (this.open_.has(id)) return this.open_.get(id).doc;
    if (!this.loading.has(id)) {
      this.loading.set(id, (async () => {
        try {
          const [meta, content] = await Promise.all([store.doc(id), store.content(id)]);
          if (!meta || !content) return null;
          const doc = new Doc(meta, content);
          doc.onChange(() => this.changed(doc));
          this.open_.set(id, { doc, busy: 0 });
          this.readTexts(doc);
          this.lookAtPdfs(doc);
          return doc;
        } finally {
          this.loading.delete(id);
        }
      })());
    }
    return this.loading.get(id);
  }

  /** PDFs that were imported before the app could tell: handwriting becomes white on black as well. */
  async lookAtPdfs(doc) {
    const files = new Set([...doc.pages.map((p) => p.pdf), ...doc.atlas.of("clip")].filter((r) => r && r.night === undefined).map((r) => r.file));
    if (!files.size) return;
    await new Promise((resolve) => setTimeout(resolve, 300)); // the page itself comes first
    for (const file of files) doc.setNight(await isNight(file), (r) => r.file === file && r.night === undefined);
    const entry = this.open_.get(doc.meta.id);
    if (entry) entry.dirty = true;
  }

  /** A document that lies on a whiteboard: the document, null while loading, false if gone. */
  linked(id, ready) {
    const entry = this.open_.get(id);
    if (entry) return entry.doc;
    this.gone ??= new Set();
    if (this.gone.has(id)) return false;
    if (!this.loading.has(id)) this.load(id).then((doc) => { if (!doc) this.gone.add(id); ready?.(); });
    return null;
  }

  async loadLinks(doc) {
    for (const item of doc.items) if (item.t === "pdf") await this.load(item.doc);
  }

  changed(doc) {
    const entry = this.open_.get(doc.meta.id);
    if (!entry) return;
    clearTimeout(entry.saving);
    clearTimeout(entry.reading);
    entry.dirty = true;
    // Saving a huge notebook takes a moment, so it waits for a longer break in writing
    entry.saving = setTimeout(() => this.save(entry), Math.max(SAVE_AFTER, Math.min(8000, (entry.cost || 0) * 10)));
    entry.reading = setTimeout(() => this.readWriting(entry), READ_AFTER);
  }

  async save(entry) {
    clearTimeout(entry.saving);
    if (!entry.dirty) return;
    entry.dirty = false;
    const { doc } = entry, start = performance.now();
    doc.meta.text = doc.searchText();
    try {
      await store.save({ ...doc.meta }, doc.content);
      entry.cost = performance.now() - start;
      if (doc.meta.kind === "exam") await this.followCards(doc);
    } catch (error) {
      entry.dirty = true;
      this.failed("Your changes could not be saved. Is the tablet full?", error);
    }
  }

  saveAll() {
    this.workspace.editor?.finishText();
    return Promise.all([...this.open_.values()].map((entry) => this.save(entry)));
  }

  /** Forget documents that are no longer in use. */
  async released() {
    const used = new Set();
    for (const pane of this.workspace.panes) {
      for (const id of [pane.editor.doc?.meta.id, ...pane.stack.map((s) => s.id)]) if (id) used.add(id);
    }
    if (this.coder.doc) used.add(this.coder.doc.meta.id);
    for (const id of [...used]) groupOf(id).slice(0, 8).forEach((other) => used.add(other)); // to switch without waiting
    for (const id of [...used]) for (const item of this.open_.get(id)?.doc.items || []) if (item.doc) used.add(item.doc);
    for (const [id, entry] of [...this.open_]) {
      if (used.has(id) || entry.busy) continue;
      await this.save(entry);
      clearTimeout(entry.reading);
      if (!entry.busy && !entry.dirty && entry.doc !== this.coder.doc && !this.workspace.panes.some((p) => p.editor.doc === entry.doc)) { this.open_.delete(id); store.forget(id); }
    }
  }

  async updateMeta(id, values) {
    const loaded = this.open_.get(id), meta = loaded?.doc.meta || (await store.doc(id));
    if (!meta) return;
    Object.assign(meta, values);
    await store.saveMeta({ ...meta });
  }

  /** Work in the background; meanwhile the document stays loaded. */
  async inBackground(doc, work) {
    const entry = this.open_.get(doc.meta.id);
    if (!entry) return;
    entry.busy++;
    try {
      if (await work()) {
        entry.dirty = true;
        await this.save(entry);
      }
    } catch (error) {
      console.warn("Background work stopped", error);
    } finally {
      entry.busy--;
      this.released();
    }
  }

  readWriting(entry) {
    if (canRecognize()) this.inBackground(entry.doc, () => updateWriting(entry.doc));
  }

  /** Take the text out of PDF pages, so that search finds it. */
  readTexts(doc) {
    const missing = doc.pages.filter((p) => p.pdf && doc.texts[p.id] === undefined);
    if (!missing.length || doc.readingTexts) return;
    doc.readingTexts = true;
    this.inBackground(doc, async () => {
      for (const page of missing) doc.texts[page.id] = (await pdfText(page.pdf).catch(() => "")).slice(0, 20000);
      doc.readingTexts = false;
      return true;
    });
  }

  async makeThumb(doc) {
    if (doc.code) return store.setThumb(doc.meta.id, await codeThumb(doc, settings.darkPages));
    await this.loadLinks(doc);
    const blob = await thumbnail(doc, { linked: (id) => this.linked(id), grid: false });
    await store.setThumb(doc.meta.id, blob);
  }

  // Moving around ----------------------------------------------------------------------------

  async freeTitle(name) {
    const taken = new Set((await store.docs()).map((d) => d.title));
    let title = name;
    for (let i = 2; taken.has(title); i++) title = `${name} ${i}`;
    return title;
  }

  async create(kind, folder = "") {
    const id = await this.makeNote(kind, folder);
    if (id) await this.open(id);
    return this.workspace;
  }

  /** A new empty note. Resolves to its id. */
  async makeNote(kind, folder = "") {
    if (kind === "code") return this.newCode(folder);
    const title = await this.freeTitle(kind === "board" ? "Whiteboard" : "Notebook");
    return (await store.create(kind, title, newContent(kind, settings.paper), { folder, unnamed: true })).id;
  }

  // Code ------------------------------------------------------------------------------------------

  /** A code document, in place of the page or (`beside`) next to it. */
  async openCode(doc, beside = false) {
    const { workspace, coder } = this;
    this.library.root.hidden = true;
    if (!beside && !workspace.root.hidden) { workspace.editor?.finishText(); if (workspace.doc) { this.save(this.open_.get(workspace.doc.meta.id) || {}); this.makeThumb(workspace.doc).catch(() => {}); } workspace.root.hidden = true; }
    document.body.classList.toggle("with-code", beside);
    await coder.open(doc);
    this.rememberPlace();
    keepAwake(settings.awake);
    this.released();
  }

  /** A note at the left of the code. */
  async showBeside(id) {
    const { workspace, coder } = this, doc = await this.load(id);
    if (!doc) return;
    document.body.classList.add("with-code");
    workspace.root.hidden = false;
    if (workspace.active) workspace.active.stack = [];
    workspace.open(doc);
    coder.layout();
    coder.showBar();
  }

  /** Only the code stays. */
  closeBeside() {
    const { workspace, coder } = this;
    if (workspace.doc) { this.save(this.open_.get(workspace.doc.meta.id) || {}); this.makeThumb(workspace.doc).catch(() => {}); }
    workspace.root.hidden = true;
    document.body.classList.remove("with-code");
    coder.layout();
    coder.showBar();
    this.rememberPlace();
  }

  /** Only the note stays. */
  closeCode() {
    const { doc } = this.coder;
    this.coder.close();
    this.workspace.editor.resize();
    this.workspace.showTools();
    this.makeThumb(doc).catch(() => {});
    this.rememberPlace();
  }

  /** Asks how to begin, and makes the document. Resolves to its id or null. */
  async newCode(folder = "") {
    let files = null;
    const way = (picture, title, text, choose) => button([icon(picture), h("span", {}, h("b", {}, title), h("small", {}, text))], async () => { files = await choose(); if (files) closeTop(); }), one = (name, text) => async () => [{ name, text }];
    await dialog("New code", h("div", { class: "plan-ways code-ways" }, way("code", "Python", "main.py", one("main.py", STARTS.py)), way("code", "C", "main.c", one("main.c", STARTS.c)),
      way("copy", "Paste Code", "Python or C, from another app", async () => { const text = await askCode(); return text && [{ name: guess(text) === "c" ? "main.c" : "main.py", text }]; }), way("import", "Import Files", ".py, .c, .h, .txt", async () => { const list = []; for (const file of await pickFiles("*/*")) if (file.size < 2e6) list.push({ name: file.name, text: (await file.text()).replace(/\r\n?/g, "\n") }); return list.length ? list : null; }),
      ...EXAMPLES.map(([title, name, text]) => way("book", title, name, one(name, text)))), [["Cancel", null]], "wide");
    if (!files) return null;
    return this.codeOf(files, folder);
  }

  async codeOf(files, folder = "") {
    const main = files.find((f) => /\.(py|c)$/i.test(f.name)) || files[0], title = await this.freeTitle(/^main\./.test(main.name) ? "Code" : main.name);
    return (await store.create("code", title, codeContent(files), { folder, unnamed: /^main\./.test(main.name) })).id;
  }

  allNotes() {
    return store.docs();
  }

  async open(id, { from } = {}) {
    const doc = await this.load(id);
    if (!doc) return toast("This document could not be opened.");
    this.gone?.clear();
    if (doc.meta.kind === "code") return this.openCode(doc);
    this.coder.close();
    const picture = from?.querySelector("img"), start = picture?.getBoundingClientRect();
    this.library.root.hidden = true;
    if (this.workspace.active) this.workspace.active.stack = [];
    // Behind the whiteboard of a question is its exam paper
    const paper = doc.meta.exam && (await this.load(doc.meta.exam)), card = paper && !paper.meta.deleted && cardsOf(paper).find((c) => c.doc === id);
    this.workspace.open(doc);
    this.rememberPlace();
    keepAwake(settings.awake);
    if (card) { this.workspace.active.stack.push({ id: paper.meta.id, view: paper.view || null, item: card.id }); this.workspace.showTools(); }
    if (start && settings.motion) this.grow(picture.src, start);
  }

  /** The preview grows into the opened page. */
  grow(src, from) {
    const { doc, view, host } = this.workspace.editor, area = host.getBoundingClientRect();
    let to = { left: area.left, top: area.top, width: area.width, height: area.height };
    if (!doc.isBoard) {
      const page = doc.pages[0], rect = doc.rects.get(page.id);
      to = { left: area.left + rect.x * view.scale + view.x, top: area.top + view.y, width: page.w * view.scale, height: page.h * view.scale };
    }
    const image = h("img", { src, class: "grow", alt: "" });
    document.body.append(image);
    const frame = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    image.animate([{ ...frame(from), opacity: 1 }, { ...frame(to), opacity: 1, offset: 0.75 }, { ...frame(to), opacity: 0 }], { duration: 300, easing: "ease-out" })
      .finished.finally(() => image.remove());
  }

  /** View of a board in which a card lies exactly where the opened page will be. */
  cardViews(editor, item, doc) {
    const page = doc.pages[Math.min(item.page, doc.pages.length - 1)], rect = doc.rects.get(page.id), { top } = editor;
    const [left, right] = editor.events.margins(), room = editor.width - left - right, middle = left + room / 2;
    const scale = Math.min(2.2, (room - 24) / doc.extent().w);
    const onBoard = (page.w * scale) / item.w;
    return {
      page: { scale, x: middle, y: top - rect.y * scale },
      board: { scale: onBoard, x: middle + rect.x * scale - item.x * onBoard, y: top - (item.y + HEADER) * onBoard },
    };
  }

  async openCard(editor, item) {
    const doc = await this.load(item.doc), pane = this.workspace.active;
    if (!doc) return toast("This document was deleted.");
    if (item.q) return this.openQuestion(item.doc);
    if (doc.isBoard) {
      const from = editor.doc, view = { ...editor.view };
      if (doc === from) return;
      editor.select([]);
      return editor.glide(this.cardView(editor, item), 260, () => {
        if (editor.doc !== from) return;
        pane.stack.push({ id: from.meta.id, view, item: item.id });
        this.workspace.open(doc);
        if (!doc.view) this.workspace.editor.glide(this.workspace.editor.zoomedOut(), 1);
      });
    }
    const board = editor.doc, before = { ...editor.view }, views = this.cardViews(editor, item, doc);
    editor.select([]);
    editor.glide(views.board, 340, () => {
      if (editor.doc !== board) return;
      pane.stack.push({ id: board.meta.id, view: before, item: item.id });
      doc.view = views.page;
      this.workspace.open(doc);
    });
  }

  /** From a snippet to the page it was cut out of. */
  async openSource(editor, { doc: id, page }) {
    const doc = await this.load(id), pane = this.workspace.active;
    if (!doc) return toast("This document was deleted.");
    pane.stack.push({ id: editor.doc.meta.id, view: { ...editor.view } });
    this.workspace.open(doc);
    editor.goToPage(Math.max(0, doc.pages.findIndex((p) => p.id === page)));
  }

  /** Put copies of items next to everything else on a whiteboard. */
  async sendToBoard(items) {
    const boards = (await store.docs()).some((d) => d.kind === "board" && !d.deleted);
    let meta = null;
    if (boards) {
      meta = await this.chooseDocument("Put on a whiteboard", (d) => d.kind === "board", "New Whiteboard");
      if (!meta) return;
    }
    if (!meta || meta === "new") meta = await store.create("board", await this.freeTitle("Whiteboard"), newContent("board"));
    const doc = await this.load(meta.id), all = doc.extent(), box = items.reduce((b, i) => union(b, boundsOf(i)), null);
    const [dx, dy] = all ? [all.x + all.w + 60 - box.x, all.y - box.y] : [-box.x - box.w / 2, -box.y - box.h / 2];
    doc.add(items.map((item) => {
      const { p, g, lock, ...rest } = moved(item, dx, dy);
      return { ...rest, id: uid() };
    }));
    const current = this.workspace.active, from = this.workspace.doc?.meta.id, view = { ...this.workspace.editor.view };
    await this.save(this.open_.get(meta.id));
    toast(`Added to "${doc.meta.title}".`, { label: "Open", action: async () => {
      const board = await this.load(meta.id);
      if (this.workspace.root.hidden || !current || !from) return this.open(meta.id);
      current.stack.push({ id: from, view });
      board.view = null;
      this.workspace.open(board);
      this.workspace.editor.glide(this.workspace.editor.zoomedOut());
    } });
    this.makeThumb(doc).catch(() => {});
  }

  /** From one document straight to another one. */
  async switchTo(id) {
    const { workspace } = this, before = workspace.doc, doc = await this.load(id);
    if (!doc) return toast("This document could not be opened.");
    if (doc.meta.kind === "code") return this.openCode(doc, this.coder.shown && !workspace.root.hidden);
    // From code to a whiteboard; beside code only the whiteboard changes
    if (this.coder.shown && workspace.root.hidden) { const code = this.coder.doc; this.coder.close(); workspace.root.hidden = false; if (!before) await this.open(id); else { workspace.active.stack = []; workspace.open(doc); this.rememberPlace(); } return this.makeThumb(code).catch(() => {}); }
    if (!workspace.editor || !before) return this.open(id); // went back to the library in the meantime
    workspace.editor.finishText();
    workspace.active.stack = [];
    const group = groupOf(before.meta.id), way = group.indexOf(id) - group.indexOf(before.meta.id);
    workspace.open(doc);
    this.rememberPlace();
    if (settings.motion && group.includes(id)) workspace.editor.host.animate([{ opacity: 0.4, transform: `translateX(${way < 0 ? -26 : 26}px)` }, { opacity: 1, transform: "none" }], { duration: 150, easing: "ease-out" });
    this.makeThumb(before).catch(() => {});
  }

  parentTitle() {
    const { stack } = this.workspace.active, last = stack[stack.length - 1];
    return last && this.open_.get(last.id)?.doc.meta.title;
  }

  /** One step back. Returns false if there is nothing left to go back to. */
  back() {
    if (closeTop()) return true;
    const { workspace, library } = this;
    if (workspace.designing) {
      workspace.designing.end(false);
      return true;
    }
    if (this.coder.shown && !workspace.root.hidden) { this.closeBeside(); return true; }
    if (this.coder.shown) { this.showLibrary(); return true; }
    if (workspace.root.hidden) {
      if (library.chosen) library.choose(null);
      else if (library.place !== "all" || library.query) {
        library.place = "all";
        library.query = library.search.value = "";
        library.show();
      } else return false;
      return true;
    }
    if (workspace.root.classList.contains("calm")) {
      workspace.setCalm(false);
      return true;
    }
    if (workspace.editor.typing) {
      workspace.editor.finishText();
      return true;
    }
    const step = workspace.active.stack.pop();
    if (step) this.backToBoard(step);
    else this.showLibrary();
    return true;
  }

  async backToBoard({ id, view, item }) {
    const { workspace } = this, doc = workspace.doc, board = await this.load(id), card = board.items.find((i) => i.id === item);
    workspace.editor.finishText();
    if (!board) return this.showLibrary();
    if (board.meta.kind === "exam") this.fitCards(board);
    board.view = card?.q || (card && doc.isBoard) ? this.cardView(workspace.editor, card) : card ? this.cardViews(workspace.editor, card, doc).board : view;
    workspace.open(board);
    workspace.editor.glide(view || workspace.editor.zoomedOut(), 340);
    this.makeThumb(doc).catch(() => {});
  }

  showLibrary() {
    this.leaving ??= this.leave().finally(() => { this.leaving = null; });
    return this.leaving;
  }

  async leave() {
    const { workspace, library } = this;
    settings.session = null;
    keepAwake(false);
    workspace.recorder.stop();
    workspace.editor?.finishText();
    const docs = [...new Set([...workspace.panes.map((p) => p.editor.doc), this.coder.doc].filter(Boolean))];
    workspace.root.hidden = true;
    this.coder.close();
    for (const doc of docs) { const entry = this.open_.get(doc.meta.id); if (entry) entry.busy++; }
    workspace.closeAll(); // remembers the position in every document
    try {
      for (const doc of docs) {
        const entry = this.open_.get(doc.meta.id);
        if (entry) { entry.dirty = true; await this.save(entry); }
      }
    } finally {
      for (const doc of docs) { const entry = this.open_.get(doc.meta.id); if (entry) entry.busy--; }
    }
    library.root.hidden = false;
    await library.refresh();
    this.offerName(docs.find((doc) => doc.meta.unnamed && (doc.items.length || doc.code)));
    // The previews follow; nobody has to wait for them
    (async () => {
      for (const doc of docs) await this.makeThumb(doc).then(() => library.showThumb(doc.meta.id)).catch((error) => console.warn("No preview", error));
      await this.released();
    })();
  }

  /** Once, for a new note: a name instead of "Notebook 7". What was written first is the suggestion. */
  async offerName(doc) {
    if (!doc) return;
    const { id, title } = doc.meta, first = [...Object.values(doc.writing).flat().map((l) => l.text), ...doc.items.map((i) => i.text)].find(Boolean) || "";
    await this.updateMeta(id, { unnamed: false });
    toast(`Saved as "${title}".`, { label: "Give It a Name", action: async () => {
      const name = await askText("Name", first.split("\n")[0].replace(/^[\u2610\u2611\u2022]\s*/, "").slice(0, 50) || title);
      if (!name) return;
      await this.updateMeta(id, { title: name });
      await this.library.refresh();
    } });
  }

  // Files --------------------------------------------------------------------------------------------

  async importFiles(folder = "") {
    const files = await pickFiles("*/*");
    await this.take(files, folder);
  }

  async takeIncoming() {
    try {
      const files = await incomingFiles();
      if (!files.length) return;
      const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
      if (pdfs.length) {
        const how = await dialog(pdfs.length === 1 ? pdfs[0].name : `${pdfs.length} PDFs`, "What do you want to do?", [["Cancel", null], ["Take Pages or Snippets", "board"], ["Open to Write On", "open"]]);
        if (!how) return;
        if (how === "board") return await this.piecesToBoard(pdfs);
      }
      if (!this.workspace.root.hidden) await this.showLibrary();
      await this.take(files, "", true);
    } catch (error) {
      this.failed("The file could not be opened", error);
    }
  }

  async take(files, folder, show = false) {
    let last = null;
    const code = [];
    for (const file of files) {
      const vague = !file.type || file.type === "application/octet-stream", kind = vague && /\.pdf$/i.test(file.name) ? "application/pdf" : vague && /\.zip$/i.test(file.name) ? "application/zip" : file.type;
      if (kind === "application/pdf") last = (await this.importPdf(file, folder)) || last;
      else if (/\.nebo\w*$/i.test(file.name) || /nebo/i.test(kind) || (/zip|octet-stream|^$/.test(kind) && (await this.isNebo(file)))) last = (await this.importNebo(file, folder)) || last;
      else if (kind.includes("zip")) await this.restore(file);
      else if (/svg/.test(kind) || /\.svg$/i.test(file.name)) last = (await this.importSvg(file, folder)) || last;
      else if (kind.startsWith("image/")) last = (await this.importPicture(file, folder)) || last;
      else if (/\.(py|c|h|txt|csv|json|md)$/i.test(file.name) && file.size < 2e6) code.push({ name: file.name, text: (await file.text()).replace(/\r\n?/g, "\n") });
      else toast(`"${file.name}" is not a PDF, picture, Nebo file, code or backup.`);
    }
    if (code.length) last = { id: await this.codeOf(code, folder) }; // files that were chosen together belong together
    if (last && (show || files.length === 1 || code.length)) await this.open(last.id);
    else await this.library.refresh();
  }

  // Notes from Nebo ------------------------------------------------------------------------------

  async isNebo(file) {
    try { return openNebo(new Uint8Array(await file.arrayBuffer()), "").length > 0; } catch { return false; }
  }

  neboHelp() {
    return dialog("Notes from Nebo", h("div", { class: "help" },
      h("p", {}, "Your handwriting stays handwriting: every line can be erased, moved and colored here."),
      h("p", {}, h("b", {}, "1. "), "In Nebo (now called MyScript Notes), open the menu of a board or notebook and choose Export, then the Nebo format (.nebo)."),
      h("p", {}, h("b", {}, "2. "), "Share it to Notepad+++, or save it and choose it here. The backup of the whole library (.nebobackup) works as well, in its settings under Backup."),
      h("p", { class: "info" }, "If something is missing afterwards, export the board as SVG and import that. PDFs work, too.")), [["Cancel", null], ["Choose Files", true]]);
  }

  async askNebo(folder = "") {
    if (await this.neboHelp()) await this.take(await pickFiles("*/*"), folder);
  }

  /** One file can hold a single board or a whole library. */
  async importNebo(file, folder = "") {
    try {
      const notes = openNebo(new Uint8Array(await file.arrayBuffer()), file.name.replace(/\.nebo\w*$/i, "") || "Nebo");
      if (!notes.length) throw new Error("No notes were found in it.");
      const chosen = new Set(notes);
      let how = "auto";
      if (notes.length > 1) {
        const list = h("div", { class: "results" }, notes.map((n) => h("label", { class: "tick" }, h("input", { type: "checkbox", checked: true, onchange: (e) => (e.target.checked ? chosen.add(n) : chosen.delete(n)) }), n.folder ? `${n.title}  (${n.folder})` : n.title)));
        const ok = await dialog(`${notes.length} notes from Nebo`, h("div", { class: "find" }, segments([["auto", "As They Are"], ["board", "Whiteboards"], ["notebook", "Notebooks"]], how, (v) => { how = v; }), list), [["Cancel", null], ["Import", true]]);
        if (!ok) return null;
      }
      const totals = { lines: 0, unread: 0, failed: [] };
      let last = null, done = 0;
      for (const entry of chosen) {
        if (chosen.size > 1) toast(`Importing ${++done} of ${chosen.size}...`);
        try {
          const note = entry.read(), kind = how === "auto" ? (note.size || note.pages.length > 1 ? "notebook" : "board") : how, { content, report } = await contentOf(note, kind, { uid, black: BLACK, picture: importImage });
          totals.lines += report.lines;
          totals.unread += report.unread;
          if (report.problems.length || (!content.items.length && report.unread)) totals.failed.push(`${note.title}: ${report.problems[0] || "nothing in it could be read."}`);
          if (!content.items.length && report.problems.length) continue;
          if (!content.items.length && kind === "board") content.pages = [];
          const meta = await store.create(kind, note.title, content, { folder: folder || (chosen.size > 1 ? entry.folder || "Nebo" : "") }), doc = await this.load(meta.id);
          await this.makeThumb(doc).catch(() => {});
          last = meta;
        } catch (error) { totals.failed.push(`${entry.title}: ${error.message}`); }
        await new Promise((resolve) => setTimeout(resolve)); // the screen stays alive
      }
      await this.released();
      if (chosen.size > 1 && !folder) settings.folders = [...new Set([...(settings.folders || []), ...[...chosen].map((n) => n.folder || "Nebo")])];
      await this.library.refresh();
      if (totals.failed.length || totals.unread) {
        await dialog(last ? "Imported, but not everything" : "This could not be imported", h("div", { class: "help" }, last && h("p", {}, `${totals.lines} lines were imported. ${totals.unread ? `${totals.unread} parts are of a kind that cannot be read, such as converted text.` : ""}`),
          totals.failed.slice(0, 8).map((line) => h("p", {}, line)), h("p", {}, "What is missing can be brought over from Nebo as SVG or PDF: open the note there, choose Export, and import that file here.")), [["OK", true]]);
      } else toast(totals.lines === 1 ? "1 line of ink imported." : `${totals.lines} lines of ink imported.`);
      return last;
    } catch (error) {
      this.failed(`"${file.name}" could not be read`, error);
      return null;
    }
  }

  /** Items of an SVG: lines that can be edited, and the pictures in it. */
  async readSvgFile(file) {
    const { items, pictures, skipped } = readSvg(await file.text(), uid, BLACK), shown = [];
    for (const { href, ...place } of pictures) shown.push({ ...(await importImage(blobOf(href))), ...place });
    if (!items.length && !shown.length) return null;
    if (skipped) toast(`${skipped} parts of the drawing could not be read.`);
    return [...shown, ...items];
  }

  async importSvg(file, folder) {
    try {
      const items = await this.readSvgFile(file);
      if (!items) throw new Error("There are no lines in it.");
      return await store.create("board", file.name.replace(/\.svg$/i, "") || "Drawing", { ...newContent("board"), items }, { folder });
    } catch (error) {
      this.failed(`"${file.name}" could not be read`, error);
      return null;
    }
  }

  async importPicture(file, folder) {
    try {
      const content = newContent("notebook", "blank"), page = content.pages[0], item = await importImage(file);
      const scale = Math.min((page.w - 60) / item.w, (page.h - 60) / item.h);
      content.items.push({ ...item, x: 30, y: 30, w: item.w * scale, h: item.h * scale, p: page.id });
      return await store.create("notebook", file.name.replace(/\.\w+$/, "") || "Picture", content, { folder });
    } catch (error) {
      this.failed(`"${file.name}" could not be read`, error);
      return null;
    }
  }

  /** Take parts of PDFs to the whiteboard that is open, or to a new one. */
  async piecesToBoard(files) {
    if (this.workspace.root.hidden || !this.workspace.doc.isBoard) {
      if (!this.workspace.root.hidden) await this.showLibrary();
      await this.create("board", this.library.folder);
    }
    await this.workspace.insertFiles(files);
  }

  /** One PDF, from the tablet or from the library, to take questions from. */
  async choosePaper(title) {
    const meta = await this.chooseDocument(title, (d) => !["board", "exam"].includes(d.kind) && !d.deleted, "From This Tablet...");
    if (!meta) return null;
    if (meta !== "new") return { title: meta.title, doc: await this.load(meta.id) };
    const [file] = await pickFiles("application/pdf", false);
    return file ? this.borrow(file) : null;
  }

  // Exams: the paper on its own whiteboard, and one more for each question --------------------------------

  async newExam(source = null, folder = "") {
    const from = source || (await this.choosePaper("Which exam paper?"));
    if (!from?.doc) return;
    const plan = await this.planExam(from);
    if (!plan) return from.release?.();
    toast("Preparing the paper...");
    try {
      const { doc } = from, groups = [];
      let file = null;
      if (from.borrowed) file = await store.addFile(from.blob, from.title);
      for (const page of doc.pages) {
        const [piece, ...notes] = await cutOut(doc, page);
        groups.push([file ? { ...piece, file } : piece, ...notes]);
      }
      const title = await this.freeTitle(plan.title || from.title), content = { ...newContent("board"), items: sheets(groups) };
      const meta = await store.create("exam", title, content, { folder, pages: doc.pages.length, cards: plan.cards, ...(plan.minutes ? { timer: { minutes: plan.minutes, left: plan.minutes * 60, on: false } } : {}) });
      if (!this.workspace.root.hidden) await this.showLibrary();
      await this.open(meta.id);
      const { workspace } = this;
      workspace.editor.setTool("snip");
      workspace.showTools();
      workspace.arrange();
      this.lookAtPaper();
      if (plan.find) await this.findQuestions();
    } catch (error) {
      this.failed("The exam could not be made", error);
    } finally {
      from.release?.();
    }
  }

  /** How the exam should be: everything on one screen. Resolves to { title, find, cards, minutes } or null. */
  async planExam(from) {
    const pages = from.doc.pages, plan = { find: pages.every((p) => p.pdf), cards: "column", minutes: 0 }, canFind = plan.find;
    const canvas = h("canvas", { width: 300, height: Math.round((300 * pages[0].h) / pages[0].w) }), name = h("input", { type: "text", value: from.title, "aria-label": "Name of the exam" }), ways = h("div", { class: "plan-ways" });
    const row = (label, build) => { const place = h("div", {}), show = () => place.replaceChildren(build(show)); show(); return h("div", { class: "plan-row" }, h("span", {}, label), place); };
    const way = (find, picture, title, text) => button([icon(picture), h("span", {}, h("b", {}, title), h("small", {}, text))], () => { plan.find = find; showWays(); }, { class: plan.find === find ? "on" : "", "aria-pressed": String(plan.find === find), disabled: find && !canFind });
    const showWays = () => ways.replaceChildren(way(true, "search", "Find Questions", "By their numbers, all at once"), way(false, "snip", "I Cut Them Out", "Drag over each question"));
    showWays();
    (async () => { if (pages[0].pdf) await previewPdf(pages[0].pdf, 420); const k = canvas.width / pages[0].w, ctx = canvas.getContext("2d"); ctx.setTransform(k, 0, 0, k, 0, 0); drawPage(ctx, from.doc, pages[0], { pixels: k }); })().catch(() => {});
    const made = await dialog("New exam", h("div", { class: "plan" }, h("div", { class: "plan-page" }, canvas, h("small", {}, `${pages.length} ${pages.length === 1 ? "page" : "pages"}`)), h("div", { class: "plan-form" },
      name, h("h3", {}, "Each question gets its own whiteboard"), ways,
      row("Show them", (show) => segments([["column", "In a Column"], ["beside", "Beside the Question"]], plan.cards, (v) => { plan.cards = v; show(); })),
      row("Time limit", (show) => segments([[0, "None"], [60, "60"], [90, "90"], [120, "120 min"]], plan.minutes, (v) => { plan.minutes = v; show(); })))), [["Cancel", false], ["Create Exam", true]], "wide");
    return made ? { ...plan, title: name.value.trim() } : null;
  }

  /** Cards as high as their whiteboards need, and in the color of their state. Not a step to undo. */
  fitCards(paper) {
    const cards = cardsOf(paper), docs = new Map(cards.map((c) => [c.doc, this.open_.get(c.doc)?.doc])), heights = new Map([...docs].map(([id, doc]) => [id, doc ? heightFor(doc.extent()) : cards.find((c) => c.doc === id).h]));
    const placed = placedCards(cards, paperBox(paper), paper.meta.cards, heights), change = (i) => {
      const to = placed.get(i.id), c = i.of && COLOR[docs.get(i.of)?.meta.state || ""];
      if (to && ["x", "y", "w", "h"].some((k) => Math.abs(to[k] - i[k]) > 0.5)) return { ...i, x: to.x, y: to.y, w: to.w, h: to.h };
      return c && docs.get(i.of) && i.c !== c ? { ...i, c } : i;
    };
    if (paper.items.some((i) => change(i) !== i)) paper.patch((items) => items.map(change));
  }

  /** The first page at the top, as wide as it is easy to read, with room for the cards. */
  lookAtPaper(box = null) {
    const { editor, taken: [left, right] } = this.workspace, width = editor.width - left - right, paper = paperBox(editor.doc), at = box || { x: paper.x, y: paper.y, w: paper.w, h: 1 }, scale = Math.min(1.5, (width - (box ? 80 : 40)) / (paper.w + (box ? 60 : 400)));
    const view = { scale, x: left + (box ? (width - paper.w * scale) / 2 : Math.max(20, (width - (paper.w + 400) * scale) / 2)) - paper.x * scale, y: editor.top + 10 - at.y * scale };
    editor.glide(view, 320);
  }

  /** The exam paper that a whiteboard belongs to, or that it is. */
  paperOf(doc) {
    return doc?.meta.kind === "exam" ? doc : doc?.meta.exam ? this.linked(doc.meta.exam, () => this.workspace.doc === doc && this.workspace.showTools()) || null : null;
  }

  /** A question with its own whiteboard. With `same`, the piece is added to a question there is already. */
  async addQuestion(paper, boxes, { name = null, same = null, quiet = false } = {}) {
    const cards = cardsOf(paper), pieces = cutBoard(paper, boxes);
    if (!pieces.length) return toast("There is nothing of the paper in it.");
    if (same) {
      const doc = await this.load(same.doc), all = doc.items.filter((i) => i.lock && i.question).reduce((b, i) => union(b, boundsOf(i)), null);
      const down = all ? all.y + all.h + 4 : 0;
      doc.add(pieces.map((i) => ({ ...moved(i, all?.x || 0, down), lock: true, question: true })));
      await this.save(this.open_.get(same.doc));
      paper.add(boxes.map((box) => frameOf(box, same.q.name, same.doc)));
      return same.doc;
    }
    const label = name || nextName(cards), content = { ...newContent("board"), items: pieces.map((i) => ({ ...i, lock: true, question: true })) };
    const id = uid();
    (this.making ??= new Set()).add(id); // not to be taken for one whose card was removed
    const meta = await store.create("board", `Question ${label}`, content, { id, folder: paper.meta.folder, exam: paper.meta.id, state: "" });
    await this.load(meta.id);
    const card = { id: uid(), t: "pdf", doc: meta.id, page: 0, x: 0, y: 0, w: 1, h: 1, lock: true, q: { name: label, box: boxes[0] } };
    const heights = new Map([...cards.map((c) => [c.doc, c.h]), [meta.id, heightFor(this.open_.get(meta.id).doc.extent())]]), placed = placedCards([...cards, card], paperBox(paper), paper.meta.cards, heights);
    paper.apply({ items: [...paper.items.map((i) => placed.get(i.id) || i), ...boxes.map((box) => frameOf(box, label, meta.id)), placed.get(card.id)] });
    this.making.delete(id);
    if (!quiet) toast(`Question ${label} has its own whiteboard.`, { label: "Open", action: () => this.openQuestion(meta.id) });
    return meta.id;
  }

  /** Looks for the numbers of the questions on all pages of the paper. */
  async findQuestions() {
    const paper = this.workspace.doc, pages = paper.items.filter((i) => i.sheet && i.t === "clip").sort((a, b) => a.y - b.y), have = new Set(cardsOf(paper).map((c) => c.q.name));
    toast("Looking for questions...");
    try {
      const found = (await findIn(pages.map((i) => ({ w: i.w, h: i.h, pdf: { file: i.file, page: i.page } })))).filter(({ name }) => !have.has(name));
      for (const { name, areas } of found) await this.addQuestion(paper, areas.map(({ page, box }) => ({ x: pages[page].x + box.x, y: pages[page].y + box.y, w: box.w, h: box.h })), { name, quiet: true });
      toast(found.length ? `${found.length} questions found. Each has its own whiteboard.` : "No questions were found by themselves. Drag over them instead.");
      if (this.workspace.doc === paper) { this.lookAtPaper(); this.workspace.showTools(); }
    } catch (error) {
      this.failed("The questions could not be read", error);
    }
  }

  cardView(editor, card) {
    const [left, right] = this.workspace.taken, width = editor.width - left - right, scale = Math.min((width - 80) / card.w, (editor.height - 80) / card.h);
    return { scale, x: left + width / 2 - (card.x + card.w / 2) * scale, y: editor.height / 2 - (card.y + card.h / 2) * scale };
  }

  /** From the paper, or from another question, to the whiteboard of a question. */
  async openQuestion(id) {
    const { workspace } = this, pane = workspace.active, before = workspace.doc, paper = this.paperOf(before), doc = await this.load(id);
    if (!doc || doc === before) return;
    const card = paper && cardsOf(paper).find((c) => c.doc === id), { editor } = workspace, show = () => {
      workspace.editor.finishText();
      doc.view ||= this.questionView(editor, doc);
      workspace.open(doc);
      if (doc.view.fresh) workspace.editor.glide(this.questionView(editor, doc), 1);
      this.makeThumb(before).catch(() => {});
    };
    if (editor.tool === "snip") editor.setTool("pen");
    if (before !== paper || !card) { if (paper && !pane.stack.length) pane.stack.push({ id: paper.meta.id, view: paper.view, item: card?.id }); if (pane.stack.length) pane.stack[pane.stack.length - 1].item = card?.id; return show(); }
    pane.stack.push({ id: paper.meta.id, view: { ...editor.view }, item: card.id });
    editor.select([]);
    editor.glide(this.cardView(editor, card), 260, () => { if (editor.doc === paper) show(); });
  }

  /** The question at the top, with all the room below it for the answer. */
  questionView(editor, doc) {
    const box = doc.items.filter((i) => i.question).reduce((b, i) => union(b, boundsOf(i)), null) || { x: 0, y: 0, w: 595, h: 300 }, [left, right] = this.workspace.taken, width = editor.width - left - right, scale = Math.min(1.5, (width - 60) / box.w, (editor.height * 0.6) / box.h);
    return { scale, x: left + width / 2 - (box.x + box.w / 2) * scale, y: editor.top + 14 - box.y * scale, fresh: true };
  }

  /** To the paper, at the place of the question that is open. */
  async openPaper() {
    const { workspace } = this, paper = this.paperOf(workspace.doc);
    if (!paper || paper === workspace.doc) return;
    const step = workspace.active.stack.pop();
    if (step) await this.backToBoard(step); else await this.switchTo(paper.meta.id);
  }

  async arrangeCards(side) {
    const paper = this.workspace.doc;
    await this.updateMeta(paper.meta.id, { cards: side });
    paper.replace(placedCards(cardsOf(paper), paperBox(paper), side, new Map(cardsOf(paper).map((c) => [c.doc, c.h]))));
  }

  async setState(id, state) {
    await this.load(id);
    const saved = this.updateMeta(id, { state }); // it is seen at once
    const paper = this.paperOf(this.workspace.doc);
    if (paper) this.fitCards(paper);
    this.workspace.showTools();
    this.workspace.editor.redraw();
    await saved;
  }

  async renameQuestion(card) {
    const paper = this.paperOf(this.workspace.doc), name = (await askText("Question", card.q.name, { placeholder: "3a, or Integrals" }))?.trim();
    if (!name) return;
    paper.replace(new Map(paper.items.filter((i) => i.id === card.id || i.of === card.doc).map((i) => [i.id, i.of ? { ...i, label: name } : { ...i, q: { ...i.q, name } }])));
    await this.load(card.doc);
    await this.updateMeta(card.doc, { title: /^\d+\w?$/.test(name) ? `Question ${name}` : name });
    this.workspace.showTools();
  }

  async removeQuestion(card) {
    const paper = this.paperOf(this.workspace.doc), away = new Set([card.id, ...paper.items.filter((i) => i.of === card.doc).map((i) => i.id)]);
    if (this.workspace.doc !== paper) await this.openPaper();
    const rest = cardsOf(paper).filter((c) => c.id !== card.id), placed = placedCards(rest, paperBox(paper), paper.meta.cards, new Map(rest.map((c) => [c.doc, c.h])));
    paper.apply({ items: paper.items.filter((i) => !away.has(i.id)).map((i) => placed.get(i.id) || i) });
    toast(`"${this.open_.get(card.doc)?.doc.meta.title || "Question"}" was removed.`, { label: "Undo", action: () => paper.undo() });
  }

  /** Whiteboards whose card was removed go to the trash, and come back if that is undone. */
  async followCards(paper) {
    const docs = await store.docs(), cards = new Set(cardsOf(paper).map((c) => c.doc));
    for (const meta of docs) if (meta.exam === paper.meta.id && !this.making?.has(meta.id) && !paper.meta.deleted && Boolean(meta.deleted) === cards.has(meta.id)) await this.updateMeta(meta.id, { deleted: cards.has(meta.id) ? 0 : Date.now() });
  }

  /** Practice with an exam paper: a new whiteboard shows one question after the other. */
  async practiceExam(paper = null, folder = "") {
    const opened = [], choose = async (title) => {
      const source = await this.choosePaper(title);
      if (source) opened.push(source);
      return source;
    };
    const from = paper || (await choose("Which exam paper?"));
    if (!from) return;
    const result = await setUpExam(from, () => choose("Where are the solutions?"));
    if (result) {
      const content = { ...newContent("board"), exam: result.exam };
      const doc = await store.create("board", await this.freeTitle(`Practice: ${result.title}`), content, { folder });
      if (!this.workspace.root.hidden) await this.showLibrary();
      await this.open(doc.id);
    }
    opened.forEach((source) => source.release?.());
  }

  /** A PDF to look at and take parts from, without storing it. */
  async borrow(file) {
    try {
      if (file.size > 3e6) toast("Opening the PDF...");
      const bytes = await file.arrayBuffer(), id = `borrowed-${uid()}`, blob = new Blob([bytes], { type: "application/pdf" });
      const sizes = await inspectPdf(bytes, this.askPassword);
      const pages = sizes.map(({ w, h: height, night }, page) => ({ id: uid(), w, h: height, paper: "blank", pdf: { file: id, page, night } }));
      const title = file.name.replace(/\.pdf$/i, "");
      return { title, blob, borrowed: id, release: borrowPdf(id, blob), doc: new Doc({ id, kind: "pdf", title }, { layout: "pages", pages, items: [] }) };
    } catch (error) {
      this.failed(`"${file.name}" could not be opened`, error);
      return null;
    }
  }

  askPassword(again) {
    return askText(again ? "Wrong password. Try again" : "Password of this PDF", "", { type: "password" });
  }

  /** Store a PDF and return pages that show it. */
  async readPdf(file, name) {
    try {
      const bytes = await file.arrayBuffer();
      const sizes = await inspectPdf(bytes, this.askPassword);
      const id = await store.addFile(new Blob([bytes], { type: "application/pdf" }), name);
      return sizes.map(({ w, h: height, night }, page) => ({ id: uid(), w, h: height, paper: "blank", pdf: { file: id, page, night } }));
    } catch (error) {
      this.failed(`"${name}" could not be opened`, error);
      return null;
    }
  }

  async importPdf(file, folder = "", name = file.name) {
    const pages = await this.readPdf(file, name);
    if (!pages) return null;
    const meta = await store.create("pdf", name.replace(/\.pdf$/i, ""), { layout: "pages", pages, items: [] }, { folder });
    const doc = await this.load(meta.id);
    await this.makeThumb(doc).catch(() => {});
    return meta;
  }

  async deliver(name, type, bytes, how) {
    const writer = new FileWriter(name, type);
    writer.write(bytes);
    if (await writer.finish(how)) toast(how === "save" ? "Saved." : "Ready.");
  }

  async backup() {
    await this.saveAll();
    const writer = new FileWriter(`Notepad+++ backup ${new Date().toISOString().slice(0, 10)}.zip`, "application/zip");
    try {
      await writeBackup(writer, (n, all) => toast(`Backing up ${n} of ${all}...`));
      if (await writer.finish("save")) {
        settings.lastBackup = Date.now();
        toast("The backup is saved.");
      }
    } catch (error) {
      writer.cancel();
      this.failed("The backup could not be made", error);
    }
  }

  async restore(file) {
    try {
      await this.saveAll();
      const { count, folders } = await readBackup(file);
      settings.folders = [...new Set([...(settings.folders || []), ...folders])];
      await this.library.refresh();
      toast(count === 1 ? "1 document restored." : `${count} documents restored.`);
      this.previews();
    } catch (error) {
      this.failed("The backup could not be restored", error);
    }
  }

  /** Previews are not part of a backup; make the missing ones. */
  async previews() {
    for (const { id } of await store.docs()) {
      if (await store.thumb(id)) continue;
      const doc = await this.load(id);
      if (doc) await this.makeThumb(doc).catch(() => {});
    }
    await this.released();
    if (!this.library.root.hidden) await this.library.refresh();
  }

  async chooseDocument(title, filter, create = "") {
    const docs = (await store.docs()).filter((d) => !d.deleted && (d.kind !== "code" || filter === every) && filter(d)).sort((a, b) => b.modified - a.modified);
    return new Promise((resolve) => {
      const list = h("div", { class: "results" }), search = h("input", { type: "search", placeholder: "Search" });
      let chosen = null;
      const show = () => list.replaceChildren(...docs.filter((d) => `${d.title}\n${d.folder}`.toLowerCase().includes(search.value.toLowerCase())).slice(0, 200)
        .map((d) => button([icon(d.kind), h("span", { class: "text" }, d.exam || d.folder ? `${d.title}  (${docs.find((e) => e.id === d.exam)?.title || d.folder || "exam"})` : d.title)], () => { chosen = d; closeTop(); }, { class: "entry" })));
      search.addEventListener("input", show);
      show();
      if (!docs.length) list.append(h("p", {}, "There are no other documents yet."));
      dialog(title, h("div", { class: "find" }, search, create && button(create, () => { chosen = "new"; closeTop(); }, { class: "chip" }), list), [["Cancel", null]]).then(() => resolve(chosen));
    });
  }

  /** Ready layouts for all notes, and the way to an own one. */
  layoutChoice() {
    const area = innerWidth > innerHeight ? { w: 1280, h: 800 } : { w: 800, h: 1280 }, row = h("div", { class: "design-presets" });
    const show = () => row.replaceChildren(...PRESETS.map(([id, name, preset]) => {
      const ready = preset && readyLayout(preset, settings), on = JSON.stringify(settings.layout) === JSON.stringify(ready);
      return button([layoutPicture(preset, area, 62), h("span", {}, name)], () => { settings.layout = ready; show(); }, { class: on ? "on" : "", "data-preset": id, "aria-pressed": String(on) });
    }));
    show();
    return h("div", { class: "layout-choice" }, row, button("Design Layout...", async () => {
      closeTop();
      if (this.workspace.root.hidden) {
        const [recent] = (await store.docs()).filter((d) => !d.deleted).sort((a, b) => b.modified - a.modified);
        if (recent) await this.open(recent.id); else await this.create("board");
      }
      this.workspace.design();
    }));
  }

  showSettings() {
    const check = (key, label) => h("label", {}, h("input", { type: "checkbox", checked: settings[key], onchange: (e) => { settings[key] = e.target.checked; } }), label);
    const select = (key, label, options) => h("label", {}, `${label} `, h("select", { onchange: (e) => { settings[key] = e.target.value; } },
      options.map(([value, text]) => h("option", { value, selected: settings[key] === value }, text))));
    const known = languages();
    dialog("Settings", h("div", { class: "settings" },
      h("h3", {}, "Look"),
      select("theme", "Colors:", [["dark", "Dark"], ["light", "Light"], ["system", "Like the tablet"]]), check("darkPages", "Dark pages (saved and shared files stay white)"), check("darkPdf", "Dark PDFs as well (turns their colors around)"), check("motion", "Smooth transitions"),
      select("ground", "Background of whiteboards:", Object.entries(GROUNDS)),
      h("h3", {}, "Layout"),
      this.layoutChoice(),
      h("h3", {}, "Adjustments to what I draw"),
      h("p", { class: "info" }, "With everything off, a line stays exactly where the pen was."),
      select("calm", "Smoothing of lines:", [["off", "Off"], ["light", "Light"], ["normal", "Normal"], ["strong", "Strong"]]),
      check("holdShapes", "Hold the pen still to get a clean shape"), check("snapMarker", "Marker follows the text of PDFs"),
      h("h3", {}, "Writing"),
      check("penCursor", "Show where the pen is while it hovers above the screen"),
      select("touch", "Pressure of my hand:", [["soft", "I write lightly"], ["normal", "Normal"], ["firm", "I press firmly"], ["off", "Ignore, even lines"]]),
      nativePen.there && check("directInk", "Fastest pen (Android draws the line itself)"), check("ahead", "Draw slightly ahead of the pen (less delay)"),
      select("side", "Favorite pens:", [["left", "On the left"], ["right", "On the right"]]),
      select("finger", "Draw with a finger:", [["auto", "Until I use a pen"], ["on", "Always"], ["off", "Never"]]),
      check("scratch", "Scribble over something to delete it"),
      h("h3", {}, "Open notes"), check("resume", "After a break, go on where I was"), canStayAwake && check("awake", "Keep the screen on while a note is open"),
      check("endless", "Always keep an empty page at the end of a notebook"), canRecognize() && check("preview", "Show my handwriting as text while I write"),
      canRecognize() ? select("language", "Language of my handwriting:", known) : h("p", { class: "info" }, "Handwriting recognition is not available here."),
      h("h3", {}, "Your notes"),
      h("div", { class: "row" }, button("Back Up Everything...", () => { closeTop(); this.backup(); }),
        button("Restore a Backup...", async () => { closeTop(); const [file] = await pickFiles(".zip,application/zip", false); if (file) await this.restore(file); })),
      h("p", { class: "info" }, "Your notes are stored only on this tablet. Removing the app deletes them, so make a backup now and then."),
    ), [["Close", true]]);
  }
}

const app = new App();
window.npp = Object.assign(app, { settings });
app.start().catch((error) => app.failed("The app could not start properly", error));
