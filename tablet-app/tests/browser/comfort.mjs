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
