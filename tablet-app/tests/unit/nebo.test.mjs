import assert from "node:assert/strict";
import { test } from "node:test";
import { contentOf, openNebo } from "../../src/nebo.js";
import { neboFile, zipped } from "../neboFile.mjs";

const MM = 72 / 25.4, wave = (x, y, n = 30, force = 0.4) => Array.from({ length: n }, (_, i) => [x + i, y + 3 * Math.sin(i / 3), force]);
let count = 0;
const tools = { uid: () => `id${count++}`, black: "#1e1e1e", picture: async (blob) => ({ id: `p${count++}`, t: "image", file: blob.type }) };
const read = async (bytes, how) => { const [entry] = openNebo(bytes, "Circuits"); return contentOf(entry.read(), how, tools); };
const PEN = "-myscript-pen-brush: FountainPen; -myscript-pen-width: 0.625; color: #0065bdff;", FELT = "-myscript-pen-brush: FeltPen; -myscript-pen-width: 1.2; color: #000000ff;", LIGHT = "-myscript-pen-brush: FountainPen; -myscript-pen-width: 10; color: #fbbc0566;";

test("a board: places, colors, pens, highlighter", async () => {
  const strokes = [{ packed: wave(10, 20) }, { points: wave(50, 60, 20, 0) }, "erased", { packed: wave(0, 100, 40, 0) }];
  const { content, report } = await read(neboFile([{ id: "aaaaaaaa", ink: { strokes, tags: [[".STYLE", PEN, [[0, 0]]], [".STYLE", FELT, [[1, 2]]], [".STYLE", LIGHT, [[3, 3]]], ["LAYOUT_STROKES", "", [[0, 3]]]] } }]), "board");
  const [pen, felt, light] = content.items;
  assert.deepEqual([content.items.length, report.lines, report.unread], [3, 3, 0]);
  assert.deepEqual([pen.t, pen.k, pen.c, felt.k, felt.c, light.t, light.c], ["pen", "fountain", "#0065bd", "ball", "#1e1e1e", "marker", "#fbbc05"]);
  assert.ok(Math.abs(pen.pts[0] - 10 * MM) < 0.01 && Math.abs(pen.pts[1] - 20 * MM) < 0.01);
  const last = wave(10, 20)[29], end = pen.pts.slice(-3);
  assert.ok(Math.abs(end[0] - last[0] * MM) < 0.05 && Math.abs(end[1] - last[1] * MM) < 0.05, "the far end is right as well");
  assert.ok(Math.abs(pen.pts[2] - 0.4) < 0.01 && felt.pts[2] === 0.5);
  assert.ok(felt.w > 2 && felt.w < 4 && light.w > 15);
});

test("parts that were rubbed out stay away, and what was moved is where it went", async () => {
  const strokes = [{ packed: wave(0, 0, 31) }, { packed: wave(0, 50) }];
  const { content } = await read(neboFile([{ id: "aaaaaaaa", ink: { strokes, tags: [["LAYOUT_STROKES", "", [[0, 0, undefined, 10], [0, 1, 20]]]], moves: [[[[1, 1]], [1, 0, 100, 0, 1, -5]]] } }]), "board");
  assert.equal(content.items.length, 3);
  const [a, b, c] = content.items;
  assert.ok(Math.abs(a.pts.at(-3) - 10 * MM) < 0.05 && Math.abs(b.pts[0] - 20 * MM) < 0.05, "a gap from 10 to 20 mm");
  assert.ok(Math.abs(c.pts[0] - 100 * MM) < 0.05 && Math.abs(c.pts[1] - 45 * MM) < 0.05);
});

test("strokes of an unknown kind are skipped and counted, the others are read", async () => {
  const strokes = [{ packed: wave(0, 0) }, "strange", { packed: wave(0, 20) }, { points: wave(0, 40) }, "strange", { packed: wave(0, 60) }];
  const { content, report } = await read(neboFile([{ id: "aaaaaaaa", ink: { strokes, tags: [[".STYLE", PEN, [[5, 5]]], ["LAYOUT_STROKES", "", [[0, 5]]]] } }]), "board");
  assert.deepEqual([content.items.length, report.unread], [4, 2]);
  assert.equal(content.items[3].c, "#0065bd", "numbers of the strokes still fit");
  // At the end, and two in a row
  const end = await read(neboFile([{ id: "aaaaaaaa", ink: { strokes: [{ packed: wave(0, 0) }, "strange", "strange", { packed: wave(0, 20) }, { packed: wave(0, 30) }, "strange"], tags: [[".STYLE", PEN, [[4, 4]]], ["LAYOUT_STROKES", "", [[0, 5]]]] } }]), "board");
  assert.deepEqual([end.content.items.length, end.report.unread], [3, 3]);
});

test("pages keep their order and size, pictures their place", async () => {
  const picture = { "objects/abc/1.png": new Uint8Array([1, 2, 3]) };
  const pages = [{ id: "zzzzzzzz", ink: { strokes: [{ packed: wave(5, 5) }] }, objects: [{ url: "abc/1.png", mimeType: "image/png", x: 20, y: 30, width: 40, height: 60, transform: "half" }, { url: "video/7", mimeType: "video/mp4", x: 0, y: 0, width: 1, height: 1 }], files: picture }, { id: "aaaaaaaa", ink: { strokes: [{ packed: wave(5, 9) }, { packed: wave(5, 200) }] } }];
  const { content, report } = await read(neboFile(pages), "notebook"), [first] = content.items;
  assert.deepEqual(content.pages.map((p) => content.items.filter((i) => i.p === p.id).length), [2, 2]);
  assert.deepEqual([first.t, first.file, Math.round(first.w / MM), Math.round(first.h / MM)], ["image", "image/png", 20, 30]);
  assert.ok(content.pages[1].h >= 200 * MM, "long pages have room for everything");
  assert.equal(report.unread, 1, "the film cannot be shown");
  const sized = await read(neboFile(pages, { "iink-user-metadata": { kobo: { geometry: { width: 1264, height: 1680 }, dpi: { x: 300, y: 300 } } } }), "notebook");
  assert.equal(sized.content.pages[0].w, Math.ceil((1264 / 300) * 72));
  const board = await read(neboFile(pages), "board");
  assert.deepEqual(board.content.items.filter((i) => i.t === "title").map((i) => i.text), ["Circuits, page 1", "Circuits, page 2"]);
});

test("a library with many notes, and files that are something else", () => {
  const one = neboFile([{ id: "aaaaaaaa", ink: { strokes: [{ packed: wave(1, 1) }] } }]);
  const notes = openNebo(zipped({ "Physics/Boards/Filters.nebo": one, "Physics/Lecture 2.nebo": one, "library.json": new Uint8Array([123, 125]) }), "Backup");
  assert.deepEqual(notes.map((n) => [n.title, n.folder]), [["Filters", "Boards"], ["Lecture 2", "Physics"]]);
  assert.equal(notes[0].read().pages.length, 1);
  assert.equal(openNebo(zipped({ "a.txt": new Uint8Array(3) }), "x").length, 0);
  assert.throws(() => openNebo(new Uint8Array([1, 2, 3, 4]), "x"));
});
