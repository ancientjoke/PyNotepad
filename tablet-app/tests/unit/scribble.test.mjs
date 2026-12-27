import assert from "node:assert/strict";
import { test } from "node:test";
import { isScratch, scribbledOver } from "../../src/ink.js";

let seed = 9, count = 0;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), shake = (v) => (random() - 0.5) * v;
const stroke = (points, extra = {}) => ({ id: `s${count++}`, t: "pen", k: "ball", w: 2, c: "#000000", pts: points.flatMap(([x, y]) => [x + shake(0.6), y + shake(0.6), 0.5]), ...extra });
/** A line through corners, sampled like a quick pen. */
const through = (corners, step = 5) => corners.slice(1).flatMap(([bx, by], i) => { const [ax, ay] = corners[i], n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / step)); return Array.from({ length: n }, (_, k) => [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]); }).concat([corners.at(-1)]);
const loops = (x, y, n, size = 6) => Array.from({ length: 24 }, (_, i) => [x + n * size * 1.5 * (i / 24) + size * 0.6 * Math.sin((i / 24) * n * 2 * Math.PI), y + size * Math.cos((i / 24) * n * 2 * Math.PI)]);
/** A handwritten word: letters 12 units high, from x on. */
const word = (x, y, letters = 5) => Array.from({ length: letters }, (_, i) => stroke(loops(x + i * 13, y, 1)));
const zigzag = (x, y, w, h, n) => through(Array.from({ length: n + 1 }, (_, i) => [x + (w * i) / n, y + (i % 2 ? h : 0)]));
const rub = (x, y, w, h, n) => through(Array.from({ length: n + 1 }, (_, i) => [x + (i % 2 ? w : 0), y + (h * i) / n]));
const turned = (points, angle, cx, cy) => points.map(([x, y]) => [cx + (x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle), cy + (x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle)]);

test("scribbling over writing deletes it, however one does it", () => {
  for (const [name, drawn] of [
    ["zigzag along the word", zigzag(-4, -10, 72, 20, 10)], ["few wide zigzags", zigzag(-6, -11, 76, 22, 6)], ["tight zigzag", zigzag(-3, -8, 70, 16, 24)], ["zigzag from right to left", zigzag(-4, -10, 72, 20, 10).reverse()],
    ["back and forth", rub(-4, -7, 72, 14, 6)], ["back and forth, flat", rub(-4, -2, 72, 5, 8)], ["slanted", turned(zigzag(-4, -10, 72, 20, 10), 0.18, 32, 0)], ["round swings", Array.from({ length: 80 }, (_, i) => [-4 + (72 * i) / 80, 10 * Math.sin(i / 2.4)])],
  ]) {
    const letters = word(0, 0), beside = [...word(0, 34), ...word(95, 0)], gone = scribbledOver(stroke(drawn), [...letters, ...beside]);
    assert.deepEqual(gone.map((i) => i.id), letters.map((i) => i.id), name);
  }
});

test("one letter, a dot, and one word of a line", () => {
  const line = word(0, 0, 9), [, , third] = line;
  assert.deepEqual(scribbledOver(stroke(zigzag(24, -8, 14, 16, 6)), line).map((i) => i.id), [third.id]);
  const part = scribbledOver(stroke(zigzag(50, -9, 66, 18, 9)), line).map((i) => i.id);
  assert.deepEqual(part, line.slice(4).map((i) => i.id));
  const bar = stroke(through([[0, 0], [60, 0]]));
  assert.deepEqual(scribbledOver(stroke(rub(-8, -9, 76, 18, 7)), [bar]).map((i) => i.id), [bar.id], "a line between two swings");
});

test("typed text, small shapes and symbols go as well, large things around stay", () => {
  const text = { id: "t", t: "text", text: "resistor", size: 16, x: 0, y: -10, w: 70, h: 20 }, frame = { id: "f", t: "shape", s: "rect", w0: 2, c: "#000000", x: -60, y: -60, w: 300, h: 160 }, image = { id: "i", t: "image", x: -10, y: -20, w: 90, h: 40 }, part = { id: "p", t: "fig", fig: "res", x: 0, y: -12, w: 72, h: 24, c: "#000000", w0: 1.6 };
  assert.deepEqual(scribbledOver(stroke(zigzag(-4, -11, 78, 22, 9)), [text, frame, image, part]).map((i) => i.id), ["t", "p"]);
  assert.deepEqual(scribbledOver(stroke(zigzag(-4, -11, 78, 22, 9)), [{ ...text, lock: true }]), []);
});

test("writing and drawing is never taken for scribbling", () => {
  const letters = word(0, 0);
  for (const [name, drawn, around] of [
    ["the word www on empty paper", zigzag(200, 0, 60, 10, 12), letters], ["www below a word", zigzag(0, 14, 60, 10, 12), letters], ["a wave on the axis of a graph", Array.from({ length: 120 }, (_, i) => [i * 2, 20 * Math.sin(i / 6)]), [stroke(through([[-20, 0], [280, 0]])), stroke(through([[0, -60], [0, 60]])), ...[38, 75, 113, 151].map((x) => stroke(through([[x, -4], [x, 4]])))]],
    ["a resistor on a wire", zigzag(60, -8, 48, 16, 7), [stroke(through([[0, 0], [200, 0]]))]], ["underlining twice", through([[0, 12], [66, 13], [2, 15], [66, 16]]), letters], ["crossing out with one line", through([[-4, 0], [72, 1]]), letters], ["crossing out with an x", through([[-4, -9], [70, 9], [70, -9], [-4, 9]]), letters],
    ["an m over a letter", through([[0, 6], [0, -6], [5, 6], [10, -6], [10, 6]]), letters.slice(0, 1)], ["a circle around a word", Array.from({ length: 60 }, (_, i) => [32 + 45 * Math.cos(i / 9), 16 * Math.sin(i / 9)]), letters], ["shading a box", rub(3, -9, 60, 20, 11), [stroke(through([[0, -12], [66, -12], [66, 14], [0, 14], [0, -12]]))]], ["a star", through([[30, -30], [45, 20], [5, -10], [55, -10], [15, 20], [30, -30]]), letters],
  ]) assert.deepEqual(scribbledOver(stroke(drawn), around), [], name);
  assert.equal(isScratch(stroke(zigzag(0, 0, 60, 10, 12))), true, "it looks like a zigzag");
  assert.equal(isScratch(stroke(through([[0, 0], [90, 3]]))), false);
});
