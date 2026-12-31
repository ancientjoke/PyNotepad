// The to-do list: days, weeks, entries that repeat, and what is left over.

import assert from "node:assert/strict";
import { test } from "node:test";
import { add, addDays, carry, change, dayName, empty, entriesOn, entryAt, freeRow, join, leftOver, merged, mondayOf, move, remove, repeat, settled, split, summary, toggle, weekName, weekTitle, weekday, weeksFrom } from "../../src/tasks.js";

const texts = (d, key) => entriesOn(d, key).map((e) => `${e.row}${e.done ? "x" : ""} ${e.text}`), idOf = (d, key, text) => entriesOn(d, key).find((e) => e.text === text).id;

test("days and weeks, over the end of a year and the change of the clock", () => {
  assert.equal(mondayOf("2026-12-31"), "2026-12-28"); assert.equal(mondayOf("2027-01-03"), "2026-12-28"); assert.equal(mondayOf("2026-12-28"), "2026-12-28");
  assert.deepEqual([weekday("2026-12-28"), weekday("2027-01-03")], [0, 6]); assert.equal(dayName("2026-12-31"), "Thu 31");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01"); assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  for (let k = "2026-01-01", i = 0; i < 800; i++) { const next = addDays(k, 1); assert.equal(weekday(next), (weekday(k) + 1) % 7, next); assert.equal(addDays(next, -1), k); k = next; }
  assert.equal(weekName("2026-12-28"), "28 Dec to 3 Jan"); assert.equal(weekName("2027-01-04"), "4 to 10 Jan");
  assert.deepEqual([-2, -1, 0, 1, 3].map((n) => weekTitle(n)), ["2 weeks ago", "Last week", "This week", "Next week", "In 3 weeks"]);
  assert.equal(weeksFrom("2027-01-11", "2026-12-31"), 2); assert.equal(weeksFrom("2026-10-05", "2026-10-01"), 1);
});

test("entries find a free line, move out of the way, and can be ticked, moved and joined", () => {
  let d = add(empty(), "2026-12-31", { text: "notes" }); d = add(d, "2026-12-31", { text: "Q3" }); d = add(d, "2026-12-31", { text: "tips", row: 4 });
  assert.deepEqual(texts(d, "2026-12-31"), ["0 notes", "1 Q3", "4 tips"]); assert.equal(freeRow(d, "2026-12-31"), 2); assert.equal(entryAt(d, "2026-12-31", 4).text, "tips"); assert.equal(entryAt(d, "2026-12-31", 3), null);
  d = change(d, "2026-12-31", idOf(d, "2026-12-31", "notes"), { span: 3 }); assert.deepEqual(texts(d, "2026-12-31"), ["0 notes", "3 Q3", "4 tips"], "a longer one pushes the others down");
  d = toggle(d, "2026-12-31", idOf(d, "2026-12-31", "Q3")); assert.deepEqual(texts(d, "2026-12-31"), ["0 notes", "3x Q3", "4 tips"]);
  d = move(d, "2026-12-31", idOf(d, "2026-12-31", "tips"), "2027-01-01"); assert.deepEqual([texts(d, "2026-12-31"), texts(d, "2027-01-01")], [["0 notes", "3x Q3"], ["0 tips"]]);
  d = remove(d, "2027-01-01", idOf(d, "2027-01-01", "tips")); assert.deepEqual(Object.keys(d.days), ["2026-12-31"], "an empty day leaves nothing behind");
  let ink = add(add(empty(), "2027-01-04", { ink: ["a"] }), "2027-01-04", { ink: ["b"], row: 1 });
  ink = join(ink, "2027-01-04", entriesOn(ink, "2027-01-04")[1].id, (s, lines) => s.map((x) => `${x}+${lines}`)); assert.deepEqual(entriesOn(ink, "2027-01-04").map((e) => [e.ink, e.span]), [[["a", "b+1"], 2]]);
  ink = split(ink, "2027-01-04", entriesOn(ink, "2027-01-04")[0].id, [{ row: 0, ink: ["a"] }, { row: 1, ink: ["b"] }]); assert.deepEqual(entriesOn(ink, "2027-01-04").map((e) => [e.row, e.ink, e.span]), [[0, ["a"], 1], [1, ["b"], 1]]);
  const both = join(add(ink, "2027-01-04", { text: "typed" }), "2027-01-04", "none", () => []); assert.equal(entriesOn(both, "2027-01-04").length, 3, "nothing to join");
  assert.deepEqual(settled([{ id: 1, row: 2 }, { id: 2, row: 2 }], 2).map((e) => [e.id, e.row]), [[2, 2], [1, 3]]);
});

test("every week: each week has its own tick, and one of them can be left out", () => {
  let d = repeat(add(empty(), "2026-12-30", { text: "class" }), "2026-12-30", "x"); assert.equal(d.weekly.length, 0, "only what is there");
  d = repeat(d, "2026-12-30", idOf(d, "2026-12-30", "class")); const id = d.weekly[0].id;
  assert.deepEqual([texts(d, "2026-12-23"), texts(d, "2026-12-30"), texts(d, "2027-01-06"), texts(d, "2027-01-07")], [[], ["0 class"], ["0 class"], []]);
  d = toggle(d, "2027-01-06", id); assert.deepEqual([texts(d, "2026-12-30"), texts(d, "2027-01-06"), texts(d, "2027-01-13")], [["0 class"], ["0x class"], ["0 class"]]);
  d = toggle(d, "2027-01-06", id); assert.deepEqual(texts(d, "2027-01-06"), ["0 class"]);
  d = remove(d, "2027-01-13", id); assert.deepEqual([texts(d, "2027-01-13"), texts(d, "2027-01-20")], [[], ["0 class"]]);
  d = add(d, "2027-01-20", { text: "sheet" }); assert.deepEqual(texts(d, "2027-01-20"), ["0 class", "1 sheet"]);
  d = move(d, "2027-01-20", id, "2027-01-21"); assert.deepEqual([texts(d, "2027-01-20"), texts(d, "2027-01-21"), texts(d, "2027-01-27")], [["1 sheet"], ["0 class"], ["0 class"]]);
  assert.deepEqual(texts(repeat(d, "2027-01-27", id), "2027-02-03"), []);
});

test("what is left over, the note on the home screen, and two lists as one", () => {
  let d = add(add(add(empty(), "2026-12-29", { text: "old" }), "2026-12-30", { text: "done", done: true }), "2026-12-31", { text: "now" }); d = add(d, "2027-01-02", { text: "later" }); d = add(d, "2027-01-04", { text: "next week" });
  assert.deepEqual(leftOver(d, "2026-12-31").map((o) => o.entry.text), ["old"]); const s = summary(d, "2026-12-31"); assert.deepEqual([s.open.map((e) => e.text), s.later, s.old], [["now"], 1, 1]);
  const c = carry(d, "2026-12-31"); assert.deepEqual([texts(c, "2026-12-31"), texts(c, "2026-12-29"), texts(c, "2026-12-30")], [["0 now", "1 old"], [], ["0x done"]]); assert.equal(leftOver(c, "2026-12-31").length, 0);
  assert.deepEqual(summary(empty(), "2027-01-03"), { open: [], later: 0, old: 0, all: 0 });
  const m = merged(d, c); assert.deepEqual([texts(m, "2026-12-31"), texts(m, "2026-12-29")], [["0 now"], ["0 old"]], "known entries are not doubled");
  assert.deepEqual(texts(merged(d, add(empty(), "2026-12-31", { text: "other" })), "2026-12-31"), ["0 now", "1 other"]);
});
