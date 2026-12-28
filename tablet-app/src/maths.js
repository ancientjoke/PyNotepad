// Typesets formulas written in LaTeX. This is a file of its own that is loaded when a formula is
// needed for the first time. The result is an outline, so formulas are drawn like every other figure.

import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "mathjax-full/js/input/tex/cancel/CancelConfiguration.js";
import "mathjax-full/js/input/tex/configmacros/ConfigMacrosConfiguration.js";
import "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const paper = mathjax.document("", {
  InputJax: new TeX({ packages: ["base", "ams", "boldsymbol", "cancel", "newcommand", "configmacros"], macros: { R: "\\mathbb{R}", v: ["\\mathbf{#1}", 1], unit: ["\\,\\mathrm{#1}", 1], dd: "\\,\\mathrm{d}", ddx: ["\\frac{\\mathrm{d}#1}{\\mathrm{d}#2}", 2], pd: ["\\frac{\\partial #1}{\\partial #2}", 2] } }),
  OutputJax: new SVG({ fontCache: "none" }),
});

const short = (v) => String(Math.round(v * 100) / 100);

/** Glyphs of MathJax know M, L, H, V, Q, T, C and Z, all with absolute numbers. */
function glyph(d, at) {
  let out = "", x = 0, y = 0, cx = 0, cy = 0;
  const p = (a, b) => at(a, b).map(short).join(" ");
  for (const [, c, rest] of d.matchAll(/([MLHVQTCZ])([^MLHVQTCZ]*)/g)) {
    const v = (rest.match(/-?[\d.]+/g) || []).map(Number);
    if (c === "Z") { out += "Z"; continue; }
    const size = { H: 1, V: 1, Q: 4, C: 6 }[c] || 2;
    for (let i = 0; i + size <= v.length; i += size) {
      const n = v.slice(i, i + size);
      if (c === "H") [x, cx, cy] = [n[0], n[0], y];
      else if (c === "V") [y, cx, cy] = [n[0], x, n[0]];
      else if (c === "T") { [cx, cy] = [2 * x - cx, 2 * y - cy]; [x, y] = n; out += `Q${p(cx, cy)} ${p(x, y)}`; continue; }
      else if (c === "Q") { [cx, cy, x, y] = n; out += `Q${p(cx, cy)} ${p(x, y)}`; continue; }
      else if (c === "C") { out += `C${p(n[0], n[1])} ${p(n[2], n[3])} ${p(n[4], n[5])}`; [cx, cy, x, y] = n.slice(2); continue; }
      else [x, y, cx, cy] = [n[0], n[1], n[0], n[1]];
      out += `${c === "M" ? "M" : "L"}${p(x, y)}`;
    }
  }
  return out;
}

const times = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
function transform(text = "") {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, name, values] of text.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = values.split(/[\s,]+/).map(Number);
    if (name === "translate") m = times(m, [1, 0, 0, 1, v[0], v[1] || 0]);
    else if (name === "scale") m = times(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (name === "matrix") m = times(m, v);
    else if (name === "rotate") { const a = (v[0] * Math.PI) / 180, [s, c] = [Math.sin(a), Math.cos(a)]; m = times(m, [c, s, -s, c, 0, 0]); }
  }
  return m;
}

const done = new Map();
/**
 * { w, h, d, up, words } in the size of a text with 16 units: `d` is the outline, `up` how far the
 * formula reaches above its line, and `words` are letters that the font of formulas does not have.
 * Throws an error that says what is wrong with the formula.
 */
export function typeset(tex, display = true) {
  const key = `${display ? "D" : "T"}${tex}`;
  if (done.has(key)) return done.get(key);
  const root = adaptor.firstChild(paper.convert(tex, { display, em: 16, ex: 7, containerWidth: 1e5 }));
  const [bx, by, bw, bh] = adaptor.getAttribute(root, "viewBox").split(" ").map(Number), k = 16 / 1000, words = [];
  let d = "", wrong = null;
  const walk = (node, m, frame = null) => {
    const kind = adaptor.kind(node);
    if (kind === "#text") return;
    if (adaptor.getAttribute(node, "data-mjx-error")) wrong = adaptor.getAttribute(node, "data-mjx-error");
    const own = transform(adaptor.getAttribute(node, "transform") || "");
    let here = times(m, own), inner = frame && { box: frame.box, m: times(frame.m, own) };
    const number = (name) => Number(adaptor.getAttribute(node, name)) || 0;
    const at = (x, y) => {
      if (inner) {
        const [a, , , e, f, g] = inner.m, [l, t, w, h] = inner.box, u = Math.min(Math.max(a * x + f, l), l + w), v = Math.min(Math.max(e * y + g, t), t + h);
        [x, y] = [(u - f) / a, (v - g) / e];
      }
      return [(here[0] * x + here[2] * y + here[4] - bx) * k, (here[1] * x + here[3] * y + here[5] - by) * k];
    };
    if (kind === "path") d += glyph(adaptor.getAttribute(node, "d") || "", at);
    else if (kind === "rect" && number("width") && number("height") && adaptor.getAttribute(node, "fill") !== "none") {
      const [x, y, w, h] = ["x", "y", "width", "height"].map(number);
      d += `M${at(x, y).map(short).join(" ")}L${at(x + w, y).map(short).join(" ")}L${at(x + w, y + h).map(short).join(" ")}L${at(x, y + h).map(short).join(" ")}Z`;
    } else if (kind === "rect" && number("width") && number("height")) {
      // A frame (\\boxed): its four sides
      const [x, y, w, h] = ["x", "y", "width", "height"].map(number), s = 28, side = (l, t, r, b) => { d += `M${at(l, t).map(short).join(" ")}L${at(r, t).map(short).join(" ")}L${at(r, b).map(short).join(" ")}L${at(l, b).map(short).join(" ")}Z`; };
      side(x - s, y - s, x + w + s, y + s); side(x - s, y + h - s, x + w + s, y + h + s); side(x - s, y - s, x + s, y + h + s); side(x + w - s, y - s, x + w + s, y + h + s);
    } else if (kind === "line") {
      const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map(number), long = Math.hypot(x2 - x1, y2 - y1) || 1, [nx, ny] = [((y1 - y2) / long) * 30, ((x2 - x1) / long) * 30];
      d += `M${at(x1 + nx, y1 + ny).map(short).join(" ")}L${at(x2 + nx, y2 + ny).map(short).join(" ")}L${at(x2 - nx, y2 - ny).map(short).join(" ")}L${at(x1 - nx, y1 - ny).map(short).join(" ")}Z`;
    } else if (kind === "text") { words.push([adaptor.textContent(node), ...at(0, 0).map((v) => Math.round(v * 100) / 100), 14, "left"]); return; }
    // Parts that are stretched lie in a frame of their own, which cuts off what is too long
    if (kind === "svg" && node !== root) {
      const [vx, vy, vw, vh] = (adaptor.getAttribute(node, "viewBox") || "0 0 1 1").split(" ").map(Number);
      here = times(here, times([1, 0, 0, 1, number("x"), number("y")], times([number("width") / vw, 0, 0, number("height") / vh, 0, 0], [1, 0, 0, 1, -vx, -vy])));
      inner = { box: [vx, vy, vw, vh], m: [1, 0, 0, 1, 0, 0] };
    }
    for (const child of adaptor.childNodes(node)) walk(child, here, inner);
  };
  walk(root, [1, 0, 0, 1, 0, 0]);
  if (wrong) throw new Error(wrong);
  const made = { w: Math.round(bw * k * 100) / 100, h: Math.round(bh * k * 100) / 100, up: Math.round(-by * k * 100) / 100, d, words };
  if (done.size > 600) done.clear();
  done.set(key, made);
  return made;
}
