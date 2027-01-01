// Tapping twice on an empty place: a small menu right there, with what one needs while writing, and
// the pen wheel with colors and settings, which stays open until one closes it in its middle.

import { icon } from "./icons.js";
import { PENS } from "./ink.js";
import { MARKS } from "./pieces.js";
import { readClipboard } from "./shell.js";
import { onSetting, settings } from "./settings.js";
import { button, h, palette, pickFiles, popover, toast } from "./ui.js";

/** Something to put a menu next to that is only a point. */
const at = (x, y) => ({ getBoundingClientRect: () => new DOMRect(x - 1, y - 14, 2, 28) });
const tile = (picture, label, action, props = {}) => button([typeof picture === "string" ? icon(picture) : picture, h("span", {}, label)], action, { class: "quick-tile", "aria-label": label, ...props });
const rows = (list, wide) => h("div", { class: "quick-grid", style: { gridTemplateColumns: `repeat(${wide}, 1fr)` } }, list.filter(Boolean));

/**
 * The menu. `point`: { x, y } on the screen; `at`: the same in the host of the editor, where new
 * things are put. `own` tells what was copied in the app: { items, time }
 */
export function quickMenu(ws, editor, point, spot, own) {
  const anchor = at(point.x, point.y), wide = innerWidth < 520 ? 3 : 6;
  /** Whatever the action brings lands where one tapped. */
  const land = (action) => async () => { entry.close(); editor.landAt(spot); await action(); };
  const files = (...how) => land(async () => { const chosen = await pickFiles(...how); if (chosen.length) await ws.insertFiles(chosen); editor.landing = null; });
  const go = (action) => () => { entry.close(); action(); };
  let entry = popover(anchor, () => rows([
    tile("image", "Photo", files("image/*")),
    tile("camera", "Camera", files("image/*", false, true)),
    tile("pdf", "File", files("*/*")),
    tile("all", "Paste", land(() => paste(ws, editor, own))),
    tile("pen", "Pen", go(() => openWheel(ws, point))),
    tile("more", "More", go(() => more())),
  ], wide));
  const tool = (name) => go(() => { editor.setTool(name); ws.showTools(); });
  const more = () => {
    const board = editor.doc.isBoard;
    entry = popover(anchor, () => rows([
      tile("text", "Text", go(() => { editor.setTool("text"); editor.placeText("text", spot.x, spot.y); ws.showTools(); })),
      tile("note", "Sticky Note", go(() => { editor.setTool("note"); editor.placeText("note", spot.x, spot.y); ws.showTools(); })),
      tile("eraser", "Eraser", tool("eraser")), tile("lasso", "Lasso", tool("lasso")), tile("shape", "Shape", tool("shape")), tile("tape", "Cover", tool("tape")),
      tile("room", "Make Room", tool("room")), tile("gate", "Circuit", tool("wire")),
      tile("zoomwrite", "Zoom Writing", go(() => { if (!ws.zoom) ws.toggleZoom(); const [wx, wy] = editor.toWorld(spot.x, spot.y); ws.zoom.moveTo({ x: wx, y: wy }); })), tile("nextline", "Next Line", go(() => ws.flow.next())),
      tile("box2", "Box", go(() => { editor.landAt(spot); ws.flow.boxMenu(anchor); })), tile("missed", "Missed It", go(() => { editor.landAt(spot); ws.flow.missed(); })),
      ...MARKS.map(([k, name, sign, color]) => tile(h("i", { class: "mark-sign", style: { background: color } }, sign), `Mark: ${name}`, go(() => { editor.landAt(spot); ws.marks.put(k); }))),
      tile("ruler", "Ruler", go(() => ws.toggleRuler())), tile("tidy", "Tidy Up", go(() => ws.flow.tidy())), tile("fold", "Fold", go(() => ws.flow.fold())),
      tile("formula", "Formula", land(() => ws.editFormula())), tile("table", "Table", land(() => ws.insertTable())), tile("graph", "Graph", land(() => ws.editGraph())),
      tile("element", "My Elements", go(() => { editor.landAt(spot); ws.elements(anchor); })),
      tile("book", "Catalogue", go(() => { ws.openFigures(); ws.showTools(); })), tile("calc", "Calculator", go(() => { ws.openCalculator(); ws.showTools(); })),
      tile("board", "From Library", land(() => ws.insertFromLibrary())), tile("check", "To-Do", go(() => ws.app.openTodo())),
      tile("undo", "Undo", go(() => editor.doc.undo()), { disabled: !editor.doc.undoStack.length }), tile("redo", "Redo", go(() => editor.doc.redo()), { disabled: !editor.doc.redoStack.length }),
      tile("select", "Select All", go(() => ws.selectAll())), tile("fit", board ? "Whole Board" : "Whole Page", go(() => editor.glide(editor.zoomedOut()))),
    ], innerWidth < 520 ? 4 : 6));
  };
  return entry;
}

/** What was copied last, here or in another app. */
export async function paste(ws, editor, own) {
  const other = await readClipboard().catch(() => null);
  if (own.items.length && !(other?.at > own.time)) return void editor.insert(own.items);
  if (other?.file) return ws.insertFiles([other.file]);
  if (other?.text) return void ws.insertText(other.text);
  toast("Nothing was copied yet. Select something and tap Copy, or copy text or a picture in another app.");
}

// The wheel ------------------------------------------------------------------------------------------------

const R = { middle: 36, inner: 94, outer: 156 }, SIZE = 2 * R.outer + 8, C = SIZE / 2;
const COLORS = { pen: ["#1e1e1e", "#1e66f5", "#d62828", "#2e9e44", "#f77f00", "#7c3aed"], marker: ["#ffe600", "#a5f28f", "#8fd8ff", "#ffb3d1", "#ffc078", "#d5b8ff"] };
const WIDTHS = { pen: [1, 2, 3.5], marker: [8, 16, 26] }, OPACITY = [1, 0.6, 0.3];
const TAU = 2 * Math.PI, place = (r, turn) => [C + r * Math.sin(turn * TAU), C - r * Math.cos(turn * TAU)];
/** A piece of a ring; turns are parts of a circle, clockwise from the top. */
const piece = (r1, r2, from, to) => { const p = (r, t) => place(r, t).map((v) => v.toFixed(1)).join(" "), big = to - from > 0.5 ? 1 : 0; return `M${p(r1, from)}L${p(r2, from)}A${r2} ${r2} 0 ${big} 1 ${p(r2, to)}L${p(r1, to)}A${r1} ${r1} 0 ${big} 0 ${p(r1, from)}Z`; };
const svg = (tag, props = {}, ...children) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(props)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v); e.append(...children.flat().filter(Boolean)); return e; };

let open = null;
export const wheelOpen = () => Boolean(open);
export const closeWheel = () => { open?.close(); return true; };

/** `look(color)` tells how an ink looks on the paper that is used. */
export function openWheel(ws, { x, y }, look = (c) => ws.inkLook(c)) {
  if (open) { open.move(x, y); return open; }
  const root = h("div", { class: "wheel", role: "group", "aria-label": "Pen Wheel" }), kept = () => ({ base: "fountain", second: "pencil", pen: COLORS.pen, marker: COLORS.marker, ...settings.wheel });
  const keep = (values) => { settings.wheel = { ...kept(), ...values }; };
  const tell = () => dispatchEvent(new Event("layers")); // the pen of Android may not draw here
  const spot = { x, y };

  /** One field: what a tap does, and what holding it does. */
  const field = (label, shape, action, { fill = null, on = false, marks = [], hold = null, group = "" } = {}) => {
    const part = svg("path", { d: shape, class: "field", ...(fill ? { style: `fill:${fill}` } : {}) }), g = svg("g", { role: "button", tabindex: 0, "aria-label": label, "aria-pressed": String(Boolean(on)), class: `${group}${on ? " on" : ""}` }, part, marks);
    let timer = null, held = false;
    g.addEventListener("pointerdown", (e) => { e.preventDefault(); held = false; if (hold) timer = setTimeout(() => { held = true; hold(g); }, 450); });
    for (const type of ["pointerup", "pointerleave", "pointercancel"]) g.addEventListener(type, () => clearTimeout(timer));
    g.addEventListener("contextmenu", (e) => { e.preventDefault(); if (hold && !held) { held = true; clearTimeout(timer); hold(g); } });
    g.addEventListener("click", () => { if (!held) action(g); held = false; });
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); action(g); } });
    return g;
  };
  const words = (text, r, turn, size = 11) => { const [px, py] = place(r, turn); return svg("text", { x: px, y: py, "font-size": size, "text-anchor": "middle", "dominant-baseline": "central" }, text); };
  const picture = (name, px, py, size = 22) => { const i = icon(name); for (const [k, v] of Object.entries({ x: px - size / 2, y: py - size / 2, width: size, height: size })) i.setAttribute(k, v); return i; };

  const show = () => {
    const { tool } = ws.editor, marker = tool === "marker", kind = marker ? "marker" : "pen", now = settings[kind], keepIt = kept(), third = keepIt.second;
    const use = (values, which = kind) => { settings[which] = { ...settings[which], ...values }; if (ws.editor.tool !== which) ws.editor.setTool(which); ws.showTools(); show(); };
    const isBase = !marker && settings.pen.k !== third, name = (k) => PENS[k].split(" ")[0];
    const choosePen = (slot) => (g) => { const b = g.getBoundingClientRect(); popover(at(b.x + b.width / 2, b.y + b.height / 2), (close) => Object.entries(PENS).map(([k, label]) => button([ws.sample({ ...settings.pen, k, w: 3.2 }, 110), h("span", { class: "text" }, label)], () => { close(); keep({ [slot]: k }); use({ k }, "pen"); }, { class: "entry", "aria-label": label }))); };
    const types = [
      [`${name(keepIt.base)} Pen`, "pen", name(keepIt.base), isBase, () => use({ k: keepIt.base }, "pen"), choosePen("base")],
      ["Highlighter", "marker", "Highlighter", marker, () => use({}, "marker"), null],
      [`${name(third)} Pen`, "penset", name(third), !marker && !isBase, () => use({ k: third }, "pen"), choosePen("second")],
    ];
    const colors = keepIt[kind], turn = (i) => [(i - 3) / 12 + 0.001, (i - 2) / 12 - 0.001], middle = (i) => (i - 2.5) / 12, inkOf = (c) => (marker ? c : look(c));
    const change = (i) => (g) => { const b = g.getBoundingClientRect(); popover(at(b.x + b.width / 2, b.y + b.height / 2), (close) => palette(colors[i], (c) => { keep({ [kind]: colors.map((o, k) => (k === i ? c : o)) }); close(); use({ c }); })); };
    const outer = colors.map((c, i) => field(`Color ${i + 1}`, piece(R.inner + 3, now.c === c ? R.outer + 3 : R.outer - 3, ...turn(i)), () => use({ c }), { fill: inkOf(c), on: now.c === c, hold: change(i), group: "ink", marks: now.c === c ? [svg("circle", { cx: place((R.inner + R.outer) / 2, middle(i))[0], cy: place((R.inner + R.outer) / 2, middle(i))[1], r: 6, class: "chosen" })] : [] }));
    const r = (R.inner + R.outer) / 2, dot = [4, 8, 13];
    WIDTHS[kind].forEach((w, n) => { const i = 6 + n; outer.push(field(["Thin", "Medium", "Thick"][n], piece(R.inner + 3, R.outer - 3, ...turn(i)), () => use({ w }), { on: Math.abs(now.w - w) < 0.01, marks: [svg("circle", { cx: place(r, middle(i))[0], cy: place(r, middle(i))[1], r: dot[n], class: "size", style: `fill:${inkOf(now.c)}` })] })); });
    if (marker) outer.push(field("Round Tip", piece(R.inner + 3, R.outer - 3, ...turn(9)), () => use({ tip: now.tip === "round" ? "flat" : "round" }), { on: now.tip === "round", marks: [words("Round", r, middle(9))] }));
    else { const o = now.o ?? 1, next = OPACITY[(OPACITY.findIndex((v) => Math.abs(v - o) < 0.06) + 1) % OPACITY.length]; outer.push(field(`Opacity ${Math.round(o * 100)} %`, piece(R.inner + 3, R.outer - 3, ...turn(9)), () => use({ o: next }), { on: o < 1, marks: [words(`${Math.round(o * 100)} %`, r, middle(9), 13)] })); }
    if (marker) outer.push(field("Straight", piece(R.inner + 3, R.outer - 3, ...turn(10)), () => use({ straight: !now.straight }), { on: now.straight, marks: [picture("line", ...place(r, middle(10)))] }));
    else outer.push(field("Clean Shapes", piece(R.inner + 3, R.outer - 3, ...turn(10)), () => { settings.holdShapes = !settings.holdShapes; toast(settings.holdShapes ? "Hold the pen still at the end of a line for a clean shape." : "Lines stay as you draw them."); show(); }, { on: settings.holdShapes, marks: [picture("shape", ...place(r, middle(10)))] }));
    outer.push(field("Pen Options", piece(R.inner + 3, R.outer - 3, ...turn(11)), (g) => { const b = g.getBoundingClientRect(); ws.penOptions(at(b.x + b.width / 2, b.y + b.height / 2), kind); }, { marks: [picture("sliders", ...place(r, middle(11)))] }));
    const inner = types.map(([label, pic, text, on, action, hold], i) => { const m = i / 3, side = [0, 1, -1][i]; return field(label, piece(R.middle + 3, R.inner, m - 1 / 6 + 0.003, m + 1 / 6 - 0.003), action, { on, hold, marks: [picture(pic, C + side * 55, C + (side ? 24 : -73)), svg("text", { x: C + side * 45, y: C + (side ? 47 : -52), "font-size": 10.5, "text-anchor": "middle", "dominant-baseline": "central" }, text)] }); });
    const heart = svg("g", { role: "button", tabindex: 0, "aria-label": "Close Pen Wheel", class: "heart" }, svg("circle", { cx: C, cy: C, r: R.middle }), picture("close", C, C - 5, 20), svg("path", { d: `M${C - 9} ${C + 17}h18M${C - 9} ${C + 21}h18`, class: "grip-lines" }));
    drag(heart);
    root.replaceChildren(svg("svg", { width: SIZE, height: SIZE, viewBox: `0 0 ${SIZE} ${SIZE}` }, svg("circle", { cx: C, cy: C, r: R.outer, class: "ground" }), outer, inner, heart));
  };

  /** The middle closes the wheel, or moves it. */
  const drag = (heart) => {
    let from = null;
    heart.addEventListener("pointerdown", (e) => { e.preventDefault(); heart.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, sx: spot.x, sy: spot.y, moved: false }; });
    heart.addEventListener("pointermove", (e) => { if (!from) return; if (!from.moved && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 7) return; from.moved = true; root.classList.add("dragged"); put(from.sx + e.clientX - from.x, from.sy + e.clientY - from.y); });
    heart.addEventListener("pointerup", () => { const was = from; from = null; root.classList.remove("dragged"); if (was && !was.moved) close(); else tell(); });
    heart.addEventListener("pointercancel", () => { from = null; root.classList.remove("dragged"); tell(); });
    heart.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") close(); });
  };
  const put = (px, py) => { const m = C + 4; spot.x = Math.max(m, Math.min(innerWidth - m, px)); spot.y = Math.max(m, Math.min(innerHeight - m, py)); root.style.transform = `translate(${Math.round(spot.x - C)}px, ${Math.round(spot.y - C)}px)`; };
  const off = onSetting((key) => { if (["pen", "marker", "tool", "holdShapes", "theme", "darkPages", "wheel"].includes(key)) queueMicrotask(() => open && show()); });
  const fit = () => put(spot.x, spot.y);
  const close = () => { if (!open) return; open = null; off(); removeEventListener("resize", fit); root.remove(); tell(); };
  if (!["pen", "marker"].includes(ws.editor.tool)) { ws.editor.setTool("pen"); ws.showTools(); }
  if (settings.pen.k !== kept().base && settings.pen.k !== kept().second) keep({ base: settings.pen.k });
  open = { close, move: (px, py) => { put(px, py); tell(); }, show };
  show();
  put(x, y);
  ws.root.append(root);
  addEventListener("resize", fit);
  tell();
  return open;
}
