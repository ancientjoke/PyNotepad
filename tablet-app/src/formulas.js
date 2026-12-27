// Formulas in the interface and on the page. What typesets them is loaded when it is needed first.

import { uid } from "./geometry.js";
import { newFigure } from "./figures.js";
import { textHeight } from "./render.js";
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

/** Lines of texts, { tex } and { code } as elements. */
export const linesOf = (lines, size = 17) => lines.map((line) => (line.tex ? h("div", { class: "tex-line" }, formula(line.tex, { size })) : line.code !== undefined ? h("pre", { class: "code" }, line.code) : h("p", {}, withSubs(line.text ?? line))));

/** A formula as something on the page: an outline that stays sharp and can be edited again. */
export async function formulaItem(tex, { size = 20, color = "#1e1e1e", display = true } = {}) {
  const { typeset } = await maths(), f = typeset(tex, display), k = size / 16;
  return { id: uid(), t: "fig", tex, own: { w: f.w, h: f.h, d: f.d, f: f.d, flat: true, ...(f.words.length ? { t: f.words } : {}) }, x: 0, y: 0, w: f.w * k, h: f.h * k, c: color, w0: 1 };
}

/** Texts, formulas, figures ({ fig }) and headings ({ head }) below each other, as items: for explanations and solutions. */
export async function sheet(lines, { x = 0, y = 0, width = 460, size = 16, color = "#1e1e1e", title = "" } = {}) {
  const items = [];
  const write = (text, big = false, bold = big) => { const item = { id: uid(), t: "text", x, y, w: width, h: 0, text, size: big ? size * 1.25 : size, c: color, ...(bold ? { b: true } : {}) }; item.h = textHeight(item); items.push(item); y += item.h + 6; };
  if (title) write(title, true);
  for (const line of lines) {
    if (line.head) { y += 8; write(line.head, false, true); continue; }
    if (line.fig) { const item = newFigure(line.fig, color), k = Math.min(1.25, (width * 0.7) / item.w); items.push({ ...item, id: uid(), x: x + (width - item.w * k) / 2, y: y + 4, w: item.w * k, h: item.h * k }); y += item.h * k + 14; continue; }
    if (!line.tex) { write(line.code ?? (line.text ?? line).replace(/(?<![\w\\])([A-Za-z\u0370-\u03ff])_([A-Za-z0-9]{1,5})(?![\w(])/g, "$1$2")); continue; }
    const item = await formulaItem(line.tex, { size: size * 1.12, color }), k = Math.min(1, (width - 20) / item.w);
    items.push({ ...item, x: x + 20, y: y + 2, w: item.w * k, h: item.h * k });
    y += item.h * k + 12;
  }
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
