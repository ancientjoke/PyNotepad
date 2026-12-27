// Calculates drawn circuits: voltages and currents at rest, small signals and AC with phasors.
// Modified nodal analysis; parts that are not linear are found with Newton's method.

import { netlist, nice } from "./netlist.js";

const VT = 0.025852; // kT/q at 300 K
const DIODES = { diode: [1e-14, 1], photo: [1e-14, 1], zener: [1e-14, 1], led: [1.6e-19, 2], schottky: [1e-8, 1.05] };
const RESISTORS = new Set(["res", "resiec", "resvar", "lamp", "motor", "impz"]), SOURCES = new Set(["vdc", "cell", "battery", "pulse", "vac"]);
const PASSIVE = { amm: 1e-6, fuse: 1e-3 };
export const isElectric = (id) => RESISTORS.has(id) || SOURCES.has(id) || id in DIODES || id in PASSIVE || ["cap", "cappol", "ind", "indcore", "idc", "npn", "pnp", "nmos", "pmos", "nmosl", "pmosl", "njf", "pjf", "opamp", "opamp5", "volt", "sw", "push", "trafo", "trafoid", "bridge"].includes(id);

/** Gauss with complex numbers: m[row] holds re, im, re, im ... with the right side at the end. */
function eliminate(m, n) {
  const w = 2 * (n + 1);
  for (let c = 0; c < n; c++) {
    let best = c, size = 0;
    for (let r = c; r < n; r++) { const s = Math.hypot(m[r][2 * c], m[r][2 * c + 1]); if (s > size) [best, size] = [r, s]; }
    if (size < 1e-24) return null;
    [m[c], m[best]] = [m[best], m[c]];
    const p = m[c], d = p[2 * c] ** 2 + p[2 * c + 1] ** 2, [ir, ii] = [p[2 * c] / d, -p[2 * c + 1] / d];
    for (let r = 0; r < n; r++) {
      const q = m[r], a = q[2 * c], b = q[2 * c + 1];
      if (r === c || (!a && !b)) continue;
      const [fr, fi] = [a * ir - b * ii, a * ii + b * ir];
      for (let k = 2 * c; k < w; k += 2) { const [x, y] = [p[k], p[k + 1]]; q[k] -= fr * x - fi * y; q[k + 1] -= fr * y + fi * x; }
    }
  }
  return Array.from({ length: n }, (_, i) => { const p = m[i], [a, b, x, y] = [p[2 * i], p[2 * i + 1], p[2 * n], p[2 * n + 1]], d = a * a + b * b; return [(x * a + y * b) / d, (y * a - x * b) / d]; });
}

const softExp = (x) => (x > 80 ? Math.exp(80) * (1 + x - 80) : Math.exp(x));
/** A step of a junction must not be too large, or the exponential runs away. */
const limited = (v, was, is, vt) => { const top = vt * Math.log(vt / (Math.SQRT2 * is)); return v > top && Math.abs(v - was) > 2 * vt ? (was > 0 ? was + vt * Math.sign(v - was) * Math.log(1 + Math.abs(v - was) / vt) : vt * Math.log(Math.max(v, vt) / vt)) : v; };

export class Circuit {
  constructor(items) {
    const { parts, nets, ground } = netlist(items);
    this.nets = nets;
    this.notes = [];
    this.parts = parts.filter((p) => isElectric(p.id));
    this.unknown = [...new Set(parts.filter((p) => !isElectric(p.id) && !/^gnd|^vcc$/.test(p.id)).map((p) => p.item.fig))];
    this.supplies = parts.filter((p) => p.id === "vcc").filter((p, i, all) => all.findIndex((o) => o.pins.a === p.pins.a) === i);
    this.zero = ground;
    if (this.zero === null) {
      const source = this.parts.find((p) => SOURCES.has(p.id)) || this.parts[0];
      this.zero = source ? Object.values(source.pins).at(-1) : 0;
      if (source) this.notes.push(`There is no ground: the lower end of ${source.name} is taken as 0 V.`);
    }
    // Pins that lead nowhere
    this.loose = this.parts.flatMap((p) => Object.entries(p.pins).filter(([, n]) => nets[n].pins.length < 2).map(([pin]) => ({ part: p, pin }))).filter(({ part }) => !/^opamp5$/.test(part.id));
    for (const p of this.parts) this.read(p);
    this.hz = this.parts.find((p) => p.id === "vac" && p.hz)?.hz ?? 50;
    this.hasAc = this.parts.some((p) => p.id === "vac");
    this.linear = !this.parts.some((p) => p.id in DIODES || /^(npn|pnp|nmos|pmos|njf|pjf|opamp|bridge)/.test(p.id));
    this.label();
  }

  /** What a part is worth, and what is assumed if nothing was written. */
  read(p) {
    const assume = (value, unit, what = "") => { if (p.value === null) { p.value = value; this.notes.push(`${p.name || "A part"} has no value: ${nice(value, unit)}${what} is used.`); } }, raw = p.raw || "";
    const named = (letters) => { const m = raw.match(new RegExp(`(?:${letters})\\s*=?\\s*([-\u2212]?\\d+(?:\\.\\d+)?)\\s*([km\u00b5\u03bcu]?)`)); return m ? Number(m[1].replace("\u2212", "-")) * ({ k: 1e3, m: 1e-3, "\u00b5": 1e-6, "\u03bc": 1e-6, u: 1e-6 }[m[2]] || 1) : null; };
    if (p.id === "impz") { const m = raw.match(/(-?\d+(?:\.\d+)?)\s*([+-])\s*(?:j\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*j)/); if (m) { p.z = [Number(m[1]), Number(`${m[2]}${m[3] || m[4]}`)]; p.value = p.z[0]; } }
    if (RESISTORS.has(p.id)) { assume({ lamp: 100, motor: 10 }[p.id] || 1000, "\u03a9"); if (p.value <= 0) p.value = 1e-6; }
    else if (/^cap/.test(p.id)) assume(1e-6, "F");
    else if (/^ind/.test(p.id)) assume(1e-3, "H");
    else if (SOURCES.has(p.id)) assume(p.id === "vac" ? 10 : p.id === "cell" ? 1.5 : 5, "V");
    else if (p.id === "idc") assume(1e-3, "A");
    else if (p.id === "zener") { p.breakdown = p.value ?? 5.1; if (p.value === null) this.notes.push(`${p.name}: 5.1 V is used as its Zener voltage.`); }
    else if (/^(npn|pnp)$/.test(p.id)) { p.beta = named("\u03b2|beta|hFE") ?? (p.value > 5 ? p.value : null); if (!p.beta) { p.beta = 100; this.notes.push(`${p.name}: \u03b2 = 100 is used.`); } }
    else if (/^(nmos|pmos)/.test(p.id)) { p.k = named("k|K|kn|kp") ?? 2e-3; p.vt = Math.abs(named("Vt|VT|Vth|Vtn|Vtp") ?? 1); if (named("k|K|kn|kp") === null) this.notes.push(`${p.name}: k = 2 mA/V\u00b2 and V\u209c = ${p.vt} V are used.`); }
    else if (/^[np]jf$/.test(p.id)) { p.k = named("k|K") ?? 5e-3; p.vt = -Math.abs(named("Vp|VP|Vt") ?? 2); this.notes.push(`${p.name}: V\u209a = ${p.vt} V is used.`); }
    else if (/^trafo/.test(p.id)) { if (p.ratio === null) { p.ratio = 1; this.notes.push(`${p.name}: 1:1 is used, write for example 10:1 beside it.`); } }
    else if (/^(sw|push)$/.test(p.id) && !p.closed) this.notes.push(`${p.name} is open. Write "closed" beside it to close it.`);
  }

  /** Names for the nets: the ground is 0, supplies keep their name, the others are A, B, C from left to right. */
  label() {
    this.names = this.nets.map(() => "");
    this.names[this.zero] = "0";
    for (const s of this.supplies) if (s.pins.a !== this.zero) this.names[s.pins.a] = (s.item.cap || "Vcc").trim().split(/\s/)[0];
    const at = (n) => { const all = [...this.nets[n].points, ...this.nets[n].wires.flatMap((w) => w.poly)]; return [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))]; };
    this.order = this.nets.map((_, i) => i).filter((i) => this.parts.some((p) => Object.values(p.pins).includes(i)));
    let k = 0;
    for (const i of [...this.order].sort((a, b) => at(a)[0] - at(b)[0] || at(a)[1] - at(b)[1])) if (!this.names[i]) { this.names[i] = "ABCDEFGHJKLMNPQRSTUVWXYZ"[k] || `N${k}`; k++; }
  }

  // The equations ------------------------------------------------------------------------------------

  /** `omega` null means at rest. `x` is the solution that the parts that are not linear are looked at from. */
  build(x, omega, { gmin = 1e-12, scale = 1, gain = 1e6, last = null } = {}) {
    const index = new Map(), ac = omega !== null;
    for (const i of this.order) if (i !== this.zero) index.set(i, index.size);
    const branches = [], at = (n) => (n === this.zero ? -1 : index.get(n) ?? -1), nodes = index.size, branch = (p) => { branches.push(p); return nodes + branches.length - 1; };
    const stamps = [], rights = [], put = (r, c, re, im = 0) => { if (r >= 0 && c >= 0) stamps.push([r, c, re, im]); }, right = (r, re, im = 0) => { if (r >= 0) rights.push([r, re, im]); };
    const v = (n) => (!x || n === this.zero ? 0 : x[index.get(n)]?.[0] ?? 0);
    const admit = (a, b, re, im = 0) => { put(at(a), at(a), re, im); put(at(b), at(b), re, im); put(at(a), at(b), -re, -im); put(at(b), at(a), -re, -im); };
    const inject = (from, to, i, j = 0) => { right(at(from), -i, -j); right(at(to), i, j); };
    /** A source between p and n; its current is an unknown of its own. */
    const source = (p, a, b, re, im = 0, own = 0) => { const k = branch(p); if (own) put(k, k, -own); put(at(a), k, 1); put(at(b), k, -1); put(k, at(a), 1); put(k, at(b), -1); right(k, re, im); return k; };
    /** Current i(a to b) that depends on other voltages: value now, and how it changes with each. */
    const depends = (a, b, now, slopes) => { let rest = now; for (const [p, n, g] of slopes) { put(at(a), at(p), g); put(at(a), at(n), -g); put(at(b), at(p), -g); put(at(b), at(n), g); rest -= g * (v(p) - v(n)); } if (!ac) inject(a, b, rest); };
    const junction = (key, a, b, is, n = 1, sign = 1) => {
      let u = sign * (v(a) - v(b));
      if (last && !ac) { u = limited(u, last.get(key) ?? 0, is, n * VT); last.set(key, u); }
      const e = softExp(u / (n * VT));
      return { i: is * (e - 1), g: (is * e) / (n * VT) + gmin, u };
    };
    const diode = (key, a, b, id, vz) => {
      const [is, n] = DIODES[id], { i, g, u } = junction(key, a, b, is, n);
      put(at(a), at(a), g); put(at(b), at(b), g); put(at(a), at(b), -g); put(at(b), at(a), -g);
      if (!ac) inject(a, b, i - g * u);
      if (vz) { // it breaks through backwards
        let w = v(b) - v(a) - vz;
        if (last && !ac) { w = limited(w, last.get(`${key}z`) ?? 0, is, VT); last.set(`${key}z`, w); }
        const e = is * softExp(w / VT), h = e / VT;
        put(at(a), at(a), h); put(at(b), at(b), h); put(at(a), at(b), -h); put(at(b), at(a), -h);
        if (!ac) inject(b, a, e - h * (w + vz));
      }
    };
    for (const i of index.keys()) put(index.get(i), index.get(i), gmin);
    for (const s of this.supplies) if (s.pins.a !== this.zero && index.has(s.pins.a)) { const value = s.value ?? 5; source(s, s.pins.a, this.zero, ac ? 0 : value * scale); }
    for (const [k, p] of this.parts.entries()) {
      const { a, b, p: plus, n: minus } = p.pins;
      if (p.id === "impz" && p.z && ac) { const d = p.z[0] ** 2 + p.z[1] ** 2; admit(a, b, p.z[0] / d, -p.z[1] / d); }
      else if (RESISTORS.has(p.id)) admit(a, b, 1 / p.value);
      else if (p.id in PASSIVE) admit(a, b, 1 / PASSIVE[p.id]);
      else if (/^cap/.test(p.id)) { if (ac) admit(a, b, 0, omega * p.value); }
      else if (/^ind/.test(p.id)) { if (ac && omega) admit(a, b, 0, -1 / (omega * p.value)); else source(p, a, b, 0, 0, 1e-6); }
      else if (p.id === "vac") { const t = (p.angle * Math.PI) / 180; source(p, plus, minus, ac ? p.value * Math.cos(t) : 0, ac ? p.value * Math.sin(t) : 0); }
      else if (SOURCES.has(p.id)) source(p, plus, minus, ac ? 0 : p.value * scale);
      else if (p.id === "idc") { if (!ac) inject(minus, plus, p.value * scale); }
      else if (/^(sw|push)$/.test(p.id)) admit(a, b, p.closed ? 1e3 : 1e-12);
      else if (p.id in DIODES) diode(k, a, b, p.id, p.breakdown);
      else if (p.id === "bridge") { const { ac1, ac2, plus: hi, minus: lo } = p.pins; diode(`${k}a`, ac1, hi, "diode"); diode(`${k}b`, ac2, hi, "diode"); diode(`${k}c`, lo, ac1, "diode"); diode(`${k}d`, lo, ac2, "diode"); }
      else if (/^(npn|pnp)$/.test(p.id)) {
        const s = p.id === "npn" ? 1 : -1, is = 1e-14, { b: base, c, e } = p.pins, f = junction(`${k}f`, base, e, is, 1, s), r = junction(`${k}r`, base, c, is, 1, s);
        // Transport model: collector = f - r - r/1, base = f/beta + r/1
        const flow = (from, to, now, slopes) => { let rest = now; for (const [q, n, g, u] of slopes) { put(at(from), at(q), g); put(at(from), at(n), -g); put(at(to), at(q), -g); put(at(to), at(n), g); rest -= s * g * u; } if (!ac) inject(from, to, rest); };
        flow(c, e, s * (f.i - r.i), [[base, e, f.g, f.u], [base, c, -r.g, r.u]]);
        flow(base, e, (s * f.i) / p.beta, [[base, e, f.g / p.beta, f.u]]);
        flow(base, c, s * r.i, [[base, c, r.g, r.u]]);
        p.now = { ic: s * (f.i - 2 * r.i), ib: s * (f.i / p.beta + r.i), gm: f.g, region: r.u > 0.4 ? "saturation" : f.u > 0.4 ? "active" : "cut off" };
      } else if (/^(nmos|pmos|njf|pjf)/.test(p.id)) {
        const s = /^n/.test(p.id) ? 1 : -1, { g, d, s: src } = p.pins;
        let [hi, lo] = [d, src];
        if (s * (v(d) - v(src)) < 0) [hi, lo] = [src, d]; // drain and source change places
        const over = s * (v(g) - v(lo)) - p.vt, across = s * (v(hi) - v(lo)), on = over > 0, triode = on && across < over;
        const i = !on ? 0 : triode ? p.k * (over * across - across ** 2 / 2) : (p.k / 2) * over ** 2, gm = !on ? 0 : triode ? p.k * across : p.k * over, gds = !on ? 0 : triode ? p.k * (over - across) : 0;
        depends(hi, lo, s * i, [[g, lo, gm], [hi, lo, gds + 1e-9]]);
        p.now = { id: (hi === d ? 1 : -1) * s * i, gm, region: !on ? "cut off" : triode ? "triode" : "saturation" };
      } else if (/^opamp/.test(p.id)) {
        const { plus: up, minus: down, out, vp, vn } = p.pins, joined = (n) => n !== undefined && this.nets[n].pins.length > 1, top = joined(vp) ? v(vp) || 15 : 15, low = joined(vn) ? (n => (n === this.zero ? 0 : v(n) || -15))(vn) : -15;
        const kk = branch(p);
        put(at(out), kk, 1); put(kk, at(out), 1);
        // Within its supplies it is linear, beyond them it stays at one of them
        if (!p.stuck) { put(kk, at(up), -gain); put(kk, at(down), gain); if (!ac) right(kk, (top + low) / 2); } else if (!ac) right(kk, p.stuck > 0 ? top : low);
        p.rails = [low, top];
        p.now = { saturated: Boolean(p.stuck) };
      } else if (/^trafo/.test(p.id)) {
        const { p1, p2, s1, s2 } = p.pins;
        if (!ac) { source({ ...p, half: 1 }, p1, p2, 0, 0, 1e-6); source({ ...p, half: 2 }, s1, s2, 0, 0, 1e-6); continue; }
        const kk = branch(p); // v1 = n v2, i2 = -n i1
        put(at(p1), kk, 1); put(at(p2), kk, -1); put(at(s1), kk, -p.ratio); put(at(s2), kk, p.ratio);
        put(kk, at(p1), 1); put(kk, at(p2), -1); put(kk, at(s1), -p.ratio); put(kk, at(s2), p.ratio);
      }
    }
    const n = nodes + branches.length, m = Array.from({ length: n }, () => new Float64Array(2 * (n + 1)));
    for (const [r, c, re, im] of stamps) { m[r][2 * c] += re; m[r][2 * c + 1] += im; }
    for (const [r, re, im] of rights) { m[r][2 * n] += re; m[r][2 * n + 1] += im; }
    return { m, n, index, branches, nodes };
  }

  /** Voltages and currents at rest. Null if there is no solution. */
  rest() {
    if (this.dc !== undefined) return this.dc;
    const run = (start, options, rounds = 160) => {
      let x = start;
      const last = new Map();
      for (let round = 0; round < rounds; round++) {
        const { m, n } = this.build(x, null, { ...options, last }), next = eliminate(m, n);
        if (!next || next.some(([v]) => !Number.isFinite(v))) return null;
        const step = x ? Math.max(...next.map(([v], i) => Math.abs(v - (x[i]?.[0] ?? 0)))) : Infinity;
        if (step < 1e-9 || (this.linear && round)) return next;
        // Large steps are cut, so that it does not jump from one end to the other
        const cut = x && round > 12 && step > 2 ? 2 / step : x && round > 60 ? 0.5 : 1;
        x = cut < 1 ? next.map(([v], i) => [x[i][0] + (v - x[i][0]) * cut, 0]) : next;
      }
      return null;
    };
    const amps = this.parts.filter((p) => /^opamp/.test(p.id)), find = (start) => {
      let x = run(start, {});
      if (!x && !this.linear) { for (const scale of [0.05, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1]) x = run(x, { scale, gmin: 1e-9 }, 300) || x; x = x && run(x, {}, 300); }
      return x;
    };
    for (const p of amps) p.stuck = 0;
    let x = find(null);
    for (let round = 0; x && round < 3 * amps.length + 2; round++) {
      const { index } = this.build(x, null), v = (n) => (n === this.zero ? 0 : x[index.get(n)][0]);
      const wrong = amps.find((p) => { const [low, top] = p.rails, out = v(p.pins.out), d = v(p.pins.plus) - v(p.pins.minus); return !p.stuck ? out > top + 1e-6 || out < low - 1e-6 : p.stuck * d < 0; });
      if (!wrong) break;
      wrong.stuck = wrong.stuck ? 0 : v(wrong.pins.out) > wrong.rails[1] ? 1 : -1;
      x = find(null);
    }
    if (!x) return (this.dc = null);
    const { index, branches, nodes } = this.build(x, null);
    this.x = x;
    return (this.dc = this.result(x, index, branches, nodes, null));
  }

  /** Phasors at a frequency. The amplitudes are those that are written at the sources. */
  signal(hz = this.hz) {
    if (!this.rest()) return null;
    const omega = 2 * Math.PI * hz, { m, n, index, branches, nodes } = this.build(this.x, omega), x = eliminate(m, n);
    return x && this.result(x, index, branches, nodes, omega);
  }

  result(x, index, branches, nodes, omega) {
    const volt = this.nets.map((_, i) => (i === this.zero ? [0, 0] : index.has(i) ? x[index.get(i)] : null)), ac = omega !== null, minus = (a, b) => [a[0] - b[0], a[1] - b[1]], times = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
    const parts = [];
    for (const p of this.parts) {
      const { a, b, p: plus, n } = p.pins, k = branches.indexOf(p), own = k >= 0 ? x[nodes + k] : null;
      let v = null, i = null;
      if (a !== undefined && b !== undefined && p.pins.c === undefined) v = minus(volt[a], volt[b]);
      else if (plus !== undefined && n !== undefined) v = minus(volt[plus], volt[n]);
      if (p.id === "impz" && p.z && ac) { const d = p.z[0] ** 2 + p.z[1] ** 2; i = times(v, [p.z[0] / d, -p.z[1] / d]); }
      else if (RESISTORS.has(p.id)) i = [v[0] / p.value, v[1] / p.value];
      else if (p.id in PASSIVE) i = [v[0] / PASSIVE[p.id], v[1] / PASSIVE[p.id]];
      else if (/^cap/.test(p.id)) i = ac ? times(v, [0, omega * p.value]) : [0, 0];
      else if (/^ind/.test(p.id)) i = ac ? times(v, [0, -1 / (omega * p.value)]) : own;
      else if (SOURCES.has(p.id)) i = own && [-own[0], -own[1]]; // out of the plus pole
      else if (p.id === "idc") i = ac ? [0, 0] : [p.value, 0];
      else if (/^(sw|push)$/.test(p.id)) i = [v[0] * (p.closed ? 1e3 : 0), v[1] * (p.closed ? 1e3 : 0)];
      else if (p.id in DIODES && !ac) { const [is, m] = DIODES[p.id]; i = [is * (softExp(v[0] / (m * VT)) - 1) - (p.breakdown ? is * softExp((-v[0] - p.breakdown) / VT) : 0), 0]; }
      parts.push({ part: p, v, i, now: p.now && !ac ? { ...p.now } : null });
    }
    return { volt, parts, omega };
  }

  /** How large the voltage of a net is over the frequency: [[hz, amplitude, degrees] ...] */
  sweep(net, from = 1, to = 1e6, steps = 120) {
    return Array.from({ length: steps + 1 }, (_, k) => { const hz = from * (to / from) ** (k / steps), r = this.signal(hz), v = r?.volt[net]; return v ? [hz, Math.hypot(...v), (Math.atan2(v[1], v[0]) * 180) / Math.PI] : null; }).filter(Boolean);
  }

  // How it is done by hand ----------------------------------------------------------------------------

  /** Node voltages step by step, as lines of { text } and { tex }. Only for resistors and sources. */
  working() {
    const dc = this.rest(), simple = this.linear && !this.hasAc && this.parts.every((p) => RESISTORS.has(p.id) || SOURCES.has(p.id) || p.id === "idc" || /^(cap|ind|volt|amm|sw|push|fuse)/.test(p.id));
    if (!dc || !simple) return null;
    const V = (n) => `V_{${this.names[n].length > 1 ? `\\mathrm{${this.names[n]}}` : this.names[n]}}`, num = (v, unit) => { const [n, u = ""] = nice(v, unit).split(" "); return `${n}\\,\\mathrm{${u.replace("\u03a9", "\\Omega").replace("\u00b5", "\\mu ")}}`; }, lines = [];
    const short = (p) => (/^(ind|amm|fuse)/.test(p.id) || (/^(sw|push)$/.test(p.id) && p.closed) ? 0 : null), fixedBy = this.parts.filter((p) => SOURCES.has(p.id) || short(p) !== null).map((p) => ({ p, a: p.pins.p ?? p.pins.a, b: p.pins.n ?? p.pins.b, e: short(p) ?? p.value }));
    for (const s of this.supplies) if (s.pins.a !== this.zero) fixedBy.push({ p: s, a: s.pins.a, b: this.zero, e: s.value ?? 5 });
    // Nets that sources tie together have a common reference
    const group = new Map(this.order.map((n) => [n, { base: n, plus: 0 }]));
    for (const { a, b, e } of fixedBy) {
      const [ga, gb] = [group.get(a), group.get(b)];
      if (!ga || !gb || ga.base === gb.base) continue;
      const [keep, move, d] = ga.base === this.zero ? [ga, gb, ga.plus - e - gb.plus] : [gb, ga, gb.plus + e - ga.plus];
      for (const [n, g] of group) if (g.base === move.base) group.set(n, { base: keep.base, plus: g.plus + d });
    }
    if (!group.has(this.zero)) return null;
    lines.push({ text: `Choose the reference node (0 V) and name the other nodes: ${this.order.filter((n) => n !== this.zero).map((n) => this.names[n]).join(", ")}.` });
    if (this.parts.some((p) => /^cap/.test(p.id))) lines.push({ text: "With DC, no current flows through a capacitor: leave it out." });
    if (this.parts.some((p) => /^ind/.test(p.id))) lines.push({ text: "With DC, there is no voltage across an inductor: it acts like a wire." });
    const known = this.order.filter((n) => n !== this.zero && group.get(n).base === this.zero);
    if (known.length) lines.push({ text: "Voltages that the sources fix:" }, ...known.map((n) => ({ tex: `${V(n)} = ${num(group.get(n).plus, "V")}` })));
    const bases = [...new Set(this.order.map((n) => group.get(n).base))].filter((n) => n !== this.zero), resistors = this.parts.filter((p) => RESISTORS.has(p.id) && p.pins.a !== p.pins.b);
    for (const base of bases) {
      const own = this.order.filter((n) => group.get(n).base === base);
      if (own.length > 1) { lines.push({ text: `A source ties ${own.map((n) => this.names[n]).join(" and ")} together, so they are one supernode:` }); for (const n of own) if (n !== base) { const d = group.get(n).plus; lines.push({ tex: `${V(n)} = ${V(base)} ${d < 0 ? "-" : "+"} ${num(Math.abs(d), "V")}` }); } }
      const terms = [], currents = [];
      for (const p of resistors) {
        const [inA, inB] = [own.includes(p.pins.a), own.includes(p.pins.b)];
        if (inA === inB) continue;
        const [n, o] = inA ? [p.pins.a, p.pins.b] : [p.pins.b, p.pins.a];
        terms.push(`\\frac{${o === this.zero ? V(n) : `${V(n)} - ${group.get(o).base === this.zero ? num(group.get(o).plus, "V") : V(o)}`}}{${num(p.value, "\u03a9")}}`);
      }
      for (const p of this.parts) if (p.id === "idc") { const into = own.includes(p.pins.p), out = own.includes(p.pins.n); if (into !== out) currents.push(`${into ? "-" : "+"} ${num(p.value, "A")}`); }
      if (!terms.length && !currents.length) continue;
      lines.push({ text: `Kirchhoff's current law at ${own.map((n) => this.names[n]).join(" and ")}: the currents that leave add up to zero.` }, { tex: `${terms.join(" + ") || "0"} ${currents.join(" ")} = 0` });
    }
    if (bases.length) lines.push({ text: bases.length > 1 ? "Solve the equations together:" : "Solve for the voltage:" }, ...this.order.filter((n) => bases.includes(group.get(n).base)).map((n) => ({ tex: `${V(n)} = ${num(dc.volt[n][0], "V")}` })));
    const through = dc.parts.filter(({ part }) => RESISTORS.has(part.id));
    if (through.length) lines.push({ text: "Currents with Ohm's law:" }, ...through.map(({ part: p, v, i }) => ({ tex: `I_{${p.name}} = \\frac{${num(v[0], "V")}}{${num(p.value, "\u03a9")}} = ${num(i[0], "A")}` })));
    return lines;
  }
}
