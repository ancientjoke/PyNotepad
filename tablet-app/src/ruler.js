// A ruler that lies on the page. Fingers move and turn it, the pen draws along its edges: a straight
// line whose length and angle can be read. It keeps its place on the page; its scale is in
// centimetres of the paper.

import { settings } from "./settings.js";
import { askText, button, h, iconButton, menu } from "./ui.js";

const CM = 72 / 2.54, THICK = 76, EDGE = 22, TURN = 180 / Math.PI, CELLS = 14; // units of the page in a centimetre; pixels
const SNAP = 2; // degrees around 0, 15, 30 ... in which it jumps there
/** Degrees between -180 and 180. */
export const degrees = (a) => { const d = ((((a * TURN + 180) % 360) + 360) % 360) - 180; return Math.abs(d + 180) < 1e-9 ? 180 : d; };
export const snapped = (a, by = SNAP) => { const d = degrees(a), near = Math.round(d / 15) * 15; return Math.abs(d - near) < by ? near / TURN : a; };
const svg = (tag, props, ...children) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); e.append(...children); return e; };

export class Ruler {
  constructor(ws) {
    this.ws = ws;
    this.editor = ws.editor;
    const { host, seen, view } = this.editor;
    this.long = Math.round(Math.min(680, host.clientWidth * 0.66));
    this.a = (settings.ruler?.a ?? 0) / TURN; // against the clock, as in mathematics
    // Its zero, at the upper edge, in the coordinates of the page
    const turn = [Math.cos(this.a), -Math.sin(this.a)], middle = [seen.x + seen.w / 2, seen.y + seen.h / 2], half = this.long / 2 / view.scale;
    this.at = [middle[0] - turn[0] * half, middle[1] - turn[1] * half];
    this.touches = new Map();
    this.scale = h("div", { class: "ruler-scale" });
    this.label = button("", () => this.options(), { class: "ruler-label", "aria-label": "Angle of the Ruler" });
    this.root = h("div", { class: "ruler", role: "group", "aria-label": "Ruler", style: { width: `${this.long}px`, height: `${THICK}px` } }, this.scale, this.label,
      h("i", { class: "ruler-knob", title: "Turn" }), iconButton("close", "Close Ruler", () => ws.toggleRuler(), { class: "ruler-close" }), Array.from({ length: CELLS }, (_, i) => h("i", { class: "ruler-cell", style: { left: `${(i * 100) / CELLS}%`, width: `${100 / CELLS}%` } })));
    this.arc = h("div", { class: "ruler-arc" });
    host.append(this.root, this.arc);
    this.listen();
    this.place();
  }

  close() {
    settings.ruler = { a: Math.round(degrees(this.a) * 10) / 10 };
    this.abort.abort();
    this.root.remove();
    this.arc.remove();
  }

  // Where it is ------------------------------------------------------------------------------------------------

  get zero() { return this.editor.toScreen(...this.at); }
  /** A point of the screen along and across the ruler, both in pixels. */
  local(x, y) { const [ox, oy] = this.zero, [dx, dy] = [x - ox, y - oy], [c, s] = [Math.cos(this.a), Math.sin(this.a)]; return [dx * c - dy * s, dx * s + dy * c]; }
  /** And back. */
  screen(u, v) { const [ox, oy] = this.zero, [c, s] = [Math.cos(this.a), Math.sin(this.a)]; return [ox + u * c + v * s, oy - u * s + v * c]; }

  place() {
    if (!this.editor.doc) return;
    const [x, y] = this.zero, s = this.editor.view.scale, d = degrees(this.a);
    this.root.style.transform = `translate(${x}px, ${y}px) rotate(${-d}deg)`;
    this.arc.style.transform = `translate(${x}px, ${y}px)`;
    if (this.drawn !== s) { this.drawn = s; this.marks(s); }
    if (this.arced !== d) { this.arced = d; this.showArc(d); }
    this.say();
  }

  /** Millimetres as far as they can be told apart, centimetres with their numbers. */
  marks(s) {
    const cm = CM * s, step = cm / 10 >= 3.4 ? 1 : cm / 2 >= 5 ? 5 : 10, every = Math.ceil(17 / cm), d = [], numbers = [];
    for (let mm = 0; (mm * cm) / 10 <= this.long - 34; mm += step) { const x = ((mm * cm) / 10).toFixed(1); d.push(`M${x} 0V${mm % 10 === 0 ? 15 : mm % 5 === 0 ? 11 : 7}`); if (mm % 10 === 0 && (mm / 10) % every === 0) numbers.push(svg("text", { x: mm ? x : 3, y: 27, "text-anchor": mm ? "middle" : "start" }, String(mm / 10))); }
    this.scale.replaceChildren(svg("svg", { width: this.long, height: THICK }, svg("path", { d: d.join(""), fill: "none", stroke: "currentColor" }), ...numbers));
  }

  /** From the horizontal to the ruler. */
  showArc(d) {
    if (Math.abs(d) < 1 || Math.abs(d) > 179) return this.arc.replaceChildren();
    const r = 52, a = d / TURN, [x, y] = [r * Math.cos(a), -r * Math.sin(a)];
    this.arc.replaceChildren(svg("svg", { width: 160, height: 160, viewBox: "-80 -80 160 160" }, svg("path", { d: "M0 0H76", "stroke-dasharray": "4 4" }), svg("path", { d: `M${r} 0A${r} ${r} 0 0 ${d > 0 ? 0 : 1} ${x.toFixed(1)} ${y.toFixed(1)}` })));
  }

  say(length = this.length) {
    this.length = length;
    const d = degrees(this.a), text = `${(Math.round(d * 10) / 10 || 0).toFixed(1)}\u00b0${length ? `   ${length.toFixed(1)} cm` : ""}`;
    if (this.label.textContent !== text) this.label.textContent = text;
    this.label.classList.toggle("turned", Math.abs(d) > 90);
  }

  /** Turned around a point of the screen. */
  turn(a, [px, py]) {
    const [u, v] = this.local(px, py), before = Math.round(degrees(this.a) * 10);
    this.a = snapped(a);
    const [x, y] = this.screen(u, v), s = this.editor.view.scale;
    this.at = [this.at[0] + (px - x) / s, this.at[1] + (py - y) / s];
    if (Math.round(degrees(this.a) * 10) % 150 === 0 && before % 150 !== 0) navigator.vibrate?.(8);
    this.length = 0;
    this.place();
  }

  // Moving it --------------------------------------------------------------------------------------------------------

  listen() {
    this.abort = new AbortController();
    const { root, editor } = this, { signal } = this.abort, spot = (e) => { const b = editor.host.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    let drag = null;
    const begin = () => { const points = [...this.touches.values()], [a, b] = points; drag = { at: [...this.at], a: this.a, from: points.map((p) => [...p]), way: b && Math.atan2(-(b[1] - a[1]), b[0] - a[0]) }; };
    const take = (e) => { e.preventDefault(); e.stopPropagation(); root.setPointerCapture(e.pointerId); this.touches.set(e.pointerId, spot(e)); begin(); };
    root.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return e.stopPropagation();
      const [, v] = this.local(...spot(e));
      // The pen near an edge draws, see `edge`; elsewhere it moves the ruler
      if (e.pointerType !== "touch" && !e.target.closest(".ruler-knob") && (v < EDGE || v > THICK - EDGE)) return;
      this.knob = Boolean(e.target.closest(".ruler-knob"));
      take(e);
    }, { signal });
    // The second finger need not be on the ruler
    editor.host.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch" && this.touches.size === 1 && !root.contains(e.target)) take(e); }, { signal, capture: true });
    root.addEventListener("pointermove", (e) => {
      if (!this.touches.has(e.pointerId) || !drag) return;
      this.touches.set(e.pointerId, spot(e));
      const [a, b] = [...this.touches.values()], s = editor.view.scale, [fa, fb] = drag.from;
      if (this.knob && !b) { const [zx, zy] = this.zero, [, off] = [0, Math.atan2(THICK / 2, this.long - 20)]; this.turn(Math.atan2(-(a[1] - zy), a[0] - zx) + off, [zx, zy]); return; }
      if (b && fb) {
        const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], was = [(fa[0] + fb[0]) / 2, (fa[1] + fb[1]) / 2];
        this.a = drag.a;
        this.at = [drag.at[0] + (middle[0] - was[0]) / s, drag.at[1] + (middle[1] - was[1]) / s];
        return this.turn(drag.a + Math.atan2(-(b[1] - a[1]), b[0] - a[0]) - drag.way, middle);
      }
      this.at = [drag.at[0] + (a[0] - fa[0]) / s, drag.at[1] + (a[1] - fa[1]) / s];
      this.place();
    }, { signal });
    for (const type of ["pointerup", "pointercancel"]) root.addEventListener(type, (e) => { if (!this.touches.delete(e.pointerId)) return; this.knob = false; if (this.touches.size) begin(); else { drag = null; this.keep(); editor.tellPen(); } }, { signal });
  }

  /** Its middle, where one can hold it, stays on the screen. */
  keep() {
    const { editor } = this, [x, y] = this.screen(this.long / 2, THICK / 2), low = editor.height - 60 - (editor.events.margins?.()[2] || 0), s = editor.view.scale, [dx, dy] = [Math.max(60, Math.min(editor.width - 60, x)) - x, Math.max(editor.top + 30, Math.min(low, y)) - y];
    if (!dx && !dy) return;
    this.at = [this.at[0] + dx / s, this.at[1] + dy / s];
    this.place();
  }

  /** Whether the pen begins a line at an edge: then where it goes on for each point of the screen, or null. */
  edge(x, y, width) {
    const [u, v] = this.local(x, y);
    if (u < -EDGE || u > this.long + EDGE || v < -EDGE || v > THICK + EDGE || (v > EDGE && v < THICK - EDGE)) return null;
    const across = v <= EDGE ? -width / 2 - 0.5 : THICK + width / 2 + 0.5, first = Math.max(0, Math.min(this.long, u));
    let [low, high] = [first, first];
    const along = (px, py) => {
      const at = Math.max(0, Math.min(this.long, this.local(px, py)[0]));
      [low, high] = [Math.min(low, at), Math.max(high, at)];
      this.say((high - low) / (CM * this.editor.view.scale));
      return this.screen(at, across);
    };
    return { along, line: () => (high - low < 1.5 ? null : first - low > high - first ? [this.screen(high, across), this.screen(low, across)] : [this.screen(low, across), this.screen(high, across)]) };
  }

  options() {
    const b = this.label.getBoundingClientRect(), set = (d) => { const host = this.editor.host.getBoundingClientRect(); this.a = d / TURN; const middle = [b.x + b.width / 2 - host.left, b.y + b.height / 2 - host.top], now = this.screen(this.long / 2, THICK / 2), s = this.editor.view.scale; this.at = [this.at[0] + (middle[0] - now[0]) / s, this.at[1] + (middle[1] - now[1]) / s]; this.length = 0; this.place(); this.editor.tellPen(); };
    menu(this.label, [
      { icon: "text", label: "Enter Angle...", action: async () => { const text = await askText("Angle in degrees, from the horizontal", String(Math.round(degrees(this.a) * 10) / 10), { inputMode: "decimal" }), d = Number(String(text ?? "").replace(",", ".")); if (text && Number.isFinite(d)) set(d); } }, "-",
      ...[0, 30, 45, 60, 90].map((d) => ({ label: `${d}\u00b0`, checked: Math.abs(degrees(this.a) - d) < 0.05, action: () => set(d) })), "-",
      { icon: "close", label: "Close Ruler", action: () => this.ws.toggleRuler() },
    ]);
  }
}
