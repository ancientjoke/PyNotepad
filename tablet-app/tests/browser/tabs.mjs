// Notes that stand beside each other: one tap switches between them.
import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const tabs = (t) => t.page.locator(".tabs > *:not(.tab-add)").allTextContents();
const add = async (t, name) => { await t.click("Add a Note Beside It"); await t.page.locator(".popover button", { hasText: name }).first().click(); await t.wait(500); };

export async function whiteboards_stand_beside_each_other() {
  const t = await launch({ resume: true });
  await t.click("New Whiteboard"); await t.wait(300);
  await t.pen(line([300, 300], [500, 340]));
  await add(t, "New Whiteboard"); await add(t, "New Notebook");
  assert.deepEqual(await tabs(t), ["Whiteboard", "Whiteboard 2", "Notebook"]);
  assert.equal((await t.state()).title, "Notebook");
  // Switching keeps what was written, and the place
  await t.click("Switch to Whiteboard"); await t.wait(500);
  assert.deepEqual([(await t.state()).title, (await t.state()).items.length], ["Whiteboard", 1]);
  await t.page.keyboard.press("Control+Tab"); await t.wait(400); assert.equal((await t.state()).title, "Whiteboard 2");
  await t.pen(line([300, 300], [500, 340])); await t.pen(line([300, 400], [500, 440]));
  await t.page.keyboard.press("Control+Shift+Tab"); await t.wait(400); assert.equal((await t.state()).items.length, 1);
  // Everything is there after starting again
  await t.page.reload(); await t.page.waitForFunction(() => window.npp?.workspace.editor?.doc); await t.wait(500);
  assert.deepEqual([await tabs(t), (await t.state()).title], [["Whiteboard", "Whiteboard 2", "Notebook"], "Whiteboard"]);
  await t.click("Switch to Whiteboard 2"); await t.wait(500); assert.equal((await t.state()).items.length, 2);
  // Taken out of the group, it is alone but not gone
  await t.page.getByRole("button", { name: "Switch to Notebook" }).dispatchEvent("contextmenu"); await t.page.locator(".popover button", { hasText: "Out" }).click(); await t.wait(200);
  assert.deepEqual(await tabs(t), ["Whiteboard", "Whiteboard 2"]);
  await done(t);
}

export async function switching_quickly_never_mixes_notes_up() {
  const t = await launch();
  await t.click("New Whiteboard"); await t.wait(300);
  await add(t, "New Whiteboard"); await add(t, "New Whiteboard");
  const names = ["Whiteboard", "Whiteboard 2", "Whiteboard 3"];
  for (const [i, name] of names.entries()) { if (name !== (await t.state()).title) { await t.click(`Switch to ${name}`); await t.wait(400); } for (let k = 0; k <= i; k++) await t.pen(line([300, 250 + k * 60], [500, 260 + k * 60])); }
  for (let k = 0; k < 9; k++) { await t.page.keyboard.press("Control+Tab"); await t.wait(k % 3 ? 20 : 120); }
  await t.wait(600);
  for (const [i, name] of names.entries()) { if (name !== (await t.state()).title) { await t.click(`Switch to ${name}`); await t.wait(400); } assert.equal((await t.state()).items.length, i + 1, name); }
  await done(t);
}
