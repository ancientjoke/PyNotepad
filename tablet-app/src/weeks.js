// A course by week: lectures with the pages of the workbook, classes with their problem sheets, and
// the study guides, all from the pack of the course and from what was uploaded.

import { linesOf, rich, sheet, titleOf } from "./formulas.js";
import { contents, notes } from "./lesson.js";
import { settings } from "./settings.js";
import { button, h, iconButton } from "./ui.js";
import { icon } from "./icons.js";

const heading = (name, extra = null) => h("div", { class: "cat-heading" }, h("h3", {}, name), extra);
const span = ([a, b]) => (a === b ? `${a}` : `${a}\u2013${b}`);
/** Which weeks there is something for: those of the pack and those of uploads. */
export const weeksWith = (pack, docs) => [...new Set([...(pack?.weeks || []).map((w) => w.n), ...docs.flatMap((d) => (d.file ? [] : d.weeks || []))])].sort((a, b) => a - b);
/** The week in the name of a file or its folder: "Week 5/slides.pdf", "wk05 tutorial" */
export function weekIn(name) {
  const found = name.replace(/_/g, " ").match(/(?:^|[^a-z])(?:week|wk)[\s\-.]*0?(\d{1,2})(?!\d)/i);
  return found && Number(found[1]) >= 1 && Number(found[1]) <= 15 ? Number(found[1]) : null;
}

/** A chapter of a guide as a line one can tap. */
const chapterRow = (use, chapter) => button([chapter.q ? h("span", { class: "number" }, `Q${chapter.q}`) : null, h("span", { class: "text" }, rich(chapter.title, 15)), icon("next")], () => use.chapter(chapter.id), { class: "chapter-row" });
const entryButton = (use, entry) => button([h("span", { class: "number" }, `p. ${entry.page}`), h("span", { class: "text" }, rich(entry.text, 14.5))], () => use.file(entry.file, entry.at), { class: "book-row", "aria-label": `Workbook page ${entry.page}` });
const bookSection = (use, section) => h("div", { class: "book-section" }, h("h4", {}, `${section.n} ${section.name}`), h("div", { class: "book-rows" }, section.entries.map((e) => entryButton(use, e))));
/** Guides with their chapters. */
const byGuide = (use, chapters) => [...new Set(chapters.map((c) => c.guide))].map((id) => h("div", { class: "guide-part" }, h("div", { class: "cat-heading" }, h("h4", {}, use.pack.file(id).title), button("PDF", () => use.file(id, chapters.find((c) => c.guide === id).page), { class: "chip", "aria-label": `${use.pack.file(id).title} as PDF` })), h("div", {}, chapters.filter((c) => c.guide === id).map((c) => chapterRow(use, c)))));

/**
 * One week. `use`: { pack, docs, course, topics, file(id, page), open(doc), chapter(id), topic(index), grow(), upload() }
 */
export function weekPage(use, n) {
  const { pack, docs, topics } = use, week = pack?.weeks.find((w) => w.n === n), parts = [], body = h("div", { class: "lesson-body" });
  const part = (name, short, ...children) => { const s = h("section", {}, heading(name), ...children.flat().filter(Boolean)); parts.push([short, s]); body.append(s); };
  const files = (pack?.files || []).filter((f) => f.weeks.includes(n)), chapters = (pack?.chapters || []).filter((c) => c.week === n);
  const lectures = files.filter((f) => f.part === "lecture");
  if (lectures.length) part("Lectures", "Lectures", lectures.map((f) => { const pages = f.book.filter(Boolean); return h("div", { class: "lecture" }, h("div", { class: "cat-heading" }, h("h4", {}, f.title, h("small", {}, ` ${f.date}, workbook pages ${span([pages[0], pages[pages.length - 1]])}`)), button([icon("book"), "Open"], () => use.file(f.id, 0), { class: "chip", "aria-label": `Open ${f.title}` })), pack.book.filter((s) => s.entries.some((e) => e.file === f.id)).map((s) => bookSection(use, { ...s, entries: s.entries.filter((e) => e.file === f.id) }))); }));
  const groups = [...new Set(files.filter((f) => f.part === "tutorial" && f.group).map((f) => f.group))];
  if (groups.length) part("Applied classes and problem sheets", "Classes", groups.map((group) => h("div", { class: "class-group" }, h("div", { class: "cat-heading" }, h("h4", {}, group), h("span", { class: "row" }, files.filter((f) => f.group === group).map((f) => button({ questions: "Questions", solutions: "Solutions", pages: "Course Pages" }[f.role], () => use.file(f.id, 0), { class: "chip", "aria-label": `${group}: ${f.role}` })))), h("div", {}, pack.chapters.filter((c) => c.sheet === group).map((c) => chapterRow(use, c))))));
  const guides = chapters.filter((c) => !c.sheet);
  if (guides.length) part("Explanations from your study guides", "Study guides", byGuide(use, guides));
  const own = docs.filter((d) => !d.file && !d.pack && d.weeks?.includes(n));
  if (own.length) part("Your files", "Your files", own.map((d) => button([icon(d.kind === "pdf" ? "pdf" : "book"), h("span", { class: "text" }, d.title), icon("next")], () => use.open(d), { class: "chapter-row" })));
  const about = [...new Set([...pack?.book.filter((s) => s.week === n).map((s) => s.topic) || [], ...chapters.map((c) => c.topic), ...own.map((d) => d.topic)])].filter((i) => topics[i]);
  if (about.length) part("Topics of the catalogue", "Topics", h("div", { class: "lesson-list" }, about.map((i) => button([h("b", {}, topics[i].topic.n), h("span", {}, "Method, examples, exercises")], () => use.topic(i), { class: "way" }))));
  return h("article", { class: "lesson week" }, h("div", { class: "lesson-title" }, h("h2", {}, `Week ${n}${week ? `: ${week.name}` : ""}`), week?.dates && h("span", { class: "info" }, week.dates), use.grow && iconButton("full", "Read Large", use.grow)), week && h("p", { class: "info" }, week.about), parts.length > 1 && contents(parts), body, h("div", { class: "detail-actions" }, button([icon("import"), `Add Files for Week ${n}`], use.upload)));
}

/** All sections of the workbook, and a way to any page of it. */
export function bookPage(use) {
  const { pack } = use, input = h("input", { type: "number", inputMode: "numeric", min: 1, max: pack.last, placeholder: "Page", "aria-label": "Page of the Workbook" }), go = () => { const at = pack.place(Number(input.value)); if (at) use.file(at.file.id, at.at); else { input.classList.add("wrong"); setTimeout(() => input.classList.remove("wrong"), 600); } };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  const chapters = [...new Set(pack.book.map((s) => s.n.split(".")[0]))], names = { 1: "Ordinary differential equations", 2: "Functions of several variables", 3: "Partial derivatives and tangent planes" };
  return h("article", { class: "lesson week" }, h("div", { class: "lesson-title" }, h("h2", {}, "Workbook"), h("span", { class: "row" }, input, button("Go", go, { class: "chip" })), use.grow && iconButton("full", "Read Large", use.grow)),
    h("p", { class: "info" }, `Pages ${pack.book[0].entries[0].page} to ${pack.last}, with what was written in the lectures.`),
    h("div", { class: "lesson-body" }, chapters.map((c) => h("section", {}, heading(`${c}. ${names[c] || ""}`), pack.book.filter((s) => s.n.split(".")[0] === c).map((s) => bookSection(use, s))))));
}

/** One chapter of a guide. `lines`: what is in it. */
export function chapterPage(use, id, lines) {
  const { pack } = use, all = pack.chapters, at = all.findIndex((c) => c.id === id), chapter = all[at], guide = pack.file(chapter.guide), title = chapter.title.replace(/\*\*|__/g, "");
  const put = async (list, name) => use.put(await sheet(list, { title: name, width: 540, color: settings.shape.c }));
  const box = (line) => (line.box === "example" || line.box === "question") && h("div", { class: `box ${line.box}` }, h("div", { class: "cat-heading" }, h("b", { class: "box-title" }, rich(titleOf(line), 15)), button("On the Page", () => put(line.lines, titleOf(line)), { class: "chip" })), notes(line.lines, use));
  const heads = lines.filter((l) => l.head), body = h("div", { class: "lesson-body notes-page" }, linesOf(lines, 17, (line) => box(line) || use.draw(line))), names = heads.map((l, i) => [l.head.replace(/\$[^$]*\$/g, "\u2026").replace(/\*\*|__/g, "").slice(0, 26), body.querySelectorAll(":scope > h4")[i]]).filter(([n]) => n.trim());
  // "p. 23" leads to that page of the workbook
  for (const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), list = []; ;) {
    const node = walker.nextNode();
    if (node) { if (/\bpp?\.\s*\d{2,3}/.test(node.data) && !node.parentElement.closest("svg, .formula")) list.push(node); continue; }
    for (const text of list) text.replaceWith(...text.data.split(/(\bpp?\.\s*\d{2,3}(?:\u2013\d{2,3})?)/).map((s, i) => { const place = i % 2 && pack.place(Number(s.match(/\d+/)[0])); return place ? button(s, () => use.file(place.file.id, place.at), { class: "page-link", "aria-label": `Workbook page ${s.match(/\d+/)[0]}` }) : s; }));
    break;
  }
  const near = (step, label) => { const c = all[at + step]; return c && c.guide === chapter.guide && button([step < 0 && icon("back"), h("span", { class: "text" }, rich(`${c.q ? `Q${c.q} ` : ""}${c.title}`, 14)), step > 0 && icon("next")], () => use.chapter(c.id), { class: "near", "aria-label": label }); };
  return h("article", { class: "lesson" },
    h("div", { class: "lesson-title" }, iconButton("back", "Back to the List", use.back), h("h2", {}, rich(`${chapter.q ? `Q${chapter.q}. ` : ""}${chapter.title}`, 20)), use.grow && iconButton("full", "Read Large", use.grow)),
    h("p", { class: "info" }, [chapter.sheet, guide.title, `Week ${chapter.week}`].filter(Boolean).join(" \u00b7 ")),
    h("div", { class: "detail-actions" }, button("On the Page", () => put(lines, title), {}), button("Open the PDF", () => use.file(guide.id, chapter.page)), chapter.sheet && pack.files.filter((f) => f.group === chapter.sheet && f.role === "questions").map((f) => button("Questions", () => use.file(f.id, 0)))),
    names.length > 2 && contents(names), body,
    h("div", { class: "nears" }, near(-1, "Previous Chapter") || h("i"), near(1, "Next Chapter") || h("i")));
}

/** What the pack has about a topic, for the page of the topic: [[short name, element] ...] */
export function topicParts(use, index) {
  const { pack } = use, book = pack.book.filter((s) => s.topic === index), chapters = pack.chapters.filter((c) => c.topic === index);
  return [
    book.length && ["Lectures", h("section", {}, heading("In the lectures"), book.map((s) => bookSection(use, s)))],
    chapters.length && ["Study guides", h("section", {}, heading("From your study guides"), byGuide(use, chapters.filter((c) => !c.sheet)))],
    chapters.some((c) => c.sheet) && ["Problem sheets", h("section", {}, heading("From the problem sheets"), [...new Set(chapters.filter((c) => c.sheet).map((c) => c.sheet))].map((s) => h("div", { class: "guide-part" }, h("h4", {}, s), chapters.filter((c) => c.sheet === s).map((c) => chapterRow(use, c)))))],
  ].filter(Boolean);
}
