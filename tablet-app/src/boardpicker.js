// Take over another whiteboard: look at it, cut off what is not needed, check it, add it.
// Everything that was cut off is shown at the side and comes back on its own.

import { boxOf, chunksOf, pictureOfItems, within } from "./chunks.js";
import { Doc } from "./doc.js";
import { Editor } from "./editor.js";
import { grow, uid } from "./geometry.js";
import { onPdfPicture } from "./pdf.js";
import { settings } from "./settings.js";
import { button, h, iconButton, layer, segments } from "./ui.js";

const TAKEN = "#4c8dff", AWAY = "#e5534b";

/** Resolves to { items, where }, { card: true } or null. `target` is the name of the board it goes to. */
export const pickFromBoard = (doc, target, links) => new Promise((resolve) => new BoardPicker(doc, target, links, resolve));

class BoardPicker {
  constructor(doc, target, links, resolve) {
    Object.assign(this, { doc, target, links, result: null, way: "cut", where: "beside", checking: false });
    // Frames and doors of exams mean nothing on another whiteboard
    this.items = doc.items.filter((i) => !i.q && !i.of).map(({ sheet, question, ...i }) => i);
    this.chunks = chunksOf(this.items);
    this.removed = []; // [{ id, items }]
    this.past = [];
    this.future = [];
    this.view = new Doc({ id: `pick-${uid()}`, kind: "board", title: doc.meta.title, ground: "none" }, { layout: "board", pages: [], items: [] });
    this.head = h("div", { class: "bar" });
    this.tools = h("div", { class: "bar tools" });
    this.side = h("aside", { class: "side away", "aria-label": "Cut off" });
    this.host = h("div", { class: "host" });
    this.root = h("section", { class: "picker", role: "dialog", "aria-label": "Take from a whiteboard" }, this.head, this.tools, h("div", { class: "body" }, this.host, this.side));
    this.entry = layer(this.root, () => { this.stop?.(); this.editor.destroy(); resolve(this.result); });
    this.editor = new Editor(this.host, links, { snip: (_, box) => this.area(box), tap: (item) => { this.tapped(item); return true; } });
    this.editor.temporary = true;
    this.editor.tool = "snip";
    this.show();
    this.editor.open(this.view);
    this.editor.view = this.editor.viewFor(boxOf(this.items) || { x: 0, y: 0, w: 100, h: 100 }, 40, 1.5);
    this.editor.redraw();
    this.stop = onPdfPicture(() => this.side.querySelectorAll("canvas").forEach((c) => c.draw?.()));
  }

  get gone() {
    return new Set(this.removed.flatMap((r) => r.items.map((i) => i.id)));
  }

  get kept() {
    const { gone } = this;
    return this.items.filter((i) => !gone.has(i.id));
  }

  change(removed) {
    this.past.push(this.removed);
    this.future = [];
    this.removed = removed.filter((r) => r.items.length);
    this.show();
  }

  step(from, to) {
    if (!from.length) return;
    to.push(this.removed);
    this.removed = from.pop();
    this.show();
  }

  cut(items) {
    const { gone } = this, more = items.filter((i) => !gone.has(i.id));
    if (more.length) this.change([...this.removed, { id: uid(), items: more }]);
  }

  /** Brings back one piece, whatever was cut off after it. */
  restore(piece) {
    this.change(this.removed.filter((r) => r !== piece));
  }

  area(box) {
    if (this.checking) return;
    const inside = within(this.items, box), ids = new Set(inside.map((i) => i.id));
    if (this.way === "cut") return this.cut(inside.filter((i) => !this.gone.has(i.id)));
    // The first area that is kept sends the rest away, further ones are added to it
    if (!this.removed.length) return inside.length && this.cut(this.items.filter((i) => !ids.has(i.id)));
    this.change(this.removed.map((r) => ({ ...r, items: r.items.filter((i) => !ids.has(i.id)) })));
  }

  tapped(item) {
    if (this.checking || !item?.mark) return;
    if (item.away) return this.restore(this.removed.find((r) => r.id === item.away));
    const { gone } = this;
    this.cut(this.chunks[item.chunk].filter((i) => !gone.has(i.id)));
  }

  show() {
    const { gone, kept, checking } = this, frame = (box, c, more) => ({ id: uid(), t: "shape", s: "rect", c, w0: 1.5, ...grow(box, 9), mark: true, ...more });
    const frames = checking ? [] : [
      ...this.removed.map((r) => frame(boxOf(r.items), AWAY, { d: 1, away: r.id })),
      ...this.chunks.map((chunk, i) => [chunk.filter((item) => !gone.has(item.id)), i]).filter(([left]) => left.length).map(([left, i]) => frame(boxOf(left), TAKEN, { f: TAKEN, chunk: i })),
    ];
    this.view.items = [...frames.filter((f) => f.away), ...kept, ...frames.filter((f) => !f.away)];
    this.view.changed();
    this.editor.redraw();
    const count = this.chunks.filter((chunk) => chunk.some((i) => !gone.has(i.id))).length, pieces = `${count} ${count === 1 ? "Piece" : "Pieces"}`;
    this.head.replaceChildren(...(checking ? [
      iconButton("back", "Back to Choosing", () => { this.checking = false; this.show(); }), h("strong", { class: "name" }, `This goes to "${this.target}"`), h("span", { class: "space" }),
      segments([["beside", "Beside Everything"], ["here", "Where I Am"]], this.where, (where) => { this.where = where; this.show(); }), h("span", { class: "space" }),
      button(`Add ${pieces}`, () => { this.result = { items: this.kept, where: this.where }; this.entry.close(); }, { class: "main" }),
    ] : [
      iconButton("close", "Cancel", () => this.entry.close()), h("strong", { class: "name" }, this.doc.meta.title), h("span", { class: "space" }),
      button("As a Card", () => { this.result = { card: true }; this.entry.close(); }, { title: "A small picture that opens the whiteboard" }),
      button("Check", () => { this.checking = true; this.show(); this.editor.glide(this.editor.viewFor(boxOf(this.kept), 40, 1.5), 220); }, { class: "main", disabled: !count }),
    ]));
    this.tools.hidden = checking;
    this.tools.replaceChildren(
      iconButton("undo", "Undo", () => this.step(this.past, this.future), { disabled: !this.past.length }), iconButton("redo", "Redo", () => this.step(this.future, this.past), { disabled: !this.future.length }),
      segments([["cut", "Cut Off"], ["keep", "Keep"]], this.way, (way) => { this.way = way; this.show(); }),
      h("span", { class: "info" }, this.way === "cut" ? "Tap a piece or drag over things to cut them off." : "Drag over what you want to keep."), h("span", { class: "space" }),
      h("strong", {}, `${pieces} of ${this.chunks.length}`), button("Take Everything", () => this.change([]), { class: "chip", disabled: !this.removed.length }),
    );
    this.side.hidden = checking || !this.removed.length;
    const env = { ...this.editor.env, frames: false };
    this.side.replaceChildren(h("h3", {}, "Cut Off"), ...[...this.removed].reverse().map((r, i) => button([pictureOfItems(r.items, env), h("span", {}, "Put Back")], () => this.restore(r), { class: "piece", "aria-label": `Put Back Piece ${i + 1}` })));
    if (this.wasSide !== this.side.hidden) { this.wasSide = this.side.hidden; if (this.editor.doc) this.editor.resize(); }
  }
}

/** A list of what was removed from a whiteboard, to bring back single pieces. */
export function removedList(getDoc, getEnv, pieces) {
  return (body) => {
    let stop = null, timer = null, doc = null;
    const list = h("div", { class: "away-list" });
    const show = () => {
      if (doc !== getDoc()) { stop?.(); doc = getDoc(); stop = doc?.onChange(() => { clearTimeout(timer); timer = setTimeout(show, 120); }); }
      const found = doc ? pieces(doc) : [];
      list.replaceChildren(...found.map((items, i) => button([pictureOfItems(items, { ...getEnv(), frames: false }, 200, 110), h("span", {}, "Put Back")], () => { doc.add(items); }, { class: "piece", "aria-label": `Put Back Piece ${i + 1}` })), found.length ? "" : h("p", { class: "info" }, "Nothing was removed since this was opened."));
    };
    body.append(list);
    show();
    addEventListener("layers", show);
    const pictures = onPdfPicture(() => list.querySelectorAll("canvas").forEach((c) => c.draw?.()));
    return () => { stop?.(); pictures(); clearTimeout(timer); removeEventListener("layers", show); };
  };
}
