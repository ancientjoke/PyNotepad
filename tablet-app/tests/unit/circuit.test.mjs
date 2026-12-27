import assert from "node:assert/strict";
import { test } from "node:test";
import { connect, dots, follow, guides, inline, jointNear, lined, nextName, nextTo, portsOf, route, sidesOf, slid, tidy, twoPins, wireOf, within } from "../../src/circuit.js";
import { newFigure, turned } from "../../src/figures.js";
import { connections } from "../../src/ink.js";

const part = (id, x, y, name = id) => ({ ...newFigure(id), id: name, x, y });
const wire = (id, ...poly) => wireOf(poly, { id, c: "#000000" });
const square = (poly) => poly.every(([x, y], i) => !i || x === poly[i - 1][0] || y === poly[i - 1][1]);

test("points that change nothing are left out", () => {
  assert.deepEqual(tidy([[0, 0], [0, 0], [12, 0], [24, 0], [24, 12], [24, 12]]), [[0, 0], [24, 0], [24, 12]]);
});

test("a straight drag leaves the pins outwards and goes around parts", () => {
  const r1 = part("res", 0, 0), r2 = part("res", 144, 96, "r2"), way = connect([r1, r2], [72, 12], [144, 108]);
  assert.deepEqual(way, [[72, 12], [108, 12], [108, 108], [144, 108]]);
  const back = connect([r1, r2], [0, 12], [216, 108]);
  assert.ok(square(back) && back[1][0] < 0 && back.at(-2)[0] > 216, JSON.stringify(back));
  const [a, b] = [part("res", 0, 0), part("res", 240, 0, "b")], blocked = connect([a, b, part("opamp", 120, -24, "op")], [72, 12], [240, 12]);
  assert.ok(square(blocked) && blocked.length > 2, "around the amplifier");
});

test("corners that were drawn stay", () => {
  const line = (...corners) => corners.slice(1).flatMap(([bx, by], i) => Array.from({ length: 12 }, (_, k) => [corners[i][0] + ((bx - corners[i][0]) * k) / 12, corners[i][1] + ((by - corners[i][1]) * k) / 12 + (k % 2)])).concat([corners.at(-1)]);
  assert.deepEqual(route([], line([1, 2], [62, -2], [58, 70], [130, 74]), [0, 0], [132, 72]), [[0, 0], [60, 0], [60, 72], [132, 72]]);
  assert.deepEqual(route([], line([0, 0], [0, -50], [100, -47], [98, 0]), [0, 0], [96, 0]), [[0, 0], [0, -48], [96, -48], [96, 0]]);
});

test("wires follow the parts at their ends", () => {
  const r = part("res", 0, 0), w1 = wire("w1", [72, 12], [120, 12], [120, 60]), w2 = wire("w2", [0, 12], [-60, 12]), far = wire("w3", [300, 0], [360, 0]), items = [r, w1, w2, far];
  const next = follow(items, new Map([[r.id, { ...r, x: 12, y: 36 }]]));
  assert.deepEqual(next.get("w1").poly, [[84, 48], [120, 48], [120, 60]]);
  assert.deepEqual([next.get("w2").poly[0], next.get("w2").poly.at(-1), square(next.get("w2").poly)], [[12, 48], [-60, 12], true]);
  assert.equal(next.has("w3"), false);
  const around = follow(items, new Map([[r.id, turned(r)]])), pins = connections(turned(r));
  assert.ok(square(around.get("w1").poly) && pins.some(([x, y]) => x === around.get("w1").poly[0][0] && y === around.get("w1").poly[0][1]), "also when it is turned");
  // Between two parts that move together, a wire keeps its form
  const r2 = part("res", 144, 48, "r2"), between = wire("b", [72, 12], [108, 12], [108, 60], [144, 60]), both = follow([r, r2, between], new Map([[r.id, { ...r, x: 24, y: 24 }], [r2.id, { ...r2, x: 168, y: 72 }]]));
  assert.deepEqual(both.get("b").poly, [[96, 36], [132, 36], [132, 84], [168, 84]]);
});

test("a part on a wire turns and cuts it", () => {
  const w = wire("w", [0, 0], [0, 240]), found = inline([w], { ...part("res", -30, 100), id: "r" });
  assert.deepEqual([found.part.r, connections(found.part).map((p) => p[0])], [1, [0, 0]]);
  assert.equal(found.pieces.length, 2);
  assert.deepEqual([found.pieces[0].poly[0], found.pieces[1].poly.at(-1)], [[0, 0], [0, 240]]);
  assert.equal(inline([w], part("npn", -30, 100)), null, "three pins do not fit");
  assert.equal(inline([wire("s", [0, 0], [48, 0])], part("res", -12, -12)), null, "the wire is too short");
  assert.equal(inline([w], part("res", 100, 100)), null, "not on the wire");
});

test("dots come and go", () => {
  const main = wire("a", [0, 0], [120, 0]), branch = wire("b", [60, 0], [60, 60]), crossing = wire("c", [24, -30], [24, 30]);
  const made = dots([main], [main, branch]);
  assert.deepEqual(made.added.map((d) => [d.x + 12, d.y + 12]), [[60, 0]]);
  assert.equal(dots([main], [main, crossing]).added.length, 0, "crossing wires do not touch");
  const all = [main, branch, ...made.added];
  assert.deepEqual([...dots(all, all.filter((i) => i !== branch)).removed], [made.added[0].id]);
  const corner = [wire("x", [0, 0], [24, 0]), wire("y", [24, 0], [24, 24])];
  assert.equal(dots([corner[0]], corner).added.length, 0, "a corner is not a junction");
  assert.equal(dots(corner, [...corner, part("res", 24, -12)]).added.length, 1, "with a part it is one");
  const ground = part("gnd", 36, 0);
  assert.equal(dots([main], [main, ground]).added.length, 1, "a pin in the middle of a wire");
});

test("places to attach to, sliding, names", () => {
  const r = part("res", 0, 0), w = wire("w", [72, 12], [192, 12]);
  assert.deepEqual(["pin", 72, 12], ((j) => [j.kind, j.x, j.y])(jointNear([r, w], 78, 16, 14)));
  assert.deepEqual(["wire", 132, 12], ((j) => [j.kind, j.x, j.y])(jointNear([r, w], 130, 18, 14)));
  assert.equal(jointNear([r, w], 130, 60, 14), null);
  assert.deepEqual(slid(wire("s", [0, 0], [60, 0], [60, 60], [120, 60]), 1, 25, 3).poly, [[0, 0], [84, 0], [84, 60], [120, 60]]);
  assert.deepEqual(slid(wire("s", [0, 0], [60, 0]), 0, 0, 25).poly, [[0, 0], [0, 24], [60, 24], [60, 0]]);
  assert.equal(nextName([{ cap: "R1 = 4k" }, { cap: "R3" }, { cap: "C1" }], "res"), "R2");
});

test("a part drawn together with its wires", () => {
  const found = within([[0, 0], [240, 0], [240, 60]], part("diode", 500, 500), { c: "#000000" });
  assert.deepEqual([found.part.r || 0, connections(found.part)], [0, [[84, 0], [156, 0]]]);
  assert.deepEqual(found.pieces.map((w) => w.poly), [[[0, 0], [84, 0]], [[156, 0], [240, 0], [240, 60]]]);
  const back = within([[240, 0], [0, 0]], part("diode", 0, 0)), up = within([[0, 240], [0, 0]], part("res", 0, 0));
  assert.deepEqual([connections(back.part)[0], connections(back.part)[1]], [[156, 0], [84, 0]], "the diode points where the pen went");
  const source = within([[0, 240], [0, 0]], part("vdc", 0, 0)), arrow = within([[0, 0], [0, 240]], part("idc", 0, 0));
  assert.deepEqual([connections(source.part)[0][1], connections(arrow.part)[0][1]], [72, 168], "plus stays on top, the arrow of a current goes with the pen");
  assert.ok(up.part.h > up.part.w && connections(up.part).every(([x]) => x === 0));
  assert.equal(within([[0, 0], [48, 0]], part("res", 0, 0)), null, "no room");
  assert.deepEqual([twoPins(part("res", 0, 0)), twoPins(part("npn", 0, 0)), twoPins(part("gnd", 0, 0)), twoPins(null)], [true, false, false, false]);
});

test("blocks can be connected all around", () => {
  const box = part("process", 0, 0), { w, h } = box, near = jointNear([box], w + 5, h / 2 + 3, 14);
  assert.deepEqual([near.kind, near.x, near.y], ["pin", w, h / 2]);
  assert.equal(portsOf(box).length, 4);
  // The wire keeps its place on the edge when the block moves or grows
  const line = wire("w", [w, h / 2], [w + 60, h / 2], [w + 60, 200]), moved = follow([box, line], new Map([[box.id, { ...box, x: 24, y: 48 }]]));
  assert.deepEqual(moved.get("w").poly[0], [w + 24, h / 2 + 48]);
  assert.deepEqual(follow([box, line], new Map([[box.id, { ...box, h: h * 2 }]])).get("w").poly[0], [w, h]);
});

test("the next part is connected and finds its place", () => {
  const a = part("process", 0, 0), down = sidesOf(a).find((p) => p[3] === 1), first = nextTo([a], down, part("decision", 0, 0, "b"));
  assert.ok(first.part.y > a.y + a.h + 20 && Math.abs(first.part.x + first.part.w / 2 - a.w / 2) < 0.6, "below, in one line");
  assert.deepEqual([first.wire.poly.length, first.wire.poly[0], first.wire.poly[1][1]], [2, [a.w / 2, a.h], first.part.y]);
  const second = nextTo([a, first.part], down, part("process", 0, 0, "c"));
  assert.ok(second.part.x !== first.part.x || second.part.y !== first.part.y, "not on top of the first one");
  assert.ok(square(second.wire.poly));
  // A resistor goes on in the direction of the other one, a ground hangs down
  const r = part("res", 0, 0), right = sidesOf(r).find((p) => p[2] === 1), series = nextTo([r], right, part("cap", 0, 0, "c"));
  assert.deepEqual([connections(series.part)[0][1], series.part.r || 0], [12, 0]);
  const ground = nextTo([r], right, part("gnd", 0, 0, "g"));
  assert.ok(!ground.part.r && ground.part.y > 12 && square(ground.wire.poly) && ground.wire.poly.length === 3, JSON.stringify(ground));
  const gate = part("and2", 0, 0), out = sidesOf(gate).find((p) => p[2] === 1), not = nextTo([gate], out, part("not", 0, 0, "n"));
  assert.equal(connections(not.part).some(([, y]) => y === out[1]), true, "in one line with the output");
});

test("blocks come into line", () => {
  const a = part("process", 0, 0), b = { ...part("process", 7, 200, "b") };
  assert.equal(lined([a], b).x, 0);
  assert.equal(guides([a], { ...b, x: 0 })[0][0], "x");
  assert.equal(lined([a], { ...b, x: 40 }).x, 40);
});
