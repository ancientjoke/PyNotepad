import assert from "node:assert/strict";
import { test } from "node:test";
import { StrokeBuilder } from "../../src/ink.js";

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
