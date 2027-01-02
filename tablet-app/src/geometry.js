// Small geometry helpers. Rectangles are {x, y, w, h}, points are [x, y].

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const distance = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

export function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? clamp(((px - ax) * dx + (py - ay) * dy) / length, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

export const grow = (r, by) => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });
export const contains = (r, x, y) => x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h;
export const encloses = (a, b) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
export const intersects = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function union(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export function insidePolygon(polygon, x, y) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[i], [bx, by] = polygon[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** A closed loop of [x, y] points that can be asked very often whether something lies in it: row by row. */
export class Loop {
  constructor(points, rows = 400) {
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x); b = Math.max(b, y); }
    this.box = { x: l, y: t, w: r - l, h: b - t };
    this.step = Math.max(1e-6, (b - t) / rows);
    this.rows = Array.from({ length: rows }, () => []); // where the line crosses the middle of each row
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[j], [bx, by] = points[i];
      if (ay === by) continue;
      const [low, high] = [Math.min(ay, by), Math.max(ay, by)];
      for (let k = Math.max(0, Math.ceil((low - t) / this.step - 0.5)); k < rows; k++) {
        const y = t + (k + 0.5) * this.step;
        if (y >= high) break;
        this.rows[k].push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
    }
  }

  has(x, y) {
    const row = this.rows[Math.floor((y - this.box.y) / this.step)];
    let inside = false;
    if (row) for (let i = 0; i < row.length; i++) if (row[i] > x) inside = !inside;
    return inside;
  }
}

/** Ramer-Douglas-Peucker: the corners that matter in a line of [x, y] points. */
export function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  const [first, last] = [points[0], points[points.length - 1]];
  let worst = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = segmentDistance(points[i][0], points[i][1], first[0], first[1], last[0], last[1]);
    if (d > worst) [worst, index] = [d, i];
  }
  if (worst <= tolerance) return [first, last];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

export const uid = () =>
  Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, "0")).join("");
