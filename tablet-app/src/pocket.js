// The scientific calculator as one holds it: home screen with apps, natural display, keys with a
// second function, catalog, settings and the ways in which a result can be shown.
import * as X from "./exact.js";
import { draw, Line, textOf } from "./natural.js";
import { digitsOf, DISTRIBUTIONS, engineering, evaluate, factors, num, oneVariable, parse, recurring, regression, REGRESSIONS, rounded, sexagesimal, twoVariable, typed, VARIABLES } from "./scientific.js";
import { settings } from "./settings.js";
import { copyText } from "./shell.js";
import { icon } from "./icons.js";
import { button, h, iconButton, menu, popover, segments, toast } from "./ui.js";

const T = (t) => ({ t });
/** Keys: [what is written on it, what it types, second function, what that types, class]. */
const KEYS = [
  [["x", "x", "=", null], [[T("frac")], T("frac"), [T("mixed")], T("mixed")], [[T("sqrt")], T("sqrt"), [T("root")], T("root")], [["x", T("pow")], T("pow"), ["x", "\u207b\u00b9"], "\u207b\u00b9"], [["x", "\u00b2"], "\u00b2", ["x", "\u00b3"], "\u00b3"], [["e", T("pow")], ["e", T("pow")], "ln", "ln("]],
  [["sin", "sin(", ["asin("], "asin("], ["cos", "cos(", ["acos("], "acos("], ["tan", "tan(", ["atan("], "atan("], ["log", "log(", [T("logb")], T("logb")], ["(", "(", "Abs", T("abs")], [")", ")", ",", ","]],
  [["7", "7", "\u03c0", "\u03c0"], ["8", "8", "e", "e"], ["9", "9", "i", "i"], ["\u00b0 \u2032 \u2033", "\u00b0", "\u2220", "\u2220"], ["\u232b", "erase", "", null, "soft"], ["AC", "clear", "", null, "soft"]],
  [["4", "4", "A", "A"], ["5", "5", "B", "B"], ["6", "6", "C", "C"], ["\u00d7", "\u00d7", "nPr", "nPr"], ["\u00f7", "\u00f7", "nCr", "nCr"], ["%", "%", "!", "!"]],
  [["1", "1", "D", "D"], ["2", "2", "E", "E"], ["3", "3", "F", "F"], ["+", "+", "Pol", "Pol("], ["\u2212", "-", "Rec", "Rec("], ["Ans", "Ans", "PreAns", "PreAns"]],
  [["0", "0", "y", "y"], [".", ".", "z", "z"], [["\u00d7", "1", "0", T("pow")], T("e10"), "Ran#", "Ran#"], ["FORMAT", "format", "\u2248", "decimal", "word"], ["EXE", "enter", "", null, "main wide"]],
];

/** The catalog: groups with [name, what it types]. */
const CATALOG = {
  "Function Analysis": [["Summation (\u03a3)", T("sum")], ["Product (\u03a0)", T("prod")], ["Derivative (d/dx)", T("diff")], ["Integral (\u222b)", T("int")], ["Remainder (\u00f7R)", "\u00f7R"], ["Logarithm (logab)", T("logb")], ["Logarithm (log)", "log("], ["Natural logarithm (ln)", "ln("]],
  Probability: [["%", "%"], ["Factorial (!)", "!"], ["Permutation (P)", "nPr"], ["Combination (C)", "nCr"], ["Random number (Ran#)", "Ran#"], ["Random integer (RanInt#)", "RanInt("]],
  "Numeric Calc": [["Absolute value", T("abs")], ["Greatest common divisor", "GCD("], ["Least common multiple", "LCM("], ["Integer part (Int)", "Int("], ["Largest integer (Intg)", "Intg("], ["Round off (Rnd)", "Rnd("], ["Recurring, mixed fraction", T("mixed")]],
  "Angle/Coord/Sexa": [["Degrees \u00b0", "\u00ba"], ["Radians \u02b3", "\u02b3"], ["Gradians \u1d4d", "\u1d4d"], ["Rectangular to polar (Pol)", "Pol("], ["Polar to rectangular (Rec)", "Rec("], ["Degrees, minutes, seconds", "\u00b0"]],
  "Hyperbolic/Trig": ["sinh(", "cosh(", "tanh(", "asinh(", "acosh(", "atanh(", "sin(", "cos(", "tan(", "asin(", "acos(", "atan("].map((k) => [[k], k]),
  "Engineer Symbol": [["milli (m)", "eng:m"], ["micro (\u03bc)", "eng:\u03bc"], ["nano (n)", "eng:n"], ["pico (p)", "eng:p"], ["femto (f)", "eng:f"], ["kilo (k)", "eng:k"], ["mega (M)", "eng:M"], ["giga (G)", "eng:G"], ["tera (T)", "eng:T"], ["peta (P)", "eng:P"], ["exa (E)", "eng:E"]],
  Complex: [["Imaginary unit (i)", "i"], ["Polar form (\u2220)", "\u2220"], ["Argument (Arg)", "Arg("], ["Conjugate (Conjg)", "Conjg("], ["Real part (ReP)", "ReP("], ["Imaginary part (ImP)", "ImP("]],
  Vector: [["VctA", "VctA"], ["VctB", "VctB"], ["VctC", "VctC"], ["VctD", "VctD"], ["Last vector (VctAns)", "VctAns"], ["Dot product (\u00b7)", "\u2022"], ["Cross product (\u00d7)", "\u00d7"], ["Angle", "Angle("], ["Unit vector (UnitV)", "UnitV("], ["Length (Abs)", "Abs("]],
  Statistics: [["mean", "stat:mean"], ["", "stat:sum"], ["", "stat:sum2"], ["", "stat:sd"], ["", "stat:ssd"], ["", "stat:var"], ["", "stat:svar"], ["", "stat:n"], ["", "stat:min"], ["", "stat:q1"], ["", "stat:med"], ["", "stat:q3"], ["", "stat:max"], ["", "stat:ymean"], ["", "stat:ysum"], ["", "stat:ysum2"], ["", "stat:ysd"], ["", "stat:yssd"], ["", "stat:xy"], ["", "stat:x3"], ["", "stat:x2y"], ["", "stat:x4"], ["", "stat:a"], ["", "stat:b"], ["", "stat:c"], ["", "stat:r"], ["Estimated x (x\u0302)", "x\u0302"], ["Estimated y (y\u0302)", "y\u0302"], ["Normal: left of t (P)", "P("], ["Normal: from 0 to t (Q)", "Q("], ["Normal: right of t (R)", "R("], ["Standardised value (\u25b8t)", "\u25b8t"]].map(([n, k]) => [n && n !== "mean" ? n : [k], k]),
  "Variables and Functions": [...VARIABLES.map((v) => [v, v]), ["f(x)", "f("], ["g(x)", "g("], ["Ans", "Ans"], ["PreAns", "PreAns"], ["\u03c0", "\u03c0"], ["e", "e"], [",", ","]],
};
const BELONGS = { Complex: ["complex"], Vector: ["vector"], Statistics: ["stat"] };
const APPS = [["calc", "Calculate", "\u00d7\u00f7"], ["stat", "Statistics", "x\u0304"], ["dist", "Distribution", "P(x)"], ["table", "Table", "f(x)"], ["complex", "Complex", "i"], ["vector", "Vector", "\u2192"], ["circuit", "Engineering", "R\u2225R"], ["bits", "Bits", "0x"]];

// Values are kept as text: exact numbers have parts of any size
const pack = (a) => (a.v ? { v: a.v } : { re: a.re, im: a.im || undefined, x: a.x ? [a.x.p, ...[...a.x.t].map(([r, q]) => `${r} ${q.n} ${q.d}`)] : undefined, rest: a.rest, pair: a.pair && [a.pair[0], a.pair[1], pack(a.pair[2]), pack(a.pair[3])] });
const unpack = (a) => (a.v ? { v: a.v } : { re: a.re, im: a.im || 0, x: a.x ? { p: a.x[0], t: new Map(a.x.slice(1).map((s) => { const [r, n, d] = s.split(" ").map(BigInt); return [r, { n, d }]; })) } : null, rest: a.rest, pair: a.pair && [a.pair[0], a.pair[1], unpack(a.pair[2]), unpack(a.pair[3])] });

/** `insert(text)` puts text on the page, `others` are screens of other calculators: (body, home) => ... */
export function pocket(insert, others) {
  return (body) => {
    const state = { app: "calc", unit: "D", number: { kind: "Norm1" }, output: "exact", history: [], vars: {}, f: [], g: [], vectors: {}, stat: { two: false, kind: "line", freq: false, rows: [["", "", "1"], ["", "", "1"], ["", "", "1"]] }, table: { from: "1", to: "5", step: "1" }, dist: { name: "Binomial PD", values: {} }, ...settings.scientific };
    const keep = (values = {}) => { Object.assign(state, values); settings.scientific = { ...state }; };
    let second = false, line = new Line(state.line || []), past = null, left = null, target = null;
    const complex = () => state.app === "complex";

    // Values -----------------------------------------------------------------------------------
    const lists = () => { const rows = state.stat.rows.map((r) => r.map((c) => { try { return c === "" ? NaN : evaluate(parse(typed(c)), { unit: state.unit, vars: {} }).re; } catch { return NaN; } })).filter((r) => Number.isFinite(r[0]) && (!state.stat.two || Number.isFinite(r[1])) && (!state.stat.freq || r[2] >= 0)); return { xs: rows.map((r) => r[0]), ys: rows.map((r) => r[1]), freq: state.stat.freq ? rows.map((r) => r[2]) : null }; };
    const statistic = (name, value) => {
      const { xs, ys, freq } = lists();
      if (!xs.length) return undefined;
      const one = oneVariable(xs, freq);
      if (name === "\u25b8t") return (value - one.mean) / one.sd;
      if (!state.stat.two) return one[name];
      const two = twoVariable(xs, ys, freq), r = () => regression(state.stat.kind, xs, ys, freq);
      if (name === "x\u0302") return [r()?.x(value)].flat()[0];
      if (name === "y\u0302") return r()?.y(value);
      if (["a", "b", "c", "r"].includes(name)) return r()?.[name];
      return two[name] ?? (name[0] === "y" ? two.y[name.slice(1)] : two.x[name]);
    };
    const env = () => ({ unit: state.unit, complex: complex(), vars: Object.fromEntries(Object.entries(state.vars).map(([k, v]) => [k, unpack(v)])), ans: state.ans && !state.ans.v ? unpack(state.ans) : undefined, preAns: state.preAns && unpack(state.preAns), f: state.f, g: state.g, vectors: { ...Object.fromEntries(Object.entries(state.vectors).map(([k, v]) => [k, { v }])), ...(state.vctAns ? { VctAns: { v: state.vctAns } } : {}) }, stat: statistic, round: (v) => rounded(v, state.number) });
    const work = (row) => evaluate(parse(row), env());

    // How results look ---------------------------------------------------------------------------
    const plain = (text) => h("span", { class: "nk" }, text);
    const decimalPart = (v) => { const [m, e] = digitsOf(v, state.number), text = m.replace("-", "\u2212").replace(/^(\u2212?\d+)(.*)$/, (_, a, b) => (state.separator ? a.replace(/(\d)(?=(\d{3})+$)/g, "$1 ") : a) + b); return h("span", { class: "nrow" }, plain(text), e !== null && h("span", { class: "nt ne10" }, plain("\u00d710"), h("span", { class: "nt npow" }, plain(String(e).replace("-", "\u2212"))))); };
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
    const simplest = (v) => (state.output === "exact" && exactPart(v.x, state.mixed)) || decimalPart(v.re);
    /** `how`: standard, decimal, prime, improper, mixed, recurring, eng, sexa, rect, polar */
    const result = (v, how = "standard", shift = 0) => {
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
    const formats = (v) => [["standard", "Standard"], ["decimal", "Decimal"], ...(v.v || v.pair ? [] : [...(v.im ? [["rect", "Rectangular Coord"], ["polar", "Polar Coord"]] : [["prime", "Prime Factor"], ["recurring", "Recurring Decimal"], ["improper", "Improper Fraction"], ["mixed", "Mixed Fraction"], ["eng", "ENG Notation"], ["sexa", "Sexagesimal"]])])];

    // Keys ------------------------------------------------------------------------------------------
    const label = (what) => (Array.isArray(what) ? draw(what.map((k) => (k.t ? { t: k.t, a: { mixed: [["\u25aa"], ["\u25aa"], ["\u25aa"]], frac: [["\u25aa"], ["\u25aa"]], root: [["\u25aa"], ["\u25aa"]], logb: [["\u25aa"], ["\u25aa"]] }[k.t] || [["\u25aa"]] } : k))) : what);
    const pad = (press) => {
      const keys = h("div", { class: "pocket-keys" });
      const fill = () => keys.replaceChildren(...KEYS.flat().map(([top, does, above, also, cls = ""]) => {
        const use = second && also ? also : does, digit = /^[\d.]$/.test(does);
        return button([h("small", { "aria-hidden": "true" }, label(above || "")), h("span", {}, label(top))], () => { const wasSecond = second; second = false; if (wasSecond) { keys.classList.remove("second"); fill(); shift?.classList.remove("on"); } press(use); }, { class: `${digit ? "number" : ""} ${cls}`, "aria-label": nameOf(use) });
      }));
      fill();
      keys.fill = fill;
      return keys;
    };
    let shift = null;
    const nameOf = (k) => (Array.isArray(k) ? "e^" : typeof k === "object" ? { frac: "Fraction", mixed: "Mixed Fraction", sqrt: "Square Root", root: "Root", pow: "Power", e10: "Times 10 to the Power", abs: "Absolute Value", logb: "Logarithm with Base" }[k.t] : { enter: "EXE", clear: "AC", erase: "Delete", format: "FORMAT", decimal: "Decimal", "\u207b\u00b9": "Reciprocal", "\u00b2": "Squared", "\u00b3": "Cubed", "\u00b0": "Degrees Minutes Seconds", "-": "Minus" }[k] || k);
    const functionBar = (press, keys) => {
      shift = button("SHIFT", () => { second = !second; shift.classList.toggle("on", second); keys.classList.toggle("second", second); keys.fill(); }, { class: second ? "on" : "", "aria-pressed": String(second) });
      return h("div", { class: "pocket-bar" }, shift, button("VARIABLE", (e) => variables(e.currentTarget, press)), button("f(x)", (e) => functions(e.currentTarget, press), { "aria-label": "FUNCTION" }), button("CATALOG", (e) => catalog(e.currentTarget, press)), iconButton("back", "Left", () => press("left")), iconButton("next", "Right", () => press("right")), iconButton("up", "Up", () => press("up")), iconButton("down", "Down", () => press("down")));
    };
    const catalog = (anchor, press) => popover(anchor, (close) => {
      const list = h("div", { class: "catalog" }), groups = () => list.replaceChildren(...Object.keys(CATALOG).filter((g) => !BELONGS[g] || BELONGS[g].includes(state.app)).map((g) => button([h("span", { class: "text" }, g), icon("next")], () => entries(g), { class: "entry" })));
      const entries = (g) => list.replaceChildren(button([icon("back"), h("b", {}, g)], groups, { class: "entry" }), ...CATALOG[g].map(([name, k]) => button(Array.isArray(name) ? draw(name) : name, () => { close(); press(k); }, { class: "entry", "aria-label": Array.isArray(name) ? nameOf(k) : name })));
      groups();
      return list;
    });
    const variables = (anchor, press) => popover(anchor, (close) => h("div", { class: "catalog vars" }, h("p", { class: "info" }, "Tap to use it. Store keeps the last result there."), ...VARIABLES.map((name) => h("div", { class: "row" }, button([h("b", { class: "nvar" }, name), h("span", { class: "text" }, state.vars[name] ? result(unpack(state.vars[name])) : "0")], () => { close(); press(name); }, { class: "entry", "aria-label": `Use ${name}` }), button("Store", () => { if (!state.ans || state.ans.v) return toast("There is no result yet."); keep({ vars: { ...state.vars, [name]: state.ans } }); close(); toast(`Stored in ${name}.`); }, { class: "chip", "aria-label": `Store in ${name}` }))), button("Clear All Variables", () => { keep({ vars: {} }); close(); toast("Cleared."); }, { class: "entry" })));
    const functions = (anchor, press) => menu(anchor, [{ label: "f(x)", action: () => press("f(") }, { label: "g(x)", action: () => press("g(") }, "-", { label: "Define f(x)...", action: () => define("f") }, { label: "Define g(x)...", action: () => define("g") }]);
    const define = (name) => {
      const own = new Line(state[name] || []), screen = h("div", { class: "pocket-define", tabIndex: 0 }), keys = pad((k) => press(k)), hint = h("p", { class: "info" });
      const paint = () => own.draw(screen), press = (k) => { if (k === "enter") { try { if (!own.empty) parse(own.row); keep({ [name]: own.row }); show(); toast(`${name}(x) is defined.`); } catch (e) { hint.textContent = e.message; } return; } act(own, k); paint(); };
      screen.addEventListener("caret", paint);
      left?.();
      body.replaceChildren(head(`Define ${name}(x)`), h("div", { class: "pocket-screen" }, h("div", { class: "pocket-input" }, h("span", { class: "nk nvar" }, `${name}(x) = `), screen), hint), functionBar(press, keys), keys);
      paint();
      typing(screen, press);
    };

    /** What a key does to a line. Returns false if it did nothing there. */
    const act = (own, k) => {
      if (k === "erase") own.erase();
      else if (k === "clear") own.set([]);
      else if (k === "left") { if (!own.left()) own.at = own.row.length; } else if (k === "right") { if (!own.right()) own.at = 0; } else if (k === "up" || k === "down") return own.vertical(k === "up" ? -1 : 1);
      else if (k === null || ["enter", "format", "decimal"].includes(k)) return false;
      else for (const one of [k].flat()) own.type(one);
      return true;
    };
    const typing = (element, press) => {
      element.addEventListener("keydown", (e) => {
        const k = { Enter: "enter", "=": "enter", Backspace: "erase", Delete: "erase", Escape: "clear", ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", "*": "\u00d7", "/": T("frac"), "^": T("pow"), "!": "!", "%": "%" }[e.key] ?? (/^[\d.+\-(),A-Fxyzei]$/.test(e.key) ? e.key : e.key === "p" ? "\u03c0" : e.key === "s" ? "sin(" : e.key === "c" ? "cos(" : e.key === "t" ? "tan(" : e.key === "r" ? T("sqrt") : null);
        if (k === null || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        e.stopPropagation();
        press(k);
      });
      element.focus({ preventScroll: true });
    };

    // Screens ---------------------------------------------------------------------------------------
    const unitName = () => ({ D: "DEG", R: "RAD", G: "GRA" })[state.unit];
    const head = (title, ...extra) => h("div", { class: "calc-top" }, iconButton("home", "Calculator Home", () => home()), h("b", {}, title), h("span", { class: "space" }), ...extra, button(unitName(), () => { keep({ unit: { D: "R", R: "G", G: "D" }[state.unit] }); show(); }, { class: "chip", title: "Angle unit" }), state.number.kind !== "Norm1" && h("span", { class: "hint" }, `${state.number.kind === "Norm2" ? "NORM 2" : state.number.kind.toUpperCase()}${state.number.n !== undefined && state.number.kind !== "Norm2" ? ` ${state.number.n}` : ""}`), iconButton("sliders", "Calculator Settings", (e) => options(e.currentTarget)));
    const options = (anchor) => popover(anchor, () => {
      const row = (name, ...parts) => h("div", { class: "pocket-option" }, h("span", {}, name), ...parts), set = (values) => { keep(values); show(); };
      const count = h("select", { "aria-label": "Digits", hidden: state.number.n === undefined, onchange: (e) => set({ number: { ...state.number, n: Number(e.target.value) } }) }, Array.from({ length: 10 }, (_, i) => (state.number.kind === "Sci" ? i + 1 : i)).map((n) => h("option", { value: n, selected: state.number.n === n }, String(n))));
      return h("div", { class: "pocket-options" }, h("h3", {}, "Calc Settings"),
        row("Output", segments([["exact", "\u221a \u03c0 fractions"], ["decimal", "Decimal"]], state.output, (output) => set({ output }))),
        row("Angle Unit", segments([["D", "Degree"], ["R", "Radian"], ["G", "Gradian"]], state.unit, (unit) => set({ unit }))),
        row("Number Format", segments([["Norm1", "Norm 1"], ["Norm2", "Norm 2"], ["Fix", "Fix"], ["Sci", "Sci"]], state.number.kind, (kind) => { set({ number: { kind, n: kind === "Fix" ? 2 : kind === "Sci" ? 3 : undefined } }); count.hidden = state.number.n === undefined; count.replaceChildren(...Array.from({ length: 10 }, (_, i) => (kind === "Sci" ? i + 1 : i)).map((n) => h("option", { value: n, selected: state.number.n === n }, String(n)))); }), count),
        row("Engineer Symbol", segments([[false, "Off"], [true, "On"]], Boolean(state.symbols), (symbols) => set({ symbols }))),
        row("Fraction Result", segments([[false, "Improper"], [true, "Mixed"]], Boolean(state.mixed), (mixed) => set({ mixed }))),
        row("Complex Result", segments([[false, "a+bi"], [true, "r\u2220\u03b8"]], Boolean(state.polar), (polar) => set({ polar }))),
        row("Digit Separator", segments([[false, "Off"], [true, "On"]], Boolean(state.separator), (separator) => set({ separator }))),
        button("Reset the Calculator...", () => menu(anchor, [{ label: "Reset settings, variables and data", danger: true, action: () => { settings.scientific = {}; for (const k of Object.keys(state)) delete state[k]; Object.assign(state, { app: "calc", unit: "D", number: { kind: "Norm1" }, output: "exact", history: [], vars: {}, f: [], g: [], vectors: {}, stat: { two: false, kind: "line", freq: false, rows: [["", "", "1"], ["", "", "1"], ["", "", "1"]] }, table: { from: "1", to: "5", step: "1" }, dist: { name: "Binomial PD", values: {} } }); line.set([]); show(); } }]), { class: "entry" }));
    });
    const home = () => {
      left?.();
      left = null;
      body.replaceChildren(h("div", { class: "calc-top" }, h("b", {}, "Home"), h("span", { class: "space" }), iconButton("sliders", "Calculator Settings", (e) => options(e.currentTarget))), h("div", { class: "pocket-home" }, APPS.map(([id, name, sign]) => button([h("b", {}, sign), h("span", {}, name)], () => { keep({ app: id }); line.set([]); show(); }, { class: state.app === id ? "on" : "", "aria-label": name }))));
    };

    const show = () => {
      left?.();
      left = null;
      second = false;
      ({ stat: statistics, dist: distribution, table: tabulate, vector: vectorScreen, circuit: other, bits: other }[state.app] || calculation)();
    };
    const other = () => { left = others[state.app](body, home) || null; };

    /** Calculate and Complex, and below the data of Statistics and Vector. */
    const calculation = (title = complex() ? "Complex" : "Calculate", ...extra) => {
      const list = h("div", { class: "pocket-list" }), input = h("div", { class: "pocket-input", tabIndex: 0, role: "textbox", "aria-label": "Calculation" }), hint = h("div", { class: "calc-hint" }), keys = pad((k) => press(k));
      let failed = false;
      const paint = () => { line.draw(input); state.line = line.row; if (!failed) hint.replaceChildren(); };
      const fill = () => {
        list.replaceChildren(...state.history.filter((e) => (e.app || "calc") === state.app).map(entry));
        if (!list.childElementCount) list.append(h("p", { class: "info" }, { complex: "Enter numbers as 3+4i, or 2\u222060 with SHIFT.", vector: "Fill VctA to VctD, then calculate with them. They are in CATALOG.", stat: "The values of your data are in CATALOG, Statistics." }[state.app] || "Write as on paper. Tap a result to use it or to show it in another form, tap the line above it to change it."));
        list.scrollTop = list.scrollHeight;
      };
      const entry = (e) => {
        const v = unpack(e.v), out = h("span", { class: "pocket-out" }, result(v, e.how, e.shift));
        return h("div", { class: "pocket-line" }, button(draw(e.row), () => { line.set(e.row); failed = false; paint(); }, { class: "pocket-asked", "aria-label": `Edit ${textOf(e.row)}` }), button(out, (event) => formatMenu(event.currentTarget, e, v), { class: "pocket-answer", "aria-label": `Result ${out.textContent}` }));
      };
      const formatMenu = (anchor, e, v) => menu(anchor, [
        { label: "Use This Result", action: () => { line.type("("); for (const k of rowOf(v)) line.type(k); line.type(")"); failed = false; paint(); } }, "-",
        ...formats(v).map(([how, name]) => ({ label: name, checked: (e.how || "standard") === how, action: () => { e.how = how; e.shift = 0; keep(); fill(); } })),
        e.how === "eng" && { label: "ENG: exponent up", action: () => { e.shift = (e.shift || 0) - 1; keep(); fill(); } }, e.how === "eng" && { label: "ENG: exponent down", action: () => { e.shift = (e.shift || 0) + 1; keep(); fill(); } }, "-",
        { label: "Copy", action: () => { copyText(String(v.v || (v.im ? `${v.re}+${v.im}i` : v.re))); toast("Copied."); } }, { label: "Put on the Page", action: () => insert(`${textOf(e.row)} = ${spoken(v, e)}`) },
        { label: "Delete This Line", action: () => { state.history = state.history.filter((o) => o !== e); keep(); fill(); } }, { label: "Clear All", danger: true, action: () => { state.history = state.history.filter((o) => (o.app || "calc") !== state.app); keep(); fill(); } },
      ]);
      const spoken = (v, e) => result(v, e.how, e.shift).textContent && textual(v, e);
      const textual = (v, e) => { const w = !v.v && !v.im && v.x && e.how !== "decimal" && state.output === "exact" && X.written(v.x); if (!w) return v.v ? `[${v.v.map((c) => digitsOf(c, state.number)[0]).join(", ")}]` : result(v, "decimal").textContent; const top = w.terms.map(([c, r], i) => { const a = c < 0n ? -c : c; return `${c < 0n ? (i ? " \u2212 " : "\u2212") : i ? " + " : ""}${a === 1n && (r !== 1n || w.pi) ? "" : a}${r === 1n ? "" : `\u221a${r}`}`; }).join(""); return `${w.terms.length > 1 && (w.below > 1n || w.pi) ? `(${top})` : top}${w.pi ? "\u03c0" : ""}${w.below > 1n ? `/${w.below}` : ""}`; };
      const press = (k) => {
        failed = false;
        const mine = state.history.filter((e) => (e.app || "calc") === state.app);
        if (k === "enter") {
          if (line.empty) return;
          try {
            const v = work(line.row), e = { row: line.row, v: pack(v), app: state.app, ...(["complex", "calc"].includes(state.app) ? {} : {}) };
            const vars = v.pair ? { ...state.vars, x: pack(v.pair[2]), y: pack(v.pair[3]) } : state.vars;
            keep({ history: [...state.history, e].slice(-60), ...(v.v ? { vctAns: v.v } : { preAns: state.ans, ans: pack(num(v.re, v.im, v.x)) }), vars, line: [] });
            line.set([]);
            past = null;
            fill();
          } catch (error) { hint.textContent = error.message; hint.classList.add("wrong"); failed = true; return; }
        } else if (k === "format") { const last = mine[mine.length - 1]; if (last) formatMenu(list.lastElementChild.querySelector(".pocket-answer"), last, unpack(last.v)); return; }
        else if (k === "decimal") { const last = mine[mine.length - 1]; if (last) { last.how = last.how === "decimal" ? "standard" : "decimal"; keep(); fill(); } return; }
        else if ((k === "up" || k === "down") && !line.vertical(k === "up" ? -1 : 1)) {
          if (!mine.length) return;
          past = Math.max(0, Math.min(mine.length, (past ?? mine.length) + (k === "up" ? -1 : 1)));
          line.set(past < mine.length ? mine[past].row : []);
        } else if (k !== "up" && k !== "down") {
          // An operator at the start goes on with the last result
          if (line.empty && (["+", "-", "\u00d7", "\u00f7", "\u00b2", "\u00b3", "\u207b\u00b9", "nPr", "nCr", "!", "%"].includes(k) || (typeof k === "object" && ["pow", "e10"].includes(k.t))) && mine.length && k !== "-") line.type("Ans");
          if (k === "clear") past = null;
          act(line, k);
        }
        paint();
      };
      input.addEventListener("caret", () => { failed = false; paint(); });
      body.replaceChildren(...[head(title), ...extra, h("div", { class: "pocket-screen" }, list, input, hint), functionBar(press, keys), keys].filter(Boolean));
      fill();
      paint();
      typing(input, press);
    };
    /** A result as keys, to go on with it. */
    const rowOf = (v) => { const w = !v.im && v.x && X.written(v.x); if (!w) { const digits = (n) => { const [m, e] = digitsOf(n); return [...m.split(""), ...(e === null ? [] : [{ t: "e10", a: [String(e).split("")] }])]; }; return v.im ? [...digits(v.re), ...(v.im < 0 ? [] : ["+"]), ...digits(v.im), "i"] : digits(v.re); } const top = w.terms.flatMap(([c, r], i) => [...(i && c > 0n ? ["+"] : []), ...String(c).split(""), ...(r === 1n ? [] : [{ t: "sqrt", a: [String(r).split("")] }])]), all = [...(w.pi && w.terms.length > 1 ? ["(", ...top, ")"] : top), ...(w.pi ? ["\u03c0"] : [])]; return w.below === 1n ? all : [{ t: "frac", a: [all, String(w.below).split("")] }]; };

    /** Fields for numbers share the keys below them. */
    const cell = (value, change, name) => { const input = h("input", { type: "text", class: "cell", value, "aria-label": name, inputMode: "none", autocomplete: "off", spellcheck: false }); input.addEventListener("input", () => change(input.value)); input.addEventListener("focus", () => { target = input; input.select(); }); return input; };
    const smallPad = (next) => h("div", { class: "keys small-pad" }, ["7", "8", "9", "/", "\u232b", "4", "5", "6", "\u221a", "(", "1", "2", "3", "-", ")", "0", ".", "\u03c0", "^", "Next"].map((k) => button(k, () => {
      const fields = [...body.querySelectorAll(".cell")];
      if (!target?.isConnected) target = fields[0];
      if (!target) return;
      if (k === "Next") { const i = fields.indexOf(target); if (i === fields.length - 1) next?.(); const all = [...body.querySelectorAll(".cell")]; (all[i + 1] || all[0])?.focus(); return; }
      const [a, b] = [target.selectionStart, target.selectionEnd];
      if (k === "\u232b") target.setRangeText("", a === b ? Math.max(0, a - 1) : a, b, "end"); else target.setRangeText(k, a, b, "end");
      target.dispatchEvent(new Event("input"));
    }, { class: k === "Next" ? "main" : /^[\d.]$/.test(k) ? "number" : "", onpointerdown: (e) => e.preventDefault() })));
    /** "1/2", "2\u221a3", "2^3" and names of variables, as typed into a field. */
    const read = (text) => { const v = evaluate(parse(typed(text.replace(/\^(-?[\d.]+)/g, "pow[$1]").replace(/\u221a\(([^()]*)\)/g, "sqrt[$1]").replace(/\u221a([\d.]+)/g, "sqrt[$1]"))), env()); if (v.v || v.im) throw new Error("A real number is needed."); return v.re; };
    const shown = (v) => h("span", { class: "pocket-out" }, Number.isFinite(v) ? decimalPart(v) : "\u2013");

    const statistics = () => {
      const { stat } = state, change = (values) => { keep({ stat: { ...state.stat, ...values } }); show(); };
      if (stat.view === "calc") return calculation("Statistics", h("div", { class: "row tight" }, button("Back to the Data", () => change({ view: "data" }), { class: "chip" })));
      const columns = [["x", 0], ...(stat.two ? [["y", 1]] : []), ...(stat.freq ? [["Freq", 2]] : [])], out = h("div", { class: "pocket-table" });
      const table = h("div", { class: "data", style: { gridTemplateColumns: `28px repeat(${columns.length}, minmax(0, 1fr)) 32px` } });
      const update = () => { keep(); results(); };
      const fill = () => table.replaceChildren(h("span"), ...columns.map(([n]) => h("b", {}, n)), h("span"), ...state.stat.rows.flatMap((r, i) => [h("span", { class: "hint" }, String(i + 1)), ...columns.map(([n, c]) => cell(r[c], (v) => { r[c] = v; update(); }, `${n} ${i + 1}`)), iconButton("close", `Delete Row ${i + 1}`, () => { state.stat.rows.splice(i, 1); if (!state.stat.rows.length) state.stat.rows.push(["", "", "1"]); fill(); update(); })]));
      const more = () => { if (state.stat.rows.length < 160) { state.stat.rows.push(["", "", "1"]); fill(); keep(); } };
      const results = () => {
        const { xs, ys, freq } = lists(), row = (name, v) => [h("span", {}, name), shown(v)];
        if (!xs.length) return out.replaceChildren(h("p", { class: "info" }, "Enter data above."));
        const one = oneVariable(xs, freq), names = (o, q) => [[`${q}\u0304`, o.mean], [`\u03a3${q}`, o.sum], [`\u03a3${q}\u00b2`, o.sum2], [`\u03c3\u00b2${q}`, o.var], [`\u03c3${q}`, o.sd], [`s\u00b2${q}`, o.svar], [`s${q}`, o.ssd]];
        if (!stat.two) return out.replaceChildren(...[...names(one, "x"), ["n", one.n], ["min(x)", one.min], ["Q\u2081", one.q1], ["Med", one.med], ["Q\u2083", one.q3], ["max(x)", one.max], ...one.mode.slice(0, 4).map((m) => ["Mode", m])].flatMap(([n, v]) => row(n, v)));
        const two = twoVariable(xs, ys, freq), r = regression(stat.kind, xs, ys, freq), guess = (name, f) => { const answer = h("span", { class: "pocket-out" }), field = cell(state.stat[name] || "", (v) => { state.stat[name] = v; keep(); solve(); }, name === "atX" ? "Estimate y for x" : "Estimate x for y"), solve = () => { try { answer.replaceChildren(...[f(read(state.stat[name]))].flat().flatMap((v, i) => [i ? ", " : "", Number.isFinite(v) ? decimalPart(v) : "\u2013"])); } catch { answer.textContent = ""; } }; solve(); return [field, answer]; };
        out.replaceChildren(h("div", { class: "span" }, h("select", { "aria-label": "Regression", onchange: (e) => { state.stat.kind = e.target.value; update(); } }, Object.entries(REGRESSIONS).map(([k, n]) => h("option", { value: k, selected: stat.kind === k }, n)))),
          ...(r ? [["a", r.a], ["b", r.b], ...(r.c !== undefined ? [["c", r.c]] : [["r", r.r]])].flatMap(([n, v]) => row(n, v)) : [h("p", { class: "info span" }, "This curve cannot go through these data.")]),
          ...(r ? [h("span", {}, "y\u0302 for x ="), h("span", { class: "guess" }, ...guess("atX", r.y)), h("span", {}, "x\u0302 for y ="), h("span", { class: "guess" }, ...guess("atY", r.x))] : []),
          ...[...names(two.x, "x"), ["n", two.n], ...names(two.y, "y"), ["\u03a3xy", two.xy], ["\u03a3x\u00b3", two.x3], ["\u03a3x\u00b2y", two.x2y], ["\u03a3x\u2074", two.x4], ["min(x)", two.x.min], ["max(x)", two.x.max], ["min(y)", two.y.min], ["max(y)", two.y.max]].flatMap(([n, v]) => row(n, v)));
      };
      body.replaceChildren(head("Statistics"), h("div", { class: "row tight pocket-chips" }, segments([[false, "1-Variable"], [true, "2-Variable"]], stat.two, (two) => change({ two })), button("Frequency", () => change({ freq: !stat.freq }), { class: stat.freq ? "chip on" : "chip", "aria-pressed": String(stat.freq) }), button("Statistics Calc", () => change({ view: "calc" }), { class: "chip" }), button("Clear", () => change({ rows: [["", "", "1"], ["", "", "1"], ["", "", "1"]] }), { class: "chip" })),
        h("div", { class: "pocket-scroll" }, table, button("Add a Row", more, { class: "chip" }), out), smallPad(more));
      fill();
      results();
    };

    const distribution = () => {
      const { name, values } = state.dist, kind = DISTRIBUTIONS[name], answer = h("div", { class: "pocket-result" }), start = { "\u03c3": "1", "\u03bc": "0" };
      const solve = () => {
        try {
          const v = Object.fromEntries(kind.ask.map((k) => [k, read(state.dist.values[k] ?? start[k] ?? "")])), list = kind.list && /^\s*-?\d+\s*(,\s*-?\d+\s*)+$/.test(state.dist.values.x || "");
          answer.replaceChildren(h("span", {}, name === "Inverse Normal" ? "x =" : "P ="), shown(kind.find(v)));
          if (list) throw new Error("");
        } catch (error) {
          const many = kind.list && (state.dist.values.x || "").split(",").map((s) => s.trim()).filter(Boolean);
          if (many?.length > 1) { try { const rest = Object.fromEntries(kind.ask.filter((k) => k !== "x").map((k) => [k, read(state.dist.values[k] ?? start[k] ?? "")])); answer.replaceChildren(...many.flatMap((x) => [h("span", {}, `x = ${x}`), shown(kind.find({ ...rest, x: read(x) }))])); return; } catch (e) { answer.textContent = e.message; return; } }
          answer.textContent = Object.keys(state.dist.values).length && !/something is missing/.test(error.message) ? error.message : "Fill in the values.";
        }
      };
      body.replaceChildren(head("Distribution"), h("select", { "aria-label": "Distribution", onchange: (e) => { keep({ dist: { name: e.target.value, values: state.dist.values } }); show(); } }, Object.keys(DISTRIBUTIONS).map((n) => h("option", { value: n, selected: n === name }, n))),
        h("div", { class: "pocket-scroll" }, h("div", { class: "pocket-table" }, ...kind.ask.flatMap((k) => [h("span", {}, k), cell(values[k] ?? start[k] ?? "", (v) => { state.dist.values = { ...state.dist.values, [k]: v }; keep(); solve(); }, k)])), kind.list && h("p", { class: "info" }, "Several values of x, such as 0, 1, 2, give a list."), answer), smallPad());
      solve();
    };

    const tabulate = () => {
      const { table } = state, out = h("div", { class: "data" }), field = (name, key) => [h("span", {}, name), cell(table[key], (v) => { state.table = { ...state.table, [key]: v }; keep(); fill(); }, name)];
      const fill = () => {
        const both = state.f.length > 0 && state.g.length > 0, which = ["f", "g"].filter((k) => state[k].length);
        out.style.gridTemplateColumns = `repeat(${which.length + 1}, minmax(0, 1fr))`;
        if (!which.length) return out.replaceChildren(h("p", { class: "info", style: { gridColumn: "1 / -1" } }, "Define f(x) or g(x) first."));
        try {
          const [from, to, step] = ["from", "to", "step"].map((k) => read(state.table[k])), most = both ? 30 : 45, count = step ? Math.floor((to - from) / step + 1e-9) + 1 : 0;
          if (count < 1) throw new Error("The step does not lead from the start to the end.");
          if (count > most) throw new Error(`At most ${most} rows: choose a larger step.`);
          const trees = which.map((k) => parse(state[k])), base = env();
          out.replaceChildren(h("b", {}, "x"), ...which.map((k) => h("b", {}, `${k}(x)`)), ...Array.from({ length: count }, (_, i) => { const x = Number((from + i * step).toPrecision(13)); return [h("span", { class: "pocket-out" }, decimalPart(x)), ...trees.map((t) => { try { return h("span", { class: "pocket-out" }, simplest(evaluate(t, { ...base, vars: { ...base.vars, x: num(x, 0, Number.isInteger(x) ? X.whole(x) : X.decimal(String(x).includes("e") ? "0" : String(Math.abs(x)))) && num(x, 0, String(x).includes("e") ? null : x < 0 ? X.neg(X.decimal(String(-x))) : X.decimal(String(x))) } }))); } catch { return h("span", { class: "pocket-out hint" }, "ERROR"); } })]; }).flat());
        } catch (error) { out.replaceChildren(h("p", { class: "info", style: { gridColumn: "1 / -1" } }, error.message)); }
      };
      const formula = (k) => button([h("span", { class: "nk nvar" }, `${k}(x) = `), state[k].length ? draw(state[k]) : h("span", { class: "hint" }, "define it")], () => define(k), { class: "pocket-formula", "aria-label": `Define ${k}(x)` });
      body.replaceChildren(head("Table"), formula("f"), formula("g"), h("div", { class: "pocket-table three" }, ...field("Start", "from"), ...field("End", "to"), ...field("Step", "step")), h("div", { class: "pocket-scroll" }, out), smallPad());
      fill();
    };

    const vectorScreen = () => {
      const editor = (name) => popover(body.querySelector(`[data-vector=${name}]`), (close) => {
        const now = state.vectors[name] || [0, 0, 0], fields = [0, 1, 2].map((i) => h("input", { type: "text", inputMode: "decimal", value: now[i] ?? "", placeholder: i === 2 ? "none" : "", "aria-label": `Component ${i + 1}` }));
        return [h("div", { class: "row tight" }, h("b", {}, name), ...fields), h("p", { class: "info" }, "Leave the third one empty for two dimensions."), h("div", { class: "row tight" }, button("Clear", () => { const { [name]: _, ...rest } = state.vectors; keep({ vectors: rest }); close(); show(); }, { class: "chip" }), button("Keep", () => { try { const v = fields.filter((f, i) => i < 2 || f.value.trim()).map((f) => read(f.value || "0")); keep({ vectors: { ...state.vectors, [name]: v } }); close(); show(); } catch (e) { toast(e.message); } }, { class: "chip on" }))];
      });
      calculation("Vector", h("div", { class: "row tight vectors" }, ["VctA", "VctB", "VctC", "VctD"].map((name) => button([h("b", {}, name), h("small", {}, state.vectors[name] ? `(${state.vectors[name].map((c) => digitsOf(c)[0]).join(", ")})` : "empty")], () => editor(name), { class: "chip", "data-vector": name, "aria-label": `Define ${name}` }))));
    };

    show();
    return () => left?.();
  };
}
