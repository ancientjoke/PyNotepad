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

export const store = {
  docs: () => all("docs"),
  doc: (id) => get("docs", id),
  content: async (id) => (await get("contents", id))?.content,
  file: (id) => get("files", id),
  thumb: async (id) => (await get("thumbs", id))?.blob,
  setThumb: (id, blob) => put("thumbs", { id, blob }),
  saveMeta: (doc) => put("docs", doc),

  saveContent: (id, content) => put("contents", { id, content }),

  /** Information and content change together or not at all. */
  save: (doc, content) =>
    run(["docs", "contents"], "readwrite", (t) => {
      t.objectStore("docs").put(doc);
      t.objectStore("contents").put({ id: doc.id, content });
    }),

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
    for (const { id, content } of await all("contents")) if (!gone.has(id)) filesOf(content).forEach((f) => used.add(f));
    const files = (await run(["files"], "readonly", (t) => t.objectStore("files").getAllKeys())) || [];
    await run(STORES, "readwrite", (t) => {
      for (const id of gone) ["docs", "contents", "thumbs"].forEach((s) => t.objectStore(s).delete(id));
      for (const id of files) if (!used.has(id)) t.objectStore("files").delete(id);
    });
  },
};

export function filesOf(content) {
  const files = new Set();
  for (const page of content.pages) if (page.pdf) files.add(page.pdf.file);
  for (const item of content.items) for (const one of item.v ? item.v.flat() : [item]) if (one?.file) files.add(one.file);
  for (const { file } of content.audio || []) files.add(file);
  for (const { q, s } of content.exam?.questions || []) for (const one of [...q, ...s]) if (one.file) files.add(one.file);
  return files;
}
