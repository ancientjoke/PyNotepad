// The shape of a pen line: from the places the pen was at to an outline that can be filled.
// Nothing here needs the page, so threads that paint use it as well (inkpaint.js).

const STEP = 3;

/** How much of what is below a pen line can be seen through it. */
export const opacityOf = (item) => (item.k === "pencil" ? 0.72 : 1) * (item.o ?? 1);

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

// Lines are turned into outlines very often: whenever a page comes into view for the first time.
// So this works in the same few arrays each time instead of making thousands of small ones.
let left = new Float64Array(2 * 8192), right = new Float64Array(2 * 8192);
/** How thick a line is for each pressure, for the pens where that takes long to calculate. */
const table = (f) => Float64Array.from({ length: 1025 }, (_, i) => f(i / 1024)), FOUNTAIN = table((p) => 0.35 + 1.15 * Math.pow(p, 0.8)), BRUSH = table((p) => 0.12 + 2.3 * Math.pow(p, 1.4));

/**
 * Outline of a pen stroke as a closed path that can be filled. `path` is anything
 * with the drawing methods of a canvas, so the PDF export uses the same shape.
 * Every place the pen was at counts: a line looks the same while it is drawn, in pieces, and afterwards.
 */
export function penPath(samples, width, path = new Path2D(), kind = undefined) {
  if (kind === "dash") {
    for (const piece of dashes(samples, width)) penPath(piece, width, path, "liner");
    return path;
  }
  if (!samples.length) return path;
  const pts = curved(samples) ? dense(samples) : samples, n = pts.length / STEP;
  if (n === 1) {
    path.arc(pts[0], pts[1], radiusAt(width, pts[2], kind), 0, Math.PI * 2);
    return path;
  }
  if (left.length < 2 * n) [left, right] = [new Float64Array(4 * n), new Float64Array(4 * n)];
  const half = width / 2, thick = kind === "brush" ? BRUSH : kind === undefined || kind === "fountain" ? FOUNTAIN : null;
  let first = 0, end = 0; // how thick the line is at its ends
  for (let i = 0; i < n; i++) {
    const a = i ? i - 1 : 0, b = i < n - 1 ? i + 1 : i, x = pts[i * 3], y = pts[i * 3 + 1], p = pts[i * 3 + 2];
    let dx = pts[b * 3] - pts[a * 3], dy = pts[b * 3 + 1] - pts[a * 3 + 1];
    const long = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= long;
    dy /= long;
    const r = thick && p >= 0 && p <= 1 ? Math.max(0.15, half * thick[(p * 1024 + 0.5) | 0]) : radiusAt(width, p, kind, dx, dy);
    if (!i) first = r;
    end = r;
    left[2 * i] = x + dy * r; left[2 * i + 1] = y - dx * r;
    right[2 * i] = x - dy * r; right[2 * i + 1] = y + dx * r;
    if (i > 0 && i < n - 1) {
      // At sharp turns the two sides cross; a round joint covers the gap
      const ux = x - pts[a * 3], uy = y - pts[a * 3 + 1], vx = pts[b * 3] - x, vy = pts[b * 3 + 1] - y, turn = ux * vx + uy * vy;
      if (turn < 0 || turn * turn < 0.25 * (ux * ux + uy * uy) * (vx * vx + vy * vy)) {
        path.moveTo(x + r, y);
        path.arc(x, y, r, 0, Math.PI * 2);
      }
    }
  }
  // Up one side, round the end, down the other side, round the start
  const z = n - 1;
  path.moveTo(left[0], left[1]);
  for (let i = 1; i < z; i++) path.quadraticCurveTo(left[2 * i], left[2 * i + 1], (left[2 * i] + left[2 * i + 2]) / 2, (left[2 * i + 1] + left[2 * i + 3]) / 2);
  path.lineTo(left[2 * z], left[2 * z + 1]);
  const far = Math.atan2(left[2 * z + 1] - pts[z * 3 + 1], left[2 * z] - pts[z * 3]);
  path.arc(pts[z * 3], pts[z * 3 + 1], end, far, far + Math.PI);
  for (let i = z - 1; i > 0; i--) path.quadraticCurveTo(right[2 * i], right[2 * i + 1], (right[2 * i] + right[2 * i - 2]) / 2, (right[2 * i + 1] + right[2 * i - 1]) / 2);
  path.lineTo(right[0], right[1]);
  const near = Math.atan2(right[1] - pts[1], right[0] - pts[0]);
  path.arc(pts[0], pts[1], first, near, near + Math.PI);
  path.closePath();
  return path;
}

/** Whether a line turns so much between two of its points that it needs more. */
function curved(pts) {
  for (let k = 3; k < pts.length - 3; k += 3) {
    const bx = pts[k - 3] - 2 * pts[k] + pts[k + 3], by = pts[k - 2] - 2 * pts[k + 1] + pts[k + 4];
    if (bx * bx + by * by > 64 * OFF * OFF) return true;
  }
  return false;
}

/** Writing seen from far away: many lines are drawn at once as plain thin strokes, with fewer points. */
export class ThinLines {
  constructor(ctx, pixels) {
    Object.assign(this, { ctx, pixels, count: 0, key: "" });
  }

  /** `w` and `k` are width and kind of the pen. */
  add(pts, w, k, color, alpha) {
    const { ctx, pixels } = this, width = Math.max(0.55, w * pixels * (k === "brush" ? 0.9 : 1)), key = `${color} ${width.toFixed(2)} ${alpha}`;
    if (key !== this.key || this.count > 400) {
      this.flush();
      this.key = key;
      ctx.beginPath();
      Object.assign(this, { color, width, alpha });
    }
    this.count++;
    const step = 0.8 / pixels, last = pts.length - 3;
    let x = pts[0], y = pts[1];
    ctx.moveTo(x, y);
    for (let i = 3; i < last; i += 3) {
      const ax = pts[i], ay = pts[i + 1];
      if (ax - x < step && x - ax < step && ay - y < step && y - ay < step) continue;
      ctx.lineTo(ax, ay);
      x = ax;
      y = ay;
    }
    ctx.lineTo(pts[last] + (last ? 0 : 0.01), pts[last + 1]);
  }

  flush() {
    if (!this.count) return;
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = this.color;
    ctx.globalAlpha = this.alpha;
    ctx.lineWidth = this.width / this.pixels;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();
    this.count = 0;
    this.key = "";
  }
}
