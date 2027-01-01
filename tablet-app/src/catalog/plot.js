// Graphs for the illustrations that are calculated, not sketched: curves, slope fields, contours,
// arrows of a vector field, and surfaces seen from the side. See art.js.

const near = (v, a, b) => v >= a - 1e-9 && v <= b + 1e-9;

/**
 * A piece of the plane on a picture. `x, y, w, h`: where it lies, `X`, `Y`: what it shows.
 * Gives p(u, v), a place on the picture, and the functions that draw into it.
 */
export function plane(a, { x, y, w, h, X, Y, across = "x", up = "y", axes = true, ticks = null, c = "soft" }) {
  const p = (u, v) => [x + (w * (u - X[0])) / (X[1] - X[0]), y + h - (h * (v - Y[0])) / (Y[1] - Y[0])], zx = Math.min(Math.max(0, X[0]), X[1]), zy = Math.min(Math.max(0, Y[0]), Y[1]);
  if (axes) {
    a.arrow(...p(X[0], zy), x + w + 8, p(0, zy)[1], c, 1.3, 6).arrow(...p(zx, Y[0]), p(zx, 0)[0], y - 8, c, 1.3, 6);
    if (across) a.tex(across, x + w + 14, p(0, zy)[1], null, { size: 12 });
    if (up) a.tex(up, p(zx, 0)[0] + 10, y - 4, null, { size: 12, align: "left" });
  }
  for (const [axis, v, label] of ticks || []) { const [u, t] = axis === "x" ? p(v, zy) : p(zx, v); a.line(axis === "x" ? [[u, t - 3], [u, t + 3]] : [[u - 3, t], [u + 3, t]], c, 1.3); const s = label ?? String(v).replace("-", "\u2212"); if (axis === "x") a.text(s, u, t + 12, "soft", { size: 10.5 }); else a.text(s, u - 7, t, "soft", { size: 10.5, align: "right" }); }
  const inside = (u, v) => near(u, ...X) && near(v, ...Y) && Number.isFinite(v);
  /** A row of points; what lies outside is left out. */
  const path = (points, k, lw = 2) => { let now = []; const out = () => { if (now.length > 1) a.line(now, k, lw); now = []; }; points.forEach(([u, v], i) => { if (inside(u, v)) { if (!now.length && i && Number.isFinite(points[i - 1][1])) { const e = edge(points[i - 1], [u, v]); if (e) now.push(p(...e)); } now.push(p(u, v)); } else { if (now.length && Number.isFinite(v)) { const e = edge([u, v], points[i - 1]); if (e) now.push(p(...e)); } out(); } }); out(); };
  /** Where the line from a point outside to one inside comes in. */
  const edge = ([u0, v0], [u1, v1]) => { let t = 0; if (Math.abs(v0 - v1) > 20 * (Y[1] - Y[0])) return null; for (const [s0, s1, [lo, hi]] of [[u0, u1, X], [v0, v1, Y]]) { if (s0 < lo) t = Math.max(t, (lo - s0) / (s1 - s0)); if (s0 > hi) t = Math.max(t, (hi - s0) / (s1 - s0)); } return [u0 + t * (u1 - u0), v0 + t * (v1 - v0)]; };
  return {
    p, path,
    graph: (f, k, { from = X[0], to = X[1], lw = 2, n = 160 } = {}) => path(Array.from({ length: n + 1 }, (_, i) => { const u = from + ((to - from) * i) / n; return [u, f(u)]; }), k, lw),
    /** A curve t -> [x, y]. */
    curve: (f, from, to, k, { lw = 2, n = 140, tip = false } = {}) => { const q = Array.from({ length: n + 1 }, (_, i) => f(from + ((to - from) * i) / n)); path(q, k, lw); if (tip) { const [b, e] = [p(...q[n - 3]), p(...q[n])]; a.head(...b, ...e, k, lw, 8); } },
    /** The solution of y' = f(x, y) through a point, in both directions. */
    solution: (f, u0, v0, k, { lw = 2, from = X[0], to = X[1] } = {}) => { for (const end of [from, to]) { const n = 400, s = (end - u0) / n, q = [[u0, v0]]; if (!s) continue; let [u, v] = [u0, v0]; for (let i = 0; i < n; i++) { const k1 = f(u, v), k2 = f(u + s / 2, v + (s * k1) / 2), k3 = f(u + s / 2, v + (s * k2) / 2), k4 = f(u + s, v + s * k3); u += s; v += (s * (k1 + 2 * k2 + 2 * k3 + k4)) / 6; if (!Number.isFinite(v) || Math.abs(v) > 50 * Math.max(Math.abs(Y[0]), Math.abs(Y[1]))) break; q.push([u, v]); } path(q.filter((_, i) => i % 4 === 0 || i === q.length - 1), k, lw); } },
    slopes: (f, nx, ny, k = "soft", long = 11, lw = 1.1) => { for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const u = X[0] + ((i + 0.5) * (X[1] - X[0])) / nx, v = Y[0] + ((j + 0.5) * (Y[1] - Y[0])) / ny, [cx, cy] = p(u, v), g = Math.atan2(-(f(u, v) * h) / (Y[1] - Y[0]), w / (X[1] - X[0])); if (!Number.isFinite(g)) continue; a.line([[cx - (long / 2) * Math.cos(g), cy - (long / 2) * Math.sin(g)], [cx + (long / 2) * Math.cos(g), cy + (long / 2) * Math.sin(g)]], k, lw); } },
    arrows: (f, nx, ny, k = "blue", scale = 1, lw = 1.4) => { for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const u = X[0] + ((i + 0.5) * (X[1] - X[0])) / nx, v = Y[0] + ((j + 0.5) * (Y[1] - Y[0])) / ny, [fu, fv] = f(u, v), [cx, cy] = p(u, v), dx = (fu * scale * w) / (X[1] - X[0]), dy = (-fv * scale * h) / (Y[1] - Y[0]); if (Math.hypot(dx, dy) < 1.5) { a.dot(cx, cy, k, 1.4); continue; } a.arrow(cx - dx / 2, cy - dy / 2, cx + dx / 2, cy + dy / 2, k, lw, Math.min(5.5, 2 + Math.hypot(dx, dy) / 4)); } },
    /** Field lines: from each seed along (or with back: against) the field, until `stop` or the edge; an arrow in the middle. */
    stream: (f, seeds, k, { lw = 1.5, step = 0.02, max = 2500, stop = null, back = false, tip = 0.45 } = {}) => { for (const seed of seeds) { let [u, v] = seed; const q = [[u, v]], d = (s, t) => { const [x1, y1] = f(s, t), l = Math.hypot(x1, y1) || 1; return [(back ? -x1 : x1) / l, (back ? -y1 : y1) / l]; }; for (let i = 0; i < max; i++) { const [a1, b1] = d(u, v), [a2, b2] = d(u + (step / 2) * a1, v + (step / 2) * b1); u += step * a2; v += step * b2; if (!inside(u, v) || stop?.(u, v)) { if (inside(u, v)) q.push([u, v]); break; } q.push([u, v]); } if (q.length < 6) continue; a.line(q.filter((_, i) => i % 5 === 0 || i === q.length - 1).map(([s, t]) => p(s, t)), k, lw); const m = Math.max(4, Math.floor(q.length * tip)), [b, e] = back ? [q[m], q[m - 4]] : [q[m - 4], q[m]]; if (tip) a.head(...p(...b), ...p(...e), k, lw, 6.5); } },
    /** Lines f(x, y) = level. */
    contour: (f, level, k, { lw = 1.6, n = 64 } = {}) => { const g = (i, j) => f(X[0] + ((X[1] - X[0]) * i) / n, Y[0] + ((Y[1] - Y[0]) * j) / n) - level, V = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => g(i, j))), at = (i, j) => p(X[0] + ((X[1] - X[0]) * i) / n, Y[0] + ((Y[1] - Y[0]) * j) / n), pieces = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = q.map(([s, t]) => V[s][t]), hit = []; for (let e = 0; e < 4; e++) { const [m, o] = [v[e], v[(e + 1) % 4]]; if (Number.isFinite(m) && Number.isFinite(o) && m < 0 !== o < 0) { const t = m / (m - o), b = q[(e + 1) % 4]; hit.push(at(q[e][0] + t * (b[0] - q[e][0]), q[e][1] + t * (b[1] - q[e][1]))); } } if (hit.length >= 2) pieces.push([hit[0], hit[1]]); if (hit.length === 4) pieces.push([hit[2], hit[3]]); } joined(pieces).forEach((l) => a.line(l, k, lw)); },
    dot: (u, v, k, r = 3) => a.dot(...p(u, v), k, r),
    vector: (u, v, du, dv, k, lw = 2.2, s = 8) => a.arrow(...p(u, v), ...p(u + du, v + dv), k, lw, s),
    segment: (u, v, s, t, k, lw = 2) => a.line([p(u, v), p(s, t)], k, lw),
    dash: (u, v, s, t, k = "soft", lw = 1.2) => a.dash([p(u, v), p(s, t)], k, lw),
    area: (points, k, strength = 0.16) => a.fill(points.map(([u, v]) => p(u, v)), k, strength),
    text: (s, u, v, k, o = {}) => a.text(s, p(u, v)[0] + (o.dx || 0), p(u, v)[1] + (o.dy || 0), k, { size: 11, ...o }),
    tex: (s, u, v, k, o = {}) => a.tex(s, p(u, v)[0] + (o.dx || 0), p(u, v)[1] + (o.dy || 0), k, { size: 12.5, ...o }),
  };
}
/** Short pieces that touch become long lines. */
function joined(pieces) {
  const key = ([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`, ends = new Map(), lines = [], used = new Set();
  pieces.forEach((s, i) => s.forEach((e) => { const k = key(e); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); }));
  for (let i = 0; i < pieces.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const line = [...pieces[i]];
    for (const back of [false, true]) for (;;) { const e = back ? line[0] : line[line.length - 1], next = (ends.get(key(e)) || []).find((j) => !used.has(j)); if (next === undefined) break; used.add(next); const [s, t] = pieces[next], far = key(s) === key(e) ? t : s; if (back) line.unshift(far); else line.push(far); }
    lines.push(line.filter((_, k) => k % 2 === 0 || k === line.length - 1));
  }
  return lines;
}

/** A view of space: q(x, y, z) is a place on the picture. x comes towards the eye, y goes right, z up. */
export function space(a, { x, y, size = 40, turn = 215, tilt = 24, flat = 1 }) {
  const t = (turn * Math.PI) / 180, e = (tilt * Math.PI) / 180, q = (u, v, z) => [x + size * (-u * Math.sin(t) + v * Math.cos(t)) * -1, y - size * (z * Math.cos(e) * flat + (u * Math.cos(t) + v * Math.sin(t)) * Math.sin(e))];
  return {
    q,
    axes: (lx, ly, lz, names = ["x", "y", "z"], c = "soft") => { [[lx, 0, 0], [0, ly, 0], [0, 0, lz]].forEach((d, i) => { if (!d[i]) return; a.arrow(...q(0, 0, 0), ...q(...d), c, 1.3, 6); const [u, v] = q(...d.map((s) => s * 1.08)); if (names[i]) a.tex(names[i], u, v, null, { size: 12.5 }); }); },
    curve: (f, from, to, c, lw = 2, n = 90) => a.curve((s) => q(...f(s)), from, to, c, lw, n),
    /** Lines of a surface (s, t) -> [x, y, z]. */
    grid: (f, [s0, s1, m], [t0, t1, n], c, lw = 1) => { for (let i = 0; i <= m; i++) a.curve((t_) => q(...f(s0 + ((s1 - s0) * i) / m, t_)), t0, t1, c, lw, 36); for (let j = 0; j <= n; j++) a.curve((s) => q(...f(s, t0 + ((t1 - t0) * j) / n)), s0, s1, c, lw, 36); },
    fill: (points, c, strength) => a.fill(points.map((d) => q(...d)), c, strength),
    line: (points, c, lw = 2) => a.line(points.map((d) => q(...d)), c, lw),
    dash: (points, c, lw = 1.3) => a.dash(points.map((d) => q(...d)), c, lw),
    arrow: (b, d, c, lw = 2.2, s = 8) => a.arrow(...q(...b), ...q(...d), c, lw, s),
    dot: (d, c, r = 3) => a.dot(...q(...d), c, r),
  };
}
