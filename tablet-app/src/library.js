// The start screen: all documents, folders, search and trash.

import { PAPERS } from "./doc.js";
import { settings } from "./settings.js";
import { store } from "./store.js";
import { icon } from "./icons.js";
import { askText, button, colorDots, dialog, h, iconButton, menu, pickFiles, popover, toast } from "./ui.js";

const KINDS = { notebook: "Notebook", board: "Whiteboard", pdf: "PDF", exam: "Exam" };
const DAY = 864e5;
const COVERS = ["#2f5da8", "#c4553b", "#3b8a5a", "#7a4fa3", "#d09a2c", "#2b8c99", "#b8477a", "#4a5568"];

export class Library {
  constructor(app) {
    this.app = app;
    this.place = "all"; // all, favorites, trash or "folder:<name>"
    this.query = "";
    this.sort = settings.sort || "modified";
    this.chosen = null; // Set of ids while selecting
    this.urls = [];
    this.search = h("input", { type: "search", placeholder: "Search names, text and handwriting", onfocus: () => this.readWords(true), oninput: () => { this.query = this.search.value; this.showGrid(); this.readWords(); } });
    this.bar = h("div", { class: "bar" });
    this.side = h("nav", { class: "side", "aria-label": "Library" });
    this.grid = h("div", { class: "grid" });
    this.add = iconButton("plus", "New", (e) => this.newMenu(e.currentTarget), { class: "add main" });
    this.root = h("section", { class: "library" }, h("div", { class: "columns" }, this.side, h("div", { class: "stage" }, this.bar, this.grid)), this.add);
  }

  get folders() {
    const names = new Set(settings.folders || []);
    for (const doc of this.docs) if (doc.folder && !doc.deleted) names.add(doc.folder);
    return [...names].sort((a, b) => a.localeCompare(b));
  }

  get folder() {
    return this.place.startsWith("folder:") ? this.place.slice(7) : "";
  }

  async refresh() {
    this.docs = await store.docs();
    const old = this.docs.filter((d) => d.deleted && Date.now() - d.deleted > 30 * DAY).map((d) => d.id);
    if (old.length) {
      await store.purge(old);
      this.docs = this.docs.filter((d) => !old.includes(d.id));
    }
    this.words = null;
    this.show();
    await this.readWords();
  }

  /** What is written in all notes is only read when one searches. */
  async readWords(soon = false) {
    if ((!this.query && !soon) || this.words) return;
    const { docs } = this, words = await store.words(docs);
    if (docs !== this.docs) return;
    this.words = new Map([...words].map(([id, text]) => [id, text.toLowerCase()]));
    if (this.query) this.showGrid();
  }

  visible() {
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (doc, name, word) => name.includes(word) || Boolean(this.words?.get(doc.id)?.includes(word));
    const inFolder = (doc) => doc.folder === this.folder || doc.folder.startsWith(`${this.folder}/`);
    const docs = this.docs.filter((doc) => {
      if (Boolean(doc.deleted) !== (this.place === "trash")) return false;
      // Whiteboards of questions belong to their exam; the search finds them everywhere
      if (this.examShown) return doc.id !== this.examShown && doc.exam === this.examShown && (!words.length || words.every((w) => has(doc, doc.title.toLowerCase(), w)));
      if (this.place === "trash" ? doc.exam && this.parent(doc)?.deleted === doc.deleted : doc.exam && this.parent(doc) && !words.length && !(this.place === "favorites" && doc.fav)) return false;
      if (this.place === "exams" && doc.kind !== "exam" && !doc.exam) return false;
      if (this.place === "favorites" && !doc.fav) return false;
      if (this.folder && !inFolder(doc)) return false;
      const name = `${doc.title}\n${doc.folder}`.toLowerCase();
      return words.every((word) => has(doc, name, word));
    });
    return docs.sort(this.sort === "title" ? (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }) : (a, b) => b[this.sort] - a[this.sort]);
  }

  show() {
    this.showBar();
    this.showSide();
    this.showGrid();
  }

  showBar() {
    this.add.hidden = Boolean(this.chosen) || this.place === "trash";
    if (this.chosen) {
      const count = this.chosen.size, any = { disabled: !count }, trash = this.place === "trash";
      this.bar.replaceChildren(
        button("Done", () => this.choose(null)), h("strong", {}, `${count} selected`), h("span", { class: "space" }),
        button("Select All", () => this.choose(new Set(this.visible().map((d) => d.id)))),
        ...(trash
          ? [button("Restore", () => this.change({ deleted: 0 }), any), button("Delete Forever", () => this.purge(), { ...any, class: "danger" })]
          : [
            button("Move...", (e) => this.moveMenu(e.currentTarget, [...this.chosen]), any),
            button("Favorite", () => this.change({ fav: true }), any),
            button("Duplicate", () => this.duplicate([...this.chosen]), any),
            button("Delete", () => this.change({ deleted: Date.now() }, "Moved to the trash."), { ...any, class: "danger" }),
          ]),
      );
      return;
    }
    if (this.bar.contains(this.search)) return; // putting the field in again would take the keyboard away while one types
    this.bar.replaceChildren(
      h("label", { class: "search" }, icon("search"), this.search), h("span", { class: "space" }),
      iconButton("import", "Import", () => this.app.importFiles(this.folder)),
      iconButton("select", "Select", () => this.choose(new Set())),
      iconButton("more", "View", (e) => this.viewMenu(e.currentTarget)),
    );
  }

  newMenu(anchor) {
    menu(anchor, [
      { icon: "notebook", label: "Notebook", action: () => this.app.create("notebook", this.folder) },
      { icon: "board", label: "Whiteboard", action: () => this.app.create("board", this.folder) },
      { icon: "exam", label: "Exam...", action: () => this.app.newExam(null, this.folder) },
      { icon: "pdf", label: "PDF to write on...", action: () => this.app.importFiles(this.folder) },
      { icon: "exam", label: "Practice an exam paper...", action: () => this.app.practiceExam(null, this.folder) },
      { icon: "snip", label: "Whiteboard from parts of PDFs...", action: async () => { const files = await pickFiles("application/pdf"); if (files.length) await this.app.piecesToBoard(files); } },
      { icon: "import", label: "Notes from Nebo...", action: () => this.app.askNebo(this.folder) },
      "-", { icon: "folder", label: "Collection...", action: () => this.newFolder() },
      { label: `Paper: ${PAPERS[settings.paper]}...`, action: () => menu(anchor, Object.entries(PAPERS).map(([key, label]) => ({ label, checked: settings.paper === key, action: () => { settings.paper = key; this.newMenu(anchor); } }))) },
    ]);
  }

  viewMenu(anchor) {
    const sort = (key, label) => ({ label, checked: this.sort === key, action: () => { this.sort = settings.sort = key; this.show(); } });
    menu(anchor, [
      sort("modified", "Last changed first"), sort("created", "Newest first"), sort("title", "By name"), "-",
      { icon: "notebook", label: "Notebook Covers", checked: settings.covers, action: () => { settings.covers = !settings.covers; this.show(); } },
      { label: "Dark Mode", checked: settings.theme === "dark", action: () => { const dark = settings.theme !== "dark"; settings.theme = dark ? "dark" : "light"; settings.darkPages = dark; } },
      { icon: "list", label: "As a List", checked: Boolean(settings.list), action: () => { settings.list = !settings.list; this.show(); } }, "-",
      { icon: "hint", label: "Gestures...", action: () => this.app.workspace.gestures() },
      { icon: "settings", label: "Settings...", action: () => this.app.showSettings() },
    ]);
  }

  showSide() {
    const entry = (place, label, count, depth = 0, picture = "folder") => {
      const element = button([icon(picture), h("span", { class: "text" }, label)], () => { this.place = place; this.chosen = null; this.show(); }, {
        class: this.place === place ? "on" : "", "aria-current": this.place === place ? "page" : undefined, style: { paddingLeft: `${12 + depth * 16}px` },
      });
      element.append(h("span", { class: "count" }, String(count)));
      return element;
    };
    const live = this.docs.filter((d) => !d.deleted && !(d.exam && this.parent(d)));
    const folders = this.folders.map((name) => {
      const parts = name.split("/");
      const element = entry(`folder:${name}`, parts[parts.length - 1], live.filter((d) => d.folder === name || d.folder.startsWith(`${name}/`)).length, parts.length - 1);
      element.addEventListener("contextmenu", (e) => { e.preventDefault(); this.folderMenu(element, name); });
      const color = settings.folderColors?.[name];
      if (color) Object.assign(element.querySelector(".icon").style, { color, fill: `${color}55` });
      return element;
    });
    this.side.replaceChildren(...[
      h("div", { class: "brand" }, h("img", { src: "logo.png", alt: "", draggable: false }), h("strong", {}, "Notepad+++")),
      entry("all", "All", live.length, 0, "all"), entry("favorites", "Favorites", live.filter((d) => d.fav).length, 0, "star"),
      live.some((d) => d.kind === "exam") && entry("exams", "Exams", live.filter((d) => d.kind === "exam").length, 0, "exam"),
      h("h3", {}, "Collections", button("+", () => this.newFolder(), { "aria-label": "New collection" })), ...folders,
      h("span", { class: "space" }), h("div", { class: "side-foot" }, this.app.todo.note(), entry("trash", "Trash", this.docs.filter((d) => d.deleted && !(d.exam && this.parent(d)?.deleted === d.deleted)).length, 0, "trash")),
    ].filter(Boolean));
  }

  showGrid() {
    this.grid.classList.toggle("list", Boolean(settings.list));
    const old = this.urls;
    setTimeout(() => old.forEach((url) => URL.revokeObjectURL(url)), 10000); // some may still be loading
    this.urls = [];
    const docs = this.visible();
    const cards = docs.map((doc) => this.card(doc));
    const title = this.folder.replaceAll("/", " / ") || { all: "All notes", favorites: "Favorites", exams: "Exams", trash: "Trash" }[this.place] || this.docs.find((d) => d.id === this.examShown)?.title || "All notes";
    this.grid.replaceChildren(h("div", { class: "heading" }, h("h1", {}, title), this.folder && iconButton("more", "Collection options", (e) => this.folderMenu(e.currentTarget, this.folder)) || ""), ...cards);
    if (!docs.length) {
      const text = this.query ? "Nothing found." : this.place === "trash" ? "The trash is empty." : "Nothing here yet.";
      this.grid.append(h("div", { class: "empty" }, this.place === "all" && !this.query && h("img", { class: "logo", src: "logo.png", alt: "Notepad+++", draggable: false }), h("p", {}, text), !this.query && this.place !== "trash" && h("div", { class: "row" },
        button("New Notebook", () => this.app.create("notebook", this.folder), { class: "main" }),
        button("New Whiteboard", () => this.app.create("board", this.folder)), button("Import PDF", () => this.app.importFiles(this.folder)))));
    }
  }

  card(doc) {
    const chosen = this.chosen?.has(doc.id);
    const cover = doc.kind === "notebook" && settings.covers && !settings.list, picture = h("div", { class: `thumb ${doc.kind === "exam" ? "board" : doc.kind}${cover ? " cover-page" : ""}`, "data-id": doc.id });
    if (cover) {
      picture.style.background = doc.color || COVERS[parseInt(doc.id.slice(0, 6), 16) % COVERS.length];
      picture.append(h("span", { class: "plate" }, doc.title));
    } else this.showThumb(doc.id, picture);
    const when = daysAgo(doc.modified), part = doc.exam && this.parent(doc), parts = doc.kind === "exam" ? this.docs.filter((d) => d.exam === doc.id && !d.deleted) : [], what = part ? `${part.title}${doc.state === "done" ? ", done" : doc.state === "again" ? ", practice again" : ""}` : doc.kind === "exam" ? `${parts.length} question${parts.length === 1 ? "" : "s"}${parts.some((d) => d.state === "done") ? `, ${parts.filter((d) => d.state === "done").length} done` : ""}` : doc.kind === "board" ? KINDS.board : `${doc.pages} ${doc.pages === 1 ? "page" : "pages"}`;
    const element = h("button", {
      type: "button", class: `card${chosen ? " on" : ""}`, "aria-pressed": this.chosen ? String(Boolean(chosen)) : undefined,
      onclick: () => {
        if (this.chosen) this.toggle(doc.id);
        else if (doc.deleted) this.trashMenu(element, doc);
        else this.app.open(doc.id, { from: picture });
      },
      oncontextmenu: (e) => { e.preventDefault(); if (!this.chosen && !doc.deleted) this.docMenu(element, doc); },
    }, h("span", { class: "kind" }, icon(doc.kind)), picture, h("span", { class: "title" }, doc.fav ? "\u2605 " : "", doc.title), parts.length > 0 && !settings.list && h("span", { class: "progress" }, [...parts].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })).map((d) => h("i", { class: d.state || "" }))), h("span", { class: "info" }, `${settings.list && doc.kind !== "board" ? `${KINDS[doc.kind]}, ` : ""}${what}, ${when}${settings.list && doc.folder ? `, ${doc.folder.replaceAll("/", " / ")}` : ""}`));
    return element;
  }

  async showThumb(id, picture = this.grid.querySelector(`[data-id="${id}"]`)) {
    const blob = picture && !picture.classList.contains("cover-page") && (await store.thumb(id));
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    this.urls.push(url);
    picture.replaceChildren(h("img", { src: url, alt: "", draggable: false }));
  }

  choose(chosen) {
    this.chosen = chosen;
    this.show();
  }

  toggle(id) {
    if (!this.chosen.delete(id)) this.chosen.add(id);
    this.showBar();
    this.showGrid();
  }

  docMenu(anchor, doc) {
    const only = [doc.id];
    menu(anchor, [
      doc.kind === "exam" && { icon: "board", label: "Whiteboards of the Questions", action: () => { this.place = `exam:${doc.id}`; this.show(); } },
      { label: "Rename...", action: () => this.rename(doc) },
      { label: doc.fav ? "Remove from Favorites" : "Add to Favorites", action: () => this.change({ fav: !doc.fav }, "", only) },
      doc.kind === "notebook" && { icon: "notebook", label: "Cover...", action: () => popover(anchor, (close) => colorDots(COVERS, doc.color, (color) => { close(); this.change({ color }, "", only); }, (c) => c)) },
      { label: "Move...", action: () => this.moveMenu(anchor, only) },
      { label: "Duplicate", action: () => this.duplicate(only) },
      { label: "Select", action: () => this.choose(new Set(only)) },
      "-", { label: "Delete", danger: true, action: () => this.change({ deleted: Date.now() }, "Moved to the trash.", only) },
    ]);
  }

  trashMenu(anchor, doc) {
    menu(anchor, [
      { label: "Restore", action: () => this.change({ deleted: 0 }, "", [doc.id]) },
      { label: "Delete Forever...", danger: true, action: () => this.purge([doc.id]) },
    ]);
  }

  moveMenu(anchor, ids) {
    menu(anchor, [
      { label: "No collection", action: () => this.change({ folder: "" }, "", ids) },
      ...this.folders.map((name) => ({ label: name.replaceAll("/", " / "), action: () => this.change({ folder: name }, "", ids) })), "-",
      { label: "New Collection...", action: async () => { const name = await this.newFolder(false); if (name) this.change({ folder: name }, "", ids); } },
    ]);
  }

  async newFolder(show = true) {
    const name = cleanFolder(await askText("New collection", this.folder ? `${this.folder}/` : "", { placeholder: "Name, or Name/Subcollection" }));
    if (!name) return null;
    settings.folders = [...new Set([...(settings.folders || []), name])];
    if (show) this.place = `folder:${name}`;
    this.show();
    return name;
  }

  folderMenu(anchor, name) {
    menu(anchor, [
      { icon: "star", label: "Color...", action: () => popover(anchor, (close) => colorDots(["#1f6feb", "#1e66f5", "#7c3aed", "#d946ef", "#d62828", "#f77f00", "#2e9e44"], settings.folderColors?.[name], (c) => { settings.folderColors = { ...settings.folderColors, [name]: c }; close(); this.showSide(); }, (c) => c)) },
      { label: "Rename...", action: async () => {
        const next = cleanFolder(await askText("Rename collection", name));
        if (next && next !== name) await this.renameFolder(name, next);
      } },
      { label: "Remove Collection", danger: true, action: async () => {
        const answer = await dialog(`Remove "${name}"?`, "The documents in it are kept. They move out of the collection.", [["Cancel", null], ["Remove Collection", true]]);
        if (answer) await this.renameFolder(name, name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "");
      } },
    ]);
  }

  async renameFolder(from, to) {
    const renamed = (name) => (name === from ? to : name.startsWith(`${from}/`) ? [to, name.slice(from.length + 1)].filter(Boolean).join("/") : name);
    settings.folders = [...new Set((settings.folders || []).map(renamed))].filter(Boolean);
    settings.folderColors = Object.fromEntries(Object.entries(settings.folderColors || {}).map(([name, color]) => [renamed(name), color]).filter(([name]) => name));
    for (const doc of this.docs) if (doc.folder && renamed(doc.folder) !== doc.folder) await this.app.updateMeta(doc.id, { folder: renamed(doc.folder) });
    this.place = to ? `folder:${to}` : "all";
    await this.refresh();
  }

  async rename(doc) {
    const title = await askText("Rename", doc.title);
    if (title) await this.change({ title, unnamed: false }, "", [doc.id]);
  }

  /** The exam a whiteboard belongs to. */
  parent(doc) {
    return this.docs.find((d) => d.id === doc.exam) || null;
  }

  get examShown() {
    return this.place.startsWith("exam:") ? this.place.slice(5) : null;
  }

  /** With an exam, everything that belongs to it is moved, deleted and brought back. */
  withParts(ids, values) {
    const all = new Set(ids);
    for (const doc of this.docs) {
      if (!ids.includes(doc.exam)) continue;
      const exam = this.parent(doc);
      if ("folder" in values || (values.deleted ? !doc.deleted : values.deleted === 0 && doc.deleted === exam.deleted)) all.add(doc.id);
    }
    return [...all];
  }

  async change(values, message = "", chosen = [...this.chosen]) {
    const ids = this.withParts(chosen, values);
    const before = this.docs.filter((d) => ids.includes(d.id)).map((d) => ({ ...d }));
    for (const id of ids) {
      const doc = this.docs.find((d) => d.id === id), alone = values.deleted === 0 && doc.exam && !ids.includes(doc.exam); // a question without its exam is a whiteboard like others
      await this.app.updateMeta(id, alone ? { ...values, exam: undefined } : values);
    }
    this.chosen = null;
    await this.refresh();
    if (message) {
      toast(message, { label: "Undo", action: async () => {
        for (const doc of before) await this.app.updateMeta(doc.id, Object.fromEntries(Object.keys(values).map((k) => [k, doc[k]])));
        await this.refresh();
      } });
    }
  }

  async duplicate(ids) {
    const again = async (id, name, extra = {}, change = (c) => c) => {
      const old = this.docs.find((d) => d.id === id), { title, kind, folder, pages, cards, state, ground, layout } = old, text = (await store.words([old])).get(id);
      const copy = await store.create(kind, name(title), change(await store.content(id)), { folder, text, pages, ...(cards ? { cards } : {}), ...(state ? { state } : {}), ...(ground ? { ground } : {}), ...(layout ? { layout } : {}), ...extra });
      const thumb = await store.thumb(id);
      if (thumb) await store.setThumb(copy.id, thumb);
      return copy;
    };
    for (const id of ids) {
      const doc = this.docs.find((d) => d.id === id), parts = new Map();
      if (doc.kind === "exam") for (const part of this.docs.filter((d) => d.exam === id && !d.deleted)) parts.set(part.id, (await again(part.id, (t) => t, { exam: undefined })).id);
      const copy = await again(id, (t) => `${t} (copy)`, {}, (content) => (parts.size ? { ...content, items: content.items.map((i) => (parts.has(i.doc) ? { ...i, doc: parts.get(i.doc) } : parts.has(i.of) ? { ...i, of: parts.get(i.of) } : i)) } : content));
      for (const part of parts.values()) await this.app.updateMeta(part, { exam: copy.id });
    }
    this.chosen = null;
    await this.refresh();
  }

  async purge(chosen = [...this.chosen]) {
    const ids = [...new Set([...chosen, ...this.docs.filter((d) => chosen.includes(d.exam) && d.deleted).map((d) => d.id)])];
    const what = chosen.length === 1 ? `"${this.docs.find((d) => d.id === chosen[0]).title}"` : `${ids.length} documents`;
    if (!(await dialog(`Delete ${what} forever?`, "This cannot be undone.", [["Cancel", null], ["Delete Forever", true]]))) return;
    await store.purge(ids);
    this.chosen = null;
    await this.refresh();
  }
}

/** "today 14:05", "yesterday", "3 May" or, for older notes, with the year. */
function daysAgo(time) {
  const date = new Date(time), now = new Date(), day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), days = Math.round((day(now) - day(date)) / DAY);
  if (days <= 0) return `today ${date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  if (days === 1) return "yesterday";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

export const cleanFolder = (name) => (name || "").split("/").map((p) => p.trim()).filter(Boolean).join("/");
