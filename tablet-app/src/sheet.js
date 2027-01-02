// The painted picture of a document, in tiles. Moving only shifts them and zooming only scales
// them, which the graphics chip does by itself. What comes into view is painted in small steps,
// with the time that is left in each frame, and the writing by threads of their own (inkers.js).
// So nothing ever holds up the pen, however full a note is.
//
// Up to three levels lie above each other:
//   base   the whole board (or the pages around) in a coarse version, painted when there is time.
//          It shows through wherever nothing better is ready.
//   old    what was shown before zooming, until the sharp tiles are there
//   main   tiles in exactly the size of the screen
//
// Coordinates: a "view" maps the world to pixels of the screen. The pixels of a level are the
// world times its scale; tile (i, j) begins at pixel (i * TILE + gx, j * TILE) of its level.

import { inkers } from "./inkers.js";

const TILE = 1022, EDGE = 1, SIZE = TILE + 2 * EDGE; // neighbours overlap a little, so that no gap can be seen while zooming
const FRAME = 7, FIRST = 24; // milliseconds for each frame, and for what changed or is seen for the first time
const COARSE = 8, MANY = 700, ORDERS = 4; // tiles of the base; things painted in one go; orders at the same time
const now = () => performance.now(), nameOf = (i, j) => (i + 1048576) * 2097152 + j + 1048576;
const cut = (a, b) => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y; return w > 0 && h > 0 ? { x, y, w, h } : null; };
const both = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
const WHOLE = { x: 0, y: 0, w: SIZE, h: SIZE };
// What painting came to: the time is over, threads are still at work, or everything is there
const LATE = 0, WAITS = 1, READY = 2;

export class Sheet {
  /**
   * `work` does what depends on the document:
   *   plan(view, area, rough)     what there is to paint in an area
   *   inkOf(plan)                 the writing in it as an order for the threads, or null
   *   steps(ctx, plan, pictures)  paints it in small steps, with the pictures the threads have drawn
   *   count(view, area)           how many things there are
   *   inUse(box)                  whether anything can be at a place of the world
   *   overview(seen, tile, most)  what the base should show: { scale, gx, box }, or null
   *   special                     paints what does not get smaller from far away, or null if the base cannot be used
   *   busy()                      whether one is drawing right now
   */
  constructor(host, work) {
    Object.assign(this, { work, base: null, old: null, main: null, view: null, width: 1, height: 1, ratio: 1, color: "#000", spare: [], cost: 0, moved: 0, entered: 0, way: [0, 0], orders: 0, alone: false });
    this.frame = document.createElement("div");
    this.frame.className = "layer base";
    host.append(this.frame);
  }

  size(width, height, ratio) {
    if (ratio !== this.ratio) this.clear();
    Object.assign(this, { width, height, ratio });
  }

  /** Give the memory back while no document is open. */
  clear() {
    for (const level of this.levels) this.drop(level);
    this.base = this.old = this.main = this.view = null;
    for (const canvas of this.spare) canvas.width = canvas.height = 0;
    this.spare = [];
    clearTimeout(this.pause);
  }

  get levels() {
    return [this.base, this.old, this.main].filter(Boolean);
  }

  // Levels and tiles ------------------------------------------------------------------

  level(scale, rough = false, gx = 0) {
    const element = document.createElement("div");
    element.className = "tiles";
    if (rough) this.frame.prepend(element); else this.frame.append(element);
    return { scale, rough, gx, tiles: new Map(), empty: new Set(), used: new Set(), ox: 0, oy: 0, placed: false, element };
  }

  drop(level) {
    if (!level) return;
    level.element.remove();
    for (const tile of level.tiles.values()) this.recycle(tile);
    level.tiles.clear();
  }

  canvas() {
    const canvas = this.spare.pop() || document.createElement("canvas");
    if (canvas.width !== SIZE) {
      canvas.width = canvas.height = SIZE;
      canvas.ctx = canvas.getContext("2d", { alpha: false });
      // The system may take the memory away while the app is in the background
      canvas.addEventListener("contextrestored", () => { this.stale(); this.later(); });
    }
    canvas.style.width = canvas.style.height = `${SIZE / this.ratio}px`;
    return canvas;
  }

  giveBack(canvas) {
    canvas.remove();
    if (this.spare.length < 4) this.spare.push(canvas); else canvas.width = canvas.height = 0;
  }

  recycle(tile) {
    this.stop(tile);
    this.giveBack(tile.canvas);
  }

  /** What of a level can be seen, in its pixels, with some more around it (in pixels of the screen). */
  seen(level, [mx, my] = [0, 0]) {
    const k = this.view.scale / level.scale;
    return { x: (-this.view.x - mx) / k, y: (-this.view.y - my) / k, w: (this.width + 2 * mx) / k, h: (this.height + 2 * my) / k };
  }

  /** The view with which a tile is painted. */
  viewOf(level, { i, j }) {
    return { scale: level.scale, x: EDGE - i * TILE - level.gx, y: EDGE - j * TILE };
  }

  /** The places of tiles that touch a rectangle, without those where nothing is. */
  cells(level, r, each) {
    const [i0, j0, i1, j1] = [Math.floor((r.x - level.gx) / TILE), Math.floor(r.y / TILE), Math.floor((r.x + r.w - level.gx - 1e-6) / TILE), Math.floor((r.y + r.h - 1e-6) / TILE)], s = level.scale;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const name = nameOf(i, j), tile = level.tiles.get(name);
      if (!tile && !level.used.has(name)) {
        if (level.empty.has(name)) continue;
        if (!this.work.inUse({ x: (i * TILE + level.gx - 4) / s, y: (j * TILE - 4) / s, w: (TILE + 8) / s, h: (TILE + 8) / s })) { level.empty.add(name); continue; }
        level.used.add(name);
      }
      each(tile, i, j, name);
    }
  }

  begin(level, i, j, name) {
    const tile = { i, j, name, canvas: this.canvas(), on: false, todo: [WHOLE], job: null };
    level.tiles.set(name, tile);
    this.put(level, tile);
    return tile;
  }

  put(level, { i, j, canvas }) {
    canvas.style.transform = `translate(${(i * TILE + level.gx - level.ox - EDGE) / this.ratio}px, ${(j * TILE - level.oy - EDGE) / this.ratio}px)`;
  }

  place(view) {
    const { view: last } = this;
    if (last && (view.x !== last.x || view.y !== last.y || view.scale !== last.scale)) {
      this.moved = now();
      if (view.scale === last.scale) this.way = [view.x - last.x, view.y - last.y];
    }
    this.view = view;
    for (const level of this.levels) {
      const k = view.scale / level.scale, [l, t] = [-view.x / k, -view.y / k];
      // Large numbers would make the picture tremble, so a level is counted from a place nearby
      if (!level.placed || Math.abs(l - level.ox) > 40000 || Math.abs(t - level.oy) > 40000) {
        [level.ox, level.oy, level.placed] = [Math.round(l / TILE) * TILE, Math.round(t / TILE) * TILE, true];
        for (const tile of level.tiles.values()) this.put(level, tile);
      }
      level.element.style.transform = `translate(${(view.x + level.ox * k) / this.ratio}px, ${(view.y + level.oy * k) / this.ratio}px)${k === 1 ? "" : ` scale(${k})`}`;
    }
  }

  /** A new size: the tiles that were shown stay until the sharp ones are there. */
  enter(view) {
    const { main } = this;
    if (main) {
      let useful = false;
      for (const tile of main.tiles.values()) { this.stop(tile); useful ||= tile.on; }
      if (useful || !this.old) { this.drop(this.old); this.old = main; } else this.drop(main);
    }
    this.main = this.level(view.scale);
    this.entered = now();
    this.complete = false;
  }

  /** Only tiles that can be seen are part of the page: each one there costs a little with every picture. */
  hang() {
    for (const level of this.levels) {
      const r = this.seen(level, [64, 64]);
      for (const tile of level.tiles.values()) {
        const on = tile.on && tile.i * TILE + level.gx < r.x + r.w && (tile.i + 1) * TILE + level.gx > r.x && tile.j * TILE < r.y + r.h && (tile.j + 1) * TILE > r.y;
        if (on !== Boolean(tile.canvas.parentNode)) { if (on) level.element.append(tile.canvas); else tile.canvas.remove(); }
      }
    }
  }

  // What is out of date -----------------------------------------------------------------

  /** Everything is painted again. Until then the tiles show what they have. */
  stale() {
    for (const level of this.levels) { level.empty.clear(); level.used.clear(); for (const tile of level.tiles.values()) { this.stop(tile); tile.todo = [WHOLE]; } }
  }

  /** Something changed in a box of the world. */
  spoil(box) {
    for (const level of this.levels) {
      level.empty.clear(); // there may be something now where nothing was, or the other way round
      level.used.clear();
      const r = this.pixels(level, box);
      this.touched(level, r, (tile) => this.add_(level, tile, r));
    }
  }

  pixels({ scale: s }, box) {
    const l = Math.floor(box.x * s) - 3, t = Math.floor(box.y * s) - 3;
    return { x: l, y: t, w: Math.ceil((box.x + box.w) * s) + 3 - l, h: Math.ceil((box.y + box.h) * s) + 3 - t };
  }

  /** A part of a tile has to be painted again. What is being painted right now goes on, and this comes after it. */
  add_(level, tile, r) {
    const part = cut({ ...r, x: r.x - tile.i * TILE - level.gx + EDGE, y: r.y - tile.j * TILE + EDGE }, WHOLE), { todo, job } = tile, from = job ? 1 : 0;
    if (!part || (!job && todo[0] === WHOLE)) return;
    const near = todo.findIndex((o, i) => i >= from && cut(o, part));
    if (near >= 0) todo[near] = both(todo[near], part); else todo.push(part);
    if (todo.length > 6) todo.splice(from, todo.length, todo.slice(from).reduce(both));
  }

  /** Tiles there are that touch a rectangle in the pixels of their level. */
  touched(level, r, each) {
    const [i0, j0, i1, j1] = [Math.floor((r.x - level.gx - EDGE) / TILE), Math.floor((r.y - EDGE) / TILE), Math.floor((r.x + r.w - level.gx + EDGE) / TILE), Math.floor((r.y + r.h + EDGE) / TILE)];
    for (const tile of level.tiles.values()) if (tile.i >= i0 && tile.i <= i1 && tile.j >= j0 && tile.j <= j1) each(tile);
  }

  // Painting one tile -----------------------------------------------------------------------

  /** Go on with a tile until a time. */
  finish(level, tile, until) {
    const view = this.viewOf(level, tile), { work } = this;
    while (tile.todo.length) {
      if (now() > until) return LATE;
      if (!tile.job && !this.start(level, tile, view)) return WAITS;
      const { job } = tile;
      while (job.areas.length) {
        // The next part: what is there, and the writing in it as an order for the threads
        if (!job.plan) {
          job.plan = work.plan(view, job.areas[0], level.rough);
          job.order = this.alone || !inkers.there ? null : work.inkOf(job.plan);
          if (job.order) { this.orders++; job.cancel = inkers.ask(job.order, (pictures) => { this.orders--; job.order = job.cancel = null; job.pictures = pictures; if (tile.job === job) this.later(); }); }
        }
        if (job.order) return WAITS;
        job.steps ??= work.steps(job.canvas.ctx, job.plan, job.pictures);
        // A small part of what can be seen is painted at once, everything else with pauses
        while (!job.steps.next().done) if (job.whole && now() > until) return LATE;
        job.pictures?.forEach((p) => p.close());
        job.areas.shift();
        job.plan = job.pictures = job.steps = null;
      }
      tile.todo.shift();
      tile.job = null;
      if (job.canvas !== tile.canvas) {
        const old = tile.canvas;
        tile.canvas = job.canvas;
        this.put(level, tile);
        if (old.parentNode) old.replaceWith(tile.canvas);
        this.giveBack(old);
      }
    }
    tile.on = true;
    return READY;
  }

  /** Begin with the first thing to do for a tile. False if the threads have enough to do. */
  start(level, tile, view) {
    if (this.orders >= ORDERS && !this.alone) return false;
    const r = tile.todo[0], whole = r === WHOLE || r.w * r.h > SIZE * SIZE * 0.5;
    // A whole tile on a canvas of its own, so that nobody sees it half finished
    const canvas = whole && tile.on ? this.canvas() : tile.canvas, job = (tile.job = { canvas, whole, areas: [whole ? WHOLE : r], plan: null, order: null, pictures: null, steps: null, cancel: null });
    if (!whole) return true;
    if (canvas.ctx.reset) canvas.ctx.reset(); else canvas.width = SIZE; // what was begun before may have left its clipping behind
    if (this.fromBase(level, tile, view, canvas.ctx)) { job.areas = []; return true; }
    // Very many things are painted in strips
    const parts = Math.min(16, Math.ceil(this.work.count(view, WHOLE) / MANY)), h = Math.ceil(SIZE / parts);
    if (parts > 1) { job.areas = []; for (let y = 0; y < SIZE; y += h) job.areas.push({ x: 0, y, w: SIZE, h: Math.min(h, SIZE - y) }); }
    return true;
  }

  /** What was begun for a tile is not needed any more. */
  stop(tile) {
    const { job } = tile;
    if (!job) return;
    if (job.cancel) { job.cancel(); this.orders--; }
    job.pictures?.forEach((p) => p.close());
    if (job.canvas !== tile.canvas) this.giveBack(job.canvas);
    tile.job = null;
    if (tile.todo.length && job.whole) tile.todo = [WHOLE];
  }

  /** From far away the coarse version is sharp enough, and much quicker than thousands of lines. */
  fromBase(level, tile, view, ctx) {
    const { base } = this, special = base && level !== base && level.scale <= base.scale * 1.01 && this.work.special;
    if (!special) return false;
    const k = base.scale / level.scale, parts = [];
    let complete = true;
    this.cells(base, { x: (tile.i * TILE + level.gx - EDGE) * k, y: (tile.j * TILE - EDGE) * k, w: SIZE * k, h: SIZE * k }, (t) => { if (!t?.on || t.todo.length) complete = false; else parts.push(t); });
    if (!complete) return false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.color;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.imageSmoothingQuality = "high";
    for (const t of parts) ctx.drawImage(t.canvas, EDGE, EDGE, TILE, TILE, (t.i * TILE + base.gx) / k + view.x, (t.j * TILE) / k + view.y, TILE / k, TILE / k);
    special(ctx, view, WHOLE);
    return true;
  }

  // Painting everything that matters, in the right order ---------------------------------------

  /** Tiles of a level in a rectangle that are missing or out of date, the most important first. */
  missing(level, r) {
    const list = [], cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    this.cells(level, r, (tile, i, j, name) => {
      if (tile?.on && !tile.todo.length) return;
      // What shows something wrong comes before what shows something coarse
      list.push({ far: (tile?.on ? 0 : 1e7) + Math.hypot((i + 0.5) * TILE + level.gx - cx, (j + 0.5) * TILE - cy), tile, i, j, name });
    });
    return list.sort((a, b) => a.far - b.far);
  }

  /** Paint those tiles until a time. Tiles that show something wrong may take longer. */
  all(level, r, until, urgent = until) {
    let state = READY;
    for (const { tile, i, j, name } of this.missing(level, r)) {
      const one = this.finish(level, tile || this.begin(level, i, j, name), tile?.on ? urgent : until);
      if (one === LATE) return LATE;
      if (one === WAITS) state = WAITS;
    }
    return state;
  }

  /** Paint until a time. Tells how far it came: "late", "waits" (for threads), "seen" (all that can be seen), "done". */
  paint(until, { ahead = false, urgent = until } = {}) {
    const { main } = this;
    if (!main) return "done";
    const k = this.view.scale / main.scale;
    // While one zooms out, tiles of the old size would only be thrown away again
    if (k === 1 || (k > 0.8 && k < 2.2) || (!this.base && k > 0.5 && k < 4)) {
      const state = this.all(main, this.seen(main), until, urgent);
      if (state !== READY) return state === LATE ? "late" : "waits";
      if (k === 1) {
        if (this.old) { this.drop(this.old); this.old = null; }
        if (!this.complete) { this.complete = true; this.cost = now() - this.entered; }
      }
    }
    // Coarse tiles that can be seen must not show what is gone
    for (const level of [this.old, this.base]) if (level) {
      const r = this.seen(level);
      for (const tile of level.tiles.values()) if (tile.on && tile.todo.length && cut({ x: tile.i * TILE + level.gx, y: tile.j * TILE, w: TILE, h: TILE }, r)) { const state = this.finish(level, tile, urgent); if (state !== READY) return state === LATE ? "late" : "waits"; }
    }
    if (k !== 1) return "done";
    if (!ahead) return "seen";
    // More than can be seen, above all where the picture was moving to
    const [dx, dy] = this.way, around = this.seen(main, [this.width * 0.16, this.height * 0.5]);
    around.x -= Math.sign(dx) * this.width * 0.1;
    around.y -= Math.sign(dy) * this.height * 0.3;
    let state = this.all(main, around, until);
    if (state === READY) { this.tidy(main, around, 0.6); state = this.coarse(until); }
    return state === LATE ? "late" : state === WAITS ? "waits" : "done";
  }

  /** The coarse version of everything, or of what is near. */
  coarse(until) {
    const seen = this.seen(this.main), s = this.main.scale, wish = this.work.overview({ x: seen.x / s, y: seen.y / s, w: seen.w / s, h: seen.h / s }, TILE, COARSE);
    if (this.base && (!wish || this.base.scale !== wish.scale || this.base.gx !== wish.gx)) { this.drop(this.base); this.base = null; }
    if (!wish) return READY;
    if (!this.base) { this.base = this.level(wish.scale, true, wish.gx); this.place(this.view); }
    const { base } = this, r = { x: wish.box.x * wish.scale, y: wish.box.y * wish.scale, w: wish.box.w * wish.scale, h: wish.box.h * wish.scale }, state = this.all(base, r, until);
    if (state === READY && base.tiles.size > COARSE * 1.6) this.tidy(base, r, 0);
    return state;
  }

  /** Tiles that are far away give their canvas to others. */
  tidy(level, r, rings) {
    const room = { x: r.x - rings * TILE, y: r.y - rings * TILE, w: r.w + 2 * rings * TILE, h: r.h + 2 * rings * TILE };
    for (const [name, tile] of level.tiles) if (!cut({ x: tile.i * TILE + level.gx, y: tile.j * TILE, w: TILE, h: TILE }, room)) { level.tiles.delete(name); this.recycle(tile); }
  }

  // What the editor asks for ----------------------------------------------------------------------

  /** Bring the picture up to date. `dirty` are places in the world that changed. */
  show(view, { all = false, dirty = [] } = {}) {
    const first = !this.main, start = now();
    if (this.main?.scale !== view.scale) this.enter(view);
    if (all) this.stale();
    for (const box of dirty) this.spoil(box);
    this.place(view);
    this.go(this.paint(start + (first ? FIRST : FRAME), { urgent: start + FIRST }));
  }

  /** During a gesture. */
  move(view) {
    if (!this.main) return this.show(view);
    const k = view.scale / this.main.scale, late = now() - this.entered;
    // A new size during a long gesture: soon if that is quick, otherwise only if there is nothing better to look at
    if (k !== 1 && ((this.cost < 14 && late > 120) || ((k < 0.5 || k > 3) && !this.base && late > 260 + this.cost * 2))) this.enter(view);
    this.place(view);
    // Painting comes once for each picture, however often the fingers report
    this.later();
  }

  /** After painting: show it, and find out when to go on. */
  go(state, still = false) {
    this.hang();
    clearTimeout(this.pause);
    if (state === "late") this.later();
    // Nothing that can be seen is missing; the rest comes when the picture stands still
    else if (state === "seen" || (state === "done" && !still) || this.view.scale !== this.main.scale) this.pause = setTimeout(() => this.later(), 70);
  }

  /** With the time that is left in each frame. */
  later() {
    this.waiting ??= requestAnimationFrame(() => {
      this.waiting = null;
      if (!this.view || !this.main) return;
      const start = now(), busy = this.work.busy(), quiet = start - this.moved, still = quiet > 90 && !busy;
      // The fingers rest on the glass, and the size is a new one
      if (quiet > 160 && this.view.scale !== this.main.scale) { this.enter(this.view); this.place(this.view); }
      this.go(this.paint(start + (busy ? 3 : still ? FRAME : FRAME - 2), { ahead: still }), still);
    });
  }

  /** Paint one more thing on top of everything, in the `box` of the world. Only if the picture has the right size. */
  add(view, draw, box) {
    const { main } = this;
    if (main?.scale !== view.scale) return false;
    for (const level of this.levels) {
      const r = this.pixels(level, box), { empty } = level;
      level.empty = new Set();
      // Where nothing was so far, there is no tile yet
      if (level === main && empty.size) for (let j = Math.floor(r.y / TILE); j <= Math.floor((r.y + r.h) / TILE); j++) for (let i = Math.floor((r.x - level.gx) / TILE); i <= Math.floor((r.x + r.w - level.gx) / TILE); i++) { const name = nameOf(i, j); if (empty.has(name)) this.finish(level, this.begin(level, i, j, name), Infinity); }
      this.touched(level, r, (tile) => {
        if (tile.on) draw(tile.canvas.ctx, this.viewOf(level, tile));
        if (tile.job) this.add_(level, tile, r); // it was begun without this line
      });
    }
    this.hang();
    return true;
  }

  /** How many tiles that can be seen are not sharp yet. */
  get open() {
    return this.main ? this.missing(this.main, this.seen(this.main)).length : 0;
  }

  /** What is on the screen, as a picture of its own. For tests. */
  flat() {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [this.width, this.height];
    const ctx = (canvas.ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true }));
    ctx.fillStyle = this.color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!this.view) return canvas;
    // Without waiting for threads
    this.alone = true;
    for (const level of this.levels) for (const tile of level.tiles.values()) if (tile.job?.order) this.stop(tile);
    this.paint(Infinity);
    this.alone = false;
    for (const level of this.levels) {
      const k = this.view.scale / level.scale;
      ctx.setTransform(k, 0, 0, k, this.view.x, this.view.y);
      for (const { i, j, on, canvas: picture } of level.tiles.values()) if (on) ctx.drawImage(picture, EDGE, EDGE, TILE, TILE, i * TILE + level.gx, j * TILE, TILE, TILE);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }
}
