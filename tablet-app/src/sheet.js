// The painted picture of a document. It is larger than the screen, so that moving only shifts it
// and zooming only scales it, which the graphics chip does by itself. What comes into view next is
// painted ahead in small blocks, with the time that is left in each frame.
//
// Two kinds of coordinates: a "view" maps the world to pixels of the screen, `painted` maps it to
// pixels of the canvas. Boxes that wait to be painted are kept in the world.
//
// Every frame in which the canvas changes costs a copy of it. So it changes rarely: strips that
// come into view are painted in one go, and nothing is painted ahead while the picture moves.
// Lines that were just written lie on small canvases above it, until the pen rests.

const BLOCK = 448, FRAME = 7; // pixels, milliseconds
const cut = (a, b) => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y; return w > 0 && h > 0 ? { x, y, w, h } : null; };
/** What of a rectangle lies outside of another one. */
const outside = (a, b) => {
  const c = cut(a, b);
  if (!c) return [a];
  return [{ ...a, h: c.y - a.y }, { ...a, y: c.y + c.h, h: a.y + a.h - c.y - c.h }, { x: a.x, y: c.y, w: c.x - a.x, h: c.h }, { x: c.x + c.w, y: c.y, w: a.x + a.w - c.x - c.w, h: c.h }].filter((r) => r.w > 0 && r.h > 0);
};
const blocksOf = (r) => { const list = []; for (let y = r.y; y < r.y + r.h; y += BLOCK) for (let x = r.x; x < r.x + r.w; x += BLOCK) list.push({ x, y, w: Math.min(BLOCK, r.x + r.w - x), h: Math.min(BLOCK, r.y + r.h - y) }); return list; };

export class Sheet {
  /** `paint(ctx, view, area)` paints a part of the document; `busy()` tells when nothing may disturb. */
  constructor(host, paint, busy) {
    Object.assign(this, { paint, busy, painted: null, view: null, rough: [], cost: 0, at: 0, width: 1, height: 1, ratio: 1, color: "#000" });
    this.canvas = document.createElement("canvas");
    this.frame = document.createElement("div"); // moves and scales everything
    this.frame.className = "layer base";
    this.frame.append(this.canvas);
    this.pieces = [];
    this.ctx = this.canvas.getContext("2d", { alpha: false });
    this.still = null; // a second canvas for a moment after zooming
    host.append(this.frame);
  }

  size(width, height, ratio) {
    const large = width * height > 5.5e6;
    [this.width, this.height, this.ratio] = [width, height, ratio];
    [this.mx, this.my] = [Math.round(width * (large ? 0.06 : 0.12)), Math.round(height * (large ? 0.14 : 0.24))];
    [this.canvas.width, this.canvas.height] = [width + 2 * this.mx, height + 2 * this.my];
    Object.assign(this.canvas.style, { width: `${this.canvas.width / ratio}px`, height: `${this.canvas.height / ratio}px` });
    Object.assign(this.frame.style, { width: this.canvas.style.width, height: this.canvas.style.height });
    this.painted = null;
    this.still = null;
    this.rough = [];
    this.merge(false);
  }

  /** Give the memory back while no document is open. */
  clear() {
    this.painted = this.view = this.still = null;
    this.rough = [];
    this.merge(false);
  }

  get whole() {
    return { x: 0, y: 0, w: this.canvas.width, h: this.canvas.height };
  }

  /** The part of the canvas that is on the screen. */
  seen(view = this.view) {
    const p = this.painted, k = view.scale / p.scale;
    return { x: p.x - view.x / k, y: p.y - view.y / k, w: this.width / k, h: this.height / k };
  }

  toWorld(r) {
    const p = this.painted;
    return { x: (r.x - p.x) / p.scale, y: (r.y - p.y) / p.scale, w: r.w / p.scale, h: r.h / p.scale };
  }

  toCanvas(b, more = 0) {
    const p = this.painted, x = Math.round(b.x * p.scale + p.x), y = Math.round(b.y * p.scale + p.y);
    if (!more) return cut({ x, y, w: Math.round((b.x + b.w) * p.scale + p.x) - x, h: Math.round((b.y + b.h) * p.scale + p.y) - y }, this.whole);
    const l = Math.floor(b.x * p.scale + p.x) - more, t = Math.floor(b.y * p.scale + p.y) - more;
    return cut({ x: l, y: t, w: Math.ceil((b.x + b.w) * p.scale + p.x) + more - l, h: Math.ceil((b.y + b.h) * p.scale + p.y) + more - t }, this.whole);
  }

  place(view) {
    this.view = view;
    const p = this.painted, k = view.scale / p.scale;
    this.frame.style.transform = `translate(${(view.x - p.x * k) / this.ratio}px, ${(view.y - p.y * k) / this.ratio}px)${k === 1 ? "" : ` scale(${k})`}`;
  }

  fill(r) {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.fillStyle = this.color;
    this.ctx.fillRect(r.x, r.y, r.w, r.h);
  }

  /** Paint later. `soft`: something can be seen there already, only not sharp. */
  put(rects, soft = false) {
    for (const r of rects) for (const b of blocksOf(r)) this.rough.push({ ...this.toWorld(b), soft });
  }

  /** Everything that can be seen is up to date afterwards. `dirty` are places in the world that changed. */
  show(view, { all = false, dirty = [] } = {}) {
    if (all || this.painted?.scale !== view.scale) return this.everything(view);
    const room = this.seen(view), { canvas } = this, right = canvas.width - room.x - this.width, below = canvas.height - room.y - this.height;
    // At the end of what is painted, the picture moves within the canvas; in full documents earlier, so that there is time
    const [dx, dy] = this.view ? [view.x - this.view.x, view.y - this.view.y] : [0, 0], early = this.cost > 30 ? 0.3 : 0;
    if (Math.min(room.x, right, room.y, below) < 0 || (dx > 0 && room.x < this.mx * early) || (dx < 0 && right < this.mx * early) || (dy > 0 && room.y < this.my * early) || (dy < 0 && below < this.my * early)) if (!this.center(view, dx, dy)) return this.everything(view);
    if (dx || dy) this.moved = performance.now();
    const seen = this.seen(view), now = [];
    if (dirty.length) this.merge();
    for (const box of dirty) {
      const r = this.toCanvas(box, 3), c = r && cut(r, seen);
      if (c) now.push(c);
      if (r) this.put(outside(r, seen));
    }
    if (now.reduce((sum, r) => sum + r.w * r.h, 0) > this.width * this.height * 1.2) return this.everything(view);
    for (const r of now) this.paint(this.ctx, this.painted, r);
    this.place(view);
    this.needed();
    this.later();
  }

  everything(view) {
    const start = performance.now();
    this.painted = { scale: view.scale, x: view.x + this.mx, y: view.y + this.my };
    this.merge(false);
    this.rough = [];
    const seen = { x: this.mx, y: this.my, w: this.width, h: this.height };
    this.fill(this.whole);
    this.paint(this.ctx, this.painted, seen);
    this.put(outside(this.whole, seen));
    this.place(view);
    this.at = performance.now();
    this.cost = this.at - start;
    this.later();
  }

  /** Shift the picture within the canvas, with most of the reserve ahead. False if nothing of it could be used again. */
  center(view, vx = 0, vy = 0) {
    const ahead = (v, m) => Math.round(m * (1 + 0.8 * Math.sign(v)));
    const { canvas, ctx, painted: p } = this, next = { scale: p.scale, x: view.x + ahead(vx, this.mx), y: view.y + ahead(vy, this.my) }, dx = next.x - p.x, dy = next.y - p.y;
    if (Math.abs(dx) > canvas.width * 0.9 || Math.abs(dy) > canvas.height * 0.9) return false;
    this.merge();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(canvas, dx, dy);
    ctx.globalCompositeOperation = "source-over";
    this.painted = next;
    const strips = outside(this.whole, { x: dx, y: dy, w: canvas.width, h: canvas.height }), part = strips.reduce((sum, r) => sum + r.w * r.h, 0) / (this.width * this.height);
    if (this.cost * part < 14) for (const r of strips) this.paint(ctx, next, r);
    else this.put(strips);
    return true;
  }

  /** Blocks without anything on them that have come into view cannot wait. */
  needed() {
    if (!this.rough.some((b) => !b.soft)) return;
    const seen = this.seen();
    this.merge();
    this.rough = this.rough.filter((box) => {
      const r = box.soft ? null : this.toCanvas(box);
      if (!r || !cut(r, seen)) return true;
      this.paint(this.ctx, this.painted, r);
      return false;
    });
  }

  /** During a gesture. */
  move(view) {
    if (!this.painted) return this.everything(view);
    if (this.painted.scale === view.scale) return this.show(view);
    // Only if the picture got too coarse, or too small for the screen, or if it is painted quickly
    const zoom = view.scale / this.painted.scale, late = performance.now() - this.at;
    if (late > 120 && (this.cost < 14 || ((zoom < 0.5 || zoom > 3) && late > this.cost * 6))) return this.everything(view);
    this.moved = performance.now();
    this.place(view);
  }

  /** The gesture is over: what was scaled gets sharp in blocks, those in the middle first. */
  rest(view) {
    if (!this.painted) return this.everything(view);
    if (this.painted.scale === view.scale) return this.show(view);
    if (this.cost < 24) return this.everything(view);
    this.merge();
    const { canvas, ctx, painted: p } = this, k = view.scale / p.scale, still = (this.still ??= document.createElement("canvas"));
    if (still.width !== canvas.width || still.height !== canvas.height) [still.width, still.height] = [canvas.width, canvas.height];
    still.getContext("2d", { alpha: false }).drawImage(canvas, 0, 0);
    this.painted = { scale: view.scale, x: view.x + this.mx, y: view.y + this.my };
    this.fill(this.whole);
    ctx.setTransform(k, 0, 0, k, this.painted.x - p.x * k, this.painted.y - p.y * k);
    ctx.drawImage(still, 0, 0);
    this.rough = [];
    const seen = { x: this.mx, y: this.my, w: this.width, h: this.height };
    this.put([seen], true);
    this.put(outside(this.whole, seen));
    this.place(view);
    this.at = performance.now();
    this.later();
  }

  /** With the time that is left in each frame, the block that is nearest to the middle of the screen. */
  later() {
    if (!this.rough.length) return;
    this.waiting ??= requestAnimationFrame(() => {
      this.waiting = null;
      if (!this.painted || !this.view || !this.rough.length) return;
      const waits = this.cost < 60 && performance.now() - (this.moved || 0) < 90; // the picture is moving
      if (!this.busy() && !waits) {
        this.merge();
        const start = performance.now(), seen = this.seen(), [cx, cy] = [seen.x + seen.w / 2, seen.y + seen.h / 2], p = this.painted;
        const far = (b) => (b.soft ? 0 : 1e6) + Math.hypot((b.x + b.w / 2) * p.scale + p.x - cx, (b.y + b.h / 2) * p.scale + p.y - cy);
        this.rough = this.rough.map((b) => [far(b), b]).sort((a, b) => a[0] - b[0]).map(([, b]) => b);
        do { const r = this.toCanvas(this.rough.shift()); if (r) this.paint(this.ctx, p, r); } while (this.rough.length && performance.now() - start < FRAME);
      }
      this.later();
    });
  }

  /** Paint one more thing on top of everything, in the `box` of the world. Only if the picture has the right size. */
  add(view, draw, box = null) {
    if (this.painted?.scale !== view.scale) return false;
    const r = box && this.toCanvas(box, 4), p = this.painted;
    if (box && !r) return true; // not on this part of the document
    if (!r || r.w * r.h > this.width * this.height * 0.2 || this.pieces.length > 60) {
      this.merge();
      draw(this.ctx, p);
      return true;
    }
    const canvas = document.createElement("canvas"), k = this.ratio;
    [canvas.width, canvas.height] = [r.w, r.h];
    canvas.style.cssText = `left: ${r.x / k}px; top: ${r.y / k}px; width: ${r.w / k}px; height: ${r.h / k}px`;
    draw(canvas.getContext("2d"), { scale: p.scale, x: p.x - r.x, y: p.y - r.y });
    this.frame.append(canvas);
    this.pieces.push({ canvas, r });
    this.mergeSoon();
    return true;
  }

  mergeSoon() {
    clearTimeout(this.merging);
    this.merging = setTimeout(() => (this.busy() ? this.mergeSoon() : this.merge()), 900);
  }

  /** The small pieces become part of the picture. Without `keep`, everything is painted anyway. */
  merge(keep = true) {
    if (!this.pieces.length) return;
    clearTimeout(this.merging);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const { canvas, r } of this.pieces) { if (keep) this.ctx.drawImage(canvas, r.x, r.y); canvas.remove(); }
    this.pieces = [];
  }

  /** What is on the screen, as a picture of its own. For tests. */
  flat() {
    this.merge();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [this.width, this.height];
    const ctx = (canvas.ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true }));
    ctx.fillStyle = this.color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (this.painted && this.view) { const p = this.painted, k = this.view.scale / p.scale; ctx.setTransform(k, 0, 0, k, this.view.x - p.x * k, this.view.y - p.y * k); ctx.drawImage(this.canvas, 0, 0); ctx.setTransform(1, 0, 0, 1, 0, 0); }
    return canvas;
  }
}
