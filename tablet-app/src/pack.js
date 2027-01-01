// Course material that is part of the app. Each course can have a folder material/<course> with PDFs,
// an index of them by week and by page of the workbook, and study guides as notes (see
// tools/pack1052.py). A file becomes a normal document as soon as it is opened for the first time.

import { settings } from "./settings.js";
import { store } from "./store.js";
import { toast } from "./ui.js";

const read = async (path) => { const answer = await fetch(`material/${path}`); if (!answer.ok) throw new Error(`${path}: ${answer.status}`); return answer.json(); };
const packs = new Map(), notes = new Map(), coming = new Map();
let courses = null;

/** What the app has for a course, or null: { weeks, book, files, chapters, place(page) } */
export async function packOf(course) {
  courses ??= read("index.json").then((i) => i.courses || [], () => []);
  if (!(await courses).includes(course)) return null;
  if (!packs.has(course)) packs.set(course, read(`${course}/index.json`).then((pack) => {
    const places = new Map();
    for (const file of pack.files) (file.book || []).forEach((page, at) => { if (page && !places.has(page)) places.set(page, { file, at }); });
    return { ...pack, file: (id) => pack.files.find((f) => f.id === id), place: (page) => places.get(page), last: Math.max(...places.keys(), 0) };
  }));
  return packs.get(course).catch(() => null);
}
/** The study guides: { chapter: [lines] } */
export function notesOf(course) {
  if (!notes.has(course)) notes.set(course, read(`${course}/guides.json`));
  return notes.get(course);
}
/** What is written in notes, without signs. */
export const wordsOf = (line) => (typeof line === "string" ? line.replace(/\$|\*\*|__|`/g, "") : Array.isArray(line) ? line.map(wordsOf).join(" ") : [line.title, line.head, line.text, line.code, line.table?.flat().join(" "), wordsOf(line.lines || []), wordsOf(line.work || []), wordsOf(line.why || []), wordsOf(line.list || []), line.walk, wordsOf(line.rows || []), wordsOf(line.intro || []), wordsOf(line.steps || [])].filter(Boolean).join(" ").replace(/\$|\*\*|__/g, ""));
/** The guides as plain texts, for the search. */
export const plainNotes = async (course) => Object.fromEntries(Object.entries(await notesOf(course)).map(([id, lines]) => [id, wordsOf(lines).replace(/\s+/g, " ")]));

const nameOf = (course, file) => `${course} ${file.id}`;
/** Those files of the pack that were not opened yet, in the form of documents. */
export const waiting = (pack, docs) => pack.files.filter((f) => !docs.some((d) => d.pack === nameOf(pack.course, f))).map((f) => ({ id: `pack ${nameOf(pack.course, f)}`, file: f, course: pack.course, title: f.title, part: f.part, topic: f.topic, weeks: f.weeks, pages: f.pages, bytes: f.bytes, texts: f.texts, kind: "pdf" }));

/** The document of a file; it is made if it was never opened. */
export function bring(app, course, file) {
  const name = nameOf(course, file);
  if (!coming.has(name)) coming.set(name, (async () => {
    const have = (await store.docs()).find((d) => d.pack === name && !d.deleted);
    if (have) return have;
    toast(`Opening ${file.title}...`);
    const answer = await fetch(`material/${course}/${file.file}`);
    if (!answer.ok) throw new Error(`${file.file} is missing`);
    const meta = await app.importPdf(new File([await answer.blob()], `${file.title}.pdf`, { type: "application/pdf" }), course);
    if (!meta) return null;
    settings.folders = [...new Set([...(settings.folders || []), course])];
    await app.updateMeta(meta.id, { course, part: file.part, topic: file.topic ?? null, weeks: file.weeks, pack: name, bytes: file.bytes });
    app.library.refresh?.();
    return store.doc(meta.id);
  })().finally(() => coming.delete(name)));
  return coming.get(name);
}
