import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const choose = (t, name, files) => t.choose(() => t.click(name), files);
const importPdf = async (t, name = "lecture.pdf") => {
  await choose(t, "Import", FILES + name);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(500);
};
const download = async (t, action) => {
  const [file] = await Promise.all([t.page.waitForEvent("download"), action()]);
  const path = join(mkdtempSync(join(tmpdir(), "npp-")), file.suggestedFilename());
  await file.saveAs(path);
  return path;
};
// Not blocking: other tests run at the same time, and their pens must not seem to rest
const python = async (code, ...args) => (await promisify(execFile)("python3", ["-c", `import sys, json\nimport pymupdf\n${code}`, ...args])).stdout.trim();
const card = (t) => t.page.locator(".card");

export async function pdf_on_whiteboard_opens_and_keeps_changes() {
  const t = await launch();
  await importPdf(t);
  await t.click("Back");
  await card(t).first().waitFor();
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  await t.click("Insert");
  await t.click("From my library...");
  await t.click("lecture");
  await t.click("Whole PDF");
  await t.wait(500);
  let s = await t.state();
  assert.equal(s.items[0].t, "pdf");
  const item = s.items[0], view = s.view;
  await t.click("Open");
  await t.wait(700);
  s = await t.state();
  assert.equal(s.title, "lecture");
  const [x, y] = await t.at(150, 200);
  await t.click("Pen");
  if (!(await t.page.getByRole("button", { name: "Color #d62828" }).isVisible())) await t.click("Pen");
  await t.click("Color #d62828");
  await t.click("Width 3.5");
  await t.pen(line(x, y, x + 150, y + 40));
  await t.click("Back to Whiteboard");
  await t.wait(700);
  s = await t.state();
  assert.equal(s.title, "Whiteboard");
  assert.deepEqual(s.view, view, "same position as before");
  assert.equal(await t.page.evaluate((id) => npp.linked(id).items.length, item.doc), 1, "the drawing is in the PDF");
  // The red line is visible on the card
  const red = await t.page.evaluate(async () => {
    const e = npp.workspace.editor; e.select([]); e.paint();
    const { data } = e.base.ctx.getImageData(0, 0, e.base.width, e.base.height);
    let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 170 && data[i + 1] < 120 && data[i + 2] < 120) n++;
    return n;
  });
  assert.ok(red > 30, `red pixels: ${red}`);
  // Turning pages on the card
  const [px, py] = await t.at(item.x + item.w - 16, item.y + 15);
  await t.click("Hand");
  await t.pen([[px, py], [px, py]]);
  assert.equal((await t.state()).items[0].page, 1);
  // After a restart everything is still there
  await t.click("Back");
  await card(t).nth(1).waitFor();
  await t.page.reload();
  await card(t).nth(1).waitFor();
  await t.page.locator(".card", { hasText: "Whiteboard" }).click();
  await t.wait(500);
  s = await t.state();
  assert.equal(s.items[0].page, 1);
  assert.equal(await t.page.evaluate(async (id) => (await npp.load(id)).items.length, item.doc), 1);
  await done(t);
}

export async function exported_pdf_is_right_for_every_rotation() {
  const t = await launch();
  await importPdf(t, "rotated.pdf");
  let s = await t.state();
  assert.deepEqual(s.pages.map((p) => [p.w, p.h]), [[350, 510], [510, 350], [350, 510], [510, 350]]);
  await t.page.evaluate(() => {
    const { doc } = npp.workspace;
    doc.add(doc.pages.map((p, i) => ({ id: `s${i}`, t: "shape", s: "rect", c: "#ff0000", w0: 4, f: "#ff0000", x: 20, y: 30, w: 60, h: 20, p: p.id })));
    doc.add(doc.pages.map((p, i) => ({ id: `t${i}`, t: "text", c: "#0000ff", size: 14, text: "Typed \u0142 \u03b1\nsecond line", x: 100, y: 30, w: 200, h: 40, p: p.id })));
  });
  await t.click("Share");
  const path = await download(t, () => t.click("Save as PDF..."));
  const result = JSON.parse(await python(`
d = pymupdf.open(sys.argv[1]); out = []
for p in d:
    px = p.get_pixmap(); at = lambda x, y: px.pixel(int(x), int(y))
    out.append([px.width, px.height, at(50, 40), at(50, 58), "second line" in p.get_text(), "Rotated" in p.get_text(),
      [w[:2] for w in p.get_text("words") if w[4] == "second"]])
print(json.dumps(out))`, path));
  for (const [i, [w, h, red, white, typed, original, words]] of result.entries()) {
    assert.deepEqual([w, h], [s.pages[i].w, s.pages[i].h]);
    assert.ok(red[0] > 240 && Math.abs(red[1] - 166) < 6, `page ${i + 1}: rectangle is in place, ${red}`);
    assert.ok(white.every((v) => v > 250), `page ${i + 1}: nothing next to it, ${white}`);
    assert.ok(typed && original, "typed and original text can be selected");
    if (i === 0) assert.ok(Math.abs(words[0][0] - 100) < 2, `text at ${words}`);
  }
  await done(t);
}

export async function notebook_and_board_export() {
  const t = await launch();
  await t.click("New Notebook");
  await t.wait(300);
  const [x, y] = await t.at(100, 150);
  await t.pen(line(x, y, x + 200, y + 100).map(([a, b], i) => [a, b, 0.2 + i * 0.03]));
  await t.click("Marker");
  await t.pen(line(x, y + 150, x + 200, y + 150));
  await t.click("Share");
  const path = await download(t, () => t.click("Save as PDF..."));
  const [pages, dark, yellow] = JSON.parse(await python(`
d = pymupdf.open(sys.argv[1]); p = d[0]; m = pymupdf.Matrix(4, 4); px = p.get_pixmap(matrix=m); w = px.width
s = px.samples; n = px.n
print(json.dumps([len(d), sum(1 for i in range(0, len(s), n) if s[i] < 60), sum(1 for i in range(0, len(s), n) if s[i] > 230 and s[i+2] < 170)]))`, path));
  assert.equal(pages, 1, "the empty last page is left out");
  assert.ok(dark > 800 && yellow > 5000, `${dark} ${yellow}`);
  // The outline of the ink in the PDF is the one on the screen
  await t.click("Back");
  await card(t).first().waitFor();
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  await t.page.evaluate(() => npp.workspace.doc.add([
    { id: "a", t: "note", c: "#1e1e1e", f: "#fff2a8", size: 16, text: "On the board", x: -500, y: 0, w: 190, h: 80 },
    { id: "b", t: "shape", s: "arrow", c: "#d62828", w0: 3, f: null, x: 0, y: 0, w: 700, h: 300, poly: [[0, 0], [700, 300]] },
  ]));
  await t.click("Share");
  const board = await download(t, () => t.click("Save as PDF..."));
  assert.match(await python("d = pymupdf.open(sys.argv[1]); print(len(d), d[0].rect.width > 1100, d[0].get_text())", board), /^1 True On the board/);
  await t.click("Share");
  const picture = await download(t, () => t.click("Share as Picture..."));
  assert.match(await python("p = pymupdf.Pixmap(sys.argv[1]); print(p.width > 2000)", picture), /True/);
  await done(t);
}

export async function backup_and_restore() {
  const t = await launch();
  await importPdf(t);
  const [x, y] = await t.at(150, 200);
  await t.pen(line(x, y, x + 150, y + 40));
  await t.click("Back");
  await card(t).first().waitFor();
  const openSettings = async () => { await t.click("View"); await t.click("Settings..."); };
  await openSettings();
  const path = await download(t, () => t.click("Back Up Everything..."));
  // A new, empty tablet
  const other = await launch();
  await choose(other, "Import", path);
  await card(other).first().waitFor();
  await other.page.locator(".card img").first().waitFor();
  assert.equal(await other.page.locator(".card img").count(), 1, "preview was made");
  await card(other).first().click();
  await other.wait(500);
  const s = await other.state();
  assert.equal(s.items.length, 1);
  assert.equal(s.pages.length, 3);
  await other.wait(600);
  assert.equal(await other.page.evaluate(() => npp.workspace.doc.find("eigenvalues")[0]?.page === npp.workspace.doc.pages[1].id), true);
  // Something else is refused
  const wrong = join(mkdtempSync(join(tmpdir(), "npp-")), "wrong.zip");
  writeFileSync(wrong, "no zip");
  await other.click("Back");
  await card(other).first().waitFor();
  await choose(other, "Import", wrong);
  await other.page.waitForSelector(".toast:has-text('could not be restored')");
  other.errors.length = 0; // the refusal is logged
  await done(other);
  await done(t);
}

export async function library_folders_search_and_trash() {
  const t = await launch();
  await importPdf(t);
  await t.wait(500);
  await t.click("Back");
  await card(t).first().waitFor();
  await t.click("New collection");
  await t.page.keyboard.type("Uni/Maths");
  await t.page.keyboard.press("Enter");
  await t.click("New Notebook");
  await t.wait(300);
  await t.click("Back");
  await card(t).first().waitFor();
  assert.equal(await card(t).count(), 1, "the new notebook is in the folder");
  await t.page.locator(".side button", { hasText: "All" }).click();
  assert.equal(await card(t).count(), 2);
  await t.page.fill(".search input", "eigenvalues");
  assert.equal(await card(t).count(), 1, "text inside of PDFs is found");
  await t.page.fill(".search input", "");
  await t.click("Select");
  await t.click("Select All");
  await t.click("Move...");
  await t.click("Uni / Maths");
  await t.wait(200);
  assert.deepEqual(await t.page.evaluate(() => npp.library.docs.map((d) => d.folder)), ["Uni/Maths", "Uni/Maths"]);
  await t.click("Select");
  await t.click("Select All");
  await t.click("Delete");
  await t.wait(200);
  assert.equal(await card(t).count(), 0);
  await t.click("Undo");
  await t.wait(200);
  assert.equal(await card(t).count(), 2);
  await t.page.evaluate(() => npp.library.renameFolder("Uni/Maths", "Study"));
  assert.deepEqual(await t.page.evaluate(() => [npp.library.folders, npp.library.docs[0].folder]), [["Study"], "Study"]);
  await done(t);
}

export async function split_view_and_pages() {
  const t = await launch();
  await importPdf(t);
  await t.click("Back");
  await card(t).first().waitFor();
  await t.click("New");
  await t.click("Notebook");
  await t.wait(300);
  await t.click("More");
  await t.click("Side by Side...");
  await t.click("lecture");
  await t.wait(400);
  assert.equal(await t.page.locator(".pane").count(), 2);
  const box = await t.page.locator(".host").first().boundingBox();
  await t.pen(line(box.x + 100, box.y + 100, box.x + 200, box.y + 130));
  let s = await t.state();
  assert.equal(s.title, "Notebook", "touching a side makes it active");
  assert.equal(s.items.length, 1, "and draws there right away");
  await t.click("More");
  await t.click("Close Other Side");
  assert.equal(await t.page.locator(".pane").count(), 1);
  await t.click("Pages");
  await t.wait(300);
  assert.equal(await t.page.locator(".small").count(), 2);
  await t.click("Page 1 options");
  await t.click("Move Down");
  s = await t.state();
  assert.equal(s.items[0].p, s.pages[1].id, "drawings stay on their page");
  await t.click("Page 2 options");
  await t.click("Delete Page");
  assert.equal((await t.state()).items.length, 0);
  await t.click("Undo");
  assert.equal((await t.state()).items.length, 1);
  await done(t);
}

export async function locked_pdf_is_refused_politely() {
  const t = await launch();
  await choose(t, "Import", `${FILES}locked.pdf`);
  await t.page.waitForSelector(".dialog input");
  await t.page.keyboard.type("pw");
  await t.page.keyboard.press("Enter");
  await t.page.waitForSelector(".toast:has-text('without a password')");
  t.errors.length = 0;
  await done(t);
}
