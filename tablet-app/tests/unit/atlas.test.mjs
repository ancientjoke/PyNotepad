import assert from "node:assert/strict";
import { test } from "node:test";
import { Atlas, changedItems } from "../../src/atlas.js";
import { intersects, union } from "../../src/geometry.js";
import { boundsOf } from "../../src/ink.js";
import { partsOf } from "../../src/store.js";

let seed = 3;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), pick = (n) => Math.floor(random() * n);
let count = 0;
const make = (p) => { const x = random() * 4000 - 2000, y = random() * 3000 - 1500, size = random() < 0.05 ? 3000 : 60; return { id: `i${count++}`, t: ["pen", "pen", "pen", "tape", "clip", "title"][pick(6)], w: 3, x, y, h: 20, pts: [x, y, 0.5, x + size * random(), y + size * random(), 0.5], ...(p ? { p } : {}) }; };

test("the atlas gives the same as looking at everything, after any change", () => {
  const atlas = new Atlas(), pages = [null, null, "a", "b"];
  let items = [];
  assert.equal(atlas.follow(items).extent, null);
  for (let step = 0; step < 400; step++) {
    const what = pick(7), at = pick(items.length + 1);
    if (what < 3 || items.length < 5) items = [...items, ...Array.from({ length: 1 + pick(12) }, () => make(pages[pick(4)]))];
    else if (what === 3) items = items.filter((_, i) => i !== at && i !== at + 3);
    else if (what === 4) items = items.map((item, i) => (i === at || i === at - 2 ? { ...make(item.p), id: item.id } : item));
    else if (what === 5) items = [...items.slice(0, at), make(null), ...items.slice(at)];
    else items = [...items.slice(at), ...items.slice(0, at)];
    const kept = atlas.follow(items), p = pages[pick(4)], area = { x: random() * 4000 - 2500, y: random() * 3000 - 2000, w: random() * 1500, h: random() * (step % 9 ? 900 : 9000) };
    assert.deepEqual(kept.near(p, area).map((i) => i.id), items.filter((i) => (i.p || null) === p && (i.t === "title" || intersects(boundsOf(i), area))).map((i) => i.id), `step ${step}`);
    assert.deepEqual([...kept.of("tape")].map((i) => i.id).sort(), items.filter((i) => i.t === "tape").map((i) => i.id).sort());
    const box = items.reduce((all, i) => union(all, boundsOf(i)), null), seen = kept.extent;
    for (const side of ["x", "y", "w", "h"]) assert.ok(Math.abs(seen[side] - box[side]) < 1e-6, `extent in step ${step}`);
  }
});

test("what is different between two lists", () => {
  const [a, b, c, d] = [1, 2, 3, 4].map((id) => ({ id }));
  assert.deepEqual(changedItems([a, b, c], [a, c, d]), [b, d]);
  assert.deepEqual(changedItems([a, b], [b, a]), [], "only the order");
});

test("parts of a document stay as they are when something else changes", () => {
  let items = Array.from({ length: 2300 }, (_, i) => ({ id: `n${i}` })), parts = partsOf(items);
  assert.ok(parts.length >= 5 && parts.every((p) => p.length <= 800));
  for (let step = 0; step < 300; step++) {
    const before = parts, old = items, at = pick(items.length), what = pick(3);
    if (what === 0) items = [...items, { id: `m${step}` }];
    else if (what === 1) items = items.filter((_, i) => i !== at);
    else items = items.map((item, i) => (i === at ? { ...item } : item));
    parts = partsOf(items, { items: old, parts: before });
    assert.deepEqual(parts.flat().map((i) => i.id), items.map((i) => i.id));
    assert.ok(parts.filter((part, i) => !before[i] || part.length !== before[i].length || part.some((item, k) => item !== before[i][k])).length <= 1, `only one part is written, step ${step}`);
  }
  assert.deepEqual(partsOf([...items].reverse(), { items, parts }).flat(), [...items].reverse());
  assert.deepEqual(partsOf([], { items, parts }).flat(), []);
  assert.equal(partsOf(items, { items, parts }), parts, "nothing changed");
  // Many things come in or go away in the middle
  const more = Array.from({ length: 1500 }, (_, i) => ({ id: `x${i}` })), long = [...items.slice(0, 900), ...more, ...items.slice(950)], next = partsOf(long, { items, parts });
  assert.deepEqual(next.flat(), long);
  assert.ok(next.every((p) => p.length <= 800));
  const few = long.filter((_, i) => i % 9 === 0), less = partsOf(few, { items: long, parts: next });
  assert.deepEqual(less.flat(), few);
  assert.deepEqual(partsOf([...few, ...more], { items: few, parts: less }).flat(), [...few, ...more]);
});
