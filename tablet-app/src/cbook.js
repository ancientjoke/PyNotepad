// "The C Programming Language" by Kernighan and Ritchie, section by section, for CSSE2310: what each one
// is about, how much it is needed, what has changed since 1988, and exercises with solutions. The book
// itself is not part of the app. Who has it as a PDF adds it to the course, and each section opens it
// at the right page.

import { rich, sheet, linesOf, titleOf } from "./formulas.js";
import { contents } from "./lesson.js";
import { textOf } from "./material.js";
import { settings } from "./settings.js";
import { store } from "./store.js";
import { button, h, iconButton, segments } from "./ui.js";
import { icon } from "./icons.js";
import { heading, readKey, taskBox } from "./weeks.js";

export const LEVELS = { core: "Essential", good: "Helpful", skim: "In passing", old: "Outdated" };
export const sectionsOf = (cbook) => cbook.flatMap((p) => p.sections);
const label = (s) => `${s.n} ${s.title}`, exercises = (s) => s.lines.filter((l) => l.box === "task").length;
const row = (use, s) => button([h("span", { class: "number" }, s.n), h("span", { class: "text" }, rich(s.title, 15), exercises(s) > 0 && h("small", {}, ` ${exercises(s)} solved`)), h("small", { class: `level ${s.level}` }, LEVELS[s.level]), settings.read?.[readKey(use, s)] ? h("span", { class: "tick", "aria-label": "Read" }, "\u2713") : null, icon("next")], () => use.chapter(s.id), { class: "chapter-row", "aria-label": label(s) });

/** Rows for the sections that fit, for the pages of a week and of a topic. */
export const bookRows = (use, fits) => sectionsOf(use.cbook || []).filter(fits).map((s) => row(use, s));
/** The sections that belong to a chapter, below it. */
export const bookChips = (use, number) => { const list = sectionsOf(use.cbook || []).filter((s) => s.see.includes(number) && /^\d/.test(s.n) && s.level !== "old"); return list.length > 0 && h("section", {}, heading("In the C book"), h("div", { class: "page-runs" }, list.map((s) => button(label(s).replaceAll("`", ""), () => use.chapter(s.id, { link: true }), { class: "chip" })))); };

// The PDF of the reader ---------------------------------------------------------------------------------------
const NAMES = /the c programming language|kernighan|\bk ?(and|&)? ?r\b/;
/** The book among the documents, or null. */
export const ownBook = async () => (await store.docs()).find((d) => !d.deleted && d.kind === "pdf" && NAMES.test(d.title.toLowerCase().replace(/[^a-z&]+/g, " "))) || null;
/** The page of a section: where its number and title stand, not counting the table of contents. */
export function pageOf(pages, section) {
  const words = section.title.split(/[^A-Za-z]+/).filter(Boolean).slice(0, 3).join("[^A-Za-z]+"), head = new RegExp(`(^|\\s)${section.n.replace(".", "\\.")}\\.?\\s+${words}`, "i"), at = pages.flatMap((t, i) => (head.test(t.replace(/\s+/g, " ")) ? [i] : []));
  return at.includes(section.page - 1) ? section.page - 1 : at.length ? at[at.length - 1] : Math.min((section.page || 1) - 1, Math.max(0, pages.length - 1));
}
/** A button that opens the book, or asks for it. */
function bookButton(use, section = null) {
  const b = button("Open the Book", async () => {
    const doc = await ownBook();
    if (doc) return use.open(doc, section?.page ? pageOf(await textOf(use.app, doc).catch(() => []), section) : null);
    if (await use.addBook()) use.again();
  });
  b.hidden = true;
  ownBook().then((doc) => { b.textContent = doc ? (section?.page ? "Open the Book Here" : "Open the Book") : "Add Your PDF of the Book"; b.hidden = false; });
  return b;
}

/** All sections of the book. `use` is that of the pages in weeks.js, with { cbook, app, addBook(), again() } */
export function cbookPage(use) {
  const all = sectionsOf(use.cbook), body = h("div", { class: "lesson-body cbook" }), chips = h("div", {}), tell = h("p", { class: "info" });
  const show = () => {
    const parts = use.cbook.map((p) => [p, p.sections.filter((s) => settings.cbookAll || s.level === "core")]).filter(([, list]) => list.length), made = parts.map(([p, list]) => h("section", {}, heading(`${p.n === "0" ? "" : `${p.n}. `}${p.title.replace(/^Appendix ([AB]): /, "")}`), h("p", { class: "info" }, rich(p.about, 14.5)), h("div", {}, list.map((s) => row(use, s)))));
    body.replaceChildren(...made);
    chips.replaceChildren(contents(parts.map(([p], i) => [p.n === "0" ? "Before you begin" : /^\d/.test(p.n) ? `${p.n} ${p.title.split(/[,:]/)[0]}` : `Appendix ${p.n}`, made[i]])));
    tell.textContent = `Kernighan and Ritchie, second edition, for CSSE2310. ${all.filter((s) => settings.read?.[readKey(use, s)]).length} of ${all.length} sections read, ${all.reduce((n, s) => n + exercises(s), 0)} questions with full solutions.`;
  };
  show();
  return h("article", { class: "lesson week" }, h("div", { class: "lesson-title" }, h("h2", {}, "The C Programming Language"), use.grow && iconButton("full", "Read Large", use.grow)), tell,
    h("div", { class: "detail-actions" }, segments([[true, "All Sections"], [false, "Essential for CSSE2310"]], settings.cbookAll, (value) => { settings.cbookAll = value; show(); }), bookButton(use)), chips, body);
}

/** One section of the book. */
export function cbookSection(use, id) {
  const all = sectionsOf(use.cbook), at = all.findIndex((s) => s.id === id), section = all[at], { lines } = section, tasks = [];
  const put = async (list, name) => use.put(await sheet(list, { title: name, width: 540, color: settings.shape.c, bw: true }));
  const box = (line) => { if (line.box === "task") { const e = taskBox(line, section, use, put); tasks.push(e); return e; } return line.box === "question" && h("div", { class: "box question" }, h("div", { class: "cat-heading" }, h("b", { class: "box-title" }, rich(titleOf(line), 15)), button("On the Page", () => put(line.lines, titleOf(line)), { class: "chip" })), linesOf(line.lines, 17, use.draw)); };
  const body = h("div", { class: "lesson-body notes-page" }, linesOf(lines, 17, (line) => box(line) || use.draw(line)));
  // "chapter 7" is one of ours, "section 5.3" one of the book
  const list = [], walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), LINK = /(?<!book\u2019s )\b([Cc]hapter \d+|[Ss]ection \d\.\d+)/;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (LINK.test(node.data) && !node.parentElement.closest("svg, .tex, button, code, pre")) list.push(node);
  for (const text of list) text.replaceWith(...text.data.split(LINK).map((s, i) => { const ours = i % 2 && /^c/i.test(s), to = i % 2 ? (ours ? use.deep.find((c) => c.number === Number(s.match(/\d+/)[0])) : all.find((o) => o.n === s.match(/\d.*/)[0] && o.id !== id)) : null; return to ? button(s, () => use.chapter(to.id, { link: true }), { class: "page-link", "aria-label": ours ? `Chapter ${to.number}: ${to.title}` : `Section ${label(to)}` }) : s; }));
  const near = (step, name) => { const s = all[at + step]; return s ? button([step < 0 && icon("back"), h("span", { class: "text" }, rich(label(s), 14)), step > 0 && icon("next")], () => use.chapter(s.id), { class: "near", "aria-label": name }) : h("i"); };
  const key = readKey(use, section), done = button("", () => { const read = { ...(settings.read || {}) }; if (read[key]) delete read[key]; else read[key] = 1; settings.read = read; tell(); }, { class: "chip" }), tell = () => { done.textContent = settings.read?.[key] ? "\u2713 Read" : "Mark as Read"; };
  tell();
  const solutions = button("", () => { settings.solutions = !settings.solutions; for (const e of tasks) e.set(settings.solutions); say(); }), say = () => { solutions.textContent = settings.solutions ? "Hide All Solutions" : "Show All Solutions"; };
  say();
  const deeper = section.see.map((n) => use.deep.find((c) => c.number === n)).filter(Boolean);
  return h("article", { class: "lesson long" },
    h("div", { class: "lesson-title" }, iconButton("back", use.backTo || "Back to the List", use.back), h("h2", {}, rich(label(section), 20)), use.grow && iconButton("full", "Read Large", use.grow)),
    h("p", { class: "info" }, h("span", { class: `level ${section.level}` }, LEVELS[section.level]), [section.level === "core" ? " for CSSE2310" : "", section.week && `Week ${section.week}`, section.page && `page ${section.page} of the PDF`, tasks.length > 0 && `${tasks.length} ${tasks.length > 1 ? "questions" : "question"} with full solutions`].filter((s) => s !== false && s !== undefined).join(" \u00b7 ")),
    h("div", { class: "detail-actions" }, button("On the Page", () => put(lines, `The C book, ${label(section)}`)), tasks.length > 1 && solutions, section.page && bookButton(use, section)),
    tasks.length > 2 && contents(tasks.map((e, i) => [lines.filter((l) => l.box === "task")[i].title.replace(/^Exercises? /, "").split(":")[0], e])), body,
    deeper.length > 0 && h("section", {}, heading("Explained in depth"), h("div", { class: "page-runs" }, deeper.map((c) => button(`${c.number}. ${c.title}`, () => use.chapter(c.id, { link: true }), { class: "chip" })))),
    h("div", { class: "detail-actions" }, done),
    h("div", { class: "nears" }, near(-1, "Previous Section"), near(1, "Next Section")));
}
