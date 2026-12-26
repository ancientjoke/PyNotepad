import assert from "node:assert/strict";
import { test } from "node:test";
import { dense, steadyEnds, StrokeBuilder } from "../../src/ink.js";

/** Small loops as in handwriting, sampled 240 times a second, with the jitter of a digitizer. */
function write(calm, speed) {
  let seed = 5;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), jitter = () => (random() + random() + random() - 1.5) * 0.35;
  const truth = (t) => [speed * 0.35 * t + 5 * Math.sin((speed / 9) * t), 5 * Math.cos((speed / 9) * t)], builder = new StrokeBuilder("pen", "#000000", 2, {}, calm);
  for (let i = 0; i < 480; i++) { const [x, y] = truth(i / 240); builder.add(x + jitter(), y + jitter(), 0.5, (i / 240) * 1000); }
  const flat = builder.item.pts, points = [];
  for (let i = 0; i < flat.length; i += 3) points.push([flat[i], flat[i + 1]]);
  let turn = 0;
  for (let i = 2; i < points.length - 2; i++) {
    const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    let d = Math.abs(angle(points[i], points[i + 2]) - angle(points[i - 2], points[i]));
    if (d > Math.PI) d = 2 * Math.PI - d;
    turn += d;
  }
  const off = points.reduce((sum, [x, y]) => sum + Math.min(...Array.from({ length: 960 }, (_, i) => { const [a, b] = truth(i / 480); return Math.hypot(a - x, b - y); })), 0) / points.length;
  return { wobble: ((turn / (points.length - 4)) * 180) / Math.PI, off };
}

test("lines are calm and still where the pen was", () => {
  const [slow, normal, fast] = [40, 120, 320].map((speed) => write("normal", speed));
  assert.ok(slow.wobble < 17 && slow.off < 0.1, JSON.stringify(slow));
  assert.ok(normal.wobble < 17 && normal.off < 0.13, JSON.stringify(normal));
  assert.ok(fast.off < 0.22, "quick writing is not rounded off");
  assert.ok(write("off", 40).wobble > slow.wobble * 1.8, "the setting makes a difference");
});

test("the line reaches the pen, and a dot is a dot", () => {
  const builder = new StrokeBuilder("pen", "#000000", 2);
  builder.add(10, 10, 0.4, 0);
  assert.equal(builder.finish(10, 10).pts.length, 3);
  for (let i = 1; i < 20; i++) builder.add(10 + i * 3, 10, 0.4, i * 8);
  assert.deepEqual(builder.now().pts.slice(-3, -1), [67, 10]);
  assert.deepEqual([...builder.finish(70, 10).pts.slice(-3, -1)], [70, 10]);
});

test("the drawn line passes where the pen was, also at sharp turns of quick writing", () => {
  const zigzag = Array.from({ length: 13 }, (_, i) => [i * 4, i % 2 ? 12 : 0, 0.5]), drawn = dense(zigzag.flat()), near = (x, y) => { let best = Infinity; for (let i = 0; i < drawn.length; i += 3) best = Math.min(best, Math.hypot(drawn[i] - x, drawn[i + 1] - y)); return best; };
  assert.ok(zigzag.every(([x, y]) => near(x, y) < 1e-9));
  // The outline smooths between middles of points; it may not be further than that from a corner
  let corner = 0;
  for (let i = 3; i < drawn.length - 3; i += 3) corner = Math.max(corner, Math.hypot(drawn[i - 3] - 2 * drawn[i] + drawn[i + 3], drawn[i - 2] - 2 * drawn[i + 1] + drawn[i + 4]) / 8);
  assert.ok(corner < 0.35, `${corner} beside the corner`);
  const straight = Array.from({ length: 30 }, (_, i) => [i * 9, i * 4, 0.5]).flat();
  assert.equal(dense(straight).length, straight.length, "straight lines need no more points");
});

test("a marker has straight ends, also if the pen trembled there", () => {
  const middle = Array.from({ length: 30 }, (_, i) => [i * 5, 0, 0.5]), shaky = [[0, 0, 0.5], [-1, 2, 0.5], [0.5, 3, 0.5], [1, 1, 0.5], ...middle.slice(1, -1), [145, 0, 0.5], [146, -3, 0.5], [145, -2, 0.5]].flat();
  const calm = steadyEnds(shaky, 20), angle = Math.atan2(calm[4] - calm[1], calm[3] - calm[0]), end = Math.atan2(calm.at(-2) - calm.at(-5), calm.at(-3) - calm.at(-6));
  assert.ok(Math.abs(angle) < 0.05 && Math.abs(end) < 0.3, `${angle} ${end}`);
  assert.deepEqual([calm.slice(0, 2), calm.slice(-3, -1)], [[0, 0], [145, -2]], "as long as before");
  assert.equal(steadyEnds(middle.flat(), 2).length, 90, "calm lines are left alone");
  assert.deepEqual(steadyEnds([0, 0, 0.5, 1, 0, 0.5], 20), [0, 0, 0.5, 1, 0, 0.5], "short marks stay");
});
