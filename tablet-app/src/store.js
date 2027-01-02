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
 * than saving a small one. Parts have the id "<document>/<number>". The words that search looks
 * through and the text of PDF pages can be as long as a book and hardly ever change; they have
 * records of their own, "<document>/words" and "<document>/texts".
 */
const PART = 400;
const saved = new Map(); // document id -> what is stored: { items, parts: [[item, ...], ...], words, texts }
const partId = (id, i) => `${id}/${i}`;

const divided = (items) => Array.from({ length: Math.ceil(items.length / PART) }, (_, i) => items.slice(i * PART, (i + 1) * PART));

/** Divide items into parts, as they were divided before as far as possible: only what changed is another part. */
export function partsOf(items, before) {
  if (!before) return divided(items);
  const old = before.items;
  let start = 0, a = old.length, b = items.length;
  while (start < a && start < b && old[start] === items[start]) start++;
  while (a > start && b > start && old[a - 1] === items[b - 1]) { a--; b--; }
  if (start === a && start === b) return before.parts;
  const parts = before.parts.slice();
  // New lines at the end begin a new part when the last one is full
  if (start === old.length && (!parts.length || parts[parts.length - 1].length >= PART)) return [...parts, ...divided(items.slice(start))];
  // The parts in which the change begins and ends
  let first = 0, from = 0;
  while (first < parts.length - 1 && from + parts[first].length <= start) from += parts[first++].length;
  let last = first, to = from + (parts[first]?.length || 0);
  while (last < parts.length - 1 && to < a) to += parts[++last].length;
  const next = [...items.slice(from, start), ...items.slice(start, b), ...items.slice(b, b + Math.max(0, to - a))];
  const pieces = next.length > PART * 1.5 ? divided(next) : [next];
  parts.splice(first, Math.max(1, last - first + 1), ...pieces);
  return parts.length > 8 && parts.length > (items.length / PART) * 3 ? divided(items) : parts;
}

export const store = {
  docs: () => all("docs"),
  doc: (id) => get("docs", id),

  async content(id) {
    const { content, parts } = (await get("contents", id)) || {};
    if (parts === undefined) return content; // saved by an older version, in one piece
    const list = [];
    let { texts } = content, words;
    await run(["contents"], "readonly", (t) => {
      const contents = t.objectStore("contents");
      for (let i = 0; i < parts; i++) contents.get(partId(id, i)).onsuccess = (e) => { list[i] = e.target.result?.items || []; };
      contents.get(partId(id, "texts")).onsuccess = (e) => { if (e.target.result) ({ texts } = e.target.result); };
      contents.get(partId(id, "words")).onsuccess = (e) => { words = e.target.result?.words || ""; };
    });
    const items = list.flat();
    if (!saved.has(id)) saved.set(id, { items, parts: list, words, ...(content.texts ? {} : { texts }) }); // so that the first change does not write everything again
    return { ...content, texts, items };
  },

  /** What search looks through: document id -> its words. */
  async words(docs) {
    const found = new Map();
    await run(["contents"], "readonly", (t) => {
      for (const { id, text } of docs) if (text !== undefined) found.set(id, text); else t.objectStore("contents").get(partId(id, "words")).onsuccess = (e) => found.set(id, e.target.result?.words || "");
    });
    return found;
  },

  /** Older versions kept the words of a document in its information, which made every list of documents slow. */
  async tidy() {
    for (const { id, text } of await all("docs")) {
      if (text === undefined) continue;
      await run(["docs", "contents"], "readwrite", (t) => {
        const docs = t.objectStore("docs");
        docs.get(id).onsuccess = (e) => {
          const { text: words, ...doc } = e.target.result || {};
          if (words === undefined) return;
          if (words) t.objectStore("contents").put({ id: partId(id, "words"), words });
          docs.put(doc);
        };
      });
    }
  },
  file: (id) => get("files", id),
  thumb: async (id) => (await get("thumbs", id))?.blob,
  setThumb: (id, blob) => put("thumbs", { id, blob }),
  saveMeta: ({ text, ...doc }) => (text === undefined ? put("docs", doc) : run(["docs", "contents"], "readwrite", (t) => { t.objectStore("docs").put(doc); t.objectStore("contents").put({ id: partId(doc.id, "words"), words: text }); })),

  /** Small things that are no documents. */
  saveContent: (id, content) => put("contents", { id, content }),

  /** Information and content change together or not at all. `text` is what search looks through. */
  async save({ text, ...doc }, { items, texts, ...content }) {
    const { id } = doc, before = saved.get(id), parts = partsOf(items, before), words = text ?? before?.words;
    saved.delete(id); // if this fails, everything is written the next time
    await run(["docs", "contents"], "readwrite", (t) => {
      const contents = t.objectStore("contents");
      t.objectStore("docs").put(doc);
      contents.put({ id, content, parts: parts.length });
      if (words !== undefined && words !== before?.words) contents.put({ id: partId(id, "words"), words });
      if (texts && texts !== before?.texts) contents.put({ id: partId(id, "texts"), texts });
      // Parts that are no longer used; without knowing what was there, all that could be (numbers come before ":")
      if (before) for (let i = parts.length; i < before.parts.length; i++) contents.delete(partId(id, i));
      else contents.delete(IDBKeyRange.bound(partId(id, "0"), partId(id, ":")));
      parts.forEach((part, i) => { if (part !== before?.parts[i]) contents.put({ id: partId(id, i), items: part }); });
    });
    saved.set(id, { items, parts, words, texts });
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
      pages: content.pages.length, ...extra,
    };
    await this.save(doc, content);
    delete doc.text;
    return doc;
  },

  /** Remove for good, including files that no other document uses. */
  async purge(ids) {
    const gone = new Set(ids);
    const used = new Set();
    // One record after the other: all notes at once could be more than the memory holds
    await run(["contents"], "readonly", (t) => {
      t.objectStore("contents").openCursor().onsuccess = ({ target: { result: cursor } }) => {
        if (!cursor) return;
        const { id, content, items } = cursor.value;
        if ((content || items) && !gone.has(id.split("/")[0])) filesOf(items ? { pages: [], items } : { items: [], ...content }).forEach((f) => used.add(f));
        cursor.continue();
      };
    });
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
