// The to-do note on the home screen and the table of the weeks behind it.
import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
/** The app on Thursday, 31 December 2026, wherever the test runs. */
const start = async (options = {}) => {
  const t = await launch({ ...options, shell: () => { const Real = Date, off = new Real(2026, 11, 31, 10).getTime() - Real.now(); window.later = 0; window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off + window.later); } static now() { return Real.now() + off + window.later; } }; if (!localStorage.settings) localStorage.settings = '{"version":4}'; } });
  return t;
};
const open = async (t) => { await t.page.locator(".todo-open").click(); await t.wait(250); };
const day = (t, key) => t.page.locator(`[data-day="${key}"]`).boundingBox();
/** A small round letter, and a word made of some. */
const letter = (x, y) => Array.from({ length: 14 }, (_, k) => [x + 5 * Math.cos(k / 2), y + 6 * Math.sin(k / 2)]);
const word = async (t, key, row, count = 3, from = 48) => { const b = await day(t, key); for (let i = 0; i < count; i++) await t.pen(letter(b.x + from + i * 15, b.y + row * 38 + 20)); };
/** What a day says, line by line: "0x text", "1 ink:3" */
const says = (t, key) => t.page.evaluate((k) => npp.todo.panel.cells.get(k).laid.map((e) => `${e.row}${e.done ? "x" : ""} ${e.text || ""}${e.ink ? `ink:${e.ink.length}` : ""}`), key);
const type = async (t, key, row, text) => { const b = await day(t, key); await t.page.mouse.click(b.x + 80, b.y + row * 38 + 20); await t.page.keyboard.type(text); };
const T31 = "2026-12-31", T1 = "2027-01-01", T2 = "2027-01-02", T4 = "2027-01-04";
const menuAt = async (t, key, row) => { const b = await day(t, key); await t.page.mouse.click(b.x + 60, b.y + row * 38 + 20, { button: "right" }); await t.wait(80); };

export async function todo_note_and_week_table() {
  const t = await start({ dark: true });
  const note = t.page.locator(".todo-note"), b = await note.boundingBox(), trash = await t.page.locator(".side button", { hasText: "Trash" }).boundingBox();
  assert.ok(b.x < 20 && b.y > 500 && trash.y >= b.y + b.height && trash.y + trash.height <= 800, "at the bottom left, above the trash"); assert.match(await note.textContent(), /To-Do.*Thu 31.*Nothing for today/);
  await open(t);
  assert.deepEqual((await t.page.locator(".todo-week h3").allTextContents()).slice(0, 3), ["This week28 Dec to 3 JanEarlier Weeks", "Next week4 to 10 Jan", "In 2 weeks11 to 17 Jan"]);
  assert.deepEqual((await t.page.locator(".todo-day-head").allTextContents()).slice(0, 8), ["Mon 28", "Tue 29", "Wed 30", "Thu 31", "Fri 1", "Sat 2", "Sun 3", "Mon 4"]); assert.equal(await t.page.locator(".todo-day-head.today").textContent(), "Thu 31");
  // The pen: letters of a word belong together, the next line is the next thing to do
  await word(t, T31, 0, 4); await t.wait(1500); await word(t, T31, 1, 3); assert.deepEqual(await says(t, T31), ["0 ink:4", "1 ink:3"]);
  // Typing: Enter goes on in the next line
  await t.click("Type"); await type(t, T2, 0, "CSSE2310 ch. 9"); await t.page.keyboard.press("Enter"); await t.page.keyboard.type("plan"); await t.page.keyboard.press("Enter"); await t.page.keyboard.press("Escape"); assert.deepEqual(await says(t, T2), ["0 CSSE2310 ch. 9", "1 plan"]);
  assert.equal(await t.page.locator(".todo-panel").count(), 1, "Escape only ends the typing");
  await type(t, T2, 1, " the week"); await t.click("Pen"); assert.deepEqual(await says(t, T2), ["0 CSSE2310 ch. 9", "1 plan the week"]);
  // Done, not done, undo, redo
  await t.page.locator(`[data-day="${T31}"] .todo-tick`).first().click(); assert.deepEqual(await says(t, T31), ["0x ink:4", "1 ink:3"]); await t.click("Undo"); assert.deepEqual(await says(t, T31), ["0 ink:4", "1 ink:3"]); await t.click("Redo"); assert.deepEqual(await says(t, T31), ["0x ink:4", "1 ink:3"]);
  await t.click("Close"); assert.match(await note.textContent(), /1 open, 2 later this week/); assert.equal(await note.locator(".todo-line canvas").count(), 1);
  // One can tick it off right there
  await note.getByRole("button", { name: "Done: handwriting" }).click(); assert.match(await note.textContent(), /All done today, 2 later/);
  // Everything is still there the next time
  await t.wait(200); await t.page.reload(); await t.page.waitForSelector(".todo-open"); await open(t); assert.deepEqual([await says(t, T31), await says(t, T2)], [["0x ink:4", "1x ink:3"], ["0 CSSE2310 ch. 9", "1 plan the week"]]);
  assert.equal(await t.page.evaluate((k) => npp.todo.data.days[k][0].ink[0].pts instanceof Float32Array, T31), true);
  await t.page.evaluate(() => nppBack()); assert.equal(await t.page.locator(".todo-panel").count(), 0); await done(t);
}

export async function todo_entries_move_repeat_and_go() {
  const t = await start(), pick = async (key, row, ...names) => { await menuAt(t, key, row); for (const n of names) await t.page.locator(".popover").last().getByRole("button", { name: n, exact: true }).click(); await t.wait(60); };
  await open(t); await t.click("Type"); await type(t, T31, 0, "sheet 3"); await t.page.keyboard.press("Enter"); await t.page.keyboard.type("Q3"); await t.page.keyboard.press("Enter"); await t.page.keyboard.type("tips"); await t.page.keyboard.press("Enter"); await t.click("Pen");
  await pick(T31, 1, "To Tomorrow"); assert.deepEqual([await says(t, T31), await says(t, T1)], [["0 sheet 3", "2 tips"], ["0 Q3"]]);
  await pick(T1, 0, "To Another Day...", "Sat 2"); assert.deepEqual([await says(t, T1), await says(t, T2)], [[], ["0 Q3"]]);
  await pick(T31, 2, "Every Week"); await t.wait(50); const nextThu = "2027-01-07"; assert.deepEqual([await says(t, T31), await says(t, nextThu)], [["0 sheet 3", "2 tips"], ["2 tips"]]);
  await t.page.locator(`[data-day="${nextThu}"] .todo-tick`).click(); assert.deepEqual([await says(t, T31), await says(t, nextThu), await says(t, "2027-01-14")], [["0 sheet 3", "2 tips"], ["2x tips"], ["2 tips"]], "each week on its own");
  await pick(nextThu, 2, "Delete Only Here"); assert.deepEqual([await says(t, nextThu), await says(t, "2027-01-14")], [[], ["2 tips"]]); await pick(T31, 2, "Delete in All Weeks"); assert.deepEqual([await says(t, T31), await says(t, "2027-01-14")], [["0 sheet 3"], []]);
  await t.page.getByRole("button", { name: "Something for Every Week" }).click(); await t.page.locator(".dialog input").fill("lecture"); await t.page.locator(".dialog select").selectOption("0"); await t.click("Add"); await t.wait(100); assert.deepEqual([await says(t, "2026-12-28"), await says(t, T4), await says(t, "2027-01-18")], [["0 lecture"], ["0 lecture"], ["0 lecture"]]);
  // Each line is something of its own, even if it is full; then an arrow offers to go on with the one above
  await t.wait(1500); await word(t, T1, 0, 6); await t.wait(200); await word(t, T1, 1, 2); assert.deepEqual(await says(t, T1), ["0 ink:6", "1 ink:2"]); assert.equal(await t.page.locator(".todo-join").count(), 0, "not while one writes"); await t.wait(1200); { const j = await t.page.locator(`[data-day="${T1}"] .todo-join`).boundingBox(); await t.pen(letter(j.x + 12, j.y + 15)); assert.deepEqual(await says(t, T1), ["0 ink:6", "1 ink:3"], "a line across it is ink"); await t.pen([[j.x + 15, j.y + 15]]); } assert.deepEqual([await says(t, T1), await t.page.locator(".todo-join").count()], [["0 ink:9"], 0]);
  // Two lines of writing as one thing, and back
  await word(t, T2, 1); await t.wait(1500); await word(t, T2, 2); await pick(T2, 2, "Part of the One Above"); assert.deepEqual(await says(t, T2), ["0 Q3", "1 ink:6"]); await pick(T2, 1, "Each Line on Its Own"); assert.deepEqual(await says(t, T2), ["0 Q3", "1 ink:3", "2 ink:3"]);
  // Scribbling and the eraser
  const b = await day(t, T2), zig = (x0, x1, y) => Array.from({ length: 40 }, (_, i) => [x0 + ((x1 - x0) * i) / 39, y + (i % 4 < 2 ? -9 : 9)]); await t.pen(zig(b.x + 38, b.x + 92, b.y + 58)); assert.deepEqual(await says(t, T2), ["0 Q3", "2 ink:3"]);
  await t.click("Eraser"); await t.pen(line(b.x + 40, b.y + 96, b.x + 60, b.y + 96)); assert.deepEqual(await says(t, T2), ["0 Q3", "2 ink:1"]); await t.pen(line(b.x + 38, b.y + 20, b.x + 60, b.y + 20)); assert.deepEqual(await says(t, T2), ["2 ink:1"]);
  await t.page.keyboard.press("Control+z"); assert.deepEqual(await says(t, T2), ["0 Q3", "2 ink:1"]); await done(t);
}

export async function todo_what_is_left_over() {
  const t = await start(); await open(t); await t.click("Type"); await type(t, T31, 0, "sheet 3"); await t.page.keyboard.press("Enter"); await t.page.keyboard.press("Escape"); await t.click("Close");
  // Two days later, after the tablet was asleep
  const wake = (days) => t.page.evaluate((n) => { window.later += n * 864e5; document.dispatchEvent(new Event("visibilitychange")); }, days);
  await wake(2); assert.match(await t.page.locator(".todo-note").textContent(), /Sat 2.*Nothing for today, 1 left over/); await open(t); assert.equal(await t.page.locator(".todo-day-head.today").textContent(), "Sat 2");
  await t.click("Move to Today"); await t.click("Always, by Itself"); assert.deepEqual([await says(t, T31), await says(t, T2)], [[], ["0 sheet 3"]]); await t.click("Close");
  await wake(1); assert.match(await t.page.locator(".todo-note").textContent(), /Sun 3.*1 open/); await open(t); assert.deepEqual([await says(t, T2), await says(t, "2027-01-03")], [[], ["0 sheet 3"]]);
  // A new week begins, earlier ones can still be seen
  await t.click("Close"); await wake(1); await open(t); assert.equal(await t.page.locator(".todo-week h3 span").first().textContent(), "4 to 10 Jan"); await t.click("Earlier Weeks"); assert.match(await t.page.locator(".todo-week h3").first().textContent(), /^Last week28 Dec to 3 Jan/); await t.click("Today"); assert.match(await t.page.locator(".todo-week h3").first().textContent(), /^This week/);
  // Weeks go on as one scrolls
  const count = () => t.page.locator(".todo-week").count(), was = await count(); await t.page.locator(".todo-weeks").evaluate((e) => { e.scrollTop = e.scrollHeight; }); await t.wait(200); assert.ok((await count()) > was);
  // Writing into a day that is over tells about it, but nothing moves below the pen
  await t.click("Pen"); for (const [width, height] of [[1280, 800], [800, 1280], [1024, 700]]) { await t.page.setViewportSize({ width, height }); await t.wait(250); const key = "2027-01-04", place = () => t.page.evaluate((k) => { const b = document.querySelector(`[data-day="${k}"]`).getBoundingClientRect(); return [b.x, b.y, b.width]; }, key); await wake(width === 1280 ? 1 : 0); await t.click("Today"); await t.wait(500); const was = await place(); await word(t, key, width === 1280 ? 0 : width === 800 ? 1 : 2, 2); await t.wait(100); assert.deepEqual([await place(), (await says(t, key)).length], [was, width === 1280 ? 1 : width === 800 ? 2 : 3], `${width}`); }
  assert.equal(await t.page.locator(".todo-old").textContent(), "3 left overMove to Today"); await done(t);
}

export async function todo_with_fingers_and_upright() {
  const t = await start({ width: 834, height: 1112 }); await open(t); let b = await day(t, T31); assert.ok(b.width > 600, "a day is a wide row, with room to write");
  await word(t, T31, 0, 5, 200); await t.wait(700);
  // Now that there is a pen, a finger scrolls, types on an empty line, and shows what one can do
  const top = () => t.page.locator(".todo-weeks").evaluate((e) => e.scrollTop); b = await day(t, T31); await t.finger([[b.x + 300, b.y + 60], [b.x + 300, b.y - 20], [b.x + 300, b.y - 120], [b.x + 300, b.y - 200]]); await t.wait(500); assert.ok((await top()) > 150, `${await top()}`); assert.deepEqual(await says(t, T31), ["0 ink:5"]);
  await t.click("Today"); await t.wait(700); assert.equal(await top(), 0); b = await day(t, T31); await t.finger([[b.x + 300, b.y + 58]]); await t.wait(100); await t.page.keyboard.type("by finger"); await t.page.keyboard.press("Enter"); await t.page.keyboard.press("Escape"); assert.deepEqual(await says(t, T31), ["0 ink:5", "1 by finger"]);
  await t.finger([[b.x + 260, b.y + 20]]); await t.wait(100); await t.page.locator(".popover").getByRole("button", { name: "To Next Week" }).click(); assert.deepEqual([await says(t, T31), await says(t, "2027-01-07")], [["1 by finger"], ["0 ink:5"]]);
  // Written on a wide row, it fits into a narrow column after the tablet was turned
  await t.page.setViewportSize({ width: 1280, height: 800 }); await t.wait(400); const [scale, width] = await t.page.evaluate(() => { const c = npp.todo.panel.cells.get("2027-01-07"); return [c.laid[0].scale, c.body.clientWidth]; }); assert.ok(scale < 0.8 && width < 200, `${scale} ${width}`);
  // The keyboard of the tablet takes the lower half: the line one types in stays visible
  await t.page.setViewportSize({ width: 800, height: 1280 }); await t.wait(400); const low = await day(t, "2027-01-08"); await t.page.mouse.click(low.x + 200, low.y + 20); await t.page.setViewportSize({ width: 800, height: 640 }); await t.wait(400); { const f = await t.page.locator(".todo-type").boundingBox(); assert.ok(f && f.y > 60 && f.y + f.height < 640, JSON.stringify(f)); } await t.page.keyboard.press("Escape"); await t.page.setViewportSize({ width: 1280, height: 800 }); await t.wait(400); await t.click("Today"); await t.wait(400);
  // A tap on the name of a day gives it more room
  const wide = async () => (await day(t, T31)).width, was = await wide(); await t.page.locator(".todo-day-head.today").click(); assert.ok((await wide()) > was * 1.9); await t.page.locator(".todo-day-head.today").click(); assert.ok(Math.abs((await wide()) - was) < 2);
  await done(t);
}

export async function todo_is_in_the_backup() {
  const t = await start(); await open(t); await word(t, T31, 0, 2); await t.click("Type"); await type(t, T1, 0, "typed"); await t.page.keyboard.press("Enter"); await t.click("Close");
  // A pin and a box are in it as well
  await t.click("New Whiteboard"); await t.wait(300); await t.pen(letter(400, 300)); await t.page.evaluate(() => { const w = npp.workspace; w.pins.add(w.doc.items); w.flow.box("formula"); w.app.cards.ask(w.doc.items, w.doc); w.app.cards.answer(w.doc.items); }); await t.wait(200); await t.click("Back"); await t.wait(300);
  const save = async () => { const [d] = await Promise.all([t.page.waitForEvent("download"), t.page.evaluate(() => npp.backup())]); return d.path(); }, path = await save();
  const other = await start(); await open(other); await other.click("Type"); await type(other, T31, 0, "mine"); await other.page.keyboard.press("Enter"); await other.click("Close");
  for (let i = 0; i < 2; i++) { await other.choose(() => other.click("Import"), { name: "backup.zip", mimeType: "application/zip", buffer: (await import("node:fs")).readFileSync(path) }); await other.wait(600); }
  assert.match(await other.page.locator(".todo-note").textContent(), /2 open, 1 later this week/); await open(other); assert.deepEqual([await says(other, T31), await says(other, T1)], [["0 mine", "1 ink:2"], ["0 typed"]], "both lists, nothing twice");
  assert.deepEqual(await other.page.evaluate(() => [npp.workspace.pins.list.length, npp.cards.all.length, npp.cards.all[0].ask.items[0].pts instanceof Float32Array]), [1, 1, true]); await other.click("Close"); await other.page.locator(".card").first().click(); await other.wait(400); assert.equal(await other.page.locator(".window.pin").count(), 1); assert.deepEqual((await other.state()).items.map((i) => i.t).sort(), ["box", "pen"]); await other.click("Back"); await other.wait(300); await open(other);
  // Emptying the trash looks through everything that is stored
  await other.click("Close"); await other.page.evaluate(async () => { const doc = await npp.library.docs[0]; await npp.create("board", ""); }); await other.wait(300); await other.click("Back"); await other.wait(300);
  await other.page.evaluate(async () => { const { library } = npp; library.chosen = new Set(library.docs.map((d) => d.id)); await library.change({ deleted: 1000 }); await library.refresh(); }); await other.wait(300); await other.page.reload(); await other.page.waitForSelector(".todo-open"); assert.match(await other.page.locator(".todo-note").textContent(), /2 open/);
  await done(other); await done(t);
}
