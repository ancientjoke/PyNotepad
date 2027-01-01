// Everything is stored on the tablet itself, in IndexedDB. Nothing goes online.

import { uid } from "./geometry.js";

const NAME = "notepadppp";
const STORES = ["docs", "contents", "files", "thumbs"];
let database;

function open() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => STORES.forEach((s) => request.result.createObjectStore(s, { keyPath: "id" }));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function run(stores, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    let result;
    const request = action(transaction);
    if (request) request.onsuccess = () => (result = request.result);
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error("Storage failed"));
  });
}

const get = (store, id) => run([store], "readonly", (t) => t.objectStore(store).get(id));
const all = (store) => run([store], "readonly", (t) => t.objectStore(store).getAll());
const put = (store, value) => run([store], "readwrite", (t) => t.objectStore(store).put(value));

/*
 * The items of a document are stored in parts of a few hundred. After writing one line only
 * the part with that line is written again, so saving a huge board does not take longer
 * than saving a small one. Parts have the id "<document>/<number>".
 */
const PART = 400;
const saved = new Map(); // document id -> the parts as they are stored: [[item, ...], ...]
const partId = (id, i) => `${id}/${i}`;

/** Divide items into parts, as they were divided before as far as possible. */
export function partsOf(items, before = []) {
  const place = new Map(), parts = before.map(() => []);
  before.forEach((part, i) => part.forEach((item) => place.set(item.id, i)));
  let at = 0;
  for (const item of items) {
    const known = place.get(item.id);
    if (known !== undefined && known < at) { at = -1; break; } // another order
    at = known ?? at;
    if (known === undefined && at >= parts.length - 1 && (parts[at]?.length ?? PART) >= PART) at = parts.push([]) - 1;
    parts[at].push(item);
  }
  if (at < 0 || parts.some((p) => p.length > PART * 2)) return Array.from({ length: Math.ceil(items.length / PART) }, (_, i) => items.slice(i * PART, (i + 1) * PART));
  return parts;
}
const same = (a, b) => a && a.length === b.length && a.every((item, i) => item === b[i]);

export const store = {
  docs: () => all("docs"),
  doc: (id) => get("docs", id),

  async content(id) {
    const { content, parts } = (await get("contents", id)) || {};
    if (parts === undefined) return content; // saved by an older version, in one piece
    const list = [];
    await run(["contents"], "readonly", (t) => { for (let i = 0; i < parts; i++) t.objectStore("contents").get(partId(id, i)).onsuccess = (e) => { list[i] = e.target.result?.items || []; }; });
    if (!saved.has(id)) saved.set(id, list); // so that the first change does not write everything again
    return { ...content, items: list.flat() };
  },
  file: (id) => get("files", id),
  thumb: async (id) => (await get("thumbs", id))?.blob,
  setThumb: (id, blob) => put("thumbs", { id, blob }),
  saveMeta: (doc) => put("docs", doc),

  /** Small things that are no documents. */
  saveContent: (id, content) => put("contents", { id, content }),

  /** Information and content change together or not at all. */
  async save(doc, { items, ...content }) {
    const { id } = doc, before = saved.get(id), parts = partsOf(items, before);
    saved.delete(id); // if this fails, everything is written the next time
    await run(["docs", "contents"], "readwrite", (t) => {
      const contents = t.objectStore("contents");
      t.objectStore("docs").put(doc);
      contents.put({ id, content, parts: parts.length });
      if (before) parts.forEach((part, i) => { if (!same(before[i], part)) contents.put({ id: partId(id, i), items: part }); });
      // Parts that are no longer used; without knowing what was there, all that could be
      if (before) for (let i = parts.length; i < before.length; i++) contents.delete(partId(id, i));
      else contents.delete(IDBKeyRange.bound(partId(id, ""), partId(id, "\uffff")));
      if (!before) parts.forEach((part, i) => contents.put({ id: partId(id, i), items: part }));
    });
    saved.set(id, parts);
  },

  /** A document that is closed does not have to be kept in mind. */
  forget: (id) => saved.delete(id),

  async addFile(blob, name = "", id = uid()) {
    await put("files", { id, blob, name, type: blob.type });
    return id;
  },

  async create(kind, title, content, extra = {}) {
    const now = Date.now();
    const doc = {
      id: uid(), kind, title, folder: "", fav: false, created: now, modified: now, deleted: 0,
      pages: content.pages.length, text: "", ...extra,
    };
    await this.save(doc, content);
    return doc;
  },

  /** Remove for good, including files that no other document uses. */
  async purge(ids) {
    const gone = new Set(ids);
    const used = new Set();
    for (const { id, content, items } of await all("contents")) if (!gone.has(id.split("/")[0])) filesOf(items ? { pages: [], items } : { items: [], ...content }).forEach((f) => used.add(f));
    const files = (await run(["files"], "readonly", (t) => t.objectStore("files").getAllKeys())) || [];
    await run(STORES, "readwrite", (t) => {
      for (const id of gone) {
        ["docs", "contents", "thumbs"].forEach((s) => t.objectStore(s).delete(id));
        t.objectStore("contents").delete(IDBKeyRange.bound(partId(id, ""), partId(id, "\uffff")));
        saved.delete(id);
      }
      for (const id of files) if (!used.has(id)) t.objectStore("files").delete(id);
    });
  },
};

export function filesOf(content) {
  const files = new Set();
  for (const page of content.pages) if (page.pdf) files.add(page.pdf.file);
  const look = (item) => { if (item?.file) files.add(item.file); item?.v?.flat().forEach(look); }; // versions and folds hold other items
  content.items.forEach(look);
  for (const { file } of content.audio || []) files.add(file);
  for (const { q, s } of content.exam?.questions || []) for (const one of [...q, ...s]) if (one.file) files.add(one.file);
  return files;
}
