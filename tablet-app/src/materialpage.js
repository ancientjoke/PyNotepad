// The page of a course on which its material is: upload, look through, find the pages about a topic.

import { allCourses, findIn, materialOf, PARTS, partOf, runs, sortPages, textOf, topicsIn, upload } from "./material.js";
import { settings } from "./settings.js";
import { store } from "./store.js";
import { askText, button, closeTop, dialog, h, iconButton, menu, pickFiles, toast } from "./ui.js";
import { icon } from "./icons.js";

const ACCEPT = "*/*"; // some tablets show nothing for a list of types
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Which course? Resolves to its id or null. */
export function askCourse(title = "Which course?") {
  let chosen = null;
  const list = h("div", { class: "results" }, allCourses().map((c) => button([h("b", {}, c.id), h("span", { class: "text info" }, c.n || "")], () => { chosen = c.id; closeTop(); }, { class: "entry" })));
  return dialog(title, list, [["Cancel", null]]).then(() => chosen);
}

/** Another course, by the person who uses the app. */
export async function addCourse() {
  const id = (await askText("Name of the course", "", { placeholder: "MATH1051" }))?.trim().slice(0, 40);
  if (!id) return null;
  if (settings.hiddenCourses?.includes(id)) settings.hiddenCourses = settings.hiddenCourses.filter((c) => c !== id);
  if (!allCourses().some((c) => c.id.toLowerCase() === id.toLowerCase())) settings.courses = [...(settings.courses || []), { id, n: "" }];
  return allCourses().find((c) => c.id.toLowerCase() === id.toLowerCase()).id;
}

/** Ask for files and put them into the course, with a line that tells how far it is. */
export async function uploadInto(app, course, files = null, week = null) {
  const chosen = files || (await pickFiles(ACCEPT));
  if (!chosen.length) return null;
  try {
    const { added, twice, skipped } = await upload(app, course, chosen, (done, all, name) => { if (done < all) toast(all > 1 ? `Reading ${done + 1} of ${all}: ${name}` : `Reading ${name}...`); });
    if (week) for (const d of added) if (!d.weeks?.length) await app.updateMeta(d.id, { weeks: [week] });
    const bad = skipped.length ? ` Not read: ${skipped.slice(0, 3).join(", ")}${skipped.length > 3 ? ` and ${skipped.length - 3} more` : ""}. Save Word and PowerPoint files as PDF first.` : "";
    toast(`${added.length ? `${plural(added.length, "file")} added to ${course}.` : "Nothing was added."}${twice ? ` ${twice} ${twice === 1 ? "was" : "were"} there already.` : ""}${bad}`);
    app.library.refresh?.();
    return added;
  } catch (error) { app.failed("The files could not be added", error); return null; }
}

/** `use`: { app, course, topic (index or null), week, query, refresh(), open(doc, page), real(doc), snippets(doc), exam(doc) } */
export async function materialPage(use) {
  const { app, course, topic = null, query = "", week = null } = use, all = (await materialOf(course)).filter((d) => week === null || d.weeks?.includes(week)), topics = topicsIn(course), name = (i) => topics[i]?.topic.n;
  const page = h("div", { class: "material" }), heading = (text, extra) => h("div", { class: "cat-heading" }, h("h3", {}, text), extra);
  const add = async () => { if (await uploadInto(app, course)) use.refresh(); };
  const attach = async () => { const meta = await app.chooseDocument("Which note?", (d) => d.course !== course && !d.exam); if (!meta) return; await app.updateMeta(meta.id, { course, part: partOf(meta.title) }); use.refresh(); };
  if (!query) page.append(h("div", { class: "detail-actions" }, button([icon("import"), "Upload Files"], add, { class: "main" }), button("From My Notes", attach)));

  const thumb = (doc) => { const box = h("span", { class: "file-cover" }, icon(doc.kind)); if (!doc.file) store.thumb(doc.id).then((blob) => { if (!blob) return; const url = URL.createObjectURL(blob); box.replaceChildren(h("img", { src: url, alt: "", onload: () => URL.revokeObjectURL(url) })); }, () => {}); return box; };
  const change = async (doc, values) => { await app.updateMeta(doc.id, values); use.refresh(); };
  const real = (action) => async (doc) => { const have = await use.real(doc); if (have) action(have); };
  const more = (doc, anchor) => doc.file ? menu(anchor, [
    { label: "Open Alone", action: () => real((d) => app.switchTo(d.id))(doc) },
    { icon: "snip", label: "Take Pages or Snippets", action: () => real(use.snippets)(doc) },
    { icon: "exam", label: "Make an Exam", action: () => real(use.exam)(doc) },
  ]) : menu(anchor, [
    { label: "Open Alone", action: () => app.switchTo(doc.id) },
    { icon: "snip", label: "Take Pages or Snippets", action: () => use.snippets(doc) },
    doc.kind === "pdf" && { icon: "exam", label: "Make an Exam", action: () => use.exam(doc) },
    "-",
    ...PARTS.filter(([id]) => id !== (doc.part || "notes")).map(([id, label]) => ({ label: `Move to ${label}`, action: () => change(doc, { part: id }) })),
    topics.length && { label: "Topic...", action: () => setTimeout(() => menu(anchor, [...topics.map((t) => ({ label: `${doc.topic === t.index ? "\u2713 " : ""}${t.topic.n}`, action: () => change(doc, { topic: t.index }) })), "-", { label: "No single topic", action: () => change(doc, { topic: null }) }]), 60) },
    { label: "Week...", action: () => setTimeout(() => menu(anchor, [...Array.from({ length: 13 }, (_, i) => ({ label: `${doc.weeks?.includes(i + 1) ? "\u2713 " : ""}Week ${i + 1}`, action: () => change(doc, { weeks: [i + 1] }) })), "-", { label: "No week", action: () => change(doc, { weeks: [] }) }]), 60) },
    "-",
    { label: "Rename...", action: async () => { const title = await askText("Name", doc.title); if (title) change(doc, { title }); } },
    { label: "Take Out of the Course", action: () => change(doc, { course: "", folder: "", part: undefined, topic: undefined }) },
    { icon: "trash", label: "Move to the Trash", action: async () => { await app.updateMeta(doc.id, { deleted: Date.now() }); toast(`"${doc.title}" is in the trash.`, { label: "Undo", action: () => change(doc, { deleted: 0 }) }); use.refresh(); } },
  ].filter(Boolean));
  const row = (doc, pages = null) => {
    const about = [plural(doc.pages || 1, "page"), doc.weeks?.length && `week ${doc.weeks.join(", ")}`, topic === null && doc.topic !== null && doc.topic !== undefined && name(doc.topic)].filter(Boolean).join(", ");
    return h("div", { class: "material-row" },
      button([thumb(doc), h("span", { class: "text" }, h("b", {}, doc.title), h("small", {}, about))], () => use.open(doc, pages?.[0]?.[0] ?? null), { class: "material-open", "aria-label": `Open ${doc.title}` }),
      pages && h("span", { class: "page-runs" }, pages.slice(0, 6).map(([a, b]) => button(a === b ? `p. ${a + 1}` : `p. ${a + 1}\u2013${b + 1}`, () => use.open(doc, a), { class: "chip" }))),
      iconButton("more", `More for ${doc.title}`, (e) => more(doc, e.currentTarget)));
  };

  if (query) {
    const hits = [];
    for (const doc of all) hits.push(...findIn(doc, await textOf(app, doc).catch(() => []), query).slice(0, 12), ...(doc.title.toLowerCase().includes(query.toLowerCase()) ? [{ doc, page: 0, exact: true, before: "", hit: doc.title, after: "" }] : []));
    if (hits.length) page.append(heading(`In the material of ${course}`), h("div", { class: "hits" }, hits.sort((a, b) => b.exact - a.exact).slice(0, 40).map(({ doc, page: at, before, hit, after }) => button([h("b", {}, `${doc.title}${doc.pages > 1 ? `, p. ${at + 1}` : ""}`), h("span", {}, before, h("mark", {}, hit), after)], () => use.open(doc, at), { class: "hit" }))));
    return hits.length ? page : null;
  }
  if (!all.length && week !== null) { page.append(h("p", { class: "info" }, `Nothing for week ${week} yet.`)); return page; }
  if (!all.length) {
    page.append(h("p", { class: "info" }, "PDFs, pictures, notes from Nebo, text files, or a zip with all of them. They stay on this tablet."), h("p", { class: "info" }, topics.length ? "Each page is sorted to its topic, and the search finds every word in them." : "The search finds every word in them."));
    return page;
  }
  if (topic !== null) {
    const found = await pagesAbout(app, course, topic, all), own = all.filter((d) => d.topic === topic && !found.some((f) => f.doc === d));
    if (found.length || own.length) page.append(heading(`About ${name(topic)}`), h("div", {}, [...found.map(({ doc, pages }) => row(doc, pages)), ...own.map((d) => row(d))]));
    else page.append(h("p", { class: "info" }, "None of the pages seem to be about this topic."));
    return page;
  }
  for (const [id, label] of PARTS) { const docs = all.filter((d) => (d.part || partOf(d.title)) === id); if (docs.length) page.append(heading(label, h("span", { class: "info" }, String(docs.length))), h("div", {}, docs.map((d) => row(d)))); }
  return page;
}

/** The pages of the material that are about a topic: [{ doc, pages: [[from, to] ...] }], most first. */
export async function pagesAbout(app, course, topic, docs = null) {
  const found = [];
  for (const doc of docs || (await materialOf(course))) {
    if (doc.kind !== "pdf" && doc.topic !== topic) continue;
    const texts = await textOf(app, doc).catch(() => []), pages = runs(sortPages(course, doc.title, texts).pages.flatMap((t, i) => (t === topic ? [i] : [])));
    if (pages.length) found.push({ doc, pages, n: pages.reduce((n, [a, b]) => n + b - a + 1, 0) });
  }
  return found.sort((a, b) => b.n - a.n);
}
