// The scientific calculator is used with its keys, along the examples of the manual
import assert from "node:assert/strict";
import { launch } from "../helpers.mjs";

const start = async (...first) => {
  const t = await launch({ width: 1366, height: 912 });
  t.page.setDefaultTimeout(8000);
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  await t.click("Calculator");
  t.window = t.page.locator(".window");
  t.keys = async (...names) => { for (const name of names) await t.window.getByRole("button", { name, exact: true }).first().click(); };
  /** Digits, points and signs one after the other, then EXE. */
  t.enter = async (...numbers) => { for (const n of numbers) await t.keys(...String(n).replace("-", "\u2212").split("").map((c) => (c === "\u2212" ? "Minus" : c)), "EXE"); };
  t.text = async (selector) => (await t.window.locator(`.lcd ${selector}`).allTextContents()).map((v) => v.replace(/[\s\u2009]+/g, ""));
  t.result = async () => (await t.text(".entry .out")).at(-1);
  /** Through menus of the screen by what stands there. */
  t.menu = async (...names) => { for (const name of names) await t.window.locator(".lcd .item, .lcd .cell").filter({ hasText: name }).first().click(); };
  await t.keys(...first);
  return t;
};
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };

export async function calculator_works_like_the_device() {
  const t = await start();
  await t.keys("3", "\u00f7", "2", "EXE");
  assert.equal(await t.result(), "32", "3 over 2");
  assert.equal(await t.window.locator(".out .nfrac").count(), 1);
  // FORMAT goes back and forth, SHIFT FORMAT opens the menu, a number chooses
  await t.keys("FORMAT");
  assert.equal(await t.result(), "1.5");
  await t.keys("FORMAT", "SHIFT", "Format Menu");
  assert.deepEqual((await t.text(".item .name")).slice(1, 4), ["Decimal", "ImproperFraction", "MixedNumber"]);
  await t.keys("4");
  assert.equal(await t.result(), "112", "1 and 1 over 2");
  // Going on with the result, and back to what was typed
  await t.keys("\u00d7", "8", "EXE");
  assert.deepEqual([(await t.text(".asked")).at(-1), await t.result()], ["Ans\u00d78", "12"]);
  await t.keys("Left", "Delete", "4", "EXE");
  assert.deepEqual([(await t.text(".asked")).at(-1), await t.result()], ["Ans\u00d74", "48"]);
  await t.keys("Up", "Up");
  assert.equal(await t.result(), "112", "the history");
  await t.keys("AC", "2", "Square Root", "2", "EXE");
  assert.equal(await t.result(), "22");
  await t.keys("5", "SHIFT", "\u03c0", "SHIFT", "Decimal");
  assert.equal(await t.result(), "15.70796327", "SHIFT EXE gives a decimal number");
  // Mistakes are named, Back leads to the place
  await t.keys("1", "4", "\u00f7", "0", "\u00d7", "2", "EXE");
  assert.equal((await t.text(".big"))[0], "MathERROR");
  await t.keys("BACK", "Left", "Left", "Left", "1", "EXE");
  assert.equal(await t.result(), "145", "14 over 5");
  // 30 x 20 % by the menu and by the list of the catalog
  await t.keys("3", "0", "\u00d7", "2", "0", "CATALOG", "2", "1", "EXE");
  assert.equal(await t.result(), "6");
  await t.keys("3", "0", "\u00d7", "2", "0", "SHIFT", "Catalog List", "6", "EXE");
  assert.equal(await t.result(), "6");
  // ENG notation is moved with the cursor keys
  await t.keys("1", "2", "3", "4", "EXE", "SHIFT", "Format Menu");
  await t.menu("ENG");
  assert.match(await t.result(), /^1\.234\u00d7103/);
  await t.keys("Right");
  assert.match(await t.result(), /^1234\u00d7100/);
  await t.keys("OK", "AC");
  // Pressing a number key on the keyboard works as well
  await t.page.keyboard.type("7*6");
  await t.page.keyboard.press("Enter");
  assert.equal(await t.result(), "42");
  await done(t);
}

export async function calculator_settings_memory_and_functions() {
  const t = await start("SETTINGS", "1", "3", "1", "3", "ON");
  await t.keys("1", "\u00f7", "6", "SHIFT", "Decimal");
  assert.equal(await t.result(), "0.167");
  assert.ok((await t.text(".lcd-status span")).includes("FIX"));
  await t.keys("SETTINGS", "OK", "2", "2", "ON");
  assert.equal((await t.text(".lcd-status .boxed"))[0], "R");
  await t.keys("cos", "SHIFT", "\u03c0", "\u00f7", "3", "EXE");
  assert.equal(await t.result(), "12", "the cosine of pi over 3 is one half");
  await t.keys("SETTINGS", "OK", "2", "1", "ON");
  // Variables: store, use, change by typing
  await t.keys("3", "+", "5", "EXE", "VARIABLE", "OK", "2");
  assert.equal((await t.text(".vars .sel"))[0], "A=8");
  await t.keys("BACK", "SHIFT", "A", "\u00d7", "1", "0", "EXE");
  assert.equal(await t.result(), "80");
  await t.keys("VARIABLE", "Right", "1", "2", "EXE");
  assert.equal((await t.text(".vars .sel"))[0], "B=12");
  await t.keys("OK", "1", "EXE");
  assert.equal(await t.result(), "12");
  // f(x) = x squared + 1, g(x) = f(x) x 2 - x
  await t.keys("FUNCTION", "3", "x", "Squared", "+", "1", "EXE", "FUNCTION", "4", "FUNCTION", "OK", "x", ")", "\u00d7", "2", "Minus", "x", "EXE");
  await t.keys("FUNCTION", "1", "3", ")", "+", "FUNCTION", "2", "3", ")", "EXE");
  assert.equal(await t.result(), "27", "10 + 17");
  // Everything in one line
  await t.keys("SETTINGS", "OK", "OK", "3", "ON", "1", "Fraction", "2", "0", "0", "EXE");
  assert.deepEqual([(await t.text(".asked")).at(-1), await t.window.locator(".asked").last().locator(".nfrac").count()], ["1\u231f200", 0]);
  await t.keys("SETTINGS", "3", "3", "1");
  assert.equal(await t.window.locator(".lcd-view.home").count(), 1, "after a reset it is at home");
  await done(t);
}

export async function calculator_statistics_distribution_table() {
  const t = await start("HOME", "2", "2");
  await t.enter(170, 179, 173);
  await t.keys("Up", "Up", "Up", "Right");
  await t.enter(66, 75, 68);
  assert.deepEqual(await t.text(".cells button"), ["170", "66", "179", "75", "173", "68", "", ""]);
  await t.keys("TOOLS");
  await t.menu("Sort", "x Ascending");
  assert.deepEqual((await t.text(".cells button")).slice(0, 6), ["170", "66", "173", "68", "179", "75"]);
  await t.keys("OK", "2", "1");
  assert.deepEqual(await t.text(".pairs > span:nth-child(odd)"), ["a", "b", "r"]);
  assert.match((await t.text(".pairs"))[0], /a=\u2212108\.4761905b=1\.023809524/);
  await t.keys("BACK", "OK", "3", "1");
  await t.keys("CATALOG");
  await t.menu("Statistics", "Mean");
  await t.keys("OK", "EXE");
  assert.equal(await t.result(), "174", "the mean of x");
  // Binomial CD of a list, from the manual
  await t.keys("HOME", "3", "2", "1");
  await t.enter(2, 3, 4, 5);
  await t.keys("OK");
  await t.enter(5, 0.5);
  await t.keys("EXE");
  assert.deepEqual((await t.text(".cells button")).slice(0, 8), ["2", "0.5", "3", "0.8125", "4", "0.96875", "5", "1"].map((v) => v), "x and P");
  // Normal PD: x = 36, mean 35, deviation 2
  await t.keys("HOME", "3", "3");
  await t.enter(36, 35, 2);
  await t.keys("OK");
  assert.equal((await t.text(".result .out"))[0], "0.1760326634");
  // f(x) = x squared + 1/2 and g(x) = x squared - 1/2 from -1 to 1
  await t.keys("HOME", "4", "TOOLS", "2", "1", "x", "Squared", "+", "1", "Fraction", "2", "EXE", "TOOLS", "2", "2", "x", "Squared", "Minus", "1", "Fraction", "2", "EXE", "TOOLS", "1");
  await t.enter(-1, 1, 0.5);
  await t.keys("EXE");
  assert.deepEqual((await t.text(".cells button")).slice(0, 12), ["\u22121", "1.5", "0.5", "\u22120.5", "0.75", "\u22120.25", "0", "0.5", "\u22120.5", "0.5", "0.75", "\u22120.25"]);
  // Verify in the table
  await t.keys("TOOLS");
  await t.menu("Verify ON");
  await t.keys("Right");
  await t.enter(1.5);
  assert.equal((await t.text(".big"))[0], "True");
  await t.keys("OK");
  await t.enter(7);
  assert.equal((await t.text(".big"))[0], "False");
  await done(t);
}

export async function calculator_complex_vector_verify() {
  const t = await start("HOME", "5");
  await t.keys("(", "1", "+", "SHIFT", "i", ")", "Power", "4", "Right", "+", "(", "1", "Minus", "SHIFT", "i", ")", "Squared", "EXE");
  assert.equal(await t.result(), "\u22124\u22122i");
  await t.keys("2", "CATALOG");
  await t.menu("Complex", "\u2220");
  await t.keys("4", "5", "EXE");
  assert.equal(await t.result(), "2+2i", "root 2 + root 2 i");
  await t.keys("SHIFT", "Format Menu");
  await t.menu("Polar");
  assert.equal(await t.result(), "2\u222045");
  // Vectors: (1, 2) + (3, 4)
  await t.keys("HOME", "6", "TOOLS", "1", "1");
  await t.enter(1, 2);
  await t.keys("BACK", "TOOLS", "2", "1");
  await t.enter(3, 4);
  await t.keys("BACK", "CATALOG");
  await t.menu("Vector", "VctA");
  await t.keys("+", "CATALOG");
  await t.menu("Vector", "VctB");
  await t.keys("EXE");
  assert.deepEqual([(await t.text(".vector-name"))[0], await t.text(".cells button")], ["VctAns=", ["4", "6"]]);
  await t.keys("AC", "CATALOG");
  await t.menu("Vector", "VctA");
  await t.keys("CATALOG");
  await t.menu("Vector", "Vector Calc", "Dot Product");
  await t.keys("CATALOG");
  await t.menu("Vector", "VctB");
  await t.keys("EXE");
  assert.equal(await t.result(), "11");
  // Verify: 4 times the root of 9 = 12
  await t.keys("HOME", "1", "TOOLS", "2", "4", "Square Root", "9", "Right", "SHIFT", "=", "1", "2", "EXE");
  assert.equal(await t.result(), "True");
  await t.keys("CATALOG");
  await t.menu("Verify", "<");
  await t.keys("5", "EXE");
  assert.deepEqual([(await t.text(".asked")).at(-1), await t.result()], ["12<5", "False"], "goes on with the right side");
  await done(t);
}

export async function calculator_around_the_device() {
  const t = await start("8", "Squared", "EXE");
  await t.keys("Put on the Page");
  assert.equal((await t.state()).items.at(-1).text, "8\u00b2 = 64");
  // Wide, with the keys beside the screen; everything stays inside of the window
  const inside = () => t.page.evaluate(() => { const w = document.querySelector(".window").getBoundingClientRect(); return [...document.querySelectorAll(".device .cap")].every((c) => { const b = c.getBoundingClientRect(); return b.left >= w.left - 1 && b.right <= w.right + 1 && b.top >= w.top && b.bottom <= w.bottom + 1; }); });
  assert.ok(await inside());
  await t.keys("Wide or Tall");
  await t.wait(150);
  const box = await t.window.boundingBox();
  assert.ok(box.width > box.height * 1.4 && await inside(), JSON.stringify(box));
  await t.keys("History");
  await t.page.locator(".past .entry").first().click();
  await t.keys("+", "1", "EXE");
  assert.equal(await t.result(), "65");
  // Functions that the original does not have, and the other two calculators
  await t.keys("More Functions");
  await t.page.locator(".popover button", { hasText: "Derivative" }).click();
  await t.keys("x", "Squared", "Right", "3", "EXE");
  assert.equal(await t.result(), "6");
  // No hints on the screen, and what was calculated is there again after opening
  assert.ok(!/Write as|Enter numbers|Press \[/.test(await t.window.textContent()));
  await t.click("Close Calculator");
  await t.click("Calculator");
  assert.equal(await t.result(), "6");
  await t.keys("SHIFT", "OFF");
  assert.equal(await t.window.count(), 0);
  await done(t);
}
