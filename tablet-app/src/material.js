// Course material: lecture notes, tutorials and past exams that belong to a course. They are normal
// documents in a collection with the name of the course. The text of their pages is kept beside them,
// so that each page can be found by its words and by the topic it is about.

import { strFromU8, unzipSync } from "fflate";
import { COURSES, TOPICS } from "./catalog/courses.js";
import { newContent } from "./doc.js";
import { uid } from "./geometry.js";
import { figure } from "./figures.js";
import { packOf, waiting } from "./pack.js";
import { settings } from "./settings.js";
import { store } from "./store.js";

/** The courses of the app and those that were added. */
export const allCourses = () => [...COURSES, ...(settings.courses || []).map((c) => ({ ...c, topics: [], own: true }))].filter((c) => !(settings.hiddenCourses || []).includes(c.id));
export const topicsIn = (course) => TOPICS.filter((t) => t.course.id === course);

export const PARTS = [["lecture", "Lectures"], ["tutorial", "Tutorials and practicals"], ["exam", "Past exams"], ["assignment", "Assignments"], ["notes", "Notes and other"]];
/** What kind of material it is, from its name. */
export function partOf(name) {
  const n = ` ${name.toLowerCase().replace(/([a-z])(\d)/g, "$1 $2").replace(/[_\-.()[\]/]+/g, " ")} `;
  if (/ (past|final|mid ?sem\w*|midterm|practice|sample|deferred|supp\w*)? ?(exams?|examination|quiz\w*|mid ?sem\w*|midterm|test)( |$)/.test(n)) return "exam";
  if (/ (tut\w*|prac\w*|labs?|workshop|worksheet|problem|problems|exercises?|ps|contact|studio) /.test(n)) return "tutorial";
  if (/ (assignment|ass|assn|a \d|project|homework|hw) /.test(n)) return "assignment";
  if (/ (lec\w*|lecture\w*|slides?|week|wk|module|chapter|ch|topic|unit|notes?|\d{1,2} \d{1,2}) /.test(n)) return "lecture";
  return "notes";
}

/** The week in the name of a file or its folder: "Week 5/slides.pdf", "wk05 tutorial" */
export function weekIn(name) {
  const found = name.replace(/_/g, " ").match(/(?:^|[^a-z])(?:week|wk)[\s\-.]*0?(\d{1,2})(?!\d)/i);
  return found && Number(found[1]) >= 1 && Number(found[1]) <= 15 ? Number(found[1]) : null;
}

// Which topic a page is about ------------------------------------------------------------------------------

const PLAIN = new Set("the and for with that this from are was not has have its can how what when why which does than then two one each all our your you into onto also only same more less most very such these those they them their there here will would should could may must let use used using get gives give find write show shown see example examples solution question questions answer page week lecture tutorial figure part note notes between about over under after before because where whose who any but both other another first second third next last new old".split(" "));
const stem = (w) => (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w);
export const wordsIn = (text) => (text.toLowerCase().replace(/\ufb01/g, "fi").replace(/\ufb02/g, "fl").match(/[a-z][a-z']{2,}/g) || []).map((w) => stem(w.replace(/'s?$/, ""))).filter((w) => !PLAIN.has(w) && w.length > 2);

const profiles = new Map();
/** For each topic of a course the words that tell it from the others: [{ topic, words: Map }] */
function profilesOf(course) {
  let found = profiles.get(course);
  if (found) return found;
  const list = topicsIn(course).map((entry) => {
    const { topic } = entry, words = new Map(), add = (text, w) => { for (const word of wordsIn(text || "")) words.set(word, (words.get(word) || 0) + w); };
    add(topic.n, 6); add(topic.words, 5);
    topic.figs.forEach((id) => add(figure(id)?.n, 1.5));
    topic.formulas.forEach(([name, , about]) => { add(name, 2.5); add(about, 0.6); });
    topic.cards.forEach(([q, a]) => { add(q, 1.2); add(a, 0.7); });
    return { entry, words };
  });
  const seen = new Map();
  for (const { words } of list) for (const w of words.keys()) seen.set(w, (seen.get(w) || 0) + 1);
  found = list.map(({ entry, words }) => {
    const own = new Map();
    let sum = 0;
    for (const [w, n] of words) { const v = Math.sqrt(n) * Math.log((list.length + 1) / seen.get(w)); if (v > 0) { own.set(w, v); sum += v * v; } }
    for (const [w, v] of own) own.set(w, v / Math.sqrt(sum || 1));
    return { entry, words: own };
  });
  profiles.set(course, found);
  return found;
}
/** How well a text fits each topic: [number ...], in the order of the topics. */
export function fit(course, text) {
  const counts = new Map();
  for (const w of wordsIn(text)) counts.set(w, (counts.get(w) || 0) + 1);
  const list = profilesOf(course);
  let size = 0;
  for (const n of counts.values()) size += n; // a page with many other words is less about the topic
  return list.map(({ words }) => { let v = 0; for (const [w, n] of counts) { const k = words.get(w); if (k) v += k * Math.min(2, Math.sqrt(n)); } return v / Math.sqrt(12 + size * 0.25); });
}
/** The topic of each page (or -1), and the one the whole document is mostly about. */
const sortedPages = new WeakMap();
export function sortPages(course, title, pages) {
  const had = sortedPages.get(pages);
  if (had?.title === title && had.course === course) return had.result;
  const result = sorting(course, title, pages);
  sortedPages.set(pages, { course, title, result });
  return result;
}
function sorting(course, title, pages) {
  const n = topicsIn(course).length;
  if (!n) return { pages: pages.map(() => -1), main: -1 };
  const name = fit(course, `${title} ${title}`).map((v) => v * 0.8), raw = pages.map((text) => fit(course, text));
  // Neighbours help: slides go on about the same thing
  const near = raw.map((own, i) => own.map((v, k) => v + 0.45 * ((raw[i - 1]?.[k] || 0) + (raw[i + 1]?.[k] || 0)) + name[k]));
  const best = (list) => { let a = 0; for (let k = 1; k < n; k++) if (list[k] > list[a]) a = k; const second = Math.max(0, ...list.filter((_, k) => k !== a)); return list[a] > 0.09 && list[a] > second * 1.08 ? a : -1; };
  const all = near.reduce((sum, list) => sum.map((v, k) => v + list[k]), name.map((v) => v * 2)), sorted = near.map((list, i) => { const k = best(list); return k >= 0 && raw[i][k] < 0.015 && pages[i].trim().length > 30 ? -1 : k; }), counts = Array.from({ length: n }, (_, k) => sorted.filter((v, i) => v === k && pages[i].trim()).length + all[k] / (Math.max(...all) || 1));
  const most = counts.indexOf(Math.max(...counts));
  return { pages: sorted, main: counts[most] > 0.5 ? most : -1 };
}

// What was uploaded --------------------------------------------------------------------------------------------

export const isMaterial = (doc, course) => !doc.deleted && !doc.exam && (doc.course === course || (!doc.course && (doc.folder === course || doc.folder?.startsWith(`${course}/`))));
/** What was uploaded and what comes with the app, also if it was never opened (see pack.js). */
export async function materialOf(course) {
  const docs = (await store.docs()).filter((d) => isMaterial(d, course)), pack = await packOf(course);
  return [...docs, ...(pack ? waiting(pack, docs) : [])].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
}

const known = new Map(); // document -> { modified, pages: [text ...] }
/** The text of all pages of a document, kept for the next time. */
export async function textOf(app, doc) {
  if (doc.texts) return doc.texts;
  const have = known.get(doc.id);
  if (have && (doc.kind === "pdf" || have.modified === doc.modified)) return have.pages;
  let pages;
  if (doc.kind !== "pdf") pages = [(await store.words([doc])).get(doc.id) || ""];
  else {
    const loaded = app.open_.get(doc.id)?.doc, content = loaded || (await store.content(doc.id));
    if (!loaded) store.forget(doc.id);
    let { texts = {} } = content;
    if (content.pages.some((p) => p.pdf && texts[p.id] === undefined)) {
      const now = await app.load(doc.id);
      await now.readingTexts;
      ({ texts } = now);
      app.released();
    }
    pages = content.pages.map((p) => texts[p.id] || "");
  }
  known.set(doc.id, { modified: doc.modified, pages });
  return pages;
}
/** Pages in which all words are found: [{ doc, page, before, hit, after }] */
export function findIn(doc, pages, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), found = [];
  if (!words.length) return found;
  pages.forEach((text, page) => {
    const flat = text.replace(/\s+/g, " "), low = flat.toLowerCase();
    if (!words.every((w) => low.includes(w))) return;
    const whole = low.indexOf(words.join(" ")), at = whole >= 0 ? whole : low.indexOf(words[0]), long = whole >= 0 ? words.join(" ").length : words[0].length, from = Math.max(0, at - 46);
    found.push({ doc, page, exact: whole >= 0, before: (from ? "\u2026" : "") + flat.slice(from, at), hit: flat.slice(at, at + long), after: `${flat.slice(at + long, at + long + 70)}\u2026` });
  });
  return found.sort((a, b) => b.exact - a.exact);
}
/** [3, 4, 5, 9] -> [[3, 5], [9, 9]] */
export const runs = (list) => list.reduce((all, n) => { const last = all[all.length - 1]; if (last && n <= last[1] + 1) last[1] = n; else all.push([n, n]); return all; }, []);

/** The files in what was chosen: a zip is unpacked, everything else stays. */
export async function unpacked(files) {
  const list = [], skipped = [], kinds = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", txt: "text/plain", md: "text/plain", c: "text/plain", h: "text/plain", s: "text/plain", asm: "text/plain", py: "text/plain", sh: "text/plain", tex: "text/plain", nebo: "application/octet-stream" };
  const take = (file) => { const end = file.name.toLowerCase().match(/\.(\w+)$/)?.[1]; if (kinds[end] || /^(application\/pdf|image\/)/.test(file.type)) list.push(file); else skipped.push(file.name); };
  for (const file of files) {
    if (!/\.zip$/i.test(file.name) && !/zip/.test(file.type)) { take(file); continue; }
    const parts = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: ({ name }) => !/(^|\/)(__MACOSX|\.)/.test(name) && !name.endsWith("/") });
    if (parts["backup.json"]) {
      // A backup of this app: the PDFs and pictures in it
      for (const [id, { name, type }] of Object.entries(JSON.parse(strFromU8(parts["files.json"] || new Uint8Array([123, 125]))))) if (parts[`files/${id}`] && /pdf|image/.test(type)) take(new File([parts[`files/${id}`]], name || `${id.slice(0, 6)}.${type.includes("pdf") ? "pdf" : "png"}`, { type }));
      continue;
    }
    for (const [path, bytes] of Object.entries(parts)) { const name = path.split("/").pop(), end = name.toLowerCase().match(/\.(\w+)$/)?.[1]; take(Object.assign(new File([bytes], name, { type: kinds[end] || "" }), { path })); }
  }
  return { list, skipped };
}

/** A text file as pages one can write on. */
export function textPages(text) {
  const content = newContent("notebook", "blank"), lines = text.replace(/\r/g, "").replace(/\t/g, "    ").split("\n").flatMap((l) => l.match(/.{1,96}/g) || [""]), first = content.pages[0], per = 52;
  for (let i = 0; i < Math.max(1, Math.ceil(lines.length / per)); i++) {
    const page = i ? { ...first, id: uid() } : first, part = lines.slice(i * per, (i + 1) * per).join("\n");
    if (i) content.pages.push(page);
    if (part.trim()) content.items.push({ id: uid(), t: "text", x: 40, y: 40, w: page.w - 60, h: page.h - 80, text: part, size: 13, c: "#1e1e1e", p: page.id });
  }
  return content;
}

/**
 * Put files into a course. `app` imports them; `tell(done, all, name)` is called on the way.
 * Returns { added: [doc ...], twice: number, skipped: [name ...] }.
 */
export async function upload(app, course, files, tell = () => {}) {
  const { list, skipped } = await unpacked(files), added = [], before = await materialOf(course);
  let twice = 0;
  settings.folders = [...new Set([...(settings.folders || []), course])];
  for (const [i, file] of list.entries()) {
    const title = file.name.replace(/\.\w+$/, "");
    tell(i, list.length, title);
    const same = before.find((d) => d.bytes === file.size && (d.title === title || d.file || d.pack));
    if (same) { twice++; continue; }
    let meta = null;
    if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") meta = await app.importPdf(file, course);
    else if (/\.nebo$/i.test(file.name)) { meta = await app.importNebo(file, course); }
    else if (/svg/.test(file.type) || /\.svg$/i.test(file.name)) meta = await app.importSvg(file, course);
    else if (file.type.startsWith("image/")) meta = await app.importPicture(file, course);
    else { const text = await file.text(); meta = await store.create("notebook", file.name, textPages(text), { folder: course, text: text.slice(0, 20000) }); }
    if (!meta?.id) { skipped.push(file.name); continue; }
    const doc = await store.doc(meta.id), pages = await textOf(app, doc).catch(() => []), sorted = sortPages(course, title, pages);
    await app.updateMeta(doc.id, { course, part: partOf(`${file.path || ""} ${title}`), topic: sorted.main < 0 ? null : sorted.main, bytes: file.size, weeks: [weekIn(`${file.path || ""} ${title}`)].filter(Boolean) });
    added.push(await store.doc(doc.id));
    app.released?.();
  }
  tell(list.length, list.length, "");
  return { added, twice, skipped };
}
