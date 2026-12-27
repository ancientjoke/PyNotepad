// The exercises: every answer is checked by another way of calculating.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../../src/catalog/ready.js";
import { COURSES, TOPICS } from "../../src/catalog/courses.js";
import { lessonOf } from "../../src/catalog/lessons.js";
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
  assert.deepEqual(COURSES.map((c) => c.id), ["CSSE2010", "CSSE2310", "ELEC2300", "ELEC2400", "MATH1052"]);
  for (const { topic } of TOPICS) {
    for (const id of topic.figs) assert.ok(figure(id), id);
    for (const id of topic.ready) assert.ok(readyCircuit(id), id);
    for (const id of topic.tasks) assert.ok(TASKS[id], id);
    assert.equal(new Set(topic.figs).size, topic.figs.length, topic.n);
    assert.ok(topic.cards.length > 1 && topic.cards.every(([q, a]) => q.length > 5 && a), topic.n);
  }
  for (const { id, topic } of TOPICS) { const l = lessonOf(id); assert.ok(l && l.idea.length && l.steps.length > 3 && l.ask.length && l.working.length > 1 && l.watch.length > 1, topic.n); if (l.ready) assert.ok(readyCircuit(l.ready), l.ready); for (const line of [...l.idea, ...l.steps, ...l.ask, ...l.working, ...l.watch]) assert.ok(typeof line === "string" || line.tex || line.fig || line.code, id); }
  const used = new Set(TOPICS.flatMap((t) => t.topic.tasks));
  assert.deepEqual(Object.keys(TASKS).filter((id) => !used.has(id)), []);
});

test("exercises are complete", () => {
  for (const id of Object.keys(TASKS)) for (const task of some(id, 25)) {
    const lines = [...task.ask, ...(task.steps || [])];
    assert.ok(task.ask.length && (task.steps?.length || id === "kmap"), id);
    assert.ok(task.open || typeof task.answer === "string" || Number.isFinite(task.answer), id);
    for (const line of lines) { const s = line.tex ?? line.code ?? line; assert.ok(typeof s === "string" && !/NaN|undefined|Infinity|\[object/.test(s), `${id}: ${s}`); }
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

test("electromagnetism and machines, another way", () => {
  const K = 8.99e9, d = (f, x, h = 1e-6) => (f(x + h) - f(x - h)) / (2 * h);
  // The field is the slope of the potential
  for (const t of some("fields2")) { const { a, b, d: far, at } = t.data, V = (x) => K * 1e-9 * (a / Math.abs(x) + b / Math.abs(x - far / 100)); near(t.answer, -d(V, at / 100), 1e-4, "field"); }
  // Moving a charge from far away costs the potential
  for (const t of some("potential2", 10)) { const { a, b, d1, d2 } = t.data, work = (q, r) => { let w = 0, x = 1e4; while (x > r) { const next = Math.max(r, x * 0.999), m = Math.sqrt(x * next); w += ((K * q * 1e-9) / m ** 2) * (x - next); x = next; } return w; }; near(t.answer + 5000, work(a, d1 / 100) + work(b, d2 / 100) + 5000, 1e-3, "potential"); }
  // One round takes 2 pi m / qB, whatever the speed
  for (const t of some("orbit")) { const { m, v, b, e } = t.data; near((2 * Math.PI * t.answer) / v, (2 * Math.PI * m) / (e * b), 1e-9, "time of a round"); }
  for (const t of some("capnet")) { const { a, b, c, v } = t.data, q = (v * a * b) / (a + b); near(t.answer * 1e6, (q * q) / 2 / a + (q * q) / 2 / b + (c * v * v) / 2, 1e-9, "energy of each"); }
  for (const t of some("solen")) { const { n, l, i, a } = t.data, B = (4e-7 * Math.PI * n * i) / (l / 100), W = (B * B * a * 1e-4 * l) / 100 / (2 * 4e-7 * Math.PI); near(t.answer, (2 * W) / i ** 2, 1e-9, "inductance from the energy of the field"); }
  for (const t of some("acgenv", 12)) { const { n, a, b, rpm } = t.data, w = (rpm * 2 * Math.PI) / 60; let sum = 0; const N = 4000, T = (2 * Math.PI) / w; for (let i = 0; i < N; i++) sum += (n * b * a * 1e-4 * d((s) => Math.cos(w * s), (T * i) / N, 1e-7)) ** 2; near(t.answer, Math.sqrt(sum / N), 1e-4, "effective value"); }
  for (const t of some("cpower")) { const { v, i, a, lag } = t.data, p = ((lag ? -a : a) * Math.PI) / 180; let q = 0; for (let k = 0; k < 720; k++) { const s = (k * Math.PI) / 360; q += (2 * v * Math.cos(s - Math.PI / 2) * i * Math.cos(s + p)) / 720; } near(t.answer, q, 1e-6, "reactive power"); } // the current against the voltage a quarter later
  for (const t of some("trtest")) { const { v, i, p } = t.data, res = p / i / i; near(Math.hypot(res, t.answer), v / i, 1e-9, "impedance"); }
  for (const t of some("treff")) { const { s, core, cu, load, pf } = t.data, out = s * 10 * load * pf; near(t.answer / 100, 1 / (1 + (core + (cu * load * load) / 1e4) / out), 1e-9, "efficiency"); }
  for (const t of some("dcspeed")) { const { v, ra, i1, i2, n1 } = t.data, k = (v - i1 * ra) / n1; near(v - i2 * ra, k * t.answer, 1e-9, "back EMF"); }
  for (const t of some("reson")) { const { l, c } = t.data, X = (f) => Math.abs(2 * Math.PI * f * l * 1e-3 - 1 / (2 * Math.PI * f * c * 1e-9)); assert.ok(X(t.answer) < X(t.answer * 1.01) && X(t.answer) < X(t.answer * 0.99)); }
});

test("electronics: the same as what the solver finds", () => {
  const of = (r, n) => r.parts.find((p) => p.part.name === n), size = ([a, b]) => Math.hypot(a, b);
  for (const t of some("thev", 20)) { const { v, a, b, c } = t.data, load = (a * b) / (a + b) + c, r = new Circuit(values("thevenin", { V1: `${v}V`, R1: `${a}k`, R2: `${b}k`, R3: `${c}k` }).concat([])).rest(), open = r.volt[of(r, "R2").part.pins.a][0]; near(t.answer, open ** 2 / (4000 * load), 1e-3, "power"); }
  for (const t of some("zenreg", 20)) { const { vz, v, rs, rl } = t.data, r = new Circuit(values("zenerreg", { V1: `${v}V`, R1: `${rs}\u03a9`, D1: `${vz}V`, RL: `${rl}\u03a9` })).rest(), z = of(r, "D1"); near(t.answer, z.v[0] * z.i[0], 0.35, "Zener power"); }
  for (const t of some("mirrorR", 20)) { const { vcc, res, beta } = t.data, r = new Circuit(values("mirror", { Vcc: `${vcc}V`, R1: `${res}k`, Q1: `\u03b2=${beta}`, Q2: `\u03b2=${beta}`, RL: "1k" })).rest(); near(t.answer, of(r, "RL").i[0], 0.03, "mirror"); }
  for (const t of some("csgain", 20)) { const { kn, id, rd, rl } = t.data, gm = kn * Math.sqrt((2 * id) / kn); near(t.answer, (-gm * rd * rl) / (rd + rl), 1e-9, "gain"); }
  for (const t of some("opsummer", 20)) { const { rf, a, b, v1, v2 } = t.data, r = new Circuit(values("opsum", { V1: `${v1}V`, V2: `${v2}V`, R1: `${a}k`, R2: `${b}k`, Rf: `${rf}k` })).rest(); near(t.answer, r.volt[of(r, "U1").part.pins.out][0], 2e-3, "sum"); }
  for (const t of some("diffg", 20)) { const { i, rc, ree } = t.data; near(10 ** (t.answer / 20), (i / 2 / 25) * ree * 1000, 1e-9, "CMRR"); }
  for (const t of some("follower", 20)) { const { ic, beta, re, rl } = t.data, rpi = (beta * 25) / ic, ib = 1 / (rpi + ((beta + 1) * re * rl * 1000) / (re + rl)); near(1 / ib, t.answer, 1e-9, "input resistance"); }
  for (const t of some("corner", 20)) { const { rs, ri, f } = t.data, r = new Circuit(values("crhigh", { V1: `1V ${f}Hz`, C1: `${t.answer * 1e6}\u00b5F`, R1: `${rs + ri}k` })).signal(f); near(size(r.volt[of(r, "R1").part.pins.a]), Math.SQRT1_2, 1e-3, "corner"); }
  for (const t of some("rcstep", 20)) { const { v, res, c, to } = t.data; let u = 0, s = 0; const h = (res * c * 1e-3) / 20000; while (u < to) { u += (h * (v - u)) / (res * c * 1e-3); s += h; } near(t.answer, s, 1e-3, "time"); }
  for (const t of some("ripple", 20)) { const { v, res, vr, bridge } = t.data, out = v * Math.SQRT2 - (bridge ? 1.4 : 0.7); near((out / res / t.answer) * (bridge ? 0.01 : 0.02), vr, 1e-9, "ripple"); }
  for (const t of some("mosregion", 40)) { const { vt, vg, vd } = t.data, r = new Circuit(values("cs", { Vdd: `${vd}V`, R1: "1k", R2: "1k", Rd: "0.001", M1: `k=2m Vt=${vt}` }).map((i) => i)).rest(); assert.ok(r && t.answer === (vg <= vt ? "Cut off" : vd >= vg - vt ? "Saturation" : "Triode")); }
});

test("more mathematics", () => {
  const d = (f, x, h = 1e-5) => (f(x + h) - f(x - h)) / (2 * h), dd = (f, x, h = 1e-4) => (f(x + h) - 2 * f(x) + f(x - h)) / h ** 2;
  for (const t of some("stability")) { const { a, b, s } = t.data, wanted = Number(t.answer.replace("y = ", "").replace("\u2212", "-")); for (const start of [wanted + 0.3, wanted - 0.3]) { let y = start; for (let i = 0; i < 20000; i++) y += 0.001 * s * (y - a) * (y - b); near(y + 10, wanted + 10, 1e-3, "stable"); } }
  for (const t of some("cooling")) { const { ts, t0, m1, t1, want } = t.data, k = Math.log((t0 - ts) / (t1 - ts)) / m1; let T = t0, s = 0; while (T > want) { T -= 0.0005 * k * (T - ts); s += 0.0005; } near(t.answer, s, 1e-3, "cooling"); }
  for (const t of some("ivp2")) { const { a, b, c1, c2, B, C, y0, v0 } = t.data, y = (x) => c1 * Math.exp(a * x) + c2 * Math.exp(b * x); near(y(0) + 100, y0 + 100, 1e-9, "start"); near(d(y, 0) + 100, v0 + 100, 1e-6, "slope"); assert.ok(Math.abs(dd(y, 0.2) + B * d(y, 0.2) + C * y(0.2)) < 1e-3 * (1 + Math.abs(dd(y, 0.2)))); }
  for (const t of some("particular")) { const { b, c, m, A, R } = t.data, y = (x) => A * Math.exp(m * x); near(dd(y, 0.1) + b * d(y, 0.1) + c * y(0.1) + 100, R * Math.exp(m * 0.1) + 100, 1e-5, "particular"); }
  for (const t of some("damped")) { const { m, cc, kk } = t.data; let [y, v] = [1, 0], crossings = 0; for (let i = 0; i < 200000; i++) { const w = (-cc * v - kk * y) / m; v += w * 1e-4; const n = y + v * 1e-4; if (n * y < 0) crossings++; y = n; } assert.equal(t.answer === "Underdamped", crossings > 0, JSON.stringify(t.data)); }
  for (const t of some("linapprox")) { const { a, b, dx, dy } = t.data, f = (x, y) => Math.hypot(x, y); near(t.answer, f(a, b) + d((x) => f(x, b), a) * dx + d((y) => f(a, y), b) * dy, 1e-8, "approximation"); near(t.answer, f(a + dx, b + dy), 2e-3, "close to it"); }
  for (const t of some("chainr")) { const { a, b, p, s, t0 } = t.data, z = (u) => a * u ** 4 * (p * u + s) + b * (p * u + s) ** 2; near(t.answer, d(z, t0), 1e-6, "chain rule"); }
  for (const t of some("steepest")) { const { a, b, x0, y0 } = t.data, f = (x, y) => 100 - a * x * x - b * y * y; near(t.answer, Math.max(...Array.from({ length: 3600 }, (_, i) => d((h) => f(x0 + h * Math.cos(i / 572.96), y0 + h * Math.sin(i / 572.96)), 0))), 1e-5, "steepest"); }
  for (const t of some("taylor2")) { const { name, a, b, start, c1, xx, xy, yy } = t.data, f = (u) => (name === "e" ? Math.exp(u) : name === "\\cos" ? Math.cos(u) : Math.log(1 + u)), [x, y] = [0.004, -0.003]; assert.ok(Math.abs(f(a * x + b * y) - (start + c1 * (a * x + b * y) + xx * x * x + xy * x * y + yy * y * y)) < 1e-5); }
  for (const t of some("lineintd")) { const { a, b, p, s } = t.data, N = 1000; let v = 0; for (let i = 0; i < N; i++) { const u = (i + 0.5) / N; v += (a * s * u * p + b * p * u * s) / N; } near(t.answer + 100, v + 100, 1e-9, "work"); }
  for (const t of some("conserv")) { const { a, b, c } = t.data, P = (x, y) => 2 * a * x * y + b, Q = (x, y) => c * x * x + 2 * y; let v = 0; const N = 2000; for (let i = 0; i < N; i++) { const u = (2 * Math.PI * (i + 0.5)) / N; v += ((P(2 + Math.cos(u), Math.sin(u)) * -Math.sin(u) + Q(2 + Math.cos(u), Math.sin(u)) * Math.cos(u)) * 2 * Math.PI) / N; } assert.equal(t.answer === "Conservative", Math.abs(v) < 1e-6); }
  for (const t of some("planept")) { const { a, b, c, A, B, C, D } = t.data; assert.deepEqual([A * a, B * b, C * c], [D, D, D]); }
  for (const t of some("limit")) assert.ok(t.choices.includes(t.answer) && t.steps.length > 1);
});

test("computer systems, another way", async () => {
  const { replace } = await import("../../src/catalog/tasks-systems.js"), num = (text) => text.split(".").reduce((a, b) => a * 256 + Number(b), 0);
  for (const t of some("perms")) { const bits = [...t.data.text].map((c) => (c === "-" ? "0" : "1")).join(""); assert.equal(t.answer, Number(parseInt(bits, 2).toString(8))); }
  for (const t of some("ptrmath")) { const { start, n, size } = t.data; let a = start; for (let i = 0; i < n; i++) a += size; assert.equal(Number(t.answer), a); assert.equal(new Set(t.choices).size, 4); }
  // The programs, run with a list of processes
  for (const t of some("forks")) {
    const { kind, n } = t.data;
    let lines = 0;
    if (kind === "and") { const run = (step) => { if (step === 0) { run(9); run(1); } else if (step === 1) { run(9); run(2); } else if (step === 2) { run(9); run(9); } else lines++; }; run(0); }
    else { const run = (i) => { if (i === n) { if (kind === "all") lines++; return; } if (kind === "child") { lines++; run(i + 1); return; } for (let k = 0; k < 2; k++) { if (kind === "parent") lines++; run(i + 1); } }; run(0); }
    assert.equal(t.answer, lines, `${kind} ${n}`);
  }
  for (const t of some("amdahl")) { const { p, n } = t.data; near(1 / t.answer, (100 - p) / 100 + p / 100 / n, 1e-9, "speed-up"); }
  for (const t of some("subnet", 80)) { const { ip, n, wantCast } = t.data, size = 2 ** (32 - n), first = Math.floor(ip / size) * size; assert.equal(num(t.answer), wantCast ? first + size - 1 : first); assert.equal(new Set(t.choices).size, 4); }
  for (const t of some("hosts", 40)) { const enough = (n) => 2 ** (32 - n) - 2 >= t.data.need; assert.ok(enough(t.answer) && !enough(t.answer + 1)); }
  for (const t of some("netdelay")) { const { mb, rate, km } = t.data; near(t.answer, (mb * 8) / rate + km / 200000, 1e-9, "time"); }
  for (const t of some("vtrans", 60)) { const { bits, frames, va } = t.data, low = va.toString(2).padStart(24, "0"); assert.equal(Number(t.answer), parseInt(frames[parseInt(low.slice(0, -bits), 2)].toString(2) + low.slice(-bits), 2)); assert.equal(new Set(t.choices).size, 4); }
  for (const t of some("ptsize")) { const { bits, kb, size } = t.data; near(t.answer, (2 ** bits / (kb * 1024)) * size / 1024, 1e-9, "table"); }
  for (const t of some("eat")) { const { h, tlb, m } = t.data; let sum = 0; for (let i = 0; i < 100; i++) sum += tlb + m + (i < h ? 0 : m); near(t.answer, sum / 100, 1e-9, "access"); }
  // Replacement against a plain model, and the well-known example in which more frames give more faults
  for (const t of some("lru", 80)) {
    const { refs, frames, way } = t.data;
    let held = [], faults = 0;
    for (const page of refs) { if (held.includes(page)) { if (way === "lru") held = [...held.filter((p) => p !== page), page]; } else { faults++; held = [...held, page].slice(-frames); } }
    assert.equal(t.answer, faults, JSON.stringify(t.data));
  }
  const known = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];
  assert.deepEqual([replace(known, 3, "fifo").faults, replace(known, 4, "fifo").faults, replace(known, 3, "lru").faults, replace(known, 4, "best").faults], [9, 10, 10, 6]);
  for (const t of some("inode")) { const { kb, ptr, d } = t.data, n = (kb * 1024) / ptr; near(t.answer * 1024 * 1024, (d + n * (n + 1)) * kb * 1024, 1e-9, "largest file"); }
  for (const t of some("blocks", 40)) { const { kb, off } = t.data, size = kb * 1024, n = size / 4, end = [12 * size, (12 + n) * size, Infinity]; assert.equal(t.choices.indexOf(t.answer), end.findIndex((e) => off < e)); }
});
