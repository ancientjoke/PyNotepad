// The scientific calculator as a device: a liquid crystal screen, the cursor pad and round keys at
// the places where they are on the fx-8200AU II, with its menus, editors and results. What the
// screen shows is a stack of screens; the one on top gets the keys.
import { answers, pack, unpack } from "./answers.js";
import * as X from "./exact.js";
import { icon } from "./icons.js";
import { draw, Line, textOf } from "./natural.js";
import { digitsOf, DISTRIBUTIONS, evaluate, num, oneVariable, parse, regression, REGRESSIONS, RELATIONS, rounded, twoVariable, VARIABLES, verify } from "./scientific.js";
import { settings } from "./settings.js";
import { copyText } from "./shell.js";
import { button, h, iconButton, menu, popover, reveal, toast } from "./ui.js";

const T = (t) => ({ t });
const START = () => ({
  unit: "D", number: { kind: "Norm2" }, output: "exact", input: "math", separator: true, history: [], vars: {}, f: [], g: [], vectors: {},
  stat: { two: false, kind: "line", freq: false, rows: [] }, table: { from: "0", to: "0", step: "1", type: "fg", xs: [] }, dist: { values: {}, xs: [] }, contrast: 3, option: true,
});

// The keys ------------------------------------------------------------------------------------------

const SMALL = [91, 194, 297, 400, 503, 606], LARGE = [97, 223, 349, 475, 601];
/** Small pictures on keys: solid and empty boxes stand for what is typed first and next. */
const box = (x, y, w, hh, full) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" ${full ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.7"'}/>`;
const PICTURES = {
  frac: box(7.5, 3, 9, 7, 1) + '<path d="M4 12.500h16" stroke="currentColor" stroke-width="2"/>' + box(8, 15.500, 8, 6, 0), mixed: box(2, 9, 6, 7, 1) + box(13, 3, 8, 6, 0) + '<path d="M11 12h12" stroke="currentColor" stroke-width="1.6"/>' + box(13, 15, 8, 6, 0),
  sqrt: '<path d="M3 13l2.500-1L9 20 12 5h11" fill="none" stroke="currentColor" stroke-width="1.9"/>' + box(13.500, 9, 8, 9, 1), root: box(1.500, 3, 5, 5, 1) + '<path d="M5 13l2-1L10 20 13 5h10" fill="none" stroke="currentColor" stroke-width="1.7"/>' + box(14.500, 9, 7, 8, 0),
  pow: box(4, 9, 11, 11, 1) + box(17, 3, 5.500, 5.500, 0), square: box(3, 9, 11, 11, 1) + '<text x="16" y="11" font-size="12" font-weight="700" fill="currentColor">2</text>', inverse: box(2, 9, 9, 9, 1) + '<text x="12" y="11" font-size="11" font-weight="700" fill="currentColor">\u22121</text>',
  logab: '<text x="-3" y="17" font-size="13.500" font-weight="600" fill="currentColor" textLength="20" lengthAdjust="spacingAndGlyphs">log</text>' + box(17.500, 13, 4.500, 5, 1) + box(23.500, 6, 4.500, 12, 0), ten: '<text x="-2" y="17" font-size="13" font-weight="600" fill="currentColor" textLength="21" lengthAdjust="spacingAndGlyphs">\u00d710</text>' + box(20, 3, 5.500, 5.500, 1),
  variable: '<path d="M10 4h12v16H10M2 8h7M6.500 5.500L9 8 6.500 10.500M9 15H2M4.500 12.500L2 15l2.500 2.500" fill="none" stroke="currentColor" stroke-width="1.7"/><text x="12.500" y="16" font-size="12" font-style="italic" font-family="Georgia,serif" fill="currentColor">x</text>',
  catalog: '<path d="M12 7C9 4.500 5 5 3 6v13c2-1 6-1.500 9 1 3-2.500 7-2 9-1V6c-2-1-6-1.500-9 1zM12 7v13" fill="none" stroke="currentColor" stroke-width="1.8"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1.500M3 12h1.500M3 18h1.500" fill="none" stroke="currentColor" stroke-width="2.300"/>', tools: '<g fill="none" stroke="currentColor" stroke-width="2"><circle cx="4" cy="12" r="2.600"/><circle cx="12" cy="12" r="2.600"/><circle cx="20" cy="12" r="2.600"/></g>',
  home: '<path d="M4 11.500L12 4l8 7.500V20H4z" fill="none" stroke="currentColor" stroke-width="2.200"/>', settings: '<path d="M2 6h20M2 12h20M2 18h20" stroke="currentColor" stroke-width="2"/><path d="M14.500 3.500v5M7.500 9.500v5M14.500 15.500v5" stroke="currentColor" stroke-width="4.200"/>', back: '<path d="M9 4L4 8.500 9 13M4.500 8.500H15a5 5 0 010 10H8" fill="none" stroke="currentColor" stroke-width="2.600"/>',
  up: '<path d="M5 16l7-8 7 8" fill="none" stroke="currentColor" stroke-width="2.700"/>', down: '<path d="M5 8l7 8 7-8" fill="none" stroke="currentColor" stroke-width="2.700"/>', left: '<path d="M16 5l-8 7 8 7" fill="none" stroke="currentColor" stroke-width="2.700"/>', right: '<path d="M8 5l8 7-8 7" fill="none" stroke="currentColor" stroke-width="2.700"/>',
  pageup: '<path d="M4 12l8-7 8 7M4 20l8-7 8 7" fill="none" stroke="currentColor" stroke-width="2.500"/>', pagedown: '<path d="M4 4l8 7 8-7M4 12l8 7 8-7" fill="none" stroke="currentColor" stroke-width="2.500"/>', shift: '<path d="M12 3l8 8h-4.500v9h-7v-9H4z" fill="currentColor"/>', on: '<path d="M12 2v7" stroke="currentColor" stroke-width="5"/>',
  erase: '<path d="M9 5h13v14H9L2 12z" fill="currentColor"/><path d="M12 9l6 6M18 9l-6 6" stroke="var(--cap)" stroke-width="2.200"/>', format: '<path d="M4 8a9 8 0 0115-2M20 2.500V7h-5M20 16a9 8 0 01-15 2M4 21.500V17h5" fill="none" stroke="currentColor" stroke-width="1.700"/><text x="-1.500" y="15.700" font-size="8.500" font-weight="700" fill="currentColor" textLength="27" lengthAdjust="spacingAndGlyphs">FORMAT</text>', update: '<path d="M4 9a8.500 8 0 0115-2M20 3v5h-5M20 15a8.500 8 0 01-15 2M4 21v-5h5" fill="none" stroke="currentColor" stroke-width="2.200"/>',
};
const picture = (name) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.innerHTML = PICTURES[name]; return s; };

/** [name, x, y, what is on it, what it does, legend, what it does with SHIFT, name with SHIFT, class] */
const PAD = [
  ["ON", 91, 344, "on", "on", "", null, "", "dark tiny"], ["HOME", 194, 351, "home", "home", "", null, "", "dark"], ["Up", 400, 351, "up", "up", "", null, "", "dark"], ["Page Up", 606, 351, "pageup", "pageup", "", null, "", "dark page"], ["Page Down", 606, 441, "pagedown", "pagedown", "", null, "", "dark page"],
  ["SETTINGS", 91, 441, "settings", "settings", "", null, "", "dark"], ["BACK", 194, 441, "back", "back", "", null, "", "dark"], ["Left", 297, 441, "left", "left", "", null, "", "dark"], ["OK", 400, 441, "OK", "ok", "", null, "", "dark ok"], ["Right", 503, 441, "right", "right", "", null, "", "dark"], ["Down", 400, 533, "down", "down", "", null, "", "dark"],
  ["SHIFT", 91, 550, "shift", "shift", "", null, "", "blue"], ["VARIABLE", 194, 550, "variable", "variable"], ["FUNCTION", 297, 550, "f(x)", "function"], ["CATALOG", 503, 550, "catalog", "catalog", "list", "list", "Catalog List"], ["TOOLS", 606, 550, "tools", "tools"],
];
const KEYS = [
  ...[["x", "x", "x", "", null, ""], ["Fraction", "frac", T("frac"), "mixed", T("mixed"), "Mixed Fraction"], ["Square Root", "sqrt", T("sqrt"), "root", T("root"), "Root"], ["Power", "pow", T("pow"), "inverse", "\u207b\u00b9", "Reciprocal"], ["Squared", "square", "\u00b2", "log", "log(", "log"], ["Logarithm with Base", "logab", T("logb"), "ln", "ln(", "ln"]].map((k, i) => [k[0], SMALL[i], 60, ...k.slice(1)]),
  ...[["Ans", "Ans", "Ans", "Pre\nAns", "PreAns", "PreAns"], ["sin", "sin", "sin(", "sin\u207b\u00b9", "asin(", "Inverse sin"], ["cos", "cos", "cos(", "cos\u207b\u00b9", "acos(", "Inverse cos"], ["tan", "tan", "tan(", "tan\u207b\u00b9", "atan(", "Inverse tan"], ["(", "(", "(", "=", "=", "="], [")", ")", ")", "\u2019", ",", ","]].map((k, i) => [k[0], SMALL[i], 151, ...k.slice(1)]),
  ...[["7", "\u03c0"], ["8", "e"], ["9", "i"]].map(([n, s], i) => [n, LARGE[i], 251, n, n, s, s, s, "large"]), ["Delete", LARGE[3], 251, "erase", "erase", "INS", "insert", "Insert", "large"], ["AC", LARGE[4], 251, "AC", "clear", "OFF", "off", "OFF", "large off"],
  ...[["4", "A"], ["5", "B"], ["6", "C"]].map(([n, s], i) => [n, LARGE[i], 357, n, n, s, s, s, "large"]), ["\u00d7", LARGE[3], 357, "\u00d7", "\u00d7", "nPr", "nPr", "nPr", "large sign"], ["\u00f7", LARGE[4], 357, "\u00f7", "\u00f7", "nCr", "nCr", "nCr", "large sign"],
  ...[["1", "D"], ["2", "E"], ["3", "F"]].map(([n, s], i) => [n, LARGE[i], 462, n, n, s, s, s, "large"]), ["+", LARGE[3], 462, "+", "+", "\u00b0\u2009\u2032\u2009\u2033", "\u00b0", "Degrees Minutes Seconds", "large sign"], ["Minus", LARGE[4], 462, "\u2212", "-", "(\u2212)", "-", "Negative", "large sign"],
  ["0", LARGE[0], 568, "0", "0", "x", "x", "x", "large"], [".", LARGE[1], 568, ".", ".", "y", "y", "y", "large"], ["Times 10 to the Power", LARGE[2], 568, "ten", T("e10"), "z", "z", "z", "large"], ["FORMAT", LARGE[3], 568, "format", "format", "update", "formats", "Format Menu", "large"], ["EXE", LARGE[4], 568, "EXE", "enter", "\u2248", "decimal", "Decimal", "large word"],
];
const NAV = new Set(["left", "right", "up", "down", "pageup", "pagedown", "ok", "enter", "back", "clear", "home", "settings", "on", "off", "shift", "format", "formats", "decimal", "variable", "function", "catalog", "list", "tools", "erase", "insert"]);

// Menus -----------------------------------------------------------------------------------------------

const stats = (keys) => keys.map((k) => [[`stat:${k}`], `stat:${k}`]);
/** The catalog for an app. Groups are { name: [[what is written, what it types]...] } */
function catalog(state, app) {
  const line = state.input === "line", two = state.stat.two, quad = state.stat.kind === "quad";
  return {
    "Func Analysis": [["Summation(\u03a3)", T("sum")], ["Product(\u03a0)", T("prod")], !line && ["Logarithm(logab)", T("logb")], ["Logarithm(log)", "log("], ["Natural Logarithm", "ln("]],
    Probability: [app !== "complex" && ["%", "%"], ["Factorial(!)", "!"], ["Permutation(P)", "nPr"], ["Combination(C)", "nCr"], ["Random Number", "Ran#"], ["Random Integer", "RanInt("]],
    "Numeric Calc": [["GCD", "GCD("], ["LCM", "LCM("], ["Absolute Value", T("abs")], !line && ["Recurring Decimal", T("rec")], ["Round Off", "Rnd("]],
    "Angle/Coord/Sexa": [["Degrees", "\u00ba"], ["Radians", "\u02b3"], ["Gradians", "\u1d4d"], ["calc", "stat"].includes(app) && ["Rect to Polar", "Pol("], ["calc", "stat"].includes(app) && ["Polar to Rect", "Rec("], ["Degs Mins Secs", "\u00b0"]],
    "Hyperbolic/Trig": ["sinh(", "cosh(", "tanh(", "asinh(", "acosh(", "atanh(", "sin(", "cos(", "tan(", "asin(", "acos(", "atan("].map((k) => [[k], k]),
    ...(state.verify && ["calc", "complex"].includes(app) ? { Verify: RELATIONS.map((k) => [k, k]) } : {}),
    ...(app === "complex" ? { Complex: [["i", "i"], ["\u2220", "\u2220"], ["Argument", "Arg("], ["Conjugate", "Conjg("], ["Real Part", "ReP("], ["Imaginary Part", "ImP("]] } : {}),
    ...(app === "vector" ? { Vector: [...["VctA", "VctB", "VctC", "VctD", "VctAns"].map((k) => [k, k]), ["Vector Calc", { "Dot Product": "\u2022", "Cross Product": "\u00d7" }]] } : {}),
    ...(app === "stat" ? { Statistics: [
      ["Summation", stats(two ? ["sum", "sum2", "ysum", "ysum2", "xy", "x3", "x2y", "x4"] : ["sum", "sum2"])], ["Mean/Var/Dev...", stats(two ? ["mean", "ymean", "var", "yvar", "sd", "ysd", "svar", "ysvar", "ssd", "yssd", "n"] : ["mean", "var", "sd", "svar", "ssd", "n"])],
      two ? ["Min/Max", stats(["min", "max", "ymin", "ymax"])] : ["Min/Max/Quartile", stats(["min", "q1", "med", "q3", "max"])], two && ["Regression", [...stats(quad ? ["a", "b", "c"] : ["a", "b", "r"]), ...(quad ? ["x\u03021", "x\u03022", "y\u0302"] : ["x\u0302", "y\u0302"]).map((k) => [[k], k])]]] } : {}),
    Other: [["Ans", "Ans"], app === "calc" && ["PreAns", "PreAns"], ["\u03c0", "\u03c0"], [["e"], "e"], ["\u221a(", T("sqrt")], ["\u02e3\u221a(", T("root")], ["\u207b\u00b9", "\u207b\u00b9"], ["\u00b2", "\u00b2"], ["^(", T("pow")], ["-", "-"], [",", ","], ["(", "("], [")", ")"]],
  };
}
/** What the original does not have; reached from the bar above the screen. */
const EXTRAS = [["Derivative d/dx", T("diff")], ["Integral \u222b", T("int")], ["Remainder \u00f7R", "\u00f7R"], ["Integer part Int", "Int("], ["Largest integer Intg", "Intg("], ["Angle between vectors", "Angle("], ["Unit vector", "UnitV("], ["Normal, left of t: P(", "P("], ["Normal, 0 to t: Q(", "Q("], ["Normal, right of t: R(", "R("]];
/** With Input/Output on "Line", everything is typed in one line without templates. */
const IN_LINE = { frac: "\u231f", mixed: "\u231f", sqrt: "\u221a(", root: "\u02e3\u221a(", pow: "^(", e10: ["\u00d7", "1", "0", "^("], abs: "Abs(", logb: "log(", sum: "\u03a3(", prod: "\u03a0(" };
const APPS = [["calc", "Calculate"], ["stat", "Statistics"], ["dist", "Distribution"], ["table", "Table"], ["complex", "Complex"], ["vector", "Vector"]];
const APP_PICTURES = {
  calc: '<path d="M4 3l8 8M12 3l-8 8M20 7h12M26 2.500v.1M26 11.500v.1M14 18h12M20 13v10M29 18h8" stroke="currentColor" stroke-width="2.600" fill="none" stroke-linecap="square"/>', stat: '<path d="M4 2v20h32M9 21v-8M14 21V8M19 21V3M24 21V7M29 21v-9" stroke="currentColor" stroke-width="3.200" fill="none"/>',
  dist: '<path d="M2 21c9 0 9-17 18-17s9 17 18 17z" fill="currentColor" opacity=".45"/><path d="M1 22c10 0 10-18 19-18s9 18 19 18M20 4v18" stroke="currentColor" stroke-width="2" fill="none"/>', table: '<path d="M4 3h32v19H4zM20 3v19M4 9h32" stroke="currentColor" stroke-width="2.200" fill="none"/><path d="M8 13h8M8 17.500h8M24 13h8M24 17.500h8" stroke="currentColor" stroke-width="2.600"/>',
  complex: '<path d="M4 3h32v19H4z" stroke="currentColor" stroke-width="2.200" fill="none"/><path d="M20 3h16v19H20z" fill="currentColor" opacity=".45"/><path d="M23 19l10-12M23 19h10" stroke="currentColor" stroke-width="2.200" fill="none"/><text x="8" y="19" font-size="17" font-weight="700" font-style="italic" font-family="Georgia,serif" fill="currentColor">i</text>', vector: '<path d="M12 22V4M8 8l4-5 4 5M12 22h20M28 18l5 4-5 4" stroke="currentColor" stroke-width="2.400" fill="none" opacity=".5"/><path d="M12 22L27 7M19 6l9-1-1 9" stroke="currentColor" stroke-width="3" fill="none"/>',
};

/** `insert(text)` puts text on the page; `others` are screens of other calculators: (body, home) => ... */
export function pocket(insert, others) {
  return (body, close) => {
    const saved = settings.scientific || {}, state = { ...START(), ...saved, stat: { ...START().stat, ...saved.stat }, table: { ...START().table, ...saved.table }, dist: { ...START().dist, ...saved.dist } };
    const keep = (values = {}) => { Object.assign(state, values); settings.scientific = { ...state }; };
    const { decimalPart, formats, plain, result, rowOf, simplest, textual } = answers(state);
    let second = false, stack = [], over = false, leave = null;
    const app = () => stack.find((s) => s.app)?.app || "calc", top = () => stack[stack.length - 1];

    // Values ---------------------------------------------------------------------------------------
    const numbers = () => { const rows = state.stat.rows.filter((r) => r.some((c) => c !== "")).map((r) => [Number(r[0] || 0), Number(r[1] || 0), r[2] === "" || r[2] === undefined ? 1 : Number(r[2])]); return { xs: rows.map((r) => r[0]), ys: rows.map((r) => r[1]), freq: state.stat.freq ? rows.map((r) => r[2]) : null }; };
    const statistic = (name, value) => {
      const { xs, ys, freq } = numbers();
      if (!xs.length) return undefined;
      const one = oneVariable(xs, freq);
      if (!state.stat.two) return one?.[name];
      const two = twoVariable(xs, ys, freq), r = () => regression(state.stat.kind, xs, ys, freq);
      if (name.startsWith("x\u0302")) return [r()?.x(value)].flat()[name.endsWith("2") ? 1 : 0];
      if (name === "y\u0302") return r()?.y(value);
      if (["a", "b", "c", "r"].includes(name)) return r()?.[name];
      return two[name] ?? (name[0] === "y" ? two.y[name.slice(1)] : two.x[name]);
    };
    const env = () => ({ unit: state.unit, complex: app() === "complex", vars: Object.fromEntries(Object.entries(state.vars).map(([k, v]) => [k, unpack(v)])), ans: state.ans && !state.ans.v ? unpack(state.ans) : undefined, preAns: state.preAns && unpack(state.preAns), f: state.f, g: state.g, vectors: { ...Object.fromEntries(Object.entries(state.vectors).map(([k, v]) => [k, { v }])), ...(state.vctAns ? { VctAns: { v: state.vctAns } } : {}) }, stat: statistic, round: (v) => rounded(v, state.number) });
    const work = (row) => evaluate(parse(row), env()), real = (row) => { const v = work(row); if (v.v || v.im) throw Object.assign(new Error("Math ERROR"), { kind: "Math" }); return v.re; };
    /** Numbers in cells of tables: a few digits are enough there. */
    const short = (v) => { if (v === "" || v === undefined) return ""; const n = Number(v); if (!Number.isFinite(n)) return "ERROR"; const text = String(Number(n.toPrecision(6))); return (text.length > 8 ? n.toExponential(2).replace("e+", "\u00d710^").replace("e", "\u00d710^") : text).replace("-", "\u2212"); };

    // The device ---------------------------------------------------------------------------------------
    const lcd = h("div", { class: "lcd", tabIndex: 0, role: "application", "aria-label": "Calculator Display" }), status = h("div", { class: "lcd-status" }), view = h("div", { class: "lcd-view" });
    lcd.append(status, view);
    const cap = ([name, x, y, what, does, legend = "", also = null, alsoName = "", cls = ""]) => {
      const key = h("button", { type: "button", class: `cap ${cls}`, "aria-label": name, style: { left: `calc(var(--u) * ${x})`, top: `calc(var(--u) * ${y})` } }, h("i", {}, PICTURES[what] ? picture(what) : h("span", { class: /^[a-z]/.test(what) && what.length === 1 ? "letter" : "" }, what)));
      key.main = [name, does];
      key.with = also === null ? null : [alsoName, also];
      let timer;
      const go = () => press((second && key.with ? key.with : key.main)[1]);
      key.addEventListener("pointerdown", (e) => { e.preventDefault(); lcd.focus({ preventScroll: true }); key.classList.add("down"); navigator.vibrate?.(6); go(); key.taken = true; if (["erase", "left", "right", "up", "down"].includes(does)) timer = setTimeout(() => { timer = setInterval(() => press(does), 70); }, 420); });
      for (const type of ["pointerup", "pointercancel", "pointerleave"]) key.addEventListener(type, () => { key.classList.remove("down"); clearTimeout(timer); clearInterval(timer); });
      // The keyboard and programs that read the screen use clicks
      key.addEventListener("click", () => { if (key.taken) key.taken = false; else go(); });
      const text = legend && h("span", { class: `legend ${PICTURES[legend] ? "drawn" : ""} ${legend === "OFF" ? "offmark" : ""} ${/^[exyzi\u03c0]$/.test(legend) ? "letter" : ""}`, "aria-hidden": "true", style: { left: `calc(var(--u) * ${x - (/large/.test(cls) ? 48 : legend === "list" ? 57 : 42)})`, top: `calc(var(--u) * ${y - (/large/.test(cls) ? 51 : legend === "list" ? 26 : 42)})` } }, PICTURES[legend] ? picture(legend) : legend);
      return [text, key].filter(Boolean);
    };
    const titles = [["ON", 91, 300], ["HOME", 194, 300], ["SETTINGS", 91, 389], ["SHIFT", 91, 499, "blue"], ["VARIABLE", 194, 499], ["FUNCTION", 297, 499], ["CATALOG", 503, 499], ["TOOLS", 606, 499]].map(([t, x, y, c = ""]) => h("span", { class: `title ${c}`, "aria-hidden": "true", style: { left: `calc(var(--u) * ${x})`, top: `calc(var(--u) * ${y})` } }, t));
    const upper = h("div", { class: "upper" }, h("div", { class: "lcd-frame" }, lcd), h("div", { class: "cross" }), h("div", { class: "pages-key" }), titles, PAD.flatMap(cap)), lower = h("div", { class: "lower" }, KEYS.flatMap(cap));
    const strip = h("div", { class: "strip" }), device = h("div", { class: "device" }, upper, lower), root = h("div", { class: "pocket" }, strip, device);
    const shifted = (on) => { second = on; root.classList.toggle("shifted", on); for (const key of root.querySelectorAll(".cap")) if (key.with) key.setAttribute("aria-label", (on ? key.with : key.main)[0]); };
    const fit = () => {
      const w = body.clientWidth, height = body.clientHeight - 38, wide = state.wide ?? w > height * 1.15;
      root.classList.toggle("wide", wide);
      root.style.setProperty("--u", `${Math.max(0.3, wide ? Math.min(w / 1394, height / 626) : Math.min(w / 697, height / 1226))}px`);
    };

    const paint = () => {
      const s = top(), signs = s.status === false ? [] : [second && h("b", { class: "inv" }, "\u2191"), state.input === "math" && "\u221a\u25a1\u2215", h("b", { class: "boxed" }, state.unit), !state.number.kind.startsWith("Norm") && state.number.kind.toUpperCase(), app() === "complex" && (state.polar ? "\u2220" : "i"), state.verify && ["calc", "complex", "table"].includes(app()) && "\u2713", s.more?.()];
      status.replaceChildren(...(second && s.status === false ? [h("b", { class: "inv" }, "\u2191")] : signs).filter(Boolean).map((v) => (typeof v === "string" ? h("span", {}, v) : v)));
      view.className = `lcd-view ${s.cls || ""}`;
      view.replaceChildren(...[s.draw()].flat(3).filter(Boolean));
      s.after?.();
      lcd.dataset.contrast = state.contrast;
    };
    const push = (screen) => { stack.push(screen); paint(); }, pop = (n = 1) => { while (n-- > 0 && stack.length > 1) stack.pop(); paint(); };
    /** Away with all menus, back to where one was writing. */
    const base = () => { while (stack.length > 1 && top().menu) stack.pop(); };
    const press = (k) => {
      if (k === "shift") { shifted(!second); return paint(); }
      if (second) shifted(false);
      if (k === "home") { stack = [home()]; return paint(); }
      if (k === "off") return close?.();
      const s = top();
      if (s.key(k) !== false) return paint();
      if (k === "settings" && !s.menu) push(list([["Calc Settings", calcSettings], ["System Settings", systemSettings], ["Reset", reset]]));
      else if (k === "variable" && s.type) push(variables());
      else if (k === "function" && s.type) push(functions());
      else if (k === "catalog" && s.type) push(list(groups(catalog(state, app()))));
      else if (k === "list" && s.type) push(catalogList());
      else if (k === "clear" || k === "on") { base(); while (stack.length > 1 && !top().stay) stack.pop(); paint(); }
      else if (k === "back") pop();
      else paint();
    };
    /** Something chosen in a menu goes to where one was writing. */
    const type = (k) => { base(); top().key(k); paint(); };
    const fail = (error) => push({ status: false, menu: true, draw: () => [h("div", { class: "big" }, `${error.kind || "Math"} ERROR`), h("div", { class: "warning" }, "\u26a0"), h("div", { class: "detail" }, error.message.split(": ")[1] || ""), h("button", { type: "button", class: "item sel", onclick: () => press("ok") }, "Back")], key: (k) => { if (["ok", "enter", "back", "left", "right", "clear"].includes(k)) pop(); } });

    /** A menu: [[label, what follows, chosen?]...]. What follows is a screen, a function, or a key to type. */
    const list = (entries, { title = "", done = 0, compact = false } = {}) => {
      const items = entries.filter(Boolean), radio = items.some((i) => i.length > 2);
      let sel = Math.max(0, items.findIndex((i) => i[2]));
      const take = (i) => { sel = i; const [, next] = items[i]; if (Array.isArray(next)) return push(list(next)); if (next && typeof next === "object" && !next.t) return push(list(Object.entries(next).map(([n, k]) => [n, k]))); if (typeof next !== "function") return type(next); const screen = next(); if (screen?.draw) push(screen); else if (screen !== "stay") { if (radio || done) { stack.pop(); paint(); } else { base(); paint(); } } };
      const opens = ([, next]) => typeof next === "function" ? next.opens !== false && next.screen : Array.isArray(next) || (next && typeof next === "object" && !next.t);
      return {
        menu: true, status: false, cls: compact ? "list compact" : "list",
        draw: () => [title && h("div", { class: "heading" }, title), items.map((item, i) => h("button", { type: "button", class: i === sel ? "item sel" : "item", onclick: () => take(i) }, state.option && i < 9 && h("span", { class: "no" }, String(i + 1)), radio && h("span", { class: "radio" }, item[2] ? "\u25c9" : "\u25cb"), h("span", { class: "name" }, Array.isArray(item[0]) ? draw(item[0]) : item[0]), opens(item) && h("span", { class: "more" }, "\u25b6")))],
        after: () => reveal(view.querySelector(".sel"), view),
        key: (k) => {
          if (k === "up") sel = (sel + items.length - 1) % items.length; else if (k === "down") sel = (sel + 1) % items.length; else if (k === "pageup") sel = Math.max(0, sel - 4); else if (k === "pagedown") sel = Math.min(items.length - 1, sel + 4);
          else if (k === "ok" || k === "enter" || k === "right") take(sel); else if (k === "left") pop(); else if (/^[1-9]$/.test(k) && items[k - 1]) take(k - 1); else return false;
          return true;
        },
      };
    };
    const groups = (object) => Object.entries(object).map(([name, entries]) => [name, entries.filter(Boolean)]);
    const screened = (f) => Object.assign(f, { screen: true });

    // Settings -----------------------------------------------------------------------------------------
    const choice = (name, options, now, set) => [name, screened(() => list(options.map(([value, label]) => [label, () => { set(value); }, value === now()])))];
    const calcSettings = screened(() => list([
      choice("Input/Output", [["math exact", "MathI/MathO"], ["math decimal", "MathI/DecimalO"], ["line exact", "LineI/LineO"], ["line decimal", "LineI/DecimalO"]], () => `${state.input} ${state.output}`, (v) => { const [input, output] = v.split(" "); keep({ input, output, ...(input !== state.input ? { f: [], g: [] } : {}) }); for (const s of stack) s.reset?.(); }),
      choice("Angle Unit", [["D", "Degree"], ["R", "Radian"], ["G", "Gradian"]], () => state.unit, (unit) => keep({ unit })),
      ["Number Format", screened(() => list([
        ["Fix", screened(() => digits("Fix 0\u223c9?", 0, 9, (n) => keep({ number: { kind: "Fix", n } })))], ["Sci", screened(() => digits("Sci 1\u223c10?", 1, 10, (n) => keep({ number: { kind: "Sci", n } })))],
        ["Norm", screened(() => list([["Norm 1", () => keep({ number: { kind: "Norm1" } }), state.number.kind === "Norm1"], ["Norm 2", () => keep({ number: { kind: "Norm2" } }), state.number.kind === "Norm2"]]))]]))],
      choice("Fraction Result", [[true, "Mixed Number"], [false, "Improp Fraction"]], () => Boolean(state.mixed), (mixed) => keep({ mixed })),
      choice("Complex Result", [[false, "a+bi"], [true, "r\u2220\u03b8"]], () => Boolean(state.polar), (polar) => keep({ polar })),
      choice("Decimal Mark", [[false, "Dot"], [true, "Comma"]], () => Boolean(state.comma), (comma) => keep({ comma })),
      choice("Digit Separator", [[true, "On"], [false, "Off"]], () => Boolean(state.separator), (separator) => keep({ separator })),
      choice("\u00d710^ Key", [[true, "Power"], [false, "Sci Notat"]], () => Boolean(state.tenPower), (tenPower) => keep({ tenPower })),
      choice("FORMAT Key", [[false, "Standard/Decimal"], [true, "Format Menu"]], () => Boolean(state.formatMenu), (formatMenu) => keep({ formatMenu })),
    ]));
    const digits = (question, from, to, set) => ({ menu: true, status: false, draw: () => [h("div", { class: "heading" }, question), h("div", { class: "numbers" }, Array.from({ length: to - from + 1 }, (_, i) => from + i).map((n) => h("button", { type: "button", class: state.number.n === n ? "sel" : "", onclick: () => { set(n); pop(2); } }, String(n))))], key: (k) => { if (/^\d$/.test(k)) { const n = k === "0" && to === 10 ? 10 : Number(k); if (n >= from && n <= to) { set(n); pop(2); } return true; } return false; } });
    const systemSettings = screened(() => list([
      ["Contrast", screened(() => ({ menu: true, status: false, draw: () => [h("div", { class: "heading" }, "Contrast"), h("div", { class: "contrast" }, [1, 2, 3, 4, 5].map((n) => h("button", { type: "button", class: n <= state.contrast ? "on" : "", "aria-label": `Contrast ${n}`, onclick: () => { keep({ contrast: n }); paint(); } }))), h("div", { class: "split" }, h("span", {}, "Light \u25c0"), h("span", {}, "\u25b6 Dark"))], key: (k) => { if (k !== "left" && k !== "right") return ["ok", "enter"].includes(k) ? pop() : false; keep({ contrast: Math.max(1, Math.min(5, state.contrast + (k === "right" ? 1 : -1))) }); return true; } }))],
      choice("MultiLine Font", [[false, "Normal Font"], [true, "Small Font"]], () => Boolean(state.small), (small) => keep({ small })),
      choice("Show Option Num", [[true, "On"], [false, "Off"]], () => state.option, (option) => keep({ option })),
    ]));
    const sure = (question, act) => screened(() => list([["Yes", () => { act(); stack = [home()]; paint(); return "stay"; }], ["Cancel", () => { pop(2); return "stay"; }]], { title: question }));
    const fresh = (all) => { const old = { vars: state.vars, ans: state.ans, preAns: state.preAns, contrast: state.contrast, wide: state.wide }; for (const k of Object.keys(state)) delete state[k]; keep({ ...START(), ...(all ? { wide: old.wide } : old) }); };
    const reset = screened(() => list([["Settings & Data", sure("Reset Settings & Data?", () => fresh(false))], ["Variable Memory", sure("Clear Memory?", () => keep({ vars: {}, ans: undefined, preAns: undefined }))], ["Initialize All", sure("Initialize All?", () => fresh(true))]]));

    // Writing ------------------------------------------------------------------------------------------
    /** What a key does to a line. False if it is no key for writing. */
    const write = (line, k) => {
      if (k === "erase") line.erase();
      else if (k === "insert") over = !over && state.input === "line";
      else if (k === "left") { if (!line.left()) line.at = line.row.length; } else if (k === "right") { if (!line.right()) line.at = 0; }
      else if (NAV.has(k)) return false;
      else if (k === "\u00b0") {
        // Degrees, then minutes, then seconds: the key is always the same
        const before = line.rowAt().slice(0, line.at).filter((c) => !/^[\d.]$/.test(c)).pop();
        line.type({ "\u00b0": "\u2032", "\u2032": "\u2033" }[before] || "\u00b0");
      } else {
        const keys = k?.t === "e10" && state.tenPower ? ["\u00d7", "1", "0", T("pow")] : [k].flat();
        for (const one of keys) for (const key of [state.input === "line" && typeof one === "object" ? IN_LINE[one.t] ?? one : one].flat()) { if (over && state.input === "line" && line.at < line.rowAt().length) line.rowAt().splice(line.at, 1); line.type(key); }
      }
      return true;
    };
    const lineView = (line, cls = "") => { const el = h("div", { class: `line ${cls} ${over ? "over" : ""}` }); line.draw(el); el.addEventListener("caret", () => paint()); return el; };
    /** One value or formula to type: "A=", "f(x)=" */
    const ask = (label, done, start = []) => { const line = new Line(start); return { type: true, line, draw: () => h("div", { class: "prompt" }, h("span", { class: "nk" }, label), lineView(line)), key: (k) => { if (k === "enter" || k === "ok") { try { done(line.row); } catch (e) { fail(e); } return true; } if (k === "clear" && !line.empty) { line.set([]); return true; } return write(line, k); } }; };

    // Calculate, Complex, and the calculation screens of Statistics and Vector
    const operators = new Set(["+", "-", "\u00d7", "\u00f7", "\u00b2", "\u207b\u00b9", "nPr", "nCr", "!", "%", "\u2022", "\u2220", ...RELATIONS]);
    const calculation = (name, options = {}) => {
      const line = new Line(options.start || []), mine = () => state.history.filter((e) => e.app === name);
      let at = null, eng = false, undo = [];
      const shown = () => (at === null ? null : mine()[at]);
      const edit = (end) => { const e = shown(); at = null; eng = false; line.set(e.row); if (!end) { line.at = 0; line.path = []; } };
      const run = (row, how) => {
        const isTrue = state.verify && ["calc", "complex"].includes(name) ? verify(row, env()) : undefined, v = isTrue === undefined ? work(row) : { truth: isTrue, ...num(Number(isTrue), 0, X.whole(Number(isTrue))) };
        const sexa = row.includes("\u00b0") && !row.some((c) => typeof c === "string" && c.endsWith("(") && c.length > 1), e = { row: new Line(row).copy(), v: pack(v), app: name, ...(how ? { how } : sexa && !v.im && !v.v ? { how: "sexa" } : {}) };
        keep({ history: [...state.history, e].slice(-90), ...(v.v ? { vctAns: v.v } : { preAns: state.ans, ans: pack(num(v.re, v.im, v.x)) }), vars: v.pair ? { ...state.vars, x: pack(v.pair[2]), y: pack(v.pair[3]) } : state.vars });
        at = mine().length - 1;
        line.set([]);
        undo = [];
        if (v.v) push(vectorAnswer());
      };
      const format = (how) => { const e = shown(); if (!e) return; e.how = how; e.shift = 0; eng = how === "eng"; keep(); };
      const flip = () => { const e = shown(); format(e.how === "decimal" || (!e.how && state.output === "decimal") ? "exact" : "decimal"); };
      const formatMenu = () => { const e = shown(), v = e && unpack(e.v), all = e ? formats(v) : [], order = ["standard", "decimal", "improper", "mixed", "prime", "recurring", "rect", "polar", "eng", "sexa"]; if (all.length > 2 || v?.x) push(list(order.map((o) => all.find(([id]) => id === o)).filter(Boolean).map(([id, n]) => [id === "standard" ? [T2("frac"), "\u03c0", "\u221a", "(Standard)"] : n, () => format(id)]))); };
      const hold = (e, element) => { let timer = null, moved; element.addEventListener("pointerdown", (d) => { moved = [d.clientX, d.clientY]; timer = setTimeout(() => { timer = "held"; at = mine().indexOf(e); choose(element, e); }, 480); }); element.addEventListener("pointermove", (m) => { if (timer && timer !== "held" && Math.hypot(m.clientX - moved[0], m.clientY - moved[1]) > 8) { clearTimeout(timer); timer = "scroll"; } }); element.addEventListener("pointerup", () => { if (timer !== "held" && timer !== "scroll") { clearTimeout(timer); at = mine().indexOf(e); flip(); paint(); } timer = null; }); };
      const entry = (e, i) => {
        const v = unpack(e.v), out = h("div", { class: "out", role: "button", tabIndex: -1, "aria-label": "Result" }, result(v, e.how, e.shift), eng && at === i && h("span", { class: "nk arrows" }, "\u25c0\u25b6"));
        hold(e, out);
        return h("div", { class: "entry" }, h("div", { class: "asked", onclick: (c) => { at = i; edit(true); paint(); c.stopPropagation(); } }, draw(e.row)), out);
      };
      return {
        app: options.root ? undefined : name, type: true, stay: !options.sub, line, name, cls: state.input === "line" || ["stat", "vector"].includes(name) ? `calc ${state.small ? "small" : ""} lines` : "calc",
        history: mine, shown, reset: () => { line.set([]); at = null; }, last: () => shown() || mine()[mine().length - 1],
        put: (row) => { if (at !== null) { at = null; line.set([]); } for (const k of row) line.type(k); },
        more: () => { const n = mine().length; return h("span", { class: "arrows" }, (at === null ? n : at) > 0 ? "\u25b2" : "", at !== null && at < n - 1 ? "\u25bc" : ""); },
        draw: () => { const all = mine(), upto = at === null ? all.length : at + 1; return [...all.slice(Math.max(0, upto - 12), upto).map((e, k) => entry(e, Math.max(0, upto - 12) + k)), at === null && h("div", { class: "entry now" }, lineView(line), line.empty && options.note?.())]; },
        after: () => { view.scrollTop = view.scrollHeight; },
        key: (k) => {
          const all = mine();
          if (k === "tools") { push(list([["Undo", () => { const old = undo.pop(); if (old) { at = null; line.set(old.row); line.path = old.path; line.at = old.at; } }], ["calc", "complex"].includes(name) && [state.verify ? "Verify OFF" : "Verify ON", () => { keep({ verify: !state.verify }); }], ...(options.tools?.() || [])])); return true; }
          if (at !== null) {
            if (eng && (k === "left" || k === "right")) { const e = shown(); e.shift = (e.shift || 0) + (k === "right" ? 1 : -1); keep(); return true; }
            if (eng && ["ok", "back", "clear"].includes(k)) { eng = false; return true; }
            if (["left", "right", "back"].includes(k)) { edit(k !== "right"); return true; }
            if (k === "up" || k === "down" || k === "pageup" || k === "pagedown") { at = Math.max(0, Math.min(all.length - 1, at + (k.endsWith("up") ? -1 : 1))); eng = false; return true; }
            if (k === "enter" || k === "ok" || k === "decimal") { const { row } = shown(); try { run(row, k === "decimal" ? "decimal" : null); } catch (e) { edit(true); fail(e); } return true; }
            if (k === "format") { if (state.formatMenu) formatMenu(); else flip(); return true; }
            if (k === "formats") { if (state.formatMenu) flip(); else formatMenu(); return true; }
            if (k === "clear" || k === "on") { at = null; line.set([]); return true; }
            if (k === "erase") { edit(true); return true; }
            if (NAV.has(k)) return false;
            const vector = Boolean(shown().v.v), before = shown().row, verified = shown().v.truth !== undefined && RELATIONS.includes(k);
            at = null;
            line.set(verified ? before.slice(before.findLastIndex((c) => RELATIONS.includes(c)) + 1) : operators.has(k) || ["pow", "e10"].includes(k?.t) ? [vector ? "VctAns" : "Ans"] : []);
          }
          if (k === "up" || k === "down") { if (!line.vertical(k === "up" ? -1 : 1) && k === "up" && all.length) at = all.length - 1; return true; }
          if (k === "enter" || k === "ok" || k === "decimal") { if (line.empty) return true; try { run(line.row, k === "decimal" ? "decimal" : null); } catch (e) { fail(e); } return true; }
          if (k === "clear" || k === "on") { if (line.empty) return !options.sub; undo.push({ row: line.copy(), path: line.path, at: line.at }); line.set([]); return true; }
          if (NAV.has(k) && !["erase", "insert", "left", "right"].includes(k)) return false;
          if (!["left", "right"].includes(k)) undo = [...undo.slice(-60), { row: line.copy(), path: line.path, at: line.at }];
          // An operator at the start goes on with the last result
          if (line.empty && all.length && k !== "-" && (operators.has(k) || ["pow", "e10"].includes(k?.t))) line.type("Ans");
          return write(line, k);
        },
        choose: (anchor) => { const e = shown() || all0(); if (e) choose(anchor, e); },
      };
      function all0() { const all = mine(); at = all.length ? all.length - 1 : null; return shown(); }
      function choose(anchor, e) {
        const v = unpack(e.v);
        menu(anchor, [{ label: "Use This Result", action: () => { at = null; line.set([]); for (const k of rowOf(v)) line.type(k); paint(); } }, { icon: "copy", label: "Copy", action: () => { copyText(textual(v, e)); toast("Copied."); } }, { label: "Put on the Page", action: () => insert(`${textOf(e.row)} = ${textual(v, e)}`) }, "-", ...formats(v).map(([how, n]) => ({ label: n, checked: (e.how || "standard") === how, action: () => { format(how); paint(); } }))]);
      }
    };
    const T2 = (t) => ({ t, a: [["\u25aa"], ["\u25aa"]] });

    // VARIABLE, FUNCTION, the list of the catalog
    const variables = () => {
      let sel = 0;
      const value = (n) => (state.vars[n] ? unpack(state.vars[n]) : num(0, 0, X.whole(0))), back = () => { base(); };
      const act = (i) => { sel = i; const n = VARIABLES[i]; push(list([["Recall", () => { stack = stack.filter((s) => s !== me); base(); top().key(n); }], ["Store", () => { const cell = under().value?.(); if (cell === undefined && (!state.ans || state.ans.v)) return; keep({ vars: { ...state.vars, [n]: cell === undefined ? state.ans : pack(num(cell, 0, Number.isInteger(cell) ? X.whole(cell) : null)) } }); stack.pop(); paint(); return "stay"; }], ["Edit", screened(() => editor(n))]])); };
      const under = () => stack[stack.indexOf(me) - 1] || top(), editor = (n, first) => { const s = ask(`${n}=`, (row) => { const v = work(row); keep({ vars: { ...state.vars, [n]: pack(v) } }); while (top() !== me) stack.pop(); paint(); }); if (first) s.key(first); return { ...s, menu: true }; };
      const me = {
        menu: true, status: false, cls: "vars", draw: () => VARIABLES.map((n, i) => h("button", { type: "button", class: i === sel ? "cell sel" : "cell", "aria-label": `Variable ${n}`, onclick: () => { act(i); } }, h("span", { class: /[xyz]/.test(n) ? "nvar" : "" }, n), "=", h("span", {}, digitsOf(value(n).re, { kind: "Norm1" }).filter((p) => p !== null).join("\u00d710^").replace("-", "\u2212")), value(n).im ? "+\u2026" : "")),
        key: (k) => { if (k === "up") sel = Math.max(0, sel - 2); else if (k === "down") sel = Math.min(8, sel + 2); else if (k === "left") sel = Math.max(0, sel - 1); else if (k === "right") sel = Math.min(8, sel + 1); else if (k === "ok" || k === "enter") act(sel); else if (k === "variable") back(); else if (typeof k === "string" && /^[\d.\-]$/.test(k)) push(editor(VARIABLES[sel], k)); else return false; return true; },
      };
      return me;
    };
    const define = (n) => screened(() => ({ ...ask(`${n}(x)=`, (row) => { if (row.length) parse(row); keep({ [n]: new Line(row).copy() }); stack = stack.filter((s) => !s.defines); base(); for (const s of stack) s.refresh?.(); paint(); }, state[n]), defines: n }));
    const functions = () => { const inside = stack.find((s) => s.defines)?.defines; return list(inside ? [[inside === "f" ? "g(x)" : "f(x)", inside === "f" ? "g(" : "f("]] : [["f(x)", "f("], ["g(x)", "g("], ["Define f(x)", define("f")], ["Define g(x)", define("g")]]); };
    const catalogList = () => {
      const flat = (o) => (Array.isArray(o) ? o : Object.entries(o)).filter(Boolean).flatMap(([n, k]) => (Array.isArray(k) ? flat(k) : k && typeof k === "object" && !k.t ? flat(k) : [[n, k]])), all = flat(Object.values(catalog(state, app())).flat().filter(Boolean)), keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "+", "-", "\u00d7", "\u00f7", "."];
      const names = { sum: "\u03a3(", prod: "\u03a0(", logb: "logab(", abs: "Abs(", rec: "x\u0305", sqrt: "\u221a(", root: "\u02e3\u221a(", pow: "^(" };
      let page = 0;
      const last = Math.ceil(all.length / 15) - 1;
      return { menu: true, status: false, cls: "catalog-list", draw: () => all.slice(page * 15, page * 15 + 15).map(([, k], i) => h("button", { type: "button", class: "cell", onclick: () => type(k) }, h("span", { class: "no" }, keys[i].replace("-", "\u2212")), typeof k === "object" ? names[k.t] : draw([k]))), key: (k) => { const i = keys.indexOf(k); if (i >= 0) { const item = all[page * 15 + i]; if (item) type(item[1]); return true; } if (["down", "right", "pagedown"].includes(k)) page = Math.min(last, page + 1); else if (["up", "left", "pageup"].includes(k)) page = Math.max(0, page - 1); else return false; return true; } };
    };

    // Editors with cells ----------------------------------------------------------------------------------
    /**
     * `columns`: [{ name, get(row), set(row, value) }]. Typing goes to the line at the bottom, EXE puts it
     * into the cell and goes on to the next one.
     */
    const grid = ({ columns, count, most, title, done, tools, remove, note, name, stay = true, vector = false, entered }) => {
      let r = 0, c = 0, line = null;
      const rows = () => Math.min(most, count() + (vector ? 0 : 1)), here = () => columns()[c]?.get(r);
      const put = () => { const v = real(line.row), was = [r, c]; line = null; const said = columns()[c].set(r, v); if (said?.draw) push(said); if (r < most - 1 && (!vector || r < count() - 1)) r++; entered?.(...was); };
      const me = {
        app: name, type: true, stay, cls: "grid-view", value: () => (here() === "" || here() === undefined ? undefined : Number(here())), refresh: () => {}, at: () => [r, c], go: (row, col = c) => { r = row; c = col; },
        draw: () => {
          const cols = columns(), n = 4, from = Math.max(0, Math.min(r - 1, rows() - n)), value = here();
          return [
            h("div", { class: `cells ${vector ? "vector" : ""}`, style: { gridTemplateColumns: vector ? "auto" : `calc(var(--u) * 46) repeat(${cols.length}, calc(var(--u) * ${cols.length > 2 ? 118 : 124}))` } }, !vector && [h("span"), ...cols.map((col) => h("span", { class: "col" }, Array.isArray(col.name) ? draw(col.name) : col.name))],
              Array.from({ length: vector ? count() : n }, (_, i) => (vector ? i : from + i)).flatMap((row) => [!vector && h("span", { class: "row-no" }, String(row + 1)), ...cols.map((col, k) => h("button", { type: "button", class: `${row === r && k === c ? "sel" : ""} ${k === cols.length - 1 ? "last" : ""}`, "aria-label": `${typeof col.label === "string" ? col.label : col.name} ${row + 1}`, onclick: () => { if (row < rows()) { if (line) { try { put(); } catch (e) { return fail(e); } } r = row; c = k; paint(); } } }, short(col.get(row))))])),
            title && h("div", { class: "aside" }, title()),
            h("div", { class: "below" }, line ? lineView(line) : value !== "" && value !== undefined ? h("span", { class: "right" }, decimalPart(Number(value))) : note?.() || ""),
          ];
        },
        key: (k) => {
          if (k === "tools" && tools) { push(list(tools(me))); return true; }
          if (line) {
            if (k === "enter" || k === "ok" || k === "up" || k === "down") { try { const up = k === "up"; put(); if (up) r = Math.max(0, r - 2); } catch (e) { fail(e); } return true; }
            if (k === "clear" || k === "back") { line = null; return true; }
            return write(line, k);
          }
          if (k === "up") r = Math.max(0, r - 1); else if (k === "down") r = Math.min(rows() - 1, r + 1); else if (k === "left") c = Math.max(0, c - 1); else if (k === "right") c = Math.min(columns().length - 1, c + 1);
          else if (k === "pageup") r = Math.max(0, r - 4); else if (k === "pagedown") r = Math.min(rows() - 1, r + 4);
          else if (k === "enter") r = Math.min(rows() - 1, r + 1);
          else if (k === "ok") { const next = done?.(); if (next?.draw) push(next); }
          else if (k === "erase") { remove?.(r); r = Math.min(r, rows() - 1); }
          else if (NAV.has(k)) return false;
          else { line = new Line(); write(line, k); }
          return true;
        },
      };
      return me;
    };
    /** Values one after the other, and [Execute]. */
    const form = (title, fields, execute) => {
      let sel = 0, line = null;
      const put = () => { fields[sel].set(real(line.row)); line = null; sel++; };
      return {
        type: true, cls: "form", value: () => Number(fields[sel]?.get()),
        draw: () => [h("div", { class: "heading" }, title), fields.map((f, i) => h("button", { type: "button", class: i === sel ? "item sel" : "item", "aria-label": f.name, onclick: () => { if (line) { try { put(); } catch (e) { return fail(e); } } sel = i; paint(); } }, h("span", { class: "field" }, f.name), ":", i === sel && line ? lineView(line) : h("span", {}, String(f.get()).replace("-", "\u2212")))), h("button", { type: "button", class: sel === fields.length ? "item sel" : "item", onclick: () => { sel = fields.length; try { if (line) put(); execute(); } catch (e) { fail(e); } } }, "Execute")],
        after: () => reveal(view.querySelector(".sel"), view),
        key: (k) => {
          if (line && !["enter", "ok", "up", "down", "clear", "back"].includes(k)) return write(line, k);
          try { if (line && ["enter", "ok", "down"].includes(k)) { put(); return true; } } catch (e) { fail(e); return true; }
          if (line) { line = null; return true; }
          if (k === "up") sel = Math.max(0, sel - 1); else if (k === "down") sel = Math.min(fields.length, sel + 1);
          else if (k === "enter" || k === "ok") { if (sel === fields.length) { try { execute(); } catch (e) { fail(e); } } else sel++; }
          else if (NAV.has(k) && k !== "erase") return false; else if (sel < fields.length) { line = new Line(); write(line, k); }
          return true;
        },
      };
    };
    const values = (rows, title) => { let from = 0; return { cls: "values", draw: () => [title && h("div", { class: "heading" }, title), h("div", { class: "pairs" }, rows.flatMap(([n, v]) => [h("span", {}, Array.isArray(n) ? draw(n) : n), h("span", {}, "=", Number.isFinite(v) ? decimalPart(v) : "ERROR")]))], after: () => { view.scrollTop = from; }, key: (k) => { if (["down", "pagedown", "up", "pageup"].includes(k)) { from = Math.max(0, Math.min(view.scrollHeight - view.clientHeight, view.scrollTop + (k.endsWith("down") ? 1 : -1) * view.clientHeight * (k.startsWith("page") ? 0.9 : 0.3))); return true; } if (["ok", "enter", "back", "clear"].includes(k)) { stack.pop(); base(); return true; } return false; } }; };

    // Statistics -------------------------------------------------------------------------------------------
    const regressions = (then) => list(Object.entries(REGRESSIONS).map(([k, n]) => [n.replaceAll(" ", ""), Object.assign(() => { keep({ stat: { ...state.stat, kind: k } }); return then(); }, { screen: false })]));
    const regressionResults = () => { const { xs, ys, freq } = numbers(), r = regression(state.stat.kind, xs, ys, freq); return values(r ? [["a", r.a], ["b", r.b], r.c !== undefined ? ["c", r.c] : ["r", r.r]] : [["a", NaN], ["b", NaN]], REGRESSIONS[state.stat.kind].replaceAll(" ", "")); };
    const allResults = () => { const { xs, ys, freq } = numbers(), side = (o, q) => ["mean", "sum", "sum2", "var", "sd", "svar", "ssd"].map((k) => [[`stat:${q}${k}`], o[k]]); if (!state.stat.two) { const o = oneVariable(xs, freq); return values([...side(o, ""), ["n", o.n], ["min(x)", o.min], ["Q\u2081", o.q1], ["Med", o.med], ["Q\u2083", o.q3], ["max(x)", o.max]]); } const o = twoVariable(xs, ys, freq); return values([...side(o.x, ""), ["n", o.n], ...side(o.y, "y"), ...["xy", "x3", "x2y", "x4"].map((k) => [[`stat:${k}`], o[k]]), ["min(x)", o.x.min], ["max(x)", o.x.max], ["min(y)", o.y.min], ["max(y)", o.y.max]]); };
    const statCalc = () => calculation("stat", { sub: true, tools: () => [[state.stat.two ? "2-Var Results" : "1-Var Results", screened(allResults)], state.stat.two && ["Reg Results", screened(regressionResults)], state.stat.two && ["Select Reg Type", screened(() => regressions(() => null))]] });
    const statistics = () => {
      const { stat } = state, change = (values) => keep({ stat: { ...state.stat, ...values } }), names = () => [["x", 0], ...(state.stat.two ? [["y", 1]] : []), ...(state.stat.freq ? [["Freq", 2]] : [])];
      const start = (two) => screened(() => { if (stat.two !== two) change({ two }); return editor(); });
      const editor = () => grid({
        name: "stat", most: [160, 80, 53][names().length - 1], count: () => state.stat.rows.length, columns: () => names().map(([n, i]) => ({ name: n === "Freq" ? n : [n], label: n, get: (r) => state.stat.rows[r]?.[i] ?? "", set: (r, v) => { while (state.stat.rows.length <= r) state.stat.rows.push(["", "", "1"]); state.stat.rows[r][i] = String(v); if (i === 0 && state.stat.two && state.stat.rows[r][1] === "") state.stat.rows[r][1] = "0"; keep(); } })),
        done: () => (state.stat.rows.length ? list([[state.stat.two ? "2-Var Results" : "1-Var Results", screened(allResults)], state.stat.two && ["Reg Results", screened(() => regressions(regressionResults))], ["Statistics Calc", screened(() => (state.stat.two ? regressions(statCalc) : statCalc()))]]) : null),
        remove: (r) => { state.stat.rows.splice(r, 1); keep(); },
        tools: (me) => [["Frequency", screened(() => list([["On", () => change({ freq: true }), state.stat.freq], ["Off", () => { change({ freq: false }); me.go(0, 0); }, !state.stat.freq]]))], ["Sort", screened(() => list(names().flatMap(([n, i]) => [["Ascending", 1], ["Descending", -1]].map(([w, way]) => [`${n} ${w}`, () => { change({ rows: [...state.stat.rows].sort((a, b) => way * (Number(a[i]) - Number(b[i]))) }); me.go(0); }]))))], ["Edit", screened(() => list([["Insert Row", () => { state.stat.rows.splice(me.at()[0], 0, ["0", "0", "1"]); keep(); }], ["Delete All", () => { change({ rows: [] }); me.go(0, 0); }]]))]],
      });
      return { ...list([["1-Variable", start(false)], ["2-Variable", start(true)]]), app: "stat", menu: false };
    };

    // Distribution -----------------------------------------------------------------------------------------
    const distribution = () => {
      const ask1 = (name, many) => {
        const kind = DISTRIBUTIONS[name], fields = kind.ask.filter((k) => !(many && k === "x")).map((k) => ({ name: k, get: () => state.dist.values[k] ?? (k === "\u03c3" ? 1 : 0), set: (v) => { state.dist.values = { ...state.dist.values, [k]: v }; keep(); } }));
        return form(name, fields, () => {
          const v = Object.fromEntries(fields.map((f) => [f.name, f.get()]));
          if (!many) { const p = kind.find(v); keep({ ans: pack(num(p)) }); return push({ cls: "result", type: true, value: () => p, draw: () => [h("div", { class: "nk" }, name === "Inverse Normal" ? "xInv=" : "p="), h("div", { class: "out" }, decimalPart(p))], key: (k) => { if (["ok", "enter"].includes(k)) { pop(); return true; } return false; } }); }
          state.dist.ps = state.dist.xs.map((x) => { try { return kind.find({ ...v, x: Number(x) }); } catch { return NaN; } });
          keep();
          stack.pop();
          top().go?.(0, 0);
          paint();
        });
      };
      const xs = (name) => { state.dist.ps = null; return grid({ most: 45, stay: false, count: () => state.dist.xs.length, columns: () => [{ name: ["x"], label: "x", get: (r) => state.dist.xs[r] ?? "", set: (r, v) => { state.dist.xs[r] = v; state.dist.ps = null; keep(); } }, { name: "P", get: (r) => state.dist.ps?.[r] ?? "", set: () => {} }], title: () => name, done: () => (state.dist.xs.length ? ask1(name, true) : null), remove: (r) => { state.dist.xs.splice(r, 1); state.dist.ps = null; keep(); }, tools: (me) => [["Edit", screened(() => list([["Insert Row", () => { state.dist.xs.splice(me.at()[0], 0, 0); state.dist.ps = null; keep(); }], ["Delete All", () => { state.dist.xs = []; state.dist.ps = null; keep(); me.go(0, 0); }]]))]] }); };
      return { ...list(Object.keys(DISTRIBUTIONS).map((n) => [n, DISTRIBUTIONS[n].list ? screened(() => list([["List", screened(() => xs(n))], ["Variable", screened(() => ask1(n, false))]])) : screened(() => ask1(n, false))])), app: "dist", menu: false };
    };

    // Table ------------------------------------------------------------------------------------------------
    const table = () => {
      const shownF = () => ["f", "g"].filter((k) => (state.table.type || "fg").includes(k)), most = () => (shownF().length > 1 ? 30 : 45), change = (values) => keep({ table: { ...state.table, ...values } }), typed_ = {};
      const exactly = (x) => num(Number(x), 0, /e/.test(String(x)) ? null : Number(x) < 0 ? X.neg(X.decimal(String(-Number(x)))) : X.decimal(String(Number(x))));
      const compute = (k, r) => { const x = state.table.xs[r]; if (x === undefined || x === "" || !state[k].length) return ""; if (state.verify) return typed_[`${k}${r}`] ?? ""; try { const e = env(); return evaluate(parse(state[k]), { ...e, vars: { ...e.vars, x: exactly(x) } }).re; } catch { return NaN; } };
      const said = (yes) => ({ menu: true, draw: () => [h("div", { class: "big" }, yes ? "True" : "False"), h("button", { type: "button", class: "item sel", onclick: () => press("ok") }, "OK")], key: (k) => { if (["ok", "enter", "back", "clear"].includes(k)) pop(); } });
      const range = screened(() => form("Table Range", [["Start", "from"], ["End", "to"], ["Step", "step"]].map(([name, k]) => ({ name, get: () => state.table[k], set: (v) => change({ [k]: String(v) }) })), () => {
        const [from, to, step] = ["from", "to", "step"].map((k) => Number(state.table[k])), count = step ? Math.floor((to - from) / step + 1e-9) + 1 : 0;
        if (count < 1 || count > most()) throw Object.assign(new Error(`Range ERROR: at most ${most()} rows`), { kind: "Range" });
        change({ xs: Array.from({ length: count }, (_, i) => String(Number((from + i * step).toPrecision(13)))) });
        keep({ vars: { ...state.vars, x: pack(exactly(state.table.xs[count - 1])) } });
        me.go(0, 0);
        base();
        while (top() !== me && stack.length > 1) stack.pop();
        paint();
      }));
      const me = grid({
        name: "table", get most() { return most(); }, count: () => state.table.xs.length,
        columns: () => [{ name: ["x"], label: "x", get: (r) => state.table.xs[r] ?? "", set: (r, v) => { state.table.xs[r] = String(v); keep(); } }, ...shownF().map((k) => ({ name: [`${k}`, "(", "x", ")"], label: `${k}(x)`, get: (r) => compute(k, r), set: (r, v) => { if (!state.verify) return null; const x = state.table.xs[r], e = env(), yes = Math.abs(evaluate(parse(state[k]), { ...e, vars: { ...e.vars, x: exactly(x) } }).re - v) < 1e-9 * Math.max(1, Math.abs(v)); if (yes) typed_[`${k}${r}`] = v; return said(yes); } }))],
        remove: (r) => { state.table.xs.splice(r, 1); keep(); }, note: () => (shownF().every((k) => !state[k].length) ? h("span", {}, `${shownF().map((k) => `${k}(x)`).join("/")}:None`) : ""), done: () => range(),
        tools: (m) => [["Table Range", range], ["Define f(x)/g(x)", screened(() => list([["Define f(x)", define("f")], ["Define g(x)", define("g")]]))], ["Table Type", screened(() => list([["fg", "f(x)/g(x)"], ["f", "f(x)"], ["g", "g(x)"]].map(([k, n]) => [n, () => { change({ type: k, xs: [] }); m.go(0, 0); }, (state.table.type || "fg") === k])))], ["Edit", screened(() => list([["Insert Row", () => { state.table.xs.splice(m.at()[0], 0, "0"); keep(); }], ["Delete All", () => { change({ xs: [] }); m.go(0, 0); }]]))], ["Recalculate", () => {}], [state.verify ? "Verify OFF" : "Verify ON", () => { keep({ verify: !state.verify }); }]],
      });
      return me;
    };

    // Vector -------------------------------------------------------------------------------------------------
    const NAMES = ["VctA", "VctB", "VctC", "VctD"];
    const vectorGrid = (label, get, set, tools) => ({ ...grid({ vector: true, stay: false, most: 3, count: () => get().length, columns: () => [{ name: label, label, get: (r) => get()[r], set: (r, v) => set?.(r, v) }], title: null, done: () => { pop(); }, tools }), heading: label });
    const vectorEditor = (name) => { const s = vectorGrid(name, () => state.vectors[name], (r, v) => { state.vectors[name][r] = v; keep(); }, () => [["Store", screened(() => list(NAMES.map((n) => [n, () => { keep({ vectors: { ...state.vectors, [n]: [...state.vectors[name]] } }); }])))]]), old = s.draw; s.draw = () => [h("div", { class: "vector-name" }, `${name}=`), ...old()]; return s; };
    const vectorAnswer = () => { const s = vectorGrid("VctAns", () => state.vctAns, null, () => [["Store", screened(() => list(NAMES.map((n) => [n, () => { keep({ vectors: { ...state.vectors, [n]: [...state.vctAns] } }); pop(); }])))], ["Define Vector", screened(vectorList)]]), old = s.draw, key = s.key; s.draw = () => [h("div", { class: "vector-name" }, "VctAns="), ...old()]; s.key = (k) => { if (k === "clear") { pop(); top().key("clear"); return true; } if (["ok", "back", "enter"].includes(k)) { pop(); return true; } if (NAV.has(k)) return key(k); pop(); top().key(k); return true; }; return s; };
    const vectorList = () => list(NAMES.map((n) => [`${n}:${state.vectors[n] ? state.vectors[n].length : "None"}`, screened(() => (state.vectors[n] ? list([["Edit", screened(() => vectorEditor(n))], ["Define New", screened(() => dimension(n))]]) : dimension(n)))]));
    const dimension = (n) => list([2, 3].map((d) => [`${d} Dimensions`, screened(() => { keep({ vectors: { ...state.vectors, [n]: Array(d).fill(0) } }); stack = stack.filter((s) => !s.menu); return vectorEditor(n); })]), { title: "Vector Dimension?" });
    const vector = () => { const s = calculation("vector"), key = s.key; s.key = (k) => { if (k === "tools") { push(vectorList()); return true; } return key(k); }; return s; };

    // Home ----------------------------------------------------------------------------------------------------
    const open = (id) => { keep({ app: id }); stack = [home(), { calc: () => calculation("calc"), complex: () => calculation("complex"), stat: statistics, dist: distribution, table, vector }[id]()]; paint(); };
    const home = () => {
      let sel = Math.max(0, APPS.findIndex(([id]) => id === state.app));
      return { status: false, stay: true, cls: "home", draw: () => APPS.map(([id, name], i) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 40 25"); s.innerHTML = APP_PICTURES[id]; return h("button", { type: "button", class: i === sel ? "sel" : "", "aria-label": name, onclick: () => open(id) }, state.option && h("span", { class: "no" }, String(i + 1)), s, h("span", {}, name)); }), key: (k) => { if (k === "left") sel = (sel + 5) % 6; else if (k === "right") sel = (sel + 1) % 6; else if (k === "up" || k === "down") sel = (sel + 3) % 6; else if (k === "ok" || k === "enter") open(APPS[sel][0]); else if (/^[1-6]$/.test(k)) open(APPS[k - 1][0]); else return k !== "settings" ? true : false; return true; } };
    };

    // Around the device --------------------------------------------------------------------------------------------
    const current = () => stack.findLast((s) => s.choose);
    const past = (anchor) => popover(anchor, (shut) => { const s = current(), all = state.history; return h("div", { class: "past" }, all.length ? [...all].reverse().map((e) => h("button", { type: "button", class: "entry", onclick: () => { shut(); if (app() !== e.app || !s) open(e.app); base(); const c = current(); if (!c) return; c.reset(); c.put(e.row); paint(); } }, draw(e.row), h("b", {}, result(unpack(e.v), e.how, e.shift)))) : h("p", { class: "info" }, "Empty."), all.length > 0 && button("Clear History", () => { keep({ history: [] }); for (const c of stack) c.reset?.(); shut(); paint(); }, { class: "entry danger" })); });
    const extras = (anchor) => menu(anchor, [{ icon: "gate", label: "Engineering (4.7k, R\u2225R)", action: () => other("circuit") }, { icon: "sliders", label: "Bits (hex, binary)", action: () => other("bits") }, "-", ...EXTRAS.map(([label, k]) => ({ label, action: () => { if (!top().type && !top().menu) return; type(k); } }))]);
    const other = (id) => { leave?.(); watch.disconnect(); keep({ other: id }); body.replaceChildren(); leave = others[id](body, () => { keep({ other: null }); leave?.(); leave = null; body.replaceChildren(root); watch.observe(body); fit(); paint(); }) || null; };
    strip.append(iconButton("history", "History", (e) => past(e.currentTarget)), iconButton("copy", "Copy Result", () => { const s = current(), e = s?.last(); if (!e) return; copyText(textual(unpack(e.v), e)); toast("Copied."); }), iconButton("insert", "Put on the Page", () => { const e = current()?.last(); if (e) insert(`${textOf(e.row)} = ${textual(unpack(e.v), e)}`); }), h("span", { class: "space" }), iconButton("plus", "More Functions", (e) => extras(e.currentTarget)), iconButton("rotate", "Wide or Tall", () => { keep({ wide: !root.classList.contains("wide") }); body.dispatchEvent(new CustomEvent("turnwindow", { bubbles: true, detail: { wide: state.wide } })); fit(); paint(); }));

    lcd.addEventListener("keydown", (e) => {
      const k = { Enter: "enter", Backspace: "erase", Delete: "erase", Escape: "clear", ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", PageUp: "pageup", PageDown: "pagedown", Home: "home", "*": "\u00d7", "/": T("frac"), ":": "\u00f7", "^": T("pow"), "!": "!", "%": "%", "=": state.verify ? "=" : "enter" }[e.key] ?? (/^[\d.+\-(),A-Fxyzei]$/.test(e.key) ? e.key : { p: "\u03c0", s: "sin(", c: "cos(", t: "tan(", r: T("sqrt"), l: "ln(" }[e.key] ?? null);
      if (k === null || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      press(k);
    });
    const watch = new ResizeObserver(() => { fit(); });
    watch.observe(body);
    body.replaceChildren(root);
    stack = [home()];
    if (state.app && APPS.some(([id]) => id === state.app)) open(state.app); else open("calc");
    if (state.other) other(state.other);
    fit();
    paint();
    lcd.focus({ preventScroll: true });
    return () => { leave?.(); watch.disconnect(); };
  };
}
