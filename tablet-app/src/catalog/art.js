// What the illustrations are drawn with: several colors, shaded areas, circuit symbols and formulas.
//
//   art("id", "Name", 360, 200, (a) => { a.line([[0, 0], [10, 10]], "blue"); a.tex("E = mc^2", 80, 20); })
//
// Colors are names from COLORS; without one, a line has the color of the ink. The build turns the
// formulas into outlines (see withFormulas), so nothing has to be typeset on the tablet.

export const COLORS = { blue: "#1e66f5", orange: "#f77f00", green: "#2e9e44", red: "#d62828", violet: "#7c3aed", teal: "#0e9f9a", soft: "#7d8794", brown: "#8b5e34" };
const r = (v) => Math.round(v * 10) / 10, at = (list) => list.map(([x, y], i) => `${i ? "L" : "M"}${r(x)} ${r(y)}`).join("");
const color = (c) => (c ? COLORS[c] || c : null);

export class Art {
  constructor() { this.lines = new Map(); this.fills = []; this.t = []; this.formulas = []; }

  path(d, c, w = 1.6) { const key = `${c || ""}|${w}`; this.lines.set(key, (this.lines.get(key) || "") + d); return this; }
  line(points, c, w) { return this.path(at(points), c, w); }
  dash(points, c, w, on = 5, off = 4) {
    let d = "", drawn = true, left = on, [px, py] = points[0];
    d = `M${r(px)} ${r(py)}`;
    for (const [x, y] of points.slice(1)) { let far = Math.hypot(x - px, y - py); const ux = (x - px) / (far || 1), uy = (y - py) / (far || 1); while (far > left) { px += ux * left; py += uy * left; far -= left; d += `${drawn ? "L" : "M"}${r(px)} ${r(py)}`; drawn = !drawn; left = drawn ? on : off; } left -= far; [px, py] = [x, y]; if (drawn) d += `L${r(x)} ${r(y)}`; }
    return this.path(d, c, w);
  }
  curve(f, a, b, c, w = 2, n = 60) { return this.line(Array.from({ length: n + 1 }, (_, i) => f(a + ((b - a) * i) / n)), c, w); }
  head(ax, ay, bx, by, c, w = 1.6, s = 7) { const g = Math.atan2(by - ay, bx - ax); return this.line([-0.42, 0, 0.42].map((k) => (k ? [bx - s * Math.cos(g + k), by - s * Math.sin(g + k)] : [bx, by])), c, w); }
  arrow(ax, ay, bx, by, c, w = 1.8, s = 7) { return this.line([[ax, ay], [bx, by]], c, w).head(ax, ay, bx, by, c, w, s); }
  both(ax, ay, bx, by, c, w = 1.4, s = 6) { return this.arrow(ax, ay, bx, by, c, w, s).head(bx, by, ax, ay, c, w, s); }
  /** An arrow that bends: from, a point it is drawn towards, to. */
  bend(a, m, b, c, w = 1.6, s = 7) { return this.path(`M${r(a[0])} ${r(a[1])}Q${r(m[0])} ${r(m[1])} ${r(b[0])} ${r(b[1])}`, c, w).head(m[0], m[1], b[0], b[1], c, w, s); }
  /** Part of a circle in degrees, counterclockwise, with a head if wanted. */
  arc(x, y, rad, from, to, c, w = 1.6, tip = false) { const p = (g) => [x + rad * Math.cos((g * Math.PI) / 180), y - rad * Math.sin((g * Math.PI) / 180)]; this.curve(p, from, to, c, w, 30); if (tip) { const e = p(to), b = p(to - Math.sign(to - from) * Math.min(12, 260 / rad)); this.head(b[0], b[1], e[0], e[1], c, w, 6); } return this; }

  /** A shaded area: a path or points. */
  fill(d, c, strength = 0.18) { this.fills.push([color(c), 1, typeof d === "string" ? d : `${at(d)}Z`, true, strength]); return this; }
  box(x, y, w, h, c, { fill = 0, line = true, lw = 1.6 } = {}) { const d = `M${r(x)} ${r(y)}H${r(x + w)}V${r(y + h)}H${r(x)}Z`; if (fill) this.fill(d, c || "soft", fill); return line ? this.path(d, c, lw) : this; }
  circle(x, y, rad, c, { fill = 0, line = true, lw = 1.6 } = {}) { const d = `O${r(x)} ${r(y)} ${r(rad)}`; if (fill) this.fill(d, c || "soft", fill); return line ? this.path(d, c, lw) : this; }
  dot(x, y, c, rad = 2.6) { return this.fill(`O${r(x)} ${r(y)} ${rad}`, c, 1); }
  /** A box with a name in it; a name of several lines has the first one bold. */
  name(words, x, y, w, h, c, { fill = 0.14, size = 11.5, bold = true } = {}) { this.box(x, y, w, h, c, { fill }); const l = words.split("\n"); l.forEach((s, i) => this.text(s, x + w / 2, y + h / 2 + (i - (l.length - 1) / 2) * (size + 2.5), null, { size: i ? size - 1 : size, bold: bold && !i })); return this; }

  text(words, x, y, c, { size = 11.5, align = "center", bold = false, mono = false } = {}) { this.t.push([words, r(x), r(y), size, align, bold, ...(mono ? [color(c), true] : c ? [color(c)] : [])]); return this; }
  /** Code: letters of equal width, from the left unless said otherwise. */
  code(words, x, y, c, { size = 11, align = "left", bold = false } = {}) { return this.text(words, x, y, c, { size, align, bold, mono: true }); }
  left(words, x, y, c, size = 11) { return this.text(words, x, y, c, { size, align: "left" }); }
  right(words, x, y, c, size = 11) { return this.text(words, x, y, c, { size, align: "right" }); }
  /** A formula with its middle (or left or right end) at the place. */
  tex(tex, x, y, c, { size = 13, align = "center" } = {}) { this.formulas.push([tex, r(x), r(y), size, align, color(c)]); return this; }

  axes(x, y, w, h, across, up, { low = 0, c } = {}) { this.arrow(x, y, x + w, y, c || "soft", 1.4, 6).arrow(x, y + low, x, y - h, c || "soft", 1.4, 6); if (across) this.tex(across, x + w - 2, y + 11, null, { size: 11.5, align: "right" }); if (up) this.tex(up, x + 6, y - h + 2, null, { size: 11.5, align: "left" }); return this; }

  // Parts of circuits, along a line from (x, y) to the right or down --------------------------------------
  part(kind, x, y, long, { down = false, c, name = "", side = 1, tex = true, size = 12 } = {}) {
    const m = long / 2, p = (u, v) => (down ? [x + v, y + u] : [x + u, y + v]), l = (...list) => this.line(list.map(([u, v]) => p(u, v)), c, 1.6);
    if (kind === "R") { l([0, 0], [m - 14, 0], ...Array.from({ length: 6 }, (_, i) => [m - 14 + 2.33 + i * 4.67, i % 2 ? 6 : -6]), [m + 14, 0], [long, 0]); }
    else if (kind === "Z") { l([0, 0], [m - 15, 0]); l([m + 15, 0], [long, 0]); l([m - 15, -6], [m + 15, -6], [m + 15, 6], [m - 15, 6], [m - 15, -6]); }
    else if (kind === "C") { l([0, 0], [m - 3, 0]); l([m + 3, 0], [long, 0]); l([m - 3, -10], [m - 3, 10]); l([m + 3, -10], [m + 3, 10]); }
    else if (kind === "L") { l([0, 0], [m - 16, 0]); l([m + 16, 0], [long, 0]); for (let i = 0; i < 4; i++) this.curve((g) => p(m - 12 + i * 8 - 4 * Math.cos(g), -6 * Math.sin(g)), 0, Math.PI, c, 1.6, 10); }
    else if (kind === "D") { l([0, 0], [m - 7, 0]); l([m + 7, 0], [long, 0]); l([m - 7, -7], [m - 7, 7], [m + 7, 0], [m - 7, -7]); l([m + 7, -7], [m + 7, 7]); }
    else if (kind === "DZ") { l([0, 0], [m - 7, 0]); l([m + 7, 0], [long, 0]); l([m - 7, -7], [m - 7, 7], [m + 7, 0], [m - 7, -7]); l([m + 4, -9], [m + 7, -7], [m + 7, 7], [m + 10, 9]); }
    else if (kind === "V" || kind === "I" || kind === "AC") {
      l([0, 0], [m - 12, 0]); l([m + 12, 0], [long, 0]);
      const [cx, cy] = p(m, 0); this.circle(cx, cy, 12, c);
      if (kind === "V") { const [ax, ay] = p(m - 6, 0), [bx, by] = p(m + 6, 0); this.text("+", ax, ay, c, { size: 11 }).text("\u2212", bx, by, c, { size: 11 }); }
      else if (kind === "I") { const [ax, ay] = p(m + 7, 0), [bx, by] = p(m - 7, 0); this.arrow(ax, ay, bx, by, c, 1.6, 5); }
      else this.curve((g) => [cx - 7 + g * 14, cy - 4 * Math.sin(g * 2 * Math.PI)], 0, 1, c, 1.6, 16);
    } else if (kind === "W") l([0, 0], [long, 0]);
    if (name) { const [nx, ny] = p(m, side * (kind === "V" || kind === "I" || kind === "AC" ? 22 : 16)); const o = { size, align: down ? (side > 0 ? "right" : "left") : "center" }; const X = down ? x - side * (kind === "V" || kind === "I" || kind === "AC" ? 17 : 11) : nx, Y = down ? y + m : y - side * (kind === "V" || kind === "I" || kind === "AC" ? 22 : 16); if (tex) this.tex(name, X, Y, c, o); else this.text(name, X, Y, c, o); void ny; }
    return this;
  }
  ground(x, y, c) { return this.line([[x, y], [x, y + 6]], c).line([[x - 9, y + 6], [x + 9, y + 6]], c).line([[x - 5.5, y + 10], [x + 5.5, y + 10]], c).line([[x - 2, y + 14], [x + 2, y + 14]], c); }
  node(x, y, c) { return this.dot(x, y, c, 2.6); }
  open(x, y, c) { return this.circle(x, y, 2.8, c); }
  /** npn transistor: the base comes from the left at (x, y); collector up, emitter down at x + 26. */
  npn(x, y, c, { pnp = false } = {}) { this.circle(x + 18, y, 17, c).line([[x, y], [x + 12, y]], c).line([[x + 12, y - 9], [x + 12, y + 9]], c, 2.4).line([[x + 12, y - 4], [x + 26, y - 13], [x + 26, y - 26]], c).line([[x + 12, y + 4], [x + 26, y + 13], [x + 26, y + 26]], c); return pnp ? this.head(x + 26, y - 13, x + 15, y - 6, c, 1.6, 6) : this.head(x + 12, y + 4, x + 24, y + 11.7, c, 1.6, 6); }
  /** n-channel MOSFET: the gate comes from the left at (x, y); drain up, source down at x + 26. */
  nmos(x, y, c, { p = false } = {}) { this.line([[x, y], [x + (p ? 4 : 10), y]], c).line([[x + 10, y - 10], [x + 10, y + 10]], c, 2).line([[x + 14, y - 12], [x + 14, y + 12]], c, 2).line([[x + 14, y - 8], [x + 26, y - 8], [x + 26, y - 26]], c).line([[x + 14, y + 8], [x + 26, y + 8], [x + 26, y + 26]], c); if (p) return this.circle(x + 7, y, 2.8, c); return this.head(x + 14, y + 8, x + 25, y + 8, c, 1.6, 5); }
  /** Operational amplifier: inputs at (x, y - 12) for minus and (x, y + 12) for plus, output at x + 54. */
  opamp(x, y, c, { flip = false } = {}) { const s = flip ? -1 : 1; return this.line([[x + 6, y - 25], [x + 48, y], [x + 6, y + 25], [x + 6, y - 25]], c).line([[x, y - 12], [x + 6, y - 12]], c).line([[x, y + 12], [x + 6, y + 12]], c).line([[x + 48, y], [x + 54, y]], c).text("\u2212", x + 13, y - 12 * s, c, { size: 12 }).text("+", x + 13, y + 12 * s, c, { size: 12 }); }
  /** Field into the page (crosses) or out of it (dots). */
  field(x, y, nx, ny, step, c, into = true) { for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const [u, v] = [x + i * step, y + j * step]; if (into) this.line([[u - 3, v - 3], [u + 3, v + 3]], c, 1.2).line([[u + 3, v - 3], [u - 3, v + 3]], c, 1.2); else this.dot(u, v, c, 1.7); } return this; }

  done() {
    const parts = [...this.fills, ...[...this.lines].map(([key, d]) => { const [c, w] = key.split("|"); return [color(c), Number(w), d]; })];
    return { d: parts.filter((p) => !p[3]).map((p) => p[2]).join(""), parts, t: this.t.filter(([s]) => s), formulas: this.formulas };
  }
}

export function art(id, n, w, h, draw) {
  const a = new Art();
  draw(a);
  return { id, n, w, h, flat: true, line: true, art: true, ...a.done() };
}

/** The same picture with all letters in the color of the ink: only lines and areas keep their colors. */
export const plain = (f) => ({ ...f, t: f.t.map(([s, x, y, size, align, bold, , mono]) => (mono ? [s, x, y, size, align, bold, null, true] : [s, x, y, size, align, bold])), formulas: f.formulas.map(([tex, x, y, size, align]) => [tex, x, y, size, align, null]) });

/** Puts the outlines of the formulas into the figures. */
export function withFormulas(figures, typeset) {
  return figures.map(({ formulas = [], ...f }) => {
    const by = new Map();
    for (const [tex, x, y, size, align, c] of formulas) {
      const o = typeset(tex), k = size / 16, [dx, dy] = [x - o.w * k * { left: 0, center: 0.5, right: 1 }[align], y - (o.h * k) / 2];
      if (o.words.length) throw new Error(`${f.id}: ${tex} has letters without an outline: ${JSON.stringify(o.words)}`);
      const d = o.d.replace(/([MLQCZ])([^MLQCZ]*)/g, (_, cmd, rest) => { const v = (rest.match(/-?[\d.]+/g) || []).map(Number); return cmd + v.map((n, i) => Math.round((n * k + (i % 2 ? dy : dx)) * 10) / 10).join(" "); });
      by.set(c, (by.get(c) || "") + d);
    }
    return { ...f, parts: [...f.parts, ...[...by].map(([c, d]) => [c, 1, d, true])] };
  });
}
