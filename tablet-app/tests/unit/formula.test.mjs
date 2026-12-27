import assert from "node:assert/strict";
import { test } from "node:test";
import { goodRange, parseFormula, tick } from "../../src/formula.js";

test("formulas", () => {
  const cases = [["2x^2 - 1", 3, 17], ["y = -x^2", 3, -9], ["x(x+1)", 2, 6], ["2sin(x)", Math.PI / 2, 2], ["sin x", Math.PI / 2, 1], ["sin^2(x) + cos^2(x)", 0.7, 1], ["2^3^2", 0, 512], ["1/2x", 4, 2],
    ["|x - 5|", 2, 3], ["e^x", 0, 1], ["ln(e)", 0, 1], ["\u03c0x", 2, 2 * Math.PI], ["x\u00b2", 5, 25], ["f(x) = 3 - -x", 2, 5], ["2^-1", 0, 0.5], ["x*-2", 3, -6], ["(x+1)(x-1)", 3, 8], ["sqrt(16)", 0, 4], [".5x", 4, 2]];
  for (const [text, x, want] of cases) assert.ok(Math.abs(parseFormula(text)(x) - want) < 1e-9, `${text} at ${x}: ${parseFormula(text)(x)}`);
});

test("mistakes are explained", () => {
  for (const text of ["", "2+", "(x", "x)", "hello", "2 $ 3", "*x", "sin"]) assert.throws(() => parseFormula(text), /understood|missing|complete|place/, text);
});

test("range and ticks", () => {
  const [low, high] = goodRange([(x) => 1 / x], -5, 5);
  assert.ok(low > -60 && high < 60, `${low} ${high}`);
  assert.deepEqual([tick(10, 5), tick(1, 4), tick(37, 6), tick(0.03, 5)].map((n) => Number(n.toPrecision(3))), [2, 0.2, 5, 0.005]);
});

test("formulas of two variables", () => {
  for (const [text, x, y, want] of [["x^2 - y^2", 3, 2, 5], ["2xy", 3, 4, 24], ["z = sin(x)cos(y)", 1, 2, Math.sin(1) * Math.cos(2)], ["e^(-x^2-y^2)", 0.5, 1, Math.exp(-1.25)], ["xy/(x^2+y^2)", 1, 1, 0.5], ["y' = x - y", 5, 2, 3], ["sqrt(x^2+y^2)", 3, 4, 5]]) assert.ok(Math.abs(parseFormula(text, ["x", "y"])(x, y) - want) < 1e-12, text);
  assert.throws(() => parseFormula("x + y"), /understood/);
});
