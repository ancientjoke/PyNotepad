// Boxes, gaps and the next line: where they go, what moves away, and that nothing gets lost.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleared, contentOf, GAP, grown, holder, KINDS, lastWritten, lineOf, newBox, nextLine, roomFor, wrapped } from "../../src/boxes.js";
import { Doc } from "../../src/doc.js";
import { boundsOf } from "../../src/ink.js";

let n = 0;
const stroke = (x, y, p, h = 14) => ({ id: `s${++n}`, t: "pen", c: "#1e1e1e", w: 2, k: "ball", pts: Float32Array.from([x, y, 0.5, x + 5, y + h, 0.5, x + 9, y, 0.5]), ...(p ? { p } : {}) });
const word = (x, y, count, p) => Array.from({ length: count }, (_, i) => stroke(x + i * 14, y, p));
const board = (items = []) => new Doc({ id: "b", kind: "board" }, { layout: "board", pages: [], items });
const book = (items = [], paper = "lined", pages = 2) => new Doc({ id: "n", kind: "notebook" }, { layout: "pages", pages: Array.from({ length: pages }, (_, i) => ({ id: `p${i + 1}`, w: 595, h: 842, paper })), items });
const seen = { x: -200, y: -100, w: 1200, h: 900 }, ys = (items) => items.map((i) => Math.round(boundsOf(i).y));

test("the last line, without the column beside it", () => {
  const first = word(0, 0, 4), second = word(0, 40, 5), beside = word(400, 40, 3), doc = board([...first, ...beside, ...second]);
  assert.equal(lastWritten(doc), second.at(-1)); assert.deepEqual(new Set(lineOf(doc, second[0])), new Set(second)); assert.deepEqual(new Set(lineOf(doc, beside[1])), new Set(beside));
  assert.deepEqual(lineOf(board(), null), []); assert.equal(nextLine(board()), null);
});

test("next line: below, as far as the lines before, and what is there moves down", () => {
  const first = word(0, 0, 4), second = word(0, 40, 5), doc = board([...first, ...second]), made = nextLine(doc);
  assert.equal(made.line.length, 5); assert.equal(made.items.length, 14); assert.equal(new Set(made.items.map((i) => i.id)).size, 14);
  const dy = boundsOf(made.line[0]).y - boundsOf(second[0]).y; assert.ok(dy > 20 && dy < 42, String(dy)); assert.deepEqual(made.line.map((i) => i.w), second.map((i) => i.w));
  // Something stands there already; a column beside it stays where it is
  const under = word(0, 70, 3), beside = word(500, 75, 3), full = board([...second, ...under, ...beside]), next = nextLine(full, second), by = new Map(next.items.map((i) => [i.id, i]));
  for (const i of under) assert.ok(boundsOf(by.get(i.id)).y > boundsOf(next.line[0]).y + 14, "moved away"); for (const i of beside) assert.equal(by.get(i.id), i);
  // On ruled paper from rule to rule, and at the end of the page on the next one
  const ruled = book(word(60, 100, 3, "p1")), r = nextLine(ruled); assert.equal((ys(r.line)[0] - ys(ruled.items)[0]) % 24, 0); assert.ok(r.line.every((i) => i.p === "p1"));
  const low = book(word(60, 812, 3, "p1")), l = nextLine(low); assert.ok(l.line.every((i) => i.p === "p2") && !l.pages); const last = nextLine(book(word(60, 812, 3, "p2"))); assert.equal(last.pages.length, 3); assert.equal(last.line[0].p, last.pages[2].id);
});

test("boxes find a place: below the writing, where one tapped, or on the next page", () => {
  const text = word(20, 100, 6), doc = board(text), a = roomFor(doc, 92, { seen }); assert.ok(a.area.y > 116 && a.area.y < 150 && a.area.w > 400);
  assert.deepEqual([roomFor(doc, 92, { seen, at: [700, 300] }).area.x, roomFor(doc, 92, { seen, at: [700, 300] }).area.y], [700, 300]);
  const page = book(word(60, 100, 4, "p1")), b = roomFor(page, 92, { seen: { x: -300, y: 0, w: 600, h: 500 } }); assert.deepEqual([b.page, b.area.y % 24, b.area.h % 24, b.area.x, b.area.w], ["p1", 0, 0, 36, 523]);
  const full = book([...word(60, 780, 4, "p1")]), c = roomFor(full, 92, { seen: { x: -300, y: 400, w: 600, h: 500 } }); assert.equal(c.page, "p2"); assert.equal(c.pages, null);
  const end = roomFor(book([...word(60, 780, 4, "p2")]), 92, { seen: { x: -300, y: 1200, w: 600, h: 600 } }); assert.equal(end.pages.length, 3); assert.equal(end.page, end.pages[2].id);
  // One box after the other, even without writing in between
  const box = newBox(GAP, { x: 0, y: 150, w: 400, h: 74 }, null), two = roomFor(board([...text, box]), 92, { seen }); assert.ok(two.area.y >= 224);
});

test("a box grows with the writing, and nothing below it is covered", () => {
  const box = newBox(KINDS[1], { x: 0, y: 0, w: 400, h: 92 }, null), after = word(10, 110, 3), doc = board([box, ...after]);
  assert.equal(grown(doc, stroke(20, 30)), null, "there is still a free line"); assert.equal(grown(doc, stroke(20, 200)), null, "outside"); assert.equal(grown(doc, stroke(600, 70)), null);
  const more = grown(doc, stroke(20, 72)), next = more.get(box.id); assert.ok(next.h > 110 && next.h < 130, String(next.h)); for (const i of after) assert.ok(boundsOf(more.get(i.id)).y >= next.y + next.h);
  assert.equal(holder(doc, stroke(20, 30)), box); assert.deepEqual(contentOf(board([box, ...word(20, 30, 3), ...after]), box).length, 3);
  // Around something that is there: it lies below it
  const text = word(50, 300, 4), { items, box: around } = wrapped(board([...after, ...text]), text, KINDS[0]); assert.ok(items.indexOf(around) < items.indexOf(text[0])); for (const i of text) assert.ok(boundsOf(i).y > around.y + 18 && boundsOf(i).x > around.x);
  // On a full page nothing is pushed over its end
  assert.equal(cleared(book(word(60, 800, 3, "p1")), "p1", { x: 36, y: 700, w: 500, h: 110 }), null);
});
