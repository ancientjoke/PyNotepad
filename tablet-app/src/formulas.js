// Formulas in the interface and on the page. What typesets them is loaded when it is needed first.

import { uid } from "./geometry.js";
import { newFigure } from "./figures.js";
import { fontOf, textHeight } from "./render.js";
import { CODE_COLORS, highlight } from "./highlight.js";
import { button, dialog, h, withSubs } from "./ui.js";

let engine = null;
export const maths = () => (engine ??= import(new URL("maths.js", import.meta.url).href).catch((error) => { engine = null; throw error; }));

const SVG = "http://www.w3.org/2000/svg";
function drawn(f, k) {
  const svg = document.createElementNS(SVG, "svg"), path = document.createElementNS(SVG, "path");
  svg.setAttribute("viewBox", `0 0 ${f.w} ${f.h}`);
  Object.assign(svg.style, { width: `${f.w * k}px`, height: `${f.h * k}px`, verticalAlign: `${-(f.h - f.up) * k}px` });
  path.setAttribute("d", f.d);
  svg.append(path);
  for (const [text, x, y, size] of f.words) { const e = document.createElementNS(SVG, "text"); e.textContent = text; e.setAttribute("x", x); e.setAttribute("y", y); e.setAttribute("font-size", size); svg.append(e); }
  return svg;
}

const set = new Map(), waiting = []; // formulas that were typeset already, and those that are asked for
let working = false;
/** Many formulas are typeset bit by bit, so that nothing else has to wait for them. */
async function work() {
  if (working) return;
  working = true;
  const engine_ = await maths().catch(() => null);
  let from = performance.now();
  while (waiting.length) {
    const { element, tex, display, size } = waiting.shift();
    try {
      if (!engine_) throw new Error("not loaded");
      const f = engine_.typeset(tex, display);
      if (set.size > 700) set.delete(set.keys().next().value);
      set.set(`${display}${tex}`, f);
      element.replaceChildren(drawn(f, size / 16));
    } catch { element.textContent = tex; }
    if (performance.now() - from > 9) { await new Promise((resolve) => setTimeout(resolve)); from = performance.now(); }
  }
  working = false;
}

/** An element with a typeset formula. It is empty until the formula is there. */
export function formula(tex, { size = 17, display = true } = {}) {
  const element = h("span", { class: "tex", role: "img", "aria-label": tex }), f = set.get(`${display}${tex}`);
  if (f) element.append(drawn(f, size / 16));
  else { waiting.push({ element, tex, display, size }); work(); }
  return element;
}

/**
 * The pieces of a text: [{ s }, { tex } or { code }], with b (bold) and i (italic) between ** and __,
 * and code between ` signs.
 * Formulas stand between $ signs; a lonely $ is just a $.
 */
export function pieces(text) {
  const out = [];
  let b = false, i = false;
  text.split(/`([^`]+)`/).forEach((outer, c) => {
    if (c % 2) { out.push({ code: outer, b }); return; }
    outer.split(/\$((?!\s)[^$]*?[^$\s])\$(?![\w])/).forEach((part, k) => {
      if (k % 2) { out.push({ tex: part, b, i }); return; }
      for (const s of part.split(/(\*\*|__)/)) { if (s === "**") b = !b; else if (s === "__") i = !i; else if (s) out.push({ s, b, i }); }
    });
  });
  return out;
}
const small = (text) => text.replace(/(?<![\w\\])([A-Za-z\u0370-\u03ff])_([A-Za-z0-9]{1,5})(?![\w(])/g, "$1$2");
/** A text with formulas in its lines, **bold**, __italic__ and names with small letters. */
export function rich(text, size = 17) {
  const out = [];
  for (const { s, tex, code, b, i } of pieces(text)) {
    if (code) { out.push(h("code", { class: b ? "strong" : "" }, code)); continue; }
    let inner = tex === undefined ? s : [formula(tex, { size: size * 0.97, display: false })];
    const last = out[out.length - 1];
    if (tex !== undefined && typeof last === "string" && /[(\u201c\u2018]$/.test(last)) { out[out.length - 1] = last.slice(0, -1); inner = [h("span", { class: "together" }, last.slice(-1), ...inner)]; } // so does an opening sign
    if (tex === undefined) {
      // A full stop stays with the formula before it
      const sign = out.length && out[out.length - 1].matches?.(".tex, .together, code") && s.match(/^[.,;:!?)\]\u201d\u2019]+/)?.[0];
      if (sign) { out.push(h("span", { class: "together" }, out.pop(), sign)); inner = s.slice(sign.length); }
      if (!inner) continue;
      inner = withSubs(inner);
    }
    out.push(...(b ? [h("b", {}, i ? h("i", {}, inner) : inner)] : i ? [h("i", {}, inner)] : inner));
  }
  return out;
}
/** The title of a box, if it has none of its own. */
export const titleOf = (box) => box.title || { idea: "The idea", trap: "Careful", answer: "Answer" }[box.box] || "";
const STYLES = { a: "lower-alpha", i: "lower-roman" };
/** Is all of the text one group in braces? */
const balanced = (s) => { let depth = 0; for (let i = 0; i < s.length; i++) { if (s[i] === "\\") { i++; continue; } if (s[i] === "{") depth++; else if (s[i] === "}" && !--depth) return i === s.length - 1; } return false; };
/** One line of notes as an element: a text, { tex }, { code }, { table }, { list }, { head } or { box, lines }. */
export function lineOf(line, size = 17, draw = null) {
  if (line.tex?.startsWith("\\boxed{") && line.tex.endsWith("}") && balanced(line.tex.slice(7))) line = { tex: line.tex.slice(7, -1), framed: true };
  const inner = (list) => list.map((l) => lineOf(l, size, draw));
  if (typeof line === "string") return h("p", {}, rich(line, size));
  const own = draw?.(line);
  if (own) return own;
  if (line.tex) return h("div", { class: line.framed ? "tex-line framed" : "tex-line" }, formula(line.tex, { size: line.framed ? size * 1.08 : size }));
  if (line.code !== undefined) return codeOf(line);
  if (line.table) return h("div", { class: line.table[0].length > 6 ? "table-box many" : "table-box" }, h("table", { class: "notes" }, line.table.map((row, i) => h("tr", {}, row.map((cell) => h(i || line.plain ? "td" : "th", {}, rich(cell, size - 1)))))));
  if (line.list) return h(line.numbered ? "ol" : "ul", { style: STYLES[line.numbered] ? { listStyleType: STYLES[line.numbered] } : {} }, line.list.map((l) => h("li", {}, typeof l === "string" ? rich(l, size) : inner([l].flat()))));
  if (line.head) return h("h4", {}, rich(line.head, size));
  if (line.box) return h("div", { class: `box ${line.box}` }, titleOf(line) && h("b", { class: "box-title" }, rich(titleOf(line), size - 2)), inner(line.lines), line.work && [h("b", { class: "box-title" }, line.why ? "Full working" : "Solution"), ...inner(line.work)], line.why && [h("b", { class: "box-title" }, "Explained"), ...inner(line.why)]);
  if (line.rows) return stepsOf(line, size);
  if (line.walk) return walkOf(line, size, draw);
  if (line.slide) return slideOf(line, size);
  return h("p", { class: line.soft ? "why" : line.after ? "after" : "" }, rich(line.text, line.soft ? size - 2 : size));
}
/** Working, line by line: on the left what one writes, on the right why. */
function stepsOf({ steps: title, rows }, size) {
  return h("div", { class: "proof" }, title && h("b", { class: "proof-title" }, rich(title, size - 1)), rows.map((r) => h("div", { class: `proof-row${r.framed ? " framed" : ""}${r.why ? "" : " alone"}` }, h("div", { class: "proof-left" }, r.tex ? formula(r.tex, { size }) : rich(r.text, size)), r.why && h("div", { class: "proof-why" }, rich(r.why, size - 2.5)))));
}
/** A program piece by piece, each with what it does beside it. All pieces together are the whole program. */
function walkOf({ walk: name, lang, intro = [], steps, tight }, size, draw) {
  const whole = codeOf({ code: steps.map((s) => s.code).join("\n"), lang }), list = h("div", { class: "walk-steps" }, steps.map((s) => h("div", { class: s.lines.length ? "walk-step" : "walk-step bare" }, h("div", { class: "walk-code" }, h("div", { class: "walk-numbers", "aria-hidden": "true" }, s.code.split("\n").map((_, i) => s.from + i).join("\n")), codeOf({ code: s.code, lang })), h("div", { class: "walk-text" }, s.lines.map((l) => lineOf(l, size - 1, draw))))));
  const more = h("button", { type: "button", class: "chip", onclick: () => { whole.hidden = !whole.hidden; list.hidden = !whole.hidden; more.textContent = whole.hidden ? "Whole Program" : tight ? "Line by Line" : "Piece by Piece"; } }, "Whole Program");
  whole.hidden = true;
  return h("div", { class: tight ? "walk tight" : "walk" }, h("div", { class: "cat-heading" }, h("b", { class: "walk-name" }, name), more), intro.map((l) => lineOf(l, size, draw)), list, whole);
}
/** A picture from the course material. If that is not part of the app, nothing is shown. */
function slideOf({ slide, text, photo }, size) {
  const [course, file] = slide.split("/"), box = h("figure", { class: photo ? "slide photo" : "slide" }, h("img", { src: `material/${course}/img/${file}.webp`, alt: text || "", loading: "lazy", decoding: "async" }), text && h("figcaption", {}, rich(text, size - 3)));
  box.firstChild.addEventListener("error", () => box.remove());
  return box;
}
/** A program or a session in the shell, in colors. */
export const codeOf = ({ code, lang, name, bad }) => {
  const box = h("pre", { class: `code${lang === "term" ? " term" : ""}${bad ? " bad" : ""}` }, highlight(code, lang).flatMap((line, i) => [i ? "\n" : "", ...line.map(([s, kind]) => (kind ? h("span", { class: `c-${kind}` }, s) : s))]));
  return name || bad ? h("div", { class: "code-box" }, h("div", { class: bad ? "code-name bad" : "code-name" }, bad ? "Wrong" : name), box) : box;
};
export const linesOf = (lines, size = 17, draw = null) => lines.map((line) => lineOf(line, size, draw));

/** A formula as something on the page: an outline that stays sharp and can be edited again. */
export async function formulaItem(tex, { size = 20, color = "#1e1e1e", display = true } = {}) {
  const { typeset } = await maths(), f = typeset(tex, display), k = size / 16;
  return { id: uid(), t: "fig", tex, own: { w: f.w, h: f.h, d: f.d, f: f.d, flat: true, ...(f.words.length ? { t: f.words } : {}) }, x: 0, y: 0, w: f.w * k, h: f.h * k, c: color, w0: 1 };
}

const measure = document.createElement("canvas").getContext("2d");
/** Words and formulas in lines of a width: { t: texts, d: outline of the formulas, w, h } */
async function flow(text, width, size, bold = false, x0 = 0, y0 = 0) {
  const { typeset } = await maths(), k = (size * 1.08) / 16, rows = [[]], t = [];
  let x = 0, d = "", most = 0;
  const put = (entry, w, space) => { if (x && x + space + w > width && (space || !/^[.,;:!?)\]]+$/.test(entry.s))) { rows.push([]); x = 0; } if (!x) space = 0; rows[rows.length - 1].push({ ...entry, x: x + space, w }); x += space + w; most = Math.max(most, x); };
  let space = 0;
  for (const part of pieces(text)) {
    const b = bold || part.b;
    if (part.code) { const small_ = size * 0.92; measure.font = fontOf({ size: small_, mono: true }); const gap = measure.measureText(" ").width; for (const word of part.code.split(/(\s+)/)) { if (!word) continue; if (/^\s+$/.test(word)) { space = gap; continue; } measure.font = fontOf({ size: small_, mono: true }); put({ s: word, mono: true, size: small_, gap }, measure.measureText(word).width, space); space = 0; } continue; }
    if (part.tex !== undefined) { const f = typeset(part.tex, false); put({ f }, f.w * k, space); space = 0; continue; }
    measure.font = fontOf({ size, b });
    const gap = measure.measureText(" ").width;
    for (const word of small(part.s).split(/(\s+)/)) { if (!word) continue; if (/^\s+$/.test(word)) { space = gap; continue; } put({ s: word, b, gap }, measure.measureText(word).width, space); space = 0; }
  }
  let y = y0;
  for (const row of rows) {
    const up = Math.max(size * 0.95, ...row.map((e) => (e.f ? e.f.up * k : 0))), down = Math.max(size * 0.32, ...row.map((e) => (e.f ? (e.f.h - e.f.up) * k : 0))), base = y + up;
    for (const e of row) {
      if (e.s) { const last = t[t.length - 1]; if (last && last.row === row && last.b === e.b && last.mono === e.mono && Math.abs(last.end + e.gap - e.x) < 0.01) { last.s += ` ${e.s}`; last.end = e.x + e.w; } else t.push({ row, b: e.b, mono: e.mono, size: e.size, s: e.s, x: e.x, y: base - size * 0.36, end: e.x + e.w }); } else d += placed(e.f.d, k, x0 + e.x, base - e.f.up * k);
    }
    y = base + down + size * 0.12;
  }
  return { t: t.map((e) => [e.s, x0 + e.x, e.y, e.size || size, "left", e.b, ...(e.mono ? [null, true] : [])]), d, w: most, h: y - y0 };
}
/** An outline at another place and in another size. */
const placed = (d, k, x, y) => d.replace(/([MLQCZ])([^MLQCZ]*)/g, (_, c, rest) => c + (rest.match(/-?[\d.]+/g) || []).map((n, i) => Math.round((n * k + (i % 2 ? y : x)) * 100) / 100).join(" "));
const picture = (w, height, lines, d, t, color) => ({ id: uid(), t: "fig", own: { w, h: height, d: lines || d || "M0 0", parts: [...(lines ? [[null, 1, lines]] : []), ...(d ? [[null, 1, d, true]] : [])], t, flat: true, line: true }, x: 0, y: 0, w, h: height, c: color, w0: 1.2 });
/** Code as one thing on the page, in colors and with every letter in its column. */
export function codeItem({ code, lang, name, bad }, { width = 460, size = 13, color = "#1e1e1e", bw = false } = {}) {
  const lines = highlight(code, lang), t = [], wide = (s, k) => { measure.font = fontOf({ size: k, mono: true }); return measure.measureText("m").width * s; };
  const long = Math.max(8, ...lines.map((l) => l.reduce((n, [s]) => n + s.length, 0))), k = Math.min(size, (size * (width - 20)) / wide(long, size)), letter = wide(1, k), step = k * 1.42, title = bad ? "Wrong" : name, top = title ? step + 4 : 6;
  if (title) t.push([title, 10, step * 0.6, k * 0.92, "left", true, bw ? null : bad ? "#d62828" : "#7d8794"]);
  lines.forEach((l, i) => { let at = 0; for (const [s, kind] of l) { const lead = s.length - s.trimStart().length; if (s.trim()) t.push([s.trim(), 10 + (at + lead) * letter, top + (i + 0.5) * step, k, "left", kind === "typed", (!bw && CODE_COLORS[kind]) || null, true]); at += s.length; } });
  const w = Math.min(width, long * letter + 20), high = top + lines.length * step + 6;
  return picture(w, high, `M0 0V${Math.round(high)}`, "", t, color);
}
/** A table as one thing on the page; long cells get several lines. */
export async function tableItem(rows, { plain = false, width = 460, size = 13.5, color = "#1e1e1e" } = {}) {
  const n = Math.max(...rows.map((r) => r.length)), wanted = [];
  for (let c = 0; c < n; c++) { let w = 24; for (const [i, r] of rows.entries()) w = Math.max(w, (await flow(r[c] || "", 1e4, size, !i && !plain)).w); wanted.push(w + 16); }
  // Narrow columns get what they need, the wide ones share the rest
  let free = width, open = wanted.map((w, i) => [w, i]).sort((a, b) => a[0] - b[0]);
  const wide = [];
  while (open.length) { const [w, i] = open.shift(); wide[i] = Math.min(w, free / (open.length + 1)); free -= wide[i]; }
  const all = wide.reduce((a, b) => a + b, 0), t = [];
  let y = 0, d = "", lines = `M0 0H${all}`;
  for (const [i, r] of rows.entries()) {
    let x = 0, high = 0;
    for (let c = 0; c < n; c++) { const f = await flow(r[c] || "", wide[c] - 15, size, !i && !plain, x + 8, y + 5); t.push(...f.t); d += f.d; high = Math.max(high, f.h); x += wide[c]; }
    y += high + 10;
    lines += `M0 ${y}H${all}${i ? "" : `M0 ${y + 1.5}H${all}`}`;
  }
  let x = 0;
  for (const w of [0, ...wide]) { x += w; lines += `M${Math.round(x * 10) / 10} 0V${y}`; }
  return picture(all, y, lines, d, t, color);
}

const heads = new WeakSet();
/** Long notes in pieces that are not higher than `tall`. A piece does not end with a heading. */
export function split(items, tall) {
  const parts = [];
  let now = [], top = items[0]?.y || 0;
  for (const item of items) {
    if (now.length && item.y + item.h - top > tall) {
      const next = [];
      while (now.length > 1 && heads.has(now[now.length - 1])) next.unshift(now.pop());
      parts.push(now);
      now = next;
      top = (next[0] || item).y;
    }
    now.push(item);
  }
  return now.length ? [...parts, now] : parts;
}

/** Notes below each other, as items: for explanations and solutions. */
export async function sheet(lines, { x = 0, y = 0, width = 460, size = 16, color = "#1e1e1e", title = "", bw = false } = {}) {
  const items = [];
  const write = (text, big = false, bold = big) => { const item = { id: uid(), t: "text", x, y, w: width, h: 0, text, size: big ? size * 1.25 : size, c: color, ...(bold ? { b: true } : {}) }; item.h = textHeight(item); items.push(item); y += item.h + 6; };
  const say = async (text, bold = false, big = false) => {
    const parts = pieces(text);
    if (parts.length === 1 && parts[0].s) return write(small(parts[0].s), big, bold || parts[0].b);
    const f = await flow(text, width, big ? size * 1.25 : size, bold);
    items.push({ ...picture(f.w, f.h, "", f.d, f.t, color), x, y: y + 3 });
    y += f.h + 9;
  };
  const add = async (line) => {
    if (line.explore) return; // only in the catalogue one can move the sliders
    if (line.head) { y += 8; await say(line.head, true); heads.add(items[items.length - 1]); return; }
    if (line.own) { const k = Math.min(1.2, width / line.own.w); items.push({ id: uid(), t: "fig", own: line.own, x: x + (width - line.own.w * k) / 2, y: y + 4, w: line.own.w * k, h: line.own.h * k, c: color, w0: 1.4 }); y += line.own.h * k + 14; return; }
    if (line.box) { if (titleOf(line)) await say(titleOf(line), true); for (const l of line.lines) await add(l); for (const [name, list] of [[line.why ? "Full working" : "Solution", line.work], ["Explained", line.why]]) if (list) { y += 4; await say(name, true); heads.add(items[items.length - 1]); for (const l of list) await add(l); } return; }
    if (line.walk) { await say(line.walk, true); for (const l of line.intro || []) await add(l); for (const s of line.steps) { await add({ code: s.code, lang: line.lang }); for (const l of s.lines) await add(l); } return; }
    if (line.slide) return;
    if (line.rows) { if (line.steps) { await say(line.steps, true); heads.add(items[items.length - 1]); } for (const r of line.rows) await add(r.tex ? { tex: r.tex, framed: r.framed, why: r.why } : r.why ? `${r.text} (${r.why})` : r.text); return; }
    if (line.list) { const sign = (i) => (!line.numbered ? "\u2022" : line.numbered === "a" ? `(${String.fromCharCode(97 + i)})` : line.numbered === "i" ? `(${["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"][i]})` : `${i + 1}.`); for (const [i, l] of line.list.entries()) for (const [k, p] of [l].flat().entries()) { if (!k && typeof p !== "string") await say(sign(i)); await (typeof p === "string" ? say(k ? p : `${sign(i)}  ${p}`) : add(p)); } return; }
    if (line.table) { const item = await tableItem(line.table, { plain: line.plain, width, size: size * 0.86, color }); items.push({ ...item, x, y: y + 4 }); y += item.h + 14; return; }
    if (line.fig) { const item = newFigure(line.fig, color), k = Math.min(1.25, (width * (item.own ? 1 : 0.7)) / item.w); items.push({ ...item, id: uid(), x: x + (width - item.w * k) / 2, y: y + 4, w: item.w * k, h: item.h * k }); y += item.h * k + 14; return; }
    if (line.code !== undefined) { const item = codeItem(line, { width, size: size * 0.8, color, bw }); items.push({ ...item, x, y: y + 4 }); y += item.h + 14; return; }
    if (!line.tex) { await say(line.text ?? line); return; }
    const item = await formulaItem(line.tex, { size: size * 1.12, color }), k = Math.min(1, (width - 20) / item.w);
    const pad = line.framed ? 9 : 0, [w, high] = [item.w * k, item.h * k];
    items.push({ ...item, x: x + 20 + pad, y: y + 2 + pad, w, h: high });
    if (line.framed) items.push({ ...picture(w + 2 * pad, high + 2 * pad, `M0 0H${w + 2 * pad}V${high + 2 * pad}H0Z`, "", [], color), x: x + 20, y: y + 2 });
    const left = x + 20 + w + 2 * pad + 18, room = x + width - left;
    if (line.why && room > 130) { const f = await flow(line.why, room, size * 0.8), at = y + 2 + Math.max(0, (high + 2 * pad - f.h) / 2); items.push({ ...picture(f.w, f.h, "", f.d, f.t, color), x: left, y: at }); y += Math.max(high + 2 * pad, f.h) + 12; }
    else { y += high + 12 + 2 * pad; if (line.why) { const f = await flow(line.why, width - 40, size * 0.8); items.push({ ...picture(f.w, f.h, "", f.d, f.t, color), x: x + 34, y: y - 6 }); y += f.h + 4; } }
  };
  if (title) { await say(title, true, true); heads.add(items[0]); }
  for (const line of lines) await add(line);
  return items;
}

const PIECES = [
  ["\\frac{a}{b}", "\\frac{|}{}"], ["\\sqrt{x}", "\\sqrt{|}"], ["x^2", "^{|}"], ["x_1", "_{|}"], ["\\int_a^b", "\\int_{|}^{}"], ["\\sum_{i=1}^n", "\\sum_{|}^{}"], ["\\lim_{x\\to 0}", "\\lim_{| \\to }"], ["\\pd{f}{x}", "\\frac{\\partial |}{\\partial }"], ["\\vec{v}", "\\vec{|}"], ["\\overline{A}", "\\overline{|}"],
  ["\\nabla", "\\nabla "], ["\\cdot", "\\cdot "], ["\\times", "\\times "], ["\\pm", "\\pm "], ["\\le", "\\le "], ["\\ge", "\\ge "], ["\\ne", "\\ne "], ["\\approx", "\\approx "], ["\\Rightarrow", "\\Rightarrow "], ["\\oplus", "\\oplus "], ["\\infty", "\\infty "],
  ["\\alpha", "\\alpha "], ["\\beta", "\\beta "], ["\\lambda", "\\lambda "], ["\\mu", "\\mu "], ["\\pi", "\\pi "], ["\\theta", "\\theta "], ["\\varphi", "\\varphi "], ["\\omega", "\\omega "], ["\\Omega", "\\Omega "], ["\\Phi", "\\Phi "], ["\\varepsilon", "\\varepsilon "],
  ["\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}", "\\begin{bmatrix} | & \\\\ & \\end{bmatrix}"], ["\\begin{cases}a\\\\b\\end{cases}", "\\begin{cases} | \\\\ \\end{cases}"],
];

/** Write a formula in LaTeX and see at once how it looks. Resolves to the LaTeX or null. */
export async function askFormula(start = "") {
  const area = h("textarea", { class: "tex-input", rows: 3, spellcheck: false, autocapitalize: "off", autocomplete: "off", "aria-label": "Formula in LaTeX", placeholder: "\\frac{V_1}{V_2} = \\frac{N_1}{N_2}" }), look = h("div", { class: "tex-look" }), hint = h("div", { class: "calc-hint" });
  area.value = start;
  const show = async () => {
    const tex = area.value.trim();
    if (!tex) { look.replaceChildren(); hint.textContent = ""; return; }
    try { const { typeset } = await maths(), f = typeset(tex); if (area.value.trim() === tex) { look.replaceChildren(drawn(f, Math.min(1.7, 460 / f.w))); hint.textContent = ""; } } catch (error) { hint.textContent = error.message; hint.classList.add("wrong"); }
  };
  const put = (text) => { const at = area.selectionStart, end = area.selectionEnd, chosen = area.value.slice(at, end), [a, b = null] = text.split("|"), next = b === null ? text : a + chosen + b; area.setRangeText(next, at, end, "end"); if (b !== null && !chosen) area.selectionStart = area.selectionEnd = at + a.length; area.focus(); show(); };
  area.addEventListener("input", show);
  const answer = dialog(start ? "Formula" : "New formula", h("div", { class: "tex-edit" }, look, area, hint, h("div", { class: "tex-pieces" }, PIECES.map(([tex, text]) => button(formula(tex, { size: 13, display: false }), () => put(text), { title: text.replace("|", "") })))), [["Cancel", null], [start ? "Save" : "Put on the Page", true]], "wide");
  show();
  area.focus();
  return (await answer) ? area.value.trim() || null : null;
}
