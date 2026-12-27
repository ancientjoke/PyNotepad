import assert from "node:assert/strict";
import { test } from "node:test";
import { anchorOf, barOf, BARS, insets, place, PRESETS, sketch, turnAt } from "../../src/layout.js";

const area = { w: 1280, h: 800 }, bar = (id, values = {}, w = 200, h = 44) => ({ id, w, h, bar: barOf({ [id]: values }, id) });
const apart = (rects) => { const l = Object.values(rects); return l.every((a, i) => l.every((b, k) => k <= i || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)); };
const inside = (rects, { w, h }) => Object.values(rects).every((r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h);

test("bars are held at corners, edges and the middle", () => {
  assert.deepEqual(place([bar("title")], area).title, { x: 10, y: 0, w: 200, h: 44 });
  assert.deepEqual(place([bar("gadgets")], area).gadgets, { x: 1070, y: 746, w: 200, h: 44 });
  assert.equal(place([bar("tools", { x: 50 }, 600)], area).tools.x, 390);
  // On a smaller screen it stays inside
  assert.equal(place([bar("tools", { a: "lt", x: 900 }, 600)], { w: 800, h: 1280 }).tools.x, 190);
});

test("bars never cover each other, the one moved last keeps its place", () => {
  const both = place([bar("title", { a: "ct" }), bar("tools", { n: 3 }, 600)], area);
  assert.equal(both.tools.y, 0);
  assert.ok(both.title.y >= 44 || both.title.x + 200 <= both.tools.x);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (s) => s[Math.floor(random() * s.length)];
  for (let i = 0; i < 400; i++) {
    const screen = pick([area, { w: 800, h: 1280 }, { w: 1366, h: 912 }]);
    const items = Object.keys(BARS).filter((id) => id !== "parts").map((id) => { const v = random() < 0.4, long = id === "tools" ? 520 : 60 + random() * 160; return bar(id, { a: pick("lcr") + pick("tmb"), x: random() * 90 - 20, y: random() * 90 - 20, n: Math.floor(random() * 5) }, v ? 46 : long, v ? long : 46); });
    const placed = place(items, screen);
    assert.ok(apart(placed) && inside(placed, screen), `${i}: ${JSON.stringify(placed)}`);
  }
});

test("where a bar is let go decides what it holds on to", () => {
  assert.deepEqual(anchorOf({ x: 14, y: 300, w: 46, h: 200 }, area), { a: "lm", x: 0, y: 0 });
  assert.deepEqual(anchorOf({ x: 1000, y: 12, w: 200, h: 44 }, area), { a: "rt", x: 70, y: 0 });
  // Letting go and placing again gives the same place
  const rect = { x: 333, y: 555, w: 200, h: 44 }, again = place([{ id: "map", w: 200, h: 44, bar: { ...barOf({}, "map"), ...anchorOf(rect, area) } }], area).map;
  assert.ok(Math.abs(again.x - 333) < 1 && Math.abs(again.y - 555) < 1, JSON.stringify(again));
  assert.deepEqual([turnAt(20, 400, area), turnAt(600, 20, area), turnAt(600, 400, area), turnAt(1270, 300, area)], [1, 0, null, 1]);
});

test("bars at the sides take room from pages", () => {
  assert.deepEqual(insets([{ x: 10, y: 60, w: 46, h: 600 }, { x: 300, y: 10, w: 600, h: 90 }], area), [62, 0, 100, 0]);
  assert.deepEqual(insets([{ x: 300, y: 740, w: 600, h: 50 }, { x: 10, y: 746, w: 200, h: 44 }], area), [0, 0, 0, 60]);
});

test("the ready layouts fit on the screen", () => {
  for (const [id, , layout] of PRESETS) for (const screen of [area, { w: 1366, h: 912 }, { w: 800, h: 1280 }]) { const s = sketch(layout, screen); assert.ok(apart(s) && inside(s, screen), `${id} ${JSON.stringify(s)}`); }
});

test("what lies at the top edge is one bar over the whole width", () => {
  const bars = place([bar("title"), bar("tools", {}, 600), bar("actions", {}, 120), bar("dock", { a: "lt", v: 1 }, 50, 300), bar("map", { a: "rt" }, 160, 110)], area);
  assert.deepEqual([bars.title.y, bars.tools.y, bars.actions.y, bars.roof], [0, 0, 0, 44]);
  assert.ok(bars.dock.y >= 50 && bars.map.y >= 50, "standing bars and pictures are below it");
  // Not enough width: a second row, without a gap
  const narrow = place([bar("title"), bar("tools", { n: 2 }, 600), bar("actions", {}, 120)], { w: 800, h: 1280 });
  assert.equal(narrow.roof, 88);
  assert.equal(place([bar("title", { a: "lb" })], area).roof, 0);
});
