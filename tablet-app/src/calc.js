// The calculator: complex numbers, engineering prefixes, parallel resistors, and integers
// of a fixed width for computer architecture. No screen here, so that it can be tested.

const PREFIX = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, "\u00b5": 1e-6, "\u03bc": 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
const C = (re, im = 0) => ({ re, im });
const add = (a, b) => C(a.re + b.re, a.im + b.im), sub = (a, b) => C(a.re - b.re, a.im - b.im), neg = (a) => C(-a.re, -a.im);
const mul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => { const n = b.re * b.re + b.im * b.im; if (!n) throw new Error("Division by zero."); return C((a.re * b.re + a.im * b.im) / n, (a.im * b.re - a.re * b.im) / n); };
const size = (a) => Math.hypot(a.re, a.im), angle = (a) => Math.atan2(a.im, a.re);
const polar = (r, t) => C(r * Math.cos(t), r * Math.sin(t));
const exp = (a) => polar(Math.exp(a.re), a.im), ln = (a) => { if (!size(a)) throw new Error("The logarithm of 0 does not exist."); return C(Math.log(size(a)), angle(a)); };
const sqrt = (a) => (a.im === 0 ? (a.re >= 0 ? C(Math.sqrt(a.re)) : C(0, Math.sqrt(-a.re))) : polar(Math.sqrt(size(a)), angle(a) / 2));
function pow(a, b) {
  if (!size(a)) return size(b) ? C(0) : C(1);
  if (a.im === 0 && b.im === 0 && (a.re > 0 || Number.isInteger(b.re))) return C(a.re ** b.re);
  if (b.im === 0 && Number.isInteger(b.re) && Math.abs(b.re) < 64) { let r = C(1); for (let i = 0; i < Math.abs(b.re); i++) r = mul(r, a); return b.re < 0 ? div(C(1), r) : r; }
  return exp(mul(b, ln(a)));
}
const real = (f) => (a) => { if (Math.abs(a.im) > 1e-12 * Math.max(1, Math.abs(a.re))) throw new Error("This function needs a real number."); const v = f(a.re); if (Number.isNaN(v)) throw new Error("There is no real result."); return C(v); };
const factorial = (n) => { if (n < 0 || !Number.isInteger(n) || n > 170) throw new Error("Factorials need a whole number from 0 to 170."); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };

/** Functions; `k` turns an angle of the chosen unit into radians. */
const functions = (k) => ({
  sin: (a) => (a.im ? div(sub(exp(mul(C(0, 1), a)), exp(mul(C(0, -1), a))), C(0, 2)) : C(tidy(Math.sin(a.re * k)))), cos: (a) => (a.im ? div(add(exp(mul(C(0, 1), a)), exp(mul(C(0, -1), a))), C(2)) : C(tidy(Math.cos(a.re * k)))),
  tan: real((x) => { if (Math.abs(Math.cos(x * k)) < 1e-15) throw new Error("The tangent does not exist here."); return tidy(Math.tan(x * k)); }), asin: real((x) => Math.asin(x) / k), acos: real((x) => Math.acos(x) / k), atan: real((x) => Math.atan(x) / k),
  sinh: real(Math.sinh), cosh: real(Math.cosh), tanh: real(Math.tanh), sqrt, exp, ln, log: (a) => div(ln(a), C(Math.LN10)), log2: (a) => div(ln(a), C(Math.LN2)),
  db: (a) => C(20 * Math.log10(size(a))), abs: (a) => C(size(a)), arg: (a) => C(angle(a) / k), re: (a) => C(a.re), im: (a) => C(a.im), conj: (a) => C(a.re, -a.im), floor: real(Math.floor), ceil: real(Math.ceil), round: real(Math.round),
});
const tidy = (v) => (Math.abs(v) < 1e-15 ? 0 : v);

function split(text) {
  const source = text.replaceAll("\u00d7", "*").replaceAll("\u00b7", "*").replaceAll("\u00f7", "/").replaceAll("\u2212", "-").replaceAll("\u03c0", "pi").replaceAll("\u221a", "sqrt").replaceAll("**", "^").replaceAll("\u2225", "||"), found = [];
  for (let i = 0; i < source.length;) {
    const rest = source.slice(i), number = rest.match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/), word = rest.match(/^[A-Za-z\u00b5\u03bc][A-Za-z0-9_]*/);
    if (/^\s/.test(rest)) { i++; continue; }
    if (number) {
      i += number[0].length;
      // "4.7k", but not "2max" or "3m2"
      const unit = source.slice(i).match(/^([fpnu\u00b5\u03bcmkKMGT])(?:\u03a9|Hz|[FHVAWs])?(?![A-Za-z0-9_])/) || source.slice(i).match(/^()(?:\u03a9|Hz)(?![A-Za-z0-9_])/);
      found.push({ v: Number(number[0]) * (unit ? PREFIX[unit[1]] ?? 1 : 1) });
      if (unit) i += unit[0].length;
    } else if (word) { found.push({ w: word[0] }); i += word[0].length; }
    else if (rest.startsWith("||")) { found.push({ o: "||" }); i += 2; }
    else if ("+-*/^()!%\u2220=,".includes(rest[0])) { found.push({ o: rest[0] }); i++; }
    else throw new Error(`"${rest[0]}" is not understood.`);
  }
  return found;
}

/**
 * Calculate a line. `vars` keeps what was assigned ("R1 = 4.7k") and the last result
 * as `ans`. Returns { re, im }.
 */
export function calculate(text, vars = {}, degrees = true) {
  const list = split(text), k = degrees ? Math.PI / 180 : 1, known = functions(k);
  let at = 0;
  const op = () => list[at]?.o, starts = () => at < list.length && (list[at].v !== undefined || list[at].w !== undefined || op() === "(");
  const sum = () => {
    let left = product();
    while (op() === "+" || op() === "-") left = list[at++].o === "+" ? add(left, product()) : sub(left, product());
    return left;
  };
  const product = () => {
    let left = parallel();
    while (op() === "*" || op() === "/" || starts()) {
      if (op() === "/") { at++; left = div(left, parallel()); } else { if (op() === "*") at++; left = mul(left, parallel()); }
    }
    return left;
  };
  const parallel = () => {
    let left = signed();
    while (op() === "||") { at++; const right = signed(); left = div(mul(left, right), add(left, right)); }
    return left;
  };
  const signed = () => { if (op() === "-") { at++; return neg(signed()); } if (op() === "+") { at++; return signed(); } return phasor(); };
  const phasor = () => {
    const r = power();
    if (op() !== "\u2220") return r;
    at++;
    return mul(r, polar(1, signed().re * k));
  };
  const power = () => { const base = after(); if (op() !== "^") return base; at++; return pow(base, signed()); };
  const after = () => {
    let value = single();
    while (op() === "!" || op() === "%") value = list[at++].o === "!" ? C(factorial(value.re)) : C(value.re / 100, value.im / 100);
    return value;
  };
  const single = () => {
    const token = list[at++];
    if (!token) throw new Error("The line is not complete.");
    if (token.v !== undefined) return C(token.v);
    if (token.o === "(") { const inside = sum(); if (list[at++]?.o !== ")") throw new Error("A bracket is missing."); return inside; }
    if (token.w === undefined) throw new Error(`"${token.o}" is in the wrong place.`);
    if (Object.hasOwn(vars, token.w)) return vars[token.w];
    if (token.w === "pi") return C(Math.PI);
    if (token.w === "e") return C(Math.E);
    if (token.w === "j" || token.w === "i") return C(0, 1);
    if (Object.hasOwn(known, token.w)) {
      const f = known[token.w];
      return f(op() === "(" ? single() : power());
    }
    throw new Error(`"${token.w}" is not known.`);
  };
  if (!list.length) throw new Error("");
  let name = null;
  if (list[0].w && list[1]?.o === "=") {
    name = list[0].w;
    if (["ans", "pi", "e", "i", "j"].includes(name) || Object.hasOwn(known, name)) throw new Error(`"${name}" has a fixed meaning.`);
    at = 2;
  }
  const value = sum();
  if (at < list.length) throw new Error(`"${list[at].o ?? list[at].w}" is in the wrong place.`);
  if (!Number.isFinite(value.re) || !Number.isFinite(value.im)) throw new Error("The result is too large.");
  if (name) vars[name] = value;
  vars.ans = value;
  return value;
}

const digits = (v) => { const rounded = Number(v.toPrecision(10)), a = Math.abs(rounded); return a !== 0 && (a >= 1e10 || a < 1e-4) ? rounded.toExponential().replace("e+", "e") : String(rounded); };
const STEPS = [[1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "\u00b5"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"]];

/** `how`: auto, eng (4.7 k) for the numbers; complex ones as a + bj or as a phasor. */
export function format({ re, im }, { how = "auto", polar: asPolar = false, degrees = true } = {}) {
  const largest = Math.max(Math.abs(re), Math.abs(im)), clean = (v) => (Math.abs(v) < largest * 1e-13 ? 0 : v);
  const one = (v) => {
    if (how !== "eng" || v === 0) return digits(v);
    const [factor, sign] = STEPS.find(([f]) => Math.abs(v) >= f * 0.9999999) || STEPS[STEPS.length - 1];
    return `${Number((v / factor).toPrecision(5))}${sign && ` ${sign}`}`;
  };
  const [a, b] = [clean(re), clean(im)];
  if (b === 0) return one(a);
  if (asPolar) return `${one(Math.hypot(a, b))} \u2220 ${Number((Math.atan2(b, a) / (degrees ? Math.PI / 180 : 1)).toPrecision(6))}${degrees ? "\u00b0" : ""}`;
  return `${a === 0 ? "" : `${one(a)} `}${b < 0 ? (a === 0 ? "-" : "- ") : a === 0 ? "" : "+ "}${one(Math.abs(b))}j`;
}

/** A fraction close to a number, for results such as 17/4620. Empty if there is no simple one. */
export function fraction(v) {
  if (!Number.isFinite(v) || Number.isInteger(v) || Math.abs(v) > 1e6 || Math.abs(v) < 1e-6) return "";
  let [x, a, b, c, d] = [Math.abs(v), 1, 0, 0, 1];
  for (let i = 0; i < 20; i++) {
    const n = Math.floor(x);
    [a, b, c, d] = [n * a + b, a, n * c + d, c];
    if (c > 99999) return "";
    if (Math.abs(a / c - Math.abs(v)) < Math.abs(v) * 1e-13) return `${v < 0 ? "-" : ""}${a}/${c}`;
    x = 1 / (x - n);
  }
  return "";
}

// Integers of a fixed width --------------------------------------------------------------

/** Read "0x1F & 12" in a base; the result has `bits` bits. */
export function integer(text, base = 10, bits = 32) {
  const list = [], digit = { 2: /^[01_]+/, 8: /^[0-7_]+/, 10: /^[\d_]+/, 16: /^[\da-fA-F_]+/ }[base], wrap = (v) => BigInt.asUintN(bits, v), signedOf = (v) => BigInt.asIntN(bits, v);
  for (let i = 0; i < text.length;) {
    const rest = text.slice(i), fixed = rest.match(/^0[xX][\da-fA-F_]+|^0[bB][01_]+|^0[oO][0-7_]+/), plain = rest.match(digit), sign = rest.match(/^(?:<<|>>>|>>|[-+*/%&|^~()])/);
    if (/^\s/.test(rest)) { i++; continue; }
    if (fixed) { list.push(BigInt(fixed[0].toLowerCase().replaceAll("_", ""))); i += fixed[0].length; }
    else if (plain) { list.push(BigInt({ 2: "0b", 8: "0o", 10: "", 16: "0x" }[base] + plain[0].replaceAll("_", ""))); i += plain[0].length; }
    else if (sign) { list.push(sign[0]); i += sign[0].length; }
    else throw new Error(`"${rest[0]}" is no digit of base ${base}.`);
  }
  if (!list.length) throw new Error("");
  let at = 0;
  const level = (next, table) => () => { let left = next(); while (typeof list[at] === "string" && table[list[at]]) { const f = table[list[at++]]; left = wrap(f(left, next())); } return left; };
  const single = () => {
    const token = list[at++];
    if (token === undefined) throw new Error("The line is not complete.");
    if (typeof token === "bigint") return wrap(token);
    if (token === "-") return wrap(-single());
    if (token === "+") return single();
    if (token === "~") return wrap(~single());
    if (token === "(") { const inside = or(); if (list[at++] !== ")") throw new Error("A bracket is missing."); return inside; }
    throw new Error(`"${token}" is in the wrong place.`);
  };
  const by = (f) => (a, b) => { if (!b) throw new Error("Division by zero."); return f(signedOf(a), signedOf(b)); }, room = (b) => (b >= BigInt(bits) ? BigInt(bits) : b);
  const product = level(single, { "*": (a, b) => a * b, "/": by((a, b) => a / b), "%": by((a, b) => a % b) }), sum = level(product, { "+": (a, b) => a + b, "-": (a, b) => a - b });
  const shift = level(sum, { "<<": (a, b) => a << room(b), ">>": (a, b) => signedOf(a) >> room(b), ">>>": (a, b) => a >> room(b) }), and = level(shift, { "&": (a, b) => a & b }), xor = level(and, { "^": (a, b) => a ^ b }), or = level(xor, { "|": (a, b) => a | b });
  const value = or();
  if (at < list.length) throw new Error(`"${list[at]}" is in the wrong place.`);
  return value;
}

/** One value in every way that matters for a machine. */
export function views(value, bits = 32) {
  const text = (base, group) => value.toString(base).toUpperCase().padStart(base === 10 ? 1 : Math.ceil(bits / Math.log2(base)), "0").replace(new RegExp(`(?<=.)(?=(?:.{${group}})+$)`, "g"), " ");
  const result = { hex: text(16, 4), bin: text(2, 4), oct: text(8, 3), unsigned: value.toString(), signed: BigInt.asIntN(bits, value).toString() };
  if (bits === 32 || bits === 64) {
    const data = new DataView(new ArrayBuffer(8));
    data.setBigUint64(0, bits === 64 ? value : value << 32n);
    result.float = bits === 64 ? String(data.getFloat64(0)) : String(Number(data.getFloat32(0).toPrecision(9)));
  }
  if (bits === 8 && value > 31n && value < 127n) result.char = String.fromCharCode(Number(value));
  return result;
}

/** The bits of a decimal number as float or double. */
export function floatBits(number, bits = 32) {
  const data = new DataView(new ArrayBuffer(8));
  if (bits === 64) data.setFloat64(0, number);
  else data.setFloat32(0, number);
  return bits === 64 ? data.getBigUint64(0) : BigInt(data.getUint32(0));
}
