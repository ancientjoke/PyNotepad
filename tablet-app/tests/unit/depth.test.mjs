// The notes in depth and the illustrations: complete, typeset, and in the right place.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { withFormulas } from "../../src/catalog/art.js";
import { COURSES } from "../../src/catalog/courses.js";
import { DEEP, readBook } from "../../src/catalog/deep.js";
import { DEPTH } from "../../src/catalog/depth.js";
import { ILLUSTRATIONS } from "../../src/catalog/illustrations.js";
import { lines as read } from "../../src/catalog/md.js";
import { noteOf } from "../../src/catalog/notes.js";
import { readyCircuit } from "../../src/catalog/ready.js";
import { figure, newFigure } from "../../src/figures.js";
import { highlight } from "../../src/highlight.js";
import { TRACES } from "../../src/catalog/traces.js";
import { CHIP_TRACES } from "../../src/catalog/traces-avr.js";
import { typeset } from "../../src/maths.js";

const PIECES = /\$((?!\s)[^$]*?[^$\s])\$(?![\w])/;
const typesets = (tex, where) => { const f = typeset(tex, false); assert.ok(f.d && f.w > 0 && !/undefined|NaN/.test(f.d), `${where}: ${tex}`); };
/** Every text and formula in lines of notes. */
function check(lines, where) {
  for (const line of lines.flat()) {
    if (typeof line === "string") { line.replace(/`[^`]+`/g, "x").split(PIECES).forEach((part, i) => { if (i % 2) typesets(part, where); else assert.ok(!/\\[a-z]/.test(part.replace(/\\(n|0|r)/g, "")), `${where}: ${part}`); }); continue; }
    if (line.tex) typesets(line.tex, where);
    else if (line.fig) assert.ok(figure(line.fig) || readyCircuit(line.fig), `${where}: no figure ${line.fig}`);
    else if (line.table) { assert.ok(line.table.length > 1 && line.table.every((r) => r.length === line.table[0].length), `${where}: table ${line.table[0]}`); check(line.table, where); }
    else assert.ok(line.code !== undefined && !/\u0000|^\s*$/.test(line.code), `${where}: ${JSON.stringify(line)}`);
  }
}

test("each topic of the three courses has notes in depth", () => {
  for (const id of ["ELEC2300", "ELEC2400", "CSSE2310"]) {
    const { topics } = COURSES.find((c) => c.id === id);
    topics.forEach((topic, i) => {
      const depth = DEPTH[`${id} ${i}`], where = `${id} ${topic.n}`;
      assert.ok(depth && depth.week && depth.parts.length >= 4 && depth.uses.length >= 2 && depth.more.length >= 1, where);
      for (const [name, ...lines] of depth.parts) { assert.ok(name && lines.length, where); check([name, ...lines], `${where}, ${name}`); }
      for (const [name, text] of depth.uses) check([name, text], where);
      for (const { ask, working } of depth.more) { assert.ok(ask.length && working.length > 1, where); check([...ask, ...working], where); }
      const shown = depth.parts.flat().filter((l) => l.fig);
      assert.ok(shown.length >= 1, `${where} has pictures`);
      for (const { fig } of shown) if (figure(fig)?.art) assert.ok(topic.figs.includes(fig), `${fig} is among the figures of ${topic.n}`);
    });
  }
});

test("illustrations: explained, used, and nothing reaches out of the picture", () => {
  const list = withFormulas(ILLUSTRATIONS, typeset), used = new Set(COURSES.flatMap((c) => c.topics.flatMap((t) => t.figs)));
  assert.equal(new Set(list.map((f) => f.id)).size, list.length);
  assert.ok(list.length >= 169);
  for (const f of list) {
    assert.ok(noteOf(f.id).length > 40, `${f.id} has an explanation`);
    assert.ok(used.has(f.id), `${f.id} belongs to a topic`);
    assert.ok(!f.formulas?.length, `${f.id}: all formulas are outlines`);
    for (const [, , d] of f.parts) {
      assert.ok(d && !/NaN|undefined/.test(d), f.id);
      // Only commands with absolute places
      const v = (d.match(/[MLQC][^a-zA-Z]*/g) || []).flatMap((c) => c.slice(1).match(/-?[\d.]+/g) || []).map(Number);
      for (let i = 0; i + 1 < v.length; i += 2) assert.ok(v[i] >= -6 && v[i] <= f.w + 6 && v[i + 1] >= -6 && v[i + 1] <= f.h + 6, `${f.id}: ${v[i]}, ${v[i + 1]} of ${f.w} x ${f.h}`);
    }
    for (const [text, x, y] of f.t) assert.ok(text && x >= -2 && x <= f.w + 2 && y >= 0 && y <= f.h + 2, `${f.id}: ${text}`);
  }
});

test("an illustration on a page does not need the catalogue", () => {
  const item = newFigure("icapenergy");
  assert.equal(item.fig, undefined);
  assert.ok(item.own.parts && item.own.t.length && item.own.w === item.w);
});

test("study guides in LaTeX become notes", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "guide-")), guide = join(folder, "g.tex"), out = join(folder, "out.json");
  writeFileSync(guide, String.raw`\documentclass{article}
\newtcolorbox{recipe}[1]{breakable,fonttitle=\bfseries,title={#1}}
\newtcolorbox{example}[1][]{title={Worked example #1}}
\newcommand{\dd}{\,\mathrm{d}}
\newcommand{\ddt}[1]{\frac{\mathrm{d}#1}{\mathrm{d}t}}
\newcommand{\step}[1]{\textbf{Step #1.}}
\newcommand{\answer}[1]{\fbox{#1}}
\begin{document}
\maketitle
\section{Cooling (p.\,42)} % a remark
The \textbf{rate $\ddt{T}$} is ---as a rule--- \emph{proportional} to 5\% of it at $20^\circ$C, see~\ref{sec:b}.
\begin{recipe}{Recipe: solve it}
\begin{enumerate}[label=(\alph*)]
\item Separate: \[ \int\frac{1}{y}\dd y = -kt \]
\item Integrate.
\end{enumerate}
\end{recipe}
\begin{example}[with numbers]
\step{1} Put in $t=0$.

\answer{$T = 20$}
\end{example}
\section{Table}\label{sec:b}
\begin{tabular}{|l|l|}\hline
\textbf{Case} & \textbf{Meaning}\\ \hline
$k>0$ & cools \& settles\\ \hline
\end{tabular}
\end{document}`);
  try { execFileSync("python3", ["-I", new URL("../../tools/guides.py", import.meta.url).pathname, out, guide], { stdio: "pipe" }); } catch (e) { if (e.code === "ENOENT") return t.skip("no python here"); throw e; }
  const [{ sections: [a, b] }] = JSON.parse(readFileSync(out));
  assert.deepEqual([a.title, a.n, b.title, b.n], ["Cooling (p. 42)", 1, "Table", 2]);
  assert.equal(a.lines[0], "The **rate $\\frac{\\mathrm{d}T}{\\mathrm{d}t}$** is \u2013as a rule\u2013 __proportional__ to 5% of it at $20^\\circ\\text{C}$, see\u00a02.");
  assert.deepEqual(a.lines[1], { box: "recipe", title: "Recipe: solve it", lines: [{ list: [["Separate:", { tex: "\\int\\frac{1}{y}\\,\\mathrm{d} y = -kt" }], "Integrate."], numbered: "a" }] });
  assert.deepEqual(a.lines[2], { box: "example", title: "Worked example with numbers", lines: ["**Step 1.** Put in $t=0$.", { box: "answer", lines: ["$T = 20$"] }] });
  assert.deepEqual(b.lines[0], { table: [["Case", "Meaning"], ["$k>0$", "cools & settles"]] });
});

/** Lines of a solution; working written as steps counts line by line. */
const stretch = (lines) => lines.reduce((n, l) => n + (l.rows?.length || 1), 0);
const wordsIn = (lines) => JSON.stringify(lines).split(/\s+/).length;
/** The coding concepts of a chapter: each has a program or a table, and there is nothing to practise. */
function coding(c, course) {
  const parts = [];
  for (const l of c.code) { if (l.head) parts.push([l.head]); else parts.at(-1).push(l); }
  assert.ok(parts.length >= 3 && !c.code.some((l) => l.box === "task" || l.box === "question"), `${course} ${c.number}`);
  for (const [head, ...rest] of parts) assert.ok(rest.some((l) => l.walk || l.table || l.code || l.rows), `${course} ${c.number}: ${head}`);
  assert.ok(c.code.filter((l) => l.tight).length >= 1, `${course} ${c.number} has a program`);
}
/** Everything that the chapters of a course have in common. `shown` collects the pictures. */
function chaptersOf(course, shown, chapters = DEEP[course]) {
  const tasks = [];
  const walk = (lines, where) => {
    for (const line of lines) {
      if (typeof line === "string") { check([line], where); assert.ok((line.replace(/`[^`]+`/g, "").match(/\*\*/g) || []).length % 2 === 0, `${where}: bold without an end in "${line.slice(0, 80)}"`); assert.ok(!/(^|[^*])\*([^*]|$)|\u201d\w|\s\u201d/.test(line.replace(/`[^`]+`/g, "x").split(PIECES).map((s, i) => (i % 2 ? "x" : s)).join("")), `${where}: a wrong sign in "${line.slice(0, 80)}"`); }
      else if (line.head) check([line.head], where);
      else if (line.after) assert.match(line.text, /^(`[\w.\[\]]+ = [^`]+`( {2}|$))+$/, where);
      else if (line.box === "mind") walk(line.lines, where);
      else if (line.box === "task") {
        tasks.push([line, where]);
        assert.ok(line.title && line.lines.length && stretch(line.work || []) >= (DEEP[course] && !line.why ? 3 : 1) && (chapters[line.see - 1] || line.topics || !DEEP[course]), `${where}: ${line.title}`);
        assert.ok(wordsIn(line.work) + wordsIn(line.why || []) > 60 || [...line.work, ...(line.why || [])].some((l) => l.rows), `${where}: ${line.title} is explained, not only calculated`);
        check([line.title], where); walk(line.lines, where); walk(line.work, where); if (line.why) { assert.ok(wordsIn(line.why) > 80 || line.why.some((l) => l.rows?.length >= 3), `${where}: ${line.title}: the explained version explains`); walk(line.why, where); }
      } else if (line.box) { assert.ok(["idea", "trap", "question", "recipe", "note"].includes(line.box) && line.title && line.lines.length, `${where}: ${line.title}`); check([line.title], where); walk(line.lines, where); }
      else if (line.list) walk(line.list, where);
      else if (line.rows) { if (line.steps) check([line.steps], where); assert.ok(line.rows.length > 1 && line.rows.filter((r) => r.why).length * 2 >= line.rows.filter((r) => !r.framed).length, `${where}: ${line.steps || line.rows[0].tex}: most steps have a reason`); for (const r of line.rows) { if (r.tex) typesets(r.tex, where); else walk([r.text], where); if (r.why) { assert.ok(r.why.length <= 130, `${where}: a short reason: ${r.why}`); walk([r.why], where); } } }
      else if (line.walk) { walk(line.intro || [], where); assert.ok(line.steps.length > 1, where); line.steps.forEach((s, i) => { assert.ok(line.tight ? s.lines.length || i < line.steps.length - 1 && line.steps[i + 1].lines.length : s.lines.length && wordsIn(s.lines) > 4, `${where}: ${line.walk} line ${s.from} is explained`); assert.equal(s.from, i ? line.steps[i - 1].from + line.steps[i - 1].code.split("\n").length : 1); walk(s.lines, where); }); }
      else if (line.slide) { assert.match(line.slide, /^[A-Z]{4}\d{4}\/\w+$/); check([line.text], where); }
      else if (line.explore) assert.ok(["surface", "ode", "spring", "field"].includes(line.explore) || TRACES.some((t) => line.explore === `cmemory ${t.id}`) || CHIP_TRACES.some((t) => line.explore === `creg ${t.id}`), `${where}: ${line.explore}`);
      else { if (line.fig) shown.add(line.fig); check([line], where); }
    }
  };
  /** A chapter that teaches: explanations, what to take along, and at the end questions with solutions. */
  const teaches = (c) => {
    const where = `${course} ${c.number} ${c.title}`, heads = c.lines.filter((l) => l.head), questions = c.lines.filter((l) => l.box === "question"), solved = c.lines.filter((l) => l.box === "task"), last = heads.slice(-2).map((l) => l.head);
    assert.ok(heads.length >= 4 && questions.length >= 2 && solved.length >= 2 && last[0] === "What to take along" && last[1] === "Questions with full solutions", where);
  };
  /** A chapter that is for looking up and building with: it explains and shows programs, and there is nothing to practise. */
  const knows = (c) => {
    const where = `${course} ${c.number} ${c.title}`, heads = c.lines.filter((l) => l.head), flat = [...c.lines, ...(c.code || [])];
    assert.ok(heads.length >= 4 && heads.at(-1).head === "What to take along" && !flat.some((l) => l.box === "task"), where);
    assert.ok(flat.some((l) => l.table || l.rows) && wordsIn(c.lines) > 480 && wordsIn(flat) > 680, `${where}: ${wordsIn(c.lines)} and ${wordsIn(flat)} words`);
  };
  for (const c of chapters) c.extra = course === "CSSE2010" ? c.number > 32 : course === "CSSE2310" && c.number > 50;
  for (const c of chapters) { walk(c.lines, `${course} ${c.number} ${c.title}`); if (c.brief) { walk(c.brief, `${course} ${c.number} in short`); assert.ok(c.brief.some((l) => l.rows) && !c.brief.some((l) => l.box === "task"), `${course} ${c.number}: the concise version has working, and the questions come from the full one`); } if (c.code) { walk(c.code, `${course} ${c.number} code`); coding(c, course); } if (DEEP[course]) assert.ok(wordsIn(c.lines) + (c.extra ? wordsIn(c.code || []) : 0) > (/^ELEC/.test(course) ? 450 : 680), `${course} ${c.number} is long enough`); }
  return { chapters, tasks, teaches, knows, marks: (n) => chapters[n - 1].lines.filter((l) => l.box === "task").map((l) => l.marks), topics: COURSES.find((c) => c.id === course)?.topics };
}
const sum = (list) => list.reduce((a, b) => a + b, 0), unused = (sign, shown) => ILLUSTRATIONS.filter((f) => sign.test(f.id) && f.g !== undefined && !shown.has(f.id)).map((f) => f.id);

test("MATH1052 explained in depth: every chapter is complete and can be shown", () => {
  const shown = new Set(), { chapters, tasks, teaches, marks, topics } = chaptersOf("MATH1052", shown);
  assert.equal(chapters.length, 39);
  assert.deepEqual([...new Set(chapters.filter((c) => c.number < 26).map((c) => c.topic))], topics.map((_, i) => i), "each topic of the course has a chapter, in order");
  for (const c of chapters) { if (c.number < 25) teaches(c); assert.ok(c.number > 14 ? !c.week : c.week && c.from < c.to, `${c.title}: pages of the workbook`); }
  assert.deepEqual([27, 28, 29].map((n) => [marks(n).length, sum(marks(n))]), [[10, 100], [8, 100], [10, 100]], "each paper is complete");
  assert.ok(tasks.length >= 185);
  const apart = chapters.slice(30); // the questions of each topic, each solved in two views
  assert.deepEqual(apart.map((c) => c.topic), topics.map((_, i) => i));
  for (const c of apart) { const list = c.lines.filter((l) => l.box === "task"); assert.ok(list.length >= 7 && list.length <= 10 && list.every((l) => l.why && chapters[l.see - 1].topic === c.topic), c.title); assert.ok(list.filter((l) => l.why.some((w) => w.fig)).length >= 6, `${c.title}: most have a picture`); }
  const from = (sheet) => tasks.filter(([l, where]) => l.why && l.title.startsWith(sheet)).length;
  assert.deepEqual([1, 2, 3, 4].map((n) => from(`Problem Sheet ${n},`)), [3, 3, 3, 3], "three of each problem sheet");
  assert.deepEqual(unused(/^[mw]\d/, shown), [], "each picture has its place in a text");
});

test("CSSE2010 explained in depth: from the bit to a game in C, weeks 1 to 10", () => {
  const shown = new Set(), { chapters, tasks, teaches, topics, knows } = chaptersOf("CSSE2010", shown);
  assert.equal(chapters.length, 53); for (const c of chapters) if (c.number < 33) teaches(c); else knows(c);
  assert.deepEqual(chapters.filter((c) => c.part).map((c) => c.number), [1, 13, 24, 33]);
  // Every instruction of the chip stands in a table with what it does, and every register with its bits
  const tables = (from, to) => chapters.slice(from - 1, to).flatMap((c) => c.lines.filter((l) => l.table).flatMap((l) => l.table.flat())).join(" ");
  const all = "add adc adiw sub subi sbc sbci sbiw and andi or ori eor com neg sbr cbr inc dec tst clr ser mul muls mulsu fmul fmuls fmulsu rjmp ijmp jmp rcall icall call ret reti cpse cp cpc cpi sbrc sbrs sbic sbis brbs brbc breq brne brcs brcc brsh brlo brmi brpl brge brlt brhs brhc brts brtc brvs brvc brie brid mov movw ldi ld ldd lds st std sts lpm spm in out push pop lsl lsr rol ror asr swap bset bclr sbi cbi bst bld sec clc sen cln sez clz sei cli ses cls sev clv set clt seh clh nop sleep wdr break".split(" "), said = tables(33, 36);
  assert.deepEqual(all.filter((i) => !new RegExp(`\\b${i}\\b`).test(said)), []);
  const bits = tables(53, 53); for (const name of "TCCR0A TCCR1B OCR2B ICR1 TIMSK1 PCMSK3 EICRA ADMUX ADCSRB ACSR UCSR0C SPCR0 TWCR EECR WDTCSR CLKPR PRR0 MCUSR WGM13 COM1A1 CS22 ISC21 ADTS2 UPM01 SPR10 TWSTO EEMPE WDP3 JTD".split(" ")) assert.ok(bits.includes(name), name);
  assert.deepEqual([...new Set(chapters.map((c) => c.topic))].sort((a, b) => a - b), topics.map((_, i) => i), "each topic has a chapter");
  assert.deepEqual([...new Set(chapters.map((c) => c.week))].sort((a, b) => a - b), Array.from({ length: 10 }, (_, i) => i + 1));
  assert.ok(tasks.length >= 64 && tasks.every(([t]) => t.why), "each solution in two views"); assert.deepEqual(unused(/^a\d\d/, shown), []);
});

test("CSSE2310 explained in depth: C in weeks 1 to 4, the system in weeks 5 to 13", () => {
  const shown = new Set(), { chapters, tasks, teaches, knows, marks, topics } = chaptersOf("CSSE2310", shown);
  assert.equal(chapters.length, 62);
  assert.deepEqual([...new Set(chapters.map((c) => c.topic).filter((i) => i !== undefined))].sort((a, b) => a - b), topics.map((_, i) => i), "each topic has a chapter");
  assert.deepEqual([...new Set(chapters.map((c) => c.week))], Array.from({ length: 13 }, (_, i) => i + 1), "each week has chapters, in order");
  assert.deepEqual(chapters.filter((c) => c.part).map((c) => c.number), [1, 23, 38, 39, 51]);
  for (const c of chapters) if (c.number > 50) knows(c); else if (c.number !== 38) teaches(c);
  assert.deepEqual(chapters.slice(38, 50).map((c) => c.topic), topics.map((_, i) => i), "a program for each topic, built step by step");
  for (const c of chapters.slice(38, 50)) { const walks = c.lines.filter((l) => l.walk); assert.ok(walks.length && walks.flatMap((w) => w.steps).length >= 8 && c.lines.filter((l) => l.fig).length >= 2, `${c.title}: explained line by line, with pictures`); assert.ok(c.lines.filter((l) => l.box === "task").every((t) => t.why), c.title); }
  assert.equal(sum(marks(38)), 100);
  assert.ok(tasks.length >= 144);
  assert.deepEqual(unused(/^c\d/, shown), []);
  // Programs, sessions, and those that are wrong on purpose
  const all = []; (function collect(lines) { for (const l of lines) if (l && typeof l === "object") { if (l.code !== undefined) all.push(l); collect(l.lines || []); collect(l.work || []); collect(l.why || []); collect(l.steps || []); } })(chapters.flatMap((c) => c.lines));
  assert.ok(all.filter((l) => /\.c$/.test(l.name || "")).length > 130 && all.filter((l) => l.lang === "term").length > 130 && all.filter((l) => l.bad).length > 20, `${all.length}`);
  assert.ok(all.filter((l) => l.lang === "term").every((l) => /^(\$|\(gdb\)) /m.test(l.code)), "sessions show what was typed");
  for (const { code, lang } of all) assert.equal(highlight(code, lang).map((l) => l.map(([s]) => s).join("")).join("\n"), code, "colors change no letter");
  assert.deepEqual(highlight("/*\n * NULL\n */\nint a; // b\n/* open", "c"), [[["/*", "note"]], [[" * NULL", "note"]], [[" */", "note"]], [["int", "type"], [" a; "], ["// b", "note"]], [["/* open", "note"]]], "a comment may have several lines");
  assert.deepEqual(highlight("   more */\nint a = b * c; /* d */", "c"), [[["   more */", "note"]], [["int", "type"], [" a = b * c; "], ["/* d */", "note"]]], "and a piece may begin inside of one");
});

test("ELEC2300 and ELEC2400 explained in depth: concept, derivation, working, pictures", () => {
  for (const [course, count, more, sign, parts] of [["ELEC2300", 17, 20, /^u\d/, [1, 10, 15, 18, 38]], ["ELEC2400", 16, 19, /^v\d/, [1, 10, 14, 17, 36]]]) {
    const shown = new Set(), { chapters, teaches, topics } = chaptersOf(course, shown), taught = chapters.slice(0, count);
    assert.equal(chapters.length, count + more + 1);
    assert.deepEqual([...new Set(taught.map((c) => c.topic))], topics.map((_, i) => i), "each topic has a chapter, in order");
    assert.deepEqual(chapters.filter((c) => c.part).map((c) => c.number), parts);
    for (const c of taught) {
      teaches(c);
      const all = (lines) => lines.flatMap((l) => [l, ...all(l.lines || [])]), flat = all(c.lines), where = `${course} ${c.number} ${c.title}`;
      assert.ok(flat.filter((l) => l.rows).length >= 3 && flat.some((l) => l.box === "recipe") && flat.some((l) => l.box === "trap"), `${where}: working line by line, a process, mistakes`);
      assert.ok(flat.filter((l) => l.fig).length >= 2, `${where} has pictures`);
      assert.ok(c.lines.filter((l) => l.box === "task").every((t) => t.work.some((l) => l.rows?.some((r) => r.framed))), `${where}: each solution has a result`);
    }
    // Each topic in full: every case of it, one question as in an exam with its working, and the plans of the paper's questions
    const full = chapters.slice(count, count + more), all = (lines) => lines.flatMap((l) => [l, ...all(l.lines || []), ...all(l.work || [])]);
    if (more) assert.deepEqual([...new Set(full.slice(0, -1).map((c) => c.topic))], topics.map((_, i) => i), "each topic in full, in order");
    full.forEach((c, i) => {
      const flat = all(c.lines), solved = c.lines.filter((l) => l.box === "task"), where = `${course} ${c.number} ${c.title}`, last = i === more - 1;
      assert.ok(c.lines.filter((l) => l.head).length >= 5 && c.lines.filter((l) => l.head).at(-1).head === "What to take along", where);
      assert.ok(flat.filter((l) => l.rows).length >= 3 && flat.some((l) => l.box === "recipe") && flat.some((l) => l.box === "trap") && flat.some((l) => l.fig) && flat.some((l) => l.table), `${where}: methods, working, mistakes, a picture, a table`);
      assert.ok(last ? !solved.length && c.topic === undefined : solved.length >= 1 && solved.every((t) => t.marks >= 6 && t.see === c.number && t.work.filter((l) => l.rows).every((l) => l.rows.some((r) => r.framed))), `${where}: a question as in an exam, each part with its result`);
      assert.ok(wordsIn(c.lines) > 900, `${where}: ${wordsIn(c.lines)} words`);
    });
    assert.deepEqual(unused(sign, shown), []);
  }
});

test("ELEC2300 and ELEC2400: the past papers are complete, and each question belongs to topics", () => {
  for (const [course, marks, sign, about] of [["ELEC2300", [8, 7, 8, 7, 5], /^pq\d/, [7, 6, 10, 8, 10]], ["ELEC2400", [15, 8, 15, 6, 4, 2], /^eq\d/, [2, 6, 3, 7, 8, 6]]]) {
    const exam = DEEP[course].at(-1), shown = new Set(), { tasks, topics } = chaptersOf(course, shown, [exam]);
    assert.ok(exam.short && exam.topic === undefined && exam.week === undefined);
    assert.deepEqual(tasks.map(([t]) => t.marks), marks); assert.deepEqual(tasks.map(([t]) => t.topics[0]), about); assert.ok(tasks.every(([t]) => t.topics.every((i) => topics[i])));
    assert.ok(tasks.every(([t]) => t.work.some((l) => l.framed) && t.work.some((l) => l.fig)), "each has results in a frame and a picture"); assert.deepEqual(unused(sign, shown), []);
  }
  // Letters without color in the pictures of these courses and of the C book
  for (const f of ILLUSTRATIONS.filter((f) => /ELEC2[34]00$/.test(f.g) || /^k[a-z]/.test(f.id))) assert.ok(f.t.every((t) => !t[6]) && f.formulas.every((t) => !t[5]), f.id);
});

test("the C book: every section of it, with what is needed for the course", () => {
  const parts = readBook("kr"), sections = parts.flatMap((p) => p.sections), shown = new Set(), { tasks } = chaptersOf("C book", shown, sections.map((s) => ({ ...s, number: s.n })));
  assert.deepEqual(parts.map((p) => [p.n, p.sections.length]), [["0", 3], ["1", 10], ["2", 12], ["3", 8], ["4", 11], ["5", 12], ["6", 9], ["7", 8], ["8", 7], ["A", 13], ["B", 12]]);
  for (const p of parts) assert.ok(p.title && p.about && p.sections.every((s, i) => s.n === `${p.n}.${i + 1}` || s.n === "C"), p.n);
  let page = 0;
  for (const s of sections) {
    assert.ok(["core", "good", "skim", "old"].includes(s.level) && wordsIn(s.lines) > 25, s.n); assert.ok(s.see.every((n) => DEEP.CSSE2310[n - 1]) && (!s.week || s.week <= 13), s.n);
    if (s.page) { assert.ok(s.page >= page && s.page <= 238, `${s.n}: the pages are in order`); page = s.page; } else assert.match(s.n, /^0/);
  }
  assert.ok(tasks.length >= 51); assert.deepEqual(unused(/^k[a-z]/, shown), []);
  const main = sections.filter((s) => /^[1-8]/.test(s.n)), first = sections[0].lines.find((l) => /77 sections/.test(l));
  assert.deepEqual(first.match(/\((\d+)[ ,)]/g).map((x) => Number(x.match(/\d+/)[0])), ["core", "good", "skim", "old"].map((l) => main.filter((s) => s.level === l).length), "the text counts right");
});

test("the recorded programs: memory, arrows and notes fit together", () => {
  assert.ok(TRACES.length >= 27);
  for (const t of TRACES) {
    assert.ok(t.n && t.steps.length > 8 && t.steps.every((s) => s.line >= 1 && s.line <= t.code.length && s.frames.length), t.id);
    assert.ok(Object.keys(t.notes).every((n) => t.code[n - 1].trim()), t.id);
    for (const s of t.steps) {
      const places = new Set(), arrows = [];
      for (const c of [...s.frames.flatMap((f) => f.vars.map((v) => v.c)), ...s.heap.map((b) => b.c)]) { c.forEach((x, i) => { places.add(x.a); if (c.length > 1 && i === c.length - 1) places.add(2 * x.a - c[i - 1].a); if (x.p) arrows.push(x.p); }); }
      for (const p of arrows) assert.ok(places.has(p), `${t.id}, line ${s.line}: an arrow leads to nothing`);
    }
  }
  const last = (id) => TRACES.find((t) => t.id === id).steps.at(-1);
  assert.equal(last("swap").out, "8 3\n"); assert.ok(last("list").heap.length === 3 && last("list").heap.every((b) => !b.live), "everything was released");
});

test("the recorded programs of the chip: registers bit by bit", () => {
  assert.ok(CHIP_TRACES.length >= 28);
  for (const t of CHIP_TRACES) {
    assert.ok(t.n && t.steps.length >= 7 && t.regs.length && t.steps.every((s) => s.line >= 1 && s.line <= t.code.length && s.regs.length === t.regs.length && s.regs.every((v, i) => v >= 0 && v < 2 ** t.regs[i][1])), t.id);
    assert.ok(Object.keys(t.notes).every((n) => t.code[n - 1].trim()) && t.steps.some((s, i) => i && s.regs.some((v, k) => v !== t.steps[i - 1].regs[k])), t.id);
  }
  const at = (id, line) => { const t = CHIP_TRACES.find((x) => x.id === id), s = t.steps[t.steps.findIndex((x) => x.line === line) + 1]; return Object.fromEntries(t.regs.map(([n], i) => [n, s.regs[i]])); };
  assert.equal(at("bits", 6).PORTB, 0b00101000); assert.deepEqual([at("flags", 3).r16, at("flags", 3).SREG & 1], [44, 1]); assert.equal(at("adc", 10).ADC, 614); assert.equal(at("isr", 15).SREG_I, 1);
  // Everything that was recorded is shown somewhere
  const used = new Set(["CSSE2010", "CSSE2310"].flatMap((c) => DEEP[c].flatMap((x) => [...(x.code || []), ...(x.brief || [])]).filter((l) => l.explore).map((l) => l.explore)));
  assert.deepEqual([...CHIP_TRACES.map((t) => `creg ${t.id}`), ...TRACES.map((t) => `cmemory ${t.id}`)].filter((id) => !used.has(id)), []);
});

test("the signs of the chapters", () => {
  assert.deepEqual(read("a\nb\n\n$$ x\n= 1 $$\n- one\n- two $|x|$\n\n:::trap Mind\n1. first\n\n| $|a|$ | b |\n|---|---|\n| 1 | 2 |\n:::\n![fig]"), ["a b", { tex: "x = 1" }, { list: ["one", "two $|x|$"] }, { box: "trap", title: "Mind", lines: [{ list: ["first"], numbered: "1" }, { table: [["$|a|$", "b"], ["1", "2"]] }] }, { fig: "fig" }]);
  assert.deepEqual(read("$$ \\boxed{\\ a = \\frac{b}{c}\\ } $$"), [{ tex: "a = \\frac{b}{c}", framed: true }]);
  assert.deepEqual(read(":::task Limits | 10 | 14\nDoes it exist?\n---\n**No.**\n> Look twice\n:::"), [{ box: "task", title: "Limits", marks: 10, see: 14, lines: ["Does it exist?"], work: ["**No.**", { box: "mind", lines: ["Look twice"] }] }]);
  assert.deepEqual(read("$$ \\boxed{a} = \\frac{b}{c} $$"), [{ tex: "\\boxed{a} = \\frac{b}{c}" }], "only a whole formula gets the frame");
  assert.deepEqual(read("Use `a || \"b\"`.\n\n```c a.c | int x;\nint x;\n\n  y;\n```\n```c bad\nz\n```\n| `p|q` | r |"), ["Use `a || \"b\"`.", { code: "int x;\n\n  y;", lang: "c", name: "a.c" }, { code: "z", lang: "c", bad: true }, { table: [["`p|q`", "r"]], plain: true }]);
  assert.deepEqual(read(":::steps Solve\n$|a| = 2$ | both sides\n\n!! $a = 2$ or $-2$\n:::"), [{ steps: "Solve", rows: [{ tex: "|a| = 2", why: "both sides" }, { text: "$a = 2$ or $-2$", framed: true }] }]);
  assert.deepEqual(read(":::lines a.c\n#include <x.h>\n\nint main(void) {\n    int a = 1;   //@ One `a`. => a = 1, B = 0000 0010\n    f();\n}\n\nint g;   //< PINA=1 //@ Later.\n:::"), [{ walk: "a.c", lang: "c", tight: true, steps: [{ code: "#include <x.h>\n\nint main(void) {", from: 1, lines: [] }, { code: "    int a = 1;\n    f();\n}", from: 4, lines: ["One `a`.", { text: "`a = 1`  `B = 0000 0010`", after: true }] }, { code: "", from: 7, lines: [] }, { code: "int g;", from: 8, lines: ["Later."] }] }]);
  assert.throws(() => read(":::lines a.c\nint a;\n:::"), /no line is explained/); assert.throws(() => read(":::lines a.c\nint a; //@ x"), /without an end/);
  assert.throws(() => read(":::steps\n$a$"), /steps without an end/);
  assert.throws(() => read("```c\nno end"), /without an end/);
  assert.throws(() => read(":::idea\nno end"), /without an end/);
  assert.throws(() => read("a\n\n---\nb"), /without a question/);
});
