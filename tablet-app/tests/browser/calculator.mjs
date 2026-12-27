// The scientific calculator: every app is used with its keys
import assert from "node:assert/strict";
import { launch } from "../helpers.mjs";

const start = async (app) => {
  const t = await launch({ width: 1366, height: 912 });
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  await t.click("Calculator");
  t.window = t.page.locator(".window");
  t.keys = async (...names) => { for (const name of names) await t.window.getByRole("button", { name, exact: true }).first().click(); };
  t.format = async (name) => { await t.keys("FORMAT"); await t.page.locator(".popover button", { hasText: name }).first().click(); };
  t.result = async () => (await t.window.locator(".pocket-answer").last().textContent()).replace(/\s+/g, "");
  t.html = () => t.window.locator(".pocket-answer").last().innerHTML();
  if (app) { await t.keys("Calculator Home", app); }
  return t;
};
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };

export async function calculator_writes_as_on_paper() {
  const t = await start();
  await t.keys("1", "Fraction", "2", "Right", "+", "1", "Fraction", "3", "EXE");
  assert.equal(await t.result(), "56", "5 over 6");
  assert.match(await t.html(), /nfrac/);
  await t.keys("Square Root", "8", "EXE");
  assert.equal(await t.result(), "22", "2 times the root of 2");
  assert.match(await t.html(), /nroot/);
  // The result goes on, and changes how it looks
  await t.keys("\u00d7", "3", "EXE");
  assert.equal(await t.result(), "62");
  await t.keys("SHIFT", "Decimal");
  assert.equal(await t.result(), "8.485281374");
  await t.keys("sin(", "3", "0", ")", "EXE");
  assert.equal(await t.result(), "12");
  // Powers, factorial, nCr; SHIFT works once
  await t.keys("2", "Power", "1", "0", "Right", "+", "5", "SHIFT", "!", "EXE");
  assert.equal(await t.result(), "1144");
  await t.format("Prime Factor");
  assert.equal(await t.result(), "23\u00d711\u00d713");
  await t.keys("9", "SHIFT", "nCr", "4", "EXE");
  assert.equal(await t.result(), "126");
  await t.keys("7", "\u00f7", "0", "EXE");
  assert.match(await t.window.locator(".calc-hint").textContent(), /Math ERROR: division by zero/);
  // The line can be changed: the caret goes back, the mistake is gone
  await t.keys("Delete", "8", "EXE");
  await t.format("Mixed Fraction");
  assert.equal(await t.result(), "78");
  await t.format("ENG Notation");
  assert.equal(await t.result(), "875\u00d710\u22123");
  await t.keys("2", ".", "2", "5", "EXE");
  await t.format("Sexagesimal");
  assert.equal(await t.result(), "2\u00b015\u20320\u2033");
  await t.keys("1", "\u00f7", "7", "EXE");
  await t.format("Recurring Decimal");
  assert.equal(await t.result(), "0.142857");
  // Up brings back what was typed
  await t.keys("Up", "Up");
  assert.equal((await t.window.locator(".pocket-input").textContent()).trim(), "2.25");
  await done(t);
}

export async function calculator_settings_variables_and_functions() {
  const t = await start();
  await t.keys("Calculator Settings");
  await t.page.locator(".popover").getByRole("button", { name: "Radian", exact: true }).click();
  await t.page.locator(".popover").getByRole("button", { name: "Fix", exact: true }).click();
  await t.page.locator(".popover select").selectOption("3");
  await t.page.mouse.click(20, 400);
  await t.keys("cos(", "SHIFT", "\u03c0", "\u00f7", "3", "EXE");
  assert.equal(await t.result(), "12", "cosine of pi over 3 is one half");
  await t.keys("2", "\u00f7", "3", "EXE");
  await t.keys("SHIFT", "Decimal");
  assert.equal(await t.result(), "0.667");
  // Store and use a variable
  await t.keys("VARIABLE");
  await t.page.getByRole("button", { name: "Store in A" }).click();
  await t.keys("3", "SHIFT", "A", "EXE");
  assert.equal(await t.result(), "2");
  // f(x) and the catalog
  await t.keys("FUNCTION");
  await t.page.getByRole("button", { name: "Define f(x)..." }).click();
  await t.keys("x", "Squared", "+", "1", "EXE");
  await t.keys("FUNCTION");
  await t.page.getByRole("button", { name: "f(x)", exact: true }).last().click();
  await t.keys("5", "EXE");
  assert.equal(await t.result(), "26");
  await t.keys("CATALOG");
  await t.page.getByRole("button", { name: "Function Analysis" }).click();
  await t.page.getByRole("button", { name: "Summation (\u03a3)" }).click();
  await t.keys("x", "Right", "1", "Right", "1", "0", "0", "EXE");
  assert.equal(await t.result(), "5050");
  await t.keys("Calculator Home", "Table");
  const cells = async () => (await t.window.locator(".data .pocket-out").allTextContents()).map((v) => v.trim());
  assert.deepEqual((await cells()).slice(0, 6), ["1.000", "2", "2.000", "5", "3.000", "10"]);
  await t.window.getByLabel("Step").fill("0.5");
  assert.deepEqual((await cells()).slice(2, 4), ["1.500", "134"], "13 over 4");
  await done(t);
}

export async function calculator_complex_and_vectors() {
  const t = await start("Complex");
  await t.keys("(", "2", "+", "3", "SHIFT", "i", ")", "(", "1", "Minus", "SHIFT", "i", ")", "EXE");
  assert.equal(await t.result(), "5+i");
  await t.keys("2", "SHIFT", "\u2220", "6", "0", "EXE");
  assert.equal(await t.result(), "1+3i", "1 and the root of 3");
  await t.format("Polar Coord");
  assert.equal(await t.result(), "2\u222060");
  await t.keys("Calculator Home", "Vector");
  for (const [name, v] of [["Define VctA", [1, 2, 3]], ["Define VctB", [4, 5, 6]]]) {
    await t.keys(name);
    for (const [i, n] of v.entries()) await t.page.getByLabel(`Component ${i + 1}`).fill(String(n));
    await t.page.getByRole("button", { name: "Keep" }).click();
  }
  const pick = async (name) => { await t.keys("CATALOG"); await t.page.locator(".popover").getByRole("button", { name: "Vector", exact: true }).click(); await t.page.locator(".popover").getByRole("button", { name, exact: true }).click(); };
  await pick("VctA");
  await t.keys("\u00d7");
  await pick("VctB");
  await t.keys("EXE");
  assert.equal((await t.window.locator(".pocket-answer").last().textContent()).replace(/\s+/g, " "), "[\u22123 6 \u22123]");
  await pick("VctA");
  await pick("Dot product (\u00b7)");
  await pick("VctB");
  await t.keys("EXE");
  assert.equal(await t.result(), "32");
  await done(t);
}

export async function calculator_statistics_and_distributions() {
  const t = await start("Statistics");
  const table = async () => { const all = (await t.window.locator(".pocket-table > *").allTextContents()).map((v) => v.trim()); return Object.fromEntries(all.map((v, i) => [v, all[i + 1]]).filter((_, i) => i % 2 === 0)); };
  // The small keys fill the fields, Next goes on and adds a row
  await t.window.getByLabel("x 1", { exact: true }).click();
  for (const n of ["2", "4", "4", "4", "5", "5", "7", "9"]) await t.keys(n, "Next");
  let r = await table();
  assert.deepEqual([r["x\u0304"], r["\u03c3x"], r.n, r["Q\u2081"], r.Med, r["Q\u2083"], r["max(x)"]], ["5", "2", "8", "4", "4.5", "6", "9"]);
  await t.keys("2-Variable");
  for (const [i, y] of [3, 5, 6, 5, 7, 6, 8, 11].entries()) await t.window.getByLabel(`y ${i + 1}`, { exact: true }).fill(String(y));
  assert.equal(await t.window.getByLabel("Regression").inputValue(), "line");
  const texts = await t.window.locator(".pocket-table .pocket-out").allTextContents();
  assert.ok(Math.abs(Number(texts[0].replace("\u2212", "-")) - 0.90625) < 1e-9 && Math.abs(Number(texts[1]) - 1.09375) < 1e-9, texts.slice(0, 3).join(" "));
  await t.keys("Calculator Home", "Distribution");
  await t.window.getByLabel("x", { exact: true }).fill("3");
  await t.window.getByLabel("N", { exact: true }).fill("10");
  await t.window.getByLabel("p", { exact: true }).fill("0.5");
  assert.equal((await t.window.locator(".pocket-result .pocket-out").textContent()).trim(), "0.1171875");
  await t.window.getByLabel("Distribution", { exact: true }).selectOption("Normal CD");
  await t.window.getByLabel("Lower").fill("-1");
  await t.window.getByLabel("Upper").fill("1");
  assert.equal((await t.window.locator(".pocket-result .pocket-out").textContent()).trim(), "0.6826894921");
  await done(t);
}
