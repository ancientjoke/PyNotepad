// Exact numbers for the scientific calculator: sums of fractions times square roots, times a
// power of pi. "3/4 + root 2" stays what it is instead of turning into 2.164213562.

const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const Q = (n, d = 1n) => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; };
const LIMIT = 10n ** 40n;

/** t: root -> fraction in front of it, p: power of pi. Zero has no terms. */
const make = (terms, p = 0) => {
  const t = new Map();
  for (const [r, q] of terms) { const old = t.get(r), sum = old ? Q(old.n * q.d + q.n * old.d, old.d * q.d) : q; if (sum.n) t.set(r, sum); else t.delete(r); }
  for (const q of t.values()) if (q.n > LIMIT || -q.n > LIMIT || q.d > LIMIT) return null;
  return t.size > 6 ? null : { t, p: t.size ? p : 0 };
};

export const whole = (n) => make([[1n, Q(BigInt(n))]]);
export const ratio = (n, d) => (d ? make([[1n, Q(BigInt(n), BigInt(d))]]) : null);
export const PI = { t: new Map([[1n, Q(1n)]]), p: 1 };
export const isZero = (a) => a.t.size === 0;
/** The number as a fraction, or null if there are roots or pi in it. */
export const rational = (a) => (isZero(a) ? Q(0n) : a.p === 0 && a.t.size === 1 && a.t.has(1n) ? a.t.get(1n) : null);

/** A number as it was typed: "0.25" is 1/4. */
export function decimal(text) {
  const [whole_, part = ""] = text.split(".");
  return part.length > 25 ? null : make([[1n, Q(BigInt(`${whole_ || "0"}${part}`), 10n ** BigInt(part.length))]]);
}

export function add(a, b) {
  if (!a || !b) return null;
  if (isZero(a)) return b;
  if (isZero(b)) return a;
  return a.p === b.p ? make([...a.t, ...b.t], a.p) : null;
}
export const neg = (a) => a && make([...a.t].map(([r, q]) => [r, Q(-q.n, q.d)]), a.p);
export const sub = (a, b) => a && b && add(a, neg(b));

/** Everything that can leave the root: 72 is 6 times the root of 2. */
function squares(n) {
  let out = 1n, rest = n;
  for (let f = 2n; f * f <= rest && f < 2000n; f++) while (rest % (f * f) === 0n) { rest /= f * f; out *= f; }
  return [out, rest];
}

export function mul(a, b) {
  if (!a || !b) return null;
  const terms = [];
  for (const [r, q] of a.t) for (const [s, w] of b.t) { const [out, rest] = squares(r * s); terms.push([rest, Q(q.n * w.n * out, q.d * w.d)]); }
  return make(terms, a.p + b.p);
}

export function div(a, b) {
  if (!a || !b || isZero(b)) return null;
  const parts = [...b.t];
  if (parts.length === 1) {
    const [r, q] = parts[0]; // 1 / (q root r) = root r / (q r)
    return mul(a, make([[r, Q(q.d, q.n * r)]], -b.p));
  }
  if (parts.length > 2) return null;
  const other = make([parts[0], [parts[1][0], Q(-parts[1][1].n, parts[1][1].d)]], 0), below = mul({ ...b, p: 0 }, other);
  return below && parts.length === 2 ? div(mul(a, other), { ...below, p: b.p }) : null;
}

export function power(a, n) {
  if (!a || !Number.isInteger(n) || Math.abs(n) > 200) return null;
  if (n < 0) return isZero(a) ? null : div(whole(1), power(a, -n));
  let result = whole(1);
  for (let i = 0; i < n && result; i++) result = mul(result, a);
  return result;
}

const rootOf = (v, n) => { let low = 0n, high = v + 1n; while (high - low > 1n) { const mid = (low + high) / 2n; if (mid ** n <= v) low = mid; else high = mid; } return low ** n === v ? low : null; };
/** The n-th root: any fraction for square roots, only perfect powers for the others. */
export function root(a, n = 2) {
  const q = a && rational(a);
  if (!q || n < 2 || n > 60) return null;
  if (n === 2) {
    if (q.n < 0n) return null;
    if (q.n * q.d > 10n ** 24n) return null;
    const [out, rest] = squares(q.n * q.d);
    return make([[rest, Q(out, q.d)]]);
  }
  if (q.n < 0n && n % 2 === 0) return null;
  const big = BigInt(n), up = rootOf(q.n < 0n ? -q.n : q.n, big), down = rootOf(q.d, big);
  return up === null || down === null ? null : make([[1n, Q(q.n < 0n ? -up : up, down)]]);
}

export function number(a) {
  let sum = 0;
  for (const [r, q] of a.t) sum += (Number(q.n) / Number(q.d)) * Math.sqrt(Number(r));
  return sum * Math.PI ** a.p;
}

/**
 * How it is written: { terms: [[factor, root]...], below, pi }, or null if a decimal number is
 * better, as on the calculator: at most ten digits, two roots, and pi only once.
 */
export function written(a) {
  if (!a) return null;
  if (isZero(a)) return { terms: [[0n, 1n]], below: 1n, pi: false };
  if (a.p < 0 || a.p > 1 || a.t.size > 2) return null;
  let below = 1n;
  for (const q of a.t.values()) below = (below * q.d) / gcd(below, q.d);
  const terms = [...a.t].map(([r, q]) => [q.n * (below / q.d), r]).sort((x, y) => (x[1] < y[1] ? -1 : 1));
  // A positive term goes to the front: root 6 - root 2
  if (terms.length === 2 && terms[0][0] < 0n && terms[1][0] > 0n) terms.reverse();
  const plain = terms.length === 1 && terms[0][1] === 1n, digits = [...terms.flat(), below].filter((v) => v !== 1n).map((v) => String(v < 0n ? -v : v).length).reduce((x, y) => x + y, 0);
  if (digits > 10 || (!plain && terms.some(([c, r]) => (c < 0n ? -c : c) > 999n || r > 999n || below > 999n))) return null;
  return { terms, below, pi: a.p === 1 };
}

// Angles in steps of 15 degrees have exact sines
const S = (list) => make(list.map(([r, n, d]) => [BigInt(r), Q(BigInt(n), BigInt(d))]));
const SINES = [whole(0), S([[6, 1, 4], [2, -1, 4]]), ratio(1, 2), S([[2, 1, 2]]), S([[3, 1, 2]]), S([[6, 1, 4], [2, 1, 4]]), whole(1)];
const sine = (n) => { const m = ((n % 24) + 24) % 24; return m <= 6 ? SINES[m] : m <= 12 ? SINES[12 - m] : neg(sine(m - 12)); };
const equal = (a, b) => { const d = a && b && sub(a, b); return Boolean(d) && isZero(d); };
/** How many steps of 15 degrees an angle has, or null. `unit`: D, R or G. */
const stepsOf = (a, unit) => { const q = a && (unit === "R" ? (isZero(a) ? Q(0n) : a.p === 1 ? rational({ ...a, p: 0 }) : null) : rational(a)); if (!q) return null; const steps = Q(q.n * (unit === "R" ? 12n : unit === "D" ? 1n : 3n), q.d * (unit === "R" ? 1n : unit === "D" ? 15n : 50n)); return steps.d === 1n ? Number(steps.n % 24n) : null; };
export function trig(name, a, unit) {
  const n = stepsOf(a, unit);
  if (n === null) return null;
  if (name === "sin") return sine(n);
  if (name === "cos") return sine(n + 6);
  const c = sine(n + 6);
  return isZero(c) ? null : div(sine(n), c);
}
export function arc(name, a, unit) {
  if (!a) return null;
  const from = name === "acos" ? 0 : -6, to = name === "acos" ? 12 : 6;
  for (let n = from; n <= to; n++) {
    if (name === "atan" && Math.abs(n) === 6) continue;
    if (equal(name === "asin" ? sine(n) : name === "acos" ? sine(n + 6) : div(sine(n), sine(n + 6)), a)) return unit === "R" ? mul(PI, ratio(n, 12)) : unit === "D" ? whole(n * 15) : ratio(n * 50, 3);
  }
  return null;
}
