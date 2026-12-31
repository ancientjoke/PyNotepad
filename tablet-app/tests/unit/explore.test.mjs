// What can be tried out in the catalogue calculates the same as other ways, and material finds its topic.
import assert from "node:assert/strict";
import { test } from "node:test";

globalThis.localStorage ??= { getItem: () => null, setItem() {} };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.document ??= { addEventListener() {}, documentElement: { style: {} }, body: { append() {} } };
globalThis.window ??= globalThis;
globalThis.devicePixelRatio ??= 1;
const { bjt, contours, EXPLORERS, net, point, rectified, rlc } = await import("../../src/explore.js");
const { LESSONS } = await import("../../src/catalog/lessons.js");
const { findIn, fit, partOf, runs, sortPages, textPages, topicsIn, wordsIn } = await import("../../src/material.js");
const near = (a, b, tolerance, what = "") => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${what}: ${a} is not ${b}`);

/** Notes down what is drawn. */
const canvas = () => new Proxy({ calls: 0 }, { get: (o, k) => (k === "calls" ? o.calls : k === "measureText" ? (s) => ({ width: String(s).length * 7 }) : (...v) => { o.calls++; for (const n of v) assert.ok(typeof n !== "number" || Number.isFinite(n), `${String(k)} got ${n}`); }), set: () => true });

test("every explorer draws and tells something, whatever the sliders say", async () => {
  const { Pen } = await import("../../src/explore.js");
  for (const [id, e] of Object.entries(EXPLORERS)) {
    const start = Object.fromEntries([...(e.texts || []).map(([k, , v]) => [k, v]), ...(e.choices || []).map(([k, l]) => [k, l[0][0]]), ...e.sliders.map(([k, , , , , v]) => [k, v]), ...Object.entries(e.free || {})]);
    const states = [start];
    for (const [k, , low, high] of e.sliders) states.push({ ...start, [k]: low }, { ...start, [k]: high });
    for (const [k, list] of e.choices || []) for (const [v] of list) states.push({ ...start, [k]: v });
    for (const text of e.examples || []) states.push({ ...start, ...Object.fromEntries([text].flat().map((t, i) => [e.texts[i][0], t])) });
    for (const state of states) for (const w of [320, 700]) {
      const ctx = canvas(), pen = new Pen(ctx, true, true), high = e.draw(pen, state, w), lines = e.read(state), item = pen.item(w, high);
      assert.ok(high > 150 && high < 700 && ctx.calls > 20, `${id} ${JSON.stringify(state)}`);
      assert.ok(lines.length && lines.every((l) => typeof l === "string" && !/NaN|undefined|Infinity/.test(l)), `${id} ${JSON.stringify(state)}: ${lines}`);
      assert.ok(item.own.parts.length && !/NaN|undefined/.test(item.own.d) && item.own.d.length < 4e5, id);
    }
  }
  for (const [id, l] of Object.entries(LESSONS)) if (l.explore && l.explore !== "cmemory") assert.ok(EXPLORERS[l.explore], id);
});

test("the numbers behind the pictures", () => {
  const m = rlc({ R: 30, L: 200, C: 140, f: 50, V: 10 });
  near(m.Z, 50.08, 1e-3); near(m.I, 0.1997, 1e-3); near(m.f0, 30.08, 1e-3);
  const q = bjt({ Vcc: 12, Rc: 2, beta: 200 }, 15); // on the load line and on the curve
  near(q.i, (12 - q.v) / 2, 1e-9); near(q.i, 3 * (1 + q.v / 120), 1e-6);
  near(point({ Vdd: 12, Rd: 5, k: 2, Vt: 1 }, 2).i, 1, 1e-9, "saturation");
  { const s = { Vdd: 12, Rd: 5, k: 2, Vt: 1 }, p = point(s, 5); near(p.i, 2 * (4 * p.v - p.v ** 2 / 2), 1e-6, "triode"); }
  { const r = rectified({ V: 12, C: 2200, R: 100, kind: "bridge" }), estimate = r.top / 100 / (100 * 2200e-6); near(r.top, 12 * Math.SQRT2 - 1.4, 1e-3); assert.ok(r.top - r.low < estimate && r.top - r.low > estimate * 0.75); }
  near(rectified({ V: 12, C: 0, R: 100, kind: "half" }).low, 0, 1e-9);
  // Contours of a circle have its radius, and belong together
  const [ring] = contours((x, y) => x * x + y * y, [-3, -3], [3, 3], [4]);
  assert.equal(ring.length, 1);
  for (const [x, y] of ring[0]) near(Math.hypot(x, y), 2, 5e-3, "circle");
  // What lies behind the front of a hill is not drawn
  const hill = net((x, y) => 6 * Math.exp(-3 * (x * x + y * y)), 2, 0.6, 0.3, { x: 0, y: 0, k: 100 }), count = hill.lines.reduce((n, l) => n + l.length, 0), flat = net(() => 0, 2, 0.6, 1.2, { x: 0, y: 0, k: 100 }).lines.reduce((n, l) => n + l.length, 0);
  assert.ok(count < flat * 0.97, `${count} of ${flat}`);
});

test("material finds its kind and its topic", () => {
  for (const [name, part] of [["Lecture 05 - Slides", "lecture"], ["tut3", "tutorial"], ["CSSE2310_final_exam_2023_sem1", "exam"], ["Assignment 2 spec", "assignment"], ["week07_pracs", "tutorial"], ["PS4", "tutorial"], ["2300 Lec12 Transformers", "lecture"], ["ELEC2400 Mid-Sem 2024", "exam"], ["reading list", "notes"], ["Past exams/2019", "exam"], ["1.7 Homogeneous ODEs", "lecture"]]) assert.equal(partOf(name), part, name);
  const topic = (course, text) => { const list = fit(course, text); return topicsIn(course)[list.indexOf(Math.max(...list))].topic.n; };
  for (const [course, text, wanted] of [
    ["ELEC2300", "The turns ratio relates primary and secondary voltage. Core losses are found with the open circuit test.", "Transformers"],
    ["ELEC2300", "Kirchhoff's voltage law and the Thevenin equivalent of a linear network", "Electric circuits"],
    ["ELEC2400", "Common emitter amplifier: hybrid-pi model, transconductance and base current", "Bipolar transistors"],
    ["ELEC2400", "Early op-amps have a slew rate and an inverting input with negative feedback", "Operational amplifiers"],
    ["MATH1052", "Find the critical points with the second derivative test and use a Lagrange multiplier for the constraint", "Maxima, minima, Lagrange"],
    ["CSSE2310", "int pid = fork(); if the child calls exec the parent should waitpid for the exit status; zombies", "Processes: fork, exec, wait"],
    ["CSSE2310", "inode, directory entries, hard links and indirect block pointers", "File systems"],
    ["CSSE2010", "The Karnaugh map of a multiplexer and a full adder", "Combinational circuits"],
  ]) assert.equal(topic(course, text), wanted, text);
  const { pages, main } = sortPages("MATH1052", "Lecture notes", ["Separable differential equation, initial condition", "Euler's method with step size h for a differential equation", "", "Line integral of a conservative vector field and its potential"]);
  assert.equal(pages[0], 0); assert.equal(pages[1], 0); assert.equal(topicsIn("MATH1052")[pages[3]].topic.n, "Vector fields, line integrals"); assert.equal(main, 0);
  assert.deepEqual(sortPages("MINE101", "x", ["a", "b"]), { pages: [-1, -1], main: -1 });
  assert.deepEqual(runs([3, 4, 5, 9]), [[3, 5], [9, 9]]);
  assert.deepEqual(wordsIn("The capacitors' charges, and class"), ["capacitor", "charge", "class"]);
  const [hit] = findIn({ id: "a" }, ["nothing", "The Laplace  transform of\na step"], "transform of a");
  assert.deepEqual([hit.page, hit.hit, hit.before], [1, "transform of a", "The Laplace "]);
  const made = textPages(Array.from({ length: 120 }, (_, i) => `line ${i}`).join("\n"));
  assert.equal(made.pages.length, 3); assert.equal(made.items[2].p, made.pages[2].id); assert.ok(made.items[2].text.endsWith("line 119"));
});
