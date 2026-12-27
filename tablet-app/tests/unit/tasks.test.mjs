// The exercises: every answer is checked by another way of calculating.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../../src/catalog/ready.js";
import { COURSES, TOPICS } from "../../src/catalog/courses.js";
import { right, TASKS } from "../../src/catalog/tasks.js";
import { readyCircuit } from "../../src/catalog/ready.js";
import { figure } from "../../src/figures.js";
import { amount } from "../../src/netlist.js";
import { Circuit } from "../../src/solver.js";

const dice = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const some = (id, n = 60) => Array.from({ length: n }, (_, i) => TASKS[id].make(dice(1000 * i + 7)));
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1e-12, Math.abs(b)) + 1e-12, `${what}: ${a} is not ${b}`);
const values = (id, change) => build(id).map((i) => { const name = i.cap?.split(" ")[0]; return change[name] ? { ...i, cap: `${name} ${change[name]}` } : i; });

test("everything in the courses exists", () => {
  assert.deepEqual(COURSES.map((c) => c.id), ["CSSE2010", "ELEC2300", "ELEC2400", "MATH1052"]);
  for (const { topic } of TOPICS) {
    for (const id of topic.figs) assert.ok(figure(id), id);
    for (const id of topic.ready) assert.ok(readyCircuit(id), id);
    for (const id of topic.tasks) assert.ok(TASKS[id], id);
    assert.ok(topic.cards.length > 1 && topic.cards.every(([q, a]) => q.length > 5 && a), topic.n);
  }
  const used = new Set(TOPICS.flatMap((t) => t.topic.tasks));
  assert.deepEqual(Object.keys(TASKS).filter((id) => !used.has(id)), []);
});

test("exercises are complete", () => {
  for (const id of Object.keys(TASKS)) for (const task of some(id, 25)) {
    const lines = [...task.ask, ...(task.steps || [])];
    assert.ok(task.ask.length && (task.steps?.length || id === "kmap"), id);
    assert.ok(task.open || typeof task.answer === "string" || Number.isFinite(task.answer), id);
    for (const line of lines) { const s = line.tex ?? line; assert.ok(typeof s === "string" && !/NaN|undefined|Infinity|\[object/.test(s), `${id}: ${s}`); }
    if (task.choices) assert.ok(task.choices.includes(task.answer), id);
    if (!task.open) assert.ok(right(task, String(task.answer), (text) => amount(text)) || task.choices, `${id} accepts its own answer ${task.answer}`);
  }
});

test("numbers", () => {
  for (const t of some("binary")) assert.equal(parseInt(t.answer, 16), Number(t.ask[0].match(/\d+/)[0]));
  for (const t of some("twos")) { const n = parseInt(t.answer, 2); assert.equal(n - 256, -Number(t.ask[0].match(/\u2212(\d+)/)[1])); }
  for (const t of some("float")) { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, Number(t.answer)); assert.equal(d.getFloat32(0), Number(t.ask[0].match(/Write (\S+)/)[1].replace("\u2212", "-"))); }
  for (const t of some("adder8")) { const [a, b] = t.ask[0].match(/numbers (\S+) and (\S+)\./).slice(1).map((v) => Number(v.replace("\u2212", "-"))); assert.equal(t.answer === "Overflow", a + b > 127 || a + b < -128); }
});

test("circuits: the same as what the solver finds", () => {
  for (const t of some("node", 25)) { const { V1, V2, R1, R2, R3 } = t.data, c = new Circuit(values("twomesh", { V1: `${V1}V`, V2: `${V2}V`, R1: `${R1}k`, R2: `${R2}k`, R3: `${R3}k` })), r = c.rest(); near(t.answer, r.volt[r.parts.find((p) => p.part.name === "R3").part.pins.a][0], 1e-3, "node"); }
  for (const t of some("bias", 25)) { const d = t.data, c = new Circuit(values("ce", { Vcc: `${d.vcc}V`, R1: `${d.r1}k`, R2: `${d.r2}k`, Rc: `${d.rc}k`, Re: `${d.re}k`, Q1: `\u03b2=${d.beta}` })).rest(); // By hand with 0.7 V, the solver finds the real base-emitter voltage
    near(t.answer, c.parts.find((p) => p.part.name === "Q1").now.ic, 0.12, "bias"); }
  for (const t of some("opamp", 25)) { const c = new Circuit(values(t.ready, { V1: `${t.data.v}V`, R1: `${t.data.a}k`, R2: `${t.data.b}k` }).map((i) => (i.fig === "vac" ? { ...i, fig: "vdc" } : i))).rest(); near(t.answer, c.volt[c.parts.find((p) => p.part.name === "U1").part.pins.out][0], 2e-3, "op-amp"); }
  for (const t of some("impedance", 25)) { const { v, res, l, c } = t.data, s = new Circuit(values("rlcser", { V1: `${v}V 50Hz`, R1: `${res}\u03a9`, L1: `${l}mH`, C1: `${c}\u00b5F` })).signal(); near(t.answer, Math.hypot(...s.parts.find((p) => p.part.name === "R1").i), 1e-3, "impedance"); }
  for (const t of some("transformer", 25)) { const { v, a, load } = t.data, s = new Circuit(values("trafolo", { V1: `${v}V 50Hz`, T1: `${a}:1`, R1: `${load}\u03a9` })).signal(); near(t.answer, Math.hypot(...s.parts.find((p) => p.part.name === "V1").i), 1e-3, "transformer"); }
  for (const t of some("mosbias", 25)) { const { vg, kn, rd, vdd } = t.data, c = new Circuit(values("cs", { Vdd: `${vdd}V`, R1: `${vdd - vg}meg`, R2: `${vg}meg`, Rd: `${rd}k`, M1: `k=${kn}m Vt=1` })).rest(), m = c.parts.find((p) => p.part.name === "M1").part; near(t.answer, c.volt[m.pins.d][0] - c.volt[m.pins.s][0], 5e-3, "MOSFET"); }
});

test("mathematics: solutions fit their equations", () => {
  const d = (f, x, h = 1e-5) => (f(x + h) - f(x - h)) / (2 * h), dd = (f, x, h = 1e-4) => (f(x + h) - 2 * f(x) + f(x - h)) / h ** 2;
  for (const t of some("separable")) { const { a, n, y0 } = t.data, y = (x) => y0 * Math.exp((a / (n + 1)) * x ** (n + 1)); near(d(y, 0.4), a * 0.4 ** n * y(0.4), 1e-6, "separable"); }
  for (const t of some("linear")) { const { p, q0, y0 } = t.data, y = (x) => q0 / p + (y0 - q0 / p) * Math.exp(-p * x); near(d(y, 0.3) + p * y(0.3), q0, 1e-6, "linear"); near(y(0), y0, 1e-9, "start"); }
  for (const t of some("secondorder")) { const { kind, a, b, B, C } = t.data, y = kind === "real" ? (x) => 2 * Math.exp(a * x) - Math.exp(b * x) : kind === "double" ? (x) => (2 - 3 * x) * Math.exp(a * x) : (x) => Math.exp(a * x) * (2 * Math.cos(b * x) - Math.sin(b * x)); const size = Math.abs(dd(y, 0.2)) + 1; assert.ok(Math.abs(dd(y, 0.2) + B * d(y, 0.2) + C * y(0.2)) < 1e-4 * size, JSON.stringify(t.data)); }
  for (const t of some("conic")) { const { A, B, D, E, F, h0, k0, a, b, minus } = t.data, [x, y] = minus ? [h0 + a * Math.cosh(0.7), k0 + b * Math.sinh(0.7)] : [h0 + a * Math.cos(0.7), k0 + b * Math.sin(0.7)]; near(A * x * x + B * y * y + D * x + E * y + F + 1000, 1000, 1e-9, "conic"); }
  for (const t of some("tangent")) { const { a, b, x0, y0, fx, fy, d: c } = t.data, f = (x, y) => a * x * x + b * x * y * y; near(d((x) => f(x, y0), x0), fx, 1e-6, "fx"); near(d((y) => f(x0, y), y0), fy, 1e-6, "fy"); near(fx * x0 + fy * y0 + c, f(x0, y0), 1e-9, "point"); }
  for (const t of some("gradient")) { const { a, b, x0, y0, p, s, l } = t.data, f = (x, y) => a * x * x * y + b * y * y; near(t.answer, d((h) => f(x0 + (h * p) / l, y0 + (h * s) / l), 0), 1e-5, "directional derivative"); }
  for (const t of some("critical")) { const { a, b, c, d: g, e, x0, y0 } = t.data, f = (x, y) => a * x * x + c * x * y + b * y * y + g * x + e * y, v = Array.from({ length: 72 }, (_, i) => f(x0 + 0.01 * Math.cos(i / 11.459), y0 + 0.01 * Math.sin(i / 11.459)) - f(x0, y0)); assert.equal(t.answer, v.every((w) => w > 0) ? "Minimum" : v.every((w) => w < 0) ? "Maximum" : "Saddle", JSON.stringify(t.data)); }
  for (const t of some("lagrange")) { const { a, b, R } = t.data; near(t.answer, Math.max(...Array.from({ length: 20000 }, (_, i) => R * (a * Math.cos(i / 3183) + b * Math.sin(i / 3183)))), 1e-6, "Lagrange"); }
  for (const t of some("arclength")) { const { a, b, turn } = t.data, n = 20000, T = 2 * Math.PI * turn, at = (s) => [a * Math.cos(s), a * Math.sin(s), b * s]; let l = 0; for (let i = 0; i < n; i++) { const [p, q] = [at((T * i) / n), at((T * (i + 1)) / n)]; l += Math.hypot(...p.map((v, k) => q[k] - v)); } near(t.answer, l, 1e-5, "length"); }
  for (const t of some("potential")) { const { a, b, p, q, m, n } = t.data, N = 4000; let v = 0; for (let i = 0; i < N; i++) { const s = (i + 0.5) / N, x = p + (m - p) * s, y = q + (n - q) * s * s; v += (2 * a * x * y * (m - p) + (a * x * x + 2 * b * y) * (n - q) * 2 * s) / N; } near(t.answer + 100, v + 100, 1e-5, "line integral"); }
  for (const t of some("euler")) { const [, a, y0, h] = t.ask[1].tex.match(/y' = (\d*)x \+ y, \\quad y\(0\) = (\d), \\quad h = ([\d.]+)/); let [x, y] = [0, Number(y0)]; for (let i = 0; i < 2; i++) { y += h * ((Number(a) || 1) * x + y); x += Number(h); } near(t.answer, y, 1e-9, "Euler"); }
});
