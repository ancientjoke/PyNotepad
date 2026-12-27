import assert from "node:assert/strict";
import { test } from "node:test";
import { newFigure, placeIn, shapeOf } from "../../src/figures.js";
import { Logic, productsTex, simplest } from "../../src/logic.js";
import { amount, netlist, nice, pinsOf, readCaption } from "../../src/netlist.js";
import { Circuit } from "../../src/solver.js";

let count = 0;
const part = (fig, x, y, cap = "", r = 0) => { const f = newFigure(fig), turn = r % 2; return { ...f, id: `p${count++}`, x, y, cap, r, w: turn ? f.h : f.w, h: turn ? f.w : f.h }; };
const pin = (item, name) => placeIn(item, shapeOf(item))(...pinsOf(item.fig)[name]);
const wire = (...poly) => ({ id: `w${count++}`, t: "shape", s: "wire", poly });
const join = (a, p, b, q) => { const [m, n] = [pin(a, p), pin(b, q)]; return wire(m, [n[0], m[1]], n); };
const near = (a, b, tolerance = 1e-3) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1e-12, Math.abs(b)) + 1e-12, `${a} is not ${b}`);
/** Parts far away from each other, joined pin by pin: ["V1.p R1.a", ...] */
function made(parts, joints) {
  const items = {};
  Object.entries(parts).forEach(([name, [fig, cap = ""]], i) => { items[name] = part(fig, 240 * i, 6000 * i, `${/^(gnd|vcc|lin|lout|clk)/.test(fig) ? "" : `${name} `}${cap}`.trim()); });
  const wires = joints.map((j) => { const [a, b] = j.split(" ").map((s) => s.split(".")); const [m, n] = [pin(items[a[0]], a[1]), pin(items[b[0]], b[1])], lane = 100000 + 7 * count, aside = (item, [x], k) => x + (x < item.x + item.w / 4 ? -1 : 1) * (5 + 2 * ((count + k) % 45)), u = aside(items[a[0]], m, 0), v = aside(items[b[0]], n, 20); return wire(m, [u, m[1]], [u, lane], [v, lane], [v, n[1]], n); });
  return [...Object.values(items), ...wires];
}

test("captions of parts", () => {
  assert.deepEqual(["10k", "4.7 \u00b5F", "2k2", "3 mH", "R1", "1meg", "50Hz", "-5V"].map(amount), [10000, 4.7e-6, 2200, 3e-3, null, 1e6, 50, -5]);
  const r = readCaption("R1 = 10 k\u03a9"), v = readCaption("V1 5V 50Hz 30\u00b0"), t = readCaption("T1 10:1");
  assert.deepEqual([r.name, r.value], ["R1", 10000]);
  assert.deepEqual([v.name, v.value, v.hz, v.angle], ["V1", 5, 50, 30]);
  assert.equal(t.ratio, 10);
  assert.equal(readCaption("10\u222030\u00b0").angle, 30);
  assert.deepEqual([nice(0.0047, "A"), nice(12, "V"), nice(-2200, "\u03a9"), nice(0, "V")], ["4.7 mA", "12 V", "-2.2 k\u03a9", "0 V"]);
});

test("wires that cross are not joined, those that end on another one are", () => {
  const across = [part("res", 0, 0), part("res", 0, 600), wire([72, 12], [300, 12]), wire([200, -100], [200, 200])];
  assert.equal(netlist(across).nets.length, 5);
  assert.equal(netlist([...across, { ...newFigure("node"), id: "n", x: 188, y: 0 }]).nets.length, 4);
  assert.equal(netlist([part("res", 0, 0), wire([72, 12], [300, 12]), wire([200, 12], [200, 200])]).nets.length, 2);
  // Two parts whose pins lie on each other
  assert.equal(netlist([part("res", 0, 0), part("res", 72, 0)]).nets.length, 3);
});

test("voltage divider, with its working", () => {
  const c = new Circuit(made({ V1: ["vdc", "12V"], R1: ["res", "1k"], R2: ["res", "2k"], G: ["gnd"] }, ["V1.p R1.a", "R1.b R2.a", "R2.b V1.n", "V1.n G.a"])), { volt, parts } = c.rest(), of = (n) => parts.find((p) => p.part.name === n);
  near(volt[of("R2").part.pins.a][0], 8);
  near(of("R1").i[0], 0.004);
  near(of("V1").i[0], 0.004);
  const lines = c.working().map((l) => l.tex || l.text).join("\n");
  assert.match(lines, /12\\,\\mathrm\{V\}/);
  assert.match(lines, /= 8\\,\\mathrm\{V\}/);
  assert.match(lines, /I_\{R1\}.*= 4\\,\\mathrm\{mA\}/);
});

test("two sources, a current source and a supernode", () => {
  // Node A between R1 (from 10 V) and R2 (to ground), 5 V source from A to B, R3 from B to ground, 2 mA into B
  const c = new Circuit(made({ V1: ["vdc", "10V"], R1: ["res", "1k"], R2: ["res", "2k"], V2: ["vdc", "5V"], R3: ["res", "4k"], I1: ["idc", "2mA"], G: ["gnd"] },
    ["V1.p R1.a", "R1.b R2.a", "R2.b G.a", "V1.n G.a", "V2.p R1.b", "V2.n R3.a", "R3.b G.a", "I1.p R3.a", "I1.n G.a"])), { volt, parts } = c.rest(), a = volt[parts.find((p) => p.part.name === "R2").part.pins.a][0];
  // (a - 10)/1k + a/2k + (a - 5)/4k = 2 mA
  near(a, (0.01 + 0.00125 + 0.002) / (0.001 + 0.0005 + 0.00025));
  assert.match(c.working().map((l) => l.text || "").join(" "), /supernode/);
});

test("diodes and transistors at rest", () => {
  const d = new Circuit(made({ V1: ["vdc", "5V"], R1: ["res", "1k"], D1: ["diode"], G: ["gnd"] }, ["V1.p R1.a", "R1.b D1.a", "D1.b G.a", "V1.n G.a"])).rest(), diode = d.parts.find((p) => p.part.name === "D1");
  assert.ok(diode.v[0] > 0.66 && diode.v[0] < 0.72, String(diode.v[0]));
  near(diode.i[0], (5 - diode.v[0]) / 1000, 1e-4);
  const z = new Circuit(made({ V1: ["vdc", "12V"], R1: ["res", "1k"], D1: ["zener", "5.1V"], G: ["gnd"] }, ["V1.p R1.a", "R1.b D1.b", "D1.a G.a", "V1.n G.a"])).rest().parts.find((p) => p.part.name === "D1");
  assert.ok(Math.abs(z.v[0] + 5.1) < 0.8, `Zener ${z.v[0]}`);
  // Four-resistor bias: VB about 3 V, VE about 2.3 V, IC about 2.2 mA
  const q = new Circuit(made({ V1: ["vdc", "12V"], R1: ["res", "30k"], R2: ["res", "10k"], Rc: ["res", "2k"], Re: ["res", "1k"], Q1: ["npn", "\u03b2=200"], G: ["gnd"] },
    ["V1.p R1.a", "V1.p Rc.a", "R1.b R2.a", "R2.b G.a", "R1.b Q1.b", "Rc.b Q1.c", "Q1.e Re.a", "Re.b G.a", "V1.n G.a"])), rest = q.rest(), t = rest.parts.find((p) => p.part.name === "Q1");
  const ie = t.now.ic + t.now.ib, vb = rest.volt[t.part.pins.b][0], ve = rest.volt[t.part.pins.e][0];
  near(ve, ie * 1000, 1e-3);
  near(t.now.ic / t.now.ib, 200, 1e-2);
  assert.equal(t.now.region, "active");
  assert.ok(vb - ve > 0.62 && vb - ve < 0.72);
  near((12 - vb) / 30000 - vb / 10000, t.now.ib, 1e-3);
  // MOSFET: ID = k/2 (VGS - Vt)^2 = 1 mA * (3 - 1)^2 = 4 mA
  const m = new Circuit(made({ V1: ["vdc", "12V"], V2: ["vdc", "3V"], Rd: ["res", "1k"], M1: ["nmos", "k=2m Vt=1"], G: ["gnd"] }, ["V1.p Rd.a", "Rd.b M1.d", "V2.p M1.g", "M1.s G.a", "V1.n G.a", "V2.n G.a"])).rest().parts.find((p) => p.part.name === "M1");
  near(m.now.id, 0.004, 1e-4);
  assert.equal(m.now.region, "saturation");
});

test("operational amplifiers", () => {
  const gain = (parts, joints, name) => { const c = new Circuit(made(parts, joints)), r = c.rest(), u = r.parts.find((p) => p.part.name === "U1"); return { out: r.volt[u.part.pins.out][0], sat: u.now.saturated }; };
  near(gain({ V1: ["vdc", "1V"], R1: ["res", "1k"], R2: ["res", "10k"], U1: ["opamp"], G: ["gnd"] }, ["V1.p R1.a", "R1.b U1.minus", "R1.b R2.a", "R2.b U1.out", "U1.plus G.a", "V1.n G.a"]).out, -10, 1e-3);
  near(gain({ V1: ["vdc", "1V"], R1: ["res", "1k"], R2: ["res", "3k"], U1: ["opamp"], G: ["gnd"] }, ["V1.p U1.plus", "R1.a G.a", "R1.b U1.minus", "R1.b R2.a", "R2.b U1.out", "V1.n G.a"]).out, 4, 1e-3);
  const over = gain({ V1: ["vdc", "3V"], R1: ["res", "1k"], R2: ["res", "10k"], U1: ["opamp"], G: ["gnd"] }, ["V1.p R1.a", "R1.b U1.minus", "R1.b R2.a", "R2.b U1.out", "U1.plus G.a", "V1.n G.a"]);
  near(over.out, -15, 1e-2);
  assert.equal(over.sat, true);
});

test("AC with phasors: series circuit, filter, transformer, amplifier", () => {
  const c = new Circuit(made({ V1: ["vac", "10V 50Hz"], R1: ["res", "30"], L1: ["ind", "127.324mH"], G: ["gnd"] }, ["V1.p R1.a", "R1.b L1.a", "L1.b G.a", "V1.n G.a"])), r = c.signal().parts.find((p) => p.part.name === "R1");
  near(Math.hypot(...r.i), 0.2, 1e-3); // 10 V over |30 + j40|
  near((Math.atan2(r.i[1], r.i[0]) * 180) / Math.PI, -53.13, 1e-3);
  const f = new Circuit(made({ V1: ["vac", "1V"], R1: ["res", "1k"], C1: ["cap", "159.155nF"], G: ["gnd"] }, ["V1.p R1.a", "R1.b C1.a", "C1.b G.a", "V1.n G.a"])), out = f.parts.find((p) => p.name === "C1").pins.a;
  near(Math.hypot(...f.signal(1000).volt[out]), Math.SQRT1_2, 1e-3);
  assert.equal(f.sweep(out, 10, 1e5, 40).length, 41);
  const t = new Circuit(made({ V1: ["vac", "240V 50Hz"], T1: ["trafo", "10:1"], R1: ["res", "8"], G: ["gnd"] }, ["V1.p T1.p1", "V1.n T1.p2", "T1.s1 R1.a", "T1.s2 R1.b", "V1.n G.a", "T1.s2 G.a"])).signal(), of = (n) => t.parts.find((p) => p.part.name === n);
  near(Math.hypot(...of("R1").v), 24, 1e-3);
  near(Math.hypot(...of("V1").i), 0.3, 1e-3);
  // Common emitter with emitter capacitor: gain = -gm Rc
  const a = new Circuit(made({ V1: ["vdc", "12V"], V2: ["vac", "1mV 10kHz"], C1: ["cap", "100\u00b5"], C2: ["cap", "1000\u00b5"], R1: ["res", "30k"], R2: ["res", "10k"], Rc: ["res", "2k"], Re: ["res", "1k"], Q1: ["npn", "\u03b2=200"], G: ["gnd"] },
    ["V1.p R1.a", "V1.p Rc.a", "R1.b R2.a", "R2.b G.a", "R1.b Q1.b", "Rc.b Q1.c", "Q1.e Re.a", "Re.b G.a", "V1.n G.a", "V2.p C1.a", "C1.b Q1.b", "V2.n G.a", "C2.a Q1.e", "C2.b G.a"])), gm = a.rest().parts.find((p) => p.part.name === "Q1").now.gm, s = a.signal();
  near(s.volt[a.parts.find((p) => p.name === "Rc").pins.b][0], -gm * 2000 * 1e-3, 5e-3);
});

test("logic: gates, tables, formulas", () => {
  const half = new Logic(made({ A: ["lin"], B: ["lin"], X: ["xor2"], N: ["and2"] }, ["A.y X.a", "B.y X.b", "A.y N.a", "B.y N.b"]));
  const t = half.table();
  assert.deepEqual(t.rows, [[0, 0, 0, 0], [0, 1, 1, 0], [1, 0, 1, 0], [1, 1, 0, 1]].map((r) => r.map(Boolean)));
  assert.equal(half.expression(half.outputs[0].net).tex, "A\\oplus B");
  // NOT (A AND B) OR C, without switches: open pins are the inputs
  const free = new Logic(made({ N: ["nand2"], O: ["or2"] }, ["N.y O.a"]));
  assert.equal(free.inputs.length, 3);
  assert.equal(free.expression(free.outputs[0].net).tex, "\\overline{A\\cdot B}+C");
  assert.equal(free.table().rows.filter((r) => !r[3]).length, 1);
});

test("logic: flip-flops count, latches keep, loops are found", () => {
  // Two T flip-flops as a counter: the second one gets the inverted output of the first as its clock
  const c = new Logic(made({ K: ["clk"], H: ["vcc"], T1: ["tff"], T2: ["tff"], L1: ["lout"], L2: ["lout"] }, ["K.y T1.c", "H.a T1.t", "H.a T2.t", "T1.n T2.c", "T1.q L1.a", "T2.q L2.a"])), clock = c.inputs[0].net, seen = [];
  for (let i = 0; i < 5; i++) { seen.push(c.outputs.map((o) => Number(c.values[o.net])).reverse().join("")); c.set(clock, true); c.set(clock, false); }
  assert.deepEqual(seen, ["00", "01", "10", "11", "00"]);
  const latch = new Logic(made({ S: ["lin"], R: ["lin"], A: ["nor2"], B: ["nor2"], Q: ["lout"] }, ["R.y A.a", "S.y B.b", "A.y B.a", "B.y A.b", "A.y Q.a"])), [s, r] = latch.inputs.map((i) => i.net);
  latch.set(s, true); latch.set(s, false);
  assert.equal(latch.values[latch.outputs[0].net], true);
  latch.set(r, true); latch.set(r, false);
  assert.equal(latch.values[latch.outputs[0].net], false);
});

test("shortest sum of products", () => {
  assert.equal(productsTex(simplest([1, 3, 5, 7], 3), ["A", "B", "C"]), "C");
  assert.equal(productsTex(simplest([0, 1, 2, 3], 2), ["A", "B"]), "1");
  assert.equal(productsTex(simplest([3, 5, 6, 7], 3), ["A", "B", "C"]).split("+").length, 3);
  // With places that do not matter
  assert.equal(productsTex(simplest([1, 3], 2, [2]), ["A", "B"]), "B");
  for (let round = 0; round < 60; round++) {
    const n = 4, ones = Array.from({ length: 16 }, (_, i) => i).filter(() => Math.random() < 0.45), terms = simplest(ones, n);
    for (let v = 0; v < 16; v++) assert.equal(terms.some(([a, m]) => (v & ~m) === a), ones.includes(v), `${ones} at ${v}`);
  }
});
