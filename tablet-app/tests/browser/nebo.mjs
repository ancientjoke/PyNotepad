import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "../helpers.mjs";
import { neboFile, zipped } from "../neboFile.mjs";

const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const file = (name, bytes) => { const path = join(mkdtempSync(join(tmpdir(), "npp-")), name); writeFileSync(path, bytes); return path; };
const wave = (x, y, n = 40, force = 0.4) => Array.from({ length: n }, (_, i) => [x + i, y + 4 * Math.sin(i / 4), force]);
const style = (color, brush = "FeltPen", width = 0.8) => `-myscript-pen-brush: ${brush}; -myscript-pen-width: ${width}; color: ${color};`;
const ink = { strokes: [{ packed: wave(20, 30) }, { packed: wave(20, 60) }, { packed: wave(20, 60, 40, 0) }], tags: [[".STYLE", style("#000000ff"), [[0, 0]]], [".STYLE", style("#c60c30ff", "FountainPen"), [[1, 1]]], [".STYLE", style("#fbbc0566", "FountainPen", 8), [[2, 2]]], ["LAYOUT_STROKES", "", [[0, 2]]]] };

export async function nebo_boards_become_whiteboards() {
  const t = await launch({ dark: true, pinned: false });
  await t.click("New");
  await t.click("Notes from Nebo...");
  await t.choose(() => t.click("Choose Files"), file("Op amps.nebo", neboFile([{ id: "abcdefgh", ink }])));
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(500);
  let s = await t.state();
  assert.deepEqual([s.title, s.pages.length, s.items.map((i) => [i.t, i.c])], ["Op amps", 0, [["pen", "#1e1e1e"], ["pen", "#c60c30"], ["marker", "#fbbc05"]]]);
  // It is ink like any other: it can be seen, erased, and that can be undone
  const [x, y] = await t.at((40 * 72) / 25.4, ((30 + 4 * Math.sin(5)) * 72) / 25.4);
  const seen = await t.page.evaluate(([px, py]) => { const { editor } = npp.workspace, r = editor.ratio, d = editor.base.ctx.getImageData(px * r - 6, py * r - 6, 12, 12).data; return Math.max(...d.filter((_, i) => i % 4 === 0)); }, [x, y]);
  assert.ok(seen > 200, `black ink is light on a dark board: ${seen}`);
  await t.click("Eraser");
  await t.pen([[x, y - 20], [x, y], [x, y + 20]]);
  assert.equal((await t.state()).items.length, 2);
  await t.click("Undo");
  await t.click("Back");
  await t.page.locator(".card", { hasText: "Op amps" }).click();
  await t.wait(300);
  s = await t.state();
  assert.equal(s.items.length, 3);
  // Into the board that is open
  await t.click("Insert");
  await t.choose(() => t.click("Nebo file or SVG..."), file("More.nebo", neboFile([{ id: "abcdefgh", ink }])));
  await t.wait(500);
  s = await t.state();
  assert.deepEqual([s.items.length, s.selected.length], [6, 3]);
  await done(t);
}

export async function a_whole_nebo_library() {
  const t = await launch(), one = neboFile([{ id: "abcdefgh", ink }]), two = neboFile([{ id: "abcdefgh", ink }, { id: "ijklmnop", ink: { strokes: ["strange", { packed: wave(5, 5) }], tags: [["LAYOUT_STROKES", "", [[0, 1]]]] } }]);
  await t.choose(() => t.click("Import"), file("Library.nebobackup", zipped({ "Signals/Fourier.nebo": one, "Signals/Laplace.nebo": two, "Old/Broken.nebo": new Uint8Array([1, 2, 3, 4, 5]), "Old/Skip me.nebo": one })));
  await t.page.getByRole("checkbox", { name: "Skip me  (Old)" }).uncheck();
  await t.page.locator(".dialog").getByRole("button", { name: "Import", exact: true }).click();
  const report = t.page.locator(".dialog .help");
  await report.waitFor();
  assert.match(await report.textContent(), /7 lines were imported\. 1 parts.*Broken/s);
  await t.click("OK");
  const docs = await t.page.evaluate(() => npp.library.docs.map((d) => [d.title, d.kind, d.folder]).sort());
  assert.deepEqual(docs, [["Fourier", "board", "Signals"], ["Laplace", "notebook", "Signals"]]);
  await done(t);
}

export async function drawings_as_svg_can_be_edited() {
  const t = await launch(), svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="100mm" viewBox="0 0 200 100"><style>.pen{fill:none;stroke:#0065bd;stroke-width:1}</style><rect width="200" height="100" fill="white"/>
    <g transform="translate(10 10)"><path class="pen" d="M0 0c10 0 10 10 20 10s10-10 20-10"/><path d="M0 30L40 30L40 31L0 31Z" fill="#000"/><path d="M0 50h40" stroke="#fbbc05" stroke-width="8" stroke-opacity=".4" fill="none"/></g>
    <text x="100" y="20" font-size="6">Filter</text><image x="100" y="40" width="20" height="20" href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="/><circle cx="150" cy="50" r="10" fill="none" stroke="red" stroke-width=".5"/></svg>`;
  await t.choose(() => t.click("Import"), file("Board.svg", svg));
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(400);
  const { items, title } = await t.state(), mm = 72 / 25.4;
  assert.deepEqual([title, items.map((i) => i.t)], ["Board", ["image", "pen", "fig", "marker", "text", "pen"]]);
  const [image, curve, outline, light, text, ring] = items;
  assert.ok(Math.abs(curve.pts[0] - 10 * mm) < 0.1 && Math.abs(curve.pts.at(-3) - 50 * mm) < 0.1 && curve.c === "#0065bd", "a line is a stroke at its place");
  assert.ok(Math.abs(outline.w - 40 * mm) < 0.1 && outline.c === "#1e1e1e" && light.c === "#fbbc05" && Math.abs(image.w - 20 * mm) < 0.1 && text.text === "Filter");
  const far = ring.pts.filter((_, i) => i % 3 === 0);
  assert.ok(Math.abs(Math.max(...far) - 160 * mm) < 0.2 && Math.abs(Math.min(...far) - 140 * mm) < 0.2, "circles are round");
  await done(t);
}
