// Zoom Writing: one writes large in a strip at the lower end of the screen, and it lands small and
// neat on the page. At the shaded end the strip moves on by itself, at the border of the page it
// goes to the next line. The strip is an editor of its own that looks at the same note from close up.

import { changedItems } from "./atlas.js";
import { lineOf, RULE, lastWritten } from "./boxes.js";
import { Editor } from "./editor.js";
import { clamp, union } from "./geometry.js";
import { boundsOf } from "./ink.js";
import { settings } from "./settings.js";
import { h, iconButton } from "./ui.js";

const SHADE = 0.78, START = 0.09; // where the strip begins to move on, and where writing goes on then
const LEAST = 1, MOST = 8;

export class ZoomStrip {
  constructor(ws) {
    this.ws = ws;
    this.pane = ws.active;
    this.main = ws.editor;
    const { h: height = 220 } = settings.zoomWrite;
    this.host = h("div", { class: "zoom-host" });
    this.shade = h("i", { class: "zoom-shade" });
    this.base = h("i", { class: "zoom-base" });
    this.root = h("div", { class: "zoom-strip", role: "region", "aria-label": "Zoom Writing", style: { height: `${height}px` } },
      h("i", { class: "zoom-pull", title: "Pull to make it taller" }), h("div", { class: "zoom-paper" }, this.host, this.shade, this.base),
      h("div", { class: "zoom-side" }, iconButton("back", "Back a Bit", () => this.step(-0.6)), iconButton("next", "On a Bit", () => this.step(0.6)), iconButton("newline", "New Line", () => this.newLine()),
        iconButton("minus", "Write Smaller", () => this.zoom(1 / 1.2)), iconButton("plus", "Write Larger", () => this.zoom(1.2)), iconButton("close", "Close Zoom Writing", () => ws.toggleZoom())));
    this.frame = h("div", { class: "zoom-frame" }, h("i", { class: "zoom-grip", title: "Drag the frame" }));
    ws.stage.append(this.root);
    this.main.host.append(this.frame);
    ws.root.classList.add("zooming");
    this.editor = new Editor(this.host, (id, ready) => ws.app.linked(id, ready), {
      overlays: () => [], ink: (item) => { this.mine = item.id; return ws.inkOf(this.main, item); }, change: () => {}, view: () => this.follow(),
      gesture: (kind) => ws.gestured(this.main, kind),
    });
    this.editor.free = true; // nothing holds its view
    this.editor.showChange = (before) => this.toChange(before);
    Editor.preferred = this.editor; // Android draws its line here
    this.editor.open(this.main.doc);
    this.stop = this.main.doc.onChange(() => this.wrote());
    this.drag();
    this.sync();
    this.place();
    this.sizes = new ResizeObserver(() => this.keepBase());
    this.sizes.observe(this.host);
  }

  get doc() { return this.main.doc; }
  get height() { return this.root.offsetHeight; }

  close() {
    clearTimeout(this.moving);
    this.stop();
    this.sizes.disconnect();
    const { view } = this.main;
    this.editor.destroy();
    if (this.doc) this.doc.view = { ...view };
    if (Editor.preferred === this.editor) Editor.preferred = null;
    this.root.remove();
    this.frame.remove();
    this.ws.root.classList.remove("zooming");
    this.main.tellPen();
  }

  /** The tool of the note, as far as one can write with it. */
  sync() {
    const { tool } = this.main, own = ["pen", "marker", "eraser", "tape"].includes(tool) ? tool : this.editor.tool === "marker" ? "marker" : "pen";
    if (this.editor.tool !== own || !this.synced) { this.synced = true; this.editor.tool = own; this.editor.tellPen(); }
  }

  // Where it looks -------------------------------------------------------------------------------------

  /** How far the lines of this paper are apart. */
  get pitch() {
    const page = this.page;
    return page?.paper === "narrow" ? 18 : page ? RULE : clamp((this.host.clientHeight || 200) / this.scale / 2, 18, 60);
  }

  get scale() { return this.editor.view.scale; }
  /** The page below the strip, or null on a whiteboard. */
  get page() {
    if (this.doc.isBoard) return null;
    const [x, y] = this.editor.toWorld(this.host.clientWidth * 0.3, this.host.clientHeight * 0.6);
    return this.doc.nearestPage(y, x);
  }

  /** Begins behind the last writing that can be seen, or at the first free line. */
  place() {
    const { doc, main } = this, last = lastWritten(doc), line = last ? lineOf(doc, last) : [], seen = main.seen;
    const box = line.length ? line.reduce((all, i) => union(all, doc.worldBounds(i)), null) : null, visible = box && box.y < seen.y + seen.h + 60 && box.y + box.h > seen.y && box.x < seen.x + seen.w;
    const page = doc.isBoard ? null : doc.nearestPage(seen.y + seen.h * 0.3, seen.x + seen.w / 2), o = page && doc.origin(page.id), scale = clamp(main.view.scale * (settings.zoomWrite.r || 2.4), LEAST, MOST);
    this.editor.view = { ...this.editor.view, scale };
    this.left = visible ? box.x : page ? o.x + (page.paper === "cornell" ? page.w * 0.3 + 14 : 40) : seen.x + 60;
    this.look(visible ? box.x + box.w + 8 : this.left, visible ? box.y + box.h : page ? Math.max(o.y + 72, this.ruled(seen.y + 40, page)) : seen.y + 60, false);
    // A box or gap that was just made is where one wants to write
    const newest = doc.items[doc.items.length - 1];
    if (newest?.t === "box") { const b = doc.worldBounds(newest); return this.moveTo(b); }
    if (visible && page && this.editor.toWorld(this.host.clientWidth * 0.5, 0)[0] > o.x + page.w - 30) this.newLine(false);
  }

  /** The next line of ruled paper below a height in the world. */
  ruled(y, page) {
    const o = this.doc.origin(page.id), step = this.pitch;
    return ["lined", "narrow", "grid", "cornell"].includes(page.paper) ? o.y + Math.max(1, Math.round((y - o.y) / step)) * step : y;
  }

  /** `x` comes to the left end, `y` to the line on which one writes. */
  look(x, y, soft = true) {
    const { clientWidth: w, clientHeight: height } = this.host, s = this.scale, page = this.doc.isBoard ? null : this.doc.nearestPage(y - 4, x), line = page ? this.ruled(y, page) : y;
    this.line = line;
    const view = { scale: s, x: w * START - x * s, y: height * 0.7 - line * s };
    if (soft) this.editor.glide(view, 200); else { this.editor.goal = null; this.editor.view = view; this.editor.redraw(); this.follow(); }
    this.toFrame(view);
  }

  keepBase() {
    if (this.line === undefined || !this.host.clientHeight) return;
    this.editor.view = { ...this.editor.view, y: this.host.clientHeight * 0.7 - this.line * this.scale };
    this.editor.redraw();
    this.ws.arrangeSoon();
  }

  step(part) {
    const view = this.editor.goal || this.editor.view;
    this.look((this.host.clientWidth * START - view.x) / view.scale + (part * this.host.clientWidth) / view.scale, this.line);
  }

  zoom(by) {
    const [x] = this.editor.toWorld(this.host.clientWidth * START, 0), scale = clamp(this.scale * by, LEAST, MOST);
    this.editor.view = { ...this.editor.view, scale };
    settings.zoomWrite = { ...settings.zoomWrite, r: Math.round((scale / this.main.view.scale) * 100) / 100 };
    this.look(x, this.line, false);
  }

  /** To the start of the next line, on the next page if this one is full. */
  newLine(soft = true) {
    const { doc } = this, page = this.page;
    let y = this.line + this.pitch * (page && this.tall > this.pitch * 1.1 ? 2 : 1), x = this.left;
    if (page) {
      const o = doc.origin(page.id);
      if (y > o.y + page.h - 14) {
        const next = doc.pages[doc.pages.indexOf(page) + 1] || doc.addPage(page.id), n = doc.origin(next.id);
        [x, y] = [n.x + this.left - o.x, n.y + 72];
      }
      this.left = clamp(x, doc.origin(this.doc.nearestPage(y - 4, x).id).x + 4, Infinity);
      x = this.left;
    }
    this.look(x, y, soft);
  }

  /** Somewhere else on the page: a tap, a new box, or the next line of a calculation. */
  moveTo({ x, y, w = 0, h: height = 0 }, behind = false) {
    clearTimeout(this.moving);
    this.left = x + (height > 60 ? 14 : 0);
    this.look(behind ? x + w + 8 : this.left, height > 60 ? y + 50 : y + height);
  }

  // Moving on ----------------------------------------------------------------------------------------------

  /** After every line: whoever wrote in the shaded part gets free space, as soon as the pen rests. */
  wrote() {
    const { doc, editor } = this, last = doc.items[doc.items.length - 1];
    if (!doc.isBoard && !doc.pages.length) return;
    if (!last || last === this.last || last.id !== this.mine) return; // what is written on the page itself does not move it
    this.last = last;
    const b = doc.worldBounds(last), right = (b.x + b.w) * editor.view.scale + editor.view.x;
    this.tall = Math.max(b.h, (this.tall || 0) * 0.7);
    this.far = Math.max(this.far || 0, b.x + b.w);
    clearTimeout(this.moving);
    if (right > this.host.clientWidth * SHADE) this.moving = setTimeout(() => this.moveOn(), 420);
  }

  moveOn() {
    if (this.editor.action) { this.moving = setTimeout(() => this.moveOn(), 200); return; }
    const page = this.page, edge = page ? this.doc.origin(page.id).x + page.w - 26 : Infinity, { far } = this;
    this.far = 0;
    if (far > edge - (this.host.clientWidth * 0.12) / this.scale) this.newLine(); else this.look(far + 6, this.line);
  }

  /** What is undone or comes back: the strip goes to its line, so that one can write there again. */
  toChange(before) {
    const { doc, shown } = this, items = changedItems(before.items, doc.items).filter((i) => doc.isBoard || doc.rects.has(i.p));
    if (!items.length || !shown) return;
    const b = items.map((i) => doc.worldBounds(i)).reduce((m, n) => union(m, n)), seen = b.x + b.w > shown.x && b.x < shown.x + shown.w;
    if ((seen && b.y + b.h / 2 > shown.y && b.y + b.h / 2 < shown.y + shown.h) || b.h > shown.h || b.w > shown.w) return; // in view, or more than the strip can show
    clearTimeout(this.moving);
    this.look(seen ? shown.x + (this.host.clientWidth * START) / this.scale : Math.max(this.left, b.x - shown.w * 0.3), b.y + b.h);
  }

  /** The frame on the page shows what the strip shows; the page moves along if it has to. */
  follow() {
    const { editor } = this;
    // With a finger one pushes it along: the line one writes on is another one then
    if (["pan", "pinch"].includes(editor.action?.type) && this.line !== undefined) this.line = (this.host.clientHeight * 0.7 - editor.view.y) / editor.view.scale;
    this.toFrame(editor.goal || editor.view);
  }

  toFrame(view) {
    const { main } = this, w = this.host.clientWidth / view.scale, height = this.host.clientHeight / view.scale, x = -view.x / view.scale, y = -view.y / view.scale;
    if (!main.doc) return;
    this.shown = { x, y, w, h: height };
    this.placeFrame();
    if (!this.dragging && !main.action) main.bring(this.shown, 16);
  }

  /** Also when the page moves below it. */
  placeFrame() {
    if (!this.shown) return;
    const { main, shown } = this, [sx, sy] = main.toScreen(shown.x, shown.y), s = main.view.scale;
    Object.assign(this.frame.style, { transform: `translate(${sx}px, ${sy}px)`, width: `${shown.w * s}px`, height: `${shown.h * s}px` });
  }

  drag() {
    const { host } = this, grip = this.frame.firstChild, pull = this.root.querySelector(".zoom-pull");
    // A touch while it still moves: it is at its place at once, and one can write
    host.addEventListener("pointerdown", () => { const e = this.editor; clearTimeout(this.moving); if (e.goal) { cancelAnimationFrame(e.gliding); e.view = e.goal; e.goal = null; e.redraw(); } }, true);
    const drags = (element, begin, move, end = () => {}) => {
      let from = null;
      element.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); element.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, ...begin() }; });
      element.addEventListener("pointermove", (e) => { if (from) move(from, e.clientX - from.x, e.clientY - from.y); });
      for (const type of ["pointerup", "pointercancel"]) element.addEventListener(type, () => { if (from) { from = null; end(); } });
    };
    drags(grip, () => { this.dragging = true; const v = this.editor.view; return { wx: (this.host.clientWidth * START - v.x) / v.scale, wy: this.line }; }, (f, dx, dy) => { const s = this.main.view.scale; this.look(f.wx + dx / s, f.wy + dy / s, false); }, () => { this.dragging = false; this.left = this.editor.toWorld(this.host.clientWidth * START, 0)[0]; this.follow(); });
    drags(pull, () => ({ height: this.height }), (f, dx, dy) => { this.root.style.height = `${clamp(f.height - dy, 130, innerHeight * 0.6)}px`; }, () => { settings.zoomWrite = { ...settings.zoomWrite, h: this.height }; });
  }
}
