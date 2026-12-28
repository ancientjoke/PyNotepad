// Reads the chapters in catalog/1052: plain text with a few signs, turned into the lines that
// src/formulas.js shows.
//
//   # 1.2 | Title | topic | week | 21-29        the first line
//   ## Heading
//   $$ formula $$      - item      1. item      | a | b |      ![figure]      !explore id
//   :::question Title ... :::                   a box

/** The cells of a row; a | inside of a formula does not count. */
const cells = (row) => row.trim().replace(/^\||\|$/g, "").split(/\|(?=(?:[^$]*\$[^$]*\$)*[^$]*$)/).map((c) => c.trim());

/** Typographic quotation marks, but not inside of formulas or code. */
const quoted = (text) => text.split(/(\$[^$]*\$)/).map((part, i) => (i % 2 ? part : part.replace(/"/g, (_, at) => { const before = at ? part[at - 1] : i ? "$" : " "; return /[\s(\u2013]/.test(before) ? "\u201c" : "\u201d"; }).replace(/'/g, "\u2019"))).join("");

export function lines(text) {
  const out = [], stack = [out], rows = text.replace(/\r/g, "").split("\n");
  let words = [];
  const top = () => stack[stack.length - 1], flush = () => { if (words.length) top().push(quoted(words.join(" "))); words = []; };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], s = row.trim();
    if (!s) { flush(); continue; }
    if (s.startsWith("$$")) {
      flush();
      let tex = s.slice(2);
      while (!tex.trimEnd().endsWith("$$")) { if (++i >= rows.length) throw new Error(`a formula without an end: ${s}`); tex += ` ${rows[i].trim()}`; }
      const inner = tex.trimEnd().slice(0, -2).trim(), framed = inner.match(/^\\boxed\{(?:\\ )?(.*?)(?:\\ )?\}$/s); // the most important ones get a frame
      top().push(framed ? { tex: framed[1].trim(), framed: true } : { tex: inner });
    } else if (s === ":::") { flush(); if (stack.length < 2) throw new Error("a box ends that never began"); stack.pop(); }
    else if (s.startsWith(":::")) { flush(); const [, box, title] = s.match(/^:::(\w+)\s*(.*)$/), inner = []; top().push({ box, ...(title ? { title: quoted(title) } : {}), lines: inner }); stack.push(inner); }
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

/** A chapter: { n, title, topic, week, from, to, lines } */
export function chapter(text) {
  const [first, ...rest] = text.split("\n"), [n, title, topic, week, pages = ""] = first.replace(/^#\s*/, "").split("|").map((s) => s.trim()), [from, to] = pages.split("-").map(Number);
  return { ...(n ? { n } : {}), title: quoted(title), topic: Number(topic), ...(week ? { week: Number(week) } : {}), ...(from ? { from, to } : {}), lines: lines(rest.join("\n")) };
}
