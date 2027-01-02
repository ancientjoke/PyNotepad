import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const start = async (kind = "New Notebook", options) => { const t = await launch(options); await t.click(kind); await t.wait(400); return t; };

export async function favorite_pens_and_chosen_tools() {
  const t = await start();
  await t.click("Saved Pens");
  await t.click("Always Show at the Side");
  const [x, y] = await t.at(150, 150);
  await t.click("Favorite 3");
  await t.pen(line(x, y, x + 100, y));
  await t.click("Favorite 5");
  await t.pen(line(x, y + 50, x + 100, y + 50));
  let s = await t.state();
  assert.deepEqual(s.items.map((i) => [i.t, i.c]), [["pen", "#d62828"], ["marker", "#ffe600"]]);
  await t.click("Pen");
  await t.click("Width 6");
  await t.click("Save This Pen");
  await t.click("Favorite 1");
  await t.click("Favorite 6");
  await t.pen(line(x, y + 100, x + 100, y + 100));
  assert.equal((await t.state()).items.at(-1).w, 6);
  await t.click("Eraser");
  await t.click("Back to Pen");
  await t.pen(line(x + 50, y + 80, x + 50, y + 120));
  s = await t.state();
  assert.deepEqual([s.items.length, s.tool], [2, "pen"], "the pen comes back after erasing");
  await t.click("More");
  await t.click("Choose Tools...");
  await t.page.getByRole("checkbox", { name: "Pointer" }).uncheck();
  await t.click("Done");
  assert.equal(await t.page.getByRole("button", { name: "Pointer", exact: true }).count(), 0);
  await done(t);
}

export async function graphs_and_tables() {
  const t = await start("New Whiteboard");
  await t.click("Insert");
  await t.click("Graph of a function...");
  await t.page.fill(".dialog textarea", "x^2 +");
  await t.page.locator(".dialog .main").click();
  await t.page.waitForSelector(".problem:has-text('not complete')");
  await t.page.fill(".dialog textarea", "x^2 - 1\n1/x");
  await t.page.locator(".dialog .main").click();
  await t.wait(300);
  let s = await t.state();
  assert.deepEqual(s.items[0].f, ["x^2 - 1", "1/x"]);
  // The curve is where it has to be: at x = 0 the parabola is at -1
  const p = s.items[0], blue = await t.page.evaluate(([ix, iy, w, h]) => {
    const e = npp.workspace.editor; e.select([]); e.paint();
    const [sx, sy] = e.toScreen(ix + w / 2 + 2, iy), size = Math.round(h * e.view.scale), { data } = e.base.ctx.getImageData(Math.round(sx), Math.round(sy), 1, size);
    for (let i = 0; i < size; i++) if (data[i * 4 + 2] > 200 && data[i * 4] < 100) return i / size;
    return null;
  }, [p.x, p.y, p.w, p.h]);
  assert.ok(blue > 0.5 && blue < 1, `lowest point at ${blue}`);
  await t.click("Insert");
  await t.click("Table...");
  await t.page.locator(".dialog .main").click();
  await t.wait(300);
  s = await t.state();
  assert.deepEqual([s.items[1].s, s.items[1].r, s.items[1].k], ["table", 4, 3]);
  await t.click("Share");
  const [file] = await Promise.all([t.page.waitForEvent("download"), t.click("Save as PDF...")]);
  assert.ok((await file.path()).length > 0);
  await done(t);
}

export async function links_lead_there_and_back() {
  const t = await start();
  await t.click("Back");
  await t.page.locator(".card").first().waitFor();
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  await t.pen(line(500, 400, 640, 420));
  await t.click("Lasso Select");
  await t.click("Select All");
  await t.click("More for Selection");
  await t.click("Link to...");
  await t.click("To a Document...");
  await t.click("Notebook");
  await t.click("Hand");
  await t.wait(450);
  await t.pen([[570, 410], [570, 410]]);
  await t.wait(500);
  assert.equal((await t.state()).title, "Notebook");
  await t.click("Back to Whiteboard");
  await t.wait(500);
  assert.equal((await t.state()).title, "Whiteboard");
  await done(t);
}

export async function elements_are_reused() {
  const t = await start();
  const [x, y] = await t.at(150, 150);
  await t.pen(line(x, y, x + 100, y + 40));
  await t.click("Lasso Select");
  await t.click("Select All");
  await t.click("More for Selection");
  await t.click("Save as Element");
  await t.wait(200);
  await t.click("Back");
  await t.page.locator(".card").first().waitFor();
  await t.page.reload();
  await t.page.locator(".card").first().click();
  await t.wait(400);
  await t.click("Insert");
  await t.click("My elements...");
  await t.click("Insert Element");
  const s = await t.state();
  assert.equal(s.items.length, 2);
  assert.ok(Math.abs(s.items[0].pts.at(-3) - s.items[0].pts[0] - (s.items[1].pts.at(-3) - s.items[1].pts[0])) < 0.1);
  await done(t);
}

export async function contents_slider_and_zoom_lock() {
  const t = await launch();
  await t.choose(() => t.click("Import"), `${FILES}book.pdf`);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(400);
  await t.click("Pages");
  await t.click("Inverse");
  await t.wait(600);
  assert.equal(await t.page.evaluate(() => npp.workspace.editor.currentPage), 5);
  const box = await t.page.locator(".scrub").boundingBox();
  await t.finger([[box.x + 12, box.y + 40], [box.x + 12, box.y + 200], [box.x + 12, box.y + box.height - 10]]);
  assert.equal(await t.page.evaluate(() => npp.workspace.editor.currentPage), 7, "the slider goes to the end");
  await t.page.locator(".label").click();
  await t.click("Lock Zoom", { role: "menuitemcheckbox" });
  const before = (await t.state()).view.scale;
  await t.touch("touchStart", [[500, 400], [600, 400]]);
  for (let i = 1; i < 8; i++) await t.touch("touchMove", [[500 - i * 10, 400], [600 + i * 10, 400]]);
  await t.touch("touchEnd", []);
  assert.equal((await t.state()).view.scale, before);
  await done(t);
}

export async function library_list_colors_and_landscape() {
  const t = await start();
  await t.click("Pages");
  await t.click("Page 1 options");
  await t.click("Landscape");
  let s = await t.state();
  assert.ok(s.pages[0].w > s.pages[0].h);
  await t.click("Back");
  await t.page.locator(".card").first().waitFor();
  await t.click("New collection");
  await t.page.keyboard.type("Uni");
  await t.page.keyboard.press("Enter");
  await t.click("Collection options");
  await t.click("Color...");
  await t.click("Color #7c3aed");
  await t.click("View");
  await t.click("As a List", { role: "menuitemcheckbox" });
  assert.ok(await t.page.locator(".grid.list").count());
  assert.equal(await t.page.evaluate(() => JSON.parse(localStorage.settings).folderColors.Uni), "#7c3aed");
  await done(t);
}

export async function notebook_covers() {
  const t = await start();
  await t.click("Back");
  await t.page.locator(".cover-page").first().waitFor();
  assert.match(await t.page.locator(".cover-page").innerText(), /Notebook/);
  await t.page.locator(".card").first().click({ button: "right" });
  await t.click("Cover...");
  await t.click("Color #7a4fa3");
  await t.wait(200);
  assert.match(await t.page.locator(".cover-page").getAttribute("style"), /rgb\(122, 79, 163\)/);
  await done(t);
}

export async function marker_follows_text_of_a_pdf() {
  const t = await launch();
  await t.page.evaluate(() => { npp.settings.snapMarker = true; });
  await t.choose(() => t.click("Import"), `${FILES}lecture.pdf`);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(400);
  await t.click("Marker");
  await t.wait(300);
  const [x, y] = await t.at(76, 124);
  await t.pen(line(x, y, x + 100, y + 6));
  let [mark] = (await t.state()).items;
  assert.equal(mark.pts.length, 6);
  assert.ok(Math.abs(mark.pts[0] - 71) < 2 && Math.abs(mark.w - 12 * 1.28) < 3, `${mark.pts} ${mark.w}`);
  // Next to the text it stays a free line
  const [fx, fy] = await t.at(200, 290);
  await t.pen(line(fx, fy, fx + 100, fy + 30));
  assert.ok((await t.state()).items[1].pts.length > 12);
  await done(t);
}

export async function title_leads_to_recent_notes() {
  const t = await start();
  await t.click("Back");
  await t.page.locator(".card").first().waitFor();
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  await t.page.locator(".name").click();
  await t.click("Notebook");
  await t.wait(400);
  assert.equal((await t.state()).title, "Notebook");
  await done(t);
}

export async function library_with_many_notes() {
  const t = await launch();
  await t.page.evaluate(async () => { for (let i = 0; i < 60; i++) { await npp.create(i % 3 ? "notebook" : "board"); } await npp.showLibrary(); });
  await t.page.locator(".card").nth(59).waitFor({ state: "attached" });
  const heights = await t.page.evaluate(() => [...document.querySelectorAll(".card")].map((c) => c.getBoundingClientRect().height));
  assert.ok(Math.min(...heights) > 180, `cards keep their height, ${Math.min(...heights)}`);
  await done(t);
}

export async function typed_text_sits_on_the_lines() {
  const t = await start();
  await t.click("Text");
  const [x, y] = await t.at(80, 128);
  await t.pen([[x, y], [x, y]]);
  await t.page.keyboard.type("Line one");
  await t.page.keyboard.press("Enter");
  await t.page.keyboard.type("Line two");
  await t.click("Lasso Select");
  const [item] = (await t.state()).items;
  assert.equal(item.lh, 24);
  const baseline = item.y + (24 - item.size) * 0.44 + 0.905 * item.size;
  assert.ok(Math.abs(((baseline + 1.5) % 24)) < 0.1 || Math.abs(((baseline + 1.5) % 24) - 24) < 0.1, `baseline ${baseline}`);
  assert.ok(Math.abs(baseline - 144) < 3, "on the rule below the touched place");
  await done(t);
}

export async function new_notes_get_a_name() {
  const t = await start();
  await t.click("Text");
  const [x, y] = await t.at(80, 128);
  await t.pen([[x, y], [x, y]]);
  await t.page.keyboard.type("Linear Algebra");
  await t.click("Back");
  await t.click("Back"); // the first one only ends typing
  await t.click("Give It a Name");
  assert.equal(await t.page.inputValue(".dialog input"), "Linear Algebra", "what was written first is suggested");
  await t.click("OK");
  await t.page.locator(".card", { hasText: "Linear Algebra" }).first().waitFor();
  await done(t);
}

export async function library_fills_the_screen() {
  for (const [width, height] of [[1280, 800], [834, 1112]]) {
    const t = await launch({ width, height });
    await t.page.evaluate(async () => { for (let i = 0; i < 3; i++) { await npp.create("notebook"); await npp.showLibrary(); } });
    await t.wait(400);
    const boxes = await t.page.evaluate(() => [".side", ".grid", ".library .bar", ".library .search"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }));
    const [side, grid, bar, search] = boxes;
    assert.ok(side[0] === 0 && side[1] === 0 && side[3] === height, `the list of collections: ${side}`);
    assert.ok(grid[0] === side[2] && grid[2] === width && grid[3] === height && grid[1] < 200, `the notes: ${grid}`);
    assert.ok(bar[1] === 0 && bar[0] === side[2] && search[1] < 60, `the search: ${bar} ${search}`);
    await done(t);
  }
}

export async function the_open_note_comes_back_after_a_break() {
  const t = await launch({ resume: true, width: 1280, height: 800 });
  t.page.setDefaultTimeout(8000);
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(250);
  await t.pen(line(300, 300, 500, 330));
  await t.page.evaluate(() => { const e = npp.workspace.editor; e.view = { scale: 0.7, x: 333, y: 222 }; e.redraw(); });
  await t.page.evaluate(() => npp.saveAll());
  await t.page.reload(); // as if Android had closed the app
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(200);
  const { view, items } = await t.state();
  assert.deepEqual([view.scale, Math.round(view.x), Math.round(view.y), items.length], [0.7, 333, 222, 1]);
  // From the library one starts in the library
  await t.click("Back");
  await t.wait(400);
  await t.page.reload();
  await t.page.waitForSelector(".grid > *");
  await t.wait(400);
  assert.equal(await t.page.evaluate(() => npp.workspace.root.hidden), true);
  await t.close();
}

/** After a jump one tap leads back to the place where one was, and another one there again. */
export async function one_tap_leads_back() {
  const t = await launch({ dark: true });
  await t.click("New Notebook"); await t.wait(300);
  await t.page.evaluate(() => { const { doc } = npp.workspace; for (let i = 0; i < 9; i++) doc.addPage(null); });
  const at = () => t.page.evaluate(() => [npp.workspace.editor.currentPage, Math.round(npp.workspace.editor.spot().down)]), back = t.page.locator(".came");
  await t.page.evaluate(() => { const { editor } = npp.workspace; editor.goToPage(1); }); await t.wait(500);
  assert.equal(await back.isVisible(), false, "the next page is no journey");
  await t.page.evaluate(() => { const { editor } = npp.workspace; editor.view = { ...editor.view, y: editor.view.y - 160 }; editor.soon(); }); await t.wait(200);
  const start = await at();
  await t.page.evaluate(() => npp.workspace.editor.goToPage(7)); await t.wait(500);
  assert.equal((await at())[0], 7);
  assert.match(await back.textContent(), /2$/);
  await back.click(); await t.wait(500);
  assert.deepEqual(await at(), start, "exactly where one was");
  assert.match(await back.textContent(), /8$/);
  // Pages that come in between do not matter
  await t.page.evaluate(() => { const { doc } = npp.workspace; doc.addPage(doc.pages[3].id); doc.addPage(doc.pages[3].id); });
  await back.click(); await t.wait(500);
  assert.equal((await at())[0], 9, "the same page, which is now another number");
  // What is undone is shown
  await t.page.evaluate(() => { const { doc, editor } = npp.workspace; doc.add([{ id: "far", t: "pen", k: "ball", c: "#1e1e1e", w: 2, p: doc.pages[0].id, pts: new Float32Array([100, 300, 0.5, 200, 320, 0.5]) }]); editor.goToPage(9); }); await t.wait(500);
  await t.page.evaluate(() => npp.workspace.doc.undo()); await t.wait(500);
  assert.equal((await at())[0], 0, "undo shows what it changes");
  await done(t);
}

/** Several pages at once: chosen, duplicated, dragged to another place, deleted, and as a PDF of their own. */
export async function several_pages_at_once() {
  const t = await launch({ dark: true });
  await t.click("New Notebook"); await t.wait(300);
  await t.page.evaluate(() => { const { doc } = npp.workspace; for (let i = 0; i < 5; i++) doc.addPage(null); doc.pages.forEach((p, i) => doc.add([{ id: `n${i + 1}`, t: "text", text: String(i + 1), size: 40, c: "#1e1e1e", x: 60, y: 60, w: 80, h: 50, p: p.id }])); });
  const order = () => t.page.evaluate(() => { const { doc } = npp.workspace; return doc.pages.map((p) => doc.itemsOn(p.id)[0]?.text ?? "-").join(""); });
  const first = await order(), total = first.length;
  await t.click("Pages"); await t.wait(300);
  const list = t.page.locator(".pages"), row = (i) => list.locator(".small").nth(i);
  await list.getByRole("button", { name: "Select", exact: true }).click();
  await row(1).locator("button").first().click(); await row(2).locator("button").first().click();
  assert.deepEqual(await list.evaluate((e) => { const top = (n) => Math.round(n.getBoundingClientRect().top), [all, done] = [...e.querySelectorAll(".pages-head > .chip")]; return [top(all) === top(done), getComputedStyle(e.querySelector(".small .grip")).backgroundImage]; }), [true, "none"], "the buttons above stand in one row, and each page has one handle");
  assert.equal(await list.locator(".chosen").count(), 2); assert.match(await list.locator(".pages-head b").textContent(), /^2 chosen/);
  // Dragged by the grip of one of them, both go to the top
  await row(1).locator(".grip").scrollIntoViewIfNeeded();
  const from = await row(1).locator(".grip").boundingBox(), to = await row(0).boundingBox();
  await t.page.mouse.move(from.x + 8, from.y + 8); await t.page.mouse.down(); await t.page.mouse.move(from.x + 8, to.y + 30, { steps: 6 }); await t.wait(120); await t.page.mouse.up(); await t.wait(200);
  assert.equal((await order()).slice(0, 4), `23${first[0]}${first[3]}`);
  await list.getByRole("button", { name: "Duplicate" }).click(); await t.wait(200);
  assert.equal((await order()).slice(0, 5), `2323${first[0]}`); assert.equal(await list.locator(".chosen").count(), 2, "the copies are chosen now");
  const [file] = await Promise.all([t.page.waitForEvent("download"), (async () => { await list.getByRole("button", { name: "Share as PDF" }).click(); await t.page.getByRole("button", { name: "Save as PDF..." }).click(); })()]);
  assert.match(file.suggestedFilename(), /pages 3 to 4\.pdf$/);
  const count = (await import("node:fs")).readFileSync(await file.path(), "latin1").match(/\/Type\s*\/Page\b/g)?.length; assert.ok(count === undefined || count === 2, `${count} pages in the PDF`);
  await list.getByRole("button", { name: "Delete" }).click(); await t.wait(200);
  assert.equal(await order(), `23${first[0]}${first.slice(3)}`); assert.equal((await order()).length, total);
  await t.page.evaluate(() => npp.workspace.doc.undo()); assert.equal((await order()).length, total + 2, "one step to undo");
  await done(t);
}

/** A tap of the lasso takes the whole word, another one the line; the dot of an i goes with its letter when it is rubbed out. */
export async function words_and_dots_belong_together() {
  const t = await launch({ dark: true });
  await t.click("New Whiteboard"); await t.wait(300);
  // Two words of four letters, and an "i" with its dot, a full stop at the end
  await t.page.evaluate(() => {
    const letter = (id, x, y, h = 14) => ({ id, t: "pen", k: "ball", c: "#1e1e1e", w: 2, pts: Float32Array.from(Array.from({ length: 12 }, (_, i) => [x + 4 * Math.sin(i / 2), y + (h * i) / 11, 0.5]).flat()) }), dot = (id, x, y) => ({ id, t: "pen", k: "ball", c: "#1e1e1e", w: 2, pts: Float32Array.from([x, y, 0.5, x + 0.4, y + 0.3, 0.5]) });
    const { doc, editor } = npp.workspace;
    doc.add([...[0, 1, 2, 3].map((i) => letter(`a${i}`, 100 + i * 13, 100)), ...[0, 1, 2].map((i) => letter(`b${i}`, 190 + i * 13, 101)), letter("i", 229, 102), dot("dot", 229, 94), dot("stop", 240, 115), ...[0, 1, 2].map((i) => letter(`c${i}`, 100 + i * 13, 160))]);
    editor.view = { scale: 2, x: 40, y: 20 }; editor.redraw();
  });
  await t.click("Lasso Select"); await t.wait(150);
  const tap = async (x, y) => { const p = await t.at(x, y); await t.pen([p]); await t.wait(450); return (await t.state()).selected.sort().join(" "); };
  assert.equal(await tap(113, 107), "a0 a1 a2 a3", "the word");
  assert.equal(await tap(113, 107), "a0 a1 a2 a3 b0 b1 b2 dot i stop", "the line");
  assert.equal((await tap(113, 107)).split(" ").length, 1, "the stroke");
  assert.equal(await tap(203, 108), "b0 b1 b2 dot i stop");
  await t.page.evaluate(() => { npp.workspace.editor.select([]); npp.settings.eraser = { ...npp.settings.eraser, mode: "stroke" }; });
  await t.click("Eraser"); const [x, y] = await t.at(229, 110); await t.pen([[x - 2, y], [x + 1, y + 1]]); await t.wait(200);
  const left = (await t.state()).items.map((i) => i.id); assert.ok(!left.includes("i") && !left.includes("dot"), "the dot goes with the i"); assert.ok(left.includes("stop") && left.includes("b2"), "the full stop stays");
  await t.page.evaluate(() => npp.workspace.doc.undo()); assert.ok((await t.state()).items.some((i) => i.id === "dot"), "one step");
  await done(t);
}

/** Each kind of pen keeps its own thickness, and the color stays. */
export async function each_pen_keeps_its_thickness() {
  const t = await start(), pen = () => t.page.evaluate(() => [npp.settings.pen.k, npp.settings.pen.w, npp.settings.pen.c]);
  await t.page.evaluate(() => { npp.settings.pen = { ...npp.settings.pen, w: 1.2, c: "#d62828" }; });
  await t.click("Brush"); assert.deepEqual(await pen(), ["brush", 1.2, "#d62828"], "new: as thick as the one before");
  await t.page.evaluate(() => { npp.settings.pen = { ...npp.settings.pen, w: 5 }; });
  await t.click("Fountain"); assert.deepEqual(await pen(), ["fountain", 1.2, "#d62828"]);
  await t.click("Brush"); assert.deepEqual(await pen(), ["brush", 5, "#d62828"]);
  await done(t);
}
