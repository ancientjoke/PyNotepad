// Ink: how strokes are stored, shaped, hit, erased and recognised as shapes.
//
// A stroke keeps its points in one flat array [x, y, pressure, x, y, pressure, ...]
// in page units (1 unit = 1 PDF point). Items are never changed in place: every
// edit makes a new object, so undo only has to remember lists of items.

import { commands, GRID, placeIn, shapeOf, traceFigure } from "./figures.js";
import { clamp, distance, insidePolygon, segmentDistance, simplify, uid } from "./geometry.js";

const STEP = 3;
const cache = new WeakMap(); // item -> { path, bounds }

export const PENS = { ball: "Ballpoint", fountain: "Fountain pen", brush: "Brush", pencil: "Pencil", liner: "Fineliner", quill: "Calligraphy", dash: "Dashed" };
/** How much of what is below a pen line can be seen through it. */
export const opacityOf = (item) => (item.k === "pencil" ? 0.72 : 1) * (item.o ?? 1);

export const round = (value) => Math.round(value * 100) / 100;
export const pointCount = (item) => item.pts.length / STEP;
export const isStroke = (item) => item.t === "pen" || item.t === "marker" || item.t === "tape";

export function pointsOf(item) {
  const points = [];
  for (let i = 0; i < item.pts.length; i += STEP) points.push([item.pts[i], item.pts[i + 1]]);
  return points;
}

/**
 * Half the width of the line at a point. How much pressure matters depends on the pen; the
 * flat nib of the calligraphy pen also makes it depend on the direction (dx, dy).
 */
export function radiusAt(width, pressure, kind = "fountain", dx = 1, dy = 0) {
  const factor = kind === "liner" ? 1
    : kind === "quill" ? (0.24 + 1.06 * Math.abs(dx + dy) * Math.SQRT1_2) * (0.8 + 0.4 * pressure) : kind === "ball" ? 0.82 + 0.36 * pressure
    : kind === "pencil" ? 0.7 + 0.5 * pressure
      : kind === "brush" ? 0.12 + 2.3 * Math.pow(pressure, 1.4)
        : 0.35 + 1.15 * Math.pow(pressure, 0.8);
  return Math.max(0.15, (width / 2) * factor);
}

/** Points in the compact form in which they are kept and saved. */
export const packed = (pts) => (pts instanceof Float32Array ? pts : Float32Array.from(pts));

/**
 * How calm a line gets: [Hz at rest, extra Hz for each unit per second]. Below this
 * frequency movements are meant, above it they are the jitter of hand and digitizer.
 */
export const CALM = { off: [1e9, 0], light: [3, 0.3], normal: [2, 0.15], strong: [1.2, 0.07] };

/** Collects raw pen samples and turns them into calm points. */
export class StrokeBuilder {
  constructor(kind, color, width, options = {}, calm = "normal") {
    this.item = { id: uid(), t: kind, c: color, w: width, pts: [], ...options };
    this.spacing = 0.35;
    [this.rest, this.gain] = CALM[calm] || CALM.normal;
    this.state = null; // where the filter is: x, y, speed, pressure, time
  }

  /**
   * A low-pass filter that opens up with speed (the "1 euro filter"): slow, careful
   * lines are calmed a lot, quick ones follow the pen at once.
   */
  add(x, y, pressure = 0.5, time = (this.state?.time ?? 0) + 8) {
    const { state, item: { pts } } = this;
    this.raw = [x, y];
    if (!state) {
      this.state = { x, y, vx: 0, vy: 0, pressure, time };
      pts.push(x, y, pressure);
      return true;
    }
    const dt = clamp((time - state.time) / 1000, 0.001, 0.05), part = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    const steady = part(6); // the speed itself is noisy as well
    state.vx += ((x - state.x) / dt - state.vx) * steady;
    state.vy += ((y - state.y) / dt - state.vy) * steady;
    const follow = part(this.rest + this.gain * Math.hypot(state.vx, state.vy));
    state.x += (x - state.x) * follow;
    state.y += (y - state.y) * follow;
    state.pressure += (pressure - state.pressure) * part(11);
    state.time = time;
    const i = pts.length - STEP;
    if (distance(pts[i], pts[i + 1], state.x, state.y) < this.spacing) return false;
    pts.push(state.x, state.y, state.pressure);
    return true;
  }

  /** The line as it is now, reaching right to the pen and a little ahead. */
  now(ahead = []) {
    const { pts } = this.item, end = this.state?.pressure ?? 0.5;
    const tail = [this.raw, ...ahead].filter((p) => p).flatMap(([x, y]) => [x, y, end]);
    return { ...this.item, pts: pts.length > STEP || ahead.length ? [...pts, ...tail] : pts.slice() };
  }

  finish(x, y, pressure) {
    const { pts } = this.item;
    if (!pts.length && x !== undefined) pts.push(x, y, pressure ?? 0.5);
    else if (this.raw || x !== undefined) {
      const [ex, ey] = x === undefined ? this.raw : [x, y], i = pts.length - STEP;
      if (distance(pts[i], pts[i + 1], ex, ey) > 0.05) pts.push(ex, ey, this.state?.pressure ?? pts[i + 2]);
    }
    // A new object: path and bounds are remembered per item, and this one still grew
    return { ...this.item, pts: packed(pts) };
  }
}

const OFF = 0.1; // how far a drawn line may be from the curve through its points

/**
 * More points where a line turns between two samples: a curve through all of them. Without
 * it, quick loops would be cut short and corners would lose their tips.
 */
export function dense(pts) {
  const n = pts.length / STEP;
  if (n < 3) return pts;
  const out = [pts[0], pts[1], pts[2]], x = (i) => pts[i * STEP], y = (i) => pts[i * STEP + 1], bend = (i) => (i > 0 && i < n - 1 ? Math.hypot(x(i - 1) - 2 * x(i) + x(i + 1), y(i - 1) - 2 * y(i) + y(i + 1)) / 8 : 0);
  for (let i = 0; i < n - 1; i++) {
    const count = Math.min(10, Math.ceil(Math.sqrt(Math.max(bend(i), bend(i + 1)) / OFF)));
    if (count > 1) {
      // Centripetal Catmull-Rom spline: it passes the points and never makes loops of its own
      const [ax, ay, dx, dy] = [x(i), y(i), x(i + 1), y(i + 1)], d2 = Math.hypot(dx - ax, dy - ay), d1 = i ? Math.hypot(ax - x(i - 1), ay - y(i - 1)) : 0, d3 = i < n - 2 ? Math.hypot(x(i + 2) - dx, y(i + 2) - dy) : 0;
      let [bx, by, cx, cy] = [ax, ay, dx, dy];
      if (d1 > 0) { const m = 2 * d1 + 3 * Math.sqrt(d1 * d2) + d2, k = 3 * Math.sqrt(d1) * (Math.sqrt(d1) + Math.sqrt(d2)); bx = (d1 * dx - d2 * x(i - 1) + m * ax) / k; by = (d1 * dy - d2 * y(i - 1) + m * ay) / k; }
      if (d3 > 0) { const m = 2 * d3 + 3 * Math.sqrt(d3 * d2) + d2, k = 3 * Math.sqrt(d3) * (Math.sqrt(d3) + Math.sqrt(d2)); cx = (d3 * ax - d2 * x(i + 2) + m * dx) / k; cy = (d3 * ay - d2 * y(i + 2) + m * dy) / k; }
      const p = pts[i * STEP + 2], q = pts[i * STEP + 5];
      for (let k = 1; k < count; k++) {
        const t = k / count, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
        out.push(a * ax + b * bx + c * cx + d * dx, a * ay + b * by + c * cy + d * dy, p + (q - p) * t);
      }
    }
    out.push(x(i + 1), y(i + 1), pts[i * STEP + 5]);
  }
  return out;
}

/** The pieces of a dashed line, each as points of its own. */
export function dashes(samples, width) {
  const pts = dense(samples), on = 4 * width, off = 3 * width, pieces = [];
  let piece = pts.length ? [pts[0], pts[1], pts[2]] : null, left = on, drawing = true;
  for (let i = STEP; i < pts.length; i += STEP) {
    let [ax, ay, ap] = [pts[i - 3], pts[i - 2], pts[i - 1]], length = Math.hypot(pts[i] - ax, pts[i + 1] - ay);
    while (length > left) {
      const t = left / length;
      ax += (pts[i] - ax) * t;
      ay += (pts[i + 1] - ay) * t;
      ap += (pts[i + 2] - ap) * t;
      length -= left;
      if (drawing) { piece.push(ax, ay, ap); pieces.push(piece); piece = null; } else piece = [ax, ay, ap];
      drawing = !drawing;
      left = drawing ? on : off;
    }
    left -= length;
    if (drawing) piece.push(pts[i], pts[i + 1], pts[i + 2]);
  }
  if (drawing && piece) pieces.push(piece);
  return pieces;
}

/**
 * Outline of a pen stroke as a closed path that can be filled. `path` is anything
 * with the drawing methods of a canvas, so the PDF export uses the same shape.
 */
export function penPath(samples, width, path = new Path2D(), kind = undefined) {
  if (kind === "dash") {
    for (const piece of dashes(samples, width)) penPath(piece, width, path, "liner");
    return path;
  }
  const pts = dense(samples), n = pts.length / STEP;
  if (n === 0) return path;
  const x = (i) => pts[i * STEP], y = (i) => pts[i * STEP + 1];
  if (n === 1) {
    path.arc(x(0), y(0), radiusAt(width, pts[2], kind), 0, Math.PI * 2);
    return path;
  }
  const left = [], right = [], radii = [], r = (i) => radii[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let dx = x(b) - x(a), dy = y(b) - y(a);
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;
    const radius = radiusAt(width, pts[i * STEP + 2], kind, dx, dy);
    radii.push(radius);
    left.push([x(i) + dy * radius, y(i) - dx * radius]);
    right.push([x(i) - dy * radius, y(i) + dx * radius]);
    if (i > 0 && i < n - 1) {
      // At sharp turns the two sides cross; a round joint covers the gap
      const ux = x(i) - x(i - 1), uy = y(i) - y(i - 1), vx = x(i + 1) - x(i), vy = y(i + 1) - y(i);
      if (ux * vx + uy * vy < 0.5 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) {
        path.moveTo(x(i) + radius, y(i));
        path.arc(x(i), y(i), radius, 0, Math.PI * 2);
      }
    }
  }
  const curve = (side) => {
    for (let i = 1; i < side.length - 1; i++) {
      path.quadraticCurveTo(side[i][0], side[i][1], (side[i][0] + side[i + 1][0]) / 2, (side[i][1] + side[i + 1][1]) / 2);
    }
    const end = side[side.length - 1];
    path.lineTo(end[0], end[1]);
  };
  path.moveTo(left[0][0], left[0][1]);
  curve(left);
  const endAngle = Math.atan2(left[n - 1][1] - y(n - 1), left[n - 1][0] - x(n - 1));
  path.arc(x(n - 1), y(n - 1), r(n - 1), endAngle, endAngle + Math.PI);
  curve(right.reverse());
  const startAngle = Math.atan2(right[n - 1][1] - y(0), right[n - 1][0] - x(0));
  path.arc(x(0), y(0), r(0), startAngle, startAngle + Math.PI);
  path.closePath();
  return path;
}

/** Center line, for markers, which have the same width everywhere. */
export function centerPath(pts, path = new Path2D()) {
  const n = pts.length / STEP;
  if (!n) return path;
  path.moveTo(pts[0], pts[1]);
  for (let i = 1; i < n - 1; i++) {
    const x = pts[i * STEP], y = pts[i * STEP + 1];
    path.quadraticCurveTo(x, y, (x + pts[(i + 1) * STEP]) / 2, (y + pts[(i + 1) * STEP + 1]) / 2);
  }
  path.lineTo(pts[(n - 1) * STEP] + (n === 1 ? 0.01 : 0), pts[(n - 1) * STEP + 1]);
  return path;
}

/**
 * The pen trembles when it touches down and lifts off. A wide marker with straight ends
 * would show that as hooks, so its ends follow the direction of the stroke.
 */
export function steadyEnds(pts, width) {
  const n = pts.length / STEP, reach = width * 0.4, far = (i, k) => distance(pts[i * STEP], pts[i * STEP + 1], pts[k * STEP], pts[k * STEP + 1]) >= reach;
  let first = 1, last = n - 2;
  while (first < n && !far(first, 0)) first++;
  while (last > 0 && !far(last, n - 1)) last--;
  if (first > last || (first === 1 && last === n - 2)) return pts;
  return [...pts.slice(0, STEP), ...pts.slice(first * STEP, (last + 1) * STEP), ...pts.slice(-STEP)];
}

function shapePath(item, path = new Path2D()) {
  const { x, y, w, h } = item;
  if (item.s === "ellipse") {
    path.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
  } else if (item.s === "rect") {
    path.rect(x, y, w, h);
  } else if (item.s === "table") {
    path.rect(x, y, w, h);
    for (const [ax, ay, bx, by] of tableLines(item)) { path.moveTo(ax, ay); path.lineTo(bx, by); }
  } else if (item.s === "axes") {
    for (const [[ax, ay], [bx, by]] of axesOf(item)) arrow(path, ax, ay, bx, by, item.w0);
  } else if (item.s === "wire") {
    item.poly.forEach(([px, py], i) => (i ? path.lineTo(px, py) : path.moveTo(px, py)));
    if (item.a) {
      // An arrow at the end, for diagrams
      const [[ax, ay], [bx, by]] = item.poly.slice(-2), long = Math.hypot(bx - ax, by - ay) || 1, [ux, uy] = [(bx - ax) / long, (by - ay) / long], size = Math.min(9, long * 0.8);
      for (const side of [1, -1]) { path.moveTo(bx, by); path.lineTo(bx - ux * size - uy * side * size * 0.5, by - uy * size + ux * side * size * 0.5); }
    }
  } else if (item.s === "polygon") {
    item.poly.forEach(([px, py], i) => (i ? path.lineTo(px, py) : path.moveTo(px, py)));
    path.closePath();
  } else {
    const [[ax, ay], [bx, by]] = item.poly;
    if (item.s === "arrow") arrow(path, ax, ay, bx, by, item.w0);
    else {
      path.moveTo(ax, ay);
      path.lineTo(bx, by);
    }
  }
  return path;
}

function arrow(path, ax, ay, bx, by, width) {
  path.moveTo(ax, ay);
  path.lineTo(bx, by);
  const angle = Math.atan2(by - ay, bx - ax);
  const size = Math.min(Math.max(10, width * 4.5), distance(ax, ay, bx, by) * 0.6);
  for (const side of [-0.5, 0.5]) {
    path.moveTo(bx, by);
    path.lineTo(bx - size * Math.cos(angle + side), by - size * Math.sin(angle + side));
  }
}

/** The lines between the cells of a table. */
const tableLines = ({ x, y, w, h, r, k }) => [
  ...Array.from({ length: r - 1 }, (_, i) => [x, y + (h * (i + 1)) / r, x + w, y + (h * (i + 1)) / r]),
  ...Array.from({ length: k - 1 }, (_, i) => [x + (w * (i + 1)) / k, y, x + (w * (i + 1)) / k, y + h]),
];

/** The two arrows of a coordinate system: a cross in the middle of its box. */
const axesOf = ({ x, y, w, h }) => [[[x, y + h / 2], [x + w, y + h / 2]], [[x + w / 2, y + h], [x + w / 2, y]]];

export function trace(item, path) {
  return item.t === "pen" ? penPath(item.pts, item.w, path, item.k) : isStroke(item) ? centerPath(item.t === "marker" ? steadyEnds(item.pts, item.w) : item.pts, path) : item.t === "fig" ? traceFigure(item, shapeOf(item)?.d || "", path) : shapePath(item, path);
}

export function pathOf(item) {
  let entry = cache.get(item);
  if (!entry) cache.set(item, (entry = {}));
  return (entry.path ??= trace(item));
}

/** Everything an item covers, including the width of its line. */
export function boundsOf(item) {
  let entry = cache.get(item);
  if (!entry) cache.set(item, (entry = {}));
  if (entry.bounds) return entry.bounds;
  let bounds;
  if (isStroke(item) || item.poly) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const points = item.poly || pointsOf(item);
    for (const [x, y] of points) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const pad = (item.poly ? item.w0 * (item.s === "arrow" || item.a ? 3 : 1) : item.w * (item.k === "brush" ? 1.3 : 0.8)) + 1;
    bounds = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  } else if (item.t === "shape") {
    bounds = { x: item.x - item.w0, y: item.y - item.w0, w: item.w + 2 * item.w0, h: item.h + 2 * item.w0 };
  } else {
    bounds = { x: item.x, y: item.y, w: item.w, h: item.h };
  }
  return (entry.bounds = bounds);
}

/** Bounds with everything that is painted: names of parts stand beside or above them. */
export function paintedBounds(item) {
  const b = boundsOf(item);
  if (item.of || item.mark) { const tag = 9 * String(item.label || "").length + 24; return { ...b, x: b.x - tag, w: b.w + tag }; }
  if (!item.cap) return b;
  const wide = 9 * 1.6 * item.cap.length + 8, more = Math.max(0, (wide - b.w) / 2);
  return b.w >= b.h ? { x: b.x - more, y: b.y - 26, w: b.w + 2 * more, h: b.h + 26 } : { x: b.x, y: b.y, w: b.w + wide + 6, h: b.h };
}

/** A figure as short straight lines, to find out what is touched. */
function linesOf(item) {
  let entry = cache.get(item);
  if (!entry) cache.set(item, (entry = {}));
  if (entry.lines) return entry.lines;
  const lines = [];
  let [x, y, sx, sy] = [0, 0, 0, 0];
  const go = (nx, ny) => { lines.push([x, y, nx, ny]); [x, y] = [nx, ny]; }, curve = (at) => { for (let i = 1; i <= 6; i++) go(...at(i / 6)); };
  trace(item, {
    moveTo: (a, b) => { [x, y, sx, sy] = [a, b, a, b]; }, lineTo: go, closePath: () => go(sx, sy),
    quadraticCurveTo: (a, b, c, d) => { const [ox, oy] = [x, y]; curve((t) => [(1 - t) ** 2 * ox + 2 * t * (1 - t) * a + t * t * c, (1 - t) ** 2 * oy + 2 * t * (1 - t) * b + t * t * d]); },
    bezierCurveTo: (a, b, c, d, e, f) => { const [ox, oy] = [x, y]; curve((t) => { const u = 1 - t; return [u ** 3 * ox + 3 * u * u * t * a + 3 * u * t * t * c + t ** 3 * e, u ** 3 * oy + 3 * u * u * t * b + 3 * u * t * t * d + t ** 3 * f]; }); },
    arc: (cx, cy, r) => { [x, y] = [cx + r, cy]; for (let i = 1; i <= 12; i++) go(cx + r * Math.cos((i * Math.PI) / 6), cy + r * Math.sin((i * Math.PI) / 6)); },
  });
  return (entry.lines = lines);
}

export function hits(item, x, y, radius) {
  const b = boundsOf(item);
  if (x < b.x - radius || y < b.y - radius || x > b.x + b.w + radius || y > b.y + b.h + radius) return false;
  if (isStroke(item)) {
    const reach = radius + item.w / 2, pts = item.pts;
    if (pts.length === STEP) return distance(pts[0], pts[1], x, y) <= reach;
    for (let i = STEP; i < pts.length; i += STEP) {
      if (segmentDistance(x, y, pts[i - 3], pts[i - 2], pts[i], pts[i + 1]) <= reach) return true;
    }
    return false;
  }
  if (item.t === "alt") return false; // frames of versions are used through their buttons
  // The triangle of a fold and the words behind it; while it is closed the whole heading
  if (item.t === "fold") return y > item.y - radius && y < item.y + item.h + radius && (x < item.x + 24 + radius || (!item.open && x < item.x + item.w));
  if (item.t === "mark") return distance(x, y, item.x + item.w / 2, item.y + item.h / 2) <= item.w / 2 + radius + 2;
  // A box is touched at its name or its edge, not where one writes; an empty line of a gap counts as well
  if (item.t === "box") { const reach = radius + 3; return (y < item.y + 24 && x < item.x + 9 * item.n.length + 40) || (item.k === "gap" && y < item.y + 46 && x < item.x + 190) || Math.min(x - item.x, item.x + item.w - x, y - item.y, item.y + item.h - y) < reach; }
  if (item.tex) return true;
  if (item.t === "fig" && shapeOf(item)?.flat) return linesOf(item).some(([ax, ay, bx, by]) => segmentDistance(x, y, ax, ay, bx, by) <= radius + 1);
  if (item.t !== "shape") return true;
  const reach = radius + item.w0 / 2;
  if (item.poly) {
    const closed = item.s === "polygon";
    for (let i = closed ? 0 : 1; i < item.poly.length; i++) {
      const a = item.poly[(i + item.poly.length - 1) % item.poly.length], p = item.poly[i];
      if (segmentDistance(x, y, a[0], a[1], p[0], p[1]) <= reach) return true;
    }
    return false;
  }
  if (item.s === "axes") return axesOf(item).some(([a, p]) => segmentDistance(x, y, a[0], a[1], p[0], p[1]) <= reach);
  if (item.f) return true;
  if (item.s === "table" && tableLines(item).some(([ax, ay, bx, by]) => segmentDistance(x, y, ax, ay, bx, by) <= reach)) return true;
  if (item.s === "rect" || item.s === "table") {
    return !(x > item.x + reach && y > item.y + reach && x < item.x + item.w - reach && y < item.y + item.h - reach);
  }
  const rx = Math.max(item.w / 2, 0.1), ry = Math.max(item.h / 2, 0.1);
  const d = Math.hypot((x - item.x - rx) / rx, (y - item.y - ry) / ry);
  return Math.abs(d - 1) * Math.min(rx, ry) <= reach;
}

/** Where wires can be connected: the pins of figures, and the ends and corners of wires. */
export function connections(item) {
  if (item.s === "wire") return item.poly;
  const f = item.t === "fig" && shapeOf(item);
  if (!f || f.flat) return [];
  const at = placeIn(item, f);
  return pinsOf(f).map(([x, y]) => at(x, y));
}

const pins = new Map();
/** Pins are lines that end at the edge of a figure and lead straight into it. */
function pinsOf(f) {
  let found = pins.get(f.id);
  if (found) return found;
  pins.set(f.id, (found = []));
  let [x, y] = [0, 0], start = 0;
  const list = commands(f.d);
  list.forEach(([c, ...v], i) => {
    if (c === "M") start = found.length;
    if (c === "Z") found.length = start; // an outline, not a line that ends
    if (c === "Z" || c === "O") return;
    const [px, py] = [x, y], first = list[i - 1]?.[0] === "M", last = !list[i + 1] || "MO".includes(list[i + 1][0]); // corners are no ends
    [x, y] = c === "H" ? [v[0], y] : c === "V" ? [x, v[0]] : v.slice(-2);
    if (c === "H") for (const [end, is] of [[px, first], [x, last]]) if (is && (end === 0 || end === f.w)) found.push([end, y]);
    if (c === "V") for (const [end, is] of [[py, first], [y, last]]) if (is && (end === 0 || end === f.h)) found.push([x, end]);
  });
  return found;
}

/** Rub out part of a stroke. Returns null if untouched, else what is left of it. */
export function eraseFrom(item, x, y, radius) {
  if (!hits(item, x, y, radius)) return null;
  if (!isStroke(item)) return [];
  const reach = radius + item.w / 2, pts = item.pts;
  const dense = [[...pts.slice(0, STEP)]];
  for (let i = STEP; i < pts.length; i += STEP) {
    const from = [...pts.slice(i - STEP, i)], to = pts.slice(i, i + STEP);
    const steps = Math.max(1, Math.ceil(distance(from[0], from[1], to[0], to[1]) / Math.max(1, reach / 3)));
    for (let k = 1; k <= steps; k++) dense.push(from.map((v, j) => v + ((to[j] - v) * k) / steps));
  }
  const pieces = [[]];
  for (const point of dense) {
    if (distance(point[0], point[1], x, y) > reach) pieces[pieces.length - 1].push(...point);
    else if (pieces[pieces.length - 1].length) pieces.push([]);
  }
  return pieces.filter((p) => p.length >= 2 * STEP).map((p) => ({ ...item, id: uid(), pts: packed(p) }));
}

export function moved(item, dx, dy) {
  if (isStroke(item)) return { ...item, pts: item.pts.map((v, i) => (i % STEP === 0 ? v + dx : i % STEP === 1 ? v + dy : v)) };
  const next = { ...item, x: round(item.x + dx), y: round(item.y + dy) };
  if (item.poly) next.poly = item.poly.map(([x, y]) => [round(x + dx), round(y + dy)]);
  if (item.v) next.v = item.v.map((version) => version && version.map((i) => moved(i, dx, dy)));
  return next;
}

/** Scale around a fixed point. Text keeps its shape: its box and letters grow evenly. */
export function scaled(item, ox, oy, sx, sy) {
  const X = (x) => round(ox + (x - ox) * sx), Y = (y) => round(oy + (y - oy) * sy);
  const even = Math.sqrt(Math.abs(sx * sy));
  if (isStroke(item)) {
    return { ...item, w: round(item.w * even), pts: item.pts.map((v, i) => (i % STEP === 0 ? X(v) : i % STEP === 1 ? Y(v) : v)) };
  }
  const next = { ...item, x: X(item.x), y: Y(item.y), w: round(item.w * sx), h: round(item.h * sy) };
  if (item.poly) next.poly = item.poly.map(([x, y]) => [X(x), Y(y)]);
  if (item.size) next.size = round(item.size * even);
  if (item.v) next.v = item.v.map((version) => version && version.map((i) => scaled(i, ox, oy, sx, sy)));
  return next;
}

// ---------------------------------------------------------------------------
// Understanding what was drawn
// ---------------------------------------------------------------------------

const lengthOf = (points) => points.slice(1).reduce((sum, p, i) => sum + distance(points[i][0], points[i][1], p[0], p[1]), 0);

/** Turn a rough drawing into a clean shape, or return null if it is not one. */
export function recognizeShape(stroke) {
  const points = pointsOf(stroke);
  const length = lengthOf(points);
  if (points.length < 4 || length < 12) return null;
  const first = points[0], last = points[points.length - 1];
  const base = { id: stroke.id, t: "shape", c: stroke.c, w0: stroke.w, f: null, p: stroke.p };
  const make = (s, poly) => {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { ...base, s, poly: poly.map((p) => p.map(round)), x: round(x), y: round(y), w: round(Math.max(...xs) - x), h: round(Math.max(...ys) - y) };
  };

  const direct = distance(first[0], first[1], last[0], last[1]);
  if (direct > length * 0.93) {
    // Nearly level or upright lines become exactly that
    const [dx, dy] = [Math.abs(last[0] - first[0]), Math.abs(last[1] - first[1])];
    const end = dy < dx * 0.06 ? [last[0], first[1]] : dx < dy * 0.06 ? [first[0], last[1]] : last;
    return make("line", [first, end]);
  }
  if (direct > length * 0.22) return null; // open curve: leave it alone

  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: 0, h: 0 };
  box.w = Math.max(...xs) - box.x;
  box.h = Math.max(...ys) - box.y;
  const size = Math.max(box.w, box.h);

  // How far the drawing is from the ellipse that fits its box
  const rx = Math.max(box.w / 2, 0.1), ry = Math.max(box.h / 2, 0.1);
  const off = points.reduce((sum, [x, y]) => sum + Math.abs(Math.hypot((x - box.x - rx) / rx, (y - box.y - ry) / ry) - 1), 0) / points.length;

  let corners = simplify([...points, first], size * 0.11).slice(0, -1);
  corners = corners.filter((c, i) => {
    const next = corners[(i + 1) % corners.length];
    return distance(c[0], c[1], next[0], next[1]) > size * 0.16;
  });
  if (off < 0.085 || corners.length > 4) {
    if (off > 0.2) return null;
    const round_ = Math.abs(box.w - box.h) < size * 0.15;
    const side = (box.w + box.h) / 2;
    const e = round_ ? { x: box.x + (box.w - side) / 2, y: box.y + (box.h - side) / 2, w: side, h: side } : box;
    return { ...base, s: "ellipse", x: round(e.x), y: round(e.y), w: round(e.w), h: round(e.h) };
  }
  if (corners.length === 3) return make("polygon", corners);
  if (corners.length === 4) {
    const level = corners.every((c, i) => {
      const n = corners[(i + 1) % 4];
      const [dx, dy] = [Math.abs(n[0] - c[0]), Math.abs(n[1] - c[1])];
      return Math.min(dx, dy) < Math.max(dx, dy) * 0.22;
    });
    if (level) return { ...base, s: "rect", x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) };
    return make("polygon", corners);
  }
  return null;
}

/** A marker line that was held still becomes exactly straight. */
export function straightened(stroke) {
  const p = stroke.pts, n = p.length;
  if (n < 2 * STEP) return null;
  let [bx, by] = [p[n - 3], p[n - 2]];
  if (Math.abs(by - p[1]) < Math.abs(bx - p[0]) * 0.12) by = p[1];
  return { ...stroke, pts: packed([p[0], p[1], 0.5, bx, by, 0.5]) };
}

/** How often the pen turns back in a direction, counting only swings of nearly the full width. */
function swings(points, dx, dy) {
  const along = points.map(([x, y]) => x * dx + y * dy), low = Math.min(...along), high = Math.max(...along), wide = high - low, enough = wide * 0.42;
  let turns = 0, extreme = along[0], direction = 0, way = 0, outside = 0;
  for (let i = 0; i < along.length; i++) {
    const v = along[i], delta = v - extreme;
    if (direction >= 0 && delta < -enough) { turns += direction > 0 ? 1 : 0; direction = -1; extreme = v; }
    else if (direction <= 0 && delta > enough) { turns += direction < 0 ? 1 : 0; direction = 1; extreme = v; }
    else if (direction > 0 ? delta > 0 : direction < 0 ? delta < 0 : false) extreme = v;
    if (i) { const step = distance(...points[i - 1], ...points[i]); way += step; if (Math.abs(v - (low + high) / 2) > wide * 0.35) outside += step; }
  }
  return { turns, wide, round: outside / (way || 1) > 0.37 }; // a wave spends more of its way near its tops than a zigzag
}

/**
 * Whether a stroke looks like scribbling: back and forth over the same place, or a zigzag that
 * travels along a line of text (/\/\/\/), in any direction. `firm` is not said of loose, round
 * waves: they might be the graph of a sine.
 */
export function scratchOf(stroke) {
  const points = pointsOf(stroke);
  if (points.length < 7) return null;
  let best = null;
  for (let a = 0; a < 12; a++) {
    const angle = (a * Math.PI) / 12, found = swings(points, Math.cos(angle), Math.sin(angle));
    if (found.wide > 7 && found.turns >= 4 && (!best || found.turns > best.turns || (found.turns === best.turns && found.wide > best.wide))) best = { ...found, angle };
  }
  if (!best) return null;
  const across = swings(points, -Math.sin(best.angle), Math.cos(best.angle)).wide;
  return { firm: !best.round || across / best.turns < best.wide * 0.28 };
}
export const isScratch = (stroke) => Boolean(scratchOf(stroke));

/** The outline around points, as a rubber band would lie. */
function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), side = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1) { const [a, b] = [out[out.length - 2], out[out.length - 1]]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break; out.pop(); }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...side(sorted), ...side(sorted.reverse())];
}

const crossing = ([ax, ay], [bx, by], [cx, cy], [dx, dy]) => {
  const turn = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  return turn(ax, ay, bx, by, cx, cy) * turn(ax, ay, bx, by, dx, dy) < 0 && turn(cx, cy, dx, dy, ax, ay) * turn(cx, cy, dx, dy, bx, by) < 0;
};

/**
 * What a scribble was meant to delete. The word "www" is a zigzag as well, so it only counts
 * if it lies on something: most of an item has to be below it, and lines have to be crossed.
 */
export function scribbledOver(stroke, items) {
  const scratch = scratchOf(stroke);
  if (!scratch) return [];
  const points = pointsOf(stroke), b = boundsOf(stroke), around = hull(points), extra = 3 + 0.1 * Math.min(b.w, b.h); // nobody scribbles exactly to the edges
  const below = (x, y) => insidePolygon(around, x, y) || around.some(([ax, ay], i) => { const [bx, by] = around[(i + 1) % around.length]; return segmentDistance(x, y, ax, ay, bx, by) <= extra; });
  const size = around.reduce((sum, [ax, ay], i) => { const [bx, by] = around[(i + 1) % around.length]; return sum + (ax * by - bx * ay) / 2; }, 0);
  const dense = Math.abs(size) / lengthOf(points) < 0.25 * Math.min(b.w, b.h); // rubbed out so thoroughly that nothing needs to be crossed
  const curved = [], straight = [], areas = [], missed = [];
  for (const item of items) {
    if (item.lock || ["image", "clip", "pdf", "alt", "tape", "plot"].includes(item.t)) continue;
    const box = boundsOf(item);
    if (box.x > b.x + b.w + extra || box.y > b.y + b.h + extra || box.x + box.w < b.x - extra || box.y + box.h < b.y - extra) continue;
    if (box.x < b.x && box.y < b.y && box.x + box.w > b.x + b.w && box.y + box.h > b.y + b.h) continue; // shading inside of an outline
    if (isStroke(item)) {
      const own = pointsOf(item), step = Math.max(1, Math.floor(own.length / 60)), sample = own.filter((_, i) => i % step === 0 || i === own.length - 1);
      if (sample.filter(([x, y]) => below(x, y)).length < sample.length * 0.65) continue;
      const [first, last] = [sample[0], sample[sample.length - 1]], chord = distance(...first, ...last);
      if (Math.max(box.w, box.h) - 2 * item.w < 5) { missed.push(item); continue; } // a dot
      const crossed = dense || points.some((p, i) => i && sample.some((q, k) => k && crossing(points[i - 1], p, sample[k - 1], q)));
      (!crossed ? missed : chord > lengthOf(sample) * 0.96 ? straight : curved).push(item);
    } else {
      // Typed text, shapes and figures: a grid of points stands for their area
      let inside = 0;
      for (let u = 0.1; u < 1; u += 0.2) for (let v = 0.15; v < 1; v += 0.35) inside += below(box.x + box.w * u, box.y + box.h * v) ? 1 : 0;
      if (inside >= 9) areas.push(item); // of 15
    }
  }
  // A wave through an axis with its marks is a graph; through letters it is meant to delete
  const found = new Set([...areas, ...curved, ...(scratch.firm || curved.length ? straight : [])]);
  if (!found.size) return [];
  // Letters between two swings are not crossed, but meant as well
  if (found.size * 2 >= missed.length) missed.forEach((item) => found.add(item));
  return items.filter((item) => found.has(item));
}

/** Group strokes into lines of writing, top to bottom, each from left to right. */
export function linesOfWriting(strokes) {
  const boxes = strokes.map((s) => ({ s, b: boundsOf(s) }));
  if (!boxes.length) return [];
  const heights = boxes.map(({ b }) => b.h).sort((a, b) => a - b);
  const typical = Math.max(heights[Math.floor(heights.length * 0.7)], 6);
  const lines = [];
  for (const entry of boxes.sort((a, b) => a.b.y + a.b.h / 2 - b.b.y - b.b.h / 2)) {
    const middle = entry.b.y + entry.b.h / 2;
    const line = lines.find((l) => Math.abs(l.middle - middle) < typical * 0.75);
    if (line) {
      line.items.push(entry);
      // Only full letters decide where the line is, not dots and commas
      const full = line.items.filter(({ b }) => b.h > typical * 0.4);
      if (full.length) line.middle = full.reduce((sum, { b }) => sum + b.y + b.h / 2, 0) / full.length;
    } else {
      lines.push({ middle, items: [entry] });
    }
  }
  return lines.sort((a, b) => a.middle - b.middle)
    .map((l) => l.items.sort((a, b) => a.b.x - b.b.x).map((e) => e.s));
}
