// What figures are drawn with: lines, pins, boxes, curves.
//
// Paths know M, L, H, V, Q, C and Z with absolute numbers, plus "O x y r" for a circle.
// Connections lie on a grid of 12, so that parts and wires meet.

export const line = (...p) => p.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
export const box = (x, y, w, h) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
export const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** Inputs of a gate, spread over its height; `edge(y)` is where the body begins. */
export const pins = (n, h, edge) => range(n, (i) => { const y = n === 1 ? h / 2 : n === 2 ? [12, h - 12][i] : n === 3 ? [12, h / 2, h - 12][i] : [12, 24, 48, 60][i]; return `M0 ${y}H${edge(y)}`; }).join("");
export const AND = (h) => `M24 0H44C70 0 78 ${h * 0.3} 78 ${h / 2}C78 ${h * 0.7} 70 ${h} 44 ${h}H24Z`;
export const OR = (h) => `M20 0H38C58 0 72 ${h * 0.26} 80 ${h / 2}C72 ${h * 0.74} 58 ${h} 38 ${h}H20C33 ${h * 0.68} 33 ${h * 0.32} 20 0Z`;
export const back = (h) => (y) => { const t = y / h; return 20 + 4 * 9.75 * t * (1 - t); };
/** A labelled box with pins: { l, r, t, b } are lists of names for its sides, ">" marks a clock. */
export function block(id, n, w, h, sides, title = "", o = {}) {
  const [x0, y0, x1, y1] = [24, sides.t ? 24 : 0, 24 + w, (sides.t ? 24 : 0) + h], d = [box(x0, y0, w, h)], t = [], step = (list, size, i) => Math.round((size * (i + 1)) / (list.length + 1) / 12) * 12;
  const put = (name, x, y, align) => { if (name && name !== ">") t.push([name.replace(/^>/, ""), x, y, 11, align]); };
  (sides.l || []).forEach((name, i, list) => { const y = y0 + (o.even ? (h * (i + 0.5)) / list.length : step(list, h, i)); d.push(`M0 ${y}H${x0}`); if (name.startsWith(">")) d.push(`M${x0} ${y - 6}L${x0 + 9} ${y}L${x0} ${y + 6}`); put(name, x0 + (name.startsWith(">") ? 13 : 5), y, "left"); });
  (sides.r || []).forEach((name, i, list) => { const y = y0 + (o.even ? (h * (i + 0.5)) / list.length : step(list, h, i)); d.push(`M${x1} ${y}H${x1 + 24}`); put(name, x1 - 5, y, "right"); });
  (sides.t || []).forEach((name, i, list) => { const x = x0 + step(list, w, i); d.push(`M${x} 0V${y0}`); put(name, x, y0 + 9, "center"); });
  (sides.b || []).forEach((name, i, list) => { const x = x0 + step(list, w, i); d.push(`M${x} ${y1}V${y1 + 24}`); put(name, x, y1 - 9, "center"); });
  title.split("\n").forEach((text, i, all) => t.push([text, x0 + w / 2, y0 + (o.at ?? (o.high ? 14 : h / 2)) + (i - (all.length - 1) / 2) * 15, o.size || 13, "center", true]));
  return { id, n, w: w + 48, h: y1 + (sides.b ? 24 : 0), d: d.join(""), t };
}
export function mux(id, n, inputs, select, reverse = false) {
  const h = inputs * 24, w = 48, names = range(inputs, (i) => String(i)), slope = 12, L = reverse ? slope : 0, R = reverse ? 0 : slope;
  const d = [line([24, L], [24 + w, R], [24 + w, h - R], [24, h - L]), "Z"], t = [];
  const many = (x0, x1, x, align) => names.forEach((name, i) => { const y = 12 + i * 24; d.push(`M${x0} ${y}H${x1}`); t.push([name, x, y, 10, align]); });
  if (reverse) { many(24 + w, 48 + w, 20 + w, "right"); d.push(`M0 ${h / 2}H24`); } else { many(0, 24, 29, "left"); d.push(`M${24 + w} ${h / 2}H${48 + w}`); }
  d.push(`M48 ${h - slope / 2}V${h + 24}`);
  t.push([select, 54, h + 16, 10, "left"]);
  return { id, n, w: w + 48, h: h + 24, d: d.join(""), t };
}
export const table = (id, n, columns, rows, cw, ch, texts = []) => ({ id, n, w: columns * cw, h: rows * ch, flat: true, d: box(0, 0, columns * cw, rows * ch) + range(rows - 1, (i) => `M0 ${(i + 1) * ch}H${columns * cw}`).join("") + range(columns - 1, (i) => `M${(i + 1) * cw} 0V${rows * ch}`).join(""), t: texts });
export const wave = (n, half, high, low, x = 0) => { let d = `M${x} ${low}`; for (let i = 0; i < n; i++) d += `V${i % 2 ? low : high}H${x + (i + 1) * half}`; return d; };
export const zig = (x, y, n = 6, s = 6, a = 8) => { let d = `M${x} ${y}L${x + s / 2} ${y - a}`; for (let i = 1; i < n; i++) d += `L${x + s / 2 + i * s} ${y + (i % 2 ? a : -a)}`; return `${d}L${x + n * s} ${y}`; };
export const coil = (x, y, n = 4, r = 6) => { let d = `M${x} ${y}`; for (let i = 0; i < n; i++) { const a = x + i * 2 * r, b = a + 2 * r; d += `C${a} ${y - r * 1.5} ${b} ${y - r * 1.5} ${b} ${y}`; } return d; };
export const lead = (w, y, a, b) => `M0 ${y}H${a}M${b} ${y}H${w}`;
export const arrow = (ax, ay, bx, by, s = 6) => { const a = Math.atan2(by - ay, bx - ax), p = (k) => `L${(bx - s * Math.cos(a + k)).toFixed(1)} ${(by - s * Math.sin(a + k)).toFixed(1)}`; return `M${ax} ${ay}L${bx} ${by}M${bx} ${by}${p(0.5)}M${bx} ${by}${p(-0.5)}`; };
export const two = (id, n, d, o = {}) => ({ id, n, w: 72, h: o.h || 24, d, ...o });
export const round = (id, n, inside, o = {}) => ({ id, n, w: 48, h: 96, d: `O24 48 20M24 0V28M24 68V96${inside}`, ...o });
export const diamond = (id, n, inside, o = {}) => ({ id, n, w: 48, h: 96, d: `M24 24L46 48L24 72L2 48ZM24 0V24M24 72V96${inside}`, ...o });
export const PLUS = "M24 34V42M20 38H28M20 60H28", bar = (y = 12) => `M46 ${y - 9}V${y + 9}`, diode = (y = 12) => `M26 ${y - 9}L46 ${y}L26 ${y + 9}Z${lead(72, y, 26, 46)}`;
export const FET = "M0 36H20M20 22V50M26 20V28M26 32V40M26 44V52M26 24H48V0M26 48H48V72M26 36L48 36L48 48";
/** Instruction formats: [[name, bits], ...], the highest bit on the left. */
export function bits(id, n, fields, unit = 15) {
  const total = fields.reduce((sum, [, b]) => sum + b, 0), t = [], d = [box(0, 16, total * unit, 30)];
  let at = 0;
  for (const [name, b] of fields) {
    const x = at * unit, w = b * unit, high = total - at - 1, low = high - b + 1;
    if (at) d.push(`M${x} 16V46`);
    t.push([name, x + w / 2, 31, name.length * 6.4 > w ? 8.5 : 12, "center", true], [String(high), x + (b > 1 ? 3 : w / 2), 8, 9, b > 1 ? "left" : "center"], [`${b} bit`, x + w / 2, 55, 9, "center"]);
    if (b > 1) t.push([String(low), x + w - 3, 8, 9, "right"]);
    at += b;
  }
  return { id, n, w: total * unit, h: 62, flat: true, d: d.join(""), t };
}
export const alu = (id, n, w, h, pin, texts) => ({ id, n, w: w + 48, h: h + (texts.op ? 24 : 0), d: `M24 0L${24 + w} ${h * 0.24}V${h * 0.76}L24 ${h}V${h * 0.62}L${24 + w * 0.22} ${h / 2}L24 ${h * 0.38}ZM0 ${pin}H24M0 ${h - pin}H24M${24 + w} ${h / 2}H${48 + w}${texts.op ? `M${24 + w / 2} ${h * 0.88}V${h + 24}` : ""}`, t: [[texts.name, 24 + w * 0.6, h / 2, 13, "center", true], ...(texts.op ? [["op", 30 + w / 2, h + 16, 10, "left"]] : [])] });
export const oval = (id, n, text, w = 72, h = 96) => ({ id, n, w: w + 48, h, d: `M24 ${h / 2}C24 ${-h * 0.17} ${24 + w} ${-h * 0.17} ${24 + w} ${h / 2}C${24 + w} ${h * 1.17} 24 ${h * 1.17} 24 ${h / 2}M0 ${h / 2}H24M${24 + w} ${h / 2}H${48 + w}`, t: text.split("\n").map((line_, i, all) => [line_, 24 + w / 2, h / 2 + (i - (all.length - 1) / 2) * 15, 12, "center", true]) });
export const axes = (id, n, w, h, x, y, names, more = "") => ({ id, n, w, h, d: arrow(0, y, w, y, 8) + arrow(x, h, x, 0, 8) + more, t: [[names[0], w - 4, y + 12, 13, "right"], [names[1], x + 8, 8, 13, "left"]] });
export const logs = (x0, y0, w, h, decades) => range(decades, (d) => range(9, (i) => { const x = x0 + (w * (d + Math.log10(i + 1))) / decades; return `M${x.toFixed(1)} ${y0}V${y0 + h}`; }).join("")).join("");

// For graphs and drawings ---------------------------------------------------------------------------

const r1 = (v) => Math.round(v * 10) / 10;
export const poly = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${r1(x)} ${r1(y)}`).join("");
/** The curve of f from a to b, drawn at x(t), y(t). */
export const curve = (f, a, b, n = 40) => poly(range(n + 1, (i) => f(a + ((b - a) * i) / n)));
export const dash = (x1, y1, x2, y2, long = 5) => { const all = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.round(all / (2 * long))); return range(n, (i) => { const a = (2 * i) / (2 * n - 1), b = (2 * i + 1) / (2 * n - 1); return `M${r1(x1 + (x2 - x1) * a)} ${r1(y1 + (y2 - y1) * a)}L${r1(x1 + (x2 - x1) * b)} ${r1(y1 + (y2 - y1) * b)}`; }).join(""); };
export const dashed = (f, a, b, n = 24) => range(n, (i) => poly(range(4, (k) => f(a + ((b - a) * (i + (k / 3) * 0.55)) / n)))).join("");
export const ellipse = (cx, cy, rx, ry, a = 0, b = 360, n = 36) => curve((t) => [cx + rx * Math.cos((t * Math.PI) / 180), cy - ry * Math.sin((t * Math.PI) / 180)], a, b, n);
/** An arrow head at the end of a path that comes from (ax, ay). */
export const head = (ax, ay, bx, by, s = 6) => { const a = Math.atan2(by - ay, bx - ax); return [0.45, -0.45].map((k) => `M${r1(bx)} ${r1(by)}L${r1(bx - s * Math.cos(a + k))} ${r1(by - s * Math.sin(a + k))}`).join(""); };
export const cross = (x, y, r = 4) => `M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}`;
export const text = (words, x, y, size = 12, align = "center", bold = false) => [words, x, y, size, align, bold];
export const figureOf = (id, n, w, h, d, t = [], o = {}) => ({ id, n, w, h, d, t, flat: true, ...o });

/** Axes with curves: `x` and `y` are where the axes cross, `more` is drawn as well. */
export const graph = (id, n, w, h, x, y, [across, up], more, t = [], o = {}) => figureOf(id, n, w, h, arrow(0, y, w, y, 7) + arrow(x, h, x, 0, 7) + more, [text(across, w - 3, y + 11, 12, "right"), text(up, x + 7, 8, 12, "left"), ...t], o);

/** How a point in space is seen: x comes towards the reader, y goes to the right, z up. */
export const seen = (cx, cy, s, turn = 32, lift = 24) => {
  const [a, e] = [(turn * Math.PI) / 180, (lift * Math.PI) / 180];
  return ([x, y, z]) => [cx + s * (-x * Math.sin(a) + y * Math.cos(a)), cy - s * (-x * Math.cos(a) * Math.sin(e) - y * Math.sin(a) * Math.sin(e) + z * Math.cos(e))];
};
export const track = (at, f, a, b, n = 36) => curve((t) => at(f(t)), a, b, n);
export const space = (at, x, y, z, low = 0) => [[[-low * x, 0, 0], [x, 0, 0]], [[0, -low * y, 0], [0, y, 0]], [[0, 0, -low * z], [0, 0, z]]].map(([p, q]) => { const [a, b] = [at(p), at(q)]; return arrow(r1(a[0]), r1(a[1]), r1(b[0]), r1(b[1]), 6); }).join("");
export const spaceNames = (at, x, y, z) => { const [a, b, c] = [at([x, 0, 0]), at([0, y, 0]), at([0, 0, z])]; return [text("x", a[0] - 7, a[1] + 5), text("y", b[0] + 6, b[1] + 6), text("z", c[0] + 9, c[1] + 3)]; };
