import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const board = async (options) => {
  const t = await launch(options);
  await t.click("New Whiteboard");
  await t.wait(300);
  return t;
};
const openPicker = async (t, files) => {
  await t.click("Insert");
  await t.choose(() => t.click("PDF: pages or snippets..."), files);
  await t.page.waitForSelector(".picker .page");
};
const add = async (t) => {
  await t.page.locator(".picker .main").click();
  await t.page.waitForSelector(".picker", { state: "detached" });
  await t.wait(500);
};
/** Number of pages of every stored PDF file. */
const stored = (t) => t.page.evaluate(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("notepadppp"); q.onsuccess = () => r(q.result); });
  const files = await new Promise((r) => { const q = db.transaction("files").objectStore("files").getAll(); q.onsuccess = () => r(q.result); });
  return Promise.all(files.map(async (f) => ((await f.blob.text()).match(/\/Type\s*\/Page\b/g) || []).length || f.blob.size));
});
const saved = async (t, name) => {
  await t.click("Share");
  const [file] = await Promise.all([t.page.waitForEvent("download"), t.click(name)]);
  const path = join(mkdtempSync(join(tmpdir(), "npp-")), "out.pdf");
  await file.saveAs(path);
  return path;
};
// Not blocking: other tests run at the same time, and their pens must not seem to rest
const python = async (code, ...args) => (await promisify(execFile)("python3", ["-c", `import sys, json\nimport pymupdf\n${code}`, ...args])).stdout.trim();

export async function selected_pages_go_on_the_board() {
  const t = await board();
  await openPicker(t, `${FILES}lecture.pdf`);
  await t.page.fill(".picker input[type=text]", "2-3");
  await t.page.keyboard.press("Tab");
  await t.click("Page 3"); // taken away again
  await add(t);
  const s = await t.state();
  assert.deepEqual(s.items.map((i) => [i.t, i.w, i.crop]), [["clip", 595, undefined]]);
  assert.match(s.items[0].words, /Eigenvalues/);
  assert.equal(await t.page.evaluate(() => npp.workspace.doc.find("eigenvectors").length), 1, "its text is found");
  assert.equal((await stored(t)).length, 1);
  const pages = await t.page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open("notepadppp"); q.onsuccess = () => r(q.result); });
    const [file] = await new Promise((r) => { const q = db.transaction("files").objectStore("files").getAll(); q.onsuccess = () => r(q.result); });
    return [...new Uint8Array(await file.blob.arrayBuffer())];
  });
  assert.equal(await python("d = pymupdf.open(stream=bytes(json.load(open(sys.argv[1]))), filetype='pdf'); print(len(d))", write(pages)), "1", "only the chosen page is stored");
  await done(t);
}

function write(bytes) {
  const path = join(mkdtempSync(join(tmpdir(), "npp-")), "bytes.json");
  execFileSync("python3", ["-c", "import sys; open(sys.argv[1], 'w').write(sys.stdin.read())", path], { input: JSON.stringify(bytes) });
  return path;
}

export async function snippets_keep_only_their_part_and_stay_sharp() {
  const t = await board();
  await openPicker(t, [`${FILES}lecture.pdf`, `${FILES}rotated.pdf`]);
  await t.click("Snippets");
  await t.wait(500);
  const host = await t.page.locator(".picker .host").boundingBox();
  const place = (x, y) => t.page.evaluate(() => 0).then(() => [host.x + host.width / 2 + (x - 297.5) * ((host.width - 24) / 595), host.y + 14 + y * ((host.width - 24) / 595)]);
  const [ax, ay] = await place(60, 50), [bx, by] = await place(300, 100);
  await t.pen(line(ax, ay, bx, by));
  await t.pen(line(ax, by + 60, bx, by + 160)); // a second one ...
  await t.pen([[ax + 30, by + 90], [ax + 30, by + 90]]); // ... that is removed again
  // Something from the second file as well
  await t.page.selectOption(".picker select", "1");
  await t.wait(400);
  await t.pen(line(host.x + 200, host.y + 60, host.x + 700, host.y + 260));
  await t.click("Row");
  await add(t);
  const s = await t.state();
  assert.equal(s.items.length, 2);
  const [first, second] = s.items;
  assert.ok(Math.abs(first.crop.x - 60) < 2 && Math.abs(first.crop.w - 240) < 2 && Math.abs(first.crop.h - 50) < 2, JSON.stringify(first.crop));
  assert.equal(first.words, "Lecture page 1");
  assert.ok(second.x > first.x + first.w && Math.abs(second.y - first.y) < 1, "side by side");
  // Far zoomed in, the letters are drawn anew instead of being stretched
  await t.page.evaluate((id) => { const { editor } = npp.workspace, i = npp.workspace.doc.items.find((n) => n.id === id); editor.select([]); editor.view = editor.viewFor({ x: i.x, y: i.y, w: 60, h: 40 }, 10, 10); editor.redraw(); }, first.id);
  await t.wait(600);
  const edges = await t.page.evaluate(() => {
    const { base } = npp.workspace.editor, { data } = base.ctx.getImageData(0, 0, base.width, base.height);
    let dark = 0, gray = 0;
    for (let i = 0; i < data.length; i += 4) { if (data[i] < 60) dark++; else if (data[i] < 200) gray++; }
    return gray / dark;
  });
  assert.ok(edges < 0.25, `share of blurred edges: ${edges.toFixed(2)}`);
  const path = await saved(t, "Save as PDF...");
  const [text, drawn] = JSON.parse(await python("p = pymupdf.open(sys.argv[1])[0]; print(json.dumps([p.get_text(clip=p.rect), len(p.get_images())]))", path));
  assert.match(text, /Lecture page 1/);
  assert.equal(drawn, 0, "text stays text, no pictures");
  await done(t);
}

export async function pieces_of_rotated_pages_export_correctly() {
  const t = await board();
  await openPicker(t, `${FILES}rotated.pdf`);
  await t.click("All");
  await t.click("Column");
  await add(t);
  const s = await t.state();
  assert.deepEqual([s.items.filter((i) => i.t === "clip").length, s.items.at(-1).text], [4, "rotated"], "four pages with their name above them");
  // What the PDF looks like has to match what the board looks like
  const path = await saved(t, "Save as PDF...");
  const result = JSON.parse(await python(`
p = pymupdf.open(sys.argv[1])[0]
print(json.dumps([[w[4], w[0], w[1], w[2], w[3]] for w in p.get_text("words") if w[4].isdigit()]))`, path));
  const box = s.items.reduce((b, i) => ({ x: Math.min(b.x, i.x), y: Math.min(b.y, i.y) }), { x: Infinity, y: Infinity });
  const reference = JSON.parse(await python(`
d = pymupdf.open(sys.argv[1]); out = []
for p in d:
    w = [w for w in p.get_text("words") if w[4].isdigit()][0]; r = pymupdf.Rect(w[:4]) * p.rotation_matrix
    out.append([w[4], r.x0, r.y0])
print(json.dumps(out))`, `${FILES}rotated.pdf`));
  for (const [i, [angle, x, y]] of reference.entries()) {
    const item = s.items[i], word = result.find(([name]) => name === angle), want = [item.x - box.x + 30 + x, item.y - box.y + 30 + y];
    assert.ok(Math.hypot(word[1] - want[0], word[2] - want[1]) < 3, `${angle}: ${word.slice(1, 3)} instead of ${want}`);
  }
  await done(t);
}

export async function snippet_of_open_pdf_with_notes_to_whiteboard_and_back() {
  const t = await launch();
  await t.choose(() => t.click("Import"), `${FILES}lecture.pdf`);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(500);
  const [x, y] = await t.at(80, 70);
  await t.pen(line(x, y, x + 100, y + 10));
  await t.click("Snippet");
  const [ax, ay] = await t.at(60, 50), [bx, by] = await t.at(320, 140);
  await t.pen(line(ax, ay, bx, by));
  await t.click("Put on a whiteboard...");
  await t.page.waitForSelector(".toast:has-text('Added to')");
  await t.page.locator(".toast button").click();
  await t.wait(700);
  let s = await t.state();
  assert.equal(s.title, "Whiteboard");
  assert.deepEqual(s.items.map((i) => i.t), ["clip", "pen"], "the notes on it come along");
  assert.equal((await stored(t)).length, 1, "the PDF is not stored a second time");
  // Moving the piece moves the notes on it
  await t.click("Lasso Select");
  const [px, py] = await t.at(s.items[0].x + 220, s.items[0].y + 70);
  await t.wait(500);
  await t.pen([[px, py], [px, py]]);
  await t.pen(line(px, py, px + 90, py + 60));
  const after = await t.state();
  assert.ok(after.items[0].x > s.items[0].x + 20 && Math.abs(after.items[1].pts[0] - s.items[1].pts[0] - (after.items[0].x - s.items[0].x)) < 0.5);
  await t.click("More for Selection");
  await t.click("Open Its PDF");
  await t.wait(500);
  assert.equal((await t.state()).title, "lecture");
  await t.click("Back to Whiteboard");
  await t.wait(500);
  assert.equal((await t.state()).title, "Whiteboard");
  await done(t);
}

export async function pieces_in_a_notebook() {
  const t = await launch();
  await t.click("New Notebook");
  await t.wait(300);
  await openPicker(t, `${FILES}lecture.pdf`);
  await t.click("Page 2");
  await add(t);
  let s = await t.state();
  assert.equal(s.pages.length, 2);
  assert.ok(s.pages[1].pdf, "whole pages become pages to write on");
  await openPicker(t, `${FILES}lecture.pdf`);
  await t.click("Snippets");
  await t.wait(400);
  const host = await t.page.locator(".picker .host").boundingBox();
  await t.pen(line(host.x + 60, host.y + 60, host.x + host.width - 60, host.y + 300));
  await add(t);
  s = await t.state();
  const [item] = s.items, page = s.pages.find((p) => p.id === item.p);
  assert.ok(item.t === "clip" && item.x >= 0 && item.x + item.w <= page.w, "fits on the page");
  // Cropping it further
  await t.click("Crop");
  await t.wait(400);
  const area = await t.page.locator(".picker .host").boundingBox();
  await t.pen(line(area.x + area.width / 2 - 100, area.y + 100, area.x + area.width / 2 + 100, area.y + 200));
  await t.wait(200);
  const cropped = (await t.state()).items[0];
  assert.ok(cropped.crop.w < item.crop.w && cropped.w < item.w);
  await done(t);
}

export async function recording_sound() {
  const t = await launch();
  await t.click("New Notebook");
  await t.wait(300);
  await t.click("Insert");
  await t.click("Record sound");
  await t.wait(1200);
  const [x, y] = await t.at(100, 120);
  await t.pen(line(x, y, x + 100, y));
  await t.click("Stop recording");
  await t.page.waitForSelector(".toast:has-text('Recording saved')");
  const [audio, ink] = await t.page.evaluate(() => [npp.workspace.doc.audio, npp.workspace.doc.items[0].a]);
  assert.equal(audio.length, 1);
  assert.ok(audio[0].length > 1);
  assert.equal(ink[0], audio[0].id, "the ink knows when it was written");
  await t.click("Lasso Select");
  await t.pen([[x + 50, y], [x + 50, y]]);
  await t.click("Play");
  await t.page.waitForSelector(".player");
  await t.click("Close Player");
  await done(t);
}

export async function many_pages_can_be_chosen() {
  const t = await board();
  const path = join(mkdtempSync(join(tmpdir(), "npp-")), "long.pdf");
  await python("d = pymupdf.open()\nfor i in range(120): d.new_page().insert_text((72, 80), f'Page {i + 1}', fontsize=24)\nd.save(sys.argv[1])", path);
  await openPicker(t, path);
  const layout = await t.page.evaluate(() => { const c = [...document.querySelectorAll(".picker .page")].map((p) => p.getBoundingClientRect()); return { height: c[0].height, overlap: c.some((a, i) => c.slice(i + 1, i + 14).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)) }; });
  assert.ok(layout.height > 150 && !layout.overlap, JSON.stringify(layout));
  await t.click("Page 1");
  await t.page.locator('.picker .page[aria-label="Page 90"]').click();
  await add(t);
  assert.deepEqual((await t.state()).items.map((i) => i.t), ["clip", "clip", "title"]);
  await done(t);
}

export async function pdfs_are_drawn_with_and_without_their_own_thread() {
  const seen = [];
  for (const shell of [null, () => { delete window.OffscreenCanvas; }, () => { const Real = window.Worker; window.Worker = class { constructor(url, options) { if (!/pdfpaint/.test(url)) return new Real(url, options); } postMessage() {} terminate() {} }; }]) {
    const t = await launch({ width: 900, height: 700, shell });
    const threads = [];
    t.page.on("worker", (w) => threads.push(w.url().split("/").pop()));
    await t.choose(() => t.click("Import"), `${FILES}lecture.pdf`);
    await t.page.waitForSelector(".workspace:not([hidden])");
    const dark = () => t.page.evaluate(() => { const { base } = npp.workspace.editor, d = base.ctx.getImageData(0, 150, base.width, 400).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 90) n++; return n; });
    let ink = 0;
    for (let i = 0; i < 60 && ink < 100; i++) { await t.wait(200); ink = await dark(); }
    seen.push([ink, threads.includes("pdfpaint.js")]);
    assert.deepEqual(t.errors, []);
    await t.close();
  }
  assert.deepEqual(seen.map(([, thread]) => thread), [true, false, false], "only the first one has the thread");
  const [first] = seen[0];
  assert.ok(first > 100 && seen.every(([ink]) => Math.abs(ink - first) < first * 0.06), `the same picture: ${JSON.stringify(seen)}`);
}
