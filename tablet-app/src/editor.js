// The drawing surface: view, pointer input and tools.

import { clamp, contains, distance, encloses, grow, intersects, Loop, segmentDistance, uid, union } from "./geometry.js";
import {
  boundsOf, CALM, connections, eraseFrom, hits, isStroke, linesOfWriting, moved, opacityOf, paintedBounds, penPath, recognizeShape, scaled, scribbledOver, straightened, StrokeBuilder,
} from "./ink.js";
import { grown } from "./boxes.js";
import { connect, dots, follow, inline, isPart, isWire, jointNear, guides, isBlock, lined, nextName, nextTo, route, segmentAt, sidesOf, slid, tidy, twoPins, wireOf, within } from "./circuit.js";
import { flyBy, knownLines, onPdfPicture } from "./pdf.js";
import { figure, GRID, newFigure } from "./figures.js";
import { nativePen } from "./shell.js";
import { changedItems, difference } from "./atlas.js";
import { adopt, cloned, framesOf, membersOf } from "./versions.js";
import { background, BLACK, drawItem, drawTitles, HEADER, inkOf, onImage, OPEN, onRules, planOf, planSteps, shown, spacing, textHeight, TICKED, toggleBox } from "./render.js";
import { settings } from "./settings.js";
import { Sheet } from "./sheet.js";
import { wordWith } from "./tidy.js";

const PALM_PAUSE = 500; // ms after the pen in which touches are ignored
const HOLD_MS = 600;
const SMALLEST_SHAPE = 64; // pixels: smaller than that it is a letter, not a shape
/** Shapes with corners, in a box of size 1. */
const FORMS = {
  right: [[0, 0], [1, 1], [0, 1]], diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], slanted: [[0.25, 0], [1, 0], [0.75, 1], [0, 1]], hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  star: Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.2 : 0.5, a = (i * Math.PI) / 5 - Math.PI / 2; return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]; }),
};
const SETTLE = 24; // points of a line that are painted once and left alone
const MIN_SCALE = 0.08, MAX_SCALE = 10, SMALLEST_BOARD = 0.015;
const HANDLE = 24;
const ERASERS = [5, 11, 24]; // radius on the screen
const OVER = ".text-editor, .versions, .scrub, .guide"; // parts on the page with a life of their own
const OVER_PEN = ".text-editor, .versions"; // the pen writes through the rest
const DIFFERENT = 400; // with more changed items than this, painting everything is quicker
const LIGHT = 50; // ms between two looks at what a loop would select
const CARRIED = 12; // so many things are moved as one picture

const samples = new WeakMap(); // item -> some of its points [x, y, x, y, ...], to find out what lies in a loop
function samplesOf(item) {
  let list = samples.get(item);
  if (list) return list;
  if (isStroke(item)) {
    const { pts } = item, n = pts.length / 3, count = Math.min(n, 24);
    list = new Float32Array(2 * count);
    for (let k = 0; k < count; k++) { const i = count > 1 ? Math.round((k * (n - 1)) / (count - 1)) : 0; list[2 * k] = pts[3 * i]; list[2 * k + 1] = pts[3 * i + 1]; }
  } else { const b = boundsOf(item); list = Float32Array.from([0.1, 0.5, 0.9].flatMap((u) => [0.1, 0.5, 0.9].flatMap((v) => [b.x + b.w * u, b.y + b.h * v]))); }
  samples.set(item, list);
  return list;
}

/** The box of a pen line without its width. */
function core(item) {
  const b = boundsOf(item), r = item.w * (item.k === "brush" ? 1.3 : 0.8) + 1;
  return { x: b.x + r, y: b.y + r, w: Math.max(0, b.w - 2 * r), h: Math.max(0, b.h - 2 * r) };
}

export class Editor {
  /** `host` is the element to draw in, `links` gives access to other documents. */
  constructor(host, links, events = {}) {
    this.host = host;
    this.links = links;
    this.events = events;
    this.doc = null;
    this.view = { scale: 1, x: 0, y: 0 };
    this.tool = settings.tool;
    this.selection = new Set();
    this.pointers = new Map();
    this.hidden = new Set();
    this.sheet = new Sheet(host, this.painting());
    this.live = this.canvas("live");
    this.tip = this.canvas("live"); // for the pointer
    this.end = this.canvas("live"); // small, and follows the pen: the end of the line, and where the pen will be in a moment
    this.end.style.inset = "0 auto auto 0";
    for (const canvas of [this.live, this.tip, this.end]) this.shows(canvas, false);
    this.liveBox = null; // the part of the upper layers that is in use, if it is known: [x, y, w, h]
    this.snapView = null; // the view in pixels that is shown, or null if everything has to be painted again
    this.dirty = []; // world rectangles that have to be painted again
    this.lastPen = -1e9;
    this.stopListening = [onPdfPicture((ref) => this.pictureCame(ref)), onImage(() => this.redraw())];
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(host);
    this.listen();
  }

  canvas(name, options) {
    const canvas = document.createElement("canvas");
    canvas.className = `layer ${name}`;
    this.host.append(canvas);
    canvas.ctx = canvas.getContext("2d", options);
    return canvas;
  }

  /** What the sheet has to know about the document, see sheet.js. */
  painting() {
    const editor = this, plain = () => editor.doc.isBoard && ["none", undefined].includes(editor.doc.meta.ground ?? settings.ground);
    return {
      busy: () => this.action?.type === "draw",
      plan: (view, area, rough) => planOf(this.doc, view, area, { ...this.env, rough }),
      inkOf, steps: planSteps,
      count: (view, area) => { const r = { x: (area.x - view.x) / view.scale, y: (area.y - view.y) / view.scale, w: area.w / view.scale, h: area.h / view.scale }, { atlas } = this.doc; return this.doc.isBoard ? atlas.about(null, r) : this.doc.pagesIn(r).reduce((n, p) => { const o = this.doc.origin(p.id); return n + atlas.about(p.id, { ...r, x: r.x - o.x, y: r.y - o.y }); }, 0); },
      inUse: (box) => (this.doc.isBoard ? !plain() || this.doc.atlas.of("title").size > 0 || this.doc.atlas.any(null, grow(box, 8)) : this.doc.pagesIn(box).length > 0),
      overview: (seen, tile, most) => this.overview(seen, tile, most),
      get special() { return plain() ? (ctx, view, area) => drawTitles(ctx, editor.doc, view, area, editor.env) : null; },
    };
  }

  /**
   * What the coarse picture below everything shows: a whole board, or the pages around. Small
   * notes and small windows need none, they are painted just as fast.
   */
  overview(seen, tile, most) {
    const { doc } = this, all = doc.extent();
    if (!all || this.height < 420 || (doc.items.length < 300 && doc.pages.length < 4 && !doc.atlas.papers.length)) return null;
    if (doc.isBoard) {
      const box = grow(all, 30), parts = (s) => (Math.ceil((box.w * s) / tile) + 1) * (Math.ceil((box.h * s) / tile) + 1), steps = [0.9, 0.7, 0.5, 0.36, 0.25, 0.18, 0.12, 0.08, 0.055, 0.036, 0.024, 0.015];
      // A board that grows a little keeps its picture
      const kept = steps.includes(this.coarse) && parts(this.coarse) <= most * 1.4 ? this.coarse : 0;
      this.coarse = Math.max(kept, steps.find((s) => parts(s) <= most) || 0.01);
      return { scale: this.coarse, gx: 0, box };
    }
    // Pages fit into one or two columns of tiles
    const columns = all.w > 900 ? 2 : 1, scale = Math.min(0.84, (columns * tile - 12) / all.w), rows = doc.pages.some((p) => p.pdf) ? most / 3 : most / 2, reach = (rows / columns) * (tile / scale), middle = seen.y + seen.h / 2, y = Math.max(all.y - 4, middle - reach);
    return { scale, gx: Math.floor(all.x * scale) - 6, box: { x: all.x - 4, y, w: all.w + 8, h: Math.max(1, Math.min(all.y + all.h + 6, middle + reach) - y) } };
  }

  destroy() {
    this.close();
    this.resizer.disconnect();
    this.stopListening.forEach((stop) => stop());
    this.abort.abort();
    this.host.replaceChildren();
  }

  // Document and view ---------------------------------------------------------

  open(doc) {
    this.close();
    this.doc = doc;
    this.known = { items: doc.items, pages: doc.pages };
    this.selection.clear();
    this.showGuide(null);
    this.bars?.forEach((bar) => bar.element.remove());
    this.bars = null;
    this.stopDoc = doc.onChange((info) => this.docChanged(info));
    this.resize();
    if (doc.view) this.view = this.limited({ ...doc.view });
    else this.fit();
    this.redraw();
  }

  close() {
    this.finishText();
    this.cancelGesture();
    cancelAnimationFrame(this.gliding);
    this.goal = null;
    if (this.doc) this.doc.view = { ...this.view };
    this.stopDoc?.();
    this.doc = null;
    this.snapView = null;
    this.sheet.clear();
  }

  /** What is on the screen as one picture, for tests. */
  get base() {
    return this.sheet.flat();
  }

  get env() {
    return {
      linked: (id) => this.links?.(id, () => this.redraw()), hidden: this.hidden, ratio: this.ratio, dark: settings.darkPages, darkPdf: settings.darkPdf, frames: true, revealed: this.doc?.revealed, grid: this.doc?.isBoard ? this.doc.meta.ground ?? settings.ground : null,
    };
  }

  /** Makes pages as wide as the space there is and stays at the same place of the text. */
  fillWidth() {
    if (!this.doc || this.doc.isBoard || !this.width) return;
    const widest = this.doc.extent().w, scale = clamp((this.span.w - 24) / widest, this.least, 2.2), from = (this.top - this.view.y) / this.view.scale;
    this.view = this.limited({ scale, x: this.span.middle - (widest / 2) * scale, y: this.top - from * scale });
    this.soon();
  }

  resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    if (ratio !== this.ratio) this.snapView = null;
    this.ratio = ratio;
    this.hostRect = null;
    const before = this.width;
    this.width = this.host.clientWidth;
    this.height = this.host.clientHeight;
    // Rotating the tablet or opening the page list keeps the page in the middle,
    // and a page that filled the width goes on doing so
    if (this.doc && before && this.width && before !== this.width) {
      if (this.goal) { cancelAnimationFrame(this.gliding); this.view = this.goal; this.goal = null; } // on the way to a place that is already old
      const widest = this.doc.isBoard ? 0 : this.doc.extent().w;
      const beside = this.width - this.span.w, filled = widest && Math.abs(this.view.scale - clamp((before - beside - 24) / widest, this.least, 2.2)) < 0.01;
      const scale = filled ? clamp((this.span.w - 24) / widest, this.least, 2.2) : this.view.scale;
      const middle = (before / 2 - this.view.x) / this.view.scale;
      this.view = { scale, x: this.width / 2 - middle * scale, y: this.top - (this.top - this.view.y) * (scale / this.view.scale) };
      this.view = this.limited(this.view);
    }
    for (const canvas of [this.live, this.tip]) {
      canvas.width = Math.max(1, Math.round(this.width * this.ratio));
      canvas.height = Math.max(1, Math.round(this.height * this.ratio));
    }
    this.end.width = this.end.height = 1; // gets its size with the next line
    this.sheet.size(this.live.width, this.live.height, this.ratio);
    this.placeEditor();
    this.keepTypingVisible();
    this.drawOverlay();
    this.soon(); // what was painted stays, only more or less of it can be seen
  }

  fit() {
    const box = this.doc.isBoard ? this.doc.extent() : this.doc.rects.get(this.doc.pages[0].id);
    if (!box) this.view = { scale: 1, x: this.width / 2, y: this.height / 2 };
    else if (this.doc.isBoard) this.view = this.viewFor(box);
    else {
      const scale = clamp((this.span.w - 24) / this.doc.extent().w, this.least, 2.2);
      this.view = { scale, x: this.span.middle, y: this.top };
    }
  }

  get least() {
    return this.doc?.isBoard ? SMALLEST_BOARD : MIN_SCALE;
  }

  /** Layers without anything on them are hidden, so that the graphics chip has less to do. */
  shows(canvas, on = true) {
    if (canvas.on === on) return;
    canvas.on = on;
    canvas.style.visibility = on ? "" : "hidden";
  }

  /**
   * The small canvas at the end of the line gets the place where something is to be drawn (in
   * pixels of the screen). Each picture in which a canvas changes costs a copy of the whole
   * canvas, so this one is only as large as needed.
   */
  endAt(x, y, w, h) {
    const { end, ratio } = this, fits = x >= end.x && y >= end.y && x + w <= end.x + end.width && y + h <= end.y + end.height;
    end.ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (fits && end.box) end.ctx.clearRect(...end.box);
    else {
      const size = (need, now) => (need > now || now > 1100 ? Math.max(384, Math.ceil((need * 1.4) / 128) * 128) : now), [ew, eh] = [size(w, end.width), size(h, end.height)];
      if (ew !== end.width || eh !== end.height) { [end.width, end.height] = [ew, eh]; Object.assign(end.style, { width: `${ew / ratio}px`, height: `${eh / ratio}px` }); } else end.ctx.clearRect(0, 0, ew, eh);
      [end.x, end.y] = [Math.round(x + w / 2 - ew / 2), Math.round(y + h / 2 - eh / 2)];
      end.style.transform = `translate(${end.x / ratio}px, ${end.y / ratio}px)`;
    }
    end.box = [x - end.x, y - end.y, w, h];
    this.shows(end);
    return end;
  }

  /** Whether the place is dark: PDFs can keep their white paper on a dark table. */
  darkAt(pageId, x, y) {
    if (!settings.darkPages) return false;
    if (settings.darkPdf) return true;
    if (pageId) { const { pdf } = this.doc.pages.find((p) => p.id === pageId) || {}; return !pdf || Boolean(pdf.night); }
    return !this.doc.atlas.papers.some((i) => contains(i, x, y));
  }

  /** The part of the width that pages use; favorite pens may take some of it. */
  get span() {
    const [left, right] = this.doc?.isBoard ? [0, 0] : this.events.margins?.() || [0, 0];
    return { x: left, w: this.width - left - right, middle: left + (this.width - left - right) / 2 };
  }

  /** Pages cannot be lost: they stay in the middle, and there is an end above and below. */
  limited(view) {
    const { doc } = this;
    if (!doc || doc.isBoard || !this.width || this.free) return view;
    const { x: left, w, middle } = this.span, all = doc.extent(), half = (all.w * view.scale) / 2, spare = Math.max(0, half + 12 - w / 2);
    const x = clamp(view.x, middle - spare, middle + spare), low = Math.min(this.top, this.height - (all.y + all.h) * view.scale - Math.max(40, (this.events.margins?.()[2] || 0) + 10));
    return { ...view, x, y: clamp(view.y, low, this.top) };
  }

  /** Free room above the first page, for the floating options. */
  get top() {
    return 14 + (this.events.room?.() || 0);
  }

  /** Everything in a box, in the part of the screen that the toolbar leaves free. */
  viewFor(box, margin = 30, most = 2) {
    const [left, right] = this.events.sides?.() || [0, 0], width = this.width - left - right;
    const top = Math.min(this.top - 14, this.height / 3), scale = clamp(Math.min((width - 2 * margin) / box.w, (this.height - top - 2 * margin) / box.h), this.least, most);
    return { scale, x: left + width / 2 - (box.x + box.w / 2) * scale, y: top + (this.height - top) / 2 - (box.y + box.h / 2) * scale };
  }

  toWorld(x, y) {
    return [(x - this.view.x) / this.view.scale, (y - this.view.y) / this.view.scale];
  }

  toScreen(x, y) {
    return [x * this.view.scale + this.view.x, y * this.view.scale + this.view.y];
  }

  /** Move the view smoothly; any touch stops it. */
  glide(target, ms = 280, done) {
    cancelAnimationFrame(this.gliding);
    this.goal = null;
    if (!settings.motion) {
      this.view = { ...target };
      this.redraw();
      done?.();
      return;
    }
    const goal = (this.goal = { ...target });
    // To a page far away: straight into its neighbourhood, and only the rest of the way is shown
    const way = target.y - this.view.y, far = !this.doc.isBoard && target.scale === this.view.scale && Math.abs(way) > this.height * 3;
    if (far) this.view = { ...target, y: target.y - Math.sign(way) * this.height * 0.9 };
    const from = { ...this.view }, start = performance.now();
    const center = [this.width / 2, this.height / 2];
    const at = (v) => [(center[0] - v.x) / v.scale, (center[1] - v.y) / v.scale];
    const [ax, ay] = at(from), [bx, by] = at(target);
    const wide = 1 / from.scale, narrow = 1 / target.scale;
    const frame = (now) => {
      if (this.goal !== goal) return; // somebody has gone somewhere else in the meantime
      const t = clamp((now - start) / ms, 0, 1);
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const width = wide * (narrow / wide) ** eased;
      const way = Math.abs(narrow - wide) > wide * 1e-3 ? (width - wide) / (narrow - wide) : eased;
      const scale = 1 / width;
      this.view = { scale, x: center[0] - (ax + (bx - ax) * way) * scale, y: center[1] - (ay + (by - ay) * way) * scale };
      if (t < 1) {
        flyBy(!far);
        this.quick();
        const missed = flyBy(false);
        this.flown ||= missed;
        this.gliding = requestAnimationFrame(frame);
      } else {
        this.view = { ...target };
        this.goal = null;
        if (this.flown) this.redraw(); else this.rest();
        this.flown = false;
        done?.();
      }
    };
    this.gliding = requestAnimationFrame(frame);
  }

  goToPage(index) {
    const page = this.doc.pages[clamp(index, 0, this.doc.pages.length - 1)], view = page && this.limited({ ...this.view, y: this.top - this.doc.rects.get(page.id).y * this.view.scale });
    // Turning pages one by one is no journey from which one wants to come back
    if (page) { if (Math.abs(index - this.currentPage) > 1) this.leap(view); else this.glide(view); }
  }

  /** The place one is at: the view, and for notebooks the page with the distance from its top. */
  spot() {
    const view = { ...(this.goal || this.view) }, page = this.doc.pages[this.currentPage];
    return { view, page: page?.id ?? null, down: page ? (this.top - view.y) / view.scale - this.doc.rects.get(page.id).y : 0 };
  }

  viewAt({ view, page, down }) {
    const rect = page && this.doc.rects.get(page);
    return rect ? this.limited({ ...view, y: this.top - (rect.y + down) * view.scale }) : view;
  }

  /** Go to another place. If that is far away, this one is remembered, so that one tap leads back. */
  leap(view, ms = 280, done) {
    const from = this.spot(), middle = (v) => [(this.width / 2 - v.x) / v.scale, (this.height / 2 - v.y) / v.scale], [[ax, ay], [bx, by]] = [middle(from.view), middle(view)];
    if (Math.abs(ax - bx) * view.scale > this.width || Math.abs(ay - by) * view.scale > this.height * 1.1) this.events.left?.(from);
    this.glide(view, ms, done);
  }

  get currentPage() {
    if (!this.doc || this.doc.isBoard) return -1;
    const [x, y] = this.toWorld(this.span.middle - 2, this.height * 0.4);
    return this.doc.pages.indexOf(this.doc.nearestPage(y, x));
  }

  // Painting ----------------------------------------------------------------------

  /** Paint everything again with the next frame. */
  redraw() {
    this.snapView = null;
    this.soon();
  }

  /** Paint only a part again (in world coordinates). */
  repaint(boxes) {
    this.dirty.push(...boxes);
    this.soon();
  }

  soon() {
    this.wanted ??= requestAnimationFrame(() => {
      this.wanted = null;
      this.paint();
    });
  }

  /** The view in pixels. Whole pixels, so that a painted picture can be shifted exactly. */
  pixelView(view = this.view) {
    return { scale: view.scale * this.ratio, x: Math.round(view.x * this.ratio), y: Math.round(view.y * this.ratio) };
  }

  /** Bring the picture up to date: everything, only what changed, or only what came into view. */
  paint() {
    if (!this.doc || !this.width) return;
    const view = this.pixelView(), all = !this.snapView, { dirty, sheet } = this, color = background(this.doc, this.env);
    if (sheet.color !== color) { sheet.clear(); this.host.style.background = sheet.color = color; } // light and dark are never mixed
    this.dirty = [];
    this.snapView = view;
    sheet.show(view, { all, dirty });
    this.around();
    this.tellPen();
  }

  /** What lies above the picture has to follow it. */
  around() {
    this.drawOverlay();
    this.placeFrames();
    this.placeGuide();
    this.events.view?.();
  }

  /** While the view moves: shift and scale what is painted. */
  quick() {
    if (!this.snapView || this.dirty.length) return this.paint();
    this.sheet.move((this.snapView = this.pixelView()));
    this.around();
  }

  /** The view has stopped: what was scaled gets sharp, without holding up the next touch. */
  rest() {
    if (!this.snapView || this.dirty.length) return this.soon();
    this.sheet.show((this.snapView = this.pixelView()));
    this.around();
    this.tellPen();
  }

  /** A page of a PDF can be shown now, or sharper than before. */
  pictureCame(ref) {
    if (!this.doc) return;
    const same = (i) => i.file === ref.file && i.page === ref.page, boxes = [];
    for (const page of this.doc.pages) if (page.pdf && same(page.pdf)) boxes.push(this.doc.rects.get(page.id));
    for (const kind of ["clip", "pdf"]) for (const item of this.doc.atlas.of(kind)) if (kind === "pdf" || same(item)) boxes.push(this.doc.worldBounds(item));
    if (boxes.length) this.repaint(boxes);
  }

  /** Paint again where some items are. */
  repaintItems(items) {
    this.repaint(items.map((i) => { const b = paintedBounds(i), o = this.doc.origin(i.p); return { ...b, x: b.x + o.x, y: b.y + o.y }; }));
  }

  /** Paint one more item without touching the rest. */
  paintItem(item) {
    const origin = this.doc.origin(item.p), b = boundsOf(item), env = { ...this.env, dark: this.darkAt(item.p, b.x + b.w / 2, b.y + b.h / 2) };
    const done = this.snapView && this.sheet.add(this.pixelView(), (ctx, view) => {
      ctx.save();
      ctx.setTransform(view.scale, 0, 0, view.scale, view.x + origin.x * view.scale, view.y + origin.y * view.scale);
      if (item.p) {
        ctx.beginPath();
        ctx.rect(0, 0, origin.w, origin.h);
        ctx.clip();
      }
      drawItem(ctx, item, env);
      ctx.restore();
    }, ((r) => ({ ...r, x: r.x + origin.x, y: r.y + origin.y }))(paintedBounds(item)));
    if (!done) this.repaintItems([item]);
  }

  liveContext(pageId) {
    this.shows(this.live);
    const ctx = this.live.ctx, view = this.pixelView(), origin = this.doc.origin(pageId);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x + origin.x * view.scale, view.y + origin.y * view.scale);
    return ctx;
  }

  clearLive() {
    const box = this.liveBox;
    this.liveBox = null;
    for (const canvas of [this.live, this.tip, this.end]) {
      if (!canvas.on) continue;
      canvas.ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (box && canvas !== this.end) canvas.ctx.clearRect(...box); else canvas.ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.style.opacity = "";
      canvas.box = null;
      this.shows(canvas, false);
    }
  }

  docChanged(info) {
    if (this.selection.size && this.known.items !== this.doc.items) {
      const { removed, added } = difference(this.known.items, this.doc.items), stay = new Set(added.map((i) => i.id));
      for (const { id } of removed) if (!stay.has(id)) this.selection.delete(id);
      this.prepare();
    }
    if (info.painted === this) this.drawOverlay();
    else if (info.covers) this.repaint(this.doc.items.filter((i) => info.covers.includes(i.id)).map((i) => this.doc.worldBounds(i)));
    else this.repaintChanges();
    const before = this.known;
    this.known = { items: this.doc.items, pages: this.doc.pages };
    this.events.change?.(info);
    if (info.history) this.showChange(before);
  }

  /** What is undone or comes back should be seen: if it happens elsewhere, the page moves there. */
  showChange(before) {
    const { doc } = this, items = changedItems(before.items, doc.items).filter((i) => doc.isBoard || doc.rects.has(i.p));
    if (!items.length || !this.width) return;
    const box = items.reduce((b, i) => union(b, doc.worldBounds(i)), null), { scale } = this.view, seen = { x: -this.view.x / scale, y: (this.top - 14 - this.view.y) / scale, w: this.width / scale, h: (this.height - this.top + 14) / scale };
    if (intersects({ ...box, w: Math.max(1, box.w), h: Math.max(1, box.h) }, seen)) return;
    // Large changes are shown from their beginning
    const x = this.width / 2 - (box.x + box.w / 2) * scale, y = box.h * scale < this.height * 0.7 ? this.top + (this.height - this.top) / 2 - (box.y + box.h / 2) * scale : this.top + 20 - box.y * scale;
    this.leap(this.limited({ scale, x: doc.isBoard ? x : this.view.x, y }), 220);
  }

  /** What was recognised, right above the line that is being written. */
  showGuide(guide) {
    this.guide?.element.remove();
    this.guide = guide;
    clearTimeout(this.guideAway);
    if (guide) {
      guide.others = this.doc.itemsOn(guide.page).filter((i) => i.t !== "alt" && !guide.ids.has(i.id)).map(boundsOf);
      this.guideAway = setTimeout(() => this.showGuide(null), 9000); // a preview, not a part of the page
      this.host.append(guide.element);
      this.placeGuide();
    }
  }

  placeGuide() {
    if (!this.guide || !this.doc) return;
    const { element, box, page } = this.guide, o = this.doc.origin(page), s = this.view.scale, [x, y] = this.toScreen(box.x + o.x, box.y + o.y);
    const [w, h] = [element.offsetWidth, element.offsetHeight], end = x + box.w * s;
    // Above the line, unless there is writing already: then behind it, or below
    const free = ([px, py]) => {
      const [ax, ay] = this.toWorld(px, py), spot = { x: ax - o.x, y: ay - o.y, w: w / s, h: h / s };
      return px + w < this.width - 4 && py > 0 && !this.guide.others.some((b) => intersects(b, spot));
    };
    const spots = [[x, y - h - 6], [end + 14, y + (box.h * s - h) / 2], [x, y + box.h * s + 8]], [left, top] = spots.find(free) || spots[1];
    element.style.transform = `translate(${clamp(left, 6, Math.max(6, this.width - w - 6))}px, ${clamp(top, 4, this.height - h - 4)}px)`;
    element.hidden = y < -20 || y > this.height;
  }

  /** Small buttons on every place that has versions. They work with every tool. */
  placeFrames() {
    const frames = this.events.versions ? framesOf(this.doc) : [];
    if (!frames.length && !this.bars?.size) return;
    this.bars ??= new Map();
    const seen = new Set(frames.map((f) => f.id));
    for (const [id, bar] of this.bars) if (!seen.has(id)) { bar.element.remove(); this.bars.delete(id); }
    for (const frame of frames) {
      let bar = this.bars.get(frame.id);
      if (bar?.frame !== frame) {
        bar?.element.remove();
        bar = { frame, element: this.events.versions(frame) };
        this.host.append(bar.element);
        this.bars.set(frame.id, bar);
      }
      const o = this.doc.origin(frame.p), [x, y] = this.toScreen(frame.x + o.x, frame.y + o.y), width = frame.w * this.view.scale;
      const bottom = y + frame.h * this.view.scale; // below, because the bar of a selection appears above
      bar.element.hidden = width < 70 || x > this.width || y > this.height - 20 || x + width < 0 || bottom < 0;
      bar.element.style.transform = `translate(${clamp(x, 4, Math.max(4, this.width - 210))}px, ${Math.min(bottom + 6, this.height - 44)}px)`;
    }
  }

  /** Paint again where items appeared, changed or went away. */
  repaintChanges() {
    const { items, pages } = this.known, { doc } = this;
    if (pages !== doc.pages) return this.redraw();
    if (items === doc.items) return;
    const changed = changedItems(items, doc.items);
    // Everything, if only the order changed, a lot did, or a title that is larger than its place
    if (!changed.length || changed.length > DIFFERENT || changed.some((i) => i.t === "title")) return this.redraw();
    this.repaintItems(changed);
  }

  // Selection --------------------------------------------------------------------------

  selected() {
    const { doc, selection } = this, { chosen } = this;
    if (!doc || !selection.size) return [];
    if (chosen?.items === doc.items && chosen.selection === selection && chosen.size === selection.size) return chosen.list;
    this.chosen = { items: doc.items, selection, size: selection.size, list: doc.items.filter((item) => selection.has(item.id)) };
    return this.chosen.list;
  }

  select(ids) {
    this.selection = new Set(ids);
    this.drawOverlay();
    this.events.selection?.();
    this.prepare();
  }

  /** Many things are carried as one picture. It is drawn while one only looks at the selection, so that the move begins at once. */
  prepare() {
    clearTimeout(this.preparing);
    this.ready = null;
    if (this.selection.size >= CARRIED) this.preparing = setTimeout(() => { if (this.doc && !this.action) this.ready = this.pictureOf(this.selected(), this.selectionBox()); }, 180);
  }

  selectionBox() {
    const list = this.selected();
    if (!list.length) return null;
    // Asked for with every picture while the page moves
    if (list.box === undefined || list.rects !== this.doc.rects) { list.rects = this.doc.rects; list.box = list.reduce((box, item) => union(box, this.doc.worldBounds(item)), null); }
    return grow(list.box, 5 / this.view.scale);
  }

  drawOverlay() {
    if (this.action?.live) return;
    this.clearLive();
    if (this.chain && this.doc) {
      const ctx = this.liveContext(this.chain.page);
      ctx.beginPath();
      ctx.arc(...this.chain.at, 8 / this.view.scale, 0, Math.PI * 2);
      ctx.strokeStyle = "#2ea043";
      ctx.lineWidth = 2.5 / this.view.scale;
      ctx.stroke();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    const box = this.doc && this.selectionBox();
    if (!box) return;
    this.drawBox(box);
  }

  drawBox(box) {
    const ctx = this.live.ctx, view = this.pixelView(), r = this.ratio;
    const [x, y, w, h] = [box.x * view.scale + view.x, box.y * view.scale + view.y, box.w * view.scale, box.h * view.scale];
    this.shows(this.live);
    ctx.strokeStyle = "#1f6feb";
    ctx.lineWidth = 1.6 * r;
    ctx.setLineDash([7 * r, 5 * r]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x + w, y + h, 9 * r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  /** What of the document can be seen, in its coordinates, without what bars and strips cover. */
  get seen() {
    const [x, y] = this.toWorld(0, this.top), [right, bottom] = this.toWorld(this.width, this.height - (this.events.margins?.()[2] || 0));
    return { x, y, w: right - x, h: Math.max(1, bottom - y) };
  }

  /** Move the page just as far as needed to see a place. */
  bring(area, margin = 40) {
    const view = this.goal || this.view, s = view.scale, low = this.height - (this.events.margins?.()[2] || 0) - margin, high = this.top + Math.min(margin, 10);
    const by = (from, to, least, most) => (to - from > most - least || from < least ? least - from : to > most ? most - to : 0);
    const [x, y] = [area.x * s + view.x, area.y * s + view.y], dy = by(y, y + area.h * s, high, low), wide = area.w * s > this.width - 20, dx = wide && !this.doc.isBoard ? 0 : by(x, x + area.w * s, 10, this.width - 10);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) this.glide(this.limited({ ...view, x: view.x + dx, y: view.y + dy }), 240);
  }

  /** Point out a place for a moment. */
  flash(box) {
    const [x, y] = this.toScreen(box.x, box.y), s = this.view.scale;
    const mark = document.createElement("div");
    mark.className = "flash";
    Object.assign(mark.style, { left: `${x}px`, top: `${y}px`, width: `${box.w * s}px`, height: `${box.h * s}px` });
    this.host.append(mark);
    setTimeout(() => mark.remove(), 1400);
  }

  /**
   * Tell Android how to draw under the pen: color, width, and where it may. The page
   * and Android have to agree on that before the pen touches the glass.
   */
  tellPen() {
    if (!nativePen.there || !this.events.overlays || (Editor.preferred && Editor.preferred !== this)) return;
    clearTimeout(this.telling);
    this.telling = setTimeout(() => {
      const style = this.penStyle(), text = JSON.stringify(style);
      Editor.told = style.on ? this : Editor.told === this ? null : Editor.told;
      if (text !== Editor.said) nativePen.style(style);
      Editor.holes = style.holes || [];
      Editor.said = text;
    }, 30);
  }

  /** Android does not draw where something lies on the page, such as beside the round wheel. */
  inHole({ clientX, clientY }) {
    const k = window.devicePixelRatio || 1;
    return Editor.holes.some(([left, top, right, bottom]) => clientX * k >= left && clientX * k < right && clientY * k >= top && clientY * k < bottom);
  }

  penStyle() {
    const free = settings.directInk && this.doc && (this.tool === "pen" || (this.tool === "marker" && !settings.marker.straight)) && !this.typing && !this.temporary && this.width && !document.querySelector(".cover, .picker");
    if (!free) return { on: false };
    const k = window.devicePixelRatio || 1, s = this.view.scale * k, host = this.host.getBoundingClientRect(), marks = this.tool === "marker", { c, w, k: kind = "marker", s: sense = 1, tip = "" } = marks ? settings.marker : settings.pen, dark = settings.darkPages, [rest, gain] = CALM[settings.calm] || CALM.normal;
    const pixels = (r) => [r.left * k, r.top * k, r.right * k, r.bottom * k].map(Math.round);
    const onScreen = ({ x, y, w: width, h }) => { const [px, py] = this.toScreen(x, y); return pixels({ left: host.left + px, top: host.top + py, right: host.left + px + width * this.view.scale, bottom: host.top + py + h * this.view.scale }); };
    const seen = { x: -this.view.x / this.view.scale, y: -this.view.y / this.view.scale, w: this.width / this.view.scale, h: this.height / this.view.scale };
    const papers = !dark || settings.darkPdf ? [] : this.doc.isBoard ? this.doc.atlas.papers.filter((i) => intersects(i, seen)) : this.doc.pages.filter((p) => p.pdf && !p.pdf.night).map((p) => this.doc.rects.get(p.id)).filter((r) => intersects(r, seen));
    return {
      on: true, kind, touch: settings.touch, width: w * s, rest, gain: gain / s, spacing: 0.35 * s, sense, tip, ahead: settings.ahead,
      alpha: marks ? 0.5 : opacityOf(settings.pen), color: marks ? c : shown(c, { dark }), paperColor: c, papers: papers.slice(0, 80).map(onScreen), region: pixels(host), holes: [...this.events.overlays().map(pixels), ...(this.doc.meta.kind === "exam" ? this.doc.items.filter((i) => i.q && intersects(i, seen)).map(onScreen) : [])],
    };
  }

  setTool(tool) {
    this.finishText();
    if (tool !== "lasso" && this.selection.size) this.select([]);
    this.tool = tool;
    this.adding = false;
    this.chain = null;
    if (!["wire", "stamp"].includes(tool)) this.recent = this.loose = null;
    if (tool === "pen" || tool === "marker") this.drawnWith = tool;
    if ((tool === "marker" || tool === "tape") && this.doc) this.doc.pages.slice(Math.max(0, this.currentPage - 1), this.currentPage + 3).forEach((p) => p.pdf && knownLines(p.pdf));
    if (!this.temporary && tool !== "stamp") settings.tool = tool;
    this.tellPen();
    this.events.tool?.();
  }

  // Pointers ------------------------------------------------------------------------------

  listen() {
    this.abort = new AbortController();
    const on = (type, handler) => this.host.addEventListener(type, handler, { signal: this.abort.signal, passive: false });
    on("pointerdown", (e) => this.down(e));
    on("pointermove", (e) => this.move(e));
    on("pointerrawupdate", (e) => this.rawMove(e));
    on("pointerleave", () => { this.hideCursor(); if (this.tool === "stamp" && this.stamp && !this.action) this.ghost(null); });
    on("pointerup", (e) => this.up(e));
    on("pointercancel", (e) => this.up(e, true));
    on("wheel", (e) => this.wheel(e));
    on("contextmenu", (e) => e.preventDefault());
    on("touchstart", (e) => !e.target.closest(OVER) && e.preventDefault());
  }

  position(event) {
    const box = this.hostBox;
    return [event.clientX - box.left, event.clientY - box.top];
  }

  /**
   * Where the note lies on the screen. Measuring makes the browser lay out the whole page, and the
   * pen reports hundreds of places each second, so the answer is kept while something touches the glass.
   */
  get hostBox() {
    const now = performance.now();
    if (!this.hostRect || (!this.pointers.size && now - this.hostTime > 250)) { this.hostRect = this.host.getBoundingClientRect(); this.hostTime = now; }
    return this.hostRect;
  }

  fingerDraws() {
    return settings.finger === "on" || (settings.finger === "auto" && !settings.penSeen);
  }

  /** A palm is large, or it arrives while the pen is close to the glass. */
  isPalm(event) {
    if (event.pointerType !== "touch") return false;
    const penBusy = [...this.pointers.values()].some((p) => p.type === "pen");
    return penBusy || performance.now() - this.lastPen < PALM_PAUSE || Math.max(event.width, event.height) > 90;
  }

  down(event) {
    if (!this.doc || event.target.closest?.(event.pointerType === "pen" ? OVER_PEN : OVER)) return;
    if (event.pointerType === "pen" && event.target.closest?.(".guide")) this.onGuide = event.target.closest("button");
    this.hideCursor();
    this.landing = null;
    event.preventDefault();
    cancelAnimationFrame(this.gliding);
    this.goal = null;
    if (this.isPalm(event)) return;
    this.finishText();
    const [x, y] = this.position(event);
    if (event.pointerType === "pen") {
      this.lastPen = performance.now();
      if (!settings.penSeen) settings.penSeen = true;
      // The hand may have touched the glass before the pen did
      for (const [id, p] of this.pointers) if (p.type === "touch") this.pointers.delete(id);
      if (this.action?.type === "pinch" || this.action?.type === "pan") this.action = null;
    }
    this.host.setPointerCapture?.(event.pointerId);
    this.pointers.set(event.pointerId, { type: event.pointerType, x, y, startX: x, startY: y, time: performance.now() });

    const touches = [...this.pointers.values()].filter((p) => p.type === "touch");
    if (touches.length >= 2) {
      this.fingers = Math.max(this.fingers || 0, touches.length);
      if (this.action?.type !== "pinch") {
        this.cancelGesture();
        this.startPinch(touches);
      }
      return;
    }
    if (event.pointerType === "touch") {
      this.fingers = 1;
      if (!this.fingerDraws() && !this.selectionTouched(x, y)) {
        this.action = { type: "pan", id: event.pointerId, x, y, track: [], moved: false };
        return;
      }
    }
    this.startTool(event, x, y);
  }

  selectionTouched(x, y) {
    const box = this.selectionBox();
    if (!box) return false;
    const [wx, wy] = this.toWorld(x, y);
    return contains(grow(box, HANDLE / this.view.scale), wx, wy);
  }

  move(event) {
    if (event.pointerType === "pen") this.lastPen = performance.now();
    const pointer = this.pointers.get(event.pointerId);
    // While the pen is only above the screen, nothing moves there unless one wants it
    if (!pointer && event.pointerType === "pen") {
      this.host.classList.toggle("no-pointer", !settings.penCursor);
      if (!settings.penCursor) return this.hideCursor();
    } else if (!pointer) this.host.classList.remove("no-pointer");
    if (!pointer && this.doc && this.tool === "stamp" && this.stamp && event.pointerType !== "touch" && !this.action) return this.ghost(event);
    if (!pointer && this.doc && event.pointerType === "pen") return this.showCursor(...this.position(event), this.toolFor(event));
    if (!pointer || !this.doc) return;
    const [x, y] = this.position(event);
    [pointer.x, pointer.y] = [x, y];
    const action = this.action;
    if (!action) return;
    if (action.type === "pinch") this.movePinch();
    else if (action.id !== event.pointerId) return;
    else if (action.type === "pan") this.movePan(x, y);
    else this.moveTool(event, x, y);
  }

  /** Samples that come before the next picture is due: they make the line follow sooner. */
  rawMove(event) {
    const { action } = this;
    if (action?.type !== "draw" || action.id !== event.pointerId || action.held || !this.doc) return;
    const samples = event.getCoalescedEvents?.() || [];
    action.direct = true;
    this.addSamples(samples.length ? samples : [event]);
  }

  /** A ring that shows how large the eraser or pen is, also while the pen hovers. */
  showCursor(x, y, tool) {
    const radius = tool === "eraser" ? ERASERS[settings.eraser.size - 1] : ["pen", "marker", "tape"].includes(tool) ? (settings[tool].w * this.view.scale) / 2 : 0;
    if (!radius) return this.hideCursor();
    if (!this.cursor) {
      this.cursor = document.createElement("div");
      this.cursor.className = "cursor";
      this.host.append(this.cursor);
    }
    const size = Math.max(5, radius * 2);
    Object.assign(this.cursor.style, { width: `${size}px`, height: `${size}px`, transform: `translate(${x - size / 2}px, ${y - size / 2}px)`, borderColor: tool === "eraser" ? "" : shown(settings[tool].c, this.env) });
    this.cursor.hidden = false;
  }

  hideCursor() {
    if (this.cursor) this.cursor.hidden = true;
  }

  up(event, cancelled = false) {
    this.hideCursor();
    const pointer = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (!pointer || !this.doc) return;
    if (event.pointerType === "pen") this.lastPen = performance.now();
    const action = this.action;
    const [x, y] = this.position(event);
    if (action?.type === "pinch") {
      if (this.pointers.size === 0) this.endPinch(pointer);
      return;
    }
    if (!action || action.id !== event.pointerId) return;
    if (action.type === "pan") return this.endPan(x, y);
    if (cancelled) this.cancelGesture();
    else this.endTool(event, x, y);
  }

  cancelGesture() {
    const action = this.action;
    this.action = null;
    clearTimeout(this.holding);
    if (!action) return;
    if (action.native) nativePen.stop();
    action.picture?.canvas.remove();
    this.hidden.clear();
    if (action.type === "erase") this.doc.items = action.before;
    this.clearLive();
    if (action.type !== "pan" && action.type !== "pinch") this.redraw();
  }

  // Moving the view ------------------------------------------------------------------------------

  startPinch(touches) {
    const [a, b] = touches;
    this.action = {
      type: "pinch", start: performance.now(), moved: false, view: { ...this.view },
      gap: Math.max(10, distance(a.x, a.y, b.x, b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
    };
  }

  movePinch() {
    const touches = [...this.pointers.values()].filter((p) => p.type === "touch");
    if (touches.length < 2) return;
    const [a, b] = touches, { view, gap, x, y } = this.action;
    const now = distance(a.x, a.y, b.x, b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    if (Math.abs(now - gap) > 8 || distance(cx, cy, x, y) > 8) this.action.moved = true;
    if (!this.action.moved) return;
    const scale = settings.lockZoom && !this.temporary ? view.scale : clamp((view.scale * now) / gap, this.least, MAX_SCALE);
    this.view = this.limited({ scale, x: cx - ((x - view.x) / view.scale) * scale, y: cy - ((y - view.y) / view.scale) * scale });
    this.quick();
  }

  endPinch() {
    const { start, moved: wasMoved } = this.action;
    this.action = null;
    const fingers = this.fingers;
    this.fingers = 0;
    if (!wasMoved && performance.now() - start < 320) {
      // Tapping with two fingers takes a step back, with three it goes forward again
      if (fingers === 2) this.events.gesture?.("undo", this.doc.undo());
      else if (fingers === 3) this.events.gesture?.("redo", this.doc.redo());
    }
    this.rest();
  }

  movePan(x, y) {
    const action = this.action;
    if (!action.moved && distance(action.x, action.y, x, y) < 10) return;
    if (!action.moved) [action.moved, action.x, action.y] = [true, x, y];
    this.view = this.limited({ ...this.view, x: this.view.x + x - action.x, y: this.view.y + y - action.y });
    [action.x, action.y] = [x, y];
    action.track.push([x, y, performance.now()]);
    if (action.track.length > 6) action.track.shift();
    this.quick();
  }

  endPan(x, y) {
    const action = this.action;
    this.action = null;
    if (!action.moved) return this.tap(x, y);
    const first = action.track[0], last = action.track[action.track.length - 1];
    const ms = last && first ? last[2] - first[2] : 0;
    // Let go while moving: the page rolls on for a moment
    if (ms > 15 && performance.now() - last[2] < 60 && settings.motion) {
      this.coast((last[0] - first[0]) / ms, (last[1] - first[1]) / ms);
    } else this.soon();
  }

  coast(vx, vy) {
    let before = performance.now();
    const frame = (now) => {
      const ms = Math.min(40, now - before);
      before = now;
      const old = this.view;
      this.view = this.limited({ ...old, x: old.x + vx * ms, y: old.y + vy * ms });
      if (this.view.y === old.y && this.view.x === old.x) return this.soon(); // the end is reached
      [vx, vy] = [vx * 0.995 ** ms, vy * 0.995 ** ms];
      this.quick();
      if (Math.hypot(vx, vy) > 0.03) this.gliding = requestAnimationFrame(frame);
      else this.soon();
    };
    this.gliding = requestAnimationFrame(frame);
  }

  wheel(event) {
    if (!this.doc) return;
    event.preventDefault();
    cancelAnimationFrame(this.gliding);
    this.goal = null;
    if (event.ctrlKey) this.zoomAt(this.view.scale * Math.exp(-event.deltaY * 0.0022), ...this.position(event));
    else this.view = this.limited({ ...this.view, x: this.view.x - (event.shiftKey ? event.deltaY : event.deltaX), y: this.view.y - (event.shiftKey ? 0 : event.deltaY) });
    this.quick();
    clearTimeout(this.wheeling);
    this.wheeling = setTimeout(() => this.rest(), 90);
  }

  zoomAt(scale, x, y) {
    const next = clamp(scale, this.least, MAX_SCALE), [wx, wy] = this.toWorld(x, y);
    this.view = this.limited({ scale: next, x: x - wx * next, y: y - wy * next });
  }

  // Tools ---------------------------------------------------------------------------------------------

  /** Page (or board) under a screen position, with the point in its coordinates. */
  place(x, y, fixedPage) {
    const [wx, wy] = this.toWorld(x, y);
    if (this.doc.isBoard) return { page: null, x: wx, y: wy, wx, wy };
    const page = fixedPage ?? this.doc.pageAt(wx, wy)?.id;
    if (!page) return null;
    const origin = this.doc.origin(page);
    return { page, x: wx - origin.x, y: wy - origin.y, wx, wy };
  }

  toolFor(event) {
    if (event.pointerType === "pen") {
      if (event.button === 5 || event.buttons & 32) return "eraser"; // other end of the pen
      if (event.button === 2 || event.buttons & 2) return "lasso"; // button on its side
    }
    return this.tool;
  }

  startTool(event, x, y) {
    this.events.begin?.();
    const tool = this.toolFor(event), place = this.place(x, y), id = event.pointerId;
    if (tool === "hand") {
      this.action = { type: "pan", id, x, y, track: [], moved: false };
      return;
    }
    // Cards of questions are doors: nobody writes on them
    const card = tool !== "snip" && this.cardAt(x, y);
    if (card) { this.action = { type: "press", id, x, y, card }; return; }
    if (tool === "lasso") return this.startLasso(id, x, y);
    if (tool === "eraser") {
      this.action = { type: "erase", id, before: this.doc.items, x, y };
      this.showCursor(x, y, "eraser");
      const left = new Map();
      this.eraseAt(x, y, left);
      this.erased(left);
      return;
    }
    if (tool === "snip") {
      // One may begin beside the page
      let at = place;
      if (!at && !this.doc.isBoard) { const [wx, wy] = this.toWorld(x, y), page = this.doc.nearestPage(wy, wx), o = this.doc.origin(page.id); at = { page: page.id, x: clamp(wx - o.x, 0, page.w), y: clamp(wy - o.y, 0, page.h) }; }
      if (at) this.action = { type: "snip", id, live: true, page: at.page, x: at.x, y: at.y };
      return;
    }
    if (tool === "room") {
      if (place) this.action = { type: "room", id, live: true, page: place.page, y: place.y, from: y, by: 0 };
      return;
    }
    if (tool === "tape") {
      if (!place) return;
      const sheet = this.doc.pages.find((p) => p.id === place.page);
      if (sheet?.pdf) knownLines(sheet.pdf);
      this.action = { type: "tape", id, live: true, page: place.page, x: place.x, y: place.y, from: [x, y], builder: new StrokeBuilder("tape", settings.tape.c, settings.tape.w, place.page ? { p: place.page } : {}) };
      this.action.builder.add(place.x, place.y);
      return;
    }
    if (tool === "wire" || tool === "stamp") return place && this.startPart(tool, id, x, y, place);
    if (tool === "laser") {
      this.laser(x, y, true);
      this.action = { type: "laser", id, live: true };
      return;
    }
    if (tool === "text" || tool === "note" || tool === "mark") {
      this.action = { type: "place", id, tool, x, y };
      return;
    }
    if (!place) return;
    if (tool === "shape") {
      this.action = { type: "shape", id, live: true, page: place.page, x: place.x, y: place.y };
      return;
    }
    const style = settings[tool], paper = this.doc.pages.find((p) => p.id === place.page);
    if (tool === "marker" && paper?.pdf) knownLines(paper.pdf); // looked up while the line is drawn
    const builder = new StrokeBuilder(tool, style.c, style.w, { ...(style.k ? { k: style.k } : {}), ...(style.o < 1 ? { o: style.o } : {}), ...(style.tip === "round" ? { tip: "round" } : {}), ...(place.page ? { p: place.page } : {}) }, settings.calm);
    this.action = { type: "draw", id, live: true, page: place.page, builder, x, y, held: null, from: [x, y], begun: performance.now(), fixed: 0, dark: this.darkAt(place.page, place.x, place.y), native: (tool === "pen" || (tool === "marker" && !settings.marker.straight)) && event.pointerType === "pen" && Editor.told === this && nativePen.there && !this.inHole(event) };
    // Along a ruler the line is straight, however the hand moves
    const edge = this.events.edge?.(x, y, style.w * this.view.scale);
    if (edge) Object.assign(this.action, { edge, native: false });
    this.clearLive();
    this.addSamples([event]);
  }

  /** How firmly one presses, adjusted to the hand of the user. */
  pressure(event) {
    const { s = 1 } = this.action?.builder?.item.t === "marker" ? {} : settings.pen;
    return 0.5 + (this.pressed(event) - 0.5) * s;
  }

  pressed(event) {
    if (settings.touch === "off") return 0.5;
    if (event.pointerType === "pen" && event.pressure > 0) return event.pressure ** ({ soft: 0.62, firm: 1.55 }[settings.touch] || 1);
    // Fingers and simple pens tell no pressure: quick lines get a little thinner, as with ink
    const { action } = this, last = action?.last, [x, y] = this.position(event), now = event.timeStamp;
    if (action) action.last = [x, y, now];
    if (!last || now - last[2] < 1) return action?.even ?? 0.5;
    const speed = distance(last[0], last[1], x, y) / (now - last[2]);
    return (action.even = (action.even ?? 0.5) * 0.75 + clamp(0.62 - speed * 0.11, 0.3, 0.62) * 0.25);
  }

  addSamples(samples, ahead = []) {
    const action = this.action;
    for (const sample of samples) {
      const [sx, sy] = this.position(sample), place = this.place(...(action.edge ? action.edge.along(sx, sy) : [sx, sy]), action.page);
      action.builder.add(place.x, place.y, action.edge ? 0.5 : this.pressure(sample), sample.timeStamp);
    }
    this.drawLive(ahead);
  }

  /** Show the new end of the line with the next picture, however many samples arrive until then. */
  drawLive(ahead = []) {
    if (this.action.native) return; // Android draws it, see WetInk.java
    this.action.ahead = ahead;
    this.liveFrame ??= requestAnimationFrame(() => {
      this.liveFrame = null;
      if (this.action?.type === "draw" && !this.action.held && this.doc) this.paintLive(this.action);
    });
  }

  /**
   * Draw the line exactly as it will stay. The older part is painted once and left alone;
   * only the last points are cleared and painted again, on a layer of their own.
   */
  paintLive(action) {
    const { builder, page, ahead } = action, line = builder.now(ahead), env = { ...this.env, dark: action.dark, onPaper: false }, { live } = this;
    const view = this.pixelView(), o = this.doc.origin(page), pts = builder.item.pts;
    const place = (ctx, x = 0, y = 0) => { ctx.setTransform(view.scale, 0, 0, view.scale, view.x + o.x * view.scale - x, view.y + o.y * view.scale - y); ctx.fillStyle = shown(line.c, env); };
    const small = (item) => {
      const b = boundsOf(item), x = Math.floor((b.x + o.x) * view.scale + view.x) - 3, y = Math.floor((b.y + o.y) * view.scale + view.y) - 3, canvas = this.endAt(x, y, Math.ceil(b.w * view.scale) + 7, Math.ceil(b.h * view.scale) + 7);
      place(canvas.ctx, canvas.x, canvas.y);
      return canvas;
    };
    if (line.t === "pen") {
      const see = opacityOf(line) < 1 ? opacityOf(line) : ""; // of the whole line, so that pieces may overlap
      if (line.k !== "dash" && pts.length / 3 - action.fixed > SETTLE * 2) { this.shows(live); live.style.opacity = see; place(live.ctx); }
      while (line.k !== "dash" && pts.length / 3 - action.fixed > SETTLE * 2) {
        live.ctx.fill(penPath(pts.slice(Math.max(0, action.fixed - 3) * 3, (action.fixed + SETTLE + 1) * 3), line.w, new Path2D(), line.k, true));
        action.fixed += SETTLE;
      }
      const last = { ...line, pts: line.pts.slice(Math.max(0, action.fixed - 3) * 3) }, canvas = small(last);
      canvas.style.opacity = see;
      canvas.ctx.fill(penPath(last.pts, line.w, new Path2D(), line.k, true));
    } else {
      const last = (settings.marker.straight && straightened(line)) || line;
      drawItem(small(last).ctx, last, env);
    }
  }

  /** Where the system expects the pen in a moment. Showing that hides the delay of the screen. */
  expected(event) {
    const { action } = this, { raw } = action.builder, next = event.getPredictedEvents?.() || [];
    if (!raw || !settings.ahead || action.edge || action.builder.item.t !== "pen") return [];
    const reach = 14 / this.view.scale, points = [];
    for (const e of next.slice(0, 2)) {
      const { x, y } = this.place(...this.position(e), action.page);
      if (distance(raw[0], raw[1], x, y) > reach) break; // far guesses are often wrong at turns
      points.push([x, y]);
    }
    return points;
  }

  moveTool(event, x, y) {
    const action = this.action;
    if (action.type === "draw") {
      if (action.held) return this.adjustHeld(x, y);
      const samples = event.getCoalescedEvents?.() || [];
      if (this.onGuide && distance(...action.from, x, y) > 8) { this.onGuide = null; this.showGuide(null); }
      // If the samples came directly, only the look ahead is new
      const ahead = this.expected(event);
      this.addSamples(action.direct ? [] : samples.length ? samples : [event], ahead);
      clearTimeout(this.resting);
      if (ahead.length) this.resting = setTimeout(() => this.action === action && !action.held && this.drawLive(), 40); // the pen stopped after all
      if (!action.edge && distance(action.x, action.y, x, y) > 4) {
        [action.x, action.y] = [x, y];
        clearTimeout(this.holding);
        // Twice, because after a stutter of the tablet movements may still be waiting in line
        if (settings.holdShapes) this.holding = setTimeout(() => { this.holding = setTimeout(() => this.hold(), 60); }, HOLD_MS - 60);
      }
    } else if (action.type === "wire" || action.type === "stamp" || action.type === "shift") this.drawPart(x, y);
    else if (action.type === "room") this.drawRoom(y);
    else if (action.type === "tape") this.drawTape(x, y);
    else if (action.type === "laser") this.laser(x, y);
    else if (action.type === "snip") this.drawSnip(x, y);
    else if (action.type === "shape") this.drawShape(x, y);
    else if (action.type === "erase") this.eraseTo(x, y);
    else if (action.type === "lasso") this.extendLasso(x, y);
    else if (action.type === "move" || action.type === "scale") this.transformSelection(x, y);
  }

  endTool(event, x, y) {
    const action = this.action;
    clearTimeout(this.holding);
    this.action = null;
    if (action.type === "draw") this.finishStroke(action, x, y);
    else if (action.type === "wire" || action.type === "stamp" || action.type === "shift") this.finishPart(action, x, y);
    else if (action.type === "room") this.finishRoom(action);
    else if (action.type === "tape") this.finishTape(action, x, y);
    else if (action.type === "snip") this.finishSnip(action, x, y);
    else if (action.type === "press") { this.cancelGesture(); if (distance(x, y, action.x, action.y) < 14) this.events.openCard?.(action.card); }
    else if (action.type === "shape") this.finishShape(action);
    else if (action.type === "erase") this.finishErasing(action);
    else if (action.type === "lasso") this.finishLasso(action, x, y);
    else if (action.type === "move" || action.type === "scale") this.finishTransform(action);
    else if (action.type === "place") action.tool === "mark" ? this.events.mark?.(x, y) : this.placeText(action.tool, x, y);
  }

  // Drawing

  /** Marking a line of a PDF: the marker takes its place and height from the text. */
  alongText(stroke) {
    const page = this.doc.pages.find((p) => p.id === stroke.p);
    if (!settings.snapMarker || !page?.pdf) return null;
    const tape = stroke.t === "tape";
    const lines = knownLines(page.pdf), b = boundsOf(stroke), n = stroke.pts.length;
    const [ax, bx] = [stroke.pts[0], stroke.pts[n - 3]].sort((p, q) => p - q);
    if (!lines || bx - ax < 8 || b.h - stroke.w * 1.6 > 14) return null; // unknown, or not along a line
    const middle = b.y + b.h / 2, line = lines.filter((l) => l.x < bx && l.x + l.w > ax && Math.abs(l.y + l.h * 0.58 - middle) < Math.max(7, l.h * 0.8))
      .sort((p, q) => Math.abs(p.y + p.h * 0.58 - middle) - Math.abs(q.y + q.h * 0.58 - middle))[0];
    if (!line || (tape && stroke.w > line.h * 2.8)) return null; // a very thick cover is meant for several lines
    // Start and end jump to the borders of words nearby
    const edges = line.edges, near = (x) => edges.reduce((best, e) => (Math.abs(e - x) < Math.abs(best - x) ? e : best), edges[0]), snap = (x) => (Math.abs(near(x) - x) < line.h * 0.9 ? near(x) : x);
    const [from, to, y] = [snap(ax), snap(bx), line.y + line.h * 0.6];
    return to - from < 4 ? null : { ...stroke, w: line.h * (tape ? 1.45 : 1.28), ...(tape ? { b: true } : {}), pts: Float32Array.from([from - 1, y, 0.5, to + 1, y, 0.5]) };
  }

  /** Whether the pen only touched the glass. A small round letter ends where it began, but it is no touch. */
  touched(action, x, y, most = 6) {
    const pts = action.builder.item.pts, [px, py] = [pts[0], pts[1]], reach = most / this.view.scale;
    if (distance(...action.from, x, y) > most) return false;
    for (let i = 3; i < pts.length; i += 3) if (distance(px, py, pts[i], pts[i + 1]) > reach) return false;
    return true;
  }

  /** A short touch of the pen on a cover or the text preview is no dot. */
  tapWithPen(action, x, y) {
    const button = this.onGuide, short = performance.now() - action.begun < 300 && this.touched(action, x, y);
    this.onGuide = null;
    if (!short) return false;
    const cover = this.coverAt(x, y);
    const gap = !button && !cover && this.gapAt(x, y);
    if (!button && !gap && (!cover || this.doc.revealed.has(cover.id))) return false;
    this.clearLive();
    if (gap) this.events.box?.(gap, x, y);
    else if (button) button.click();
    else this.doc.reveal([cover.id], true);
    return true;
  }

  /** What a tap with the pen uses as well: the name of a gap, a mark, and the triangle of a fold. */
  gapAt(x, y) {
    const { atlas } = this.doc, item = this.events.box && ["box", "mark", "fold"].some((k) => atlas.of(k).size) ? this.itemAt(x, y) : null;
    return item && ((item.t === "box" && item.k === "gap") || item.t === "mark" || item.t === "fold") ? item : null;
  }

  /**
   * Two quick touches at an empty place are no dots, but a question for the menu. Next to writing
   * they stay what they are: a colon, or the dots of an umlaut.
   */
  dottedTwice(action, x, y) {
    const first = this.dotted, item = first && this.doc.items[this.doc.items.length - 1];
    this.dotted = null;
    if (!settings.quick || !this.events.quick || action.held || performance.now() - action.begun > 280 || !this.touched(action, x, y)) return false;
    if (!first || item?.id !== first.id || action.begun - first.time > 340 || distance(first.x, first.y, x, y) > 18) { this.short = true; return false; }
    const room = 34 / this.view.scale, { x: px, y: py } = this.place(x, y, action.page);
    if (this.doc.atlas.near(action.page, { x: px - room, y: py - room, w: 2 * room, h: 2 * room }).some((i) => i.id !== first.id && intersects(boundsOf(i), { x: px - room, y: py - room, w: 2 * room, h: 2 * room }))) return false;
    this.clearLive();
    this.doc.undo();
    this.doc.redoStack = first.redo; // as if the dot had never been there
    this.doc.changed({ history: true });
    return this.events.quick?.(x, y) !== false;
  }

  finishStroke(action, x, y) {
    this.short = false;
    if (action.edge) {
      this.clearLive();
      const line = action.edge.line()?.map((p) => this.place(...p, action.page));
      if (line) this.commit({ ...action.builder.item, pts: Float32Array.from(line.flatMap((p) => [p.x, p.y, 0.5])) });
      return;
    }
    if (action.held) {
      this.clearLive();
      this.commit(action.held);
      return;
    }
    if (this.tapWithPen(action, x, y) || this.dottedTwice(action, x, y)) { if (action.native) nativePen.done(); return; }
    if (action.native) requestAnimationFrame(() => nativePen.done()); // after the line is painted here
    const place = this.place(x, y, action.page);
    let stroke = action.builder.finish(place.x, place.y);
    if (stroke.t === "marker") stroke = this.alongText(stroke) || (settings.marker.straight && straightened(stroke)) || stroke;
    this.clearLive();
    if (settings.scratch && stroke.t === "pen") {
      const under = scribbledOver(stroke, this.doc.atlas.near(action.page, grow(boundsOf(stroke), 20)));
      if (under.length) {
        this.doc.apply({ items: this.without(new Set(under.map((i) => i.id))) });
        this.events.gesture?.("scratch", stroke);
        return;
      }
    }
    const redo = this.doc.redoStack;
    this.commit(stroke);
    if (this.short) this.dotted = { redo, id: this.doc.items[this.doc.items.length - 1]?.id, time: performance.now(), x, y };
  }

  commit(drawn) {
    const item = this.events.ink?.(drawn) || drawn;
    const last = this.doc.pages[this.doc.pages.length - 1];
    // What is written inside of a version belongs to it. Covers always lie on top, so with
    // covers the place is painted again instead of just adding the new line.
    const wider = grown(this.doc, item);
    if (wider) this.doc.apply({ items: [...this.doc.items.map((i) => wider.get(i.id) || i), item] });
    else if (!this.join([item])) {
      const quick = !this.doc.atlas.of("tape").size && item.t !== "tape";
      if (quick) this.paintItem(item);
      this.doc.add([item], quick ? { painted: this } : {});
    }
    // There is always an empty page to go on writing
    if (settings.endless && this.doc.meta.kind === "notebook" && last && item.p === last.id && !last.pdf) {
      this.doc.pages = [...this.doc.pages, { ...last, id: uid() }];
      this.doc.arrange();
      this.redraw();
    }
  }

  /** Add items to the version in whose frame they were made. Returns false if there is none. */
  join(items) {
    const { items: next, grown } = adopt(this.doc, items);
    if (!grown.size) return false;
    this.doc.apply({ items: [...this.doc.items.map((i) => grown.get(i.id) || i), ...next] });
    return true;
  }

  /** The pen rests at the end of a line: turn it into a clean shape if it is one. */
  hold() {
    const action = this.action;
    if (action?.type !== "draw" || action.held) return;
    const drawn = { ...action.builder.now() }, size = boundsOf(drawn);
    if (Math.max(size.w, size.h) * this.view.scale < SMALLEST_SHAPE) return;
    const shape = drawn.t === "marker" ? straightened(drawn) : recognizeShape(drawn);
    if (!shape) return;
    action.held = shape;
    if (action.native) nativePen.stop();
    navigator.vibrate?.(12);
    this.clearLive();
    drawItem(this.liveContext(action.page), shape, { ...this.env, dark: action.dark });
  }

  /** The end of a straight line can still be moved after it has snapped. */
  adjustHeld(x, y) {
    const action = this.action, place = this.place(x, y, action.page);
    if (action.held.t === "marker") {
      const [ax, ay, pressure] = action.held.pts;
      action.held = straightened({ ...action.held, pts: [ax, ay, pressure, place.x, place.y, pressure] });
      this.clearLive();
      drawItem(this.liveContext(action.page), action.held, { ...this.env, onPaper: false });
      return;
    }
    if (action.held.s !== "line") return;
    action.held = this.shapeFrom("line", ...action.held.poly[0], place.x, place.y, action.page, action.held);
    this.clearLive();
    drawItem(this.liveContext(action.page), action.held, { ...this.env, dark: action.dark });
  }

  shapeFrom(s, ax, ay, bx, by, page, style) {
    const base = { id: style.id || uid(), t: "shape", s, c: style.c, w0: style.w0 ?? style.w, f: style.fill && !["line", "arrow", "axes"].includes(s) ? style.c : null };
    if (style.d) base.d = true;
    if (page) base.p = page;
    const box = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
    if (FORMS[s]) return { ...base, s: "polygon", ...box, poly: FORMS[s].map(([u, v]) => [box.x + box.w * u, box.y + box.h * (by < ay ? 1 - v : v)]) };
    if (s === "triangle") return { ...base, s: "polygon", ...box, poly: [[box.x + box.w / 2, by < ay ? by : ay], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]] };
    return s === "line" || s === "arrow" ? { ...base, ...box, poly: [[ax, ay], [bx, by]] } : { ...base, ...box };
  }

  drawShape(x, y) {
    const action = this.action, place = this.place(x, y, action.page);
    let { x: bx, y: by } = place;
    const { s } = settings.shape;
    if (s === "line" || s === "arrow") {
      if (Math.abs(by - action.y) < Math.abs(bx - action.x) * 0.05) by = action.y;
      if (Math.abs(bx - action.x) < Math.abs(by - action.y) * 0.05) bx = action.x;
    }
    action.shape = this.shapeFrom(s, action.x, action.y, bx, by, action.page, settings.shape);
    this.clearLive();
    drawItem(this.liveContext(action.page), action.shape, { ...this.env, dark: this.darkAt(action.page, action.x, action.y) });
  }

  finishShape({ shape }) {
    this.clearLive();
    if (shape && Math.max(shape.w, shape.h) * this.view.scale > 6) this.commit(shape);
  }

  // Circuits: figures and wires on a grid

  /** How far beside a pin the pen may be, in the units of the page. */
  get grasp() {
    return clamp(18 / this.view.scale, 8, 24);
  }

  /**
   * One tool for everything: from a pin or wire one draws a wire, a part is moved by its body,
   * and on empty paper it is a wire again, or the chosen part.
   */
  startPart(tool, id, x, y, place) {
    if (tool === "stamp" && !this.stamp) tool = "wire"; // no part is chosen: then it is a wire
    const items = this.doc.itemsOn(place.page), joint = jointNear(items, place.x, place.y, tool === "stamp" ? this.grasp * 0.6 : this.grasp), base = { id, live: true, page: place.page, items, start: [x, y] };
    const chosen = this.selected();
    const through = tool === "stamp" && twoPins(this.stamp), on = this.partAt(x, y), body = on && !on.lock && isPart(on) && on.t === "fig" && joint?.kind !== "pin" && on.fig !== "node" ? on : null;
    this.loose = null;
    // What is there already is taken, not covered by another part
    if (tool === "stamp" && body) { this.action = { ...base, type: "shift", item: body, at: [place.x, place.y], piece: 0 }; return; }
    if (tool === "stamp" && (through || joint?.kind !== "pin")) {
      if (chosen.length) this.select([]);
      const near = through && (jointNear(items, place.x, place.y, this.grasp) || { x: Math.round(place.x / GRID) * GRID, y: Math.round(place.y / GRID) * GRID });
      this.action = { ...base, type: "stamp", path: [[place.x, place.y]], from: near && [near.x, near.y], joint: near?.kind };
      return this.drawPart(x, y);
    }
    const below = joint?.kind === "pin" || joint?.kind === "end" ? null : this.partAt(x, y);
    if (below && !below.lock && (isPart(below) || (chosen.includes(below) && isWire(below)))) {
      this.action = { ...base, type: "shift", item: below, at: [place.x, place.y], piece: isWire(below) ? segmentAt(below, place.x, place.y) : 0 };
      return;
    }
    const from = joint ? [joint.x, joint.y] : [Math.round(place.x / GRID) * GRID, Math.round(place.y / GRID) * GRID];
    this.action = { ...base, type: "wire", from, joint, below, path: [[place.x, place.y]] };
    this.drawPart(x, y);
  }

  /** Where the pen is: on a pin or wire nearby, or on the grid. */
  jointAt(items, place) {
    const joint = jointNear(items, place.x, place.y, this.grasp, true);
    return joint || { x: Math.round(place.x / GRID) * GRID, y: Math.round(place.y / GRID) * GRID, kind: null };
  }

  drawPart(x, y) {
    const { action } = this, place = this.place(x, y, action.page), p = action.page ? { p: action.page } : {}, far = distance(...action.start, x, y) > 7;
    action.far ||= far;
    let shown = [], rings = [], hide = null, lines = [];
    if (action.type === "stamp" && action.from && Math.max(Math.abs(place.x - action.from[0]), Math.abs(place.y - action.from[1])) >= Math.max(this.stamp.w, this.stamp.h) + GRID && this.drawThrough(action, place, p)) {
      shown = [action.item, ...action.wires];
      rings = [[...action.from, Boolean(action.joint)], [action.to.x, action.to.y, Boolean(action.to.kind)]];
    } else if (action.type === "stamp") {
      action.wires = null;
      Object.assign(action, this.stampAt(place, action.items));
      shown = [action.item, ...(action.cut?.pieces || [])];
      hide = action.cut && [action.cut.wire.id];
      if (!action.cut) { action.item = lined(action.items, action.item); lines = isPart(action.item) ? guides(action.items, action.item) : []; }
      rings = connections(action.item).filter(([a, b]) => jointNear(action.items, a, b, 1)).map(([a, b]) => [a, b, true]);
    } else if (action.type === "shift") {
      if (!action.far) return;
      const { item } = action, dx = place.x - action.at[0], dy = place.y - action.at[1];
      if (isWire(item)) action.changes = new Map([[item.id, slid(item, action.piece, dx, dy)]]);
      else {
        // Pins of the part click onto pins and wires of others
        let next = moved(item, Math.round((item.x + dx) / GRID) * GRID - item.x, Math.round((item.y + dy) / GRID) * GRID - item.y);
        if (item.x % GRID || item.y % GRID) next = moved(item, Math.round(dx / GRID) * GRID, Math.round(dy / GRID) * GRID);
        action.changes = follow(action.items, new Map([[item.id, next]]));
        const own = new Set(action.changes.keys()), others = action.items.filter((i) => !own.has(i.id));
        rings = connections(next).filter(([a, b]) => jointNear(others, a, b, 1)).map(([a, b]) => [a, b, true]);
        const straight = lined(others, next);
        if (straight !== next && (straight.x !== next.x || straight.y !== next.y)) action.changes = follow(action.items, new Map([[item.id, (next = straight)]]));
        lines = guides(others, next);
      }
      shown = [...action.changes.values()];
      hide = [...action.changes.keys()];
    } else {
      const [lx, ly] = action.path[action.path.length - 1];
      if (distance(lx, ly, place.x, place.y) > 1.5) action.path.push([place.x, place.y]);
      const to = this.jointAt(action.items, place), near = action.items.filter((i) => isWire(i) || isPart(i)), poly = action.far ? route(near, action.path, action.from, [to.x, to.y]) : [];
      action.item = poly.length > 1 ? wireOf(poly, { c: settings.shape.c, id: uid(), ...this.wireStyle, ...p }) : null;
      action.to = to;
      shown = [action.item];
      rings = [[...action.from, Boolean(action.joint)]];
      if (action.far) rings.push([to.x, to.y, Boolean(to.kind)]);
      // Pins nearby show where a wire can go
      for (const item of near) if (isPart(item)) for (const [a, b] of isBlock(item) ? sidesOf(item) : connections(item)) if (distance(a, b, place.x, place.y) < 90 / this.view.scale) rings.push([a, b, null]);
    }
    this.showParts(action.page, shown.filter(Boolean), rings, hide, this.darkAt(action.page, place.x, place.y), lines);
  }

  /** Lines of diagrams end in an arrow, those of circuits do not. */
  get wireStyle() {
    return settings.arrows[settings.partsGroup] ? { a: 1 } : {};
  }

  /** A long drag with a resistor draws wire, resistor, wire: from one pin to the other in one line. */
  drawThrough(action, place, p) {
    const [lx, ly] = action.path[action.path.length - 1];
    if (distance(lx, ly, place.x, place.y) > 1.5) action.path.push([place.x, place.y]);
    const near = action.items.filter((i) => isWire(i) || isPart(i)), to = this.jointAt(action.items, place), poly = route(near, action.path, action.from, [to.x, to.y]);
    const placed = poly.length > 1 && within(poly, { ...this.stamp, id: uid(), ...p }, { c: this.stamp.c, ...p });
    if (!placed) return false;
    Object.assign(action, { to, item: placed.part, wires: placed.pieces, cut: null });
    return true;
  }

  /** The chosen part at a place: on the grid, or within a wire that is below it. */
  stampAt(place, items) {
    const { stamp } = this, snap = (v) => Math.round(v / GRID) * GRID, item = { ...stamp, id: uid(), ...(place.page ? { p: place.page } : {}), x: snap(place.x - stamp.w / 2), y: snap(place.y - stamp.h / 2) };
    if (!isPart(item)) return { item, cut: null };
    const loose = inline(items, { ...item, x: place.x - stamp.w / 2, y: place.y - stamp.h / 2 }, this.grasp);
    if (!loose) return { item, cut: null };
    // Along the wire it keeps to the grid as well
    const level = Math.abs(connections(loose.part)[0][1] - connections(loose.part)[1][1]) < 1, part = { ...loose.part, ...(level ? { x: snap(loose.part.x) } : { y: snap(loose.part.y) }) }, cut = inline(items, part, 1);
    return cut ? { item: { ...cut.part, id: item.id }, cut } : { item: { ...loose.part, id: item.id }, cut: loose };
  }

  showParts(page, items, rings, hide, dark, lines = []) {
    const hidden = new Set(hide || []), known = [...this.hidden].filter((id) => this.partsHidden?.has(id));
    if (known.length !== hidden.size || known.some((id) => !hidden.has(id))) {
      const other = new Set([...known.filter((id) => !hidden.has(id)), ...[...hidden].filter((id) => !this.hidden.has(id))]);
      known.forEach((id) => this.hidden.delete(id));
      hidden.forEach((id) => this.hidden.add(id));
      this.partsHidden = hidden;
      this.repaintItems(this.doc.items.filter((i) => other.has(i.id)));
    }
    this.clearLive();
    const ctx = this.liveContext(page), s = this.view.scale;
    if (this.ghosting) ctx.globalAlpha = 0.5;
    for (const item of items) drawItem(ctx, item, { ...this.env, hidden: null, dark });
    ctx.globalAlpha = 1;
    if (lines.length) {
      ctx.beginPath();
      for (const [axis, at, from, to] of lines) { if (axis === "x") { ctx.moveTo(at, from - 14); ctx.lineTo(at, to + 14); } else { ctx.moveTo(from - 14, at); ctx.lineTo(to + 14, at); } }
      ctx.setLineDash([5 / s, 4 / s]);
      ctx.strokeStyle = "#ff5fa2";
      ctx.lineWidth = 1.2 / s;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const [x, y, on] of rings) {
      ctx.beginPath();
      ctx.arc(x, y, (on ? 7 : on === null ? 3.5 : 4) / s, 0, Math.PI * 2);
      ctx.strokeStyle = on ? "#2ea043" : "#4a90ff";
      ctx.fillStyle = on ? "#2ea04355" : "#4a90ff22";
      ctx.lineWidth = (on ? 2 : 1.3) / s;
      ctx.fill();
      ctx.stroke();
    }
  }

  finishPart(action, x, y) {
    const { type, item, page, far } = action;
    this.showParts(page, [], [], null, false);
    this.clearLive();
    if (type === "shift") {
      if (action.changes) { this.changeParts(page, action.changes); return this.placed(item.id); }
      if (this.selection.has(item.id) && isPart(item)) return this.events.label?.(item); // tapped again
      this.recent = null;
      return this.select([item.id]);
    }
    if (type === "stamp") {
      const name = settings.numbered && !item.cap ? nextName(action.items, item.fig) : "";
      const placed = name ? { ...item, cap: name } : item;
      if (!isPart(item) && this.join([placed])) return;
      this.changeParts(page, new Map(), [placed, ...(action.wires || action.cut?.pieces || [])], action.cut ? new Set([action.cut.wire.id]) : undefined);
      return this.placed(placed.id);
    }
    if (!far) return this.tapPart(action, x, y);
    this.chain = null;
    if (!item) return;
    this.changeParts(page, new Map(), [item]);
    // A line that ends in the open can go on with a part
    const [[ax, ay], [bx, by]] = item.poly.slice(-2), long = Math.hypot(bx - ax, by - ay) || 1;
    this.recent = null;
    this.loose = action.to.kind ? null : { page, port: [bx, by, Math.round((bx - ax) / long), Math.round((by - ay) / long)], wire: item.id };
    this.events.selection?.();
  }

  /** The part that was placed last gets buttons for what follows. */
  placed(id) {
    this.recent = id;
    this.loose = null;
    this.events.selection?.();
  }

  /** Where something can follow: at the sides of a part, or at the open end of a wire. [x, y, dx, dy] in the world. */
  openPorts() {
    if (!["wire", "stamp"].includes(this.tool) || !this.doc || this.action?.live) return null;
    const chosen = this.selected(), item = chosen.length === 1 ? chosen[0] : chosen.length ? null : this.doc.items.find((i) => i.id === this.recent);
    const world = (page, ports) => { const o = this.doc.origin(page); return ports.map(([x, y, dx, dy]) => [x + o.x, y + o.y, dx, dy]); };
    if (item && isPart(item)) { const wires = this.doc.itemsOn(item.p || null).filter((i) => i.s === "wire"), sides = sidesOf(item).filter(([x, y]) => !wires.some((w) => [w.poly[0], w.poly[w.poly.length - 1]].some(([a, b]) => Math.hypot(a - x, b - y) < 1))); return { item, sides, ports: world(item.p, sides) }; }
    if (this.loose && this.doc.items.some((i) => i.id === this.loose.wire)) return { item: null, page: this.loose.page, sides: [this.loose.port], ports: world(this.loose.page, [this.loose.port]) };
    return null;
  }

  /** Pulling at a plus: from there on it is an ordinary wire. */
  pullWire({ item, page }, side, event) {
    const where = (item ? item.p : page) || null, [x, y] = this.position(event), items = this.doc.itemsOn(where);
    this.pointers.set(event.pointerId, { x, y, type: event.pointerType });
    try { this.host.setPointerCapture(event.pointerId); } catch { /* the pointer is gone already */ }
    this.action = { type: "wire", id: event.pointerId, live: true, page: where, items, start: [x - 20, y], from: [side[0], side[1]], joint: true, far: true, path: [[side[0], side[1]]] };
    this.drawPart(x, y);
  }

  /** Puts a part next to another one, or at the end of a wire, already connected. */
  addNext({ item, page }, side, id) {
    const where = item ? item.p : page, items = this.doc.itemsOn(where), p = where ? { p: where } : {}, name = settings.numbered ? nextName(items, id) : "";
    const next = { ...newFigure(id, settings.shape.c), id: uid(), ...p, ...(name ? { cap: name } : {}) }, { part, wire } = nextTo(items, side, next, { c: settings.shape.c, ...this.wireStyle, ...p });
    if (item) this.changeParts(where, new Map(), [part, wire].filter(Boolean));
    else {
      // The wire goes on to the pin instead of ending beside it
      const old = this.doc.items.find((i) => i.id === this.loose.wire), whole = wire && wireOf(tidy([...old.poly, ...wire.poly]), old);
      this.changeParts(where, whole ? new Map([[old.id, whole]]) : new Map(), [part]);
    }
    this.selection.clear();
    this.placed(part.id);
    // It should be seen, together with the buttons around it
    const b = this.doc.worldBounds(part), [x, y] = this.toScreen(b.x, b.y), s = this.view.scale, room = 70, left = x - room, right = x + b.w * s + room, top = y - room, bottom = y + b.h * s + room;
    const dx = left < this.span.x ? this.span.x - left : right > this.width ? this.width - right : 0, dy = top < this.top ? this.top - top : bottom > this.height ? this.height - bottom : 0;
    if (dx || dy) this.glide({ ...this.view, x: this.view.x + dx, y: this.view.y + dy });
    this.drawOverlay();
  }

  /** Tapping from pin to pin draws wires as well. */
  tapPart({ page, from, joint, below, items }) {
    const { chain } = this;
    if (this.selection.size && !chain) return this.select([]);
    if (chain && (chain.page || null) === (page || null)) {
      if (distance(...chain.at, ...from) < 1) { this.chain = null; return this.drawOverlay(); }
      const poly = connect(items.filter((i) => isWire(i) || isPart(i)), chain.at, from), last = chain.wire && this.doc.items.find((i) => i.id === chain.wire);
      const wire = last ? wireOf(tidy([...last.poly, ...poly]), last) : wireOf(poly, { c: settings.shape.c, id: uid(), ...this.wireStyle, ...(page ? { p: page } : {}) });
      this.chain = joint ? null : { page, at: from, wire: wire.id }; // at a pin it ends, elsewhere it goes on
      this.changeParts(page, last ? new Map([[last.id, wire]]) : new Map(), last ? [] : [wire]);
      return this.drawOverlay();
    }
    if (joint && joint.kind !== "wire") { this.chain = { page, at: from }; return this.drawOverlay(); }
    this.chain = null;
    if (below) this.select([below.id]);
  }

  /** Parts changed, came or went: one step to undo, with the dots where wires meet. */
  changeParts(page, changes, added = [], removed = new Set()) {
    const on = (i) => (i.p || null) === (page || null), before = this.doc.items, next = [...before.filter((i) => !removed.has(i.id)).map((i) => changes.get(i.id) || i), ...added];
    const dot = dots(before.filter(on), next.filter(on), added.find(isWire)?.c || [...changes.values()].find((i) => i.c)?.c);
    this.doc.apply({ items: [...next.filter((i) => !dot.removed.has(i.id)), ...dot.added] });
    this.events.selection?.();
  }

  /** Without these items, and without dots that only they needed. */
  without(ids) {
    const before = this.doc.items, next = before.filter((i) => !ids.has(i.id));
    if (!before.some((i) => ids.has(i.id) && (isWire(i) || isPart(i)))) return next;
    const gone = new Set();
    for (const page of new Set(before.filter((i) => ids.has(i.id)).map((i) => i.p || null))) { const on = (i) => (i.p || null) === page; dots(before.filter(on), next.filter(on)).removed.forEach((id) => gone.add(id)); }
    return next.filter((i) => !gone.has(i.id));
  }

  /** The chosen part follows the pen before it touches the screen. */
  ghost(event) {
    this.ghosting = true;
    if (event) this.previewPart(event.clientX, event.clientY); else this.previewPart(-1e6, 0);
    this.ghosting = false;
    if (!event) this.drawOverlay();
  }

  /** For parts that are dragged from the bar or the library onto the page. */
  previewPart(clientX, clientY, drop = false) {
    const box = this.host.getBoundingClientRect(), [x, y] = [clientX - box.left, clientY - box.top], place = x >= 0 && y >= 0 && x <= box.width && y <= box.height ? this.place(x, y) : null;
    if (!place) { this.showParts(null, [], [], null, false); this.clearLive(); return false; }
    this.action = { type: "stamp", live: true, page: place.page, items: this.doc.itemsOn(place.page), start: [x, y] };
    this.drawPart(x, y);
    const { action } = this;
    this.action = null;
    if (drop) this.finishPart(action, x, y);
    return true;
  }

  // Making room between lines

  below(page, y) {
    return this.doc.itemsOn(page).filter((i) => !i.lock && this.middleOf(i) > y);
  }

  middleOf(item) {
    const b = boundsOf(item);
    return b.y + b.h / 2;
  }

  drawRoom(y) {
    const { action } = this, below = this.below(action.page, action.y), above = this.doc.itemsOn(action.page).filter((i) => this.middleOf(i) <= action.y);
    // Closing a gap stops where the lines would touch
    const top = Math.min(...below.map((i) => boundsOf(i).y)), bottom = Math.max(...above.map((i) => boundsOf(i).y + boundsOf(i).h), action.page ? 0 : -Infinity);
    action.by = Math.max((y - action.from) / this.view.scale, Math.min(0, bottom + 4 - top));
    if (!Number.isFinite(action.by)) action.by = 0;
    this.clearLive();
    const ctx = this.liveContext(action.page), o = this.doc.origin(action.page), s = this.view.scale;
    const [left, right] = action.page ? [0, o.w] : [this.toWorld(0, 0)[0], this.toWorld(this.width, 0)[0]], [from, to] = [action.y, action.y + action.by];
    ctx.fillStyle = "rgba(31,111,235,.12)";
    ctx.fillRect(left, Math.min(from, to), right - left, Math.abs(to - from));
    ctx.strokeStyle = "#1f6feb";
    ctx.lineWidth = 2 / s;
    ctx.beginPath();
    for (const line of [from, to]) { ctx.moveTo(left, line); ctx.lineTo(right, line); }
    ctx.stroke();
  }

  finishRoom({ page, y, by }) {
    this.clearLive();
    const items = this.below(page, y);
    if (Math.abs(by) > 2 && items.length) this.doc.replace(new Map(items.map((i) => [i.id, moved(i, 0, by)])));
  }

  // Covers

  drawTape(x, y) {
    const { action } = this, place = this.place(x, y, action.page);
    action.moved ||= distance(...action.from, x, y) > 8;
    if (settings.tape.box) {
      // A box is a line through its middle that is as thick as the box is high
      const { x: bx, y: by, w, h } = this.boxFrom(action, x, y);
      action.item = { ...action.builder.item, b: true, w: Math.max(1, h), pts: [bx, by + h / 2, 0.5, bx + w, by + h / 2, 0.5] };
    } else {
      action.builder.add(place.x, place.y);
      const item = { ...action.builder.item };
      action.item = straightened(item)?.pts && this.nearlyStraight(item.pts) ? straightened(item) : item;
    }
    this.clearLive();
    drawItem(this.liveContext(action.page), action.item, { ...this.env, revealed: null });
  }

  /** Along a line of text one wants a straight strip, not a wobbly one. */
  nearlyStraight(pts) {
    const n = pts.length, length = distance(pts[0], pts[1], pts[n - 3], pts[n - 2]);
    if (length < 20) return false;
    for (let i = 3; i < n; i += 3) if (segmentDistance(pts[i], pts[i + 1], pts[0], pts[1], pts[n - 3], pts[n - 2]) > Math.max(5, length * 0.05)) return false;
    return true;
  }

  finishTape({ item, moved: wasMoved }, x, y) {
    this.clearLive();
    if (!wasMoved || !item) return this.tap(x, y);
    const whole = { ...item, pts: Float32Array.from(item.pts) };
    this.commit((!item.b && this.alongText(whole)) || whole);
  }

  coverAt(x, y) {
    const [wx, wy] = this.toWorld(x, y);
    return [...this.doc.items].reverse().find((item) => {
      const o = this.doc.origin(item.p);
      return item.t === "tape" && hits(item, wx - o.x, wy - o.y, 2 / this.view.scale);
    });
  }

  /** Lift the next cover, for practicing without looking for it. */
  revealNext() {
    const next = this.doc.covers().find((cover) => !this.doc.revealed.has(cover.id));
    if (!next) return false;
    const box = this.doc.worldBounds(next), [x, y] = this.toScreen(box.x, box.y), s = this.view.scale;
    this.doc.reveal([next.id], true);
    if (y < this.top + 20 || y + box.h * s > this.height - 40 || x + box.w * s < 0 || x > this.width) {
      this.glide({ ...this.view, y: this.view.y + this.height * 0.35 - y, x: x + box.w * s < 0 || x > this.width ? this.view.x + this.width / 2 - x : this.view.x });
    }
    return true;
  }

  // Cutting out a part of a page

  boxFrom(action, x, y) {
    const place = this.place(x, y, action.page), page = this.doc.pages.find((p) => p.id === action.page);
    const [px, py] = page ? [clamp(place.x, 0, page.w), clamp(place.y, 0, page.h)] : [place.x, place.y];
    return { x: Math.min(action.x, px), y: Math.min(action.y, py), w: Math.abs(px - action.x), h: Math.abs(py - action.y) };
  }

  drawSnip(x, y) {
    const { action } = this;
    action.box = this.boxFrom(action, x, y);
    this.clearLive();
    const ctx = this.liveContext(action.page), s = this.view.scale, { x: bx, y: by, w, h } = action.box;
    ctx.fillStyle = "rgba(31,111,235,.14)";
    ctx.fillRect(bx, by, w, h);
    ctx.strokeStyle = "#1f6feb";
    ctx.lineWidth = 2 / s;
    ctx.setLineDash([7 / s, 5 / s]);
    ctx.strokeRect(bx, by, w, h);
    ctx.setLineDash([]);
  }

  finishSnip({ page, box }, x, y) {
    this.clearLive();
    if (this.temporary && (!box || Math.max(box.w, box.h) * this.view.scale < 9)) return this.tap(x, y); // where things are chosen, the pen can tap as well
    if (box && (this.doc.isBoard || this.doc.pages.some((p) => p.id === page)) && Math.min(box.w, box.h) * this.view.scale > 12) this.events.snip?.(page, box);
  }

  // Pointing at something: the line fades away and is never saved

  laser(x, y, begin = false) {
    this.trail ??= [];
    this.trail.push({ x, y, begin, time: performance.now() });
    if (this.fading) return;
    const frame = () => {
      this.shows(this.tip);
      const now = performance.now(), ctx = this.tip.ctx, r = this.ratio;
      this.trail = this.trail.filter((p) => now - p.time < 900);
      ctx.setTransform(r, 0, 0, r, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.lineCap = "round";
      ctx.lineWidth = 5;
      for (let i = 1; i < this.trail.length; i++) {
        const [a, b] = [this.trail[i - 1], this.trail[i]];
        if (b.begin) continue;
        ctx.strokeStyle = `rgba(230,40,40,${1 - (now - b.time) / 900})`;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      this.fading = this.trail.length ? requestAnimationFrame(frame) : null;
    };
    this.fading = requestAnimationFrame(frame);
  }

  // Erasing

  eraseTo(x, y) {
    const action = this.action;
    this.showCursor(x, y, "eraser");
    const steps = Math.max(1, Math.ceil(distance(action.x, action.y, x, y) / 8)), left = new Map();
    for (let i = 1; i <= steps; i++) this.eraseAt(action.x + ((x - action.x) * i) / steps, action.y + ((y - action.y) * i) / steps, left);
    [action.x, action.y] = [x, y];
    this.erased(left);
  }

  /** The dots of a letter, which go with it: small, at its upper half, and closer to it than to anything else. */
  dotsOf(item) {
    const line = core(item), small = (b) => Math.max(b.w, b.h) < 3.4, tall = Math.min(line.h, 24);
    if (small(line) || line.h > 90) return [];
    const near = this.writingAround(item, 10, tall), from = (stroke, x, y) => { const pts = samplesOf(stroke); let best = Infinity; for (let i = 0; i < pts.length; i += 2) best = Math.min(best, distance(pts[i], pts[i + 1], x, y)); return best; };
    return near.filter((dot) => {
      if (dot === item) return false;
      const b = core(dot), x = b.x + b.w / 2, y = b.y + b.h / 2;
      if (!small(b) || x < line.x - 1.5 || x > line.x + line.w + 1.5 || y > line.y + line.h * 0.35) return false;
      const own = from(item, x, y);
      return own < Math.max(6, tall) && !near.some((o) => o !== item && o !== dot && !small(core(o)) && from(o, x, y) < own);
    });
  }

  /** `left`: what remains of each thing that was touched, item -> pieces. */
  eraseAt(x, y, left) {
    const place = this.place(x, y);
    if (!place) return;
    const { mode, size, markers } = settings.eraser, radius = ERASERS[size - 1] / this.view.scale;
    const { action } = this, near = this.doc.atlas.near(place.page, { x: place.x - radius, y: place.y - radius, w: 2 * radius, h: 2 * radius });
    // Whoever rubs out a cover does not want to lose what is below it
    const onCover = (item) => item.t === "tape" && !markers && !this.doc.revealed.has(item.id) && (item.p || null) === place.page && hits(item, place.x, place.y, 0);
    action.covers ||= near.some(onCover);
    for (const item of near) {
      const erasable = (markers ? item.t === "marker" : action.covers ? item.t === "tape" : isStroke(item) || item.t === "shape" || (item.t === "fig" && (item.own || !figure(item.fig)?.flat))) && !item.lock && (item.p || null) === place.page;
      if (!erasable) continue;
      if (mode !== "part" || item.t === "tape") { if (hits(item, place.x, place.y, radius)) { left.set(item, []); if (item.t === "pen") for (const dot of this.dotsOf(item)) left.set(dot, []); } continue; }
      let cut = false;
      const pieces = (left.get(item) || [item]).flatMap((piece) => { const rest = eraseFrom(piece, place.x, place.y, radius); cut ||= Boolean(rest); return rest || piece; });
      if (cut) left.set(item, pieces);
    }
  }

  /** Take out what was erased since the last picture, in one go. */
  erased(left) {
    if (!left.size) return;
    const items = this.doc.items.slice(), changed = [...left.keys()].map((i) => this.doc.worldBounds(i));
    for (const [item, pieces] of left) { const at = items.indexOf(item); if (at >= 0) items.splice(at, 1, ...pieces); }
    this.doc.items = items;
    this.known = { items, pages: this.doc.pages };
    this.repaint(changed);
  }

  finishErasing({ before }) {
    let after = this.doc.items;
    this.doc.items = before;
    if (after !== before) { const gone = difference(before, after).removed.filter((i) => isWire(i) || isPart(i)), left = gone.length ? new Set(after.map((i) => i.id)) : null; if (gone.some((i) => !left.has(i.id))) { const kept = new Set(this.without(new Set(before.filter((i) => !left.has(i.id)).map((i) => i.id))).map((i) => i.id)), old = new Set(before.map((i) => i.id)); after = after.filter((i) => kept.has(i.id) || !old.has(i.id)); } }
    if (after !== before) this.doc.apply({ items: after });
    if (settings.eraser.back && after !== before && this.tool === "eraser") this.setTool(this.drawnWith || "pen");
  }

  // Lasso

  startLasso(id, x, y) {
    const box = this.adding ? null : this.selectionBox();
    if (box) {
      const [wx, wy] = this.toWorld(x, y);
      const [cx, cy] = this.toScreen(box.x + box.w, box.y + box.h);
      const type = distance(cx, cy, x, y) < HANDLE ? "scale" : contains(box, wx, wy) ? "move" : null;
      if (type) {
        const items = this.withPassengers(this.selected());
        this.action = { type, id, live: true, x, y, box, items, moved: false, dx: 0, dy: 0, factor: 1 };
        return;
      }
      this.select([]);
    }
    this.action = { type: "lasso", id, live: true, path: [[x, y]], start: [x, y] };
  }

  /** What lies on a PDF or picture of a board travels with it. */
  withPassengers(items) {
    const result = new Map(items.map((i) => [i.id, i]));
    for (const base of items.filter((i) => ["pdf", "image", "clip", "plot"].includes(i.t) || i.s === "table" || i.t === "box" || (i.t === "shape" && i.f))) {
      const from = this.doc.items.indexOf(base);
      this.doc.items.forEach((i, index) => index > from && (i.p || null) === (base.p || null) && !i.lock && encloses(boundsOf(base), boundsOf(i)) && result.set(i.id, i));
    }
    // When a whole version moves, its place and the other versions move along
    for (const frame of framesOf(this.doc)) {
      const members = membersOf(this.doc, frame);
      if (members.length && members.every((i) => result.has(i.id))) result.set(frame.id, frame);
    }
    return [...result.values()];
  }

  extendLasso(x, y) {
    const { action } = this, { path } = action, [lx, ly] = path[path.length - 1];
    if (settings.lasso === "box") {
      const [ax, ay] = path[0];
      action.path = [[ax, ay], [x, ay], [x, y], [ax, y]];
    } else if (distance(lx, ly, x, y) > 2) path.push([x, y]);
    this.lassoFrame ??= requestAnimationFrame(() => { this.lassoFrame = null; if (this.action?.type === "lasso") this.drawLasso(this.action); });
  }

  /** The loop as it is drawn, and what it would select if the pen were lifted now. */
  drawLasso(action) {
    const { path } = action, { live, ratio: r } = this, { ctx } = live, now = performance.now();
    if (!action.looked || now - action.looked > LIGHT) { action.looked = now; this.lightUp(action, this.within(path)); }
    this.shows(live);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (settings.lasso === "box" && action.box) ctx.clearRect(...action.box);
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.strokeStyle = "#4a90ff";
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    if (settings.lasso === "box") {
      path.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fillStyle = "#4a90ff1c";
      ctx.fill();
      // Only the part of the layer that is drawn on is cleared the next time
      action.box = this.livePart(path.reduce((b, [px, py]) => union(b, { x: px * r, y: py * r, w: 0, h: 0 }), null), 12 * r);
    } else {
      // Only what is new is drawn, so that a long loop is as quick as a short one
      const from = action.drawn || 0;
      ctx.lineDashOffset = action.length || 0;
      ctx.moveTo(...path[from]);
      for (let i = from + 1; i < path.length; i++) { ctx.lineTo(...path[i]); action.length = (action.length || 0) + distance(...path[i - 1], ...path[i]); }
      action.drawn = path.length - 1;
    }
    ctx.stroke();
    ctx.restore();
  }

  /** What is in the loop, in blue, on a layer of its own. Only what came in or left is drawn. */
  lightUp(action, found) {
    const { tip, doc } = this, { ctx } = tip, view = this.pixelView(), now = new Set(found), lit = action.lit || new Set(), gone = [...lit].filter((i) => !now.has(i)), fresh = found.filter((i) => !lit.has(i));
    action.lit = now;
    if (!gone.length && !fresh.length) return;
    this.shows(tip);
    tip.style.opacity = "0.6";
    if (gone.length) {
      const box = gone.reduce((b, i) => union(b, doc.worldBounds(i)), null), part = this.livePart({ x: box.x * view.scale + view.x, y: box.y * view.scale + view.y, w: box.w * view.scale, h: box.h * view.scale }, 12 * this.ratio), room = grow(box, 30 / this.view.scale);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      ctx.rect(...part);
      ctx.clip();
      ctx.clearRect(...part);
      this.drawLight(ctx, view, [...now].filter((i) => lit.has(i) && intersects(doc.worldBounds(i), room)));
      ctx.restore();
    }
    this.drawLight(ctx, view, fresh);
  }

  /** A wide line along everything that is written. */
  drawLight(ctx, view, items) {
    const lines = new Map();
    for (const item of items) {
      const o = this.doc.origin(item.p);
      if (!isStroke(item)) {
        const b = this.doc.worldBounds(item);
        ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
        ctx.fillStyle = "#4a90ff55";
        ctx.fillRect(b.x, b.y, b.w, b.h);
        continue;
      }
      const key = `${item.p || ""} ${Math.ceil(item.w / 3)}`, points = samplesOf(item);
      if (!lines.has(key)) lines.set(key, { o, w: item.w, path: new Path2D() });
      const { path } = lines.get(key);
      path.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
      if (points.length === 2) path.lineTo(points[0] + 0.01, points[1]);
    }
    ctx.strokeStyle = "#4a90ff";
    ctx.lineCap = ctx.lineJoin = "round";
    for (const { o, w, path } of lines.values()) { // one path for each page: many lines are painted as fast as one
      ctx.setTransform(view.scale, 0, 0, view.scale, view.x + o.x * view.scale, view.y + o.y * view.scale);
      ctx.lineWidth = w + 5 / this.view.scale;
      ctx.stroke(path);
    }
  }

  /** A box in pixels of the upper layers, a little larger and not beyond their edges. */
  livePart(box, more) {
    const x = Math.max(0, Math.floor(box.x - more)), y = Math.max(0, Math.floor(box.y - more));
    return [x, y, Math.min(this.live.width, Math.ceil(box.x + box.w + more)) - x, Math.min(this.live.height, Math.ceil(box.y + box.h + more)) - y];
  }

  /** What is moved, as one picture. Large ones are a little coarser until they are put down. */
  pictureOf(items, box) {
    if (items.length < CARRIED) return null; // few things are painted just as fast
    const { ready } = this;
    this.ready = null;
    if (ready?.items === items && ready.size === this.view.scale) return ready;
    const view = this.pixelView(), room = grow(box, 12), scale = Math.min(view.scale, 2400 / room.w, 2400 / room.h), canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [Math.ceil(room.w * scale), Math.ceil(room.h * scale)];
    const ctx = canvas.getContext("2d");
    for (const item of items) {
      const o = this.doc.origin(item.p);
      ctx.setTransform(scale, 0, 0, scale, (o.x - room.x) * scale, (o.y - room.y) * scale);
      drawItem(ctx, item, { ...this.env, hidden: null, onPaper: false, pixels: scale });
    }
    canvas.className = "carried";
    Object.assign(canvas.style, { width: `${room.w * this.view.scale}px`, height: `${room.h * this.view.scale}px` });
    return { canvas, room, items, size: this.view.scale };
  }

  /** The picture of what was carried stays until the real things are painted in its place. */
  putDown(picture) {
    const wait = (n) => requestAnimationFrame(() => (n && this.doc && this.sheet.open ? wait(n - 1) : picture.canvas.remove()));
    if (picture) wait(40);
  }

  /** Everything that lies in a loop on the screen. Half of an item is enough, nobody draws exact loops. */
  within(path) {
    const loop = new Loop(path.map(([px, py]) => this.toWorld(px, py))), found = [];
    for (const item of this.near(loop.box)) {
      if (item.lock || item.t === "alt") continue;
      const points = samplesOf(item), { x, y } = this.doc.origin(item.p), half = points.length / 4;
      let inside = 0;
      for (let i = 0; i < points.length; i += 2) if (loop.has(points[i] + x, points[i + 1] + y)) inside++;
      if (inside >= half) found.push(item);
    }
    return found;
  }

  finishLasso({ path }, x, y) {
    this.clearLive();
    const size = path.reduce((most, [px, py]) => Math.max(most, distance(px, py, path[0][0], path[0][1])), 0);
    if (size < 10) return this.tap(x, y);
    this.select([...(this.adding ? this.selection : []), ...this.within(path).map((i) => i.id)]);
  }

  transformSelection(x, y) {
    const action = this.action, { box, items } = action;
    if (!action.moved && distance(action.x, action.y, x, y) < 5) return;
    if (!action.moved) {
      action.moved = true;
      items.forEach((i) => this.hidden.add(i.id));
      this.events.selection?.(true);
      this.repaintItems(items);
      action.picture = this.pictureOf(items, box);
      if (action.picture) this.host.append(action.picture.canvas);
    }
    const s = this.view.scale;
    if (action.type === "move") {
      [action.dx, action.dy] = [(x - action.x) / s, (y - action.y) / s];
      if (items.some(isPart) && items.every((i) => (i.p || null) === (items[0].p || null))) {
        // Wires that are attached come along
        const [dx, dy] = [action.dx, action.dy].map((v) => Math.round(v / GRID) * GRID), changes = follow(this.doc.itemsOn(items[0].p), new Map(items.map((i) => [i.id, moved(i, dx, dy)])));
        return this.showParts(items[0].p, [...changes.values()], [], [...changes.keys()], false);
      }
    }
    else {
      const [sx, sy] = this.toScreen(box.x, box.y);
      action.factor = clamp(Math.max((x - sx) / (box.w * s), (y - sy) / (box.h * s)), 0.1, 12);
    }
    this.clearLive();
    if (action.picture) {
      // An element of its own: the graphics chip moves it, and nothing has to be painted
      const { canvas, room } = action.picture, f = action.type === "move" ? 1 : action.factor;
      const [px, py] = action.type === "move" ? [room.x + action.dx, room.y + action.dy] : [box.x + (room.x - box.x) * f, box.y + (room.y - box.y) * f], [left, top] = this.toScreen(px, py);
      canvas.style.transform = `translate(${left}px, ${top}px) scale(${f})`;
      return;
    }
    for (const item of items) {
      const ctx = this.liveContext(item.p), o = this.doc.origin(item.p);
      if (action.type === "move") ctx.translate(action.dx, action.dy);
      else {
        ctx.translate(box.x - o.x, box.y - o.y);
        ctx.scale(action.factor, action.factor);
        ctx.translate(o.x - box.x, o.y - box.y);
      }
      drawItem(ctx, item, { ...this.env, hidden: null, onPaper: false, pixels: s * this.ratio });
    }
  }

  finishTransform({ type, box, items, moved: wasMoved, dx, dy, factor, x, y, picture }) {
    this.putDown(picture);
    this.hidden.clear();
    this.clearLive();
    if (!wasMoved) return this.tap(x, y);
    // Parts of circuits stay on their grid
    if (type === "move" && items.some((i) => isPart(i) || isWire(i))) [dx, dy] = [Math.round(dx / GRID) * GRID, Math.round(dy / GRID) * GRID];
    // Dropped on another page: everything goes there together
    const target = type === "move" && !this.doc.isBoard ? this.doc.nearestPage(box.y + box.h / 2 + dy, box.x + box.w / 2 + dx) : null;
    const changes = new Map(items.map((item) => {
      const o = this.doc.origin(item.p);
      if (type === "scale") return [item.id, this.refit(scaled(item, box.x - o.x, box.y - o.y, factor, factor))];
      const to = target ? this.doc.origin(target.id) : o;
      const next = moved(item, dx + o.x - to.x, dy + o.y - to.y);
      const on = (i) => ({ ...i, p: target.id, ...(i.v ? { v: i.v.map((version) => version && version.map(on)) } : {}) });
      return [item.id, target ? on(next) : next];
    }));
    const page = items[0]?.p || null;
    if (type === "move" && (!target || target.id === page) && items.some(isPart) && items.every((i) => (i.p || null) === page)) this.changeParts(page, follow(this.doc.itemsOn(page), changes));
    else this.doc.replace(changes);
    this.events.selection?.();
  }

  refit(item) {
    return item.text !== undefined ? { ...item, h: Math.max(item.t === "note" ? item.h : 0, textHeight(item)) } : item;
  }

  /** Handwriting beside a line on the same page. */
  writingAround(item, wide, high) {
    const b = boundsOf(item);
    return this.doc.atlas.near(item.p, { x: b.x - wide, y: b.y - high, w: b.w + 2 * wide, h: b.h + 2 * high }).filter((i) => i.t === "pen" && !i.lock && !i.link);
  }

  /** The word a letter belongs to. */
  wordOf(item) {
    return item.t === "pen" && !item.link && !item.lock ? wordWith(this.writingAround(item, 320, 60), item.id).map((i) => i.id) : [item.id];
  }

  /** What a tap of the lasso takes: the whole word, with another tap the whole line, and then only this stroke. */
  wordOrLine(item) {
    const word = this.wordOf(item), is = (ids) => ids.length === this.selection.size && ids.every((id) => this.selection.has(id));
    if (item.t !== "pen" || item.lock || !this.selection.has(item.id)) return word;
    const line = (linesOfWriting(this.writingAround(item, 1400, 60)).find((l) => l.some((i) => i.id === item.id)) || [item]).map((i) => i.id);
    return is(word) && line.length > word.length ? line : is(line) || (is(word) && word.length > 1) ? [item.id] : word;
  }

  /** What lies in an area of the world, in the order in which it is drawn. */
  near(area) {
    const { doc } = this;
    return doc.isBoard ? doc.atlas.near(null, area) : doc.pagesIn(area, 40).flatMap((page) => { const o = doc.origin(page.id); return doc.atlas.near(page.id, { ...area, x: area.x - o.x, y: area.y - o.y }); });
  }

  itemAt(x, y) {
    const [wx, wy] = this.toWorld(x, y), reach = 9 / this.view.scale;
    return this.near({ x: wx - reach, y: wy - reach, w: 2 * reach, h: 2 * reach }).reverse().find((item) => {
      const o = this.doc.origin(item.p);
      return hits(item, wx - o.x, wy - o.y, reach);
    });
  }

  /** With the tools for parts the whole area of a block counts, not only its lines. */
  partAt(x, y) {
    const found = this.itemAt(x, y);
    if (found && (isPart(found) || found.s !== "wire")) return found;
    const [wx, wy] = this.toWorld(x, y);
    return this.near({ x: wx - 1, y: wy - 1, w: 2, h: 2 }).reverse().find((i) => { if (!isPart(i) || !isBlock(i)) return false; const o = this.doc.origin(i.p); return wx - o.x > i.x && wy - o.y > i.y && wx - o.x < i.x + i.w && wy - o.y < i.y + i.h; }) || found;
  }

  /** The card of a question at a place, if there is one. */
  cardAt(x, y) {
    if (this.doc?.meta.kind !== "exam") return null;
    const [wx, wy] = this.toWorld(x, y);
    return this.doc.items.find((i) => i.q && contains(i, wx, wy)) || null;
  }

  /** A short touch: select, open or edit what is there. */
  tap(x, y) {
    const item = this.itemAt(x, y), now = performance.now();
    const again = this.tapped && now - this.tapped.time < 380 && distance(this.tapped.x, this.tapped.y, x, y) < 25;
    this.tapped = { time: now, x, y };
    if (this.events.tap?.(item, x, y)) return;
    const cover = this.coverAt(x, y);
    if (cover && this.tool !== "lasso") return this.doc.reveal([cover.id]);
    if (cover && !this.selection.has(cover.id)) return this.select([cover.id]);
    if (this.tool === "tape") return;
    if (item?.text && !item.lock) {
      const [wx, wy] = this.toWorld(x, y), o = this.doc.origin(item.p), ticked = toggleBox(item, wx - o.x, wy - o.y);
      if (ticked) return this.doc.replace(new Map([[item.id, ticked]]));
    }
    if (item?.link && this.tool !== "lasso") return this.events.follow?.(item.link);
    if (["box", "mark", "fold"].includes(item?.t) && this.events.box) return this.events.box(item, x, y);
    if (item?.q || item?.of) return this.events.openCard?.(item.of ? this.doc.items.find((i) => i.q && i.doc === item.of) || item : item);
    if (item?.t === "pdf") {
      const [wx, wy] = this.toWorld(x, y);
      if (wy < item.y + HEADER && wx > item.x + item.w - 115) {
        const step = wx < item.x + item.w - 56 ? -1 : 1;
        this.events.turnCard?.(item, step);
        return;
      }
      if (again) return this.events.openCard?.(item, this.cardBox(item));
    }
    if (again && item?.t === "pen" && this.tool !== "lasso" && this.events.convert?.(item)) return;
    if (item?.text !== undefined && (again || this.tool === "text" || this.tool === "note")) return this.editText(item);
    if (this.tool === "lasso" && this.adding) {
      // Tapping takes one more, or puts it back
      if (item) { const word = this.wordOf(item); this.select(this.selection.has(item.id) ? [...this.selection].filter((i) => !word.includes(i)) : [...this.selection, ...word]); }
    } else if (this.tool === "lasso") this.select(item ? this.wordOrLine(item) : []);
    else if (["pdf", "image", "clip", "plot"].includes(item?.t)) this.select([item.id]);
    else if (this.selection.size) this.select([]);
    if (!item && again) {
      this.tapped = null; // a third touch begins anew
      if (!this.events.quick?.(x, y) && !settings.lockZoom) this.glide(this.zoomedOut());
    }
  }

  /** What is inserted next comes to this place on the screen, unless one touches the page before. */
  landAt({ x, y }) {
    const [wx, wy] = this.toWorld(x, y);
    this.landing = [wx, wy];
  }

  /** Tapping twice switches between the whole width and a closer look. */
  zoomedOut() {
    const box = this.doc.isBoard ? this.doc.extent() : this.doc.extent();
    if (!box) return this.view;
    if (this.doc.isBoard) return this.viewFor(box);
    const scale = clamp((this.span.w - 24) / box.w, this.least, 2.2), [, wy] = this.toWorld(0, this.height / 2);
    return this.limited({ scale, x: this.span.middle, y: this.height / 2 - wy * scale });
  }

  cardBox(item) {
    const [x, y] = this.toScreen(item.x, item.y + HEADER);
    return { x, y, w: item.w * this.view.scale, h: (item.h - HEADER) * this.view.scale };
  }

  // Typed text --------------------------------------------------------------------------------------------

  placeText(tool, x, y) {
    const item = this.itemAt(x, y);
    if (item?.text !== undefined) return this.editText(item);
    const place = this.place(x, y);
    if (!place) return;
    const isNote = tool === "note";
    const width = isNote ? 190 : 260;
    const page = place.page && this.doc.pages.find((p) => p.id === place.page);
    const next = {
      id: uid(), t: tool, x: page ? clamp(place.x, 0, Math.max(0, page.w - width)) : place.x, y: place.y - (isNote ? 0 : 10),
      w: width, h: isNote ? 110 : 24, text: "", size: settings.text.size, ...(settings.text.b && !isNote ? { b: true } : {}),
      c: isNote ? BLACK : settings.text.c,
      ...(isNote ? { f: settings.note } : {}), ...(place.page ? { p: place.page } : {}),
    };
    if (!isNote) Object.assign(next, onRules(page, next.y, next.size));
    this.editText(next, true);
  }

  editText(item, isNew = false) {
    this.finishText();
    this.select([]);
    const area = document.createElement("textarea");
    area.className = "text-editor";
    area.value = item.text;
    area.spellcheck = true;
    const pad = item.t === "note" ? 10 : 0;
    Object.assign(area.style, {
      width: `${item.w}px`, minHeight: `${item.h}px`, fontSize: `${item.size}px`, padding: `${pad}px`,
      color: item.t === "note" ? item.c : shown(item.c, { dark: this.darkAt(item.p, item.x, item.y) }), background: item.f || (this.darkAt(item.p, item.x, item.y) ? "#202020ee" : "#ffffffee"),
    });
    const fitHeight = () => { area.style.height = "auto"; area.style.height = `${Math.max(item.h, area.scrollHeight)}px`; this.keepTypingVisible(); };
    area.addEventListener("input", fitHeight);
    area.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) this.continueList(e); });
    area.style.fontWeight = item.b ? "bold" : "normal";
    area.style.lineHeight = `${spacing(item)}px`;
    this.typing = { area, item, isNew, fitHeight };
    this.host.append(area);
    this.placeEditor();
    this.hidden.add(item.id);
    this.repaintItems([item]);
    fitHeight();
    area.focus();
    this.events.typing?.();
  }

  /** Start the current line with a box or a dot, or take it away again. */
  toggleLineStart(mark) {
    if (!this.typing) return;
    const { area, fitHeight } = this.typing, { value, selectionStart } = area;
    const start = value.lastIndexOf("\n", selectionStart - 1) + 1, line = value.slice(start);
    const old = [OPEN, TICKED, "\u2022 "].find((m) => line.startsWith(m)) || "";
    const next = old === mark ? "" : mark;
    area.setRangeText(next, start, start + old.length, "preserve");
    area.selectionStart = area.selectionEnd = Math.max(start, selectionStart + next.length - old.length);
    fitHeight();
  }

  /** Enter goes on with the list; Enter on an empty entry ends it. */
  continueList(event) {
    const { area, fitHeight } = this.typing, { value, selectionStart } = area;
    const start = value.lastIndexOf("\n", selectionStart - 1) + 1, line = value.slice(start, selectionStart);
    const mark = [OPEN, TICKED, "\u2022 "].find((m) => line.startsWith(m));
    if (!mark) return;
    event.preventDefault();
    if (line === mark) area.setRangeText("", start, selectionStart, "end");
    else area.setRangeText(`\n${mark === TICKED ? OPEN : mark}`, selectionStart, area.selectionEnd, "end");
    fitHeight();
  }

  /** Change color, size or weight of the text that is being typed or selected. */
  styleText(values) {
    if (this.typing) {
      const { area, fitHeight, item } = this.typing;
      const { lh, ...plain } = { ...this.typing.item, ...values }, page = this.doc.pages.find((p) => p.id === plain.p);
      this.typing.item = { ...plain, ...(plain.t === "text" && lh ? onRules(page, plain.y, plain.size) : {}) };
      area.style.lineHeight = `${spacing(this.typing.item)}px`;
      this.placeEditor();
      this.typing.styled = true;
      const { size, c, b } = this.typing.item;
      Object.assign(area.style, { fontSize: `${size}px`, color: shown(c, { dark: this.darkAt(item.p, item.x, item.y) }), fontWeight: b ? "bold" : "normal" });
      fitHeight();
    } else {
      const texts = this.selected().filter((i) => i.text !== undefined);
      if (texts.length) this.doc.replace(new Map(texts.map((i) => [i.id, this.refit({ ...i, ...values })])));
    }
  }

  /** The keyboard takes half of the screen: keep what is typed in the free half. */
  keepTypingVisible() {
    if (!this.typing) return;
    const box = this.typing.area.getBoundingClientRect(), host = this.host.getBoundingClientRect(), below = box.bottom + 24 - host.bottom, above = host.top + this.top - box.top;
    const by = below > 0 ? -Math.min(below, box.top - host.top - this.top) : above > 0 ? above : 0;
    if (Math.abs(by) < 1) return;
    this.view = { ...this.view, y: this.view.y + by };
    this.placeEditor();
    this.soon();
  }

  placeEditor() {
    if (!this.typing) return;
    const { area, item } = this.typing, o = this.doc.origin(item.p);
    const [x, y] = this.toScreen(item.x + o.x, item.y + o.y);
    area.style.transform = `translate(${x}px, ${y}px) scale(${this.view.scale})`;
  }

  finishText() {
    this.tellPen();
    if (!this.typing) return;
    const { area, item, isNew, styled } = this.typing;
    this.typing = null;
    area.remove();
    this.hidden.delete(item.id);
    const text = area.value.replace(/\s+$/, "");
    if (!text) {
      if (!isNew) this.doc.remove(new Set([item.id]));
    } else if (text !== item.text || styled) {
      const next = this.refit({ ...item, text });
      if (isNew) this.join([next]) || this.doc.add([next]);
      else this.doc.replace(new Map([[item.id, next]]));
    }
    this.redraw();
    this.events.typing?.();
  }

  // Commands on the selection --------------------------------------------------------------------------------

  deleteSelection() {
    this.doc.apply({ items: this.without(new Set(this.selection)) });
    this.select([]);
  }

  /** Change every selected item with a function. */
  alter(change) {
    const changes = new Map(this.selected().map((i) => [i.id, change(i)])), page = this.selected()[0]?.p;
    if (this.selected().every((i) => i.t === "fig" && (i.p || null) === (page || null))) this.changeParts(page, follow(this.doc.itemsOn(page), changes));
    else this.doc.replace(changes);
    this.events.selection?.();
  }

  recolor(color) {
    const changes = new Map(this.selected().map((i) => [i.id, i.t === "note" ? { ...i, f: color } : { ...i, c: color }]));
    this.doc.replace(changes);
  }

  copies(items, offset = 18) {
    return cloned(items.map((item) => moved(item, offset, offset))).map(({ g, ...item }) => item);
  }

  duplicate() {
    const next = this.copies(this.selected());
    this.doc.add(next);
    this.select(next.map((i) => i.id));
  }

  reorder(toFront) {
    const [inside, others] = [this.selected(), this.doc.items.filter((i) => !this.selection.has(i.id))];
    this.doc.apply({ items: toFront ? [...others, ...inside] : [...inside, ...others] });
  }

  lock(on) {
    this.doc.replace(new Map(this.selected().map((i) => [i.id, { ...i, lock: on || undefined }])));
    if (on) this.select([]);
    else this.events.selection?.();
  }

  /** Put the selected items next to each other. */
  arrange(layout) {
    const box = this.selectionBox(), placed = this.events.arranged(this.selected(), layout);
    const changes = new Map(placed.map((item) => [item.id, moved(item, box.x, box.y)]));
    this.doc.replace(changes);
    this.showAll(this.selectionBox());
    this.events.selection?.();
  }

  /** Make sure that something can be seen as a whole. */
  showAll(box) {
    const [x, y] = this.toScreen(box.x, box.y), s = this.view.scale;
    if (x < 0 || y < this.top || x + box.w * s > this.width || y + box.h * s > this.height) this.glide(this.viewFor(box, 60, Math.max(1, s)));
  }

  /** Put new items in the middle of what is visible, or next to everything if it is full there. */
  insert(items) {
    let box = null;
    for (const item of items) box = union(box, boundsOf(item));
    let [cx, cy] = this.landing || this.toWorld(this.width / 2, this.height / 2);
    if (this.doc.isBoard && !this.landing) {
      const spot = { x: cx - box.w / 2, y: cy - box.h / 2, w: box.w, h: box.h }, all = this.doc.extent();
      if (all && this.doc.items.some((i) => intersects(boundsOf(i), spot))) cx = all.x + all.w + 60 + box.w / 2;
    }
    const page = this.doc.isBoard ? null : this.doc.nearestPage(cy, cx), o = this.doc.origin(page?.id);
    const fits = page ? Math.min(1, (page.w - 40) / box.w, (page.h - 40) / box.h) : 1;
    if (fits < 1) {
      items = items.map((item) => scaled(item, box.x, box.y, fits, fits));
      box = { ...box, w: box.w * fits, h: box.h * fits };
    }
    let [dx, dy] = [cx - o.x - box.x - box.w / 2, cy - o.y - box.y - box.h / 2];
    if (page) {
      dx = clamp(dx, -box.x, Math.max(-box.x, page.w - box.w - box.x));
      dy = clamp(dy, -box.y, Math.max(-box.y, page.h - box.h - box.y));
    }
    // Circuits come to the grid, so that new wires fit
    const pin = fits === 1 && items.filter((i) => isWire(i) || isPart(i)).flatMap((i) => (isWire(i) ? [i.poly[0]] : connections(i)))[0];
    if (pin) [dx, dy] = [Math.round((pin[0] + dx) / GRID) * GRID - pin[0], Math.round((pin[1] + dy) / GRID) * GRID - pin[1]];
    const next = cloned(items.map((item) => moved(item, dx, dy))).map(({ p, g, ...rest }) => (page ? { ...rest, p: page.id } : rest));
    this.landing = null;
    this.join(next) || this.doc.add(next);
    this.setTool("lasso");
    this.select(next.map((i) => i.id));
    if (this.doc.isBoard) this.showAll(this.selectionBox());
    return next;
  }
}
