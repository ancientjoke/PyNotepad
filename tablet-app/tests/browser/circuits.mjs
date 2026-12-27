import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const board = async (options) => { const t = await launch(options); await t.click("New Whiteboard"); await t.wait(300); return t; };
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const python = async (code, ...args) => (await promisify(execFile)("python3", ["-c", `import sys, json\nimport pymupdf\n${code}`, ...args])).stdout.trim();
/** Choose a figure in the library and put it at a place of the board. */
const put = async (t, name, x, y) => {
  if (!(await t.page.locator(".catalogue").count())) await t.click("Catalogue");
  await t.page.getByPlaceholder("Search this catalogue").fill(name);
  await t.page.locator(".window").getByRole("button", { name, exact: true }).first().click();
  const [sx, sy] = await t.at(x, y);
  await t.pen([[sx, sy], [sx, sy]]);
};
const figures = async (t) => (await t.state()).items.filter((i) => i.t === "fig");

export async function figures_and_wires_make_a_circuit() {
  const t = await board({ width: 1500, height: 950 });
  await put(t, "Voltage source", 200, 0);
  await put(t, "Resistor", 320, -150);
  await put(t, "Capacitor", 440, 3);
  let [source, resistor, capacitor] = await figures(t);
  assert.ok([source, resistor, capacitor].every((f) => f.x % 12 === 0 && f.y % 12 === 0), "on the grid");
  await t.click("Close Catalogue");
  assert.equal(await t.page.locator(".window").count(), 0);
  // Turn the capacitor and give the resistor a value
  await t.click("Lasso Select");
  let [x, y] = await t.at(capacitor.x + 36, capacitor.y + 12);
  await t.pen([[x, y], [x, y]]);
  await t.click("Turn");
  [, , capacitor] = await figures(t);
  assert.deepEqual([capacitor.r, capacitor.w, capacitor.h, Math.abs(capacitor.x % 12), Math.abs(capacitor.y % 12)], [1, 24, 72, 0, 0]);
  [x, y] = await t.at(resistor.x + 36, resistor.y + 12);
  await t.pen([[x, y], [x, y]]);
  await t.click("Label");
  await t.page.locator(".dialog input").fill("R1 = 4.7 k\u03a9");
  await t.click("OK");
  // From the source over the resistor to the capacitor; the pen is a little beside the pins
  await t.click("Circuit");
  const wire = async (from, to) => { const [ax, ay] = await t.at(...from), [bx, by] = await t.at(...to); await t.pen(line(ax, ay, bx, by, 12)); };
  await wire([source.x + 24 + 3, source.y + 2], [resistor.x - 3, resistor.y + 12 + 4]);
  await wire([resistor.x + 72 + 4, resistor.y + 12], [capacitor.x + 12, capacitor.y + 4]);
  let wires = (await t.state()).items.filter((i) => i.s === "wire");
  assert.deepEqual(wires.map((w) => [w.poly[0], w.poly.at(-1)]), [[[source.x + 24, source.y], [resistor.x, resistor.y + 12]], [[resistor.x + 72, resistor.y + 12], [capacitor.x + 12, capacitor.y]]], "from pin to pin");
  assert.ok(wires.every((w) => w.poly.slice(1).every(([px, py], i) => px === w.poly[i][0] || py === w.poly[i][1])), "sideways, up and down only");
  assert.equal((await figures(t)).filter((f) => f.fig === "node").length, 0);
  const middle = [wires[1].poly[0][0], wires[1].poly[0][1]], corner = wires[1].poly[1];
  await wire([Math.round((middle[0] + corner[0]) / 24) * 12, middle[1]], [Math.round((middle[0] + corner[0]) / 24) * 12, middle[1] - 60]);
  assert.equal((await figures(t)).filter((f) => f.fig === "node").length, 1, "a dot where it meets the middle of a wire");
  await t.click("Undo");
  const s = await t.state();
  assert.deepEqual([s.items.length, s.items[1].cap], [5, "R1 = 4.7 k\u03a9"], "wire and dot go together");
  // The PDF shows the same as the screen
  await t.click("Share");
  const [file] = await Promise.all([t.page.waitForEvent("download"), t.click("Save as PDF...")]), path = join(mkdtempSync(join(tmpdir(), "npp-")), "out.pdf");
  await file.saveAs(path);
  const pdf = JSON.parse(await python("d = pymupdf.open(sys.argv[1]); p = d[0]; print(json.dumps({'text': p.get_text(), 'pictures': len(p.get_images()), 'curves': sum(1 for q in p.get_drawings() for i in q['items'] if i[0] == 'c'), 'lines': sum(1 for q in p.get_drawings() for i in q['items'] if i[0] == 'l')}))", path));
  assert.ok((pdf.text.includes("R1 = 4.7 k") || pdf.pictures) && pdf.curves >= 4 && pdf.lines > 15, JSON.stringify(pdf));
  await done(t);
}

export async function erasing_inside_a_map_leaves_the_map() {
  const t = await board();
  await put(t, "Karnaugh map, 4 variables", 300, 0);
  await t.click("Close Catalogue");
  await t.click("Pen");
  const [map] = await figures(t), [x, y] = await t.at(map.x + 36 + 18, map.y + 36 + 18);
  await t.pen(line(x - 6, y - 6, x + 6, y + 6));
  assert.equal((await t.state()).items.length, 2);
  await t.click("Eraser");
  await t.pen(line(x - 30, y - 30, x + 30, y + 30));
  assert.deepEqual((await t.state()).items.map((i) => i.t), ["fig"], "only the writing is gone");
  await done(t);
}

export async function favorites_and_recent_figures_stay() {
  const t = await board();
  await put(t, "NAND gate", 420, 0); // beside the window
  await t.page.getByRole("button", { name: "About NAND gate", exact: true }).first().click();
  await t.click("Add NAND gate to favorites");
  await t.click("All Figures");
  await t.page.locator(".cat-side button", { hasText: "Favorites" }).click();
  assert.deepEqual(await t.page.locator(".figure > button:first-child").allTextContents(), ["NAND gate"]);
  await t.page.reload();
  await t.page.waitForSelector(".grid > *");
  await t.page.locator(".card").first().click();
  await t.wait(300);
  await t.click("Catalogue");
  await t.page.locator(".cat-side button", { hasText: "Recent" }).click();
  assert.deepEqual(await t.page.locator(".figure > button:first-child").allTextContents(), ["NAND gate"]);
  await done(t);
}

export async function calculator_works_and_writes_on_the_page() {
  const t = await board(), field = t.page.getByRole("textbox", { name: "Calculation" });
  await t.click("Calculator");
  const other = async (name) => { await t.click("More Functions"); await t.page.locator(".popover button", { hasText: name }).click(); };
  await other("Engineering");
  for (const key of ["2", ".", "2", "k", "||", "1", ".", "2", "k"]) await t.page.locator(".keys").getByRole("button", { name: key, exact: true }).click();
  assert.equal(await t.page.locator(".calc-hint").textContent(), "= 776.47", "the result shows up while typing");
  await t.page.locator(".keys").getByRole("button", { name: "=", exact: true }).click();
  await field.fill("R2 = ans * 2");
  await field.press("Enter");
  assert.deepEqual((await t.page.locator(".calc-result").allTextContents()).map((v) => v.trim()), ["13200/17 = 776.47", "26400/17 = 1.5529 k"]);
  await t.page.getByRole("button", { name: "Result Options" }).last().click();
  await t.page.locator(".calc-line.open").getByRole("button", { name: "Put on the Page" }).click();
  assert.equal((await t.state()).items[0].text, "R2 = ans * 2 = 1.5529 k");
  await field.fill("1/0");
  await field.press("Enter");
  assert.match(await t.page.locator(".calc-hint.wrong").textContent(), /zero/);
  // Bits
  await t.click("Calculator Home");
  await other("Bits");
  await field.fill("F0 + 0b1111");
  const view = () => t.page.locator(".calc-view").allTextContents();
  assert.deepEqual((await view()).slice(0, 3), ["HEX0000 00FF", "DEC255", "BIN0000 0000 0000 0000 0000 0000 1111 1111"]);
  await t.click("Bit 31");
  assert.deepEqual((await view()).slice(0, 3), ["HEX8000 00FF", "DEC-2147483393", "Unsigned2147483903"]);
  await field.fill("-0.15625");
  assert.equal((await view())[0], "HEXBE20 0000", "bits of a floating point number");
  // The window stays where it is put
  const box = await t.page.locator(".window").boundingBox();
  await t.finger([[box.x + 60, box.y + 18], [box.x - 100, box.y + 30], [box.x - 240, box.y + 68]]);
  const moved = await t.page.locator(".window").boundingBox();
  assert.ok(Math.abs(moved.x - box.x + 300) < 3 && Math.abs(moved.y - box.y - 50) < 3, JSON.stringify([box, moved]));
  await t.click("Close Calculator");
  await t.click("Calculator");
  const again = await t.page.locator(".window").boundingBox();
  assert.ok(again.x === moved.x && again.y >= 8 && again.y + again.height <= 800, "at the same side, and all of it can be seen");
  await done(t);
}

export async function bookmarks_at_the_side() {
  const t = await board();
  const [x, y] = await t.at(0, 0);
  await t.pen(line(x, y, x + 100, y + 30));
  await t.click("Add Bookmark");
  const first = (await t.state()).view;
  await t.page.evaluate(() => { const { editor } = npp.workspace; editor.view = { scale: 0.5, x: -3000, y: -2000 }; editor.redraw(); });
  await t.click("Add Bookmark");
  assert.equal(await t.page.locator(".spots button").count(), 2);
  await t.page.locator(".spots button").first().click();
  await t.wait(600);
  const { view } = await t.state(), center = (v) => [(640 - v.x) / v.scale, (400 - v.y) / v.scale];
  assert.ok(Math.hypot(center(view)[0] - center(first)[0], center(view)[1] - center(first)[1]) < 80, JSON.stringify([view, first]));
  const colored = await t.page.evaluate(() => { const c = document.querySelector(".spots canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 200) n++; return n; });
  assert.ok(colored > 5, "the picture shows what is there");
  // On paper a bookmark belongs to a page
  await t.click("Back");
  await t.choose(() => t.click("Import"), `${FILES}lecture.pdf`);
  await t.wait(900);
  await t.click("Add Bookmark");
  assert.deepEqual(await t.page.evaluate(() => npp.workspace.doc.marks.map((m) => npp.workspace.doc.pages.findIndex((p) => p.id === m))), [0]);
  await t.click("Add Bookmark");
  assert.equal(await t.page.locator(".spots button").count(), 0, "and goes the same way");
  await done(t);
}

export async function pages_side_by_side() {
  const t = await launch();
  await t.choose(() => t.click("Import"), `${FILES}lecture.pdf`);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(500);
  await t.click("Pages Side by Side");
  await t.wait(400);
  let s = await t.state();
  assert.ok(s.rects[1].x > s.rects[0].x + s.rects[0].w && s.rects[0].y === s.rects[1].y && s.rects[2].y > s.rects[0].y, "two in a row");
  assert.ok(Math.abs(s.view.scale * (s.rects[0].w + s.rects[1].w + 8) - (s.width - 24)) < 2, "both fill the width");
  assert.equal(await t.page.locator(".page-number").textContent(), `1-2 / ${s.pages.length}`);
  const [x, y] = await t.at(100, 200, 1);
  await t.pen(line(x, y, x + 60, y));
  s = await t.state();
  assert.equal(s.items[0].p, s.pages[1].id, "writing goes to the page on the right");
  await t.click("One Page Wide");
  await t.wait(300);
  assert.equal((await t.state()).rects[1].x, (await t.state()).rects[0].x);
  await done(t);
}

export async function boards_from_far_away() {
  const t = await board({ dark: true });
  await t.page.evaluate(() => {
    const { editor, doc } = npp.workspace, items = [];
    for (let i = 0; i < 3000; i++) { const x = (i % 60) * 160, y = Math.floor(i / 60) * 90; items.push({ id: `s${i}`, t: "pen", k: "fountain", c: "#1e1e1e", w: 2, pts: new Float32Array([x, y, 0.5, x + 60, y + 30, 0.5, x + 120, y, 0.5]) }); }
    items.push({ id: "name", t: "title", text: "Chapter 4", size: 30, c: "#1e1e1e", x: 4000, y: -200, w: 1000, h: 44 });
    doc.add(items);
    editor.view = { scale: 0.05, x: 200, y: 200 };
    editor.redraw();
  });
  await t.wait(900);
  const [x, y] = await t.at(4500, -156), seen = await t.page.evaluate(([px, py]) => { const { editor } = npp.workspace, r = editor.ratio, d = editor.base.ctx.getImageData((px - 60) * r, (py - 26) * r, 120 * r, 26 * r).data; let bright = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180) bright++; return bright; }, [x, y]);
  assert.ok(seen > 60, `the title can be read at 5 %: ${seen} bright pixels`);
  // The overview leads to a place
  const map = await t.page.locator(".map").boundingBox();
  await t.finger([[map.x + map.width - 30, map.y + map.height - 30], [map.x + map.width - 30, map.y + map.height - 30]]);
  await t.wait(200);
  const { view, width, height } = await t.state();
  assert.ok((width / 2 - view.x) / view.scale > 5000 && (height / 2 - view.y) / view.scale > 2000, JSON.stringify(view));
  // Zoomed in again, everything is exactly as when it is painted at once
  const wrong = await t.page.evaluate(async () => {
    const { editor } = npp.workspace, frame = () => new Promise(requestAnimationFrame);
    editor.view = { scale: 0.4, x: -900, y: -500 };
    editor.redraw();
    await frame(); await frame();
    for (let i = 0; i < 12; i++) { editor.view = { ...editor.view, x: editor.view.x - 31, y: editor.view.y - 17 }; editor.quick(); await frame(); }
    const read = () => editor.base.ctx.getImageData(0, 0, editor.base.width, editor.base.height).data, moved = read();
    editor.redraw();
    await frame(); await frame();
    const all = read();
    let count = 0;
    for (let i = 0; i < all.length; i += 4) if (Math.abs(all[i] - moved[i]) > 60) count++;
    return count;
  });
  assert.ok(wrong < 40, `${wrong} pixels differ`);
  await done(t);
}

export async function saving_writes_only_what_changed() {
  const t = await board();
  await t.page.evaluate(() => { npp.workspace.doc.add(Array.from({ length: 1000 }, (_, i) => ({ id: `s${i}`, t: "pen", k: "ball", c: "#1e1e1e", w: 2, pts: new Float32Array([i, 0, 0.5, i, 50, 0.5]) }))); return npp.saveAll(); });
  const writes = await t.page.evaluate(async () => {
    const kept = IDBObjectStore.prototype.put, names = [];
    IDBObjectStore.prototype.put = function put(value) { names.push([this.name, String(value.id).split("/")[1] ?? "", value.items?.length ?? 0]); return kept.call(this, value); };
    const { doc } = npp.workspace;
    doc.add([{ ...doc.items[0], id: "new" }]);
    await npp.saveAll();
    const first = names.splice(0);
    doc.apply({ items: doc.items.filter((i) => i.id !== "s450") });
    await npp.saveAll();
    const second = names.splice(0);
    doc.apply({ items: [...doc.items].reverse() });
    await npp.saveAll();
    IDBObjectStore.prototype.put = kept;
    return [first, second].map((list) => list.filter(([n]) => n === "contents").map(([, part, n]) => `${part}:${n}`));
  });
  assert.deepEqual(writes, [[":0", "2:201"], [":0", "1:399"]]);
  await t.page.reload();
  await t.page.waitForSelector(".card");
  await t.page.locator(".card").first().click();
  await t.wait(400);
  const { items } = await t.state();
  assert.deepEqual([items.length, items[0].id, items.at(-1).id, items.some((i) => i.id === "s450")], [1000, "new", "s0", false], "nothing is lost, in the right order");
  const again = await t.page.evaluate(async () => {
    const kept = IDBObjectStore.prototype.put, names = [], { doc } = npp.workspace;
    IDBObjectStore.prototype.put = function put(value) { names.push([this.name, String(value.id).split("/")[1] ?? ""]); return kept.call(this, value); };
    doc.add([{ ...doc.items[0], id: "one more" }]);
    await npp.saveAll();
    IDBObjectStore.prototype.put = kept;
    return names.filter(([n]) => n === "contents").length;
  });
  assert.equal(again, 2, "also right after opening, only one part is written");
  // Notes of older versions are in one piece
  await t.page.evaluate(async () => { const { id } = npp.workspace.doc.meta, db = await new Promise((r) => { indexedDB.open("notepadppp").onsuccess = (e) => r(e.target.result); }); const store = db.transaction(["contents"], "readwrite").objectStore("contents"); store.clear(); store.put({ id, content: { layout: "board", pages: [], items: [{ id: "old", t: "pen", k: "ball", c: "#1e1e1e", w: 2, pts: new Float32Array([0, 0, 0.5, 9, 50, 0.5]) }] } }); await new Promise((r) => { store.transaction.oncomplete = r; }); db.close(); window.saveAll = () => {}; npp.open_.clear(); });
  await t.page.reload();
  await t.page.waitForSelector(".card");
  await t.page.locator(".card").first().click();
  await t.wait(400);
  assert.deepEqual((await t.state()).items.map((i) => i.id), ["old"]);
  await done(t);
}

export async function android_draws_under_the_pen() {
  // A shell that writes down what it is told
  const t = await board({ dark: true, pinned: false, shell: () => { window.told = []; window.NppShell = { penStyle: (s) => window.told.push(JSON.parse(s)), penDone: () => window.told.push("done"), penStop: () => window.told.push("stop"), takeIncoming: () => "[]", languages: () => "[]" }; } });
  await t.wait(200);
  const told = () => t.page.evaluate(() => window.told.splice(0)), [x, y] = await t.at(0, 0);
  let style = (await told()).at(-1);
  assert.ok(style.on && style.region[2] >= 1280 && style.holes.length >= 5 && style.color !== style.paperColor, JSON.stringify(style));
  const pixels = () => t.page.evaluate(() => { const { editor } = npp.workspace; return [editor.live, editor.tip].map((c) => c.style.visibility); });
  await t.mouse("mousePressed", x, y);
  for (let i = 1; i < 20; i++) await t.mouse("mouseMoved", x + i * 6, y + i * 2);
  await t.wait(50);
  assert.deepEqual(await pixels(), ["hidden", "hidden"], "the page does not draw the same line again");
  await t.mouse("mouseReleased", x + 120, y + 40);
  await t.wait(100);
  assert.deepEqual([(await t.state()).items.length, await told()], [1, ["done"]]);
  // Another width and place on the board
  await t.click("Width 6");
  await t.page.evaluate(() => { const { editor } = npp.workspace; editor.view = { ...editor.view, scale: 2 }; editor.redraw(); });
  await t.wait(150);
  style = (await told()).at(-1);
  assert.equal(style.width, 12);
  // Holding makes a shape: the line of Android has to go
  await t.page.evaluate(() => { npp.settings.holdShapes = true; });
  await t.pen(line(x, y + 100, x + 200, y + 104), { hold: 900 });
  await t.wait(100);
  assert.ok((await told()).includes("stop"));
  await t.click("Marker");
  await t.wait(100);
  assert.deepEqual([(style = (await told()).at(-1)).kind, style.alpha, style.on], ["marker", 0.5, true], "Android draws the marker as well");
  await t.click("Eraser");
  await t.wait(100);
  assert.deepEqual((await told()).at(-1), { on: false }, "other tools are drawn by the page");
  await t.click("Pen");
  await t.click("More");
  await t.wait(100);
  assert.deepEqual((await told()).at(-1), { on: false }, "not below a menu");
  await t.page.mouse.click(300, 600);
  await t.wait(200);
  assert.equal((await told()).at(-1).on, true);
  await done(t);
}

export async function circuits_stay_connected() {
  const t = await board({ width: 1366, height: 912, pinned: false });
  await t.click("Circuit");
  await t.wait(100);
  const [X, Y] = (await t.page.evaluate(() => npp.workspace.editor.toWorld(400, 300))).map((v) => Math.round(v / 12) * 12);
  const tap = async (x, y) => { const p = await t.at(X + x, Y + y); await t.pen([p, p]); await t.wait(40); };
  const drag = async (...pts) => { const p = []; for (const [x, y] of pts) p.push(await t.at(X + x, Y + y)); await t.pen(p.slice(1).flatMap(([bx, by], i) => line(...p[i], bx, by, 12))); await t.wait(40); };
  const items = async () => (await t.state()).items, wires = async () => (await items()).filter((i) => i.s === "wire").map((w) => w.poly.map(([a, b]) => [a - X, b - Y])), parts = async () => (await items()).filter((i) => i.t === "fig" && i.fig !== "node").map((f) => [f.fig, f.x - X, f.y - Y, f.r || 0, f.cap]);
  await t.click("Name Parts R1, R2...");
  await t.click("Voltage source");
  await tap(0, 120);
  await t.click("Wire");
  // Corners stay where they are drawn, both ends click onto the pins
  await drag([3, 82], [2, 2], [240, -3], [243, 238], [1, 241], [2, 158]);
  assert.deepEqual(await wires(), [[[0, 72], [0, 0], [240, 0], [240, 240], [0, 240], [0, 168]]]);
  // A part placed on a wire turns to its direction and cuts it
  await t.click("Resistor");
  await tap(120, 5);
  await tap(236, 120);
  assert.deepEqual(await parts(), [["vdc", -24, 72, 0, "V1"], ["res", 84, -12, 0, "R1"], ["res", 228, 84, 1, "R2"]]);
  assert.equal((await wires()).length, 3);
  // A pin in the middle of a wire gets a dot
  await t.click("Ground");
  await tap(120, 258);
  assert.equal((await items()).filter((i) => i.fig === "node").length, 1);
  // Moving a part takes its wires along, in one step
  await t.click("Wire");
  const steps = (await t.state()).undo;
  await drag([120, -2], [130, -60]);
  assert.deepEqual((await parts())[1].slice(1, 3), [96, -72]);
  const pins = (list) => list.every((w) => w.every(([x, y], i) => !i || x === w[i - 1][0] || y === w[i - 1][1]));
  let now = await wires();
  assert.ok(pins(now) && now.some((w) => w.at(-1)[0] === 96 && w.at(-1)[1] === -60) && now.some((w) => w[0][0] === 168 && w[0][1] === -60), JSON.stringify(now));
  assert.equal((await t.state()).undo, steps + 1);
  // So does turning; deleting the ground takes its dot away
  await tap(132, -60);
  await t.click("Turn");
  now = await wires();
  assert.ok(pins(now) && now.flat().some(([x, y]) => x === 132 && y === -96), JSON.stringify(now));
  await t.click("Undo");
  await tap(400, 60); // nothing there: no selection any more
  await tap(120, 262);
  await t.click("Delete");
  assert.equal((await items()).filter((i) => ["node", "gnd"].includes(i.fig)).length, 0);
  // Tapping from pin to pin, with a corner on empty paper
  await t.click("Capacitor");
  await tap(420, 0);
  await tap(420, 120);
  await t.click("Wire");
  const before = (await wires()).length;
  await tap(456, 0);
  await tap(504, 0);
  await tap(456, 120);
  now = await wires();
  assert.deepEqual([now.length, now.at(-1)[0], now.at(-1).at(-1)], [before + 1, [456, 0], [456, 120]]);
  // Dragging a part out of the bar
  const chip = await t.page.locator(".parts-list button").nth(2).boundingBox(), [ex, ey] = await t.at(X + 420, Y + 240), many = (await parts()).length;
  await t.page.mouse.move(chip.x + 20, chip.y + 10);
  await t.page.mouse.down();
  await t.page.mouse.move(chip.x + 30, chip.y + 80, { steps: 3 });
  await t.page.mouse.move(ex, ey, { steps: 3 });
  await t.page.mouse.up();
  await t.wait(80);
  assert.deepEqual([(await parts()).length, (await parts()).at(-1)[0]], [many + 1, "ind"]);
  // The lasso moves a part with its wires as well
  await done(t);
}

export async function parts_at_the_side_for_the_other_hand() {
  const t = await board({ width: 1366, height: 912, pinned: false });
  assert.equal(await t.page.locator(".parts-panel").isVisible(), false);
  await t.click("Circuit");
  await t.wait(100);
  const box = await t.page.locator(".parts-panel").boundingBox();
  assert.ok(box.x < 20 && box.width < 160 && box.height > 400, JSON.stringify(box));
  const [X, Y] = (await t.page.evaluate(() => npp.workspace.editor.toWorld(420, 300))).map((v) => Math.round(v / 12) * 12), at = (x, y) => t.at(X + x, Y + y);
  const drag = async (a, b) => { const p = await at(...a), q = await at(...b); await t.pen(line(...p, ...q, 14)); await t.wait(40); };
  // A finger of one hand chooses, the pen draws the part with its wires
  const choose = async (name) => { const b = await t.page.locator(".parts-panel").getByRole("button", { name, exact: true }).boundingBox(); await t.finger([[b.x + 20, b.y + 20], [b.x + 20, b.y + 20]]); await t.wait(60); };
  await choose("Resistor");
  await drag([0, 3], [240, -2]);
  await choose("Capacitor");
  await drag([240, 0], [240, 240]);
  let items = (await t.state()).items;
  assert.deepEqual(items.map((i) => i.fig || "wire"), ["res", "wire", "wire", "cap", "wire", "wire"]);
  assert.deepEqual(items.filter((i) => i.fig).map((i) => [i.x - X, i.y - Y, i.r || 0]), [[84, -12, 0], [228, 84, 1]]);
  assert.equal((await t.state()).undo, 2, "a part and its wires are one step");
  // Gates are on a page of their own
  await choose("Logic");
  await choose("NAND gate");
  const p = await at(480, 100);
  await t.pen([p, p]);
  assert.equal((await t.state()).items.at(-1).fig, "nand2");
  // For people who write with the left hand it goes to the other side
  await t.click("Move to the Right Side");
  await t.wait(60);
  assert.ok((await t.page.locator(".parts-panel").boundingBox()).x > 1100);
  await t.click("Pen");
  assert.equal(await t.page.locator(".parts-panel").isVisible(), false);
  await done(t);
}

export async function parts_follow_each_other() {
  const t = await board({ width: 1366, height: 912, pinned: false });
  await t.click("Circuit");
  await t.click("Diagrams");
  const choose = (name) => t.page.locator(".parts-panel").getByRole("button", { name, exact: true }).click(), kinds = async () => (await t.state()).items.map((i) => i.fig || i.s);
  await choose("Process");
  await t.pen([[600, 260], [600, 260]]);
  await t.click("Next Part Below");
  assert.deepEqual(await kinds(), ["process", "process", "wire"]);
  assert.equal((await t.state()).undo, 2, "the part and its line are one step");
  let [a, b, w] = (await t.state()).items;
  assert.ok(a.x === b.x && b.y > a.y + a.h && w.a === 1, "in one line, with an arrow");
  assert.equal(await t.page.getByRole("button", { name: "Next Part Above", exact: true }).count(), 0, "that side is taken");
  // Pulling at a plus draws a line to where it is let go, and the open end offers what can follow
  const plus = await t.page.getByRole("button", { name: "Next Part Right", exact: true }).boundingBox(), [x, y] = [plus.x + 14, plus.y + 14];
  await t.page.mouse.move(x, y); await t.page.mouse.down(); await t.page.mouse.move(x + 60, y, { steps: 4 }); await t.page.mouse.move(x + 180, y + 2, { steps: 6 }); await t.page.mouse.up();
  await t.wait(80);
  assert.deepEqual(await kinds(), ["process", "process", "wire", "wire"]);
  await choose("Decision");
  await t.click("Next Part Right");
  assert.deepEqual(await kinds(), ["process", "process", "wire", "wire", "decision"], "the open line goes on into the next part");
  const [, , , open, next] = (await t.state()).items, end = open.poly.at(-1);
  assert.ok(Math.abs(end[0] - next.x) < 0.6 && Math.abs(end[1] - next.y - next.h / 2) < 0.6, JSON.stringify([end, next]));
  // A block that is moved takes its lines along
  await t.click("Wire");
  [a, b] = (await t.state()).items;
  const [px, py] = await t.at(a.x + a.w / 2, a.y + a.h / 2);
  await t.pen([[px, py], [px + 30, py - 20], [px + 96, py - 60]]);
  const items = (await t.state()).items, moved = items.find((i) => i.id === a.id), line = items.find((i) => i.id === w.id);
  assert.notDeepEqual([moved.x, moved.y], [a.x, a.y]);
  assert.deepEqual(line.poly[0], [moved.x + moved.w / 2, moved.y + moved.h], "still at the middle of its lower side");
  // Lines of circuits have no arrows
  await t.click("Circuit");
  assert.deepEqual(t.errors, []);
  await t.close();
}
