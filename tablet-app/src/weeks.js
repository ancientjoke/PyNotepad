// A course by week: lectures with the pages of the workbook, classes with their problem sheets, and
// the study guides, all from the pack of the course and from what was uploaded.

import { linesOf, rich, sheet, titleOf } from "./formulas.js";
import { contents, jump, notes } from "./lesson.js";
import { settings } from "./settings.js";
import { button, h, iconButton, segments } from "./ui.js";
import { icon } from "./icons.js";
import { bookChips, bookRows } from "./cbook.js";

export const heading = (name, extra = null) => h("div", { class: "cat-heading" }, h("h3", {}, name), extra);
const span = ([a, b]) => (a === b ? `${a}` : `${a}\u2013${b}`);
/** Which weeks there is something for: those of the pack and those of uploads. */
export const weeksWith = (pack, docs, deep = []) => [...new Set([...(pack?.weeks || []).map((w) => w.n), ...deep.flatMap((c) => c.week || []), ...docs.flatMap((d) => (d.file ? [] : d.weeks || []))])].sort((a, b) => a - b);
/** A chapter of a guide as a line one can tap. */
const chapterRow = (use, chapter) => button([chapter.q ? h("span", { class: "number" }, `Q${chapter.q}`) : null, h("span", { class: "text" }, rich(chapter.title, 15)), icon("next")], () => use.chapter(chapter.id), { class: "chapter-row" });
const entryButton = (use, entry) => button([h("span", { class: "number" }, `p. ${entry.page}`), h("span", { class: "text" }, rich(entry.text, 14.5))], () => use.file(entry.file, entry.at), { class: "book-row", "aria-label": `Workbook page ${entry.page}` });
const bookSection = (use, section) => h("div", { class: "book-section" }, section.name && h("h4", {}, `${section.n} ${section.name}`), h("div", { class: "book-rows" }, section.entries.map((e) => entryButton(use, e))));
/** Chapters that explain the course in depth, with a tick for those that were read. */
export const readKey = (use, chapter) => `${use.course} ${chapter.id}`;
const deepRow = (use, chapter) => button([h("span", { class: "number" }, String(chapter.number)), h("span", { class: "text" }, chapter.title, chapter.n && h("small", {}, ` ${chapter.n}, p. ${chapter.from}\u2013${chapter.to}`)), settings.read?.[readKey(use, chapter)] ? h("span", { class: "tick", "aria-label": "Read" }, "\u2713") : null, icon("next")], () => use.chapter(chapter.id), { class: "chapter-row", "aria-label": `${chapter.number}. ${chapter.title}` });
/** The part of a page that lists them, or nothing. */
export const deepParts = (use, list) => (list.length ? [[list.every((c) => c.short) ? "Past exams" : "In depth", h("section", { class: "deep" }, heading(list.every((c) => c.short) ? "Past exams, solved in full" : "Explained in depth", h("span", { class: "info" }, `${list.filter((c) => settings.read?.[readKey(use, c)]).length} of ${list.length} read`)), h("div", {}, list.flatMap((c) => [c.part && list.length > 12 && h("h4", {}, c.part), deepRow(use, c)])))]] : []);
/** All questions with a full solution: { chapter, at (which one of the chapter), task, about (the chapter that explains it) } */
export const tasksOf = (deep) => deep.flatMap((chapter) => chapter.lines.filter((l) => l.box === "task").map((task, at) => ({ chapter, at, task, about: deep.find((c) => c.number === task.see) || chapter })));
/** Those about one topic, with where they come from. Past papers come first. */
export const taskParts = (use, topic) => {
  const all = tasksOf(use.deep).filter((t) => !t.task.topics && t.about.topic === topic).sort((a, b) => Boolean(b.chapter.short) - Boolean(a.chapter.short)), best = all.filter((t) => t.task.why);
  const part = (name, title, list) => (list.length ? [[name, h("section", { class: "solved" }, heading(title, h("span", { class: "info" }, String(list.length))), h("div", {}, list.map(({ chapter, at, task }) => button([h("span", { class: "text" }, h("small", { class: "from" }, chapter.short || `Chapter ${chapter.number}`), rich(task.title, 15)), task.marks ? h("small", {}, `${task.marks} marks`) : null, icon("next")], () => use.chapter(chapter.id, { at }), { class: "chapter-row" }))))]] : []);
  return [...part("Best questions", "The most relevant questions", best), ...part("Solved questions", best.length ? "More questions with full solutions" : "Questions with full solutions", all.filter((t) => !t.task.why))];
};
/** Questions of past papers for the end of the page of a topic: those about it in full, and the way to others that touch it. */
export const examParts = (use, topic) => {
  const list = tasksOf(use.deep).filter((t) => t.task.topics?.includes(topic)).sort((a, b) => a.task.topics.indexOf(topic) - b.task.topics.indexOf(topic)), own = list.filter((t) => t.task.topics[0] === topic), near = list.filter((t) => t.task.topics[0] !== topic);
  const put = async (lines, name) => use.put(await sheet(lines, { title: name, width: 540, color: settings.shape.c, bw: true }));
  return list.length ? [["Exam questions", h("section", { class: "solved exams" }, heading("Exam questions about this topic", h("span", { class: "info" }, [...new Set(list.map((t) => t.chapter.short))].join(", "))), own.map(({ chapter, task }) => taskBox(task, chapter, use, put)), near.length > 0 && h("div", {}, own.length > 0 && h("p", { class: "info" }, "These touch it, too:"), near.map(({ chapter, at, task }) => button([h("span", { class: "text" }, rich(task.title, 15)), h("small", {}, `${task.marks} marks`), icon("next")], () => use.chapter(chapter.id, { at }), { class: "chapter-row" }))))]] : [];
};
/** A question whose solution opens with a tap. */
export function taskBox(line, chapter, use, put) {
  const name = `${chapter.short ? `${chapter.short}, ` : ""}${line.title}`, see = line.see !== chapter.number && use.deep.find((c) => c.number === line.see), work = h("div", { class: "work" });
  let open = null;
  // With an explained version there are two views: what one would write, and each step with its reasons
  const views = { work: [line.why ? "Full Working" : "Full Solution", line.work], ...(line.why ? { why: ["Explained", line.why] } : {}) }, made = {}, tabs = {};
  const set = (to) => { open = to === true ? "work" : to || null; if (open) work.replaceChildren(...(made[open] ||= notes(views[open][1], use))); work.hidden = !open; for (const [id, tab] of Object.entries(tabs)) { tab.textContent = id === open && !line.why ? "Hide the Solution" : views[id][0]; tab.classList.toggle("main", line.why ? id === (open || "work") : true); tab.setAttribute("aria-expanded", String(id === open)); } };
  for (const id of Object.keys(views)) tabs[id] = button("", () => { const shut = open === id; set(shut ? null : id); if (shut) jump(element); });
  const element = h("div", { class: "box task" }, h("div", { class: "cat-heading" }, h("b", { class: "box-title" }, rich(line.title, 16)), line.marks && h("span", { class: "info" }, `${line.marks} marks`)), notes(line.lines, use),
    h("div", { class: "detail-actions" }, Object.values(tabs), button("Solve on the Page", () => put(line.lines, name)), button("With Solution", () => put([...line.lines, { head: open === "why" ? "Explained" : "Solution" }, ...views[open || "work"][1]], name)), see && button(`Chapter ${see.number}`, () => use.chapter(see.id, { link: true }), { "aria-label": `Chapter ${see.number}: ${see.title}` })), work);
  set(Boolean(settings.solutions));
  return Object.assign(element, { set });
}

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
  if (lectures.length) part("Lectures", "Lectures", lectures.map((f) => { const pages = (f.book || []).filter(Boolean); return h("div", { class: "lecture" }, h("div", { class: "cat-heading" }, h("h4", {}, f.title, h("small", {}, f.book ? ` ${f.date}, workbook pages ${span([pages[0], pages[pages.length - 1]])}` : ` ${f.pages} slides`)), button([icon("book"), "Open"], () => use.file(f.id, 0), { class: "chip", "aria-label": `Open ${f.title}` })), pack.book.filter((s) => s.entries.some((e) => e.file === f.id)).map((s) => bookSection(use, { ...s, ...(f.book ? {} : { n: "", name: "" }), entries: s.entries.filter((e) => e.file === f.id) }))); }));
  const deep = deepParts(use, use.deep.filter((c) => c.week === n));
  for (const [short, element] of deep) { parts.push([short, element]); body.append(element); }
  const inBook = bookRows(use, (s) => s.week === n);
  if (inBook.length) part("In the C book", "C book", h("div", {}, inBook));
  const groups = [...new Set(files.filter((f) => f.part === "tutorial" && f.group).map((f) => f.group))];
  if (groups.length) part(pack.slides ? "Labs and exercises" : "Applied classes and problem sheets", pack.slides ? "Labs" : "Classes", groups.map((group) => h("div", { class: "class-group" }, h("div", { class: "cat-heading" }, h("h4", {}, group), h("span", { class: "row" }, files.filter((f) => f.group === group).map((f) => button({ questions: "Questions", solutions: "Solutions", pages: "Course Pages" }[f.role] || f.role, () => use.file(f.id, 0), { class: "chip", "aria-label": `${group}: ${f.role}` })))), h("div", {}, pack.chapters.filter((c) => c.sheet === group).map((c) => chapterRow(use, c))))));
  const guides = chapters.filter((c) => !c.sheet);
  if (guides.length) part("Explanations from your study guides", "Study guides", byGuide(use, guides));
  const own = docs.filter((d) => !d.file && !d.pack && d.weeks?.includes(n));
  if (own.length) part("Your files", "Your files", own.map((d) => button([icon(d.kind === "pdf" ? "pdf" : "book"), h("span", { class: "text" }, d.title), icon("next")], () => use.open(d), { class: "chapter-row" })));
  const about = [...new Set([...pack?.book.filter((s) => s.week === n).map((s) => s.topic) || [], ...chapters.map((c) => c.topic), ...use.deep.filter((c) => c.week === n).map((c) => c.topic), ...own.map((d) => d.topic)])].filter((i) => topics[i]);
  if (about.length) part("Topics of the catalogue", "Topics", h("div", { class: "lesson-list" }, about.map((i) => button([h("b", {}, topics[i].topic.n), h("span", {}, "Method, examples, exercises")], () => use.topic(i), { class: "way" }))));
  return h("article", { class: "lesson week" }, h("div", { class: "lesson-title" }, h("h2", {}, `Week ${n}${week ? `: ${week.name}` : ""}`), week?.dates && h("span", { class: "info" }, week.dates), use.grow && iconButton("full", "Read Large", use.grow)), week && h("p", { class: "info" }, week.about), parts.length > 1 && contents(parts), body, h("div", { class: "detail-actions" }, button([icon("import"), `Add Files for Week ${n}`], use.upload)));
}

/** All sections of the workbook, and a way to any page of it. */
export function bookPage(use) {
  const { pack } = use, input = h("input", { type: "number", inputMode: "numeric", min: 1, max: pack.last, placeholder: "Page", "aria-label": "Page of the Workbook" }), go = () => { const at = pack.place(Number(input.value)); if (at) use.file(at.file.id, at.at); else { input.classList.add("wrong"); setTimeout(() => input.classList.remove("wrong"), 600); } };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  if (pack.slides) return h("article", { class: "lesson week" }, h("div", { class: "lesson-title" }, h("h2", {}, "All Slides"), use.grow && iconButton("full", "Read Large", use.grow)), h("p", { class: "info" }, "What is on which slide of the lectures. A tap opens it."),
    h("div", { class: "lesson-body" }, pack.weeks.filter((w) => pack.book.some((s) => s.week === w.n)).map((w) => h("section", {}, heading(`Week ${w.n}: ${w.name}`), pack.book.filter((s) => s.week === w.n).map((s) => bookSection(use, { ...s, n: s.n.replace("L", "Lecture ") }))))));
  const chapters = [...new Set(pack.book.map((s) => s.n.split(".")[0]))], names = { 1: "Ordinary differential equations", 2: "Functions of several variables", 3: "Partial derivatives and tangent planes" };
  return h("article", { class: "lesson week" }, h("div", { class: "lesson-title" }, h("h2", {}, "Workbook"), h("span", { class: "row" }, input, button("Go", go, { class: "chip" })), use.grow && iconButton("full", "Read Large", use.grow)),
    h("p", { class: "info" }, `Pages ${pack.book[0].entries[0].page} to ${pack.last}, with what was written in the lectures.`),
    h("div", { class: "lesson-body" }, chapters.map((c) => h("section", {}, heading(`${c}. ${names[c] || ""}`), pack.book.filter((s) => s.n.split(".")[0] === c).map((s) => bookSection(use, s))))));
}

/** Every coding concept of a course, by chapter; a tap opens the chapter at it. */
export function conceptPage(use) {
  const list = use.deep.filter((c) => c.code), all = list.reduce((n, c) => n + c.code.filter((l) => l.head).length, 0), name = use.course === "CSSE2010" ? "AVR Coding" : "C Coding";
  return h("article", { class: "lesson week concepts" }, h("div", { class: "lesson-title" }, h("h2", {}, name), use.grow && iconButton("full", "Read Large", use.grow)),
    h("p", { class: "info" }, `${all} concepts in ${list.length} chapters. Each with a complete small program, every line explained, and what happens in ${use.course === "CSSE2010" ? "the registers of the chip" : "memory"}.`),
    h("div", { class: "lesson-body" }, list.map((c) => h("section", {}, heading(`${c.number}. ${c.title}`.replace(/\*\*|__/g, ""), c.week && h("span", { class: "info" }, `Week ${c.week}`)), h("div", { class: "concept-list" }, c.code.filter((l) => l.head).map((l, i) => button(h("span", { class: "text" }, rich(l.head, 14)), () => use.chapter(c.id, { concept: i }), { class: "chip" })))))));
}

/** One chapter, of a guide or of the course explained in depth. `lines`: what is in it. */
export function chapterPage(use, id, full) {
  const { pack } = use, deep = use.deep.some((c) => c.id === id), all = deep ? use.deep : pack.chapters, at = all.findIndex((c) => c.id === id), chapter = all[at], guide = deep ? null : pack.file(chapter.guide), title = chapter.title.replace(/\*\*|__/g, ""), place = (page) => pack?.place(page), brief = deep && chapter.brief, ways = [chapter.code && ["code", "Code"], brief && ["short", "Concise"], (brief || chapter.code) && ["long", "In Detail"]].filter(Boolean), wanted = chapter.code ? settings.codeView : settings.detail ? "long" : "short", way = ways.some(([w]) => w === wanted) ? wanted : ways.length ? "long" : "", lines = way === "code" ? chapter.code : way === "short" ? [...brief, ...full.slice(full.findIndex((l, i) => l.box === "task" || (l.head && full[i + 1]?.box === "task")))] : full, paper = chapter.short && pack?.files.find((f) => f.part === "exam" && f.title.endsWith(chapter.short));
  const put = async (list, name) => use.put(await sheet(list, { title: name, width: 540, color: settings.shape.c }));
  const tasks = [], task = (line) => { const e = taskBox(line, chapter, use, put); tasks.push(e); return e; };
  const box = (line) => line.box === "task" ? task(line) : (line.box === "example" || line.box === "question") && h("div", { class: `box ${line.box}` }, h("div", { class: "cat-heading" }, h("b", { class: "box-title" }, rich(titleOf(line), 15)), button("On the Page", () => put(line.lines, titleOf(line)), { class: "chip" })), notes(line.lines, use));
  const heads = lines.filter((l) => l.head), body = h("div", { class: "lesson-body notes-page" }, linesOf(lines, 17, (line) => box(line) || use.draw(line))), names = tasks.length > 7 ? tasks.map((e, i) => [String(i + 1), e]) : [...body.querySelectorAll(":scope > h4")].map((e, i) => [h("span", { class: "text" }, rich(heads[i].head.replace(/\*\*|__/g, ""), 13)), e]);
  // "p. 23" leads to that page of the workbook, "chapter 7" to that chapter
  for (const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), list = []; ;) {
    const node = walker.nextNode();
    if (node) { if (/\bpp?\.\s*\d{2,3}|\b[Cc]hapter \d/.test(node.data) && !node.parentElement.closest("svg, .tex, button, code, pre")) list.push(node); continue; }
    for (const text of list) text.replaceWith(...text.data.split(/(\bpp?\.\s*\d{2,3}(?:\u2013\d{2,3})?|\b[Cc]hapter \d+)/).map((s, i) => { const other = i % 2 && deep && /^c/i.test(s) && use.deep.find((c) => c.number === Number(s.match(/\d+/)[0]) && c.id !== id); if (other) return button(s, () => use.chapter(other.id, { link: true }), { class: "page-link", "aria-label": `Chapter ${other.number}: ${other.title}` }); const to = i % 2 && s[0] === "p" && place(Number(s.match(/\d+/)[0])); return to ? button(s, () => use.file(to.file.id, to.at), { class: "page-link", "aria-label": `Workbook page ${s.match(/\d+/)[0]}` }) : s; }));
    break;
  }
  const near = (step, label) => { const c = all[at + step]; return c && (deep || c.guide === chapter.guide) && button([step < 0 && icon("back"), h("span", { class: "text" }, rich(`${deep ? `${c.number}. ` : c.q ? `Q${c.q} ` : ""}${c.title}`, 14)), step > 0 && icon("next")], () => use.chapter(c.id), { class: "near", "aria-label": label }); };
  const key = readKey(use, chapter), done = deep && button("", () => { const read = { ...(settings.read || {}) }; if (read[key]) delete read[key]; else read[key] = 1; settings.read = read; tell(); }, { class: "chip" }), tell = () => { done.textContent = settings.read?.[key] ? "\u2713 Read" : "Mark as Read"; };
  if (done) tell();
  const everySolution = () => { const b = button("", () => { settings.solutions = !settings.solutions; for (const e of tasks) e.set(settings.solutions); say(); }), say = () => { b.textContent = settings.solutions ? "Hide All Solutions" : "Show All Solutions"; }; say(); return b; };
  return h("article", { class: way === "code" ? "lesson long coding" : deep ? "lesson long" : "lesson" },
    h("div", { class: "lesson-title" }, iconButton("back", use.backTo || "Back to the List", use.back), h("h2", {}, rich(`${deep ? `${chapter.number}. ` : chapter.q ? `Q${chapter.q}. ` : ""}${chapter.title}`, 20)), use.grow && iconButton("full", "Read Large", use.grow)),
    h("p", { class: "info" }, (deep ? [chapter.n && `Workbook ${chapter.n}`, chapter.from && `pages ${chapter.from}\u2013${chapter.to}`, chapter.week ? `Week ${chapter.week}` : chapter.topic === undefined ? "The exam" : chapter.short ? "" : "Later in the course", tasks.length > 0 && `${tasks.length} questions with full solutions`] : [chapter.sheet, guide.title, `Week ${chapter.week}`]).filter(Boolean).join(" \u00b7 ")),
    h("div", { class: "detail-actions" }, button("On the Page", () => put(lines, title), {}), tasks.length > 0 && everySolution(), paper && button("Open the Paper", () => use.file(paper.id, 0)), guide && button("Open the PDF", () => use.file(guide.id, chapter.page)), place(chapter.from) && button("Open the Workbook", () => { const to = place(chapter.from); use.file(to.file.id, to.at); }), chapter.sheet && pack.files.filter((f) => f.group === chapter.sheet && f.role === "questions").map((f) => button("Questions", () => use.file(f.id, 0)))),
    ways.length > 1 && h("div", { class: "views" }, segments(ways, way, (view) => { if (chapter.code) settings.codeView = view; if (view !== "code") settings.detail = view === "long"; use.redraw(); })),
    names.length > 2 && contents(names), body,
    deep && bookChips(use, chapter.number),
    done && h("div", { class: "detail-actions" }, done),
    h("div", { class: "nears" }, near(-1, "Previous Chapter") || h("i"), near(1, "Next Chapter") || h("i")));
}

/** What the pack has about a topic, for the page of the topic: [[short name, element] ...] */
export function topicParts(use, index) {
  const { pack } = use, inBook = bookRows(use, (s) => use.deep.find((c) => c.number === s.see[0])?.topic === index);
  if (!pack) return inBook.length ? [["C book", h("section", {}, heading("In the C book"), h("div", {}, inBook))]] : [];
  const book = pack.book.filter((s) => s.topic === index), chapters = pack.chapters.filter((c) => c.topic === index);
  return [
    book.length && ["Lectures", h("section", {}, heading("In the lectures"), book.map((s) => bookSection(use, pack.slides ? { ...s, n: s.n.replace("L", "Lecture ") } : s)))],
    chapters.length && ["Study guides", h("section", {}, heading("From your study guides"), byGuide(use, chapters.filter((c) => !c.sheet)))],
    chapters.some((c) => c.sheet) && ["Problem sheets", h("section", {}, heading("From the problem sheets"), [...new Set(chapters.filter((c) => c.sheet).map((c) => c.sheet))].map((s) => h("div", { class: "guide-part" }, h("h4", {}, s), chapters.filter((c) => c.sheet === s).map((c) => chapterRow(use, c)))))],
  ].filter(Boolean);
}
