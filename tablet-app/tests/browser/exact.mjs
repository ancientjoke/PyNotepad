// Ink stays where the pen was, scribbling deletes, the lasso selects, and a PDF lies beside the note
import assert from "node:assert/strict";
import { circle, launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const start = async (options = {}) => {
  const t = await launch(options);
  await t.click("New");
  await t.click("Notebook");
  await t.wait(300);
  return t;
};
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };

export async function ink_is_exactly_where_the_pen_was() {
  const t = await start({ pinned: false });
  const [x, y] = await t.at(80, 150), wild = [[0, 0], [31, 4], [33, 40], [12, 22], [60, 3], [61, 60], [90, 58], [91, 5], [140, 44]].map(([a, b]) => [x + a * 2, y + b * 2]);
  await t.pen(wild);
  const [item] = (await t.state()).items, { x: ox, y: oy } = (await t.state()).rects[0], places = await t.page.evaluate(([list, o]) => { const { editor } = npp.workspace, box = editor.host.getBoundingClientRect(); return list.map(([px, py]) => { const [wx, wy] = editor.toWorld(px - box.left, py - box.top); return [wx - o[0], wy - o[1]]; }); }, [wild, [ox, oy]]);
  const drawn = Array.from({ length: item.pts.length / 3 }, (_, i) => [item.pts[3 * i], item.pts[3 * i + 1]]);
  for (const [px, py] of places) assert.ok(drawn.some(([a, b]) => Math.hypot(a - px, b - py) < 0.4), `the line goes through ${px.toFixed(1)}, ${py.toFixed(1)}`);
  await done(t);
}

export async function all_pens_draw_and_can_be_adjusted() {
  const t = await start({ pinned: false });
  const [x, y] = await t.at(60, 130);
  for (const [i, name] of ["Fineliner", "Calligraphy", "Dashed", "Pencil"].entries()) {
    await t.click("More Pens");
    await t.page.locator(".popover").getByRole("button", { name }).click();
    await t.pen(circle(x + 60 + i * 110, y + 40, 36, 30, 30));
  }
  await t.click("Pen Options");
  await t.page.locator(".popover input[type=range]").nth(1).fill("40");
  await t.page.locator(".popover input[type=range]").nth(2).fill("0");
  await t.page.mouse.click(30, 700);
  await t.wait(100);
  await t.pen(line(x, y + 140, x + 200, y + 140).map(([a, b], i) => [a, b, 0.1 + i * 0.04]));
  const { items } = await t.state();
  assert.deepEqual(items.map((i) => i.k), ["liner", "quill", "dash", "pencil", "pencil"]);
  assert.equal(items[4].o, 0.4);
  assert.ok(items[4].pts.filter((_, i) => i % 3 === 2).every((p) => Math.abs(p - 0.5) < 0.001), "pressure is ignored at 0 %");
  // What is painted live and what is painted later is the same, and a PDF can be made of it
  const size = await t.page.evaluate(async () => { let made; const { deliver } = npp; npp.deliver = async (name, type, bytes) => { made = bytes.length; }; await npp.workspace.exportPdf("save"); npp.deliver = deliver; return made; });
  assert.ok(size > 1500, `${size} bytes`);
  await done(t);
}

export async function scribbling_over_words_and_text() {
  const t = await start({ pinned: false });
  const [x, y] = await t.at(80, 160), word = async (left, top) => { for (let i = 0; i < 4; i++) await t.pen(circle(left + 9 + i * 24, top, 8, 11, 14)); };
  await word(x, y);
  await word(x + 160, y);
  await word(x, y + 60);
  const count = async () => (await t.state()).items.length;
  assert.equal(await count(), 12);
  const zigzag = (left, top, w, h, n) => Array.from({ length: n }, (_, i) => line(left + (w * i) / n, top + (i % 2 ? h : 0), left + (w * (i + 1)) / n, top + (i % 2 ? 0 : h), 6)).flat();
  await t.pen(zigzag(x - 8, y - 14, 106, 28, 10));
  assert.equal(await count(), 8, "one word is gone, the one beside and the one below stay");
  await t.click("Undo");
  assert.equal(await count(), 12);
  await t.pen(zigzag(x - 8, y + 47, 106, 26, 14).reverse());
  assert.equal(await count(), 8, "from right to left");
  // Typed text goes as well
  await t.click("Text");
  await t.pen([[x + 170, y + 130], [x + 170, y + 130]]);
  await t.page.keyboard.type("typed words");
  await t.click("Pen");
  await t.wait(100);
  const box = await t.page.evaluate(() => { const { editor } = npp.workspace, item = editor.doc.items.find((i) => i.t === "text"), b = editor.doc.worldBounds(item), h = editor.host.getBoundingClientRect(), [px, py] = editor.toScreen(b.x, b.y); return [px + h.left, py + h.top, b.w * editor.view.scale, b.h * editor.view.scale]; });
  await t.pen(zigzag(box[0] - 5, box[1], box[2] + 10, box[3], 11));
  assert.equal((await t.state()).items.filter((i) => i.t === "text").length, 0);
  // Switched off, a zigzag is a zigzag
  await t.page.evaluate(() => { npp.settings.scratch = false; });
  const before = await count();
  await t.pen(zigzag(x + 152, y - 14, 106, 28, 10));
  assert.equal(await count(), before + 1);
  await done(t);
}

export async function lasso_selects_what_is_drawn_around() {
  const t = await start({ pinned: false });
  const [x, y] = await t.at(90, 160);
  for (let i = 0; i < 5; i++) await t.pen(circle(x + i * 50, y, 14, 14, 16));
  await t.click("Lasso Select");
  const selected = async () => (await t.state()).selected.length, loop = [...line(x - 30, y - 30, x + 126, y - 34), ...line(x + 126, y - 34, x + 120, y + 34), ...line(x + 120, y + 34, x - 28, y + 30)];
  await t.pen(loop); // not closed
  assert.equal(await selected(), 3);
  // Another loop with "Add" takes more
  await t.click("Add More");
  await t.pen(circle(x + 200, y, 30, 30, 20));
  assert.equal(await selected(), 4);
  await t.pen([[x + 150 + 14, y], [x + 150 + 14, y]]);
  assert.equal(await selected(), 5, "tapping adds as well");
  await t.click("Delete");
  assert.equal((await t.state()).items.length, 0);
  await done(t);
}

export async function a_pdf_beside_the_note() {
  const t = await launch({ pinned: false, width: 1366, height: 912 });
  await t.choose(() => t.click("Import"), `${FILES}lecture.pdf`);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(300);
  await t.click("Back");
  await t.click("New");
  await t.click("Notebook");
  await t.wait(300);
  const panes = () => t.page.evaluate(() => npp.workspace.panes.map((p) => [p.side, p.editor.doc.meta.title, Math.round(p.root.getBoundingClientRect().left)]));
  const pdf = t.page.getByRole("button", { name: "PDF on the Left" }), place = await pdf.boundingBox();
  assert.ok(place.x < 60 && place.y > 912 - 80, "the button is in the corner at the bottom left");
  await pdf.click();
  await t.wait(200);
  await t.page.getByRole("button", { name: "lecture" }).last().click();
  await t.wait(500);
  assert.deepEqual((await panes()).sort((a, b) => a[2] - b[2]).map((p) => p[1]), ["lecture", "Notebook"]);
  // Writing goes on in the note
  const box = await t.page.locator(".pane.active .host").boundingBox();
  await t.pen(line(box.x + 80, box.y + 100, box.x + 200, box.y + 130));
  assert.deepEqual([(await t.state()).title, (await t.state()).items.length], ["Notebook", 1]);
  // The width can be changed, and the PDF fills it
  const bar = await t.page.locator(".divider").boundingBox();
  await t.page.mouse.move(bar.x + 8, 500);
  await t.page.mouse.down();
  await t.page.mouse.move(500, 500, { steps: 5 });
  await t.page.mouse.up();
  await t.wait(200);
  const [width, filled] = await t.page.evaluate(() => { const p = npp.workspace.panes.find((q) => q.side), { editor } = p; return [p.root.offsetWidth, (editor.doc.extent().w * editor.view.scale) / editor.width]; });
  assert.ok(Math.abs(width - 495) < 12, `${width}`);
  assert.ok(filled > 0.9 && filled <= 1, `${filled}`);
  // Off, on, and still there when the note is opened again
  await pdf.click();
  assert.equal((await panes()).length, 1);
  await pdf.click();
  await t.wait(400);
  assert.equal((await panes()).length, 2, "it remembers the PDF");
  await t.click("Back");
  await t.wait(300);
  await t.page.locator(".card", { hasText: "Notebook" }).first().click();
  await t.wait(600);
  assert.equal((await panes()).length, 2);
  await done(t);
}
