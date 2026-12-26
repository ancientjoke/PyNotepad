import assert from "node:assert/strict";
import { test } from "node:test";
import { calculate, floatBits, format, fraction, integer, views } from "../../src/calc.js";
import { commands, figure, FIGURES, newFigure, traceFigure, turned } from "../../src/figures.js";
import { connections, snapped } from "../../src/ink.js";

const near = (a, re, im = 0) => assert.ok(Math.hypot(a.re - re, a.im - im) < 1e-9 * Math.max(1, Math.hypot(re, im)), `${a.re} + ${a.im}j instead of ${re} + ${im}j`);

test("circuits", () => {
  near(calculate("2.2k || 1.2k"), 776.470588235294);
  near(calculate("15 / (3300 + (1/2200 + 1/1200)^-1)"), 15 / (3300 + 1 / (1 / 2200 + 1 / 1200)));
  near(calculate("1/(2pi*1k*100n)"), 1591.5494309189535);
  near(calculate("4.7k\u03a9 + 300"), 5000);
  near(calculate("10u * 5"), 5e-5);
  const vars = {};
  calculate("R1 = 800", vars); calculate("R2 = 2.2k", vars);
  near(calculate("12m * (R1 || R2)", vars), 0.012 * (800 * 2200) / 3000);
  near(calculate("ans * 2", vars), 0.024 * (800 * 2200) / 3000);
  near(calculate("6 || 3 || 2"), 1);
});

test("phasors and complex numbers", () => {
  near(calculate("(3+4j)*(1-2j)"), 11, -2);
  near(calculate("10\u222030"), 10 * Math.cos(Math.PI / 6), 5);
  near(calculate("abs(3+4j)"), 5);
  near(calculate("arg(1j)"), 90);
  near(calculate("120\u22200 / (30 + 40j)"), 1.44, -1.92);
  near(calculate("sqrt(-4)"), 0, 2);
  near(calculate("e^(j*pi)"), -1, 0);
  assert.equal(format(calculate("120\u22200 / (30 + 40j)"), { polar: true }), "2.4 \u2220 -53.1301\u00b0");
  assert.equal(format(calculate("3 - 4j")), "3 - 4j");
  assert.equal(format(calculate("-2j")), "-2j");
});

test("ordinary calculations and how they look", () => {
  for (const [text, want] of [["2+3*4", 14], ["2^3^2", 512], ["-2^2", -4], ["sin 30", 0.5], ["5!", 120], ["20%*50", 10], ["2(3+1)", 8], ["log(1000)", 3], ["log2 1024", 10], ["db(10)", 20], ["sqrt 2 ^ 2", 2], ["1e3+1", 1001]]) near(calculate(text), want);
  near(calculate("sin(pi/2)", {}, false), 1);
  assert.deepEqual([format({ re: 0.0036796537, im: 0 }, { how: "eng" }), format({ re: 4700, im: 0 }, { how: "eng" }), format({ re: 1e-13, im: 0 }), format({ re: 0.1 + 0.2, im: 0 })], ["3.6797 m", "4.7 k", "1e-13", "0.3"]);
  assert.deepEqual([fraction(17 / 4620), fraction(0.5), fraction(Math.PI), fraction(3)], ["17/4620", "1/2", "", ""]);
  for (const text of ["1/0", "2+", "(3", "foo", "2 $ 3", "pi = 3", "tan 90", "ln 0"]) assert.throws(() => calculate(text), Error, text);
});

test("integers of a machine", () => {
  assert.equal(integer("0xFF & 0b1010"), 10n);
  assert.equal(integer("-1", 10, 8), 255n);
  assert.equal(integer("FF + 1", 16, 8), 0n, "overflow wraps around");
  assert.equal(integer("1 << 4 | 1"), 17n);
  assert.equal(integer("0x80 >> 3", 10, 8), 0xf0n, "arithmetic shift keeps the sign");
  assert.equal(integer("0x80 >>> 3", 10, 8), 0x10n);
  assert.equal(integer("~0", 10, 16), 0xffffn);
  assert.equal(integer("-7 / 2", 10, 32), BigInt.asUintN(32, -3n));
  assert.deepEqual(views(0xf0n, 8), { hex: "F0", bin: "1111 0000", oct: "360", unsigned: "240", signed: "-16" });
  assert.equal(views(floatBits(-0.15625)).hex, "BE20 0000");
  assert.equal(views(0x40490fdbn).float, "3.14159274");
  assert.throws(() => integer("12", 2));
  assert.throws(() => integer("5 / 0"));
});

test("figures", () => {
  for (const f of FIGURES) {
    let count = 0;
    const seen = (...v) => { count++; assert.ok(v.every(Number.isFinite), f.id); };
    traceFigure({ ...newFigure(f.id), id: "x" }, f.d, { moveTo: seen, lineTo: seen, quadraticCurveTo: seen, bezierCurveTo: seen, arc: seen, closePath() {} });
    assert.ok(count > 1 && commands(f.d).length && f.w > 0 && f.h > 0 && f.g && f.n, f.id);
  }
  // Four quarter turns lead back, and a pin on the right points down after the first one
  const start = { ...newFigure("not"), x: 120, y: 120 }, ends = (item) => { const p = []; traceFigure(item, "M96 24", { moveTo: (x, y) => p.push(x, y) }); return p.map(Math.round); };
  assert.deepEqual(ends(start), [216, 144]);
  const once = turned(start);
  assert.deepEqual([once.w, once.h, ends(once)[1] - once.y], [48, 96, 96]);
  assert.deepEqual(ends(turned(turned(turned(once)))), [216, 144]);
  assert.equal(figure("nothing"), undefined);
});

test("pins of figures meet the grid, so that wires fit", () => {
  let count = 0;
  for (const f of FIGURES) for (const [x, y] of connections(newFigure(f.id))) { count++; assert.ok(x % 12 === 0 && y % 12 === 0, `${f.id} at ${x}, ${y}`); }
  assert.ok(count > 200, String(count));
  assert.deepEqual(connections(newFigure("and2")).map(String).sort(), ["0,12", "0,36", "108,24"]);
  assert.deepEqual(snapped([{ ...newFigure("res"), x: 120, y: 60 }], 194, 75), [192, 72]);
  assert.deepEqual(snapped([], 35, 50), [36, 48]);
});
