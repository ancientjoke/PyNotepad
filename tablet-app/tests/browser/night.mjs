// Black notes, and PDFs of handwriting that look like them
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
/** A PDF as a note app exports it: lines of handwriting, nothing else. */
async function handwriting(name, { producer = "", creator = "", dark = false, text = false } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setProducer(producer || "PDF library");
  pdf.setCreator(creator);
  for (let n = 0; n < 2; n++) {
    const page = pdf.addPage([595, 842]);
    if (dark) page.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: rgb(0.08, 0.08, 0.1) });
    const ink = dark ? rgb(1, 1, 1) : rgb(0, 0, 0);
    for (let i = 0; i < 24; i++) page.drawSvgPath(`M ${60 + (i % 8) * 55} ${100 + Math.floor(i / 8) * 80} q 10 -20 20 0 t 20 0`, { x: 0, y: 842, borderColor: ink, borderWidth: 3 });
    page.drawSvgPath("M 60 60 L 400 60", { x: 0, y: 842, borderColor: rgb(0.85, 0.1, 0.1), borderWidth: 14 });
    if (text) page.drawText("Lecture notes, week 3", { x: 60, y: 300, size: 22, font: await pdf.embedFont(StandardFonts.Helvetica) });
  }
  const file = join(await mkdtemp(join(tmpdir(), "npp-")), name);
  await writeFile(file, await pdf.save());
  return file;
}
const open = async (t, file) => {
  await t.choose(() => t.click("Import"), file);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.page.waitForFunction(() => { const e = npp.workspace.editor, c = e.base.ctx.getImageData(0, 0, e.base.width, e.base.height).data; let n = 0; for (let i = 0; i < c.length; i += 4) if (c[i] > c[i + 1] + 60 && c[i] > c[i + 2] + 60) n++; return n > 50; }, null, { timeout: 8000 }).catch(() => {});
  await t.wait(300);
};
/** The most frequent color, and how much of the page is nearly white: [paper, white share] */
const colors = (t) => t.page.evaluate(() => { const e = npp.workspace.editor, r = e.doc.rects.get(e.doc.pages[0].id), [x, y] = e.toScreen(r.x, r.y), k = e.ratio, d = e.base.ctx.getImageData(Math.max(0, x * k + 10), (y + 20) * k, 500 * k, 500 * k).data, count = new Map(); let white = 0; for (let i = 0; i < d.length; i += 4) { const c = `${d[i]},${d[i + 1]},${d[i + 2]}`; count.set(c, (count.get(c) || 0) + 1); if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) white++; } return [[...count].sort((a, b) => b[1] - a[1])[0][0], white / (d.length / 4)]; });
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };

export async function pdfs_from_nebo_are_white_on_black() {
  const t = await launch({ pinned: false, width: 1280, height: 900 });
  for (const [name, options, black] of [["Nebo.pdf", { creator: "Nebo", producer: "MyScript", text: true }, true], ["Handwriting.pdf", {}, true], ["Slides.pdf", { text: true }, false], ["Dark.pdf", { creator: "Nebo", dark: true }, null]]) {
    await open(t, await handwriting(name, options));
    const [paper, white] = await colors(t);
    if (black) {
      assert.equal(paper, "0,0,0", name);
      assert.ok(white > 0.005 && white < 0.2, `${name}: white writing, ${white}`);
      // Red stays red, and one writes in white on it
      const red = await t.page.evaluate(() => { const e = npp.workspace.editor, r = e.doc.rects.get(e.doc.pages[0].id), [x, y] = e.toScreen(r.x + 200, r.y + 60); return [...e.base.ctx.getImageData(x * e.ratio, y * e.ratio, 1, 1).data]; });
      assert.ok(red[0] > red[1] + 40 && red[0] > red[2] + 40, `${name}: ${red}`);
      assert.equal(await t.page.evaluate(() => npp.workspace.editor.darkAt(npp.workspace.doc.pages[0].id, 10, 10)), true);
    } else if (black === false) assert.equal(paper, "255,255,255", name);
    else assert.ok(paper.split(",").every((v) => Number(v) < 40), `what is dark stays dark: ${paper}`);
    await t.click("Back");
    await t.wait(300);
  }
  await done(t);
}

export async function older_pdfs_and_the_switch() {
  const t = await launch({ pinned: false, width: 1280, height: 900 });
  await open(t, await handwriting("Old.pdf", { producer: "MyScript" }));
  // As it was stored by a version that did not know about it
  await t.page.evaluate(async () => { const { doc } = npp.workspace; doc.pages = doc.pages.map((p) => ({ ...p, pdf: { file: p.pdf.file, page: p.pdf.page } })); doc.changed(); await npp.saveAll(); });
  await t.page.reload();
  await t.page.locator(".card").first().click();
  await t.wait(1500);
  assert.equal((await colors(t))[0], "0,0,0");
  // Per PDF it can be switched off and on
  await t.click("More");
  await t.page.locator(".popover button", { hasText: "This PDF on Black" }).click();
  await t.wait(200);
  assert.equal((await colors(t))[0], "255,255,255");
  await t.click("Back");
  await t.wait(300);
  await t.page.locator(".card").first().click();
  await t.wait(900);
  assert.equal((await colors(t))[0], "255,255,255", "the choice is kept");
  // A page of it on a whiteboard goes along
  await t.click("More");
  await t.page.locator(".popover button", { hasText: "This PDF on Black" }).click();
  await t.click("Back");
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(250);
  await t.click("Insert");
  await t.click("Whiteboard or notes from my library...");
  await t.page.locator(".dialog .entry", { hasText: "Old" }).click();
  await t.click("Page 1");
  await t.page.locator(".picker .main").click();
  await t.wait(900);
  const [clip] = (await t.state()).items;
  assert.deepEqual([clip.t, clip.night], ["clip", true]);
  await done(t);
}

export async function notes_are_black_and_the_bar_is_part_of_the_edge() {
  const t = await launch({ pinned: false, width: 1366, height: 912 });
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(250);
  await t.pen(line(300, 400, 600, 400));
  await t.wait(100);
  assert.deepEqual([await t.color(300, 600), await t.color(450, 400)], [[0, 0, 0], [255, 255, 255]]);
  const bar = await t.page.evaluate(() => [".toolbar", ".corner-tl", ".corner-tr"].map((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(), c = getComputedStyle(e); return [r.top, c.borderTopLeftRadius, c.boxShadow]; }).concat([[document.querySelector(".toolbar").getBoundingClientRect().width === innerWidth]]));
  assert.deepEqual(bar, [[0, "0px", "none"], [0, "0px", "none"], [0, "0px", "none"], [true]]);
  await done(t);
}
