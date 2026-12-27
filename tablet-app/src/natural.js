// A line of mathematics that can be edited as it is written on paper: rows of keys, with
// fractions, roots and powers that hold rows of their own.
import { h } from "./ui.js";

/** How many boxes a template has and into which one the pen goes first. */
const TEMPLATES = { frac: [2, 0], mixed: [3, 0], sqrt: [1, 0], root: [2, 0], pow: [1, 0], e10: [1, 0], abs: [1, 0], rec: [1, 0], logb: [2, 0], sum: [3, 0], prod: [3, 0], int: [3, 0], diff: [2, 0] };
const LOOK = {
  "asin(": ["sin", "-1"], "acos(": ["cos", "-1"], "atan(": ["tan", "-1"], "asinh(": ["sinh", "-1"], "acosh(": ["cosh", "-1"], "atanh(": ["tanh", "-1"], "RanInt(": ["RanInt#", ""], "\u02e3\u221a(": "\u02e3\u221a(", "x\u03021": "x\u0302\u2081", "x\u03022": "x\u0302\u2082", "\u25b8t": " \u25b8t", nPr: "\ud835\udc0f", nCr: "\ud835\udc02", "-": "\u2212", "\u2022": "\u00b7", "\u00ba": "\u00b0", "\u02b3": "\u02b3", "\u1d4d": "\u1d4d",
  "stat:mean": "x\u0304", "stat:sum": "\u03a3x", "stat:sum2": "\u03a3x\u00b2", "stat:sd": "\u03c3x", "stat:ssd": "sx", "stat:var": "\u03c3\u00b2x", "stat:svar": "s\u00b2x", "stat:n": "n", "stat:min": "min(x)", "stat:q1": "Q\u2081", "stat:med": "Med", "stat:q3": "Q\u2083", "stat:max": "max(x)",
  "stat:ymean": "y\u0304", "stat:ysum": "\u03a3y", "stat:ysum2": "\u03a3y\u00b2", "stat:ysd": "\u03c3y", "stat:yssd": "sy", "stat:yvar": "\u03c3\u00b2y", "stat:ysvar": "s\u00b2y", "stat:ymin": "min(y)", "stat:ymax": "max(y)", "stat:xy": "\u03a3xy", "stat:x3": "\u03a3x\u00b3", "stat:x2y": "\u03a3x\u00b2y", "stat:x4": "\u03a3x\u2074", "stat:a": "a", "stat:b": "b", "stat:c": "c", "stat:r": "r",
};
const digit = (k) => typeof k === "string" && /^[\d.]$/.test(k);
const copyRow = (row) => row.map((k) => (typeof k === "object" ? { t: k.t, a: k.a.map(copyRow) } : k));

export class Line {
  constructor(row = []) { this.set(row); }
  set(row) { this.row = copyRow(row); this.path = []; this.at = this.row.length; }
  copy() { return copyRow(this.row); }
  get empty() { return !this.row.length; }
  rowAt(path = this.path) { return path.reduce((row, [i, box]) => row[i].a[box], this.row); }

  type(key) {
    const row = this.rowAt();
    if (typeof key === "string") { row.splice(this.at++, 0, key); return; }
    const item = { t: key.t, a: Array.from({ length: TEMPLATES[key.t][0] }, () => []) };
    let into = TEMPLATES[key.t][1];
    // A fraction takes what stands in front of it as its numerator
    if (key.t === "frac") {
      const from = this.before(row);
      if (from < this.at) { item.a[0] = row.splice(from, this.at - from); this.at = from; into = 1; }
    }
    row.splice(this.at, 0, item);
    this.path = [...this.path, [this.at, into]];
    this.at = 0;
  }

  /** Where the number, name or bracket in front of the caret begins. */
  before(row) {
    let i = this.at;
    const last = row[i - 1];
    if (last === undefined) return i;
    if (last === ")") {
      let depth = 0;
      while (i > 0) { const k = row[--i]; if (k === ")") depth++; else if (typeof k === "string" && k.endsWith("(") && --depth === 0) return i; }
      return this.at;
    }
    if (digit(last)) { while (digit(row[i - 1])) i--; return i; }
    if (typeof last === "object") return ["pow", "e10"].includes(last.t) ? (() => { const keep = this.at; this.at = i - 1; const from = this.before(row); this.at = keep; return from; })() : i - 1;
    return /^([A-Fxyz\u03c0ei]|Ans|PreAns|Vct\w+|stat:\w+)$/.test(last) ? i - 1 : i;
  }

  left() {
    if (this.at > 0) {
      const item = this.rowAt()[this.at - 1];
      if (typeof item === "object") { this.path = [...this.path, [this.at - 1, item.a.length - 1]]; this.at = item.a[item.a.length - 1].length; } else this.at--;
      return true;
    }
    if (!this.path.length) return false;
    const [i, box] = this.path[this.path.length - 1], above = this.path.slice(0, -1);
    if (box > 0) { this.path = [...above, [i, box - 1]]; this.at = this.rowAt().length; } else { this.path = above; this.at = i; }
    return true;
  }
  right() {
    const row = this.rowAt();
    if (this.at < row.length) {
      if (typeof row[this.at] === "object") { this.path = [...this.path, [this.at, 0]]; this.at = 0; } else this.at++;
      return true;
    }
    if (!this.path.length) return false;
    const [i, box] = this.path[this.path.length - 1], above = this.path.slice(0, -1);
    if (box < this.rowAt(above)[i].a.length - 1) { this.path = [...above, [i, box + 1]]; this.at = 0; } else { this.path = above; this.at = i + 1; }
    return true;
  }
  /** From one box to the one above or below. False if there is none, then the history moves. */
  vertical(step) {
    for (let depth = this.path.length - 1; depth >= 0; depth--) {
      const [i, box] = this.path[depth], above = this.path.slice(0, depth), item = this.rowAt(above)[i], next = box + step;
      if (["frac", "mixed", "sum", "prod", "int", "root", "diff"].includes(item.t) && next >= 0 && next < item.a.length) { this.path = [...above, [i, next]]; this.at = Math.min(this.at, this.rowAt().length); return true; }
    }
    return false;
  }
  erase() {
    const row = this.rowAt();
    if (this.at > 0) {
      const item = row[this.at - 1];
      if (typeof item === "object" && item.a.some((r) => r.length)) return void this.left();
      row.splice(--this.at, 1);
      return;
    }
    if (!this.path.length) return;
    // At the start of a box the template goes and leaves what is in it
    const [i, box] = this.path[this.path.length - 1], above = this.path.slice(0, -1), parent = this.rowAt(above), item = parent[i];
    const before = item.a.slice(0, box).flat().length;
    parent.splice(i, 1, ...item.a.flat());
    this.path = above;
    this.at = i + before;
  }

  draw(host, active = true) {
    const place = (path, at) => (e) => { e.stopPropagation(); this.path = path; this.at = at; host.dispatchEvent(new CustomEvent("caret")); };
    host.replaceChildren(draw(this.row, { path: active ? this.path : null, at: this.at, place, here: [] }));
    host.querySelector(".caret")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
}

const samePath = (a, b) => a.length === b.length && a.every(([i, box], k) => i === b[k][0] && box === b[k][1]);

/** A row as elements of the page. `edit` holds the caret, or is left out for a finished line. */
export function draw(row, edit = null) {
  const el = h("span", { class: "nrow" }), here = edit?.path && samePath(edit.here, edit.path);
  const caret = () => h("i", { class: "caret" });
  row.forEach((item, i) => {
    if (here && edit.at === i) el.append(caret());
    const inside = (box) => draw(item.a[box], edit && { ...edit, here: [...edit.here, [i, box]] }), part = typeof item === "object" ? template(item.t, inside) : key(item, row[i - 1], i);
    if (edit) part.addEventListener("pointerdown", (e) => { const b = part.getBoundingClientRect(); edit.place(edit.here, e.clientX > b.left + b.width / 2 ? i + 1 : i)(e); });
    el.append(part);
  });
  if (here && edit.at === row.length) el.append(caret());
  if (!row.length) { el.classList.add("nempty"); if (edit && edit.here.length) el.addEventListener("pointerdown", (e) => edit.place(edit.here, 0)(e)); }
  return el;
}

function key(k, before) {
  const look = LOOK[k] ?? k;
  if (Array.isArray(look)) return h("span", { class: "nk nword" }, look[0], look[1] && h("sup", {}, look[1]), "(");
  if (k.startsWith("eng:")) return h("span", { class: "nk nword" }, k.slice(4));
  const sign = /^(\+|\u00d7|\u00f7|\u00f7R|\u2022|\u2220|=|\u2260|<|>|\u2264|\u2265)$/.test(k) || (k === "-" && before !== undefined && !/^([+\-\u00d7\u00f7(,]|.*\()$/.test(before)), italic = /^[A-Fxyzei]$|^stat:|^Vct/.test(k);
  return h("span", { class: `nk${sign ? " nsign" : italic ? " nvar" : /[a-z]{2}/i.test(look) ? " nword" : ""}` }, look);
}

const svg = (path) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path"); s.setAttribute("viewBox", "0 0 10 20"); s.setAttribute("preserveAspectRatio", "none"); p.setAttribute("d", path); p.setAttribute("vector-effect", "non-scaling-stroke"); s.append(p); return s; };
function template(t, inside) {
  const box = (cls, ...parts) => h("span", { class: `nt ${cls}` }, ...parts);
  switch (t) {
    case "frac": return box("nfrac", inside(0), inside(1));
    case "mixed": return box("nmixed", inside(0), h("span", { class: "nt nfrac" }, inside(1), inside(2)));
    case "sqrt": return box("nroot", svg("M0 12L2 11L5 19.500L9.800 0.700"), h("span", { class: "nunder" }, inside(0)));
    case "root": return box("nroot", h("span", { class: "nindex" }, inside(0)), svg("M0 12L2 11L5 19.500L9.800 0.700"), h("span", { class: "nunder" }, inside(1)));
    case "pow": return box("npow", inside(0));
    case "e10": return box("ne10", h("span", { class: "nk" }, "\u00d710"), h("span", { class: "nt npow" }, inside(0)));
    case "abs": return box("nabs", inside(0));
    case "rec": return box("nover", inside(0));
    case "logb": return box("nlog", h("span", { class: "nk nword" }, "log"), h("span", { class: "nt nsub" }, inside(0)), h("span", { class: "nk" }, "("), inside(1), h("span", { class: "nk" }, ")"));
    case "sum": case "prod": return box("nbig", h("span", { class: "nt nstack" }, inside(2), h("span", { class: "nsymbol" }, t === "sum" ? "\u03a3" : "\u03a0"), h("span", { class: "nfrom" }, "x=", inside(1))), h("span", { class: "nk" }, "("), inside(0), h("span", { class: "nk" }, ")"));
    case "int": return box("nbig", h("span", { class: "nsymbol nint" }, "\u222b"), h("span", { class: "nt nlimits" }, inside(2), inside(1)), inside(0), h("span", { class: "nk nvar" }, "dx"));
    default: return box("nbig", h("span", { class: "nt nfrac" }, h("span", { class: "nrow" }, "d"), h("span", { class: "nrow" }, "dx")), h("span", { class: "nk" }, "("), inside(0), h("span", { class: "nk" }, ")|x="), inside(1));
  }
}

/** The line as plain text, for copying and for the page: "sin(30) + 1/2" */
export function textOf(row) {
  const wrap = (r) => { const t = textOf(r); return r.length === 1 || /^[\w.\u03c0]+$/.test(t) ? t : `(${t})`; };
  return row.map((k) => {
    if (typeof k === "string") { const look = LOOK[k] ?? k; return Array.isArray(look) ? `${look[0]}${look[1] ? "\u207b\u00b9" : ""}(` : k.startsWith("eng:") ? k.slice(4) : { nPr: "P", nCr: "C" }[k] ?? (["+", "-", "\u00d7", "\u00f7"].includes(k) ? ` ${look} ` : look); }
    const [a, b, c] = k.a;
    return { frac: () => `${wrap(a)}/${wrap(b)}`, mixed: () => `${textOf(a)} ${wrap(b)}/${wrap(c)}`, sqrt: () => `\u221a${wrap(a)}`, root: () => `root(${textOf(a)}, ${textOf(b)})`, pow: () => `^${wrap(a)}`, e10: () => `\u00d710^${wrap(a)}`, abs: () => `|${textOf(a)}|`, rec: () => `(${textOf(a)})`, logb: () => `log_${wrap(a)}(${textOf(b)})`, sum: () => `\u03a3(${textOf(a)}, x=${textOf(b)}..${textOf(c)})`, prod: () => `\u03a0(${textOf(a)}, x=${textOf(b)}..${textOf(c)})`, int: () => `\u222b(${textOf(a)}, ${textOf(b)}..${textOf(c)})`, diff: () => `d/dx(${textOf(a)})|x=${textOf(b)}` }[k.t]();
  }).join("").replace(/^ \u2212 /, "\u2212").replace(/\( \u2212 /g, "(\u2212");
}
