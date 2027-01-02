// Reads the chapters in catalog/1052: plain text with a few signs, turned into the lines that
// src/formulas.js shows.
//
//   # 1.2 | Title | topic | week | 21-29 | Part | Short        the first line; Part: a part of the book begins
//   ## Heading
//   $$ formula $$      - item      1. item      | a | b |      ![figure]      !explore id
//   :::question Title ... :::                   a box
//   :::task Title | marks | 13 ... --- ... :::  a question and, after the line, its full solution; 13: see chapter 13;
//                                               t7,6: it is about topic 7, and also about 6
//                                               a second line "--- why" begins the explained version of the solution
//   :::lines name.c ... :::                     a program in which each line has its text behind it: code //@ text => x = 5
//   :::walk name.c ... :::                      a program piece by piece: each ``` block goes with the text after it
//   :::steps Title ... :::                      working, line by line: "formula | reason"; "!! formula | reason" is a result
//   !slide CSSE2010/L15-18 What it shows        a picture from the course material, if that is part of the app;
//                                               !photo keeps its colours on black
//   > a remark beside the working
//   ```c name.c ... ```       code, with the name of its file; "```c bad" is a wrong example. What stands
//   after a | in the first line is only for tools/run-code.py. `code` in a text is written like code.

/** The cells of a row; a | inside of a formula or of code does not count. */
const cells = (row) => { const kept = []; return row.trim().replace(/^\||\|$/g, "").replace(/`[^`]*`|\$[^$|]*(?:\|[^$|]*)*\$/g, (s) => `\u0001${kept.push(s) - 1}\u0002`).split("|").map((c) => c.trim().replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i])); };

/** Typographic quotation marks, but not inside of formulas or code. */
const quoted = (text) => text.split(/(`[^`]*`|\$[^$]*\$)/).map((part, i, all) => (i % 2 ? part : part.replace(/"/g, (_, at) => { const before = at ? part[at - 1] : i ? "$" : " "; const next = part[at + 1] ?? (i < all.length - 1 ? "$" : " "); return /[\s(\u2013]/.test(before) || (/[*_]/.test(before) && /[\w$]/.test(next)) ? "\u201c" : "\u201d"; }).replace(/'/g, "\u2019"))).join("");

/** Is the text in braces one group, or do they belong to different ones, as in \\boxed{a} = \\frac{b}{c}? */
const whole = (s) => { let depth = 0; for (let i = 0; i < s.length; i++) { if (s[i] === "\\") i++; else if (s[i] === "{") depth++; else if (s[i] === "}" && --depth < 0) return false; } return !depth; };

/** A program in pieces: { walk: name, lang, intro, steps: [{ code, from, lines }] }; `from` is the number of its first line. */
function walkOf({ title, lines: inside }) {
  const steps = [], intro = [];
  let from = 1, lang = "c";
  for (const line of inside) {
    if (line.code !== undefined && line.lang !== "term" && !line.bad) { steps.push({ code: line.code, from, lines: [] }); from += line.code.split("\n").length; lang = line.lang; }
    else (steps.length ? steps[steps.length - 1].lines : intro).push(line);
  }
  if (!title || !steps.length) throw new Error(`a walk without a name or code: ${title}`);
  return { walk: title, lang, ...(intro.length ? { intro } : {}), steps };
}

/** A program with what each line does behind it: "code //@ text => x = 5" (";@" in assembly). `=>` is what is then in a variable or register. */
function linesOf(name, rows) {
  const steps = [], lang = name.endsWith(".asm") ? "asm" : name.endsWith(".h") || name.endsWith(".c") ? "c" : "sh", mark = /^(.*?)\s*(?:\/\/|;|#)@ (.*)$/, outside = /\s*(?:\/\/|;)< .*$/;
  let first = [], from = 1, free = true;
  rows.forEach((row, i) => {
    const [, code, note] = row.match(mark) || [null, row, null], text = code.replace(outside, "");
    if (note === null) { if (!text.trim()) free = true; (free || !steps.length ? first : steps[steps.length - 1].code).push(text); return; }
    const [says, after] = note.split(/\s*=> /);
    if (first.length) steps.push({ code: first, from: i + 1 - first.length, lines: [] }); // lines that need no word
    steps.push({ code: [text], from: i + 1, lines: [...(says ? [quoted(says)] : []), ...(after ? [{ text: after.split(", ").map((a) => `\`${a}\``).join("  "), after: true }] : [])] });
    first = []; free = false;
  });
  if (!steps.length) throw new Error(`no line is explained in ${name}`);
  steps[steps.length - 1].code.push(...first);
  return { walk: name, lang, tight: true, steps: steps.map((s, i) => ({ ...s, code: i < steps.length - 1 ? s.code.join("\n") : s.code.join("\n").trimEnd() })) };
}

/** One line of working: { tex or text, why, framed }. */
function stepOf(row) {
  const framed = row.startsWith("!!"), [left, ...rest] = cells(`| ${framed ? row.slice(2) : row} |`), why = rest.join(" | "), only = left.match(/^\$([^$]+)\$$/);
  return { ...(only ? { tex: only[1].trim() } : { text: quoted(left) }), ...(why ? { why: quoted(why) } : {}), ...(framed ? { framed: true } : {}) };
}

export function lines(text) {
  const out = [], stack = [out], rows = text.replace(/\r/g, "").split("\n");
  let words = [];
  const top = () => stack[stack.length - 1], flush = () => { if (words.length) top().push(quoted(words.join(" "))); words = []; };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], s = row.trim();
    if (!s) { flush(); continue; }
    if (s.startsWith("```")) {
      flush();
      const [, lang, name = ""] = s.split("|")[0].trim().match(/^```(\w+)\s*(\S*)$/), code = [];
      while (++i < rows.length && rows[i].trim() !== "```") code.push(rows[i]);
      if (i >= rows.length) throw new Error(`code without an end: ${s}`);
      top().push({ code: code.join("\n"), lang, ...(name === "bad" ? { bad: true } : name && name !== "keep" ? { name } : {}) });
      continue;
    }
    if (s.startsWith("$$")) {
      flush();
      let tex = s.slice(2);
      while (!tex.trimEnd().endsWith("$$")) { if (++i >= rows.length) throw new Error(`a formula without an end: ${s}`); tex += ` ${rows[i].trim()}`; }
      const inner = tex.trimEnd().slice(0, -2).trim(), framed = inner.match(/^\\boxed\{(?:\\ )?(.*?)(?:\\ )?\}$/s); // the most important ones get a frame
      top().push(framed && whole(framed[1]) ? { tex: framed[1].trim(), framed: true } : { tex: inner });
    } else if (s === ":::") { flush(); if (stack.length < 2) throw new Error("a box ends that never began"); stack.pop(); const box = top().at(-1); if (box.box === "walk") top()[top().length - 1] = walkOf(box); }
    else if (/^:::lines\b/.test(s)) {
      flush();
      const made = [], at = i;
      while (++i < rows.length && rows[i].trim() !== ":::") made.push(rows[i]);
      if (i >= rows.length) throw new Error(`a program without an end: ${rows[at]}`);
      top().push(linesOf(s.slice(8).trim(), made));
    }
    else if (/^:::steps\b/.test(s)) {
      flush();
      const made = [], title = s.slice(8).trim();
      while (++i < rows.length && rows[i].trim() !== ":::") { const row = rows[i].trim(); if (row) made.push(stepOf(row)); }
      if (i >= rows.length || !made.length) throw new Error(`steps without an end or without a line: ${s}`);
      top().push({ steps: quoted(title), rows: made });
    }
    else if (/^!(slide|photo) /.test(s)) { flush(); const [, kind, slide, text] = s.match(/^!(\w+) (\S+)\s*(.*)$/); top().push({ slide, ...(kind === "photo" ? { photo: true } : {}), ...(text ? { text: quoted(text) } : {}) }); }
    else if (s.startsWith(":::")) {
      flush();
      const [, box, first] = s.match(/^:::(\w+)\s*(.*)$/), [title, marks, see] = box === "task" ? cells(first) : [first], inner = [];
      top().push({ box, ...(title ? { title: quoted(title) } : {}), ...(marks ? { marks: Number(marks) } : {}), ...(/^t/.test(see) ? { topics: see.slice(1).split(",").map(Number) } : see ? { see: Number(see) } : {}), lines: inner });
      stack.push(inner);
    } else if (s === "---") {
      flush();
      const task = stack.length > 1 && stack[stack.length - 2].at(-1);
      if (task?.box !== "task" || task.work) throw new Error("a solution without a question");
      stack[stack.length - 1] = task.work = [];
    } else if (s === "--- why") {
      flush();
      const task = stack.length > 1 && stack[stack.length - 2].at(-1);
      if (!task?.work || task.why) throw new Error("an explanation without a solution");
      stack[stack.length - 1] = task.why = [];
    } else if (s.startsWith("> ")) { flush(); top().push({ box: "mind", lines: [quoted(s.slice(2))] }); }
    else if (s.startsWith("## ")) { flush(); top().push({ head: quoted(s.slice(3)) }); }
    else if (/^!\[\w+\]$/.test(s)) { flush(); top().push({ fig: s.slice(2, -1) }); }
    else if (s.startsWith("!explore ")) { flush(); top().push({ explore: s.slice(9) }); }
    else if (s.startsWith("|")) {
      flush();
      const table = [];
      let head = false;
      for (; i < rows.length && rows[i].trim().startsWith("|"); i++) { if (/^\|[\s|:-]+\|$/.test(rows[i].trim())) head = true; else table.push(cells(quoted(rows[i]))); }
      i--;
      top().push({ table, ...(head ? {} : { plain: true }) });
    } else if (/^(-|\d+\.) /.test(s) && !words.length) {
      const numbered = /^\d/.test(s), list = [];
      for (; i < rows.length && /^(-|\d+\.) /.test(rows[i].trim()); i++) list.push(quoted(rows[i].trim().replace(/^(-|\d+\.) /, "")));
      i--;
      top().push({ list, ...(numbered ? { numbered: "1" } : {}) });
    } else words.push(s);
  }
  flush();
  if (stack.length > 1) throw new Error("a box without an end");
  return out;
}

/** A chapter: { n, title, topic, week, from, to, part, short, lines } */
export function chapter(text) {
  const [first, ...rest] = text.split("\n"), [n, title, topic, week, pages = "", part, short] = first.replace(/^#\s*/, "").split("|").map((s) => s.trim()), [from, to] = pages.split("-").map(Number);
  return { ...(n ? { n } : {}), title: quoted(title), ...(topic === "-" ? {} : { topic: Number(topic) }), ...(week ? { week: Number(week) } : {}), ...(from ? { from, to } : {}), ...(part ? { part } : {}), ...(short ? { short } : {}), lines: lines(rest.join("\n")) };
}

/**
 * A guide to a book, one text for each of its chapters:
 *   # 5 | Title | What the chapter is about
 *   === 5.3 | Title | core | 87 | 10, 16 | 2     section, how much it is needed, page, chapters of ours, week
 * Gives { n, title, about, sections: [{ id, n, title, level, page, see, week, lines }] }
 */
export function bookChapter(text) {
  const [first, ...rest] = text.split("\n"), [n, title, about] = first.replace(/^#\s*/, "").split("|").map((s) => quoted(s.trim()));
  const sections = rest.join("\n").split(/^=== /m).slice(1).map((part) => {
    const [head, ...inside] = part.split("\n"), [number, name, level, page, see, week] = head.split("|").map((s) => s.trim());
    return { id: `k${number}`, n: number, title: quoted(name), level, ...(page ? { page: Number(page) } : {}), see: see ? see.split(",").map(Number) : [], ...(week ? { week: Number(week) } : {}), lines: lines(inside.join("\n")) };
  });
  return { n, title, about, sections };
}
