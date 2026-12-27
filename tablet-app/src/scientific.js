// The scientific calculator without its screen: what was typed is a row of keys and templates
// (fractions, roots, powers ...), and its value is found with the order of operations that
// school calculators use. Results are exact where possible.
import * as X from "./exact.js";

export class Wrong extends Error { constructor(kind, detail = "") { super(detail ? `${kind} ERROR: ${detail}` : `${kind} ERROR`); this.kind = kind; } }
const wrong = (kind, detail) => { throw new Wrong(kind, detail); };

// Values: { re, im, x } with the exact number x, if it is known, or { v: [..] } for a vector
export const num = (re, im = 0, x = null) => ({ re, im, x });
const exact = (x) => (x ? num(X.number(x), 0, x) : null);
const isVector = (a) => Array.isArray(a.v);
const real = (a, what = "a real number is needed") => { if (isVector(a) || Math.abs(a.im) > 1e-13 * Math.max(1, Math.abs(a.re))) wrong("Math", what); return a.re; };
const integer = (a) => { const v = real(a), n = Math.round(v); if (Math.abs(v - n) > 1e-9 * Math.max(1, Math.abs(v))) wrong("Argument", "a whole number is needed"); return n; };
const fits = (a) => { for (const v of a.v || [a.re, a.im]) if (!Number.isFinite(v) || Math.abs(v) >= 1e100) wrong("Math", "the result is too large or does not exist"); return a; };
const calm = (v) => (Math.abs(v) < 1e-15 ? 0 : v);

const add = (a, b, s = 1) => {
  if (isVector(a) || isVector(b)) { if (!isVector(a) || !isVector(b) || a.v.length !== b.v.length) wrong("Dimension"); return { v: a.v.map((v, i) => v + s * b.v[i]) }; }
  const x = a.x && b.x ? (s > 0 ? X.add(a.x, b.x) : X.sub(a.x, b.x)) : null, sum = (p, q) => { const v = p + s * q; return Math.abs(v) < 1e-14 * Math.max(Math.abs(p), Math.abs(q)) ? 0 : v; };
  return exact(x) || num(sum(a.re, b.re), sum(a.im, b.im));
};
const mul = (a, b) => {
  if (isVector(a) && isVector(b)) { if (a.v.length !== b.v.length) wrong("Dimension"); const [p, q] = [a.v, b.v].map((v) => [v[0], v[1], v[2] ?? 0]); return { v: [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]] }; }
  if (isVector(a)) return { v: a.v.map((v) => v * real(b)) };
  if (isVector(b)) return mul(b, a);
  return exact(a.x && b.x ? X.mul(a.x, b.x) : null) || num(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
};
const div = (a, b) => {
  if (isVector(b)) wrong("Math");
  const n = b.re * b.re + b.im * b.im;
  if (!n) wrong("Math", "division by zero");
  if (isVector(a)) return { v: a.v.map((v) => v / real(b)) };
  return exact(a.x && b.x ? X.div(a.x, b.x) : null) || (b.im || a.im ? num((a.re * b.re + a.im * b.im) / n, (a.im * b.re - a.re * b.im) / n) : num(a.re / b.re));
};
const neg = (a) => (isVector(a) ? { v: a.v.map((v) => -v) } : exact(a.x && X.neg(a.x)) || num(-a.re, -a.im));
const sizeOf = (a) => Math.hypot(a.re, a.im), angleOf = (a) => Math.atan2(a.im, a.re), polar = (r, t) => num(calm(r * Math.cos(t)), calm(r * Math.sin(t)));

function root(a, n, env) {
  if (!Number.isInteger(n) || n < 2) return power(a, num(1 / n), env);
  const found = exact(X.root(a.x, n));
  if (found) return found;
  if (a.im === 0) {
    if (a.re >= 0) return num(n === 2 ? Math.sqrt(a.re) : a.re ** (1 / n));
    if (n % 2) return num(-((-a.re) ** (1 / n)));
    if (!env.complex) wrong("Math", "an even root of a negative number");
    if (n === 2) return num(0, Math.sqrt(-a.re));
  }
  return polar(sizeOf(a) ** (1 / n), angleOf(a) / n);
}
function power(a, b, env) {
  if (isVector(a) || isVector(b)) wrong("Math");
  if (b.im) wrong("Math", "a real exponent is needed");
  if (!sizeOf(a)) { if (b.re <= 0) wrong("Math", b.re ? "division by zero" : "0 to the power 0"); return num(0, 0, X.whole(0)); }
  const q = b.x && X.rational(b.x);
  if (q && q.d === 1n) { const x = a.x && X.power(a.x, Number(q.n)); if (x) return exact(x); }
  if (q && q.d > 1n && q.d < 60n) { const r = root(a, Number(q.d), env); return q.n === 1n ? r : power(r, num(Number(q.n), 0, X.whole(q.n)), env); }
  if (Number.isInteger(b.re) && Math.abs(b.re) <= 500 && a.im) { let r = num(1); for (let i = 0; i < Math.abs(b.re); i++) r = mul(r, a); return b.re < 0 ? div(num(1), r) : r; }
  if (a.im === 0 && (a.re > 0 || Number.isInteger(b.re))) return num(a.re ** b.re);
  if (!env.complex) wrong("Math", "a root of a negative number");
  return polar(sizeOf(a) ** b.re, angleOf(a) * b.re);
}

const factorial = (n) => { if (n < 0 || n > 69) wrong("Math", "factorials work from 0 to 69"); let r = 1n; for (let i = 2n; i <= BigInt(n); i++) r *= i; return num(Number(r), 0, n < 25 ? X.whole(r) : null); };
const choose = (n, r, ordered) => { if (n < 0 || r < 0 || r > n || n >= 1e10) wrong("Math", "0 \u2264 r \u2264 n is needed"); let v = 1n; const k = BigInt(ordered ? r : Math.min(r, n - r)); if (k > 5000n) wrong("Math"); for (let i = 0n; i < k; i++) v = (v * (BigInt(n) - i)) / (ordered ? 1n : i + 1n); return num(Number(v), 0, X.whole(v)); };
const bigGcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; };
export const toRadians = (unit) => ({ D: Math.PI / 180, R: 1, G: Math.PI / 200 })[unit];

/** Prime factors up to ten digits: [[2, 3], [5, 1]] is 2 cubed times 5. */
export function factors(v) {
  if (!Number.isInteger(v) || v < 2 || v > 9999999999) return null;
  const list = [];
  for (let f = 2, rest = v; rest > 1; f += f > 2 ? 2 : 1) { if (f * f > rest) { list.push([rest, 1]); break; } let n = 0; while (rest % f === 0) { rest /= f; n++; } if (n) list.push([f, n]); }
  return list;
}

// Reading a row -------------------------------------------------------------------------------

/** Functions with a bracket and how many values they take. */
export const FUNCTIONS = {
  "sin(": 1, "cos(": 1, "tan(": 1, "asin(": 1, "acos(": 1, "atan(": 1, "sinh(": 1, "cosh(": 1, "tanh(": 1, "asinh(": 1, "acosh(": 1, "atanh(": 1, "ln(": 1, "log(": [1, 2], "Abs(": 1, "Rnd(": 1, "Int(": 1, "Intg(": 1, "GCD(": 2, "LCM(": 2,
  "\u221a(": 1, "\u03a3(": 3, "\u03a0(": 3, "RanInt(": 2, "Pol(": 2, "Rec(": 2, "f(": 1, "g(": 1, "Arg(": 1, "Conjg(": 1, "ReP(": 1, "ImP(": 1, "Angle(": 2, "UnitV(": 1, "P(": 1, "Q(": 1, "R(": 1,
};
const POST = new Set(["\u00b2", "\u00b3", "\u207b\u00b9", "!", "%", "\u00ba", "\u02b3", "\u1d4d"]), ESTIMATE = new Set(["\u25b8t", "x\u0302", "y\u0302", "x\u03021", "x\u03022"]);
export const RELATIONS = ["=", "\u2260", "<", ">", "\u2264", "\u2265"];
export const ENGINEERING = { E: 1e18, P: 1e15, T: 1e12, G: 1e9, M: 1e6, k: 1e3, m: 1e-3, "\u03bc": 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };
export const VARIABLES = ["A", "B", "C", "D", "E", "F", "x", "y", "z"];
const isDigit = (k) => typeof k === "string" && /^[\d.]$/.test(k);

export function parse(row) {
  let at = 0;
  const peek = () => row[at], fail = (detail) => wrong("Syntax", detail);
  const startsValue = (k) => k !== undefined && (typeof k === "object" ? !["pow", "e10", "rec"].includes(k.t) : isDigit(k) || k === "(" || k in FUNCTIONS || VARIABLES.includes(k) || ["\u03c0", "e", "i", "Ans", "PreAns", "Ran#"].includes(k) || k.startsWith("Vct") || k.startsWith("stat:"));
  const sum = () => { let left = product(); while (peek() === "+" || peek() === "-") left = { o: row[at++], a: left, b: product() }; return left; };
  const product = () => { let left = dot(); while (["\u00d7", "\u00f7", "\u00f7R"].includes(peek())) left = { o: row[at++], a: left, b: dot() }; return left; };
  const dot = () => { let left = counting(); while (peek() === "\u2022") { at++; left = { o: "\u2022", a: left, b: counting() }; } return left; };
  const counting = () => { let left = joined(); while (["nPr", "nCr", "\u2220"].includes(peek())) left = { o: row[at++], a: left, b: joined() }; return left; };
  // Without a sign between them things belong together more closely than with one: 1 / 2pi is 1 / (2pi)
  const joined = () => { let left = estimated(); while (startsValue(peek())) left = { o: "join", a: left, b: post() }; return left; };
  const estimated = () => { let left = signed(); while (ESTIMATE.has(peek())) left = { o: "post", k: row[at++], a: left }; return left; };
  const signed = () => { if (peek() === "-") { at++; return { o: "neg", a: signed() }; } if (peek() === "+") { at++; return signed(); } return fraction(); };
  /** In a line, 1\u231f3 is a third and 2\u231f1\u231f3 is two and a third. */
  const fraction = () => { const parts = [post()]; while (peek() === "\u231f") { at++; parts.push(post()); } if (parts.length > 3) fail(); return parts.length === 1 ? parts[0] : { t: parts.length === 2 ? "frac" : "mixed", a: parts }; };
  const post = () => {
    let left = single();
    for (;;) {
      const k = peek();
      if (POST.has(k)) { at++; left = { o: "post", k, a: left }; }
      else if (typeof k === "string" && k.startsWith("eng:")) { at++; left = { o: "eng", k: k.slice(4), a: left }; }
      else if (k === "^(") { at++; const b = sum(); if (peek() === ")") at++; else if (at < row.length) fail("a bracket is missing"); left = { o: "^", a: left, b }; }
      else if (k === "\u02e3\u221a(") { at++; const b = sum(); if (peek() === ")") at++; else if (at < row.length) fail("a bracket is missing"); left = { t: "root", a: [left, b] }; }
      else if (typeof k === "object" && k.t === "pow") { at++; left = { o: "^", a: left, b: parse(k.a[0]) }; }
      else if (typeof k === "object" && k.t === "e10") { at++; left = { o: "\u00d7", a: left, b: { o: "^", a: { n: "10" }, b: parse(k.a[0]) } }; }
      else if (k === "\u00b0") left = sexagesimal(left);
      else return left;
    }
  };
  /** 2 degrees 30 minutes 15 seconds */
  const sexagesimal = (degrees) => {
    const parts = [degrees];
    at++;
    while (isDigit(peek()) && parts.length < 3) { parts.push(digits()); if (!["\u00b0", "\u2032", "\u2033"].includes(peek())) fail("a sign for minutes or seconds is missing"); at++; }
    return { o: "dms", parts };
  };
  const digits = () => { let text = ""; while (isDigit(peek())) text += row[at++]; const more = typeof peek() === "object" && peek().t === "rec" ? row[at++].a[0].join("") : null; if (!/^(\d+\.?\d*|\.\d+)$/.test(text) || (more !== null && (!text.includes(".") || !/^\d+$/.test(more)))) fail(more === null ? "" : "the period of a recurring decimal comes after the decimal point"); return more === null ? { n: text } : { n: text, period: more }; };
  const single = () => {
    const k = peek();
    if (k === undefined) fail("something is missing at the end");
    if (isDigit(k)) return digits();
    at++;
    if (typeof k === "object") { if (k.t === "rec") fail("a recurring decimal starts with a number and a point"); if (k.a.some((r) => !r.length)) fail("a box is still empty"); return { t: k.t, a: k.a.map(parse) }; }
    if (k === "(") { const inside = sum(); if (peek() === ")") at++; else if (at < row.length) fail("a bracket is missing"); return inside; }
    if (k in FUNCTIONS) {
      const args = [sum()], many = [FUNCTIONS[k]].flat();
      while (peek() === ",") { at++; args.push(sum()); }
      if (peek() === ")") at++; else if (at < row.length) fail("a bracket is missing");
      if (!many.includes(args.length)) fail(`${k}) needs ${many.join(" or ")} value${many[0] > 1 ? "s" : ""}`);
      return { f: k, a: args };
    }
    if (VARIABLES.includes(k) || ["Ans", "PreAns", "\u03c0", "e", "i", "Ran#"].includes(k) || k.startsWith("Vct") || k.startsWith("stat:")) return { name: k };
    return fail();
  };
  const tree = sum();
  if (at < row.length) fail();
  return tree;
}

/** "Verify": whether 4 = root 16, or 3 < pi < 4. Returns true or false. */
export function verify(row, env) {
  const signs = [], parts = [[]];
  let depth = 0;
  for (const k of row) {
    if (typeof k === "string" && k.endsWith("(")) depth++; else if (k === ")") depth--;
    if (depth <= 0 && RELATIONS.includes(k)) { signs.push(k); parts.push([]); } else parts[parts.length - 1].push(k);
  }
  if (!signs.length) wrong("Syntax", "a sign such as = or < is needed");
  const has = (list) => signs.some((k) => list.includes(k)), less = ["<", "\u2264"], more = [">", "\u2265"];
  if ((has(less) && has(more)) || (has(["\u2260"]) && (has(less) || has(more)))) wrong("Syntax", "these signs cannot stand in one line");
  const values = parts.map((part) => evaluate(parse(part), env));
  return signs.every((sign, i) => {
    const [a, b] = [values[i], values[i + 1]], exactly = a.x && b.x ? X.sub(a.x, b.x) : null, same = exactly ? X.isZero(exactly) : Math.hypot(a.re - b.re, (a.im || 0) - (b.im || 0)) <= 1e-12 * Math.max(1, Math.hypot(a.re, a.im));
    if (sign === "=") return same;
    if (sign === "\u2260") return !same;
    if (a.im || b.im) wrong("Math", "complex numbers have no order");
    return sign === "\u2264" ? same || a.re < b.re : sign === "\u2265" ? same || a.re > b.re : !same && (sign === "<" ? a.re < b.re : a.re > b.re);
  });
}

// Calculating ---------------------------------------------------------------------------------

/**
 * `env`: { unit: "D" | "R" | "G", complex, vars: { A: value ... }, ans, preAns, f, g (rows),
 * vectors, stat (function of a name), round (as the display shows it) }
 */
export function evaluate(tree, env) {
  const k = toRadians(env.unit || "D"), go = (n) => fits(value(n));
  const at = (body, x) => evaluate(body, { ...env, vars: { ...env.vars, x } });
  function value(n) {
    if (n.period) { const places = n.n.split(".")[1].length, below = 10n ** BigInt(places) * (10n ** BigInt(n.period.length) - 1n); return exact(X.add(X.decimal(n.n), X.ratio(BigInt(n.period), below))); }
    if (n.n !== undefined) return num(Number(n.n), 0, X.decimal(n.n));
    if (n.name) return named(n.name);
    if (n.t) return template(n);
    if (n.f) return call(n.f, n.a);
    if (n.o === "neg") return neg(go(n.a));
    if (n.o === "eng") return mul(go(n.a), ENGINEERING[n.k] >= 1 ? num(ENGINEERING[n.k], 0, X.whole(BigInt(ENGINEERING[n.k]))) : div(num(1, 0, X.whole(1)), num(Math.round(1 / ENGINEERING[n.k]), 0, X.whole(BigInt(Math.round(1 / ENGINEERING[n.k]))))));
    if (n.o === "dms") return n.parts.map(go).reduceRight((sum, part) => add(part, div(sum, num(60, 0, X.whole(60)))), num(0, 0, X.whole(0)));
    if (n.o === "post") return after(n.k, go(n.a));
    const a = go(n.a), b = go(n.b);
    switch (n.o) {
      case "+": return add(a, b);
      case "-": return add(a, b, -1);
      case "\u00d7": case "join": return mul(a, b);
      case "\u00f7": return div(a, b);
      case "\u00f7R": { const [p, q] = [integer(a), integer(b)]; if (q <= 0 || p < 0) return div(a, b); return { ...num(Math.floor(p / q), 0, X.whole(Math.floor(p / q))), rest: p % q }; }
      case "^": return power(a, b, env);
      case "nPr": return choose(integer(a), integer(b), true);
      case "nCr": return choose(integer(a), integer(b), false);
      case "\u2220": { if (!env.complex) wrong("Syntax", "\u2220 belongs to complex numbers"); return polar(real(a), real(b) * k); }
      case "\u2022": { if (!isVector(a) || !isVector(b)) wrong("Syntax"); if (a.v.length !== b.v.length) wrong("Dimension"); return num(a.v.reduce((s, v, i) => s + v * b.v[i], 0)); }
      default: return wrong("Syntax");
    }
  }
  function named(name) {
    if (name === "\u03c0") return exact(X.PI);
    if (name === "e") return num(Math.E);
    if (name === "i") { if (!env.complex) wrong("Syntax", "i belongs to complex numbers"); return num(0, 1); }
    if (name === "Ans") return env.ans || num(0, 0, X.whole(0));
    if (name === "PreAns") return env.preAns || num(0, 0, X.whole(0));
    if (name === "Ran#") return exact(X.ratio(Math.floor(Math.random() * 1000), 1000));
    if (name.startsWith("Vct")) return env.vectors?.[name] || wrong("Variable", `${name} has no values yet`);
    if (name.startsWith("stat:")) { const v = env.stat?.(name.slice(5)); if (v === undefined || Number.isNaN(v)) wrong("Statistics", "this value does not exist"); return num(v); }
    return env.vars?.[name] || num(0, 0, X.whole(0));
  }
  function after(sign, a) {
    switch (sign) {
      case "\u00b2": return isVector(a) ? wrong("Math") : exact(a.x && X.power(a.x, 2)) || mul(a, a);
      case "\u00b3": return isVector(a) ? wrong("Math") : exact(a.x && X.power(a.x, 3)) || mul(mul(a, a), a);
      case "\u207b\u00b9": return div(num(1, 0, X.whole(1)), a);
      case "!": return factorial(integer(a));
      case "%": return div(a, num(100, 0, X.whole(100)));
      case "\u00ba": return angled(a, "D");
      case "\u02b3": return angled(a, "R");
      case "\u1d4d": return angled(a, "G");
      default: { const v = env.stat?.(sign, real(a)); if (v === undefined || Number.isNaN(v)) wrong("Math", "enter data first"); return num(v); }
    }
  }
  /** An angle with its own unit, turned into the unit of the calculator. */
  function angled(a, unit) {
    if (unit === (env.unit || "D")) return a;
    const full = { D: X.whole(180), R: X.PI, G: X.whole(200) };
    return exact(a.x && X.div(X.mul(a.x, full[env.unit || "D"]), full[unit])) || num((real(a) * toRadians(unit)) / k);
  }
  function template({ t, a }) {
    if (t === "frac") return div(go(a[0]), go(a[1]));
    if (t === "mixed") { const w = go(a[0]), part = div(go(a[1]), go(a[2])); return real(w) < 0 ? add(w, part, -1) : add(w, part); }
    if (t === "sqrt") return root(go(a[0]), 2, env);
    if (t === "root") { const n = go(a[0]), m = real(n); return Number.isInteger(m) && m > 1 ? root(go(a[1]), m, env) : m ? power(go(a[1]), div(num(1, 0, X.whole(1)), n), env) : wrong("Math"); }
    if (t === "abs") return call("Abs(", a);
    if (t === "logb") return call("log(", a);
    if (t === "sum" || t === "prod") {
      const from = integer(go(a[1])), to = integer(go(a[2]));
      if (from > to || to - from > 20000) wrong("Argument", from > to ? "the start is behind the end" : "too many terms");
      let total = num(t === "sum" ? 0 : 1, 0, X.whole(t === "sum" ? 0 : 1));
      for (let i = from; i <= to; i++) total = t === "sum" ? add(total, at(a[0], num(i, 0, X.whole(i)))) : mul(total, at(a[0], num(i, 0, X.whole(i))));
      return total;
    }
    if (t === "int") return num(integral((x) => real(at(a[0], num(x))), real(go(a[1])), real(go(a[2]))));
    if (t === "diff") return num(slope((x) => real(at(a[0], num(x))), real(go(a[1]))));
    return wrong("Syntax");
  }
  function call(name, list) {
    if (name === "\u03a3(" || name === "\u03a0(") return template({ t: name === "\u03a3(" ? "sum" : "prod", a: list });
    if (name === "\u221a(") return root(go(list[0]), 2, env);
    const args = list.map(go), [a, b] = args, unit = env.unit || "D", v = () => real(a);
    const plain = name.slice(0, -1);
    switch (plain) {
      case "sin": case "cos": case "tan": {
        const x = exact(X.trig(plain, a.x, unit));
        if (x) return x;
        const angle = v() * k;
        if (plain === "tan" && Math.abs(Math.cos(angle)) < 1e-14) wrong("Math", "the tangent does not exist here");
        return num(calm(Math[plain](angle)));
      }
      case "asin": case "acos": { if (Math.abs(v()) > 1) wrong("Math", "a value from -1 to 1 is needed"); return exact(X.arc(plain, a.x, unit)) || num(Math[plain](v()) / k); }
      case "atan": return exact(X.arc(plain, a.x, unit)) || num(Math.atan(v()) / k);
      case "sinh": case "cosh": case "tanh": case "asinh": return num(Math[plain](v()));
      case "acosh": if (v() < 1) wrong("Math"); return num(Math.acosh(v()));
      case "atanh": if (Math.abs(v()) >= 1) wrong("Math"); return num(Math.atanh(v()));
      case "ln": if (v() <= 0) wrong("Math", "logarithms need a positive number"); return v() === 1 ? num(0, 0, X.whole(0)) : num(Math.log(v()));
      case "log": {
        const [base, arg] = b ? [real(a), real(b)] : [10, v()];
        if (arg <= 0 || base <= 0 || base === 1) wrong("Math", "logarithms need a positive number");
        const l = base === 10 ? Math.log10(arg) : base === 2 ? Math.log2(arg) : Math.log(arg) / Math.log(base), n = Math.round(l);
        return Math.abs(l - n) < 1e-12 * Math.max(1, Math.abs(l)) && Math.abs(base ** n - arg) < 1e-12 * arg ? num(n, 0, X.whole(n)) : num(l);
      }
      case "Abs": return isVector(a) ? num(Math.hypot(...a.v)) : a.im ? num(sizeOf(a)) : a.re < 0 ? neg(a) : a;
      case "Rnd": return num(env.round ? env.round(v()) : v());
      case "Int": return num(Math.trunc(v()), 0, X.whole(BigInt(Math.trunc(v()))));
      case "Intg": return num(Math.floor(v()), 0, X.whole(BigInt(Math.floor(v()))));
      case "GCD": case "LCM": { const [p, q] = [BigInt(integer(a)), BigInt(integer(b))], g = bigGcd(p, q), r = plain === "GCD" ? g : g ? (p * q) / g : 0n; return num(Number(r < 0n ? -r : r), 0, X.whole(r < 0n ? -r : r)); }
      case "RanInt": { const [p, q] = [integer(a), integer(b)]; if (p > q) wrong("Argument", "the smaller number comes first"); const r = p + Math.floor(Math.random() * (q - p + 1)); return num(r, 0, X.whole(r)); }
      case "Pol": { const r = Math.hypot(real(a), real(b)); let t = Math.atan2(real(b), real(a)) / k; const x = X.arc("atan", a.x && b.x && real(a) > 0 ? X.div(b.x, a.x) : null, unit), rx = a.x && b.x ? X.root(X.add(X.power(a.x, 2), X.power(b.x, 2))) : null; if (x) t = X.number(x); return { ...num(r, 0, rx), pair: ["r", "\u03b8", exact(rx) || num(r), exact(x) || num(t)] }; }
      case "Rec": { const [r, t] = [real(a), real(b) * k], c = X.trig("cos", b.x, unit), s = X.trig("sin", b.x, unit), p = exact(a.x && c && X.mul(a.x, c)) || num(calm(r * Math.cos(t))), q = exact(a.x && s && X.mul(a.x, s)) || num(calm(r * Math.sin(t))); return { ...p, pair: ["x", "y", p, q] }; }
      case "f": case "g": { const body = env[plain]; if (!body?.length) wrong("Variable", `${plain}(x) is not defined yet`); if ((env.depth || 0) > 6) wrong("Circular"); return evaluate(parse(body), { ...env, depth: (env.depth || 0) + 1, vars: { ...env.vars, x: a } }); }
      case "Arg": return num(angleOf(a) / k);
      case "Conjg": return num(a.re, -a.im, a.im ? null : a.x);
      case "ReP": return num(a.re, 0, a.im ? null : a.x);
      case "ImP": return num(a.im);
      case "Angle": { if (!isVector(a) || !isVector(b)) wrong("Syntax"); if (a.v.length !== b.v.length) wrong("Dimension"); const c = a.v.reduce((s, p, i) => s + p * b.v[i], 0) / (Math.hypot(...a.v) * Math.hypot(...b.v)); if (Number.isNaN(c)) wrong("Math"); return num(Math.acos(Math.max(-1, Math.min(1, c))) / k); }
      case "UnitV": { if (!isVector(a)) wrong("Syntax"); const n = Math.hypot(...a.v); if (!n) wrong("Math"); return { v: a.v.map((p) => p / n) }; }
      case "P": return num(normalBelow(v()));
      case "Q": return num(Math.abs(normalBelow(v()) - 0.5));
      case "R": return num(normalBelow(-v()));
      default: return wrong("Syntax");
    }
  }
  return fits(value(tree));
}

/** A definite integral: Gauss-Kronrod with 15 points, halved where it is not exact enough. */
export function integral(f, a, b) {
  if (a === b) return 0;
  const X15 = [0.991455371120813, 0.949107912342759, 0.864864423359769, 0.741531185599394, 0.586087235467691, 0.405845151377397, 0.207784955007898, 0], W = [0.022935322010529, 0.063092092629979, 0.104790010322250, 0.140653259715525, 0.169004726639267, 0.190350578064785, 0.204432940075298, 0.209482141084728], G = [0.129484966168870, 0.279705391489277, 0.381830050505119, 0.417959183673469];
  let calls = 0;
  const part = (l, r) => { const m = (l + r) / 2, h = (r - l) / 2; let k = 0, g = 0; X15.forEach((x, i) => { const v = x ? f(m - h * x) + f(m + h * x) : f(m); k += W[i] * v; if (i % 2) g += G[(i - 1) / 2] * v; calls++; }); return [k * h, Math.abs(k - g) * Math.abs(h)]; };
  const total = Math.abs(part(a, b)[0]) || 1;
  const go = (l, r, depth) => { const [v, error] = part(l, r); if (error < 1e-12 * Math.max(total, Math.abs(v)) || depth > 28) return v; if (calls > 60000) wrong("Time Out"); const m = (l + r) / 2; return go(l, m, depth + 1) + go(m, r, depth + 1); };
  const v = go(a, b, 0), near = Number(v.toPrecision(13));
  return Math.abs(v - near) < 1e-13 * Math.abs(v) ? near : v;
}
export function slope(f, x) {
  let h = Math.max(1e-2, Math.abs(x) * 1e-2), table = [(f(x + h) - f(x - h)) / (2 * h)], best = table[0], error = Infinity;
  for (let i = 1; i < 9; i++) {
    h /= 2;
    const row = [(f(x + h) - f(x - h)) / (2 * h)];
    for (let j = 1; j <= i; j++) row[j] = row[j - 1] + (row[j - 1] - table[j - 1]) / (4 ** j - 1);
    const e = Math.abs(row[i] - table[i - 1]);
    if (e < error) [error, best] = [e, row[i]];
    table = row;
  }
  const near = Number(best.toPrecision(11));
  return Math.abs(best - near) < 1e-10 * Math.max(1, Math.abs(best)) ? near : best;
}

// Statistics ----------------------------------------------------------------------------------

/** All values of a list with frequencies. */
export function oneVariable(xs, freq = null) {
  const pairs = xs.map((x, i) => [x, freq ? freq[i] : 1]).filter(([, f]) => f > 0).sort((a, b) => a[0] - b[0]), n = pairs.reduce((s, [, f]) => s + f, 0);
  if (!n) return null;
  const total = (g) => pairs.reduce((s, [x, f]) => s + f * g(x), 0), mean = total((x) => x) / n, square = total((x) => (x - mean) ** 2);
  const at = (i) => { let seen = 0; for (const [x, f] of pairs) { seen += f; if (i <= seen) return x; } return NaN; };
  const middle = (from, count) => (count < 1 ? NaN : count % 2 ? at(from + (count + 1) / 2) : (at(from + count / 2) + at(from + count / 2 + 1)) / 2), half = Math.floor(n / 2), most = Math.max(...pairs.map(([, f]) => f));
  const counted = new Map(); pairs.forEach(([x, f]) => counted.set(x, (counted.get(x) || 0) + f));
  const top = Math.max(...counted.values());
  return {
    mean, sum: mean * n, sum2: total((x) => x * x), var: square / n, sd: Math.sqrt(square / n), svar: square / (n - 1), ssd: Math.sqrt(square / (n - 1)), n, min: pairs[0][0], q1: middle(0, half), med: middle(0, n), q3: middle(n - half, half), max: pairs[pairs.length - 1][0],
    mode: [...counted].filter(([, f]) => f === top && (top > 1 || most > 1)).map(([x]) => x),
  };
}

export const REGRESSIONS = {
  line: "y = a + bx", quad: "y = a + bx + cx\u00b2", log: "y = a + b\u00b7ln(x)", exp: "y = a\u00b7e^(bx)", abx: "y = a\u00b7b^x", pow: "y = a\u00b7x^b", inv: "y = a + b/x",
};
export function twoVariable(xs, ys, freq = null) {
  const keep = xs.map((_, i) => i).filter((i) => !freq || freq[i] > 0), f = (i) => (freq ? freq[i] : 1), sum = (g) => keep.reduce((s, i) => s + f(i) * g(xs[i], ys[i]), 0);
  const x = oneVariable(xs, freq), y = oneVariable(ys, freq);
  return x && { x, y, n: x.n, xy: sum((a, b) => a * b), x3: sum((a) => a ** 3), x2y: sum((a, b) => a * a * b), x4: sum((a) => a ** 4) };
}
export function regression(kind, xs, ys, freq = null) {
  const f = (i) => (freq ? freq[i] : 1), idx = xs.map((_, i) => i).filter((i) => f(i) > 0);
  if (kind === "quad") {
    if (new Set(idx.map((i) => xs[i])).size < 3) return null;
    // Around the mean the equations stay well behaved
    const n = idx.reduce((s, i) => s + f(i), 0), m = idx.reduce((s, i) => s + f(i) * xs[i], 0) / n, S = (g) => idx.reduce((s, i) => s + f(i) * g(xs[i] - m, ys[i]), 0);
    const M = [[n, S((x) => x), S((x) => x * x), S((_, y) => y)], [S((x) => x), S((x) => x * x), S((x) => x ** 3), S((x, y) => x * y)], [S((x) => x * x), S((x) => x ** 3), S((x) => x ** 4), S((x, y) => x * x * y)]];
    for (let c = 0; c < 3; c++) { const p = [c, c + 1, c + 2].filter((r) => r < 3).sort((a, b) => Math.abs(M[b][c]) - Math.abs(M[a][c]))[0]; [M[c], M[p]] = [M[p], M[c]]; if (!M[c][c]) return null; for (let r = 0; r < 3; r++) if (r !== c) { const q = M[r][c] / M[c][c]; for (let j = c; j < 4; j++) M[r][j] -= q * M[c][j]; } }
    const [p, q, c] = M.map((r, i) => r[3] / r[i]), b = q - 2 * c * m, a = p - q * m + c * m * m;
    return { a, b, c, y: (x) => a + b * x + c * x * x, x: (y) => { const d = Math.sqrt(b * b - 4 * c * (a - y)); return [(-b + d) / (2 * c), (-b - d) / (2 * c)]; } };
  }
  const [u, v] = { line: [(x) => x, (y) => y], log: [Math.log, (y) => y], exp: [(x) => x, Math.log], abx: [(x) => x, Math.log], pow: [Math.log, Math.log], inv: [(x) => 1 / x, (y) => y] }[kind];
  const X_ = idx.map((i) => u(xs[i])), Y_ = idx.map((i) => v(ys[i])), w = idx.map(f), n = w.reduce((s, q) => s + q, 0);
  if ([...X_, ...Y_].some((q) => !Number.isFinite(q))) return null;
  const mean = (l) => l.reduce((s, q, i) => s + q * w[i], 0) / n, [mx, my] = [mean(X_), mean(Y_)], sxx = X_.reduce((s, q, i) => s + w[i] * (q - mx) ** 2, 0), syy = Y_.reduce((s, q, i) => s + w[i] * (q - my) ** 2, 0), sxy = X_.reduce((s, q, i) => s + w[i] * (q - mx) * (Y_[i] - my), 0);
  if (!sxx) return null;
  const B = sxy / sxx, A = my - B * mx, r = sxy / Math.sqrt(sxx * syy), back = { exp: Math.exp, abx: Math.exp, pow: Math.exp }[kind] || ((q) => q);
  const a = back(A), b = kind === "abx" ? Math.exp(B) : B;
  const undo = { line: (q) => q, log: Math.exp, exp: (q) => q, abx: (q) => q, pow: Math.exp, inv: (q) => 1 / q }[kind];
  return { a, b, r, y: (x) => back(A + B * u(x)), x: (y) => undo((v(y) - A) / B) };
}

// Probability ---------------------------------------------------------------------------------

/** The area below the normal curve left of t. */
export function normalBelow(t) {
  const z = Math.abs(t) / Math.SQRT2;
  let q;
  if (z < 2.5) { let term = z, sum = z; for (let n = 1; n < 90; n++) { term *= (-z * z) / n; sum += term / (2 * n + 1); } q = 0.5 - sum / Math.sqrt(Math.PI); }
  else { let c = 0; for (let n = 60; n > 0; n--) c = (n / 2) / (z + c); q = Math.exp(-z * z) / ((z + c) * Math.sqrt(Math.PI)) / 2; }
  return t > 0 ? 1 - q : q;
}
export function normalInverse(area) {
  if (!(area > 0 && area < 1)) wrong("Argument", "an area between 0 and 1 is needed");
  let low = -40, high = 40;
  for (let i = 0; i < 100; i++) { const mid = (low + high) / 2; if (normalBelow(mid) < area) low = mid; else high = mid; }
  return (low + high) / 2;
}
const logGamma = (() => { const known = [0, 0]; return (n) => { for (let i = known.length; i <= n; i++) known.push(known[i - 1] + Math.log(i)); return known[n]; }; })();
const checked = (ok, detail) => ok || wrong("Argument", detail);
export const DISTRIBUTIONS = {
  "Binomial PD": { ask: ["x", "N", "p"], find: ({ x, N, p }) => { checked(Number.isInteger(N) && N >= 0 && N < 1e5 && p >= 0 && p <= 1, "0 \u2264 p \u2264 1 and a whole number N are needed"); if (!Number.isInteger(x) || x < 0 || x > N) return 0; return p === 0 ? Number(x === 0) : p === 1 ? Number(x === N) : Math.exp(logGamma(N) - logGamma(x) - logGamma(N - x) + x * Math.log(p) + (N - x) * Math.log1p(-p)); }, list: true },
  "Binomial CD": { ask: ["x", "N", "p"], find: (v) => { let s = 0; for (let x = 0; x <= Math.min(v.x, v.N); x++) s += DISTRIBUTIONS["Binomial PD"].find({ ...v, x }); return Math.min(1, s); }, list: true },
  "Normal PD": { ask: ["x", "\u03bc", "\u03c3"], find: ({ x, "\u03c3": s, "\u03bc": m }) => { checked(s > 0, "\u03c3 > 0 is needed"); return Math.exp(-0.5 * ((x - m) / s) ** 2) / (s * Math.sqrt(2 * Math.PI)); } },
  "Normal CD": { ask: ["Lower", "Upper", "\u03bc", "\u03c3"], find: ({ Lower: a, Upper: b, "\u03c3": s, "\u03bc": m }) => { checked(s > 0, "\u03c3 > 0 is needed"); const [p, q] = [(a - m) / s, (b - m) / s]; return p > 0 ? normalBelow(-p) - normalBelow(-q) : normalBelow(q) - normalBelow(p); } },
  "Inverse Normal": { ask: ["Area", "\u03bc", "\u03c3"], find: ({ Area: a, "\u03c3": s, "\u03bc": m }) => { checked(s > 0, "\u03c3 > 0 is needed"); return m + s * normalInverse(a); } },
  "Poisson PD": { ask: ["x", "\u03bb"], find: ({ x, "\u03bb": l }) => { checked(l > 0, "\u03bb > 0 is needed"); return Number.isInteger(x) && x >= 0 ? Math.exp(x * Math.log(l) - l - logGamma(x)) : 0; }, list: true },
  "Poisson CD": { ask: ["x", "\u03bb"], find: (v) => { let s = 0; for (let x = 0; x <= v.x; x++) s += DISTRIBUTIONS["Poisson PD"].find({ ...v, x }); return Math.min(1, s); }, list: true },
};

// How numbers are shown -----------------------------------------------------------------------

/** `how`: { kind: "Norm1" | "Norm2" | "Fix" | "Sci", n }. Returns [digits, power of ten or null]. */
export function digitsOf(v, how = { kind: "Norm2" }) {
  if (how.kind === "Fix" && Math.abs(v) < 1e10) return [v.toFixed(how.n), null];
  if (how.kind === "Sci") { const [m, e] = v.toExponential((how.n || 10) - 1).split("e"); return [m, Number(e)]; }
  const r = Number(v.toPrecision(10)), a = Math.abs(r);
  if (a && (a >= 1e10 || a < (how.kind === "Norm2" ? 1e-9 : 1e-2))) { const [m, e] = r.toExponential().split("e"); return [m, Number(e)]; }
  return [a < 1e-6 && a ? r.toFixed(20).replace(/0+$/, "").slice(0, 16) : String(r), null];
}
export const rounded = (v, how) => { const [m, e] = digitsOf(v, how); return Number(e === null ? m : `${m}e${e}`); };

/** Degrees, minutes and seconds: [2, 30, 15.5], with the sign in front. */
export function sexagesimal(v) {
  if (Math.abs(v) >= 1e7) return null;
  let seconds = Math.round(Math.abs(v) * 360000) / 100;
  const d = Math.floor(seconds / 3600), m = Math.floor((seconds - d * 3600) / 60);
  seconds = Math.round((seconds - d * 3600 - m * 60) * 100) / 100;
  return { minus: v < 0, d, m, s: seconds };
}
/** 1/7 is 0.(142857): the digits before and in the period, or null. */
export function recurring(x) {
  const q = x && X.rational(x);
  if (!q || q.d === 1n) return null;
  let rest = (q.n < 0n ? -q.n : q.n) % q.d, digits = "";
  const seen = new Map();
  while (rest && !seen.has(rest) && digits.length < 60) { seen.set(rest, digits.length); rest *= 10n; digits += rest / q.d; rest %= q.d; }
  if (!rest || !seen.has(rest)) return null;
  const at = seen.get(rest);
  return { head: `${q.n < 0n ? "-" : ""}${(q.n < 0n ? -q.n : q.n) / q.d}.${digits.slice(0, at)}`, period: digits.slice(at) };
}
/** ENG: the exponent is a multiple of three. `shift` moves it as the key on the calculator does. */
export function engineering(v, shift = 0) {
  if (!v) return ["0", 0];
  const e = Math.floor(Math.floor(Math.log10(Math.abs(v)) + 1e-12) / 3) * 3 - shift * 3;
  return [String(Number((v / 10 ** e).toPrecision(10))), e];
}

/** Text to keys, for the keyboard and for tests: "1/2+sqrt(2)" */
export function typed(text) {
  const words = Object.keys(FUNCTIONS).concat(["^(", "\u02e3\u221a(", "PreAns", "Ans", "Ran#", "nPr", "nCr", "VctA", "VctB", "VctC", "VctD", "VctAns", "\u00f7R", "\u207b\u00b9"]).sort((a, b) => b.length - a.length), row = [];
  for (let i = 0; i < text.length;) {
    const rest = text.slice(i), word = words.find((w) => rest.startsWith(w));
    if (word) { row.push(word); i += word.length; continue; }
    const template = rest.match(/^(sqrt|frac|mixed|root|pow|e10|abs|logb|sum|prod|int|diff|rec)\[/);
    if (template) {
      let depth = 1, j = i + template[0].length, from = j;
      const parts = [];
      for (; depth; j++) { if (j >= text.length) wrong("Syntax"); const c = text[j]; if (c === "[") depth++; else if (c === "]") depth--; if ((c === ";" && depth === 1) || !depth) { parts.push(typed(text.slice(from, j))); from = j + 1; } }
      row.push({ t: template[1], a: parts });
      i = j;
      continue;
    }
    const c = { "*": "\u00d7", "/": "\u00f7", "\u2212": "-", "'": "\u2032", '"': "\u2033" }[rest[0]] || (rest.startsWith("pi") ? "\u03c0" : rest[0]);
    if (c !== " ") row.push(c);
    i += rest.startsWith("pi") ? 2 : 1;
  }
  return row;
}
