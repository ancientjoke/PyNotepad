// How results are written on the calculator: exact with fractions and roots, as decimal numbers,
// in prime factors, degrees ... Values are kept as text, because exact numbers can be long.
import * as X from "./exact.js";
import { draw } from "./natural.js";
import { digitsOf, engineering, factors, num, recurring, sexagesimal } from "./scientific.js";
import { h } from "./ui.js";

export const pack = (a) => (a.truth !== undefined ? { truth: a.truth } : a.v ? { v: a.v } : { re: a.re, im: a.im || undefined, x: a.x ? [a.x.p, ...[...a.x.t].map(([r, q]) => `${r} ${q.n} ${q.d}`)] : undefined, rest: a.rest, pair: a.pair && [a.pair[0], a.pair[1], pack(a.pair[2]), pack(a.pair[3])] });
export const unpack = (a) => (a.truth !== undefined ? { truth: a.truth, re: Number(a.truth), im: 0, x: X.whole(Number(a.truth)) } : a.v ? { v: a.v } : { re: a.re, im: a.im || 0, x: a.x ? { p: a.x[0], t: new Map(a.x.slice(1).map((s) => { const [r, n, d] = s.split(" ").map(BigInt); return [r, { n, d }]; })) } : null, rest: a.rest, pair: a.pair && [a.pair[0], a.pair[1], unpack(a.pair[2]), unpack(a.pair[3])] });


/** `state` holds the settings of the calculator. */
export function answers(state) {
  const plain = (text) => h("span", { class: "nk" }, text);
  const decimalPart = (v) => { const [m, e] = digitsOf(v, state.number), text = m.replace("-", "\u2212").replace(/^(\u2212?\d+)(.*)$/, (_, a, b) => (state.separator ? a.replace(/(\d)(?=(\d{3})+$)/g, "$1\u2009") : a) + (state.comma ? b.replace(".", ",") : b)); return h("span", { class: "nrow" }, plain(text), e !== null && h("span", { class: "nt ne10" }, plain("\u00d710"), h("span", { class: "nt npow" }, plain(String(e).replace("-", "\u2212"))))); };
  const exactPart = (x, mixed) => {
    const w = X.written(x);
    if (!w) return null;
    const { terms, below, pi } = w, minus = terms.length === 1 && terms[0][0] < 0n, rootOf = (r) => draw([{ t: "sqrt", a: [String(r).split("")] }]), row = h("span", { class: "nrow" });
    if (minus) row.append(plain("\u2212"));
    const c0 = terms[0][0] < 0n ? -terms[0][0] : terms[0][0];
    if (mixed && terms.length === 1 && terms[0][1] === 1n && !pi && below > 1n && c0 > below) { row.append(h("span", { class: "nt nmixed" }, plain(String(c0 / below)), h("span", { class: "nt nfrac" }, h("span", { class: "nrow" }, String(c0 % below)), h("span", { class: "nrow" }, String(below))))); return row; }
    const top = h("span", { class: "nrow" });
    terms.forEach(([c, r], i) => { const a = c < 0n ? -c : c; if (i) top.append(h("span", { class: "nk nsign" }, c < 0n ? "\u2212" : "+")); else if (c < 0n && !minus) top.append(plain("\u2212")); if (a !== 1n || (r === 1n && !pi) || (r === 1n && terms.length > 1)) top.append(plain(String(a))); if (r !== 1n) top.append(rootOf(r)); });
    if (pi) { if (terms.length > 1) { top.prepend(plain("(")); top.append(plain(")")); } top.append(plain("\u03c0")); }
    row.append(below === 1n ? top : h("span", { class: "nt nfrac" }, top, h("span", { class: "nrow" }, String(below))));
    return row;
  };
  const simplest = (v) => { const roots = v.x && (v.x.p !== 0 || [...v.x.t.keys()].some((r) => r !== 1n)); return (state.output === "exact" && !(state.input === "line" && roots) && exactPart(v.x, state.mixed)) || decimalPart(v.re); };
  /** `how`: standard, decimal, prime, improper, mixed, recurring, eng, sexa, rect, polar */
  const result = (v, how = "standard", shift = 0) => {
    if (v.truth !== undefined) return plain(v.truth ? "True" : "False");
    if (v.v) return h("span", { class: "nrow" }, plain("["), ...v.v.flatMap((c, i) => [i ? plain("\u2002") : "", decimalPart(c)]), plain("]"));
    if (v.pair) return h("span", { class: "nrow" }, plain(`${v.pair[0]} = `), result(v.pair[2], how), plain(`, ${v.pair[1]} = `), result(v.pair[3], how));
    if (v.rest !== undefined) return h("span", { class: "nrow" }, simplest(v), plain(` , R = ${v.rest}`));
    const zero = Math.abs(v.im) < 1e-13 * Math.max(1, Math.abs(v.re)), decimal = how === "decimal";
    if (!zero) {
      const part = (p) => { const f = !decimal && state.output === "exact" && near(p); return (f && exactPart(f, false)) || decimalPart(p); };
      if (how === "polar" || (how === "standard" && state.polar)) return h("span", { class: "nrow" }, part(Math.hypot(v.re, v.im)), h("span", { class: "nk nsign" }, "\u2220"), part((Math.atan2(v.im, v.re) * { D: 180, R: Math.PI, G: 200 }[state.unit]) / Math.PI));
      const some = Math.abs(v.re) > 1e-13 * Math.abs(v.im), im = Math.abs(v.im), one = Math.abs(im - 1) < 1e-13;
      return h("span", { class: "nrow" }, some && part(v.re), some ? h("span", { class: "nk nsign" }, v.im < 0 ? "\u2212" : "+") : v.im < 0 && plain("\u2212"), !one && part(im), h("span", { class: "nk nvar" }, "i"));
    }
    if (decimal) return decimalPart(v.re);
    if (how === "exact") return exactPart(v.x, state.mixed) || decimalPart(v.re);
    if (how === "improper" || how === "mixed") return exactPart(v.x, how === "mixed") || decimalPart(v.re);
    if (how === "prime") { const f = factors(Math.round(Math.abs(v.re)) === Math.abs(v.re) ? Math.abs(v.re) : 0.5); return f ? h("span", { class: "nrow" }, v.re < 0 && plain("\u2212"), ...f.flatMap(([p, n], i) => [i ? h("span", { class: "nk nsign" }, "\u00d7") : "", plain(String(p)), n > 1 && h("span", { class: "nt npow" }, plain(String(n)))])) : simplest(v); }
    if (how === "recurring") { const r = recurring(v.x); return r && r.period.length < 40 ? h("span", { class: "nrow" }, plain(r.head.replace("-", "\u2212")), h("span", { class: "nk nover" }, r.period)) : decimalPart(v.re); }
    if (how === "eng") { const [m, e] = engineering(v.re, shift); return state.symbols && { 18: "E", 15: "P", 12: "T", 9: "G", 6: "M", 3: "k", 0: "", "-3": "m", "-6": "\u03bc", "-9": "n", "-12": "p", "-15": "f" }[e] !== undefined ? h("span", { class: "nrow" }, plain(`${m}${{ 18: "E", 15: "P", 12: "T", 9: "G", 6: "M", 3: "k", 0: "", "-3": "m", "-6": "\u03bc", "-9": "n", "-12": "p", "-15": "f" }[e]}`)) : h("span", { class: "nrow" }, plain(m), h("span", { class: "nt ne10" }, plain("\u00d710"), h("span", { class: "nt npow" }, plain(String(e).replace("-", "\u2212"))))); }
    if (how === "sexa") { const s = sexagesimal(v.re); return s ? plain(`${s.minus ? "\u2212" : ""}${s.d}\u00b0${s.m}\u2032${s.s}\u2033`) : decimalPart(v.re); }
    if (state.symbols && state.output !== "exact") return result(v, "eng");
    return simplest(v);
  };
  /** Parts of complex numbers become exact again if they are simple. */
  const near = (p) => { for (const d of [1, 2, 3, 4, 5, 6, 8, 10, 12]) { const n = Math.round(p * d); if (Math.abs(p * d - n) < 1e-12 * Math.max(1, Math.abs(n)) && Math.abs(n) < 1e9) return X.ratio(n, d); } const q = Math.round(p * p * 144); return q > 0 && q < 1e6 && Math.abs(p * p * 144 - q) < 1e-10 * q ? X.mul(X.ratio(p < 0 ? -1 : 1, 12), X.root(X.whole(q))) : null; };
  const formats = (v) => [["standard", "Standard"], ["decimal", "Decimal"], ...(v.v || v.pair || v.truth !== undefined ? [] : [...(v.im ? [["rect", "Rectangular Coord"], ["polar", "Polar Coord"]] : [["prime", "Prime Factor"], ["recurring", "Recurring Decimal"], ["improper", "Improper Fraction"], ["mixed", "Mixed Number"], ["eng", "ENG Notation"], ["sexa", "Sexagesimal"]])])];

  const rowOf = (v) => { const w = !v.im && v.x && X.written(v.x); if (!w) { const digits = (n) => { const [m, e] = digitsOf(n); return [...m.split(""), ...(e === null ? [] : [{ t: "e10", a: [String(e).split("")] }])]; }; return v.im ? [...digits(v.re), ...(v.im < 0 ? [] : ["+"]), ...digits(v.im), "i"] : digits(v.re); } const top = w.terms.flatMap(([c, r], i) => [...(i && c > 0n ? ["+"] : []), ...String(c).split(""), ...(r === 1n ? [] : [{ t: "sqrt", a: [String(r).split("")] }])]), all = [...(w.pi && w.terms.length > 1 ? ["(", ...top, ")"] : top), ...(w.pi ? ["\u03c0"] : [])]; return w.below === 1n ? all : [{ t: "frac", a: [all, String(w.below).split("")] }]; };
  const textual = (v, e) => { const w = !v.v && !v.im && v.x && e.how !== "decimal" && state.output === "exact" && X.written(v.x); if (!w) return v.v ? `[${v.v.map((c) => digitsOf(c, state.number)[0]).join(", ")}]` : result(v, "decimal").textContent; const top = w.terms.map(([c, r], i) => { const a = c < 0n ? -c : c; return `${c < 0n ? (i ? " \u2212 " : "\u2212") : i ? " + " : ""}${a === 1n && (r !== 1n || w.pi) ? "" : a}${r === 1n ? "" : `\u221a${r}`}`; }).join(""); return `${w.terms.length > 1 && (w.below > 1n || w.pi) ? `(${top})` : top}${w.pi ? "\u03c0" : ""}${w.below > 1n ? `/${w.below}` : ""}`; };
  return { decimalPart, formats, plain, result, rowOf, simplest, textual };
}
