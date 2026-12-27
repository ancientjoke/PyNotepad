// What the exercises are written with: numbers with units in LaTeX, signs, random choices.

import { nice } from "../netlist.js";

export const t = String.raw, x = (tex) => ({ tex });
export const TEX_UNITS = { "\u03a9": "\\Omega", "\u00b5": "\\mu ", "\u00b0": "^\\circ" };
export const u = (unit) => (unit ? `\\,\\mathrm{${unit.replace(/[\u03a9\u00b5]/g, (c) => TEX_UNITS[c])}}` : "");
/** 0.0047, "A" -> 4.7 mA in LaTeX */
export const q = (v, unit) => { const [n, tail = ""] = nice(v, unit).split(" "); return `${n}${u(tail)}`; };
export const r = (v, digits = 4) => String(Number(v.toPrecision(digits)));
export const sign = (v) => (v < 0 ? "-" : "+");
export const signed = (v) => `${sign(v)} ${Math.abs(v)}`;
export const kit = (random) => ({ pick: (list) => list[Math.floor(random() * list.length)], int: (a, b) => a + Math.floor(random() * (b - a + 1)), not0(a, b) { for (;;) { const v = this.int(a, b); if (v) return v; } } });
export const term = (c, name, first = false) => (c === 0 ? "" : `${first ? (c < 0 ? "-" : "") : `${sign(c)} `}${Math.abs(c) === 1 && name ? "" : Math.abs(c)}${name} `);
export const EPS = 8.854e-12, MU = 4e-7 * Math.PI, bin = (n, w) => n.toString(2).padStart(w, "0"), groups = (b) => b.replace(/(.{4})(?=.)/g, "$1 "), hex = (n, w = 2) => `0x${n.toString(16).toUpperCase().padStart(w, "0")}`;

export function frac(a, b) {
  const g = (m, n) => (n ? g(n, m % n) : Math.abs(m)), d = g(a, b);
  return b / d === 1 ? String(a / d) : t`\frac{${a / d}}{${b / d}}`;
}
