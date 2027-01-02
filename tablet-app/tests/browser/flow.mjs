// What helps while taking notes: next line, boxes, gaps and recordings, pins, and the strip to write large in.
import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const start = async (kind = "New Whiteboard", options = {}) => { const t = await launch({ dark: true, ...options }); await t.click(kind); await t.wait(400); return t; };
const letter = (x, y, r = 6) => Array.from({ length: 13 }, (_, k) => [x + r * Math.cos(k / 1.9), y + r * 1.2 * Math.sin(k / 1.9)]);
const word = async (t, x, y, n = 4, r = 6) => { for (let i = 0; i < n; i++) await t.pen(letter(x + i * r * 2.8, y, r)); };
const help = async (t, name) => { await t.click("Note Helpers"); await t.page.locator(".quick-tile", { hasText: new RegExp(`^${name}$`) }).click(); await t.wait(330); };
const items = async (t, kind) => (await t.state()).items.filter((i) => i.t === kind);
/** Where a point of the page is on the screen. */
const on = (t, item, dx = 0, dy = 0) => t.page.evaluate(([i, x, y]) => { const { editor: e } = npp.workspace, o = e.doc.origin(i.p), b = e.host.getBoundingClientRect(), [sx, sy] = e.toScreen(i.x + o.x + x, i.y + o.y + y); return [sx + b.left, sy + b.top]; }, [{ x: item.x, y: item.y, p: item.p }, dx, dy]);

export async function next_line_copies_the_last_one() {
  const t = await start(); await help(t, "Next Line"); await t.page.waitForSelector(".toast:has-text('Write a line first')"); await word(t, 300, 250, 5); await help(t, "Next Line"); let s = await t.state(); assert.equal(s.items.length, 10); assert.ok(s.items[5].pts[1] > s.items[0].pts[1] + 15); assert.equal(s.tool, "pen");
  await help(t, "Next Line"); assert.equal((await t.state()).items.length, 15, "again and again"); await t.click("Undo"); await t.click("Undo"); assert.equal((await t.state()).items.length, 5, "each time one step to undo");
  // A chosen part
  await t.click("Lasso Select"); await t.pen([[285, 230], [325, 230], [325, 270], [285, 270], [285, 230]]); assert.equal((await t.state()).selected.length, 2); await help(t, "Next Line"); s = await t.state(); assert.deepEqual([s.items.length, s.selected.length, s.tool], [7, 0, "pen"]); await done(t);
}

export async function boxes_grow_and_can_be_listed() {
  const t = await start(); await word(t, 200, 200, 4); await help(t, "Formula"); let [box] = await items(t, "box"); assert.deepEqual([box.k, box.n, box.h], ["formula", "Formula", 92]);
  await word(t, ...(await on(t, box, 40, 40)), 3); assert.equal((await items(t, "box"))[0].h, 92); await word(t, ...(await on(t, box, 40, 78)), 3); assert.ok((await items(t, "box"))[0].h > 112, "a free line is left");
  // The eraser takes writing, never the box; a line across its edge does not count for it either
  await t.click("Eraser"); await t.pen(line(...(await on(t, box, 30, 78)), ...(await on(t, box, 90, 78)), 12)); await t.pen(line(...(await on(t, box, 200, -10)), ...(await on(t, box, 200, 110)), 12)); assert.deepEqual([(await items(t, "box")).length, (await items(t, "pen")).length], [1, 7]);
  // Around what is selected
  await t.click("Lasso Select"); await t.pen([[180, 180], [290, 180], [290, 222], [180, 222], [180, 180]]); await t.page.locator(".selection").getByRole("button", { name: "Box" }).click(); await t.page.locator(".popover").getByRole("button", { name: "Definition" }).click(); await t.wait(100); assert.deepEqual((await items(t, "box")).map((b) => b.k).sort(), ["definition", "formula"]);
  // An own kind stays in the list
  await help(t, "Other Box"); await t.page.locator(".popover").getByRole("button", { name: "New Kind..." }).click(); await t.page.keyboard.type("Theorem"); await t.page.keyboard.press("Enter"); await t.page.locator(".popover button").nth(6).click(); await t.wait(200); assert.equal((await items(t, "box")).at(-1).n, "Theorem"); assert.equal(await t.page.evaluate(() => npp.settings.boxKinds.length), 1);
  // All of them, or one kind; a tap leads there
  await help(t, "All Boxes"); assert.equal(await t.page.locator(".box-card").count(), 3); await t.page.locator(".window").getByRole("button", { name: /^Formula 1/ }).click(); assert.equal(await t.page.locator(".box-card").count(), 1); await t.page.locator(".box-card").click(); await t.wait(500); await t.click("Close Boxes");
  // A tap with a finger on the name: another kind, or without the box
  await t.wait(600); [box] = (await items(t, "box")).filter((b) => b.k === "formula"); await t.finger([await on(t, box, 26, 12)]); await t.wait(100); await t.page.locator(".popover").getByRole("menuitemcheckbox", { name: "Exam", exact: true }).click(); assert.equal((await items(t, "box")).find((b) => b.id === box.id).k, "exam");
  const before = (await items(t, "pen")).length; await t.wait(400); await t.finger([await on(t, box, 26, 12)]); await t.wait(100); await t.page.locator(".popover").getByRole("button", { name: "Remove Only the Box" }).click(); assert.deepEqual([(await items(t, "box")).length, (await items(t, "pen")).length], [2, before]); await done(t);
}

export async function what_one_missed_can_be_heard() {
  const t = await start("New Notebook"); const [x, y] = await t.at(80, 120); await word(t, x, y, 3); await help(t, "Record"); await t.page.waitForSelector(".recbar:not([hidden])"); await t.wait(1300); await t.click("Missed It"); await t.wait(300);
  const [gap] = await items(t, "box"); assert.deepEqual([gap.k, gap.n, gap.a.length, gap.a[1], /^\d:\d\d$/.test(gap.when)], ["gap", "Missed", 2, 0, true]); assert.match(await t.page.locator(".recbar").textContent(), /1 gap/); await t.click("Stop recording"); await t.page.waitForSelector(".toast:has-text('Recording saved')"); assert.equal(await t.page.locator(".recbar:visible").count(), 0);
  // The pen taps it: the sound of that moment; then it is filled in
  const n = (await t.state()).items.length; await t.pen([await on(t, gap, 60, 18)]); await t.page.waitForSelector(".player"); assert.equal((await t.state()).items.length, n, "no dot"); await t.page.locator(".player").getByRole("button", { name: "Filled In" }).click(); assert.equal((await items(t, "box")).length, 0); assert.equal(await t.page.locator(".player").count(), 0);
  // Without a recording it tells the time of day, and several can be visited one after the other
  await help(t, "Missed It"); await word(t, x, y + 260, 2); await help(t, "Missed It"); const gaps = await items(t, "box"); assert.equal(gaps.length, 2); assert.equal(gaps[0].a, undefined); await t.wait(600); await t.finger([await on(t, gaps[1], 60, 18)]); await t.wait(100); await t.page.locator(".popover").getByRole("button", { name: "Next Gap" }).click(); await t.wait(500); await done(t);
}

export async function pins_stay_above_every_note() {
  const t = await start(); await word(t, 300, 260, 4); await t.click("Lasso Select"); await t.pen([[280, 240], [370, 240], [370, 285], [280, 285], [280, 240]]); await t.page.locator(".selection").getByRole("button", { name: "Pin" }).click(); await t.wait(200); const pins = t.page.locator(".window.pin"); assert.equal(await pins.count(), 1); assert.equal((await t.state()).items.length, 4, "a copy");
  const seen = () => pins.locator("canvas").evaluate((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 140) n++; return n; }); assert.ok((await seen()) > 60, "one sees it");
  await t.click("Back"); await t.wait(400); await t.click("New"); await t.click("Notebook"); await t.wait(500); assert.equal(await pins.count(), 1, "in another note as well"); { const b = await pins.boundingBox(), bar = await t.page.locator(".toolbar").boundingBox(); assert.ok(b.x > 800 && b.y >= bar.y + bar.height && b.x + b.width <= 1280, JSON.stringify(b)); } assert.ok((await seen()) > 60);
  // Put onto this page, then a tap goes to where it is from
  await pins.locator("canvas").click({ button: "right" }); await t.page.locator(".popover").getByRole("button", { name: "Put on the Page" }).click(); await t.wait(200); assert.equal((await t.state()).items.length, 4); await pins.locator("canvas").click(); await t.wait(900); assert.equal(await t.page.evaluate(() => npp.workspace.doc.isBoard), true);
  await t.page.evaluate(() => npp.saveAll()); await t.page.reload(); await t.wait(500); await t.page.locator(".card").first().click(); await t.wait(500); assert.equal(await pins.count(), 1, "after starting again"); assert.ok((await pins.boundingBox()).x > 800); await t.click("Close Pin"); await t.wait(200); await t.page.reload(); await t.wait(500); await t.page.locator(".card").first().click(); await t.wait(400); assert.equal(await pins.count(), 0); await done(t);
}

export async function writing_large_lands_small_on_the_page() {
  const t = await start("New Notebook"); await help(t, "Zoom Writing"); const z = await t.page.locator(".zoom-host").boundingBox(), scale = () => t.page.evaluate(() => [npp.workspace.zoom.scale, npp.workspace.editor.view.scale]), [zs, ms] = await scale(); assert.ok(zs > ms * 1.8, `${zs} ${ms}`);
  const shown = () => t.page.evaluate(() => npp.workspace.zoom.shown), was = await shown(), ruled = await t.page.evaluate(() => { const { zoom, doc } = npp.workspace; return (zoom.line - doc.origin(doc.pages[0].id).y) % 24; }); assert.ok(Math.abs(ruled) < 0.01, "on a ruled line");
  await word(t, z.x + 150, z.y + z.height * 0.5, 4, 26); let s = await t.state(); assert.equal(s.items.length, 4); const wide = Math.max(...s.items[0].pts.filter((_, i) => i % 3 === 0)) - Math.min(...s.items[0].pts.filter((_, i) => i % 3 === 0)); assert.ok(Math.abs(wide - 52 / zs) < 1.5, `${wide} ${52 / zs}`); await t.wait(700); assert.equal((await shown()).x, was.x, "it waits");
  // In the shaded part it moves on by itself, and one can go on at once
  await word(t, z.x + z.width * 0.86, z.y + z.height * 0.5, 2, 26); await t.wait(900); const next = await shown(); assert.ok(next.x > was.x + was.w * 0.5, `${next.x} ${was.x}`); await word(t, z.x + 200, z.y + z.height * 0.5, 2, 26); assert.equal((await t.state()).items.length, 8);
  // New line: below, at the left again; undo and the tools of the note work
  await t.click("New Line"); await t.wait(350); const line2 = await shown(); assert.ok(line2.y > next.y + 20 && Math.abs(line2.x - was.x) < 3, JSON.stringify([line2, was])); await t.click("Eraser"); assert.equal(await t.page.evaluate(() => npp.workspace.zoom.editor.tool), "eraser"); await t.click("Pen"); await t.click("Undo"); assert.equal((await t.state()).items.length, 7);
  // Undone was a letter of the line before: the strip goes back there, and whoever goes on at once is not pulled back
  await t.wait(350); assert.ok(Math.abs((await shown()).y - was.y) < 1, "the strip is at the line that changed"); await t.click("New Line"); await t.wait(300); assert.ok(Math.abs((await shown()).y - line2.y) < 1); await t.click("Undo"); await t.click("New Line"); await t.wait(500); assert.ok(Math.abs((await shown()).y - line2.y) < 1, "it stays where one went");
  // The page keeps the frame in view, a tap moves it, and at the end of the page it goes to the next
  for (let i = 0; i < 34; i++) await t.page.evaluate(() => npp.workspace.zoom.newLine(false)); await t.wait(500); const [page, frame] = await t.page.evaluate(() => { const { zoom, doc, stage } = npp.workspace, f = zoom.frame.getBoundingClientRect(); return [doc.pages.indexOf(zoom.page), [f.top, f.bottom, zoom.root.getBoundingClientRect().top]]; }); assert.equal(page, 1); assert.ok(frame[0] > 40 && frame[1] < frame[2] + 4, String(frame));
  await t.wait(600); const before = await shown(); await t.finger([[700, 300]]); await t.wait(500); assert.notEqual(JSON.stringify(await shown()), JSON.stringify(before)); const h0 = (await t.page.locator(".zoom-strip").boundingBox()).height; const g = await t.page.locator(".zoom-pull").boundingBox(); await t.pen([[640, g.y + 11], [640, g.y - 30], [640, g.y - 60]]); assert.ok((await t.page.locator(".zoom-strip").boundingBox()).height > h0 + 50);
  await t.click("Close Zoom Writing"); assert.equal(await t.page.locator(".zoom-strip, .zoom-frame").count(), 0); await word(t, 500, 400, 1); assert.equal((await t.state()).items.length, 7); await done(t);
}

export async function boxes_are_in_saved_pdfs() {
  const t = await start("New Notebook"); const [x, y] = await t.at(80, 120); await word(t, x, y, 3); await help(t, "Example"); const [d] = await Promise.all([t.page.waitForEvent("download"), t.page.evaluate(() => npp.workspace.exportPdf("save"))]); const { execFileSync } = await import("node:child_process"), text = execFileSync("python3", ["-c", "import pymupdf,sys\nd=pymupdf.open(sys.argv[1]); c=[tuple(round(v*255) for v in (g.get(k) or ())) for g in d[0].get_drawings() for k in ('color','fill')]; print(d[0].get_text(), c.count((124,58,237)))", await d.path()]).toString(); assert.match(text, /Example[\s\S]*[2-9]/, "its name, its edge and the strong line at the left"); await done(t);
}
