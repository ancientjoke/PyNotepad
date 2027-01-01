// Everything that can be a button in a bar of one's own: name, short name, picture, what it does,
// and whether it is switched on. The layout editor offers them, see designer.js.

import { KINDS } from "./boxes.js";
import { icon } from "./icons.js";
import { MARKS } from "./pieces.js";
import { settings } from "./settings.js";
import { button, h, pickFiles, toast } from "./ui.js";
import { closeWindow, isOpen } from "./windows.js";

const files = (...how) => async (ws) => { const chosen = await pickFiles(...how); if (chosen.length) await ws.insertFiles(chosen); };
const opens = (id, open) => [(ws) => { open(ws); ws.showTools(); }, () => isOpen(id)];
const tool = (name) => [(ws) => ws.choose(name), (ws) => ws.editor?.tool === name];
const zoomed = (by) => (ws) => { const e = ws.editor; e.zoomAt(e.view.scale * by, e.width / 2, e.height / 2); e.quick(); e.rest(); };

export const GROUPS = ["Writing", "Boxes", "Marks", "Tools", "Insert", "Page", "Windows"];
const LIST = {
  Writing: {
    zoom: ["Zoom Writing", "Zoom", "zoomwrite", (ws) => ws.toggleZoom(), (ws) => Boolean(ws.zoom)],
    next: ["Next Line", "Next Line", "nextline", (ws) => ws.flow.next()],
    wheel: ["Pen Wheel", "Wheel", "wheel", (ws) => ws.openWheel()],
    undo: ["Undo", "Undo", "undo", (ws) => ws.doc.undo()], redo: ["Redo", "Redo", "redo", (ws) => ws.doc.redo()],
    pin: ["Pin", "Pin", "pin", (ws) => { const items = ws.editor.selected(); if (items.length) { ws.pins.add(items); ws.editor.select([]); } else { ws.choose("lasso"); toast("Draw around what you want to pin, then tap Pin again."); } }],
    swap: ["Last Tool", "Last Tool", "again", (ws) => ws.swapTool()],
    tidy: ["Tidy Up", "Tidy Up", "tidy", (ws) => ws.flow.tidy()], fold: ["Fold", "Fold", "fold", (ws, b) => ws.flow.foldChoice(b)], ruler: ["Ruler", "Ruler", "ruler", (ws) => ws.toggleRuler(), (ws) => Boolean(ws.ruler)],
    helpers: ["Note Helpers", "Helpers", "bolt", (ws, b) => ws.flow.menu(b)],
  },
  Boxes: {
    ...Object.fromEntries(KINDS.map(([id, n, c]) => [id, [n, n === "Definition" ? "Def." : n, "box2", (ws) => ws.flow.box(id), null, c]])),
    box: ["Other Box", "Box", "plus", (ws, b) => ws.flow.boxMenu(b)],
    missed: ["Missed It", "Missed", "missed", (ws) => ws.flow.missed(), null, "#ff9f45"],
    record: ["Record Sound", "Record", "mic", (ws) => ws.flow.record(), (ws) => Boolean(ws.recorder.active)],
    nextgap: ["Next Gap", "Next Gap", "next", (ws) => ws.flow.nextGap()], boxes: ["All Boxes", "All Boxes", "list", ...opens("boxes", (ws) => (isOpen("boxes") ? closeWindow("boxes") : ws.flow.overview()))],
  },
  Marks: {
    ...Object.fromEntries(MARKS.map(([k, n, , c]) => [`mark${k}`, [`Mark: ${n}`, n, { ask: "hint", exam: "exam", do: "check" }[k], (ws) => ws.marks.put(k), null, c]])),
    beside: ["Tap beside Lines", "Beside", "list", (ws) => { ws.editor.setTool("mark"); ws.showTools(); }, (ws) => ws.editor?.tool === "mark"], marks: ["All Marks", "All Marks", "list", ...opens("marks", (ws) => ws.marks.window.open(true))], highlights: ["Marked Text", "Marked", "marker", ...opens("highlights", (ws) => ws.highlights.window.open(true))],
    card: ["Make a Card", "Card", "cardask", (ws) => ws.flow.card()], learn: ["Learn Cards", "Learn", "cards", (ws) => ws.app.cards.open()],
  },
  Tools: {
    pen: ["Pen", "Pen", "pen", ...tool("pen")], marker: ["Marker", "Marker", "marker", ...tool("marker")], eraser: ["Eraser", "Eraser", "eraser", ...tool("eraser")], lasso: ["Lasso Select", "Lasso", "lasso", ...tool("lasso")],
    shape: ["Shape", "Shape", "shape", ...tool("shape")], text: ["Text", "Text", "text", ...tool("text")], note: ["Note", "Note", "note", ...tool("note")], tape: ["Cover", "Cover", "tape", ...tool("tape")],
    room: ["Make Room", "Room", "room", ...tool("room")], wire: ["Circuit", "Circuit", "wire", ...tool("wire")], laser: ["Pointer", "Pointer", "laser", ...tool("laser")], hand: ["Hand", "Hand", "hand", ...tool("hand")],
  },
  Insert: {
    photo: ["Photo", "Photo", "image", files("image/*")], camera: ["Camera", "Camera", "camera", files("image/*", false, true)], file: ["File", "File", "pdf", files("*/*")], paste: ["Paste", "Paste", "paste", (ws) => ws.paste()],
    latex: ["Formula (LaTeX)", "LaTeX", "formula", (ws) => ws.editFormula()], table: ["Table", "Table", "table", (ws) => ws.insertTable()], graph: ["Graph", "Graph", "graph", (ws) => ws.editGraph()], elements: ["My Elements", "Elements", "element", (ws, b) => ws.elements(b)],
    library: ["From the Library", "Library", "board", (ws) => ws.insertFromLibrary()],
  },
  Page: {
    addpage: ["New Page", "New Page", "plus", (ws) => ws.newPage()], whole: ["Whole Page or Board", "Whole", "fit", (ws) => ws.editor.glide(ws.editor.zoomedOut())], larger: ["Zoom In", "Larger", "plus", zoomed(1.25)], smaller: ["Zoom Out", "Smaller", "minus", zoomed(0.8)],
    find: ["Find", "Find", "search", (ws, b) => ws.find(b)], calm: ["Hide Tools", "Hide", "eye", (ws) => ws.setCalm(true)], dark: ["Dark Pages", "Dark", "bulb", () => { settings.darkPages = !settings.darkPages; }, () => settings.darkPages], share: ["Share", "Share", "share", (ws, b) => ws.shareMenu(b)],
  },
  Windows: {
    calc: ["Calculator", "Calc", "calc", ...opens("calculator", (ws) => ws.openCalculator())], catalogue: ["Catalogue", "Catalogue", "book", ...opens("figures", (ws) => ws.openFigures())], todo: ["To-Do", "To-Do", "check", (ws) => ws.app.openTodo()],
    side: ["PDF Beside", "PDF", "sidepdf", (ws) => ws.toggleSide(), (ws) => ws.panes.some((p) => p.side)], split: ["Side by Side", "Split", "split", (ws) => ws.split()],
  },
};
export const ACTIONS = Object.fromEntries(Object.values(LIST).flatMap((g) => Object.entries(g)));
export const actionsOf = (group) => Object.keys(LIST[group]);

/** What such a button looks like; `names`: with its short name below. */
export function actionFace(id, names = true) {
  const [, short, picture, , , color] = ACTIONS[id], image = icon(picture);
  if (color) image.style.color = color;
  return [image, names && h("span", {}, short)];
}

export function actionButton(ws, id, names) {
  const [label, , , run, on] = ACTIONS[id], active = Boolean(on?.(ws));
  return button(actionFace(id, names).filter(Boolean), (e) => run(ws, e.currentTarget), { class: active ? "on" : "", "aria-label": label, title: label, "data-action": id, ...(on ? { "aria-pressed": String(active) } : {}) });
}
