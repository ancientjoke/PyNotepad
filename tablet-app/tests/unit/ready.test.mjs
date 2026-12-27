// Every ready circuit is joined completely and does what its description says.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build, READY } from "../../src/catalog/ready.js";
import { Logic } from "../../src/logic.js";
import { netlist } from "../../src/netlist.js";
import { Circuit } from "../../src/solver.js";

const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1e-9, Math.abs(b)), `${what}: ${a} is not ${b}`);
const of = (r, name) => r.parts.find((p) => p.part.name === name || p.part.name.startsWith(name)), size = ([a, b]) => Math.hypot(a, b);
const rest = (id) => { const c = new Circuit(build(id)), r = c.rest(); assert.ok(r, `${id} has a solution`); return [r, c]; };
const signal = (id, hz) => { const c = new Circuit(build(id)), r = c.signal(hz); assert.ok(r, `${id} has a solution`); return [r, c]; };
const at = (r, name, pin) => r.volt[of(r, name).part.pins[pin]];

test("nothing in a ready circuit is loose", () => {
  assert.ok(READY.length > 35);
  assert.equal(new Set(READY.map((r) => r.id)).size, READY.length);
  // Outputs that lead to nothing on purpose
  const open = { opamp5: ["vp", "vn"] };
  for (const { id } of READY) {
    const items = build(id), { parts, nets } = netlist(items);
    assert.ok(items.every((i) => i.x >= -1 && i.y >= -1 && i.id && i.c), id);
    for (const p of parts) for (const [pin, n] of Object.entries(p.pins)) {
      if ((open[p.id] || []).includes(pin) || (/ff$|latch$/.test(p.id) && pin === "n")) continue;
      assert.ok(nets[n].pins.length > 1 || nets[n].wires.length, `${id}: ${p.name || p.id}.${pin} is loose`);
    }
    for (const w of items.filter((i) => i.poly)) for (let i = 1; i < w.poly.length; i++) assert.ok(w.poly[i][0] === w.poly[i - 1][0] || w.poly[i][1] === w.poly[i - 1][1], `${id}: a slanted wire`);
    for (const i of items) for (const v of i.poly ? i.poly.flat() : []) assert.ok(v % 12 === 0 || id === "never", `${id}: ${v} is not on the grid`);
  }
});

test("networks", () => {
  near(at(rest("divider")[0], "R2", "a")[0], 8, 1e-4, "divider");
  // (v - 12)/2k + v/4k + (v - 6)/1k = 0
  near(at(rest("twomesh")[0], "R3", "a")[0], (0.006 + 0.006) / (0.0005 + 0.00025 + 0.001), 1e-4, "two meshes");
  near(at(rest("thevenin")[0], "R2", "a")[0], 6, 1e-4, "Thevenin");
  near(of(rest("bridgew")[0], "M1").v[0] + 1, 1, 1e-6, "balanced bridge");
});

test("AC and transformers", () => {
  near(size(at(signal("rclow")[0], "C1", "a")), Math.SQRT1_2, 2e-3, "low-pass");
  near(size(at(signal("crhigh")[0], "R1", "a")), Math.SQRT1_2, 2e-3, "high-pass");
  const w = 2 * Math.PI * 50, x = w * 0.2 - 1 / (w * 140e-6);
  near(size(of(signal("rlcser")[0], "R1").i), 10 / Math.hypot(30, x), 1e-3, "series circuit");
  const [pf] = signal("pfcor"), coil = size(of(pf, "R1").i), source = size(of(pf, "V1").i);
  near(coil, 240 / Math.hypot(24, w * 0.102), 1e-3, "coil");
  assert.ok(source < 0.85 * coil, "the capacitor makes the current smaller");
  near(size(of(signal("trafolo")[0], "R1").i), 3, 2e-3, "secondary current");
  near(size(of(signal("trafolo")[0], "V1").i), 0.3, 2e-3, "primary current");
  assert.ok(size(of(signal("trafoeq")[0], "RL").v) > 225);
  near(of(rest("dcmeq")[0], "Ra").i[0], 4, 1e-3, "armature current");
});

test("diodes", () => {
  const [z] = rest("zenerreg"), v = at(z, "RL", "a")[0];
  assert.ok(v > 5 && v < 6, `Zener regulator ${v}`);
  // A steady voltage instead of the source, to see the way through the diodes
  for (const [id, drops] of [["dhalf", 1], ["dfull", 2]]) {
    const items = build(id).map((i) => (i.fig === "vac" ? { ...i, fig: "vdc", cap: "V1 12V" } : i)), r = new Circuit(items).rest();
    near(Math.abs(of(r, "RL").v[0]), 12 - 0.7 * drops, 0.02, id);
    const back = new Circuit(items.map((i) => (i.fig === "vdc" ? { ...i, cap: "V1 -12V" } : i))).rest();
    if (drops === 2) assert.ok(of(back, "RL").v[0] > 10.4, "both halves come out the same way"); else assert.ok(Math.abs(of(back, "RL").v[0]) < 0.01);
  }
  const clip = (volt) => at(new Circuit(build("clipper").map((i) => (i.fig === "vac" ? { ...i, fig: "vdc", cap: `V1 ${volt}V` } : i))).rest(), "D1", "a")[0];
  assert.ok(clip(5) > 0.6 && clip(5) < 0.75 && clip(-5) < -0.6 && clip(-5) > -0.75, "clipper");
});

test("amplifiers", () => {
  const [ce, c] = signal("ce"), gm = of(c.rest(), "Q1").now.gm;
  assert.equal(of(c.rest(), "Q1").now.region, "active");
  near(size(at(ce, "Rc", "b")) / 1e-3, gm * 2000, 0.03, "common emitter");
  const [cc] = signal("cc");
  near(size(at(cc, "Re", "a")) / 0.1, 1, 0.03, "emitter follower");
  const [m] = rest("mirror");
  near(of(m, "RL").i[0], 1e-3, 0.03, "current mirror");
  const [, d] = signal("diffpair"), q = d.rest();
  near(of(q, "Q1").now.ic, 1e-3, 0.02, "half of the current on each side");
  near(size(d.signal().volt[of(q, "Q2").part.pins.c]) / 5e-3, (of(q, "Q1").now.gm * 5000) / 2, 0.03, "differential gain");
  const [cs, f] = signal("cs"), t = of(f.rest(), "M1").now;
  assert.equal(t.region, "saturation");
  near(size(at(cs, "Rd", "b")) / 0.01, t.gm * 2000, 0.02, "common source");
  const inverter = (v) => at(new Circuit(build("cmosinv").map((i) => (i.fig === "vdc" ? { ...i, cap: `V1 ${v}V` } : i))).rest(), "M2", "d")[0];
  near(inverter(0), 5, 1e-3, "inverter, low"); assert.ok(inverter(5) < 0.01, "inverter, high");
});

test("operational amplifiers", () => {
  const gain = (id, amp = "U1") => { const [r, c] = signal(id), source = c.parts.find((p) => p.id === "vac").value; return r.volt[of(r, amp).part.pins.out].map((v) => v / source); };
  near(gain("opinv")[0], -10, 1e-3, "inverting"); near(gain("opnon")[0], 10, 1e-3, "non-inverting"); near(gain("opamp3", "U2")[0], -100, 1e-3, "two stages");
  near(size(gain("opint")), 1, 0.01, "integrator");
  const out = (id) => { const [r] = rest(id); return at(r, "U1", "out")[0]; };
  near(out("opbuf"), 3, 1e-4, "follower"); near(out("opsum"), -3, 1e-3, "sum"); near(out("opdiff"), 2, 1e-3, "difference");
});

test("logic", () => {
  const table = (id) => { const t = new Logic(build(id)).table(); assert.ok(t, id); const at = (n) => [...t.inputs, ...t.outputs].indexOf(n); return t.rows.map((r) => Object.fromEntries([...t.inputs, ...t.outputs].map((n) => [n, r[at(n)]]))); };
  for (const r of table("lhalf")) assert.deepEqual([r.S, r.C], [r.A !== r.B, r.A && r.B]);
  for (const r of table("lfull")) { const n = r.A + r.B + r.Cin; assert.deepEqual([r.S, r.Cout], [n % 2 === 1, n > 1]); }
  for (const r of table("lmux")) assert.equal(r.Y, r.S ? r.I1 : r.I0);
  for (const r of table("ldec")) assert.deepEqual([r.Y0, r.Y1, r.Y2, r.Y3].indexOf(true), r.A1 * 2 + r.A0);
  for (const r of table("lnand")) assert.equal(r.Y, r.A !== r.B);
  const run = (id) => { const l = new Logic(build(id)), net = (n) => [...l.inputs, ...l.outputs].find((o) => o.name === n).net; return { set: (n, v) => l.set(net(n), v), get: (n) => l.values[net(n)], tick() { this.set("CLK", true); this.set("CLK", false); } }; };
  const sr = run("lsr"); sr.set("S", true); sr.set("S", false); assert.equal(sr.get("Q"), true); sr.set("R", true); sr.set("R", false); assert.equal(sr.get("Q"), false);
  const d = run("ldl"); d.set("EN", true); d.set("D", true); assert.equal(d.get("Q"), true); d.set("EN", false); d.set("D", false); assert.equal(d.get("Q"), true); d.set("EN", true); assert.equal(d.get("Q"), false);
  for (const id of ["lcount", "ljohn"]) { const c = run(id), seen = []; for (let i = 0; i < 5; i++) { seen.push(c.get("Q1") * 2 + c.get("Q0")); c.tick(); } assert.deepEqual(seen, [0, 1, 2, 3, 0], id); }
  const s = run("lsync"); s.set("IN", true); s.tick(); s.set("IN", false); assert.deepEqual([s.get("Q1"), s.get("Q2"), s.get("Q3")], [true, false, false]); s.tick(); s.tick(); assert.deepEqual([s.get("Q1"), s.get("Q2"), s.get("Q3")], [false, false, true]);
});
