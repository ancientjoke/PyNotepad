import assert from "node:assert/strict";
import { test } from "node:test";
import * as X from "../../src/exact.js";
import { digitsOf, DISTRIBUTIONS, engineering, evaluate, factors, integral, normalBelow, normalInverse, oneVariable, parse, recurring, regression, rounded, sexagesimal, slope, twoVariable, typed } from "../../src/scientific.js";

const run = (text, env = {}) => evaluate(parse(typed(text)), { unit: "D", vars: {}, ...env });
/** The exact result as text: (3r2+1)/4p */
const show = (text, env) => { const w = X.written(run(text, env).x); if (!w) return null; return `${w.terms.map(([c, r]) => (r === 1n ? `${c}` : `${c}r${r}`)).join("+")}${w.below === 1n ? "" : `/${w.below}`}${w.pi ? "p" : ""}`; };
const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const fails = (text, kind, env) => assert.throws(() => run(text, env), (e) => e.kind === kind, text);

test("fractions, roots and pi stay exact", () => {
  for (const [text, result] of [
    ["frac[1;2]+frac[1;3]", "5/6"], ["0.25", "1/4"], ["2/3*6", "4"], ["mixed[1;3;4]", "7/4"], ["sqrt[8]", "2r2"], ["sqrt[2]+sqrt[8]", "3r2"], ["frac[1;sqrt[2]]", "1r2/2"], ["frac[1;1+sqrt[2]]", "1r2+-1"], ["(1+sqrt[2])\u00b2", "3+2r2"],
    ["sin(60)", "1r3/2"], ["cos(45)", "1r2/2"], ["tan(30)", "1r3/3"], ["sin(15)", "1r6+-1r2/4"], ["sin(-30)", "-1/2"], ["cos(120)", "-1/2"], ["asin(frac[1;2])", "30"], ["acos(-1)", "180"], ["atan(sqrt[3])", "60"],
    ["2pi*3", "6p"], ["frac[pi;4]+frac[pi;4]", "1/2p"], ["root[3;27]", "3"], ["root[3;frac[8;125]]", "2/5"], ["8pow[frac[2;3]]", "4"], ["2pow[-3]", "1/8"], ["5!", "120"], ["7nCr3", "35"], ["7nPr3", "210"], ["GCD(28,35)", "7"], ["LCM(9,15)", "45"], ["sum[x\u00b2;1;10]", "385"], ["prod[x;1;5]", "120"],
    ["150*20%", "30"], ["frac[7;4]-1", "3/4"], ["log(1000)", "3"], ["logb[2;16]", "4"], ["log(3,81)", "4"], ["Int(-3.5)", "-3"], ["Intg(-3.5)", "-4"], ["Abs(-frac[2;3])", "2/3"],
  ]) assert.equal(show(text), result, text);
  assert.equal(show("asin(1)", { unit: "R" }), "1/2p");
  assert.equal(show("sin(frac[pi;3])", { unit: "R" }), "1r3/2");
  assert.equal(show("sin(50)", { unit: "G" }), "1r2/2");
  assert.equal(show("frac[1;123456]*frac[1;98765]"), null, "more than ten digits: a decimal number");
});

test("order of operations", () => {
  near(run("1/2pi").re, 1 / (2 * Math.PI)); // things that stand together belong together
  near(run("-2\u00b2").re, -4);
  near(run("2+3*4").re, 14);
  near(run("6/2(1+2)").re, 1);
  near(run("2sin(30)").re, 1);
  near(run("2pow[3pow[2]]").re, 512);
  near(run("5e10[3]/2").re, 2500);
  near(run("1/2e10[3]").re, 1 / 2000);
  near(run("sin(30").re, 0.5); // the last bracket may be missing
  near(run("3nCr2*2").re, 6);
  near(run("17\u00f7R5").re, 3);
  assert.equal(run("17\u00f7R5").rest, 2);
  near(run("2\u00b030'30\"").re, 2 + 30.5 / 60);
  near(run("sin(30\u00ba)", { unit: "R" }).re, 0.5);
  near(run("sin(frac[pi;6]\u02b3)").re, 0.5);
});

test("mistakes are named", () => {
  fails("1/0", "Math"); fails("sqrt[-1]", "Math"); fails("asin(2)", "Math"); fails("tan(90)", "Math"); fails("2+", "Syntax"); fails("(2+3))", "Syntax"); fails("70!", "Math"); fails("2.5!", "Argument"); fails("sum[x;5;1]", "Argument"); fails("i", "Syntax"); fails("f(2)", "Variable"); fails("log(0)", "Math"); fails("frac[1;]", "Syntax"); fails("1.2.3", "Syntax");
});

test("variables, functions and answers", () => {
  const vars = { A: run("frac[3;4]"), x: run("5") };
  assert.equal(show("2A+x", { vars }), "13/2");
  assert.equal(show("f(3)+g(1)", { f: typed("x\u00b2+1"), g: typed("2x") }), "12");
  assert.equal(show("g(2)", { f: typed("x\u00b2"), g: typed("f(x)+1") }), "5");
  fails("f(1)", "Circular", { f: typed("g(x)"), g: typed("f(x)") });
  assert.equal(show("Ans+PreAns", { ans: run("3"), preAns: run("4") }), "7");
  const p = run("Pol(sqrt[2],sqrt[2])");
  assert.deepEqual([p.pair[2].re, p.pair[3].re], [2, 45]);
  const r = run("Rec(2,30)");
  near(r.pair[2].re, Math.sqrt(3)); near(r.pair[3].re, 1);
  for (let i = 0; i < 50; i++) { const v = run("RanInt(1,6)").re; assert.ok(Number.isInteger(v) && v >= 1 && v <= 6); const u = run("Ran#").re; assert.ok(u >= 0 && u < 1); }
});

test("complex numbers and vectors", () => {
  const env = { complex: true };
  let z = run("(2+3i)(1-i)", env); near(z.re, 5); near(z.im, 1);
  z = run("sqrt[-4]", env); near(z.im, 2);
  z = run("2\u222060", env); near(z.re, 1); near(z.im, Math.sqrt(3));
  z = run("(1+i)pow[4]", env); near(z.re, -4); near(z.im, 0);
  z = run("Conjg(3+4i)+Abs(3+4i)", env); near(z.re, 8); near(z.im, -4);
  near(run("Arg(1+i)", env).re, 45);
  z = run("frac[1;i]", env); near(z.im, -1);
  const vectors = { VctA: { v: [1, 2, 3] }, VctB: { v: [4, 5, 6] }, VctC: { v: [3, 4] } };
  assert.deepEqual(run("VctA+2VctB", { vectors }).v, [9, 12, 15]);
  assert.deepEqual(run("VctA*VctB", { vectors }).v, [-3, 6, -3]);
  near(run("VctA\u2022VctB", { vectors }).re, 32);
  near(run("Abs(VctC)", { vectors }).re, 5);
  assert.deepEqual(run("UnitV(VctC)", { vectors }).v, [0.6, 0.8]);
  near(run("Angle(VctA,VctB)", { vectors }).re, 12.93315449);
  fails("VctA+VctC", "Dimension", { vectors });
});

test("calculus", () => {
  near(run("int[x\u00b2;0;3]").re, 9);
  near(run("int[sin(x);0;pi]", { unit: "R" }).re, 2);
  near(run("int[frac[1;sqrt[x]];0;1]").re, 2, 1e-4);
  near(run("diff[x\u00b3;2]").re, 12);
  near(slope(Math.exp, 1), Math.E);
  near(integral((x) => Math.exp(-x * x), -8, 8), Math.sqrt(Math.PI));
});

test("statistics", () => {
  const s = oneVariable([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.deepEqual([s.mean, s.sd, s.n, s.min, s.q1, s.med, s.q3, s.max, s.sum2, s.mode], [5, 2, 8, 2, 4, 4.5, 6, 9, 232, [4]]);
  near(s.ssd, 2.138089935);
  assert.deepEqual(oneVariable([1, 2, 3], [2, 1, 4]).med, 3);
  assert.deepEqual([1, 2, 3, 4, 5].map((v) => v) && [oneVariable([1, 2, 3, 4, 5]).q1, oneVariable([1, 2, 3, 4, 5]).q3], [1.5, 4.5]);
  const xs = [1, 2, 3, 4], t = twoVariable(xs, [2, 4, 5, 8]);
  assert.deepEqual([t.xy, t.x3, t.x2y, t.x4], [57, 100, 191, 354]);
  const line = regression("line", xs, [2, 4, 5, 8]);
  near(line.a, 0); near(line.b, 1.9); near(line.r, 0.9811557810);
  near(line.y(10), 19); near(line.x(19), 10);
  for (const [kind, f, a, b] of [["log", (x) => 2 + 3 * Math.log(x), 2, 3], ["exp", (x) => 2 * Math.exp(0.5 * x), 2, 0.5], ["abx", (x) => 3 * 1.5 ** x, 3, 1.5], ["pow", (x) => 2 * x ** 1.5, 2, 1.5], ["inv", (x) => 1 + 4 / x, 1, 4]]) {
    const r = regression(kind, xs, xs.map(f)); near(r.a, a); near(r.b, b); near(Math.abs(r.r), 1); near(r.y(7), f(7)); near(r.x(f(7)), 7);
  }
  const quad = regression("quad", xs, xs.map((x) => 1 - 2 * x + 3 * x * x));
  near(quad.a, 1); near(quad.b, -2); near(quad.c, 3); near(quad.x(quad.y(5))[0], 5);
});

test("distributions", () => {
  const at = (name, values) => DISTRIBUTIONS[name].find(values);
  near(at("Binomial PD", { x: 3, N: 10, p: 0.5 }), 0.1171875); near(at("Binomial CD", { x: 3, N: 10, p: 0.5 }), 0.171875); near(at("Poisson PD", { x: 2, "\u03bb": 3 }), 0.2240418077); near(at("Poisson CD", { x: 2, "\u03bb": 3 }), 0.4231900811);
  near(at("Normal PD", { x: 0, "\u03c3": 1, "\u03bc": 0 }), 0.3989422804); near(at("Normal CD", { Lower: -1, Upper: 1, "\u03c3": 1, "\u03bc": 0 }), 0.6826894921); near(at("Normal CD", { Lower: 85, Upper: 115, "\u03c3": 15, "\u03bc": 100 }), 0.6826894921);
  near(at("Inverse Normal", { Area: 0.975, "\u03c3": 1, "\u03bc": 0 }), 1.959963985); near(normalInverse(normalBelow(-3.3)), -3.3, 1e-8); near(normalBelow(-6), 9.8658764503e-10, 1e-15); near(normalBelow(2.4999999) + normalBelow(-2.4999999), 1);
  near(run("P(1)").re, 0.8413447461); near(run("Q(1)").re, 0.3413447461); near(run("R(1)").re, 0.1586552539);
  assert.throws(() => at("Normal CD", { Lower: 0, Upper: 1, "\u03c3": 0, "\u03bc": 0 }));
});

test("how results are shown", () => {
  assert.deepEqual(digitsOf(1 / 3), ["0.3333333333", null]);
  assert.deepEqual(digitsOf(0.005), ["5", -3]);
  assert.deepEqual(digitsOf(0.005, { kind: "Norm2" }), ["0.005", null]);
  assert.deepEqual(digitsOf(12345678901), ["1.23456789", 10]);
  assert.deepEqual(digitsOf(2 / 3, { kind: "Fix", n: 3 }), ["0.667", null]);
  assert.deepEqual(digitsOf(1234.5, { kind: "Sci", n: 3 }), ["1.23", 3]);
  assert.equal(rounded(2 / 3, { kind: "Fix", n: 2 }), 0.67);
  assert.deepEqual(factors(1014), [[2, 1], [3, 1], [13, 2]]);
  assert.deepEqual(factors(9999999967), [[9999999967, 1]]);
  assert.deepEqual([factors(1), factors(2.5)], [null, null]);
  assert.deepEqual(sexagesimal(2.2583333333), { minus: false, d: 2, m: 15, s: 30 });
  assert.deepEqual(sexagesimal(1.9999999999), { minus: false, d: 2, m: 0, s: 0 });
  assert.deepEqual(recurring(X.ratio(1, 7)), { head: "0.", period: "142857" });
  assert.deepEqual(recurring(X.ratio(-5, 6)), { head: "-0.8", period: "3" });
  assert.equal(recurring(X.ratio(1, 8)), null);
  assert.deepEqual([engineering(1234), engineering(1234, 1), engineering(0.00005)], [["1.234", 3], ["1234", 0], ["50", -6]]);
});
