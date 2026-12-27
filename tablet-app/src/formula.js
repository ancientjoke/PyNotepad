// Understands formulas such as "2x^2 - sin(x)/3" and turns them into functions of x.

const FUNCTIONS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, floor: Math.floor, ceil: Math.ceil, sign: Math.sign,
};
const CONSTANTS = { pi: Math.PI, e: Math.E };

function tokens(text, vars) {
  const found = [], source = text.toLowerCase().replace(vars.length > 1 ? /^\s*(?:z|f\(x,\s*y\)|y'|dy\/dx)\s*=/ : /^\s*(?:y|f\(x\))\s*=/, "").replaceAll("\u03c0", "pi").replaceAll("\u00b7", "*").replaceAll("\u2212", "-").replaceAll("**", "^").replaceAll("\u00b2", "^2").replaceAll("\u00b3", "^3");
  const names = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), ...vars].sort((a, b) => b.length - a.length);
  for (let i = 0; i < source.length;) {
    const rest = source.slice(i), number = rest.match(/^(?:\d+\.?\d*|\.\d+)/), name = names.find((n) => rest.startsWith(n));
    if (/^\s/.test(rest)) { i++; continue; }
    if (number) { found.push(Number(number[0])); i += number[0].length; }
    else if (name) { found.push(name); i += name.length; }
    else if ("+-*/^()|".includes(rest[0])) { found.push(rest[0]); i++; }
    else throw new Error(`"${rest[0]}" is not understood.`);
  }
  return found;
}

/** Returns a function of x, or of all `vars`. Throws an error with a message for the user. */
export function parseFormula(text, vars = ["x"]) {
  const list = tokens(text, vars);
  let at = 0;
  const peek = () => list[at], take = () => list[at++];
  const starts = (t) => typeof t === "number" || t === "(" || vars.includes(t) || t in CONSTANTS || t in FUNCTIONS;
  const sum = () => {
    let left = product();
    while (peek() === "+" || peek() === "-") {
      const [op, a, b] = [take(), left, product()];
      left = op === "+" ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return left;
  };
  const product = () => {
    let left = signed();
    // "2x" and "x(x+1)" are products as well
    while (peek() === "*" || peek() === "/" || (at < list.length && starts(peek()))) {
      const op = peek() === "*" || peek() === "/" ? take() : "*", [a, b] = [left, op === "*" && starts(peek()) ? power() : signed()];
      left = op === "*" ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
    }
    return left;
  };
  const signed = () => {
    if (peek() === "-") { take(); const a = signed(); return (x) => -a(x); }
    if (peek() === "+") { take(); return signed(); }
    return power();
  };
  const power = () => {
    const base = single();
    if (peek() !== "^") return base;
    take();
    const exponent = signed();
    return (x) => base(x) ** exponent(x);
  };
  const single = () => {
    const token = take();
    if (typeof token === "number") return () => token;
    // With several variables, what is called x here is the list of all of them
    if (vars.includes(token)) { const i = vars.indexOf(token); return vars.length === 1 ? (x) => x : (all) => all[i]; }
    if (token in CONSTANTS) return () => CONSTANTS[token];
    if (token === "(" || token === "|") {
      const inside = sum();
      if (take() !== (token === "(" ? ")" : "|")) throw new Error("A bracket is missing.");
      return token === "(" ? inside : (x) => Math.abs(inside(x));
    }
    if (token in FUNCTIONS) {
      const f = FUNCTIONS[token];
      if (peek() === "^") { // sin^2(x)
        take();
        const exponent = single(), inside = single();
        return (x) => f(inside(x)) ** exponent(x);
      }
      const inside = peek() === "(" ? single() : power();
      return (x) => f(inside(x));
    }
    throw new Error(token === undefined ? "The formula is not complete." : `"${token}" is in the wrong place.`);
  };
  const result = sum();
  if (at < list.length) throw new Error(`"${peek()}" is in the wrong place.`);
  return vars.length === 1 ? result : (...all) => result(all);
}

/** A height that shows the interesting part, even if the curve goes to infinity somewhere. */
export function goodRange(functions, from, to) {
  const values = functions.flatMap((f) => Array.from({ length: 401 }, (_, i) => f(from + ((to - from) * i) / 400))).filter(Number.isFinite).sort((a, b) => a - b);
  if (!values.length) return [-5, 5];
  let [low, high] = [values[Math.floor(values.length * 0.02)], values[Math.ceil(values.length * 0.98) - 1]];
  const whole = values[values.length - 1] - values[0];
  if (whole < (high - low) * 3) [low, high] = [values[0], values[values.length - 1]];
  if (high - low < 1e-9) [low, high] = [low - 1, high + 1];
  const pad = (high - low) * 0.08;
  return [Math.min(low - pad, 0), Math.max(high + pad, 0)];
}

/** Round distances for the numbers on an axis: 1, 2 or 5 times a power of ten. */
export function tick(range, wanted) {
  const raw = range / wanted, power = 10 ** Math.floor(Math.log10(raw)), n = raw / power;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * power;
}
