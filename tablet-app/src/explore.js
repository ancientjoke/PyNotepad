// Things to try out: pictures that follow sliders. Everything is drawn from the formulas, so what
// one sees is what one would calculate. Each picture can be put on the page.

import { replace } from "./catalog/tasks-systems.js";
import { parseFormula } from "./formula.js";
import { simplify, uid } from "./geometry.js";
import { nice } from "./netlist.js";
import { settings } from "./settings.js";
import { button, h, segments, toast } from "./ui.js";

// Drawing on the screen and for the page with the same commands ------------------------------------------

const LIGHT = { ink: "#1e1e1e", soft: "#9aa3ad", blue: "#1e66f5", orange: "#f77f00", green: "#2e9e44", red: "#d62828", violet: "#7c3aed", grid: "#d5dae0" }, DARK = { ink: "#eceef1", soft: "#7d8794", blue: "#6ea8ff", orange: "#ff9f45", green: "#5fc474", red: "#ff7a70", violet: "#b196ff", grid: "#2c3035" };
// On the page the colors have to fit both a white and a black background
const PAGE = { ...LIGHT, ink: null, soft: "#7d8794", grid: "#9aa1aa" };

export class Pen {
  /** With `keep` everything is noted down too, for the page. */
  constructor(ctx, dark, keep = false) { Object.assign(this, { ctx, keep, colors: dark ? DARK : LIGHT, record: new Map(), words: [] }); }

  line(points, c = "ink", w = 1.6, dash = null) {
    const { ctx } = this, real = points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    if (real.length < 2) return;
    ctx.strokeStyle = this.colors[c];
    ctx.lineWidth = w;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.setLineDash(dash || []);
    ctx.beginPath();
    real.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
    if (!this.keep) return;
    const key = `${c} ${w}`, r = (v) => Math.round(v * 10) / 10;
    let d = "";
    if (dash) { let on = true, left = dash[0], [px, py] = real[0]; d = `M${r(px)} ${r(py)}`; for (const [x, y] of real.slice(1)) { let far = Math.hypot(x - px, y - py); const ux = (x - px) / (far || 1), uy = (y - py) / (far || 1); while (far > left) { px += ux * left; py += uy * left; far -= left; d += `${on ? "L" : "M"}${r(px)} ${r(py)}`; on = !on; left = on ? dash[0] : dash[1]; } left -= far; [px, py] = [x, y]; if (on) d += `L${r(x)} ${r(y)}`; } } else d = simplify(real, 0.15).map(([x, y], i) => `${i ? "L" : "M"}${r(x)} ${r(y)}`).join("");
    this.record.set(key, (this.record.get(key) || "") + d);
  }

  arrow(ax, ay, bx, by, c = "ink", w = 2, head = 8) {
    const long = Math.hypot(bx - ax, by - ay);
    if (!(long > 1)) return;
    const a = Math.atan2(by - ay, bx - ax), s = Math.min(head, long * 0.5);
    this.line([[ax, ay], [bx, by]], c, w);
    this.line([[bx - s * Math.cos(a - 0.45), by - s * Math.sin(a - 0.45)], [bx, by], [bx - s * Math.cos(a + 0.45), by - s * Math.sin(a + 0.45)]], c, w);
  }

  dot(x, y, c = "ink", r = 4) {
    const { ctx } = this;
    ctx.fillStyle = this.colors[c];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
    if (!this.keep) return;
    const key = `${c} fill`;
    this.record.set(key, `${this.record.get(key) || ""}O${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10} ${r}`);
  }

  text(s, x, y, c = "ink", { size = 12.5, align = "center", bold = false } = {}) {
    const { ctx } = this;
    ctx.fillStyle = this.colors[c];
    ctx.font = `${bold ? "600 " : ""}${size}px Inter, Roboto, sans-serif`;
    ctx.textBaseline = "middle";
    const parts = s.split(/_(\w+)/), font = (k) => { ctx.font = `${bold ? "600 " : ""}${size * k}px Inter, Roboto, sans-serif`; }, widths = parts.map((part, i) => { font(i % 2 ? 0.74 : 1); return ctx.measureText(part).width; });
    let at = parts.length === 1 ? x : x - widths.reduce((a, b) => a + b, 0) * { left: 0, center: 0.5, right: 1 }[align];
    ctx.textAlign = parts.length === 1 ? align : "left";
    parts.forEach((part, i) => {
      if (!part) return;
      const low = i % 2 ? size * 0.28 : 0;
      font(i % 2 ? 0.74 : 1);
      ctx.fillText(part, at, y + low);
      if (this.keep) this.words.push([part, at, y + low, size * (i % 2 ? 0.74 : 1), parts.length === 1 ? align : "left", bold, PAGE[c]]);
      at += widths[i];
    });
  }

  /** What was drawn, as one item for the page. */
  item(w, height) {
    const parts = [...this.record].map(([key, d]) => { const [c, width] = key.split(" "); return width === "fill" ? [PAGE[c], 1, d, true] : [PAGE[c], c === "grid" ? 0.5 : Number(width), d]; });
    return { id: uid(), t: "fig", own: { w, h: height, d: parts.map((p) => p[2]).join(""), parts, t: this.words, flat: true, line: true }, x: 0, y: 0, w, h: height, c: LIGHT.ink, w0: 1.6 };
  }
}

/** Axes for a part of the picture. `at` turns numbers into places. */
function frame(p, { x, y, w, h: high, from: [x0, y0], to: [x1, y1], names = ["", ""], ticks = [6, 5], units = ["", ""], zero = true, log = false }) {
  const X = (v) => x + ((log ? Math.log10(v / x0) / Math.log10(x1 / x0) : (v - x0) / (x1 - x0)) * w), Y = (v) => y + high - ((v - y0) / (y1 - y0)) * high, step = (a, b, n) => { const raw = (b - a) / n, q = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].find((k) => k * q >= raw * 0.999) * q; }, list = (a, b, n) => { const s = step(a, b, n), out = []; for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-6; v += s) out.push(Math.abs(v) < s * 1e-6 ? 0 : v); return out; };
  const xs = log ? Array.from({ length: Math.round(Math.log10(x1 / x0)) + 1 }, (_, i) => x0 * 10 ** i) : list(x0, x1, ticks[0]), ys = list(y0, y1, ticks[1]), write = (v, unit) => (unit === null ? "" : unit ? nice(v, unit) : log && v >= 1000 ? nice(v, "").replace(" ", "") : String(Number(v.toPrecision(4)))).replace("-", "\u2212");
  for (const v of xs) { p.line([[X(v), y], [X(v), y + high]], "grid", 1); p.text(write(v, units[0]), X(v), y + high + 11, "soft", { size: 11 }); }
  for (const v of ys) { p.line([[x, Y(v)], [x + w, Y(v)]], "grid", 1); p.text(write(v, units[1]), x - 5, Y(v), "soft", { size: 11, align: "right" }); }
  if (zero && !log && x0 <= 0 && x1 >= 0) p.line([[X(0), y], [X(0), y + high]], "soft", 1.4);
  if (zero && y0 <= 0 && y1 >= 0) p.line([[x, Y(0)], [x + w, Y(0)]], "soft", 1.4);
  if (names[0]) p.text(names[0], x + w, y + high + 25, "ink", { align: "right" });
  if (names[1]) p.text(names[1], x, y - 10, "ink", { align: "left" });
  const inside = (points) => { const parts = [[]]; for (const [a, b] of points) { if (Number.isFinite(b) && b >= y0 - (y1 - y0) * 0.002 && b <= y1 + (y1 - y0) * 0.002 && a >= x0 - 1e-12 && a <= x1 * (1 + 1e-12) + 1e-12) parts[parts.length - 1].push([X(a), Y(b)]); else if (parts[parts.length - 1].length) parts.push([]); } return parts; };
  return { X, Y, curve: (points, c, width, dash) => inside(points).forEach((part) => p.line(part, c, width, dash)), back: (px, py) => [x0 + ((px - x) / w) * (x1 - x0), y0 + ((y + high - py) / high) * (y1 - y0)], has: (px, py) => px >= x && px <= x + w && py >= y && py <= y + high };
}
const sample = (f, a, b, n = 200) => Array.from({ length: n + 1 }, (_, i) => { const v = a + ((b - a) * i) / n; return [v, f(v)]; });
const slope = (f, v, d = 1e-5) => (f(v + d) - f(v - d)) / (2 * d);
/** Two parts beside each other, or below each other if it is narrow. */
const parts = (w, share = 0.5) => (w > 540 ? { wide: true, a: { x: 0, y: 0, w: w * share, h: 330 }, b: { x: w * share, y: 0, w: w * (1 - share), h: 330 }, h: 330 } : { wide: false, a: { x: 0, y: 0, w, h: 290 }, b: { x: 0, y: 290, w, h: 270 }, h: 560 });
const inner = (r, left = 46, right = 20, top = 24, bottom = 36) => ({ x: r.x + left, y: r.y + top, w: r.w - left - right, h: r.h - top - bottom });
const num = (v, n = 3) => String(Number(v.toPrecision(n))).replace("-", "\u2212");
/** Runge-Kutta for a list of values. */
function follow(f, state, from, to, n) {
  const dt = (to - from) / n, out = [[from, ...state]];
  let y = state, s = from;
  for (let i = 0; i < n; i++) { const add = (k, m) => y.map((v, j) => v + k[j] * m), a = f(s, y), b = f(s + dt / 2, add(a, dt / 2)), c = f(s + dt / 2, add(b, dt / 2)), d = f(s + dt, add(c, dt)); y = y.map((v, j) => v + ((a[j] + 2 * b[j] + 2 * c[j] + d[j]) * dt) / 6); s += dt; out.push([s, ...y]); if (!y.every((v) => Math.abs(v) < 1e7)) break; }
  return out;
}

/** Lines along which a function has the same value (marching squares). */
export function contours(f, [x0, y0], [x1, y1], levels, n = 56) {
  const v = [], dx = (x1 - x0) / n, dy = (y1 - y0) / n, out = levels.map(() => []);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push(f(x0 + i * dx, y0 + j * dy));
  levels.forEach((c, k) => {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = [v[j * (n + 1) + i], v[j * (n + 1) + i + 1], v[(j + 1) * (n + 1) + i + 1], v[(j + 1) * (n + 1) + i]];
      if (!q.every(Number.isFinite)) continue;
      const corner = [[0, 0], [1, 0], [1, 1], [0, 1]], cuts = [];
      for (let e = 0; e < 4; e++) { const a = q[e] - c, b = q[(e + 1) % 4] - c; if (a > 0 !== b > 0) { const s = a / (a - b), [p, r] = [corner[e], corner[(e + 1) % 4]]; cuts.push([x0 + (i + p[0] + (r[0] - p[0]) * s) * dx, y0 + (j + p[1] + (r[1] - p[1]) * s) * dy]); } }
      for (let e = 0; e + 1 < cuts.length; e += 2) out[k].push([cuts[e], cuts[e + 1]]);
    }
  });
  return out.map(joinedLines);
}
/** Short pieces that share their ends become long lines. */
function joinedLines(pieces) {
  const key = ([x, y]) => `${x.toFixed(6)} ${y.toFixed(6)}`, ends = new Map(), lines = [];
  for (const s of pieces) for (const p of s) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(s); }
  const used = new Set();
  for (const s of pieces) {
    if (used.has(s)) continue;
    used.add(s);
    const line = [...s];
    for (const back of [false, true]) { if (back) line.reverse(); for (;;) { const last = line[line.length - 1], next = (ends.get(key(last)) || []).find((o) => !used.has(o)); if (!next) break; used.add(next); line.push(key(next[0]) === key(last) ? next[1] : next[0]); } }
    lines.push(line);
  }
  return lines;
}

/** A surface as a net of lines, without those that are hidden behind it. */
export function net(f, range, turn, lift, place, n = 26) {
  const [st, ct, sl, cl] = [Math.sin(turn), Math.cos(turn), Math.sin(lift), Math.cos(lift)], values = [], at = (i) => -range + (2 * range * i) / n;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) values.push(f(at(i), at(j)));
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  let low = sorted[Math.floor(sorted.length * 0.01)] ?? -1, high = sorted[Math.ceil(sorted.length * 0.99) - 1] ?? 1;
  if (high - low < 1e-9) { low -= 1; high += 1; }
  const middle = (low + high) / 2, size = 1.25 / (high - low), look = (x, y, z) => { const [a, b, c] = [x / range, y / range, Math.max(-0.85, Math.min(0.85, (z - middle) * size))]; return [place.x + place.k * (-a * st + b * ct), place.y - place.k * (-a * ct * sl - b * st * sl + c * cl), a * ct * cl + b * st * cl + c * sl]; };
  const p = values.map((z, i) => (Number.isFinite(z) ? look(at(Math.floor(i / (n + 1))), at(i % (n + 1)), z) : null)), W = 230, k = W / (2.9 * place.k), depth = new Float32Array(W * W).fill(-1e9), sx = (v) => (v - place.x) * k + W / 2, sy = (v) => (v - place.y) * k + W / 2;
  const triangle = (a, b, c) => {
    if (!a || !b || !c) return;
    const [ax, ay, bx, by, cx, cy] = [sx(a[0]), sy(a[1]), sx(b[0]), sy(b[1]), sx(c[0]), sy(c[1])], area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) return;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(W - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.max(ax, bx, cx)); x++) {
      const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area, q = 1 - u - v;
      if (u < 0 || v < 0 || q < 0) continue;
      const d = u * a[2] + v * b[2] + q * c[2];
      if (d > depth[y * W + x]) depth[y * W + x] = d;
    }
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const [a, b, c, d] = [p[i * (n + 1) + j], p[(i + 1) * (n + 1) + j], p[(i + 1) * (n + 1) + j + 1], p[i * (n + 1) + j + 1]]; triangle(a, b, c); triangle(a, c, d); }
  const seen = ([x, y, d]) => { const [u, v] = [Math.round(sx(x)), Math.round(sy(y))]; return u < 0 || v < 0 || u >= W || v >= W || d > depth[v * W + u] - 0.035; };
  const visible = (points) => { const out = [[]]; for (let i = 0; i < points.length; i++) { const a = points[i]; if (!a) { if (out[out.length - 1].length) out.push([]); continue; } if (i && points[i - 1]) for (const s of [0.33, 0.67]) { const q = points[i - 1].map((v, m) => v + (a[m] - v) * s); if (seen(q)) out[out.length - 1].push(q); else if (out[out.length - 1].length) out.push([]); } if (seen(a)) out[out.length - 1].push(a); else if (out[out.length - 1].length) out.push([]); } return out.filter((l) => l.length > 1); };
  const lines = [];
  for (let i = 0; i <= n; i += 2) { lines.push(...visible(Array.from({ length: n + 1 }, (_, j) => p[i * (n + 1) + j]))); lines.push(...visible(Array.from({ length: n + 1 }, (_, j) => p[j * (n + 1) + i]))); }
  return { lines, look, low, high, visible };
}

// What can be explored -------------------------------------------------------------------------------------

const two = (text) => parseFormula(text, ["x", "y"]);
const partial = (f, x, y) => { const d = 1e-4, fx = (f(x + d, y) - f(x - d, y)) / (2 * d), fy = (f(x, y + d) - f(x, y - d)) / (2 * d), fxx = (f(x + d, y) - 2 * f(x, y) + f(x - d, y)) / d ** 2, fyy = (f(x, y + d) - 2 * f(x, y) + f(x, y - d)) / d ** 2, fxy = (f(x + d, y + d) - f(x + d, y - d) - f(x - d, y + d) + f(x - d, y - d)) / (4 * d * d); return { fx, fy, fxx, fyy, fxy, D: fxx * fyy - fxy ** 2 }; };
const waves = (p, box, v) => frame(p, { ...box, ...v });

export const EXPLORERS = {
  surface: {
    n: "Surface, contours, gradient", course: "MATH1052", about: "Tap into the contours to move the point. Turn the surface with a finger. The arrow is the gradient: always at right angles to the contour, long where the surface is steep.",
    texts: [["f", "f(x, y)", "x^2 - y^2"]], examples: ["x^2 + y^2", "x^2 - y^2", "4 - x^2 - 2y^2", "xy", "x^3 - 3xy + y^3", "sin(x)cos(y)", "x e^(-x^2-y^2)", "sqrt(x^2+y^2)", "xy/(x^2+y^2)"],
    sliders: [["x", "x\u2080", -3, 3, 0.05, 1], ["y", "y\u2080", -3, 3, 0.05, 0.5], ["range", "Range", 1, 6, 0.5, 2]], free: { turn: 0.6, lift: 0.45 },
    draw(p, s, w) {
      const f = two(s.f), { a, b, h: high } = parts(w), R = s.range, k = Math.min(a.w, a.h) * 0.31, place = { x: a.x + a.w * 0.5, y: a.y + a.h * 0.52, k }, { lines, look, low, high: top } = net(f, R, s.turn, s.lift, place), z = f(s.x, s.y), g = partial(f, s.x, s.y);
      for (const l of lines) p.line(l, "blue", 1);
      const floor = low - (top - low) * 0.05;
      for (const [x, y, name] of [[R * 1.25, -R, "x"], [-R, R * 1.25, "y"]]) { const [u, v] = [look(name === "x" ? -R : -R, -R, floor), look(x, y, floor)]; p.arrow(u[0], u[1], v[0], v[1], "soft", 1.4, 6); p.text(name, v[0] + 8, v[1], "soft"); }
      const [q, r2] = [look(-R, -R, floor), look(-R, -R, top + (top - low) * 0.2)];
      p.arrow(q[0], q[1], r2[0], r2[1], "soft", 1.4, 6); p.text("z", r2[0] - 8, r2[1], "soft");
      if (Number.isFinite(z) && Math.abs(s.x) <= R && Math.abs(s.y) <= R) {
        const e = R * 0.32, plane = (x, y) => look(x, y, z + g.fx * (x - s.x) + g.fy * (y - s.y)), c = [[-e, -e], [e, -e], [e, e], [-e, e], [-e, -e]].map(([m, n]) => plane(s.x + m, s.y + n)), [px, py] = look(s.x, s.y, z);
        p.line(c, "orange", 2);
        p.dot(px, py, "red", 4);
      }
      const box = inner(b), side = Math.min(box.w, box.h), F = frame(p, { x: box.x + (box.w - side) / 2, y: box.y, w: side, h: side, from: [-R, -R], to: [R, R], names: ["x", "y"] }), steps = levels(low, top, 12);
      contours(f, [-R, -R], [R, R], steps).forEach((set, i) => set.forEach((l) => p.line(l.map(([x, y]) => [F.X(x), F.Y(y)]), Math.abs(steps[i]) < 1e-9 ? "ink" : steps[i] > 0 ? "green" : "violet", Math.abs(steps[i]) < 1e-9 ? 1.8 : 1.2)));
      if (Math.abs(s.x) <= R && Math.abs(s.y) <= R) { const l = Math.hypot(g.fx, g.fy), m = (Math.min(1, 0.25 + l / (((top - low) / R) * 1.4)) * side * 0.28) / (l || 1); if (l > 1e-3) { p.arrow(F.X(s.x), F.Y(s.y), F.X(s.x) + g.fx * m, F.Y(s.y) - g.fy * m, "orange", 2.6); p.text("\u2207f", F.X(s.x) + g.fx * m * 1.16, F.Y(s.y) - g.fy * m * 1.16, "orange", { bold: true }); } p.dot(F.X(s.x), F.Y(s.y), "red", 4); }
      this.map = F; this.a = a;
      return high;
    },
    read(s) {
      const f = two(s.f), z = f(s.x, s.y), g = partial(f, s.x, s.y), l = Math.hypot(g.fx, g.fy), flat = l < 0.02 * (1 + Math.abs(z)), one = (v) => (Math.abs(Math.abs(v) - 1) < 5e-4 ? "" : `${num(Math.abs(v))}`), at = (v, name) => (Math.abs(v) < 5e-4 ? name : `(${name} ${v < 0 ? "+" : "\u2212"} ${num(Math.abs(v))})`);
      if (!Number.isFinite(z)) return ["f is not defined at this point."];
      return [`f(${num(s.x)}, ${num(s.y)}) = ${num(z, 4)}, \u2207f = \u27e8${num(g.fx)}, ${num(g.fy)}\u27e9, |\u2207f| = ${num(l)}`, flat ? `Critical point: D = ${num(g.D)}${g.D < -1e-3 ? ", a saddle" : g.D > 1e-3 ? `, f\u2093\u2093 = ${num(g.fxx)}: a ${g.fxx > 0 ? "minimum" : "maximum"}` : ", the test says nothing"}` : `Tangent plane: z = ${num(z, 4)} ${g.fx < 0 ? "\u2212" : "+"} ${one(g.fx)}${at(s.x, "x")} ${g.fy < 0 ? "\u2212" : "+"} ${one(g.fy)}${at(s.y, "y")}`];
    },
    tap(s, x, y) { if (this.map?.has(x, y)) { const [u, v] = this.map.back(x, y); return { x: Math.round(u * 20) / 20, y: Math.round(v * 20) / 20 }; } return null; },
    inTurn(x, y) { return Boolean(this.a && x >= this.a.x && x <= this.a.x + this.a.w && y <= this.a.y + this.a.h); },
    drag(s, dx, dy, x, y, turning) { return turning ? { turn: s.turn - dx * 0.012, lift: Math.max(0.05, Math.min(1.5, s.lift + dy * 0.01)) } : this.tap(s, x, y); },
  },

  ode: {
    n: "Slope field and Euler's method", course: "MATH1052", about: "Tap to choose where the solution begins. Blue is the solution, orange what Euler's method makes of it. Halve the step and the error halves too.",
    texts: [["f", "y\u2032 = f(x, y)", "x - y"]], examples: ["x - y", "y", "y(1 - y/3)", "-2(y - 1)", "x/y", "sin(x) - y/2", "y^2 - 1", "-xy"],
    sliders: [["x", "x\u2080", -2, 6, 0.1, -1], ["y", "y\u2080", -4, 4, 0.1, 2], ["step", "Step h", 0.05, 1.5, 0.05, 0.5]],
    draw(p, s, w) {
      const f = two(s.f), high = 340, F = frame(p, { ...inner({ x: 0, y: 0, w, h: high }), from: [-2, -4], to: [6, 4], names: ["x", "y"], ticks: [8, 8] }), nx = Math.round(w / 26);
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= 16; j++) { const x = -2 + (8 * i) / nx, y = -4 + j * 0.5, m = f(x, y); if (!Number.isFinite(m)) continue; const ux = F.X(1) - F.X(0), uy = (F.Y(0) - F.Y(1)) * m, l = Math.hypot(ux, uy); p.line([[F.X(x) - (ux / l) * 7, F.Y(y) + (uy / l) * 7], [F.X(x) + (ux / l) * 7, F.Y(y) - (uy / l) * 7]], "soft", 1.2); }
      for (const [y, stable] of still(f)) { p.line([[F.X(-2), F.Y(y)], [F.X(6), F.Y(y)]], stable ? "green" : "red", 1.8, stable ? null : [7, 5]); }
      const g = (x, [y]) => [f(x, y)];
      F.curve(follow(g, [s.y], s.x, 6, 500), "blue", 2.6); F.curve(follow(g, [s.y], s.x, -2, 300), "blue", 2.6);
      const pts = euler(f, s);
      F.curve(pts, "orange", 2); for (const [x, y] of pts) if (Math.abs(y) <= 4) p.dot(F.X(x), F.Y(y), "orange", 2.6);
      p.dot(F.X(s.x), F.Y(s.y), "red", 4.5);
      this.map = F;
      return high;
    },
    read(s) { const f = two(s.f), pts = euler(f, s), [x, y] = pts[pts.length - 1], real = follow((u, [v]) => [f(u, v)], [s.y], s.x, x, 800).pop(), eq = still(f); return [Math.abs(real[1]) < 1e6 && Math.abs(real[0] - x) < 1e-6 ? `At x = ${num(x)}: solution ${num(real[1], 5)}, Euler ${num(y, 5)} with ${pts.length - 1} steps, error ${num(Math.abs(y - real[1]), 2)}` : "The solution runs away to infinity.", ...(eq.length ? [`Equilibria: ${eq.map(([v, st]) => `y = ${num(v)} (${st ? "stable" : "unstable"})`).join(", ")}`] : [])]; },
    tap(s, x, y) { if (!this.map?.has(x, y)) return null; const [u, v] = this.map.back(x, y); return { x: Math.round(u * 10) / 10, y: Math.round(v * 10) / 10 }; }, drag(s, dx, dy, x, y) { return this.tap(s, x, y); },
  },

  spring: {
    n: "Spring with damper and force", course: "MATH1052", about: "m x\u2033 + c x\u2032 + k x = F cos \u03c9t, starting at x = 1 at rest. Make c small and \u03c9 close to the natural frequency to see resonance.",
    sliders: [["m", "m", 0.5, 5, 0.1, 1], ["c", "c", 0, 8, 0.1, 0.6], ["k", "k", 0.5, 20, 0.1, 4], ["F", "F", 0, 5, 0.1, 0], ["w", "\u03c9", 0.1, 8, 0.05, 2]],
    draw(p, s, w) { const high = 300, pts = follow((t, [x, v]) => [v, (s.F * Math.cos(s.w * t) - s.c * v - s.k * x) / s.m], [1, 0], 0, 25, 2500), top = Math.max(1.1, ...pts.map((q) => Math.abs(q[1]))) * 1.08, F = frame(p, { ...inner({ x: 0, y: 0, w, h: high }), from: [0, -top], to: [25, top], names: ["t", "x(t)"], ticks: [10, 6] }), D = s.c * s.c - 4 * s.m * s.k, a = s.c / 2 / s.m; if (D < 0 && s.F === 0) for (const q of [1, -1]) F.curve(sample((t) => (q * Math.exp(-a * t)) / Math.sqrt(1 - s.c ** 2 / (4 * s.m * s.k)), 0, 25), "soft", 1.4, [6, 5]); if (s.F > 0) F.curve(sample((t) => (s.F / s.k) * Math.cos(s.w * t), 0, 25, 500), "orange", 1.2, [5, 5]); F.curve(pts.map(([t, x]) => [t, x]), "blue", 2.6); return high; },
    read(s) { const D = s.c * s.c - 4 * s.m * s.k, w0 = Math.sqrt(s.k / s.m), a = s.c / 2 / s.m, size = s.F / Math.hypot(s.k - s.m * s.w ** 2, s.c * s.w); return [`c\u00b2 \u2212 4mk = ${num(D)}: ${Math.abs(D) < 0.02 ? "critically damped" : D < 0 ? "underdamped" : "overdamped"}. \u03bb = ${D < 0 ? `${num(-a)} \u00b1 ${num(Math.sqrt(-D) / 2 / s.m)}i` : `${num(-a + Math.sqrt(D) / 2 / s.m)}, ${num(-a - Math.sqrt(D) / 2 / s.m)}`}`, `Natural frequency \u03c9\u2080 = ${num(w0)}${s.F > 0 ? `. In the long run it swings with the amplitude ${num(size)}, ${num((size * s.k) / s.F)} times as far as a constant force F would push it` : ""}`]; },
  },

  field: {
    n: "Vector field and work", course: "MATH1052", about: "The work from A to B along the straight line (blue) and around the corner (orange). For a conservative field both are equal. Tap to move B.",
    texts: [["P", "P(x, y)", "2xy"], ["Q", "Q(x, y)", "x^2 + 2y"]], examples: [["2xy", "x^2 + 2y"], ["-y", "x"], ["x", "y"], ["y", "x"], ["y^2", "x"], ["cos(y)", "-x sin(y)"]],
    sliders: [["ax", "A: x", -3, 3, 0.1, -1.5], ["ay", "A: y", -3, 3, 0.1, -1], ["bx", "B: x", -3, 3, 0.1, 2], ["by", "B: y", -3, 3, 0.1, 1.5]],
    draw(p, s, w) { const [P, Q] = [two(s.P), two(s.Q)], high = 360, box = inner({ x: 0, y: 0, w, h: high }), side = Math.min(box.w, box.h * 1.5), F = frame(p, { x: box.x + (box.w - side) / 2, y: box.y, w: side, h: box.h, from: [-3, -3], to: [3, 3], names: ["x", "y"] }), all = []; for (let i = 0; i <= 14; i++) for (let j = 0; j <= 10; j++) { const [x, y] = [-3 + (6 * i) / 14, -3 + 0.6 * j]; all.push([x, y, P(x, y), Q(x, y)]); } const most = Math.max(...all.map(([, , u, v]) => Math.hypot(u, v)).filter(Number.isFinite), 1e-9); for (const [x, y, u, v] of all) { const l = Math.hypot(u, v), k = (8 + 13 * Math.sqrt(l / most)) / (l || 1) / 2; if (l > 1e-6) p.arrow(F.X(x) - u * k, F.Y(y) + v * k, F.X(x) + u * k, F.Y(y) - v * k, "soft", 1.3, 5); } const [A, B] = [[F.X(s.ax), F.Y(s.ay)], [F.X(s.bx), F.Y(s.by)]]; p.arrow(...A, ...B, "blue", 2.6); p.line([A, [B[0], A[1]]], "orange", 2.6); p.arrow(B[0], A[1], ...B, "orange", 2.6); p.dot(...A, "red"); p.dot(...B, "red"); p.text("A", A[0] - 11, A[1] + 9, "ink", { bold: true }); p.text("B", B[0] + 11, B[1] - 9, "ink", { bold: true }); this.map = F; return high; },
    read(s) { const [P, Q] = [two(s.P), two(s.Q)], along = (x0, y0, x1, y1) => { let v = 0; const n = 600; for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u; v += (P(x, y) * (x1 - x0) + Q(x, y) * (y1 - y0)) / n; } return v; }, line = along(s.ax, s.ay, s.bx, s.by), bend = along(s.ax, s.ay, s.bx, s.ay) + along(s.bx, s.ay, s.bx, s.by), d = 1e-4, curl = [[0.3, 0.7], [-1.1, 0.4], [1.7, -1.3], [-0.6, -2.1], [2.2, 1.9]].map(([x, y]) => (Q(x + d, y) - Q(x - d, y)) / (2 * d) - (P(x, y + d) - P(x, y - d)) / (2 * d)), yes = curl.every((v) => Math.abs(v) < 1e-5); return [`Work: straight ${num(line, 4)}, around the corner ${num(bend, 4)}`, yes ? "\u2202P/\u2202y = \u2202Q/\u2202x: conservative, only the ends count." : `\u2202Q/\u2202x \u2212 \u2202P/\u2202y is not zero (${num(curl[0])} at (0.3, 0.7)): not conservative, the way matters.`]; },
    tap(s, x, y) { if (!this.map?.has(x, y)) return null; const [u, v] = this.map.back(x, y); return { bx: Math.round(u * 10) / 10, by: Math.round(v * 10) / 10 }; }, drag(s, dx, dy, x, y) { return this.tap(s, x, y); },
  },

  charges: {
    n: "Field of two charges", course: "ELEC2300", about: "Field lines (blue) and lines of equal potential (green). Tap anywhere to see field and potential there.",
    sliders: [["q1", "q\u2081", -10, 10, 1, 5, "nC"], ["q2", "q\u2082", -10, 10, 1, -5, "nC"], ["d", "Distance", 2, 16, 1, 8, "cm"]], free: { px: 0, py: 5 },
    draw(p, s, w) {
      const high = 340, X = 16, Y = (X * high) / w, at = (x, y) => [w / 2 + (x / X) * (w / 2), high / 2 - (y / Y) * (high / 2)], list = [[-s.d / 2, 0, s.q1], [s.d / 2, 0, s.q2]].filter((c) => c[2]), E = (x, y) => list.reduce(([u, v], [cx, cy, q]) => { const r = Math.max(0.05, Math.hypot(x - cx, y - cy)); return [u + (q * (x - cx)) / r ** 3, v + (q * (y - cy)) / r ** 3]; }, [0, 0]), V = (x, y) => list.reduce((v, [cx, cy, q]) => v + (0.0899 * 1000 * q) / Math.max(0.3, Math.hypot(x - cx, y - cy)), 0);
      if (list.length) { const lv = [15, 30, 60, 120, 240].flatMap((v) => [v, -v]); contours(V, [-X, -Y], [X, Y], [...lv, 1e-6], 70).forEach((set) => set.forEach((l) => p.line(l.map((q) => at(...q)), "green", 1, [4, 4]))); }
      for (const [cx, cy, q] of list) { const other = list.find((c) => c[0] !== cx), n = Math.min(24, Math.abs(q) * 2 + 2); const second = other && other[2] * q < 0 && (Math.abs(other[2]) > Math.abs(q) || (Math.abs(other[2]) === Math.abs(q) && cx > 0)); for (let i = 0; i < n; i++) { const a = ((i + 0.5) * 2 * Math.PI) / n; let [x, y] = [cx + 0.5 * Math.cos(a), cy + 0.5 * Math.sin(a)], met = false; const line = [[x, y]]; for (let k = 0; k < 900; k++) { const [u, v] = E(x, y), l = Math.hypot(u, v); if (!l) break; x += (Math.sign(q) * u * 0.08) / l; y += (Math.sign(q) * v * 0.08) / l; if (k % 3 === 0) line.push([x, y]); if (other && Math.hypot(x - other[0], y - other[1]) < 0.45) { met = true; break; } if (Math.abs(x) > X * 1.02 || Math.abs(y) > Y * 1.02) break; } if (second && met) continue; p.line(line.map((q_) => at(...q_)), "blue", 1.3); const m = Math.min(line.length - 2, 18); if (m > 0) { const [f, g] = q > 0 ? [at(...line[m]), at(...line[m + 1])] : [at(...line[m + 1]), at(...line[m])]; p.arrow(...f, ...g, "blue", 1.6, 7); } } }
      for (const [cx, cy, q] of list) { const [x, y] = at(cx, cy); p.dot(x, y, q > 0 ? "red" : "blue", 11); p.text(q > 0 ? "+" : "\u2212", x, y, "ink", { size: 17, bold: true }); }
      const [ex, ey] = E(s.px, s.py), l = Math.hypot(ex, ey), [x, y] = at(s.px, s.py); if (l) p.arrow(x, y, x + (ex / l) * 42, y - (ey / l) * 42, "orange", 3, 10); p.dot(x, y, "orange", 4);
      this.size = [w, high, X, Y];
      return high;
    },
    read(s) { const k = 8.99e9, list = [[-s.d / 200, s.q1], [s.d / 200, s.q2]], [x, y] = [s.px / 100, s.py / 100]; let [u, v, V] = [0, 0, 0]; for (const [cx, q] of list) { const r = Math.max(1e-3, Math.hypot(x - cx, y)); u += (k * q * 1e-9 * (x - cx)) / r ** 3; v += (k * q * 1e-9 * y) / r ** 3; V += (k * q * 1e-9) / r; } const F = (k * s.q1 * s.q2 * 1e-18) / (s.d / 100) ** 2; return [`At (${num(s.px)}, ${num(s.py)}) cm: E = ${nice(Math.hypot(u, v), "V/m")} at ${num((Math.atan2(v, u) * 180) / Math.PI)}\u00b0, V = ${nice(V, "V")}`, `Force between them: ${nice(Math.abs(F), "N")}${F ? (F > 0 ? ", they repel" : ", they attract") : ""}`]; },
    tap(s, x, y) { if (!this.size) return null; const [w, high, X, Y] = this.size; return y > high ? null : { px: Math.round(((x - w / 2) / (w / 2)) * X * 2) / 2, py: Math.round((-(y - high / 2) / (high / 2)) * Y * 2) / 2 }; }, drag(s, dx, dy, x, y) { return this.tap(s, x, y); },
  },

  generator: {
    n: "Coil turning in a field", course: "ELEC2300", about: "The flux (green) is largest when the coil faces the field. The voltage (blue) is its slope: it is largest where the flux goes through zero.",
    sliders: [["N", "Turns", 10, 300, 10, 100], ["B", "B", 0.05, 1, 0.05, 0.4, "T"], ["A", "Area", 10, 400, 10, 100, "cm\u00b2"], ["n", "Speed", 300, 3600, 60, 1500, "rpm"], ["a", "Angle", 0, 360, 5, 40, "\u00b0"]],
    draw(p, s, w) { const { a, b, h: high } = parts(w, 0.36), cx = a.x + a.w / 2, cy = a.y + a.h / 2, r = Math.min(a.w, a.h) * 0.3, t = (s.a * Math.PI) / 180, W = (2 * Math.PI * s.n) / 60, flux = s.B * s.A * 1e-4, top = s.N * flux * W; for (let i = -2; i <= 2; i++) p.arrow(cx - r * 1.35, cy + i * r * 0.42, cx + r * 1.35, cy + i * r * 0.42, "soft", 1.4, 7); p.text("B", cx + r * 1.5, cy + r * 0.84, "soft", { bold: true }); p.line([[cx + r * Math.sin(t), cy + r * Math.cos(t)], [cx - r * Math.sin(t), cy - r * Math.cos(t)]], "ink", 5); p.dot(cx, cy, "ink", 4); p.arrow(cx, cy, cx + r * 0.95 * Math.cos(t), cy - r * 0.95 * Math.sin(t), "orange", 2.6); p.text("normal", cx + r * 1.2 * Math.cos(t), cy - r * 1.12 * Math.sin(t) - 6, "orange"); const T = (2 * Math.PI) / W, F = waves(p, inner(b, 54), { from: [0, -1.15], to: [2 * T, 1.15], names: ["t", ""], units: ["s", null], ticks: [4, 4] }); F.curve(sample((x) => Math.cos(W * x), 0, 2 * T), "green", 2.4); F.curve(sample((x) => Math.sin(W * x), 0, 2 * T), "blue", 2.4); const now = t / W; p.line([[F.X(now), F.Y(-1.15)], [F.X(now), F.Y(1.15)]], "orange", 1.4, [5, 4]); p.dot(F.X(now), F.Y(Math.cos(t)), "green"); p.dot(F.X(now), F.Y(Math.sin(t)), "blue"); p.text(`\u03a6, up to ${nice(flux, "Wb")}`, F.X(0) + 6, b.y + 12, "green", { align: "left" }); p.text(`e, up to ${nice(top, "V")}`, F.X(2 * T), b.y + 12, "blue", { align: "right" }); return high; },
    read(s) { const t = (s.a * Math.PI) / 180, W = (2 * Math.PI * s.n) / 60, flux = s.B * s.A * 1e-4, top = s.N * flux * W; return [`Now: \u03a6 = ${nice(flux * Math.cos(t), "Wb")}, e = NBA\u03c9 sin \u03c9t = ${nice(top * Math.sin(t), "V")}`, `Peak ${nice(top, "V")}, effective ${nice(top / Math.SQRT2, "V")}, ${num(s.n / 60)} Hz. Twice the speed doubles both voltage and frequency.`]; },
  },

  phasors: {
    n: "R, L and C with AC", course: "ELEC2300", about: "Change the frequency and watch the coil and the capacitor fight. At resonance both arrows cancel, and the current is in phase with the voltage.",
    sliders: [["R", "R", 1, 200, 1, 30, "\u03a9"], ["L", "L", 1, 500, 1, 200, "mH"], ["C", "C", 1, 500, 1, 140, "\u00b5F"], ["f", "f", 5, 400, 1, 50, "Hz"], ["V", "V", 1, 240, 1, 10, "V"]],
    draw(p, s, w) { const { a, b, h: high } = parts(w, 0.46), m = rlc(s), sizes = { r: m.I * s.R, l: m.I * m.xl, c: m.I * m.xc }, up = Math.max(sizes.l, sizes.l - sizes.c, 0), down = Math.max(sizes.c - sizes.l, sizes.c, 0), box = inner(a, 34, 40, 26, 26), k = Math.min((box.w * 0.72) / Math.max(sizes.r, s.V * 0.5), box.h / Math.max(up + down, s.V * 0.6)), x = box.x + 14, y = box.y + up * k + (box.h - (up + down) * k) / 2; p.line([[x - 12, y], [box.x + box.w + 14, y]], "soft", 1.2); p.arrow(x, y, x + sizes.r * k, y, "green", 3); p.text("V_R", x + (sizes.r * k) / 2, y + 13, "green"); p.arrow(x, y, x, y - sizes.l * k, "violet", 3); p.text("V_L", x - 15, y - (sizes.l * k) / 2, "violet"); p.arrow(x, y, x, y + sizes.c * k, "orange", 3); p.text("V_C", x - 15, y + (sizes.c * k) / 2, "orange"); const [ex, ey] = [x + sizes.r * k, y - (sizes.l - sizes.c) * k]; p.line([[x + sizes.r * k, y], [ex, ey], [x, ey]], "soft", 1.2, [5, 4]); p.arrow(x, y, ex, ey, "blue", 3); p.text("V", ex + 12, ey, "blue", { bold: true }); const T = 1 / s.f, F = waves(p, inner(b, 26), { from: [0, -1.15], to: [2 * T, 1.15], names: ["t", ""], units: ["s", null], ticks: [4, 4] }), W = 2 * Math.PI * s.f; F.curve(sample((t) => Math.max(-1.1, Math.min(1.1, Math.sin(W * t) * Math.sin(W * t - m.phi))), 0, 2 * T), "soft", 1.4, [4, 3]); F.curve(sample((t) => Math.sin(W * t), 0, 2 * T), "blue", 2.4); F.curve(sample((t) => 0.8 * Math.sin(W * t - m.phi), 0, 2 * T), "red", 2.4); p.text("v", F.X(T * 0.25), b.y + 14, "blue", { bold: true }); p.text("i", F.X(T * 0.25 + (m.phi / W)), b.y + 34, "red", { bold: true }); p.text("p = v\u00b7i", F.X(2 * T) - 4, b.y + 14, "soft", { align: "right" }); return high; },
    read(s) { const m = rlc(s), P = m.I * m.I * s.R, S = s.V * m.I, Q = S * Math.sin(m.phi); return [`Z = ${num(s.R)} ${m.X < 0 ? "\u2212" : "+"} j${num(Math.abs(m.X))} \u03a9 = ${num(m.Z)} \u03a9 \u2220 ${num((m.phi * 180) / Math.PI)}\u00b0, I = ${nice(m.I, "A")} (${Math.abs(m.phi) < 0.02 ? "in phase" : m.phi > 0 ? "lags" : "leads"})`, `P = ${nice(P, "W")}, Q = ${nice(Q, "var")}, S = ${nice(S, "VA")}, power factor ${num(Math.cos(m.phi))}. Resonance at ${nice(m.f0, "Hz")}`]; },
  },

  motor: {
    n: "DC motor with load", course: "ELEC2300", about: "The motor runs where its line crosses the load torque. More load: the back EMF falls, the current rises.",
    sliders: [["V", "V", 6, 240, 1, 120, "V"], ["R", "R\u2090", 0.1, 5, 0.1, 1, "\u03a9"], ["k", "k\u03a6", 0.1, 2, 0.05, 0.8, "Vs"], ["T", "Load", 0, 60, 1, 12, "Nm"]],
    draw(p, s, w) { const high = 310, w0 = s.V / s.k, stall = (s.k * s.V) / s.R, end = Math.min(stall, Math.max(s.T * 2.2, 20)), F = frame(p, { ...inner({ x: 0, y: 0, w, h: high }, 56), from: [0, 0], to: [end, (w0 * 30 * 1.12) / Math.PI], names: ["torque in Nm", "speed in rpm"] }), n = (T) => ((s.V - (T / s.k) * s.R) / s.k) * (30 / Math.PI); F.curve(sample(n, 0, end), "blue", 2.8); const I = (T) => T / s.k, most = Math.max(I(end), 1e-9); F.curve(sample((T) => (I(T) / most) * ((w0 * 30) / Math.PI), 0, end), "orange", 1.6, [6, 4]); p.text(`current, up to ${nice(most, "A")}`, F.X(end) - 6, F.Y((w0 * 30) / Math.PI) + 14, "orange", { align: "right" }); if (s.T < stall && s.T <= end) { p.line([[F.X(s.T), F.Y(0)], [F.X(s.T), F.Y(n(s.T))], [F.X(0), F.Y(n(s.T))]], "red", 1.4, [5, 4]); p.dot(F.X(s.T), F.Y(n(s.T)), "red", 5); } return high; },
    read(s) { const I = s.T / s.k, E = s.V - I * s.R, w = E / s.k, stall = (s.k * s.V) / s.R; if (E <= 0) return [`The load is too heavy: at most ${num(stall)} Nm.`, `Current at standstill: ${nice(s.V / s.R, "A")}`]; return [`I\u2090 = ${nice(I, "A")}, E\u2090 = ${nice(E, "V")}, speed ${num((w * 30) / Math.PI, 4)} rpm`, `Out: ${nice(s.T * w, "W")}, in: ${nice(s.V * I, "W")}, efficiency ${num(100 * (E / s.V))} % (armature losses only). When it starts: ${nice(s.V / s.R, "A")}`]; },
  },

  rectifier: {
    n: "Rectifier with capacitor", course: "ELEC2400", about: "Blue is the output, grey what comes from the transformer. A larger capacitor or a smaller load means less ripple, but shorter and larger pulses of current in the diodes.",
    choices: [["kind", [["bridge", "Bridge"], ["half", "Half wave"]]]], sliders: [["V", "V (effective)", 3, 30, 1, 12, "V"], ["C", "C", 0, 4700, 10, 1000, "\u00b5F"], ["R", "Load", 10, 1000, 10, 100, "\u03a9"]],
    draw(p, s, w) { const high = 310, m = rectified(s), F = frame(p, { ...inner({ x: 0, y: 0, w, h: high }), from: [0, 0], to: [0.06, s.V * 1.55], names: ["t", "v"], units: ["s", "V"] }), peak = s.V * Math.SQRT2; F.curve(sample((t) => (s.kind === "bridge" ? Math.abs(Math.sin(100 * Math.PI * t)) : Math.max(0, Math.sin(100 * Math.PI * t))) * peak, 0, 0.06, 400), "soft", 1.6, [6, 4]); F.curve(m.out, "blue", 2.8); const most = Math.max(...m.current.map((q) => q[1]), 1e-9); if (s.C > 0) F.curve(m.current.map(([t, i]) => [t, (i / most) * s.V * 0.5]), "orange", 1.6); if (s.C > 0) p.text(`diode current, up to ${nice(most, "A")}`, F.X(0.06) - 4, F.Y(s.V * 0.55), "orange", { align: "right" }); return high; },
    read(s) { const m = rectified(s), f = s.kind === "bridge" ? 100 : 50; return [`Output ${num(m.low)} to ${num(m.top)} V, on average ${num(m.mean)} V. Ripple ${nice(m.top - m.low, "V")}`, s.C > 0 ? `Estimate I / (${s.kind === "bridge" ? "2f" : "f"}C) = ${nice(m.top / s.R / (f * s.C * 1e-6), "V")}. Diodes must withstand ${num(s.kind === "bridge" ? s.V * Math.SQRT2 - 0.7 : 2 * s.V * Math.SQRT2 - 0.7)} V` : "Without a capacitor the output follows the input."]; },
  },

  transistor: {
    n: "BJT: load line and signal", course: "ELEC2400", about: "The operating point Q lies where the load line meets the curve of the base current. If the signal reaches saturation or cut-off, it is clipped.",
    sliders: [["Vcc", "Vcc", 5, 24, 0.5, 12, "V"], ["Rc", "Rc", 0.5, 10, 0.1, 2, "k\u03a9"], ["Ib", "I_B", 0, 100, 1, 15, "\u00b5A"], ["beta", "\u03b2", 50, 300, 10, 200], ["sig", "Signal", 0, 60, 1, 8, "\u00b5A"]],
    draw(p, s, w) { const { a, b, h: high } = parts(w, 0.56), top = s.Vcc / s.Rc, F = waves(p, inner(a), { from: [0, 0], to: [s.Vcc * 1.05, top * 1.2], names: ["V_CE in V", "I_C in mA"] }), ic = (ib, v) => (ib * s.beta * 1e-3) * (1 - Math.exp(-v / 0.12)) * (1 + v / 120), most = (top * 1.2) / (s.beta * 1e-3), step = [2, 5, 10, 20, 50].find((k) => most / k <= 6) || 100; for (let i = step; i <= most; i += step) { F.curve(sample((v) => ic(i, v), 0, s.Vcc * 1.05), "soft", 1.3); const y = ic(i, s.Vcc); if (y < top * 1.18) p.text(`${i} \u00b5A`, F.X(s.Vcc * 1.05) - 3, F.Y(y) - 7, "soft", { size: 10.5, align: "right" }); } F.curve(sample((v) => (s.Vcc - v) / s.Rc, 0, s.Vcc), "blue", 2.4); F.curve(sample((v) => ic(s.Ib, v), 0, s.Vcc * 1.05), "green", 2.2); const q = bjt(s, s.Ib), [lo, hi] = [bjt(s, Math.max(0, s.Ib - s.sig)), bjt(s, s.Ib + s.sig)]; if (s.sig) p.line([[F.X(lo.v), F.Y(lo.i)], [F.X(hi.v), F.Y(hi.i)]], "orange", 5); p.dot(F.X(q.v), F.Y(q.i), "red", 5); p.text("Q", F.X(q.v) + 12, F.Y(q.i) - 9, "red", { bold: true }); const G = waves(p, inner(b, 40), { from: [0, 0], to: [2, s.Vcc], names: ["t", "V_CE"], units: [null, ""], ticks: [4, 5] }); G.curve(sample((t) => bjt(s, Math.max(0, s.Ib + s.sig * Math.sin(2 * Math.PI * t))).v, 0, 2, 300), "orange", 2.6); G.curve([[0, q.v], [2, q.v]], "red", 1.2, [5, 4]); return high; },
    read(s) { const q = bjt(s, s.Ib), hi = bjt(s, s.Ib + s.sig), gm = q.i / 25, out = q.v < 0.25 ? "saturated" : q.i < 0.001 ? "cut off" : "active"; return [`Q: I_C = ${num(q.i)} mA, V_CE = ${num(q.v)} V, ${out}. g\u2098 = ${num(gm * 1000)} mS, gain \u2212g\u2098Rc = ${num(-gm * s.Rc * 1000)}`, s.sig > 0 ? (hi.v < 0.25 || s.sig > s.Ib ? `Clipped: ${[hi.v < 0.25 && "saturation below", s.sig > s.Ib && "cut-off above"].filter(Boolean).join(" and ")}.` : `The output swings from ${num(hi.v)} to ${num(bjt(s, s.Ib - s.sig).v)} V without clipping.`) : "Turn up the signal to see how much room it has."]; },
  },

  mosfet: {
    n: "MOSFET: regions and load line", course: "ELEC2400", about: "Left of the dashed line the transistor is a resistor (triode), right of it a current source (saturation). Only there it amplifies.",
    sliders: [["Vdd", "Vdd", 3, 20, 0.5, 12, "V"], ["Rd", "Rd", 0.2, 10, 0.1, 2, "k\u03a9"], ["Vgs", "V_GS", 0, 6, 0.05, 2.8, "V"], ["k", "k", 0.5, 8, 0.1, 2, "mA/V\u00b2"], ["Vt", "V\u209c", 0.5, 3, 0.1, 1, "V"]],
    draw(p, s, w) { const { a, b, h: high } = parts(w, 0.6), top = s.Vdd / s.Rd, F = waves(p, inner(a), { from: [0, 0], to: [s.Vdd * 1.05, top * 1.2], names: ["V_DS in V", "I_D in mA"] }), id = (g, v) => mos(s, g, v); for (let g = Math.ceil(s.Vt * 2 + 1) / 2; g < 12; g += 0.5) { if (id(g, s.Vdd) > top * 1.6) break; F.curve(sample((v) => id(g, v), 0, s.Vdd * 1.05), "soft", 1.3); if (id(g, s.Vdd) < top * 1.18) p.text(`${g} V`, F.X(s.Vdd * 1.05) - 3, F.Y(id(g, s.Vdd)) - 7, "soft", { size: 10.5, align: "right" }); } F.curve(sample((v) => (s.k / 2) * v * v, 0, s.Vdd), "violet", 1.6, [6, 5]); F.curve(sample((v) => (s.Vdd - v) / s.Rd, 0, s.Vdd), "blue", 2.4); F.curve(sample((v) => id(s.Vgs, v), 0, s.Vdd * 1.05), "green", 2.2); const q = point(s, s.Vgs); p.dot(F.X(q.v), F.Y(q.i), "red", 5); p.text("Q", F.X(q.v) + 12, F.Y(q.i) - 9, "red", { bold: true }); const G = waves(p, inner(b, 38), { from: [0, 0], to: [6, s.Vdd], names: ["V_GS in V", "V_DS"], ticks: [6, 5] }); G.curve(sample((g) => point(s, g).v, 0, 6, 240), "blue", 2.4); p.dot(G.X(s.Vgs), G.Y(q.v), "red", 5); return high; },
    read(s) { const q = point(s, s.Vgs), over = s.Vgs - s.Vt, region = over <= 0 ? "cut off" : q.v >= over ? "saturation" : "triode", gm = over <= 0 ? 0 : region === "saturation" ? s.k * over : s.k * q.v; return [`I_D = ${num(q.i)} mA, V_DS = ${num(q.v)} V. V_GS \u2212 V\u209c = ${num(over)} V: ${region}`, region === "saturation" ? `g\u2098 = k(V_GS \u2212 V\u209c) = ${num(gm)} mS, gain \u2212g\u2098Rd = ${num(-gm * s.Rd)}: the slope of the curve at the right` : region === "triode" ? `It acts like a resistor of about ${nice(1000 / (s.k * over), "\u03a9")}` : "No channel, no current."]; },
  },

  subnet: {
    n: "Networks and masks", course: "CSSE2310", about: "Blue bits name the network, orange ones the computer in it. Each step of the slider halves the network or doubles it.",
    texts: [["ip", "Address", "192.168.5.130"], ["other", "Another one", "192.168.5.190"]], examples: [["192.168.5.130", "192.168.5.190"], ["10.20.33.7", "10.20.34.7"], ["172.16.99.200", "172.16.100.1"]], sliders: [["n", "Prefix /n", 1, 31, 1, 26]],
    draw(p, s, w) {
      const rows = [["Address", ipOf(s.ip)], ["Mask", maskOf(s.n)], ["Network", (ipOf(s.ip) & maskOf(s.n)) >>> 0], ["Broadcast", (ipOf(s.ip) | ~maskOf(s.n)) >>> 0], ["Another", ipOf(s.other)]], left = 72, k = (w - left - 26) / 32, high = 34 + rows.length * 46;
      rows.forEach(([name, v], r) => {
        const y = 40 + r * 46;
        p.text(name, 10, y, "soft", { align: "left" });
        for (let i = 0; i < 32; i++) p.text(String((v >>> (31 - i)) & 1), left + (i + 0.5) * k + Math.floor(i / 8) * 6, y, i < s.n ? "blue" : "orange", { size: Math.min(15, k * 1.25), bold: r === 0 || (r === 4 && i < s.n && ((v ^ ipOf(s.ip)) >>> (31 - i)) & 1) });
        for (let b = 0; b < 4; b++) p.text(String((v >>> (24 - 8 * b)) & 255), left + (b * 8 + 4) * k + b * 6, y + 17, "ink", { size: 12 });
      });
      const x = left + s.n * k + Math.floor((s.n - 1) / 8) * 6 + (s.n % 8 ? 0 : 3);
      p.line([[x, 18], [x, high - 8]], "red", 1.6, [5, 4]);
      return high;
    },
    read(s) { const a = ipOf(s.ip), m = maskOf(s.n), net = (a & m) >>> 0, cast = (a | ~m) >>> 0, same = (ipOf(s.other) & m) >>> 0 === net, hosts = 2 ** (32 - s.n) - 2; return [`Network ${dots(net)}/${s.n}, broadcast ${dots(cast)}, ${hosts > 0 ? `computers ${dots(net + 1)} to ${dots(cast - 1)}: ${hosts}` : "no room for computers"}`, same ? `${s.other} is in the same network.` : `${s.other} is in another network: a router is needed.`]; },
  },

  paging: {
    n: "Page replacement", course: "CSSE2310", about: "Each column shows the frames after one access; red marks a page fault. With FIFO, try 3 and then 4 frames with the first example: more memory, more faults.",
    texts: [["refs", "Pages", "1 2 3 4 1 2 5 1 2 3 4 5"]], examples: ["1 2 3 4 1 2 5 1 2 3 4 5", "7 0 1 2 0 3 0 4 2 3 0 3 2", "1 2 3 1 2 3 1 2 3", "1 2 3 4 1 2 3 4"], choices: [["way", [["lru", "LRU"], ["fifo", "FIFO"], ["best", "Optimal"]]]], sliders: [["n", "Frames", 1, 7, 1, 3]],
    draw(p, s, w) {
      const refs = pagesOf(s.refs), { rows } = replace(refs, s.n, s.way), k = Math.min(46, (w - 70) / refs.length), high = 82 + 7 * 30, size = Math.min(15, k * 0.62);
      p.text("page", 10, 26, "soft", { align: "left" }); p.text("frames", 10, 72, "soft", { align: "left" });
      rows.forEach(([page, held, fault], i) => {
        const x = 58 + i * k;
        p.text(String(page), x + k / 2, 26, fault ? "red" : "green", { size: size * 1.1, bold: true });
        for (let j = 0; j < s.n; j++) { p.line([[x + 2, 58 + j * 30], [x + k - 2, 58 + j * 30], [x + k - 2, 86 + j * 30], [x + 2, 86 + j * 30], [x + 2, 58 + j * 30]], held[j] === page ? (fault ? "red" : "green") : "grid", held[j] === page ? 2 : 1); if (held[j] !== undefined) p.text(String(held[j]), x + k / 2, 72 + j * 30, held[j] === page ? (fault ? "red" : "green") : "ink", { size }); }
        if (fault) p.text("fault", x + k / 2, 45, "red", { size: Math.min(10.5, k * 0.3) });
      });
      return high;
    },
    read(s) { const refs = pagesOf(s.refs), count = (way) => replace(refs, s.n, way).faults, f = count(s.way); return [`${f} faults in ${refs.length} accesses (${num((100 * f) / refs.length)} %), hit rate ${num(100 - (100 * f) / refs.length)} %`, `LRU ${count("lru")}, FIFO ${count("fifo")}, optimal ${count("best")}`]; },
  },

  filter: {
    n: "RC filter: Bode plot", course: "ELEC2400", about: "The corner is where the reactance of the capacitor equals R. Move the frequency along the curve and see amplitude and phase.",
    choices: [["kind", [["low", "Low-pass"], ["high", "High-pass"]]]], sliders: [["R", "R", 0.1, 100, 0.1, 1, "k\u03a9"], ["C", "C", 0.1, 1000, 0.1, 159, "nF"], ["lf", "log f", 0, 7, 0.05, 3]],
    draw(p, s, w) { const { a, b, h: high } = w > 540 ? parts(w, 0.5) : { a: { x: 0, y: 0, w, h: 230 }, b: { x: 0, y: 230, w, h: 210 }, h: 440 }, fc = 1 / (2 * Math.PI * s.R * 1e3 * s.C * 1e-9), H = (f) => { const u = f / fc; return s.kind === "low" ? [1 / Math.hypot(1, u), -Math.atan(u)] : [u / Math.hypot(1, u), Math.PI / 2 - Math.atan(u)]; }, pts = Array.from({ length: 281 }, (_, i) => 10 ** (i / 40)), F = waves(p, inner(a), { from: [1, -80], to: [1e7, 5], names: ["Hz", "dB"], log: true, units: ["", ""], ticks: [7, 4] }), G = waves(p, inner(b), { from: [1, -90], to: [1e7, 90], names: ["Hz", "phase in degrees"], log: true, units: ["", ""], ticks: [7, 4] }), f = 10 ** s.lf; F.curve(pts.map((v) => [v, 20 * Math.log10(H(v)[0])]), "blue", 2.6); G.curve(pts.map((v) => [v, (H(v)[1] * 180) / Math.PI]), "green", 2.6); for (const [A, y] of [[F, 20 * Math.log10(H(f)[0])], [G, (H(f)[1] * 180) / Math.PI]]) if (y > -80 || A === G) p.dot(A.X(f), A.Y(y), "red", 5); if (fc > 1 && fc < 1e7) { p.line([[F.X(fc), F.Y(5)], [F.X(fc), F.Y(-80)]], "orange", 1.4, [5, 4]); p.text("f_c", F.X(fc) + 12, F.Y(-72), "orange"); } return high; },
    read(s) { const fc = 1 / (2 * Math.PI * s.R * 1e3 * s.C * 1e-9), f = 10 ** s.lf, u = f / fc, H = s.kind === "low" ? 1 / Math.hypot(1, u) : u / Math.hypot(1, u), a = s.kind === "low" ? -Math.atan(u) : Math.PI / 2 - Math.atan(u); return [`Corner f_c = 1 / (2\u03c0RC) = ${nice(fc, "Hz")}`, `At ${nice(f, "Hz")}: |H| = ${num(H)} = ${num(20 * Math.log10(H))} dB, phase ${num((a * 180) / Math.PI)}\u00b0`]; },
  },
};

const maskOf = (n) => (n ? (0xffffffff << (32 - n)) >>> 0 : 0), dots = (n) => [24, 16, 8, 0].map((k) => (n >>> k) & 255).join(".");
function ipOf(text) { const parts = text.trim().split("."); if (parts.length !== 4 || !parts.every((v) => /^\d{1,3}$/.test(v) && Number(v) < 256)) throw new Error(`"${text}" is not an address: four numbers from 0 to 255.`); return parts.reduce((a, v) => a * 256 + Number(v), 0); }
function pagesOf(text) { const list = text.split(/[\s,]+/).filter(Boolean).slice(0, 24); if (!list.length || !list.every((v) => /^\w{1,3}$/.test(v))) throw new Error("Write the pages with spaces between them, up to 24."); return list; }
const levels = (low, high, n) => { const raw = (high - low) / n, q = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].find((k) => k * q >= raw) * q, out = []; for (let v = Math.ceil(low / s) * s; v <= high; v += s) out.push(Math.abs(v) < s * 1e-6 ? 0 : v); return out; };
function euler(f, s) { const out = [[s.x, s.y]]; let [x, y] = out[0]; while (x + s.step <= 6 + 1e-9 && Math.abs(y) < 1e6) { y += s.step * f(x, y); x += s.step; if (!Number.isFinite(y)) break; out.push([x, y]); } return out; }
/** Constant solutions, if the slope does not depend on x: [[y, stable] ...] */
function still(f) { for (let y = -3.7; y < 4; y += 0.83) if (Math.abs(f(0.3, y) - f(2.9, y)) > 1e-9 || !Number.isFinite(f(0, y))) return []; const g = (y) => f(0, y), out = []; for (let i = 0; i < 1600; i++) { const [a, b] = [-4 + i * 0.005 + 1e-7, -4 + (i + 1) * 0.005 + 1e-7]; if (g(a) * g(b) < 0) { let [l, r] = [a, b]; for (let k = 0; k < 40; k++) { const m = (l + r) / 2; if (g(l) * g(m) <= 0) r = m; else l = m; } const y = Math.round(((l + r) / 2) * 1e6) / 1e6; out.push([y, slope(g, y) < 0]); } } return out; }
export function rlc(s) { const w = 2 * Math.PI * s.f, xl = w * s.L * 1e-3, xc = 1 / (w * s.C * 1e-6), X = xl - xc, Z = Math.hypot(s.R, X); return { xl, xc, X, Z, I: s.V / Z, phi: Math.atan2(X, s.R), f0: 1 / (2 * Math.PI * Math.sqrt(s.L * 1e-3 * s.C * 1e-6)) }; }
export function bjt(s, ib) { const f = (v) => ib * s.beta * 1e-3 * (1 - Math.exp(-v / 0.12)) * (1 + v / 120) - (s.Vcc - v) / s.Rc; let [l, r] = [0, s.Vcc]; for (let k = 0; k < 50; k++) { const m = (l + r) / 2; if (f(m) > 0) r = m; else l = m; } const v = (l + r) / 2; return { v, i: (s.Vcc - v) / s.Rc }; }
const mos = (s, g, v) => { const over = g - s.Vt; return over <= 0 ? 0 : v < over ? s.k * (over * v - (v * v) / 2) : (s.k / 2) * over * over; };
export function point(s, g) { let [l, r] = [0, s.Vdd]; for (let k = 0; k < 50; k++) { const m = (l + r) / 2; if (mos(s, g, m) > (s.Vdd - m) / s.Rd) r = m; else l = m; } const v = (l + r) / 2; return { v, i: (s.Vdd - v) / s.Rd }; }
export function rectified(s) { const peak = s.V * Math.SQRT2, drop = s.kind === "bridge" ? 1.4 : 0.7, C = s.C * 1e-6, dt = 1e-5, out = [], current = []; let v = 0, [low, top, sum, n] = [Infinity, 0, 0, 0]; for (let i = 0; i <= 26000; i++) { const t = i * dt - 0.2, x = Math.sin(100 * Math.PI * t), u = Math.max(0, (s.kind === "bridge" ? Math.abs(x) : x) * peak - drop), fall = C > 0 ? v * (1 - dt / (s.R * C)) : 0, next = Math.max(u, fall), i_ = next > fall && u > 0 ? (C * (next - v)) / dt + next / s.R : 0; v = next; if (t >= 0) { if (i % 10 === 0) { out.push([t, v]); current.push([t, i_]); } if (t < 0.04) { low = Math.min(low, v); top = Math.max(top, v); sum += v; n++; } } } return { out, current, low, top, mean: sum / n }; }

/** An explorer with its sliders. `put(items)` places the picture on the page. */
export function explorer(id, put) {
  const what = EXPLORERS[id], state = Object.fromEntries([...(what.texts || []).map(([k, , v]) => [k, v]), ...(what.choices || []).map(([k, list]) => [k, list[0][0]]), ...what.sliders.map(([k, , , , , v]) => [k, v]), ...Object.entries(what.free || {})]);
  const canvas = h("canvas", { class: "explorer" }), result = h("div", { class: "explorer-result", role: "status" }), controls = h("div", { class: "explorer-controls" }), fields = {}, sliders = {};
  let last = null, asked = 0;
  const show = () => { cancelAnimationFrame(asked); asked = requestAnimationFrame(paint); };
  const paint = () => {
    const w = Math.max(260, Math.floor(element.clientWidth || 600)), k = Math.min(2, Math.max(1.5, devicePixelRatio || 1)), ctx = canvas.getContext("2d"), dark = settings.theme !== "light";
    try {
      // The height depends on the width only; it is known after drawing once
      if (last?.w !== w) last = { w, high: what.draw(new Pen(document.createElement("canvas").getContext("2d"), dark), state, w) };
      if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(last.high * k)) { [canvas.width, canvas.height] = [Math.round(w * k), Math.round(last.high * k)]; Object.assign(canvas.style, { width: `${w}px`, height: `${last.high}px` }); }
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.clearRect(0, 0, w, last.high);
      what.draw(new Pen(ctx, dark), state, w);
      result.replaceChildren(...what.read(state).map((line) => h("p", {}, line.split(/_([A-Za-z0-9]+)/).map((part, i) => (i % 2 ? h("sub", {}, part) : part)))));
      result.classList.remove("wrong");
    } catch (error) { result.replaceChildren(h("p", {}, error.message)); result.classList.add("wrong"); }
  };
  /** The picture as it is now, drawn once more for the page. */
  const picture = () => { const w = 640, pen = new Pen(document.createElement("canvas").getContext("2d"), false, true), high = what.draw(pen, state, w); show(); return pen.item(w, high); };
  const set = (values) => { if (!values) return; Object.assign(state, values); for (const [k, v] of Object.entries(values)) sliders[k]?.(v); show(); };
  for (const [k, label] of what.texts || []) { fields[k] = h("input", { type: "text", value: state[k], autocomplete: "off", autocapitalize: "off", spellcheck: false, "aria-label": label, oninput: (e) => { state[k] = e.target.value; show(); } }); controls.append(h("label", { class: "explorer-text" }, h("span", {}, `${label} =`), fields[k])); }
  if (what.examples) controls.append(h("div", { class: "explorer-examples" }, what.examples.map((e) => button([e].flat().join(",  "), () => { [e].flat().forEach((text, i) => { const [k] = what.texts[i]; state[k] = text; fields[k].value = text; }); show(); }, { class: "chip" }))));
  for (const [k, list] of what.choices || []) { const box = h("div", {}), fill = () => box.replaceChildren(segments(list, state[k], (v) => { state[k] = v; fill(); show(); })); fill(); controls.append(box); }
  for (const [k, label, low, high, step, , unit = ""] of what.sliders) {
    const value = h("output", {}), write = (v) => { value.textContent = `${num(Number(v), 4)}${unit ? ` ${unit}` : ""}`; }, input = h("input", { type: "range", min: low, max: high, step, value: state[k], "aria-label": label, oninput: (e) => { state[k] = Number(e.target.value); write(state[k]); show(); } });
    input.value = state[k];
    sliders[k] = (v) => { input.value = v; write(v); };
    write(state[k]);
    controls.append(h("label", { class: "explorer-slider" }, h("span", {}, label), input, value));
  }
  let from = null, turning = false;
  const spot = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * (last?.w || r.width), ((e.clientY - r.top) / r.height) * (last?.high || r.height)]; };
  if (what.tap) {
    canvas.classList.add("live");
    canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); from = spot(e); turning = Boolean(what.inTurn?.(...from)); set(what.tap(state, ...from)); });
    canvas.addEventListener("pointermove", (e) => { if (!from) return; const now = spot(e); set(what.drag(state, now[0] - from[0], now[1] - from[1], ...now, turning)); from = now; });
    for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => { from = null; turning = false; });
  }
  const element = h("div", { class: "explore" }, h("div", { class: "explorer-frame" }, canvas), result, controls, h("p", { class: "info" }, what.about), h("div", { class: "detail-actions" }, button("Put on the Page", () => { try { put([picture()]); } catch (error) { toast(error.message); } })));
  new ResizeObserver(show).observe(element);
  show();
  return element;
}
