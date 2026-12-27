// Digital circuits that work: values on wires, truth tables, expressions.

import { netlist } from "./netlist.js";

const not = (v) => (v === null ? null : !v);
// With an input that is not known, a gate can still be sure: 0 AND anything is 0
const and = (list) => (list.includes(false) ? false : list.includes(null) ? null : true);
const or = (list) => (list.includes(true) ? true : list.includes(null) ? null : false);
const xor = (list) => (list.includes(null) ? null : list.filter(Boolean).length % 2 === 1);
const number = (list) => (list.includes(null) ? null : list.reduce((n, v) => n * 2 + (v ? 1 : 0), 0));
const bit = (n, i) => (n === null ? null : Boolean((n >> i) & 1));

const GATES = {};
for (const n of [2, 3, 4]) {
  const inputs = "abcd".slice(0, n).split("");
  for (const [name, f, turned] of [["and", and], ["nand", and, 1], ["or", or], ["nor", or, 1], ["xor", xor], ["xnor", xor, 1]]) GATES[name + n] = { in: inputs, out: ["y"], f: (v) => ({ y: turned ? not(f(inputs.map((i) => v[i]))) : f(inputs.map((i) => v[i])) }), op: name };
}
Object.assign(GATES, {
  nandor: { in: ["a", "b"], out: ["y"], f: (v) => ({ y: not(and([v.a, v.b])) }), op: "nand" }, norand: { in: ["a", "b"], out: ["y"], f: (v) => ({ y: not(or([v.a, v.b])) }), op: "nor" },
  buffer: { in: ["a"], out: ["y"], f: (v) => ({ y: v.a }), op: "is" }, schmitt: { in: ["a"], out: ["y"], f: (v) => ({ y: v.a }), op: "is" }, not: { in: ["a"], out: ["y"], f: (v) => ({ y: not(v.a) }), op: "not" },
  tristate: { in: ["a", "en"], out: ["y"], f: (v) => ({ y: v.en === false ? undefined : v.en ? v.a : null }) },
  ha: { in: ["a", "b"], out: ["s", "c"], f: (v) => ({ s: xor([v.a, v.b]), c: and([v.a, v.b]) }) },
  fa: { in: ["a", "b", "cin"], out: ["s", "cout"], f: (v) => ({ s: xor([v.a, v.b, v.cin]), cout: or([and([v.a, v.b]), and([v.cin, or([v.a, v.b])])]) }) },
  mux2: { in: ["i0", "i1", "s"], out: ["y"], f: (v) => ({ y: v.s === null ? (v.i0 === v.i1 ? v.i0 : null) : v.s ? v.i1 : v.i0 }) },
  dec24: { in: ["a1", "a0", "en"], out: ["y0", "y1", "y2", "y3"], f: (v) => { const n = number([v.a1, v.a0]); return Object.fromEntries([0, 1, 2, 3].map((i) => [`y${i}`, v.en === false ? false : n === null || v.en === null ? null : n === i])); } },
  dec38: { in: ["a2", "a1", "a0"], out: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `y${i}`), f: (v) => { const n = number([v.a2, v.a1, v.a0]); return Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`y${i}`, n === null ? null : n === i])); } },
  enc42: { in: ["d3", "d2", "d1", "d0"], out: ["y1", "y0", "v"], f: (v) => { const all = [v.d0, v.d1, v.d2, v.d3]; if (all.includes(null)) return { y1: null, y0: null, v: or(all) }; const n = all.lastIndexOf(true); return { y1: bit(Math.max(0, n), 1), y0: bit(Math.max(0, n), 0), v: n >= 0 }; } },
  add4: { in: ["a3", "a2", "a1", "a0", "b3", "b2", "b1", "b0", "cin"], out: ["s3", "s2", "s1", "s0", "cout"], f: (v) => { const a = number([v.a3, v.a2, v.a1, v.a0]), b = number([v.b3, v.b2, v.b1, v.b0]), n = a === null || b === null || v.cin === null ? null : a + b + (v.cin ? 1 : 0); return { s3: bit(n, 3), s2: bit(n, 2), s1: bit(n, 1), s0: bit(n, 0), cout: bit(n, 4) }; }, idle: { cin: false } },
});
GATES.mux2d = GATES.mux2;

/** Parts that remember: `next(state, inputs, edge)` with edge = the clock has just risen. */
const pair = (q) => ({ q, n: not(q) });
const MEMORY = {
  srlatch: { in: ["s", "r"], out: ["q", "n"], next: (q, v) => (v.s && v.r ? null : v.s ? true : v.r ? false : v.s === null || v.r === null ? null : q), show: pair },
  dlatch: { in: ["d", "en"], out: ["q", "n"], next: (q, v) => (v.en ? v.d : v.en === null ? null : q), show: pair },
  dff: { in: ["d", "c"], out: ["q", "n"], clock: "c", next: (q, v, edge) => (edge ? v.d : q), show: pair },
  dffe: { in: ["d", "en", "c"], out: ["q", "n"], clock: "c", next: (q, v, edge) => (edge && v.en ? v.d : q), show: pair, idle: { en: true } },
  dffr: { in: ["d", "c", "s", "r"], out: ["q", "n"], clock: "c", next: (q, v, edge) => (v.r ? false : v.s ? true : edge ? v.d : q), show: pair, idle: { s: false, r: false } },
  jkff: { in: ["j", "c", "k"], out: ["q", "n"], clock: "c", next: (q, v, edge) => (!edge ? q : v.j === null || v.k === null ? null : v.j ? (v.k ? not(q) : true) : v.k ? false : q), show: pair },
  tff: { in: ["t", "c"], out: ["q", "n"], clock: "c", next: (q, v, edge) => (!edge ? q : v.t === null ? null : v.t ? not(q) : q), show: pair },
  reg4: { in: ["d3", "d2", "d1", "d0", "c"], out: ["q3", "q2", "q1", "q0"], clock: "c", first: [false, false, false, false], next: (q, v, edge) => (edge ? [v.d3, v.d2, v.d1, v.d0] : q), show: (q) => ({ q3: q[0], q2: q[1], q1: q[2], q0: q[3] }) },
};
export const isLogic = (id) => Boolean(GATES[id] || MEMORY[id]) || ["lin", "lout", "clk", "seg7"].includes(id);

const place = (a, b) => (Math.abs(a[1] - b[1]) > 14 ? a[1] - b[1] : a[0] - b[0]);
const LETTERS = "ABCDEFGHJKLMNPRSTUVWX";

export class Logic {
  constructor(items) {
    const { parts, nets, ground } = netlist(items);
    this.nets = nets;
    this.parts = parts.filter((p) => isLogic(p.id) || /^gnd|^vcc$/.test(p.id));
    this.gates = this.parts.filter((p) => GATES[p.id] || MEMORY[p.id]);
    this.other = parts.filter((p) => !this.parts.includes(p)).length;
    this.values = nets.map(() => null);
    this.memory = new Map();
    this.clocks = new Map();
    for (const p of this.gates) if (MEMORY[p.id]) this.memory.set(p, MEMORY[p.id].first || false);
    this.fixed = new Map(); // nets with a level that never changes
    for (const p of this.parts) { if (p.id === "vcc") this.fixed.set(p.pins.a, true); if (/^gnd/.test(p.id)) this.fixed.set(p.pins.a, false); }
    if (ground !== null) this.fixed.set(ground, false);
    // Inputs are switches, clocks, and every net that nothing drives
    const driven = new Set(this.fixed.keys()), wanted = new Map();
    for (const p of this.gates) for (const pin of (GATES[p.id] || MEMORY[p.id]).out) if (p.pins[pin] !== undefined) driven.add(p.pins[pin]);
    for (const p of this.parts) if (p.id === "lin" || p.id === "clk") wanted.set(p.pins.y, { net: p.pins.y, part: p, name: p.item.cap || "", clock: p.id === "clk", at: this.spot(p.pins.y, p) });
    for (const p of this.gates) {
      const kind = GATES[p.id] || MEMORY[p.id];
      for (const pin of kind.in) { const net = p.pins[pin]; if (net === undefined || driven.has(net) || wanted.has(net)) continue; if (kind.idle && pin in kind.idle && nets[net].pins.length < 2 && !nets[net].wires.length) { this.fixed.set(net, kind.idle[pin]); continue; } wanted.set(net, { net, part: null, name: "", clock: kind.clock === pin, at: this.spot(net) }); }
    }
    this.inputs = [...wanted.values()].sort((a, b) => place(a.at, b.at));
    const lamps = this.parts.filter((p) => p.id === "lout").map((p) => ({ net: p.pins.a, part: p, name: p.item.cap || "" })), used = new Set(this.gates.flatMap((p) => (GATES[p.id] || MEMORY[p.id]).in.map((pin) => p.pins[pin])));
    this.parts.filter((p) => p.id === "seg7").forEach((p) => Object.values(p.pins).forEach((n) => used.add(n)));
    const open = this.gates.flatMap((p) => (GATES[p.id] || MEMORY[p.id]).out.filter((pin) => p.pins[pin] !== undefined && !used.has(p.pins[pin]) && !(pin === "n" && !nets[p.pins[pin]].wires.length)).map((pin) => ({ net: p.pins[pin], part: null, name: "" })));
    this.outputs = [...lamps, ...open.filter((o) => !lamps.some((l) => l.net === o.net))].map((o) => ({ ...o, at: this.spot(o.net, o.part, true) })).sort((a, b) => place(a.at, b.at));
    // Names that are missing
    const taken = new Set([...this.inputs, ...this.outputs].map((i) => i.name)), free = (letters) => { const c = [...letters].find((l) => !taken.has(l)) || `X${taken.size}`; taken.add(c); return c; };
    for (const i of this.inputs) i.name ||= i.clock && !taken.has("CLK") ? (taken.add("CLK"), "CLK") : free(LETTERS);
    for (const o of this.outputs) o.name ||= free("YZWQFGHJKLMNPRSTUVX");
    this.levels = new Map(this.inputs.map((i) => [i.net, false]));
    this.settle();
  }

  /** Where the value of a net is shown: at the open end of its wire, or at the pin. */
  spot(net, part = null, right = false) {
    const { wires, points } = this.nets[net], ends = wires.flatMap((w) => [w.poly[0], w.poly[w.poly.length - 1]]), free = ends.filter((e) => !points.some((p) => Math.hypot(p[0] - e[0], p[1] - e[1]) < 2) && ends.filter((o) => Math.hypot(o[0] - e[0], o[1] - e[1]) < 2).length < 2);
    if (part) return [part.item.x + part.item.w / 2, part.item.y + part.item.h / 2];
    return (free.length ? free : points).slice().sort((a, b) => (right ? b[0] - a[0] : a[0] - b[0]))[0] || [0, 0];
  }

  read(p, pins) {
    return Object.fromEntries(pins.map((pin) => [pin, p.pins[pin] === undefined ? null : this.values[p.pins[pin]]]));
  }

  /** Lets the values run through the gates until nothing changes any more. */
  settle() {
    this.problem = "";
    const rounds = this.gates.length * 4 + 20;
    for (let round = 0; round <= rounds; round++) {
      const next = this.nets.map((_, i) => (this.fixed.has(i) ? this.fixed.get(i) : this.levels.has(i) ? this.levels.get(i) : undefined)), clash = new Set();
      const drive = (net, v) => { if (net === undefined || v === undefined) return; if (next[net] === undefined) next[net] = v; else if (next[net] !== v) { clash.add(net); next[net] = null; } };
      for (const p of this.gates) {
        const gate = GATES[p.id], keep = MEMORY[p.id], out = gate ? gate.f(this.read(p, gate.in)) : keep.show(this.memory.get(p));
        for (const [pin, v] of Object.entries(out)) drive(p.pins[pin], v);
      }
      const values = next.map((v) => (v === undefined ? null : v)), same = values.every((v, i) => v === this.values[i]);
      this.values = values;
      let moved = false;
      for (const [p, was] of this.memory) {
        const keep = MEMORY[p.id], v = this.read(p, keep.in);
        let edge = false;
        if (keep.clock) { const c = v[keep.clock], before = this.clocks.get(p); edge = before === false && c === true; if (c !== null) this.clocks.set(p, c); }
        const now = keep.next(was, v, edge);
        if (String(now) !== String(was)) { this.memory.set(p, now); moved = true; }
      }
      this.clash = clash;
      if (clash.size) this.problem = "Two outputs are joined and want different values.";
      if (same && !moved) return true;
    }
    this.problem ||= "The circuit does not come to rest: an output leads back to its own input.";
    return false;
  }

  set(net, value) {
    this.levels.set(net, value);
    return this.settle();
  }

  toggle(net) {
    return this.set(net, !this.levels.get(net));
  }

  get remembers() {
    return this.memory.size > 0;
  }

  /** { inputs, outputs, rows: [[inputs..., outputs...]] } of a circuit without memory, or null. */
  table() {
    const { inputs, outputs } = this;
    if (this.remembers || !inputs.length || inputs.length > 6 || !outputs.length) return null;
    const before = new Map(this.levels), rows = [];
    for (let n = 0; n < 2 ** inputs.length; n++) {
      inputs.forEach((i, k) => this.levels.set(i.net, Boolean((n >> (inputs.length - 1 - k)) & 1)));
      this.settle();
      rows.push([...inputs.map((i) => this.values[i.net]), ...outputs.map((o) => this.values[o.net])]);
    }
    this.levels = before;
    this.settle();
    return { inputs: inputs.map((i) => i.name), outputs: outputs.map((o) => o.name), rows };
  }

  /** The formula of an output as it is drawn, in LaTeX; null if there are parts in it that are no gates. */
  expression(net, depth = 0) {
    if (this.fixed.has(net)) return { tex: this.fixed.get(net) ? "1" : "0", rank: 3 };
    const input = this.inputs.find((i) => i.net === net);
    if (input) return { tex: nameTex(input.name), rank: 3 };
    const gate = this.gates.find((p) => GATES[p.id]?.op && p.pins.y === net);
    if (!gate || depth > 24) return null;
    const { op, in: pins } = GATES[gate.id], parts = pins.map((pin) => this.expression(gate.pins[pin], depth + 1));
    if (parts.includes(null)) return null;
    if (op === "is") return parts[0];
    if (op === "not") return { tex: `\\overline{${parts[0].tex}}`, rank: 3 };
    const kind = op.replace(/^n(?=and|or)|^xn/, (m) => (m === "xn" ? "x" : "")), rank = { and: 2, or: 1, xor: 1 }[kind], sign = { and: "\\cdot ", or: "+", xor: "\\oplus " }[kind];
    const tex = parts.map((p) => (p.rank < rank || (p.rank === 1 && rank === 1 && kind === "xor") ? `(${p.tex})` : p.tex)).join(sign);
    return op !== kind ? { tex: `\\overline{${tex}}`, rank: 3 } : { tex, rank };
  }
}

export const nameTex = (name) => { const m = name.match(/^([A-Za-z]+)[ _]?(\d+)$/); return m ? `${m[1].length > 1 ? `\\mathrm{${m[1]}}` : m[1]}_{${m[2]}}` : name.length > 1 ? `\\mathrm{${name.replace(/[\\{}_^&%$#~]/g, "")}}` : name; };

/** The shortest sum of products (Quine and McCluskey). `ones` are the rows with a 1. Returns [[value, mask] ...] */
export function simplest(ones, inputs, free = []) {
  if (!ones.length) return [];
  let level = [...new Set([...ones, ...free])].map((v) => [v, 0]);
  const primes = [];
  while (level.length) {
    const used = new Set(), next = new Map();
    for (let i = 0; i < level.length; i++) for (let k = i + 1; k < level.length; k++) {
      const [[a, m], [b, o]] = [level[i], level[k]], d = a ^ b;
      if (m !== o || (d & (d - 1)) !== 0 || !d) continue;
      used.add(i).add(k);
      next.set(`${a & ~d} ${m | d}`, [a & ~d, m | d]);
    }
    level.forEach((p, i) => used.has(i) || primes.push(p));
    level = [...next.values()];
  }
  const covers = ([v, m], n) => (n & ~m) === (v & ~m), size = ([, m]) => inputs - m.toString(2).replaceAll("0", "").length;
  // Those that are needed anyway, then the smallest set for what is left
  const chosen = [];
  let left = [...ones];
  for (const n of ones) { const by = primes.filter((p) => covers(p, n)); if (by.length === 1 && !chosen.includes(by[0])) chosen.push(by[0]); }
  left = left.filter((n) => !chosen.some((p) => covers(p, n)));
  const rest = primes.filter((p) => !chosen.includes(p) && left.some((n) => covers(p, n)));
  let best = null;
  const cost = (list) => list.reduce((s, p) => s + 10 + size(p), 0), search = (open, list, from) => {
    if (best && cost(list) >= cost(best)) return;
    if (!open.length) { best = list; return; }
    for (const p of rest.filter((q) => covers(q, open[0]))) search(open.filter((n) => !covers(p, n)), [...list, p], from + 1);
  };
  if (rest.length <= 22) search(left, [], 0);
  else while (left.length) { const p = rest.sort((a, b) => left.filter((n) => covers(b, n)).length - left.filter((n) => covers(a, n)).length)[0]; (best ||= []).push(p); left = left.filter((n) => !covers(p, n)); }
  return [...chosen, ...(best || [])].sort((a, b) => a[0] - b[0]);
}

export const productsTex = (terms, names) => {
  if (!terms.length) return "0";
  return terms.map(([v, m]) => names.map((name, i) => { const k = names.length - 1 - i; return (m >> k) & 1 ? "" : (v >> k) & 1 ? nameTex(name) : `\\overline{${nameTex(name)}}`; }).filter(Boolean).join("\\,") || "1").join(" + ");
};
