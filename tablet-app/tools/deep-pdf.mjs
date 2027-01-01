// The chapters of a course as a book: node tools/deep-pdf.mjs MATH1052 out.pdf
// The guide to the C book is CBOOK. Letters are black for it and for ELEC2300 and ELEC2400; a third
// argument "black" gives white letters for black paper, which tools/smaller.py puts below.
// Needs a finished build (www/maths.js) and Playwright with Chromium.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { withFormulas } from "../src/catalog/art.js";
import { DEEP, readBook } from "../src/catalog/deep.js";
import { ILLUSTRATIONS } from "../src/catalog/illustrations.js";
import { noteOf } from "../src/catalog/notes.js";
import { TRACES } from "../src/catalog/traces.js";
import { CODE_COLORS, highlight } from "../src/highlight.js";
import { traceFigure } from "../src/figures.js";

const [course = "MATH1052", out = "book.pdf", paper = "white", view = ""] = process.argv.slice(2), CONCISE = view === "concise", GUIDE = course === "CBOOK", EXAMS = /^ELEC/.test(course), BW = GUIDE || EXAMS, BLACK = paper === "black", TITLE = GUIDE ? "The C book for CSSE2310" : EXAMS ? `${course} exam solved` : `${course} explained`, here = new URL("..", import.meta.url).pathname;
const { typeset } = await import(`${here}www/maths.js`), pictures = new Map(withFormulas(ILLUSTRATIONS, typeset).map((f) => [f.id, f]));
const esc = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const made = new Map();
/** A formula as a drawing; the same outline is used again where it occurs again. */
const maths = (tex, size, block) => {
  const f = typeset(tex, block), k = size / 16, key = `${block}${tex}`;
  if (!made.has(key)) made.set(key, { id: `f${made.size}`, d: f.d });
  return `<svg class="${block ? "block" : "inline"}" viewBox="0 0 ${f.w} ${f.h}" style="width:${(f.w * k).toFixed(2)}pt;height:${(f.h * k).toFixed(2)}pt;vertical-align:${(-(f.h - f.up) * k).toFixed(2)}pt"><use href="#${made.get(key).id}"/></svg>`;
};
const SIZE = 10.4;
/** Texts with formulas and **bold**; a sign after a formula stays with it. */
const rich = (text, size = SIZE) => {
  let html = "";
  text.split(/`([^`]+)`/).forEach((outer, c) => { if (c % 2) html += `<code>${esc(outer).replaceAll("*", "&#42;").replaceAll("_", "&#95;")}</code>`; else outer.split(/\$((?!\s)[^$]*?[^$\s])\$(?![\w])/).forEach((part, i, all) => {
    if (i % 2) { const sign = all[i + 1]?.match(/^[.,;:!?)\u201d\u2019]+/)?.[0]; if (sign) all[i + 1] = all[i + 1].slice(sign.length); const before = html.match(/[(\u201c\u2018]$/)?.[0] || ""; if (before) html = html.slice(0, -1); html += sign || before ? `<span class="keep">${before}${maths(part, size * 1.02, false)}${sign || ""}</span>` : maths(part, size * 1.02, false); } else html += esc(part);
  }); });
  return html.replace(/\*\*(.+?)\*\*/gs, "<b>$1</b>").replace(/__(.+?)__/gs, "<i>$1</i>");
};
class Path { d = ""; moveTo(x, y) { this.d += `M${x} ${y}`; } lineTo(x, y) { this.d += `L${x} ${y}`; } quadraticCurveTo(...v) { this.d += `Q${v.join(" ")}`; } bezierCurveTo(...v) { this.d += `C${v.join(" ")}`; } arc(x, y, r) { this.d += `M${x + r} ${y}A${r} ${r} 0 1 0 ${x - r} ${y}A${r} ${r} 0 1 0 ${x + r} ${y}`; } closePath() { this.d += "Z"; } }
const INK = BLACK ? "#ffffff" : "#1b1d20", BRIGHT = { "#1e66f5": "#4c8dff", "#f77f00": "#ff9f45", "#2e9e44": "#4cc764", "#d62828": "#ff5d5d", "#7c3aed": "#a77bff", "#0e9f9a": "#2bc4be", "#7d8794": "#9aa4af", "#8b5e34": "#b98a5f" }, shade = (c) => (BLACK ? BRIGHT[c] || c : c) || INK;
const drawing = (id) => {
  const f = pictures.get(id), item = { own: f, x: 0, y: 0, w: f.w, h: f.h }, paths = f.parts.map(([c, w, d, fill, o]) => { const p = new Path(); traceFigure(item, d, p); return fill ? `<path d="${p.d}" fill="${shade(c)}" opacity="${o || 1}"/>` : `<path d="${p.d}" fill="none" stroke="${shade(c)}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`; }).join("");
  const texts = f.t.map(([s, x, y, size, align, bold, c, mono]) => `<text${mono ? ' class="mono"' : ""} x="${x}" y="${y}" font-size="${size}" fill="${shade(c)}" font-weight="${bold ? 700 : 400}" text-anchor="${{ left: "start", center: "middle", right: "end" }[align]}" dominant-baseline="central">${esc(s)}</text>`).join("");
  return `<figure><svg viewBox="0 0 ${f.w} ${f.h}" style="width:${Math.min(430, f.w * 0.92)}pt">${paths}${texts}</svg><figcaption><b>${esc(f.n)}.</b> ${esc(noteOf(id))}</figcaption></figure>`;
};
let asked = 0; // the questions are counted, so that the list of questions can lead to them
const names = { surface: "Surface, contours, gradient", ode: "Slope field and Euler's method", spring: "Spring with damper and force", field: "Vector field and work" };
/** Code in colors. What was typed in a session is bold. */
const program = ({ code, lang, name, bad }) => `<div class="code ${lang === "term" ? "term" : ""} ${bad ? "bad" : ""}">${bad || name ? `<b class="file">${bad ? "wrong" : esc(name)}</b>` : ""}<pre>${highlight(code, lang).map((l) => l.map(([s, kind]) => (kind === "typed" ? `<b>${esc(s)}</b>` : kind && BW ? `<span class="k-${kind}">${esc(s)}</span>` : kind ? `<span style="color:${CODE_COLORS[kind]}">${esc(s)}</span>` : esc(s))).join("")).join("\n")}</pre></div>`;
const block = (line) => {
  if (typeof line === "string") return `<p>${rich(line)}</p>`;
  if (line.tex) return `<div class="tex${line.framed ? " framed" : ""}">${maths(line.tex, SIZE * (line.framed ? 1.2 : 1.12), true)}</div>`;
  if (line.code !== undefined) return program(line);
  if (line.section) return `<h2 class="section" id="s${line.section.n}"><b>${line.section.n}</b><span>${rich(line.section.title, 14)}</span><small class="${line.section.level}">${LEVELS[line.section.level]}</small></h2><p class="where">${[line.section.week && `Week ${line.section.week}`, line.section.page && `page ${line.section.page} of the PDF`, line.section.see.length && `CSSE2310 explained: chapter ${line.section.see.join(", ")}`].filter(Boolean).join(" \u00b7 ")}</p>`;
  if (line.head) return `<h2>${rich(line.head, 13)}</h2>`;
  if (line.fig) return drawing(line.fig);
  if (line.explore) return `<p class="app">In the app, a picture that you can move stands here: <b>${names[line.explore] || `the memory step by step, ${TRACES.find((t) => line.explore.endsWith(` ${t.id}`)).n}`}</b>.</p>`;
  if (line.list) { const tag = line.numbered ? "ol" : "ul"; return `<${tag}>${line.list.map((l) => `<li>${rich(l)}</li>`).join("")}</${tag}>`; }
  if (line.table) return `<table>${line.table.map((r, i) => `<tr>${r.map((c) => (i || line.plain ? `<td>${rich(c, 9.6)}</td>` : `<th>${rich(c, 9.6)}</th>`)).join("")}</tr>`).join("")}</table>`;
  if (line.box === "task") return `<section class="box task" id="q${asked++}"><h3><span>${rich(line.title, 10.8)}</span>${line.marks ? `<span class="marks">${line.marks} marks</span>` : ""}</h3>${line.lines.map(block).join("")}<h4>${line.why ? "Full working" : "Solution"}</h4>${line.work.map(block).join("")}${line.why ? `<h4>Explained</h4>${line.why.map(block).join("")}` : ""}</section>`;
  if (line.walk) return `<section class="walk"><h3>${esc(line.walk)}</h3>${(line.intro || []).map(block).join("")}${line.steps.map((s) => `<div class="step">${program({ code: s.code, lang: line.lang, name: s.from > 1 ? `from line ${s.from}` : "" })}<div>${s.lines.map(block).join("")}</div></div>`).join("")}</section>`;
  if (line.rows) return `<section class="steps">${line.steps ? `<h3>${rich(line.steps, 10)}</h3>` : ""}${line.rows.map((r) => `<div class="row${r.framed ? " framed" : ""}"><div>${r.tex ? maths(r.tex, SIZE * 1.02, true) : rich(r.text)}</div>${r.why ? `<div class="reason">${rich(r.why, 8.8)}</div>` : ""}</div>`).join("")}</section>`;
  if (line.slide) return ""; // pictures of the lectures stay in the app
  if (line.box === "mind") return `<aside>${line.lines.map(block).join("")}</aside>`;
  if (line.box) return `<section class="box ${line.box}"><h3>${rich(line.title || "", 10.8)}</h3>${line.lines.map(block).join("")}</section>`;
  throw new Error(JSON.stringify(line));
};
const LEVELS = { core: "Essential", good: "Helpful", skim: "In passing", old: "Outdated" };
/** What the cover says, and the line below the title of a chapter. */
const BOOK = {
  MATH1052: { about: "Multivariate calculus and ordinary differential equations: every topic of the course from the idea up, with the reason for each step.", more: (n) => `With ${n} questions and their full solutions: both past papers (Summer 2025 and Semester 1 2026), the applied classes, the problem sheets, a practice paper, and further questions in the style of the exam. Page numbers refer to the workbook.`, where: (c, n) => (c.short?.startsWith("Questions") ? `${n} questions, each with full working and explained` : c.short ? `${n} questions, 100 marks, 120 minutes, no calculator` : c.topic === undefined ? "The exam" : c.number === 25 ? "Looking back" : "Later in the course: your workbook may use another order or other numbers") },
  CSSE2010: { about: "Introduction to computer systems: from the bit through gates, flip-flops and state machines to the processor, and then the ATmega324A, in assembly and in C.", more: (n) => `With ${n} questions, each with full working and explained. All C and assembly programs were built with avr-gcc or avra and run in a simulator; they were not tried on the real board. This book follows the lectures and labs of weeks 1 to 10. It was written for studying and is not from UQ.`, where: (c) => (c.week ? `Week ${c.week}` : "") },
  CSSE2310: { about: "Computer systems principles and programming: C from the first program to linked lists and gdb, then processes, pipes, threads, networks, memory and file systems. At the end a program for each topic, built step by step.", more: (n) => `With ${n} questions and their full solutions. Every program in this book was compiled and run, and every output is what it really printed (gcc 13, Linux). This book was written for studying and is not from UQ. UQ publishes no list of topics by week; the weeks given here follow the dates of the assignments and the titles of lectures.`, where: (c) => (c.week ? `Week ${c.week}` : "") },
  ELEC2300: { about: "Electromagnetism and Electromechanics: the final exam of Semester 1 2026, every question with its full working and with drawings.", more: (n) => `${n} questions, 35 marks. The solutions were written for studying and are not from UQ. The questions are given in short; keep the paper beside it. All numbers were checked with a second, independent calculation.`, where: () => "5 questions, 35 marks, 120 minutes" },
  ELEC2400: { about: "Electronic Devices and Circuits: the final exam of Semester 1 2026, every question with its full working and with drawings.", more: () => "5 questions, 50 marks. The solutions were written for studying and are not from UQ. The questions are given in short; keep the paper beside it. All numbers were checked with a second, independent calculation.", where: () => "5 questions, 50 marks, 120 minutes" },
  CBOOK: { about: "\u201cThe C Programming Language\u201d by Brian Kernighan and Dennis Ritchie, second edition, section by section: how much of it you need for CSSE2310, what stands behind it, and what has changed since 1988.", more: (n) => `With ${n} questions with full solutions, most of them exercises of the book. This guide does not replace the book: read the section there first, then here. All explanations, programs and solutions were written for this guide; the programs were compiled and run (gcc 13, Linux). Page numbers refer to your PDF.`, where: () => "" },
}[course];
const chapters = GUIDE ? readBook("kr").map((p, i) => ({ number: i + 1, no: p.n === "0" ? "\u2022" : p.n, title: p.title.replace(/^Appendix [AB]: /, ""), sections: p.sections, lines: [p.about, ...p.sections.flatMap((s) => [{ section: s }, ...s.lines])] })) : DEEP[course], solved = chapters.map((c) => c.lines.filter((l) => l.box === "task").length), all = solved.reduce((a, b) => a + b, 0);
const where = (c) => (c.n ? `Workbook ${c.n}, pages ${c.from}\u2013${c.to}` : BOOK.where(c, solved[c.number - 1]));
const body = chapters.map((c) => `<article id="c${c.number}"><header><span class="no">${c.no || c.number}</span><h1>${rich(c.title, 19)}</h1><p class="where">${where(c)}</p></header>${c.lines.map(block).join("")}</article>`).join("");
const css = `
@page { size: A4; margin: 20mm 21mm 19mm; }
* { box-sizing: border-box; } body { font: ${SIZE}pt/1.58 Inter, Roboto, "Segoe UI", Arial, sans-serif; color: #1b1d20; margin: 0; }
p { margin: 0 0 7pt; orphans: 3; widows: 3; } svg.inline { display: inline-block; } svg { fill: #1b1d20; } .keep { white-space: nowrap; }
.tex { margin: 9pt 0 10pt 16pt; break-inside: avoid; break-before: avoid; } .tex.framed { width: fit-content; border: 1.1pt solid #1e66f5; border-radius: 3pt; padding: 8pt 14pt; } h2 { font-size: 13pt; line-height: 1.3; margin: 17pt 0 5pt; break-after: avoid; } h3 { font-size: 10.8pt; line-height: 1.45; margin: 0 0 6pt; break-after: avoid; break-inside: avoid; }
ul, ol { margin: 0 0 8pt; padding-left: 17pt; } li { margin-bottom: 3pt; break-inside: avoid; }
article { break-before: page; } header { border-bottom: 1.4pt solid #1e66f5; margin-bottom: 13pt; padding-bottom: 7pt; } header .no { font-size: 11pt; font-weight: 700; color: #1e66f5; } h1 { font-size: 20pt; line-height: 1.22; margin: 1pt 0 3pt; } .where { color: #69727d; font-size: 9pt; margin: 0; }
figure { margin: 12pt 0; text-align: center; break-inside: avoid; } figure svg { fill: none; max-width: 100%; } figcaption { font-size: 8.8pt; line-height: 1.45; color: #535b65; margin: 4pt auto 0; max-width: 400pt; text-align: left; }
.box { border-left: 2.6pt solid #7d8794; background: #f5f6f8; padding: 9pt 13pt 4pt; margin: 12pt 0; -webkit-box-decoration-break: clone; box-decoration-break: clone; } .box.idea { border-color: #1e66f5; background: #f1f5fe; } .box.idea h3 { color: #1e66f5; } .box.trap { border-color: #f77f00; background: #fff6ec; } .box.trap h3 { color: #b45c00; } .box.question { border-color: #7c3aed; background: #f8f5fe; } .box.question h3 { color: #6427c8; } .box.recipe { border-color: #2e9e44; background: #f1f9f3; } .box.recipe h3 { color: #237a35; }
.box.idea, .box.trap, .box.recipe { break-inside: avoid; } .box.task { border-color: #1e66f5; background: none; border-top: .6pt solid #cfd4da; padding-right: 0; } .box.task h3 { display: flex; justify-content: space-between; gap: 12pt; color: #1e4fc0; } .marks { font-weight: 400; color: #69727d; white-space: nowrap; } h4 { font-size: 10pt; margin: 9pt 0 5pt; padding-top: 6pt; border-top: .6pt solid #cfd4da; color: #1e4fc0; break-after: avoid; }
aside { border-left: 1.6pt solid #f77f00; padding: 0 0 0 9pt; margin: 6pt 0 9pt 4pt; font-size: 9.8pt; break-inside: avoid; } aside p { margin: 0; }
.box h3 svg { fill: currentColor; } table { break-inside: avoid; border-collapse: collapse; margin: 4pt 0 11pt; font-size: 9.6pt; line-height: 1.4; } tr { break-inside: avoid; } th, td { text-align: left; padding: 3.5pt 13pt 3.5pt 0; border-bottom: .6pt solid #cfd4da; vertical-align: top; } th { border-bottom: 1.2pt solid #9aa3ad; }
code { font: 0.9em "DejaVu Sans Mono", monospace; background: #eef0f3; border-radius: 2pt; padding: 0 2.5pt; } h1 code, h2 code, h3 code, h4 code { background: none; padding: 0; } text.mono { font-family: "DejaVu Sans Mono", monospace; }
.steps { border: 0.6pt solid #c4cad2; border-radius: 3pt; margin: 8pt 0 11pt; } .steps > h3 { padding: 5pt 10pt; margin: 0; background: #f5f6f8; } .steps .row { display: grid; grid-template-columns: 1.6fr 1fr; gap: 0 12pt; align-items: center; padding: 5pt 10pt; border-top: 0.5pt solid #dfe3e8; break-inside: avoid; } .steps .row:first-of-type { border-top: 0; } .steps .reason { color: #5d6672; font-size: 8.8pt; line-height: 1.4; } .steps .framed { box-shadow: inset 2.4pt 0 0 #1e66f5; background: #f1f5fe; } .steps svg.block { display: block; }
.walk { border: 0.6pt solid #c4cad2; border-radius: 3pt; margin: 9pt 0 12pt; } .walk > h3 { font: 700 9pt "DejaVu Sans Mono", monospace; padding: 5pt 9pt; margin: 0; } .walk .step { display: grid; grid-template-columns: 1.1fr 1fr; gap: 0 10pt; border-top: 0.6pt solid #c4cad2; padding: 0 9pt 0 0; break-inside: avoid; } .walk .step .code { margin: 0; } .walk .step p { margin: 5pt 0; font-size: 9.6pt; } .walk .code pre { font-size: 7.3pt; }
.code { margin: 7pt 0 10pt; } .code pre { font: 8.1pt/1.48 "DejaVu Sans Mono", monospace; background: #f4f5f7; margin: 0; padding: 7pt 10pt; border-radius: 2pt; white-space: pre-wrap; overflow-wrap: anywhere; -webkit-box-decoration-break: clone; box-decoration-break: clone; } .code.term pre { background: none; border: .7pt solid #c4cad1; } .code.bad pre { border-left: 2.4pt solid #d62828; } .code .file { display: inline-block; font-size: 8.4pt; color: #69727d; background: #f4f5f7; padding: 2pt 10pt 0; break-after: avoid; } .code.bad .file { color: #d62828; } .box.question .code pre, .box.question .code .file, .box.idea .code pre, .box.recipe .code pre, .box.trap .code pre, .box.trap .code .file { background: #fff; }
h2.section { display: flex; align-items: baseline; gap: 7pt; font-size: 14.5pt; border-top: 1pt solid #cfd4da; padding-top: 9pt; margin: 22pt 0 1pt; } h2.section b { color: #1e66f5; } h2.section span { flex: 1; } h2.section small { font-size: 8.6pt; font-weight: 600; color: #69727d; border: .7pt solid #c4cad1; border-radius: 2pt; padding: 0 5pt; } h2.section small.core { color: #1e66f5; border-color: #1e66f5; } h2.section + .where { margin-bottom: 7pt; break-after: avoid; } .where:empty { display: none; }
.parts { columns: 2; column-gap: 24pt; font-size: 9pt; margin: 1pt 0 6pt; } .contents .parts a { line-height: 1.42; padding: .2pt 0; break-inside: avoid; } .contents .parts a b { width: 27pt; font-weight: 400; } .parts .core { font-weight: 700; }
.app { color: #535b65; font-size: 9.2pt; border: .6pt solid #cfd4da; padding: 5pt 9pt; }
.cover { height: 252mm; display: flex; flex-direction: column; justify-content: center; } .cover h1 { font-size: 36pt; } .cover p { font-size: 12.5pt; color: #535b65; max-width: 400pt; } .cover .line { width: 62pt; border-top: 4pt solid #1e66f5; margin: 14pt 0; }
.contents { break-before: page; } .contents h2 { margin-top: 11pt; } .contents > h2 { margin-bottom: 3pt; } .contents a { display: flex; color: inherit; text-decoration: none; padding: ${chapters.length > 32 ? "0" : "1.35pt"} 0; line-height: ${chapters.length > 32 ? 1.5 : 1.58}; } .contents.all { font-size: 9pt; } .contents.all > div { columns: 2; column-gap: 24pt; } .contents.all h2 { font-size: 9.6pt; line-height: 1.35; margin: 9pt 0 2pt; color: #1e4fc0; } .contents.all div h2:first-child { margin-top: 0; } .contents.all a { padding: .7pt 0; line-height: 1.4; break-inside: avoid; } .contents.all a span { padding-right: 8pt; } .contents a b { width: 24pt; color: #1e66f5; } .contents a span { flex: 1; } .contents a i { font-style: normal; color: #535b65; }${BW ? `
body, body * { color: ${INK} !important; } ${EXAMS ? ".cover { height: auto; display: block; padding-top: 42mm; } .contents.all { break-before: avoid; margin-top: 16mm; font-size: 10.4pt; } .contents.all > div { columns: 1; } .contents.all div > h2 { display: none; }" : ""} svg, svg.inline, .box h3 svg { fill: ${INK}; } svg text { fill: ${INK}; }
.box, .box.idea, .box.trap, .box.question, .box.recipe, .box.task { background: none; border-color: ${INK}; } .box.task { border-top-color: #9aa3ad; } aside { border-color: ${INK}; } header, .cover .line { border-color: ${INK}; }
code, .code pre, .code .file { background: ${BLACK ? "#1c1e22" : "#f1f2f4"} !important; } .code.term pre { background: none !important; } h1 code, h2 code, h3 code, h4 code { background: none !important; } h2.section small, h2.section small.core { border-color: currentColor; } .code.bad pre { border-color: ${INK}; }
.k-note { font-style: italic; } .k-word, .k-type { font-weight: 700; } .tex.framed { border-color: ${INK}; }` : ""}`;
const tasks = chapters.flatMap((c) => c.lines.filter((l) => l.box === "task").map((l) => ({ c, title: l.title }))), questions = (pages) => [...chapters.filter((c) => c.short), ...chapters.filter((c) => !c.short)].filter((c) => solved[c.number - 1]).map((c) => `<h2>${c.short ? rich(c.title.split(",")[0], 9.6) : `${c.no || c.number} ${rich(c.title.split(":")[0], 9.6)}`}</h2>${tasks.map((t, i) => (t.c === c ? `<a href="#q${i}"><span>${rich(t.title, 9)}</span><i>${pages[`q${i}`] || ""}</i></a>` : "")).join("")}`).join("");
const book = (pages) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${css}</style></head><body><div class="cover"><h1>${TITLE}</h1><div class="line"></div><p>${BOOK.about}</p><p>${BOOK.more(all)}</p></div>${EXAMS ? "" : `<nav class="contents"><h1>Contents</h1>${chapters.map((c) => `${c.part ? `<h2>${c.part}</h2>` : ""}<a href="#c${c.number}"><b>${c.no || c.number}</b><span>${rich(c.title)}</span><i>${pages[c.number] || ""}</i></a>${c.sections ? `<div class="parts">${c.sections.map((s) => `<a href="#s${s.n}"><b>${s.n}</b><span${s.level === "core" ? ' class="core"' : ""}>${rich(s.title, 9)}</span><i>${pages[`s${s.n}`] || ""}</i></a>`).join("")}</div>` : ""}`).join("")}</nav>`}<nav class="contents all">${EXAMS ? "" : "<h1>All questions with full solutions</h1>"}<div>${questions(pages)}</div></nav>${body}<svg width="0" height="0" style="position:absolute"><defs>${[...made.values()].map(({ id, d }) => `<path id="${id}" d="${d}"/>`).join("")}</defs></svg></body></html>`;

const { chromium } = createRequire(import.meta.url)("playwright"), browser = await chromium.launch(), page = await browser.newPage();
const print = async (pages) => { await page.setContent(book(pages), { waitUntil: "load" }); await page.evaluate(() => document.fonts.ready); return page.pdf({ preferCSSPageSize: true, printBackground: true, outline: true, tagged: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: `<div style="width:100%;font:8px Arial;color:${BW ? INK : "#7d8794"};-webkit-print-color-adjust:exact;padding:0 21mm;display:flex;justify-content:space-between"><span>${TITLE}</span><span class="pageNumber"></span></div>` }); };
// First to find out on which page each chapter begins, then with these numbers in the contents
const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs"), first = await getDocument({ data: new Uint8Array(await print({})), verbosity: 0 }).promise, pages = {};
const flat = (list) => list.flatMap((o) => [o, ...flat(o.items)]), plain = (s) => s.replace(/[\s`]/g, "");
let next = 0;
const sections = chapters.flatMap((c) => c.sections || []), label = (s) => plain(`${s.n}${s.title}${LEVELS[s.level]}`).replaceAll("`", "");
for (const { title, dest } of flat(await first.getOutline())) {
  const s = sections.find((x) => label(x) === plain(title)); if (s) { pages[`s${s.n}`] = (await first.getPageIndex((typeof dest === "string" ? await first.getDestination(dest) : dest)[0])) + 1; continue; }
  const c = chapters.find((x) => !pages[x.number] && plain(x.title) === plain(title)), q = tasks[next] && plain(title).startsWith(plain(tasks[next].title)) && `q${next++}`, to = (c || q) && (typeof dest === "string" ? await first.getDestination(dest) : dest);
  if (to) pages[c ? c.number : q] = (await first.getPageIndex(to[0])) + 1;
}
if (Object.keys(pages).length !== chapters.length + tasks.length + sections.length) throw new Error(`only ${Object.keys(pages).length} chapters and questions were found`);
const pdf = await print(pages);
writeFileSync(out, pdf);
await browser.close();
console.log(`${out}: ${first.numPages} pages, ${Math.round(pdf.length / 1024)} KB, ${made.size} different formulas`);
