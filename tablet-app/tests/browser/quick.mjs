// Tapping twice on an empty place: the menu there, what it inserts, and the pen wheel.
import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const start = async (kind = "New Whiteboard", options) => { const t = await launch(options); await t.click(kind); await t.wait(400); return t; };
const dot = (t, x, y) => t.pen([[x, y], [x + 1, y]]);
const twice = async (t, x, y) => { await dot(t, x, y); await t.wait(70); await dot(t, x + 2, y + 1); await t.wait(150); };
const menuThere = (t) => t.page.locator(".quick-grid").count();
const tile = (t, name) => t.page.locator(".quick-tile", { hasText: new RegExp(`^${name}$`) }).click();
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const middleOf = (i) => [i.x + i.w / 2, i.y + (i.h || 0) / 2];

export async function two_dots_open_the_menu_but_writing_stays() {
  const t = await start();
  await twice(t, 600, 400);
  assert.equal(await menuThere(t), 1); let s = await t.state(); assert.deepEqual([s.items.length, s.undo], [0, 0], "no dot stays, and there is nothing to undo");
  assert.deepEqual(await t.page.locator(".quick-tile").allTextContents(), ["Photo", "Camera", "File", "Paste", "Pen", "More"]);
  await t.page.evaluate(() => nppBack()); assert.equal(await menuThere(t), 0);
  // The two dots of an umlaut, a colon, and slow dots are writing
  await t.pen(line(300, 300, 330, 320)); await dot(t, 306, 284); await t.wait(80); await dot(t, 318, 284); await t.wait(150);
  assert.equal(await menuThere(t), 0); assert.equal((await t.state()).items.length, 3);
  await dot(t, 700, 500); await t.wait(700); await dot(t, 700, 501); await t.wait(100); await dot(t, 800, 600); await t.wait(80); await dot(t, 840, 600); await t.wait(150);
  assert.equal(await menuThere(t), 0); assert.equal((await t.state()).items.length, 7);
  // The first dot goes away again without taking a step of the history with it
  await twice(t, 900, 300); s = await t.state(); assert.deepEqual([await menuThere(t), s.items.length, s.undo], [1, 7, 7]);
  await t.page.evaluate(() => nppBack());
  // With a finger as well, now that there is a pen; next to it nothing moves
  await t.wait(600); // before that, a touch is the palm of the hand that writes
  const view = JSON.stringify((await t.state()).view); await t.finger([[620, 420]]); await t.wait(90); await t.finger([[622, 421]]); await t.wait(200);
  assert.equal(await menuThere(t), 1); assert.equal(JSON.stringify((await t.state()).view), view); await t.page.evaluate(() => nppBack());
  // Without the menu, two taps show everything, and dots are dots
  await t.page.evaluate(() => { npp.settings.quick = false; }); await twice(t, 600, 640); assert.equal(await menuThere(t), 0); assert.equal((await t.state()).items.length, 9);
  await t.wait(600); await t.finger([[620, 420]]); await t.wait(90); await t.finger([[622, 421]]); await t.wait(500); assert.notEqual(JSON.stringify((await t.state()).view), view);
  await done(t);
}

export async function small_round_letters_are_no_taps() {
  const t = await start(), o = (x, y, r) => t.pen(Array.from({ length: 10 }, (_, k) => [x + r * Math.cos(k / 1.43), y + r * Math.sin(k / 1.43)]));
  for (const [i, r] of [7, 5, 4.2].entries()) { await o(400, 250 + i * 90, r); await o(400 + r * 2.4, 250 + i * 90, r); await o(400 + r * 4.8, 250 + i * 90, r); }
  await t.wait(200); assert.equal(await menuThere(t), 0); assert.equal((await t.state()).items.length, 9); await done(t);
}

export async function things_land_where_one_tapped() {
  const t = await start("New Whiteboard", { dark: true });
  await t.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const here = (x, y) => t.page.evaluate(([px, py]) => { const { editor } = npp.workspace, b = editor.host.getBoundingClientRect(); return editor.toWorld(px - b.left, py - b.top); }, [x, y]);
  const last = async () => (await t.state()).items.at(-1), close = (a, b, by = 3) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < by, `${a} is not ${b}`);
  let want = await here(420, 330); await twice(t, 420, 330); await t.choose(() => tile(t, "Photo"), { name: "a.png", mimeType: "image/png", buffer: PIXEL }); await t.wait(400);
  assert.equal((await last()).t, "image"); close(middleOf(await last()), want, 5);
  // Text from another app
  await t.page.evaluate(() => navigator.clipboard.writeText("Kirchhoff: the sum of all currents is zero")); await t.click("Pen"); want = await here(900, 560); await twice(t, 900, 560); await tile(t, "Paste"); await t.wait(400);
  assert.equal((await last()).text, "Kirchhoff: the sum of all currents is zero"); close(middleOf(await last()), want, 5);
  // What was copied here comes first, once and again
  await t.click("Pen"); await t.pen(line(200, 600, 260, 640)); await t.click("Lasso Select"); await t.pen([[180, 580], [300, 580], [300, 660], [180, 660], [180, 580]]); await t.wait(200); await t.page.locator(".selection").getByRole("button", { name: "Copy" }).click();
  await t.click("Pen"); want = await here(1000, 250); await twice(t, 1000, 250); await tile(t, "Paste"); await t.wait(400); const copy = await last(); assert.equal(copy.t, "pen"); close([(copy.pts[0] + copy.pts.at(-3)) / 2, (copy.pts[1] + copy.pts.at(-2)) / 2], want, 5);
  // A file that is no picture is named, a PDF asks what to take
  await t.click("Pen"); await twice(t, 640, 200); await t.choose(() => tile(t, "File"), { name: "notes.docx", mimeType: "application/msword", buffer: Buffer.from("x") }); await t.page.waitForSelector(".toast:has-text('notes.docx')");
  // One can write below a message
  { const b = await t.page.locator(".toast").boundingBox(), n = (await t.state()).items.length; await t.page.evaluate(() => npp.workspace.editor.setTool("pen")); await t.pen(line(b.x + 30, b.y + 10, b.x + 90, b.y + 30)); assert.equal((await t.state()).items.length, n + 1); }
  // Everything under More does something
  for (const name of ["Eraser", "Lasso", "Shape", "Cover", "Make Room", "Circuit"]) { await t.page.evaluate(() => npp.workspace.editor.setTool("pen")); await twice(t, 640, 200); await tile(t, "More"); await tile(t, name); }
  assert.equal((await t.state()).tool, "wire");
  for (const name of ["Formula", "Table", "Graph", "My Elements", "From Library", "To-Do"]) { await t.page.evaluate(() => npp.workspace.editor.setTool("pen")); await twice(t, 640, 200); await tile(t, "More"); await tile(t, name); await t.wait(250); assert.ok(await t.page.locator(".cover").count(), name); while (await t.page.locator(".cover").count()) await t.page.evaluate(() => nppBack()); }
  await t.page.evaluate(() => npp.workspace.editor.setTool("pen")); await twice(t, 640, 200); await tile(t, "More"); await tile(t, "Text"); await t.page.keyboard.type("typed here"); await t.click("Pen"); assert.equal((await last()).text, "typed here");
  await twice(t, 640, 640); await tile(t, "More"); await tile(t, "Undo"); assert.notEqual((await last()).text, "typed here"); await twice(t, 640, 640); await tile(t, "More"); await tile(t, "Redo"); assert.equal((await last()).text, "typed here");
  await twice(t, 640, 640); await tile(t, "More"); await tile(t, "Whole Board"); await t.wait(400);
  await done(t);
}

export async function menu_on_a_page() {
  const t = await start("New Notebook");
  const [x, y] = await t.at(300, 220); await twice(t, x, y); assert.equal(await menuThere(t), 1);
  await t.choose(() => tile(t, "Photo"), { name: "a.png", mimeType: "image/png", buffer: PIXEL }); await t.wait(400);
  const s = await t.state(), [cx, cy] = middleOf(s.items[0]); assert.equal(s.items[0].p, s.pages[0].id); assert.ok(Math.hypot(cx - 300, cy - 220) < 5, `${cx} ${cy}`);
  await done(t);
}

export async function pen_wheel() {
  const t = await start();
  const set = () => t.page.evaluate(() => { const { pen, marker, tool } = npp.settings; return { pen, marker, tool }; }), field = (name) => t.page.locator(".wheel").getByRole("button", { name, exact: true }), there = () => t.page.locator(".wheel").count();
  await twice(t, 640, 420); await tile(t, "Pen"); await t.wait(200); assert.equal(await there(), 1);
  const names = await t.page.locator(".wheel [role=button]").evaluateAll((list) => list.map((e) => e.getAttribute("aria-label")));
  assert.deepEqual(names, ["Color 1", "Color 2", "Color 3", "Color 4", "Color 5", "Color 6", "Thin", "Medium", "Thick", "Opacity 100 %", "Clean Shapes", "Pen Options", "Fountain Pen", "Highlighter", "Pencil Pen", "Close Pen Wheel"]);
  await field("Color 3").click(); await field("Thick").click(); let s = await set(); assert.deepEqual([s.pen.c, s.pen.w], ["#d62828", 3.5]); assert.equal(await field("Color 3").getAttribute("aria-pressed"), "true");
  // It stays while one writes
  await t.pen(line(200, 300, 300, 330)); assert.equal((await t.state()).items[0].c, "#d62828"); assert.equal(await there(), 1);
  await field("Highlighter").click(); await field("Color 2").click(); await field("Thin").click(); await field("Straight").click(); s = await set(); assert.deepEqual([s.tool, s.marker.c, s.marker.w, s.marker.straight], ["marker", "#a5f28f", 8, true]);
  await t.pen(line(200, 380, 300, 384)); assert.equal((await t.state()).items[1].t, "marker");
  await field("Pencil Pen").click(); await field("Opacity 100 %").click(); s = await set(); assert.deepEqual([s.tool, s.pen.k, s.pen.o, s.pen.c], ["pen", "pencil", 0.6, "#d62828"]); await field("Fountain Pen").click(); assert.equal((await set()).pen.k, "fountain");
  // Holding a color changes it for good, holding a pen puts another one there
  const box = async (name) => { const b = await field(name).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [cx, cy] = await box("Color 6"); await t.page.mouse.move(cx, cy); await t.page.mouse.down(); await t.wait(550); await t.page.mouse.up(); await t.page.locator(".popover button").nth(6).click(); await t.wait(100);
  const other = (await set()).pen.c; assert.notEqual(other, "#d62828"); assert.equal(await field("Color 6").getAttribute("aria-pressed"), "true"); assert.equal(await t.page.evaluate(() => npp.settings.wheel.pen[5]), other);
  const [px, py] = await box("Pencil Pen"); await t.page.mouse.move(px, py); await t.page.mouse.down(); await t.wait(550); await t.page.mouse.up(); await t.page.locator(".popover").getByRole("button", { name: "Brush" }).click(); await t.wait(100); assert.equal((await set()).pen.k, "brush"); assert.equal(await field("Brush Pen").count(), 1);
  await field("Pen Options").click(); assert.equal(await t.page.locator(".popover .slider").count() > 2, true); await t.page.evaluate(() => nppBack());
  // The middle moves it, never out of sight, and closes it
  const [mx, my] = await box("Close Pen Wheel"), at = async () => { const b = await t.page.locator(".wheel").boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const was = await at(); await t.pen([[mx, my], [mx - 100, my - 20], [mx - 200, my - 60]]); const now = await at(); assert.ok(Math.hypot(now[0] - was[0] + 200, now[1] - was[1] + 60) < 4, `${was} ${now}`); assert.equal(await there(), 1);
  await t.pen([now, [600, 400], [10, 10]]); const b = await t.page.locator(".wheel").boundingBox(); assert.ok(b.x >= 0 && b.y >= 0, JSON.stringify(b));
  const items = (await t.state()).items.length; await t.pen([await at()]); assert.equal(await there(), 0); assert.equal((await t.state()).items.length, items, "no ink from using the wheel");
  // Back closes it as well, and it does not stay behind when one leaves
  await twice(t, 640, 420); await tile(t, "Pen"); await t.page.evaluate(() => nppBack()); assert.deepEqual([await there(), await t.page.locator(".workspace:visible").count()], [0, 1]);
  await twice(t, 640, 420); await tile(t, "Pen"); await t.click("Back"); await t.wait(500); assert.equal(await there(), 0);
  await done(t);
}

export async function android_ink_keeps_off_the_wheel() {
  const t = await start("New Whiteboard", { shell: () => { window.told = []; window.NppShell = { penStyle: (s) => window.told.push(JSON.parse(s)), penDone: () => window.told.push("done"), penStop: () => window.told.push("stop"), takeIncoming: () => "[]", setLight() {}, readClipboard: (id) => setTimeout(() => window.nppReply(id, true, JSON.stringify({ text: "from Android", at: Date.now() }))) }; } });
  await twice(t, 640, 420); assert.equal(await t.page.evaluate(() => window.told.filter((x) => x.on !== undefined).at(-1).on), false, "nothing is drawn below a menu"); await tile(t, "Pen"); await t.wait(200);
  const b = await t.page.locator(".wheel").boundingBox(), style = await t.page.evaluate(() => window.told.filter((x) => x.on !== undefined).at(-1));
  assert.ok(style.on && style.holes.some(([l, u, r, d]) => l <= b.x + 1 && u <= b.y + 1 && r >= b.x + b.width - 1 && d >= b.y + b.height - 1), JSON.stringify([b, style.holes]));
  // Beside the round wheel but in its square, the page draws the line itself
  const native = async (x, y) => { await t.mouse("mousePressed", x, y); await t.mouse("mouseMoved", x + 3, y + 3); const on = await t.page.evaluate(() => npp.workspace.editor.action?.native); await t.mouse("mouseReleased", x + 3, y + 3); return on; };
  assert.equal(await native(b.x + 12, b.y + 12), false); assert.equal(await native(b.x - 60, b.y + 60), true);
  // While one writes large, Android draws in the strip, as wide as it is there; afterwards on the page again
  const last = () => t.page.evaluate(() => window.told.filter((x) => x.on).at(-1)), page = await last(); await t.page.evaluate(() => { npp.workspace.toggleZoom(); }); await t.wait(400); const z = await t.page.locator(".zoom-host").boundingBox(), strip = await last(); assert.deepEqual(strip.region, [z.x, z.y, z.x + z.width, z.y + z.height].map(Math.round)); assert.ok(strip.width > page.width * 2, `${strip.width} ${page.width}`); assert.equal(await native(300, 300), false);
  await t.page.evaluate(() => { npp.workspace.toggleZoom(); }); await t.wait(300); assert.deepEqual((await last()).region, page.region); assert.equal(await native(300, 320), true);
  await twice(t, 200, 640); await tile(t, "Paste"); await t.wait(300); assert.equal((await t.state()).items.at(-1).text, "from Android");
  await done(t);
}
