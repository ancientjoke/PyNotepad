// The to-do list: a yellow note on the home screen, and behind it a table of the weeks from this
// one onwards. One writes into a day with the pen, or types. The data is in tasks.js.

import { distance } from "./geometry.js";
import { boundsOf, hits, moved, packed, scaled, scribbledOver, StrokeBuilder } from "./ink.js";
import { drawItem, FONT, wrapText } from "./render.js";
import { onSetting, settings } from "./settings.js";
import { store } from "./store.js";
import * as T from "./tasks.js";
import { button, dialog, h, iconButton, layer, menu, reveal, segments, toast } from "./ui.js";

const LINE = 38, LEFT = 36, SIZE = 15.5, TEXT = 20; // a line of a day, where writing begins, typed text
const INK = "#1e1e1e", HOLD = 480;
const EDGE = 5; // free space at the right of a day
const at = (x, y) => ({ getBoundingClientRect: () => new DOMRect(x, y - 4, 1, 8) });
const dark = () => document.documentElement.dataset.theme !== "light";
const right = (ink) => Math.max(...ink.map((s) => { const b = boundsOf(s); return b.x + b.w; }));
const soft = new WeakMap(); // the same strokes in softer ink, for what is done
const softer = (s) => soft.get(s) || soft.set(s, { ...s, o: 0.42 }).get(s);
const shift = (ink, lines) => ink.map((s) => moved(s, 0, lines * LINE));
/** Strokes come back as lists of numbers from a backup. */
const ready = (data) => { const entry = (e) => (e.ink ? { ...e, ink: e.ink.map((s) => ({ ...s, pts: packed(s.pts) })) } : e); return { days: Object.fromEntries(Object.entries(data.days || {}).map(([k, list]) => [k, list.map(entry)])), weekly: (data.weekly || []).map(entry) }; };

/** How an entry fits into a day of this width: the scale of the writing, the lines of text, and how many lines it takes. */
function fit(entry, width) {
  const inner = width - LEFT - EDGE, scale = entry.ink ? Math.min(1, inner / Math.max(1, right(entry.ink))) : 1, lines = entry.text ? wrapText(entry.text, SIZE, inner) : [];
  const low = entry.ink ? Math.max(...entry.ink.map((s) => { const b = boundsOf(s); return b.y + b.h / 2; })) * scale : 0; // tails of letters may reach into the next line
  return { ...entry, scale, lines, span: Math.max(1, Math.ceil((lines.length * TEXT + 6) / LINE), Math.ceil(low / LINE)) };
}

export class Todo {
  constructor(app) {
    this.app = app;
    this.data = T.empty();
    this.undos = [];
    this.redos = [];
    this.mode = "pen";
    this.saved = Promise.resolve();
    onSetting((key) => ["theme", "todo"].includes(key) && this.data && queueMicrotask(() => { this.showNote(); this.panel?.show(); }));
  }

  async load() {
    const data = await store.content("todo");
    if (data) this.data = ready(data);
    this.undos = [];
    this.redos = [];
    if (settings.todoCarry) this.set(T.carry(this.data), false);
  }

  /** `pages` and `items` as in a document, so that nothing trips over them. */
  save() {
    this.saved = store.saveContent("todo", { pages: [], items: [], ...this.data }).catch((error) => this.app.failed("The to-do list could not be saved", error));
  }

  set(data, step = true) {
    if (data === this.data) return;
    if (step) { this.undos.push(this.data); this.redos = []; if (this.undos.length > 100) this.undos.shift(); }
    this.data = data;
    this.save();
    this.showNote();
    this.panel?.refresh();
  }

  step(from, to) {
    if (!from.length) return;
    to.push(this.data);
    this.set(from.pop(), false);
  }
  undo() { this.step(this.undos, this.redos); }
  redo() { this.step(this.redos, this.undos); }

  /** After a night in the background, today is another day. */
  newDay() {
    if (this.day === T.today()) return;
    if (settings.todoCarry) this.set(T.carry(this.data), false);
    this.showNote();
    this.panel?.show();
  }

  // The note on the home screen ------------------------------------------------------------------------

  note() {
    this.noteHost ??= h("div", { class: "todo-note" });
    this.showNote();
    return this.noteHost;
  }

  showNote() {
    const host = this.noteHost;
    if (!host) return;
    host.hidden = !settings.todo;
    this.day = T.today();
    if (host.hidden) return;
    const now = T.today(), { open, later, old, all } = T.summary(this.data, now), { due } = this.app.cards, room = innerHeight < 620 ? 1 : 3, shown = open.slice(0, room);
    const count = open.length ? `${open.length} open` : all ? "All done today" : "Nothing for today";
    host.replaceChildren(
      button([h("span", { class: "todo-top" }, h("strong", {}, "To-Do"), h("span", {}, T.dayName(now)))], () => this.open(), { class: "todo-open", "aria-label": `To-Do, ${count}` }),
      ...shown.map((e) => h("div", { class: "todo-line" },
        button(h("i"), () => { this.set(T.toggle(this.data, now, e.id)); toast("Done.", { label: "Undo", action: () => this.undo() }); }, { class: "todo-tick", "aria-label": `Done: ${e.text || "handwriting"}` }),
        e.ink ? this.inkOf(e) : h("span", { class: "todo-words" }, e.text))),
      h("span", { class: "todo-foot" }, [count, later && `${later} later this week`, old && `${old} left over`, due && `${due} ${due === 1 ? "card" : "cards"} to learn`].filter(Boolean).join(", ")),
      h("b", { class: "todo-count", "aria-hidden": "true" }, String(open.length)),
    );
  }

  /** Writing in one line for the small note. */
  inkOf(entry) {
    const lines = this.linesOf(entry), W = 170, H = 30, canvas = h("canvas", { class: "todo-ink", width: W * 2, height: H * 2 }), ctx = canvas.getContext("2d");
    let x = 0;
    const placed = lines.flatMap(({ row, ink }) => { const left = Math.min(...ink.map((s) => boundsOf(s).x)), out = ink.map((s) => moved(s, x - left, -(row - lines[0].row) * LINE)); x += right(ink) - left + 9; return out; });
    const scale = Math.min(H / (LINE + 4), W / Math.max(1, x));
    ctx.scale(2 * scale, 2 * scale);
    ctx.translate(0, (H / scale - LINE) / 2);
    placed.forEach((s) => drawItem(ctx, s, { dark: false }));
    return canvas;
  }

  /** The strokes of an entry by lines: [{ row, ink }] */
  linesOf({ ink, row = 0 }) {
    const lines = new Map();
    for (const s of ink) { const b = boundsOf(s), n = Math.max(0, Math.floor((b.y + b.h / 2) / LINE)); lines.set(n, [...(lines.get(n) || []), s]); }
    return [...lines].sort((a, b) => a[0] - b[0]).map(([n, list]) => ({ row: row + n, ink: list }));
  }

  open() {
    if (this.panel) return;
    if (settings.todoCarry) this.set(T.carry(this.data), false);
    this.panel = new Panel(this);
  }
}

// The table -------------------------------------------------------------------------------------------------

class Panel {
  constructor(todo) {
    this.todo = todo;
    this.from = 0; // the first week that is shown, 0 is this one
    this.count = 4;
    this.wide = null; // a day that one made wider
    this.cells = new Map();
    this.pens = new Set();
    this.head = h("div", { class: "todo-head" });
    this.weeks = h("div", { class: "todo-weeks", onscroll: () => { if (this.weeks.scrollTop + this.weeks.clientHeight > this.weeks.scrollHeight - 200 && this.count < 53) { this.count += 3; this.showWeeks(); } } });
    this.root = h("div", { class: "todo-panel", role: "dialog", "aria-label": "To-Do" }, this.head, this.weeks);
    const cover = h("div", { class: "cover shade", onpointerdown: (e) => { if (e.target === cover) { e.preventDefault(); this.close(); } } }, this.root);
    this.size = new ResizeObserver(() => { const w = this.weeks.clientWidth; if (w && w !== this.width) this.show(); else if (this.typing) reveal(this.typing.form, this.weeks); }); // the keyboard takes room as well
    this.keys = (e) => { if (e.target.closest?.("input")) return; const k = e.key.toLowerCase(); if ((e.ctrlKey || e.metaKey) && (k === "z" || k === "y")) { e.preventDefault(); e.stopPropagation(); if (k === "y" || e.shiftKey) todo.redo(); else todo.undo(); } };
    addEventListener("keydown", this.keys, true);
    this.entry = layer(cover, () => { this.finishTyping(); this.tidy(); clearTimeout(this.unjoin); this.size.disconnect(); removeEventListener("keydown", this.keys, true); todo.panel = null; });
    this.show();
    this.size.observe(this.weeks);
  }

  close() { this.entry.close(); }
  get data() { return this.todo.data; }

  show() {
    this.now = T.today();
    this.width = this.weeks.clientWidth;
    this.stacked = this.width < 860; // on an upright screen each day is a row, so that there is room to write
    this.showHead();
    this.showWeeks(true);
  }

  showHead() {
    const { todo } = this, old = T.leftOver(this.data, this.now).length;
    this.head.replaceChildren(
      h("h2", {}, "To-Do"),
      segments([["pen", "Pen"], ["type", "Type"], ["eraser", "Eraser"]], todo.mode, (mode) => { this.finishTyping(); todo.mode = mode; this.showHead(); }),
      iconButton("undo", "Undo", () => todo.undo(), { disabled: !todo.undos.length }), iconButton("redo", "Redo", () => todo.redo(), { disabled: !todo.redos.length }),
      h("span", { class: "space" }), todo.app.cards.due > 0 && button(`Learn ${todo.app.cards.due} ${todo.app.cards.due === 1 ? "Card" : "Cards"}`, () => todo.app.cards.open(), { class: "chip" }) || "", button("Today", () => this.toToday(), { class: "chip" }), button("+ Repeat", () => this.askWeekly(), { class: "chip", "aria-label": "Something for Every Week" }), iconButton("close", "Close", () => this.close()),
    );
    // Beside the name of this week, where it moves nothing when it appears
    this.old?.replaceChildren(...(old ? [h("span", {}, `${old} left over`), button("Move to Today", (e) => menu(e.currentTarget, [
      { label: "Now", action: () => { todo.set(T.carry(this.data, this.now)); this.toToday(); } },
      { label: "Always, by Itself", action: () => { settings.todoCarry = true; todo.set(T.carry(this.data, this.now)); this.toToday(); } }]), { class: "chip" })] : []));
  }

  showWeeks(anew = false) {
    if (anew) { this.finishTyping(); this.old = null; this.cells.clear(); this.weeks.replaceChildren(); this.earlier = null; }
    const first = T.mondayOf(this.now), present = this.weeks.querySelectorAll(".todo-week").length;
    if (!this.earlier) { this.earlier = button("Earlier Weeks", () => { this.from--; const keep = this.weeks.scrollHeight - this.weeks.scrollTop; this.count++; this.showWeeks(true); this.weeks.scrollTop = this.from === -1 ? 0 : this.weeks.scrollHeight - keep; }, { class: "chip todo-earlier" }); }
    for (let i = present; i < this.count; i++) this.weeks.append(this.week(T.addDays(first, (this.from + i) * 7), i === 0));
    this.refresh(true);
  }

  week(monday, first) {
    const n = T.weeksFrom(monday, this.now), days = Array.from({ length: 7 }, (_, i) => T.addDays(monday, i)), grid = h("div", { class: `todo-table${this.stacked ? " stacked" : ""}` });
    if (!this.stacked && days.includes(this.wide)) grid.style.gridTemplateColumns = days.map((d) => (d === this.wide ? "minmax(0, 3.4fr)" : "minmax(0, 1fr)")).join(" ");
    const heads = [], bodies = [];
    for (const key of days) {
      const state = key === this.now ? " today" : key < this.now ? " gone" : "";
      heads.push(button(T.dayName(key), () => { if (this.stacked) return; this.wide = this.wide === key ? null : key; this.finishTyping(); const old = this.weeks.querySelector(`[data-week="${monday}"]`); days.forEach((d) => this.cells.delete(d)); old.replaceWith(this.week(monday, first)); this.refresh(true); }, { class: `todo-day-head${state}`, "aria-label": `${T.dayName(key)}${this.stacked ? "" : this.wide === key ? ", Normal Width" : ", Wider"}` }));
      const canvas = h("canvas"), over = h("div", { class: "todo-over" }), body = h("div", { class: `todo-day${state}`, "data-day": key }, canvas, over), cell = { key, monday, body, canvas, over, least: this.stacked ? 2 : n === 0 ? 6 : 4 };
      this.cells.set(key, cell);
      this.listen(cell);
      bodies.push(body);
    }
    grid.append(...(this.stacked ? heads.flatMap((x, i) => [x, bodies[i]]) : [...heads, ...bodies]));
    return h("section", { class: "todo-week", "data-week": monday }, h("h3", {}, T.weekTitle(n), h("span", {}, T.weekName(monday)), h("span", { class: "space" }), n === 0 && (this.old = h("span", { class: "todo-old" })), first && this.earlier), grid);
  }

  toToday() {
    cancelAnimationFrame(this.gliding);
    if (this.from) { this.from = 0; this.showWeeks(true); }
    this.weeks.scrollTo({ top: 0, behavior: settings.motion ? "smooth" : "auto" });
  }

  // Drawing ---------------------------------------------------------------------------------------------

  /** Where everything of a day is: entries with their size, none on top of another. */
  layOut(cell) {
    const width = cell.body.clientWidth;
    return T.settled(T.entriesOn(this.data, cell.key).map((e) => fit(e, width)));
  }

  /** What changed is drawn again. */
  refresh(all = false) {
    this.showHead();
    const { data } = this, weeks = new Map();
    for (const cell of this.cells.values()) {
      const list = data.days[cell.key], changed = all || cell.list !== list || this.weekly !== data.weekly;
      if (changed) { cell.list = list; cell.laid = this.layOut(cell); }
      const used = Math.max(0, ...cell.laid.map((e) => e.row + e.span)), group = this.stacked ? cell.key : cell.monday, was = weeks.get(group) || { rows: 0, cells: [] };
      weeks.set(group, { rows: Math.max(was.rows, cell.least, used + 1), cells: [...was.cells, [cell, changed]] });
    }
    this.weekly = data.weekly;
    for (const { rows, cells } of weeks.values()) for (const [cell, changed] of cells) {
      if (!changed && cell.rows === rows) continue;
      cell.rows = rows;
      cell.body.style.height = `${rows * LINE + 6}px`;
      this.fill(cell);
    }
  }

  fill(cell) {
    const typing = this.typing?.cell === cell ? this.typing.form : null, free = T.freeRow({ days: { d: cell.laid }, weekly: [] }, "d");
    cell.over.replaceChildren(...cell.laid.flatMap((e) => [
      button(h("i"), () => this.todo.set(T.toggle(this.data, cell.key, e.id)), { class: `todo-tick${e.done ? " done" : ""}`, role: "checkbox", "aria-checked": String(e.done), "aria-label": e.text || "Handwriting", style: { top: `${e.row * LINE}px` } }),
      e.text && !(typing && this.typing.id === e.id) && h("div", { class: `todo-text${e.done ? " done" : ""}`, style: { top: `${e.row * LINE + 10}px`, font: `${SIZE}px ${FONT}` } }, e.lines.map((l) => h("span", {}, l))),
      e.id === this.joinable && h("span", { class: "todo-join", title: "Part of the One Above", style: { top: `${e.row * LINE + 4}px` } }, "\u21b0"),
      e.weekly && h("span", { class: "todo-weekly", title: "Every week", style: { top: `${e.row * LINE + 24}px` } }, "\u21bb"),
    ].filter(Boolean)), ...(cell.key >= this.now && free < cell.rows && !(typing && this.typing.row === free) ? [h("i", { class: "todo-next", style: { top: `${free * LINE + 11}px` } })] : []), ...(typing ? [typing] : []));
    this.draw(cell);
  }

  draw(cell, live = null, without = null) {
    const { canvas, body } = cell, w = body.clientWidth, height = body.clientHeight, k = Math.min(3, devicePixelRatio || 1), ctx = canvas.getContext("2d"), env = { dark: dark() };
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(height * k)) Object.assign(canvas, { width: Math.round(w * k), height: Math.round(height * k) });
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, w, height);
    for (const e of cell.laid) if (e.ink) {
      ctx.save();
      ctx.translate(LEFT, e.row * LINE);
      ctx.scale(e.scale, e.scale);
      const draw = (s) => drawItem(ctx, s, env), ink = without ? e.ink.filter((s) => !without.has(s.id)) : e.ink;
      if (e.done) {
        ink.forEach((s) => draw(softer(s)));
        ctx.globalAlpha = 0.6;
        ctx.strokeStyle = env.dark ? "#fff" : INK;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (const { ink: part } of this.todo.linesOf({ ink })) { const boxes = part.map(boundsOf), y = boxes.reduce((sum, b) => sum + b.y + b.h / 2, 0) / boxes.length; ctx.moveTo(Math.min(...boxes.map((b) => b.x)) - 2, y); ctx.lineTo(right(part) + 2, y); }
        ctx.stroke();
      } else ink.forEach(draw);
      ctx.restore();
    }
    if (live) drawItem(ctx, live, env);
  }

  // Pen and fingers -----------------------------------------------------------------------------------------

  fingerDraws() { return settings.finger === "on" || (settings.finger === "auto" && !settings.penSeen); }
  entryAt(cell, y) { return cell.laid.find((e) => y >= e.row * LINE && y < (e.row + e.span) * LINE) || null; }

  listen(cell) {
    const { body } = cell;
    const on = (type, f) => body.addEventListener(type, f, { passive: false }), spot = (e) => { const b = body.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    on("pointerdown", (e) => {
      if (e.target.closest(".todo-tick, form")) return;
      e.preventDefault();
      if (e.button === 2) { if (e.pointerType === "pen") { const [, y] = spot(e); this.finishTyping(); this.options(cell, y, e.clientX, e.clientY); } return; } // the button on the pen
      const pen = e.pointerType !== "touch", { mode } = this.todo;
      if (e.pointerType === "pen" && !settings.penSeen) settings.penSeen = true;
      if (pen) this.lastPen = performance.now(); else if (performance.now() - (this.lastPen || -1e4) < 600 || Math.max(e.width, e.height) > 90) return; // the palm
      if (this.action) { if (pen && this.action.type === "pan") this.action = null; else return; }
      this.finishTyping();
      const [x, y] = spot(e), rubs = e.button === 5 || (e.buttons & 32) > 0 || mode === "eraser", draws = pen || this.fingerDraws();
      body.setPointerCapture(e.pointerId);
      const type = draws && rubs ? "erase" : draws && mode === "pen" ? "draw" : "pan";
      this.action = { type, id: e.pointerId, cell, x, y, from: [x, y], begun: performance.now(), top: this.weeks.scrollTop, at: e.clientY, startAt: e.clientY, speed: 0, gone: new Set(), texts: new Set() };
      cancelAnimationFrame(this.gliding);
      if (type === "draw") { this.action.builder = new StrokeBuilder("pen", INK, 1.9, { k: settings.pen.k === "pencil" ? "ball" : settings.pen.k }, settings.calm); this.add([e], spot); }
      if (type === "erase") this.erase(x, y);
      if (type !== "erase" && this.entryAt(cell, y)) this.holding = setTimeout(() => { const { action } = this; if (action?.id === e.pointerId && !action.moved) { this.action = null; this.draw(cell); this.options(cell, y, e.clientX, e.clientY); } }, HOLD);
    });
    // Otherwise the browser gives the focus to something else after a tap that opened a line to type in
    on("touchstart", (e) => { if (!e.target.closest(".todo-tick, form")) e.preventDefault(); });
    on("pointermove", (e) => {
      const { action } = this;
      if (e.pointerType === "pen") this.lastPen = performance.now();
      if (!action || action.id !== e.pointerId) return;
      const [x, y] = spot(e);
      if (!action.moved && distance(...action.from, x, y) > 6) { action.moved = true; clearTimeout(this.holding); }
      if (action.type === "draw") { const samples = e.getCoalescedEvents?.() || []; this.add(samples.length ? samples : [e], spot); }
      else if (action.type === "erase") this.erase(x, y);
      else if (action.moved) {
        this.weeks.scrollTop = action.top - (e.clientY - action.startAt);
        const now = performance.now(), dt = Math.max(1, now - (action.time || action.begun));
        action.speed = 0.7 * ((e.clientY - action.at) / dt) + 0.3 * action.speed;
        [action.at, action.time] = [e.clientY, now];
      }
    });
    on("pointerup", (e) => {
      const { action } = this;
      clearTimeout(this.holding);
      if (!action || action.id !== e.pointerId) return;
      this.action = null;
      const [x, y] = spot(e);
      if (action.type === "draw") this.finish(action, x, y);
      else if (action.type === "erase") this.erased(action);
      else if (action.moved) this.glide(performance.now() - action.time < 60 ? action.speed : 0);
      else this.tap(cell, x, y, e);
    });
    on("pointercancel", (e) => { if (this.action?.id !== e.pointerId) return; clearTimeout(this.holding); this.action = null; this.draw(cell); });
    on("contextmenu", (e) => { e.preventDefault(); if (e.pointerType === "mouse") { const [, y] = spot(e); this.options(cell, y, e.clientX, e.clientY); } });
  }

  /** Scrolling goes on for a moment after the finger left. */
  glide(speed) {
    let last = performance.now();
    const step = (now) => { this.weeks.scrollTop -= speed * (now - last); speed *= 0.995 ** (now - last); last = now; if (Math.abs(speed) > 0.03) this.gliding = requestAnimationFrame(step); };
    if (Math.abs(speed) > 0.1) this.gliding = requestAnimationFrame(step);
  }

  add(samples, spot) {
    const { action } = this;
    for (const s of samples) action.builder.add(...spot(s), s.pointerType === "pen" && s.pressure > 0 && settings.touch !== "off" ? s.pressure : 0.5, s.timeStamp);
    this.draw(action.cell, action.builder.now());
  }

  /** The strokes of a day where they are seen, each with its entry. */
  seen(cell) {
    return cell.laid.filter((e) => e.ink).flatMap((e) => e.ink.map((s) => ({ ...moved(e.scale === 1 ? s : scaled(s, 0, 0, e.scale, e.scale), LEFT, e.row * LINE), entry: e.id })));
  }

  finish(action, x, y) {
    const { cell, builder } = action, { key } = cell, stroke = builder.finish(x, y), b = boundsOf(stroke), middle = b.y + b.h / 2;
    if (settings.scratch) {
      const texts = cell.laid.filter((e) => e.text && !e.ink).map((e) => ({ id: e.id, t: "text", text: e.text, size: SIZE, x: LEFT, y: e.row * LINE + 8, w: Math.min(cell.body.clientWidth - LEFT, 8 * Math.max(...e.lines.map((l) => l.length))), h: e.lines.length * TEXT, whole: true }));
      const over = scribbledOver(stroke, [...this.seen(cell), ...texts]);
      if (over.length) return this.erased({ cell, gone: new Set(over.filter((i) => !i.whole).map((i) => i.id)), texts: new Set(over.filter((i) => i.whole).map((i) => i.id)) });
    }
    const tiny = !action.moved && performance.now() - action.begun < 300;
    if (tiny && this.joins(cell, x, y)) return;
    // The line belongs to what one is writing, to what it touches, or it begins something new
    const last = this.last?.key === key && performance.now() - this.last.time < 1400 ? cell.laid.find((e) => e.id === this.last.id) : null;
    const near = (e) => e && middle > (e.row - 0.4) * LINE && middle < (e.row + e.span + 0.35) * LINE, row = Math.max(0, Math.min(cell.rows - 1, Math.floor(middle / LINE)));
    let entry = near(last) ? last : this.entryAt(cell, middle);
    if (entry?.weekly && entry !== last && !entry.ink) entry = null;
    if (!entry && tiny) { this.draw(cell); return this.type(cell, row); } // a tap on an empty line
    // Below a line that is full one may go on with the same thing: a small arrow offers that for a while
    const above = !entry && row > 0 ? this.entryAt(cell, middle - LINE) : null;
    if (!entry) this.joinable = this.fresh = null;
    const full = above?.ink && !above.weekly && !above.done && LEFT + right(above.ink) * above.scale > cell.body.clientWidth * 0.66;
    const data = this.data;
    if (entry) {
      const local = moved(stroke, -LEFT, -entry.row * LINE), own = entry.scale === 1 ? local : scaled(local, 0, 0, 1 / entry.scale, 1 / entry.scale);
      this.last = { key, id: entry.id, time: performance.now() };
      this.todo.set(T.change(data, key, entry.id, { ink: [...(entry.ink || []), own], row: entry.row }));
    } else {
      const next = T.add(data, key, { row, ink: [moved(stroke, -LEFT, -row * LINE)] }), id = next.days[key].find((e) => !(data.days[key] || []).some((o) => o.id === e.id)).id;
      this.last = { key, id, time: performance.now() };
      if (full) this.fresh = id;
      this.todo.set(next);
    }
    clearTimeout(this.tidying);
    this.tidying = setTimeout(() => { this.tidy(); this.offerJoin(cell.key); }, 1000);
  }

  /** Only when the pen rests, and only a tap uses it: whoever writes on there gets ink. */
  offerJoin(key) {
    if (!this.fresh || this.fresh !== this.last?.id) return;
    this.joinable = this.fresh;
    this.fresh = null;
    const show = () => { const cell = this.cells.get(key); if (cell && !this.action) this.fill(cell); };
    show();
    clearTimeout(this.unjoin);
    this.unjoin = setTimeout(() => { this.joinable = null; show(); }, 7000);
  }

  joins(cell, x, y) {
    const entry = this.joinable && cell.laid.find((e) => e.id === this.joinable);
    if (!entry || x < cell.body.clientWidth - 34 || y < entry.row * LINE || y > (entry.row + 1) * LINE) return false;
    this.joinable = this.last = null;
    this.todo.set(T.join(this.data, cell.key, entry.id, shift));
    return true;
  }

  /** Writing that began too far left would lie below the box: it moves over when one is done. */
  tidy() {
    clearTimeout(this.tidying);
    const { last, data } = this, entry = last && T.entriesOn(data, last.key).find((e) => e.id === last.id);
    if (!entry?.ink || this.action) return;
    const left = Math.min(...entry.ink.map((s) => boundsOf(s).x));
    if (left < -1) this.todo.set(T.change(data, last.key, entry.id, { ink: entry.ink.map((s) => moved(s, -left, 0)) }), false);
  }

  erase(x, y) {
    const { action } = this, { cell } = action, radius = 9;
    for (const s of this.seen(cell)) if (!action.gone.has(s.id) && hits(s, x, y, radius)) action.gone.add(s.id);
    for (const e of cell.laid) if (e.text && x > LEFT - 4 && y > e.row * LINE + 6 && y < (e.row + e.span) * LINE - 4 && x < LEFT + 8 * Math.max(...e.lines.map((l) => l.length))) action.texts.add(e.id);
    this.draw(cell, null, action.gone);
  }

  erased({ cell, gone, texts }) {
    let { data } = this;
    for (const e of cell.laid) {
      const ink = e.ink?.filter((s) => !gone.has(s.id)), text = texts.has(e.id) ? undefined : e.text;
      if (ink?.length === e.ink?.length && text === e.text) continue;
      data = ink?.length || text ? T.change(data, cell.key, e.id, { ink: ink?.length ? ink : undefined, text }) : T.remove(data, cell.key, e.id);
    }
    if (data === this.data) this.draw(cell); else this.todo.set(data);
  }

  tap(cell, x, y, event) {
    if (this.joins(cell, x, y)) return;
    const entry = this.entryAt(cell, y);
    if (!entry) return this.type(cell, Math.min(cell.rows - 1, Math.floor(y / LINE)));
    if (this.todo.mode === "type" && entry.text) this.type(cell, entry.row, entry);
    else this.options(cell, y, event.clientX, event.clientY);
  }

  // Typing ------------------------------------------------------------------------------------------------------

  type(cell, row, entry = null) {
    this.finishTyping();
    const input = h("input", { type: "text", value: entry?.text || "", enterKeyHint: "next", autocomplete: "off", "aria-label": `${T.dayName(cell.key)}, line ${row + 1}` });
    const form = h("form", { class: "todo-type", style: { top: `${row * LINE + 3}px` }, onsubmit: (e) => { e.preventDefault(); const more = input.value.trim() && !entry; this.finishTyping(); if (!more) return; const fresh = this.cells.get(cell.key); if (fresh) this.type(fresh, Math.min(fresh.rows - 1, T.freeRow({ days: { d: fresh.laid }, weekly: [] }, "d", row + 1))); } }, input);
    this.typing = { cell, row, id: entry?.id, form, input, was: entry?.text || "" };
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); input.value = this.typing?.was ?? ""; this.finishTyping(); } });
    input.addEventListener("blur", () => { if (this.typing?.input === input) this.finishTyping(); });
    this.fill(cell);
    input.focus({ preventScroll: true });
    reveal(form, this.weeks);
  }

  finishTyping() {
    const { typing } = this;
    if (!typing) return;
    this.typing = null;
    const text = typing.input.value.trim().slice(0, 500), { cell, id, row, was } = typing, { key } = cell;
    if (text === was) this.fill(cell);
    else if (id) { const entry = cell.laid.find((e) => e.id === id); this.todo.set(text || entry?.ink ? T.change(this.data, key, id, { text: text || undefined }) : T.remove(this.data, key, id)); }
    else this.todo.set(T.add(this.data, key, { row, text }));
  }

  // One entry ----------------------------------------------------------------------------------------------------

  options(cell, y, cx, cy) {
    const entry = this.entryAt(cell, y), { key } = cell, { todo } = this;
    if (!entry) return;
    const now = this.now, above = cell.laid[cell.laid.findIndex((e) => e.id === entry.id) - 1], lines = entry.ink && !entry.text ? this.todo.linesOf(entry) : [], to = (day) => todo.set(T.move(this.data, key, entry.id, day)), anchor = at(cx, cy);
    const days = (from, title) => menu(anchor, [h("h3", { class: "menu-title" }, title), ...Array.from({ length: 7 }, (_, i) => T.addDays(from, i)).filter((d) => d !== key).map((d) => ({ label: `${T.dayName(d)}${d === now ? ", Today" : ""}`, action: () => to(d) }))]);
    menu(anchor, [
      { icon: "check", label: entry.done ? "Not Done" : "Done", action: () => todo.set(T.toggle(this.data, key, entry.id)) },
      { icon: "text", label: entry.text ? "Edit Text" : "Add Text", action: () => this.type(cell, entry.row, entry) }, "-",
      key !== now && { icon: "clock", label: "To Today", action: () => to(now) },
      { icon: "next", label: key === now ? "To Tomorrow" : "To the Next Day", action: () => to(T.addDays(key, 1)) },
      { icon: "layout", label: "To Next Week", action: () => to(T.addDays(key, 7)) },
      { icon: "all", label: "To Another Day...", action: () => days(T.mondayOf(key), T.weekTitle(T.weeksFrom(T.mondayOf(key), now))) },
      { icon: "again", label: entry.weekly ? "Only This Once" : "Every Week", action: () => todo.set(T.repeat(this.data, key, entry.id)) },
      above && !above.weekly && !entry.weekly && { icon: "up", label: "Part of the One Above", action: () => todo.set(T.join(this.data, key, entry.id, shift)) },
      lines.length > 1 && !entry.weekly && { icon: "list", label: "Each Line on Its Own", action: () => todo.set(T.split(this.data, key, entry.id, lines.map(({ row, ink }) => ({ row, ink: ink.map((s) => moved(s, 0, -(row - entry.row) * LINE)) })))) }, "-",
      { icon: "trash", label: entry.weekly ? "Delete Only Here" : "Delete", danger: true, action: () => todo.set(T.remove(this.data, key, entry.id)) },
      entry.weekly && { icon: "trash", label: "Delete in All Weeks", danger: true, action: () => todo.set(T.remove(this.data, key, entry.id, true)) },
    ]);
  }

  /** Something that comes every week, such as a lecture. */
  async askWeekly() {
    const text = h("input", { type: "text", "aria-label": "What" }), day = h("select", { "aria-label": "Day" }, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name, i) => h("option", { value: String(i), selected: i === T.weekday(this.now) }, name)));
    if (!(await dialog("Every Week", h("div", { class: "todo-ask" }, h("label", {}, "What", text), h("label", {}, "Day", day)), [["Cancel", null], ["Add", true]])) || !text.value.trim()) return;
    const key = T.addDays(T.mondayOf(this.now), Number(day.value)), next = T.add(this.data, key, { text: text.value.trim() }), made = next.days[key].find((e) => !(this.data.days[key] || []).some((o) => o.id === e.id));
    this.todo.set(T.repeat(next, key, made.id));
  }
}
