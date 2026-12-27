import assert from "node:assert/strict";
import { circle, launch, line } from "../helpers.mjs";

const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const start = async (kind = "New Notebook", options) => {
  const t = await launch(options);
  await t.click(kind);
  await t.wait(400);
  return t;
};
const lifted = (t) => t.page.evaluate(() => npp.workspace.doc.revealed.size);
const near = (color, want) => color.every((v, i) => Math.abs(v - want[i]) < 50);

export async function covers_hide_and_show() {
  const t = await start();
  const [x, y] = await t.at(100, 130);
  await t.click("Width 6");
  for (const i of [0, 1, 2]) await t.pen(line(x, y + i * 90, x + 200, y + i * 90));
  await t.click("Cover");
  await t.click("Width 40");
  for (const i of [0, 1]) await t.pen(line(x - 20, y + i * 90, x + 230, y + 3 + i * 90));
  await t.click("Box");
  await t.pen(line(x - 20, y + 180 - 35, x + 230, y + 180 + 35));
  await t.wait(100);
  let s = await t.state();
  assert.deepEqual(s.items.map((i) => i.t), ["pen", "pen", "pen", "tape", "tape", "tape"]);
  assert.equal(s.items[3].pts.length, 6, "nearly straight becomes straight");
  for (const i of [0, 1, 2]) assert.ok(!near(await t.color(x + 100, y + i * 90), [30, 30, 30]), `line ${i} is hidden`);
  // One tap lifts a cover, another puts it back
  await t.pen([[x + 100, y + 20 - 18], [x + 100, y + 2]]);
  await t.wait(100);
  assert.equal(await lifted(t), 1);
  assert.ok(near(await t.color(x + 100, y), [30, 30, 30]), "the answer is visible");
  await t.pen([[x + 100, y + 2], [x + 100, y + 2]]);
  assert.equal(await lifted(t), 0);
  await t.click("Show Next");
  await t.click("Show Next");
  assert.equal(await lifted(t), 2);
  assert.ok(near(await t.color(x + 100, y + 90), [30, 30, 30]), "in reading order");
  await t.click("Hide All");
  assert.equal(await lifted(t), 0);
  await t.click("Show All");
  assert.equal(await lifted(t), 3);
  await t.click("Hide All");
  // Writing next to a cover never shows on top of it, and rubbing out a cover keeps what is below
  await t.click("Pen");
  await t.pen(line(x - 60, y, x + 100, y));
  await t.wait(100);
  assert.ok(!near(await t.color(x + 60, y), [30, 30, 30]), "covers stay on top");
  await t.click("Undo");
  await t.click("Eraser");
  await t.pen(line(x + 100, y - 40, x + 100, y + 20));
  s = await t.state();
  assert.deepEqual(s.items.map((i) => i.t), ["pen", "pen", "pen", "tape", "tape"]);
  await done(t);
}

export async function versions_take_turns() {
  const t = await start();
  const [x, y] = await t.at(120, 180);
  const texts = async () => (await t.state()).items.filter((i) => i.t !== "alt").map((i) => i.t);
  await t.pen(line(x, y, x + 160, y));
  await t.pen(line(x + 420, y, x + 500, y)); // something else, not part of it
  await t.click("Lasso Select");
  await t.pen([[x - 20, y - 30], [x + 190, y - 30], [x + 190, y + 40], [x - 20, y + 40], [x - 20, y - 25]]);
  await t.click("Versions");
  await t.click("Put Aside and Try Again");
  assert.deepEqual(await texts(), ["pen"], "version A is out of the way");
  // Version B: two circles in the same place, one reaches out of it
  await t.pen(circle(x + 40, y, 18, 18));
  await t.pen(circle(x + 130, y + 10, 30, 30));
  assert.deepEqual(await texts(), ["pen", "pen", "pen"]);
  await t.click("Version A");
  let s = await t.state();
  assert.equal(s.items.filter((i) => i.g).length, 1);
  assert.ok(s.items.find((i) => i.g).pts.length > 0);
  await t.click("Version B");
  assert.equal((await t.state()).items.filter((i) => i.g).length, 2);
  await t.click("New Version");
  await t.pen(line(x, y + 10, x + 60, y + 20));
  // Everything survives a restart
  await t.click("Back");
  await t.page.locator(".card").first().waitFor();
  await t.page.reload();
  await t.page.locator(".card").first().click();
  await t.wait(500);
  await t.click("Version A");
  assert.equal((await t.state()).items.filter((i) => i.g).length, 1);
  // Moving the shown version moves its place and the others
  await t.click("Lasso Select");
  await t.wait(450);
  await t.pen([[x - 20, y - 30], [x + 190, y - 30], [x + 190, y + 45], [x - 20, y + 45], [x - 20, y - 25]]);
  await t.pen(line(x + 80, y, x + 80, y + 150));
  const frame = await t.page.evaluate(() => { const f = npp.workspace.doc.items.find((i) => i.t === "alt"); return { y: f.y, other: f.v[1][0].pts[1] }; });
  assert.ok(frame.y > 200 && frame.other > 200, JSON.stringify(frame));
  await t.click("Version Options");
  await t.click("Compare Side by Side...");
  assert.equal(await t.page.locator(".version canvas").count(), 3);
  await t.page.locator(".version", { hasText: "Version B" }).getByRole("button", { name: "Keep This" }).click();
  s = await t.state();
  assert.deepEqual(s.items.map((i) => [i.t, Boolean(i.g)]), [["pen", false], ["pen", false], ["pen", false]]);
  await t.page.locator(".toast button").click(); // undo the decision
  assert.ok((await t.state()).items.some((i) => i.t === "alt"));
  await done(t);
}

export async function versions_of_typed_text_and_pages_that_are_copied() {
  const t = await start();
  const [x, y] = await t.at(80, 130);
  await t.click("Text");
  await t.pen([[x, y], [x, y]]);
  await t.page.keyboard.type("First sentence");
  await t.click("Lasso Select");
  await t.pen([[x + 30, y + 5], [x + 30, y + 5]]);
  await t.click("Versions");
  await t.click("Change a Copy");
  await t.wait(450);
  await t.pen([[x + 30, y + 5], [x + 30, y + 5]]);
  await t.click("Edit");
  await t.page.keyboard.press("End");
  await t.page.keyboard.type(", but better");
  await t.click("Lasso Select");
  await t.click("Version A");
  assert.equal((await t.state()).items.find((i) => i.text).text, "First sentence");
  await t.click("Version B");
  assert.equal((await t.state()).items.find((i) => i.text).text, "First sentence, but better");
  await t.page.evaluate(() => npp.workspace.doc.copyPage(npp.workspace.doc.pages[0].id));
  const ids = await t.page.evaluate(() => npp.workspace.doc.items.flatMap((i) => [i.id, ...(i.v || []).flat().filter(Boolean).map((n) => n.id)]));
  assert.equal(new Set(ids).size, ids.length, "no name is used twice");
  await done(t);
}
