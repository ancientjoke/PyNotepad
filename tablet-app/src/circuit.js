// Circuits: how wires find their way, stay attached to parts, and where they get dots
import { figure, GRID, newFigure, turned } from "./figures.js";
import { distance, segmentDistance, simplify, uid } from "./geometry.js";
import { connections } from "./ink.js";

const same = (a, b) => Math.abs(a[0] - b[0]) < 0.6 && Math.abs(a[1] - b[1]) < 0.6;
const onGrid = (v) => Math.round(v / GRID) * GRID;
export const isWire = (item) => item.s === "wire";
export const isPart = (item) => item.t === "fig" && item.fig !== "node" && !item.own;
/** Boxes of diagrams have no pins: wires can be attached all around them. */
export const isBlock = (item) => isPart(item) && connections(item).length === 0;
/** On these the edge is not where their frame is, so only the middle of each side counts. */
const POINTED = new Set(["decision", "state", "state2", "pyramid", "io"]);
const middles = (item) => [[item.x + item.w, item.y + item.h / 2, 1, 0], [item.x + item.w / 2, item.y + item.h, 0, 1], [item.x, item.y + item.h / 2, -1, 0], [item.x + item.w / 2, item.y, 0, -1]];
/** Where a wire can start, with the direction that leads away: [x, y, dx, dy] */
export const portsOf = (item) => (isBlock(item) ? middles(item) : connections(item).map(([x, y]) => [x, y, ...(outward([item], [x, y]) || [1, 0])]));
/** Which side of a block a point is on, as [dx, dy], or null. */
function sideOf(item, [x, y]) {
  if (x < item.x - 0.6 || y < item.y - 0.6 || x > item.x + item.w + 0.6 || y > item.y + item.h + 0.6) return null;
  const ways = [[Math.abs(x - item.x), [-1, 0]], [Math.abs(item.x + item.w - x), [1, 0]], [Math.abs(y - item.y), [0, -1]], [Math.abs(item.y + item.h - y), [0, 1]]].sort((a, b) => a[0] - b[0]);
  return ways[0][0] < 0.7 ? ways[0][1] : null;
}
/** The place on the edge of a block that is meant, preferring the middle of a side. */
function edgeNear(item, x, y, reach, ending) {
  // The middle of a block is for moving it; a wire that is let go there is attached
  const inside = x > item.x && y > item.y && x < item.x + item.w && y < item.y + item.h;
  if (inside && !ending) reach = Math.min(reach, Math.min(item.w, item.h) * 0.2);
  let best = null, closest = inside && ending ? Infinity : reach * 1.4;
  for (const [px, py] of middles(item)) { const d = distance(px, py, x, y); if (d < closest) [best, closest] = [[px, py], d]; }
  if (best || POINTED.has(item.fig)) return best && { at: best, d: closest };
  const [l, t, r, b] = [item.x, item.y, item.x + item.w, item.y + item.h], keep = (v, a, c) => Math.min(c, Math.max(a, onGrid(v)));
  for (const [px, py, d] of [[l, keep(y, t, b), y >= t && y <= b ? Math.abs(x - l) : Infinity], [r, keep(y, t, b), y >= t && y <= b ? Math.abs(x - r) : Infinity], [keep(x, l, r), t, x >= l && x <= r ? Math.abs(y - t) : Infinity], [keep(x, l, r), b, x >= l && x <= r ? Math.abs(y - b) : Infinity]]) if (d < Math.min(closest, reach * 0.6)) [best, closest] = [[px, py], d];
  return best && { at: best, d: closest };
}
const isDot = (item) => item.t === "fig" && item.fig === "node";
const centre = (item) => [item.x + item.w / 2, item.y + item.h / 2];

/** Without points that change nothing: doubled ones, and those in the middle of a straight line. */
export function tidy(poly) {
  const out = [];
  for (const p of poly) {
    if (out.length && same(out[out.length - 1], p)) continue;
    while (out.length > 1) {
      const a = out[out.length - 2], b = out[out.length - 1];
      if ((Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - p[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - p[1]) < 0.01)) out.pop();
      else break;
    }
    if (!out.length || !same(out[out.length - 1], p)) out.push(p);
  }
  return out;
}

/** A wire along these points, in place of `old` if there is one. */
export function wireOf(poly, old = {}) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return { t: "shape", s: "wire", w0: 1.6, f: null, id: uid(), ...old, poly, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** In which direction a pin of a part leads outwards: [1, 0] is to the right. */
export function outward(items, [x, y]) {
  for (const item of items) {
    if (!isPart(item)) continue;
    if (isBlock(item)) { const side = sideOf(item, [x, y]); if (side) return side; continue; }
    if (!connections(item).some((p) => same(p, [x, y]))) continue;
    const ways = [[x - item.x, [-1, 0]], [item.x + item.w - x, [1, 0]], [y - item.y, [0, -1]], [item.y + item.h - y, [0, 1]]].sort((a, b) => a[0] - b[0]);
    if (ways[0][0] < 1) return ways[0][1];
  }
  return null;
}

/** The best place to attach something near a point: a pin, a place on a wire, or null. */
export function jointNear(items, x, y, reach, ending = false) {
  let best = null, closest = reach;
  for (const item of items) {
    if (isWire(item)) continue;
    for (const [px, py] of connections(item)) {
      const d = distance(px, py, x, y);
      if (d < closest) [best, closest] = [{ x: px, y: py, kind: "pin", item }, d];
    }
  }
  if (best) return best;
  for (const item of items) {
    const edge = isBlock(item) && edgeNear(item, x, y, reach, ending);
    if (edge && (!best || edge.d < closest)) [best, closest] = [{ x: edge.at[0], y: edge.at[1], kind: "pin", item }, edge.d];
  }
  if (best) return best;
  for (const item of items) {
    if (!isWire(item)) continue;
    item.poly.forEach(([bx, by], i) => {
      const end = distance(bx, by, x, y);
      if ((i === 0 || i === item.poly.length - 1) && end < closest + 3 && end < reach) [best, closest] = [{ x: bx, y: by, kind: "end", item }, Math.max(0, end - 3)];
      if (!i) return;
      const [ax, ay] = item.poly[i - 1], d = segmentDistance(x, y, ax, ay, bx, by);
      if (d >= closest) return;
      const along = (v, a, b) => Math.min(Math.max(onGrid(v), Math.min(a, b)), Math.max(a, b));
      const place = Math.abs(ay - by) < 0.01 ? [along(x, ax, bx), ay] : Math.abs(ax - bx) < 0.01 ? [ax, along(y, ay, by)] : null;
      if (place) [best, closest] = [{ x: place[0], y: place[1], kind: "wire", item }, d];
    });
  }
  return best;
}

const bodyOf = (item) => { const f = Math.min(8, item.w / 4, item.h / 4); return [item.x + f, item.y + f, item.x + item.w - f, item.y + item.h - f]; };
const through = ([l, t, r, b], [ax, ay], [bx, by]) => Math.max(ax, bx) > l && Math.min(ax, bx) < r && Math.max(ay, by) > t && Math.min(ay, by) < b;

/** The nicest way between two points: few corners, out of the pins, not through parts. */
export function connect(items, from, to) {
  const [ax, ay] = from, [bx, by] = to, out = outward(items, from), into = outward(items, to), parts = items.filter(isPart).map(bodyOf), wires = items.filter(isWire);
  if (same(from, to)) return [];
  const xs = new Set([onGrid((ax + bx) / 2)]), ys = new Set([onGrid((ay + by) / 2)]);
  for (const s of [-3, -2, 2, 3]) for (const [x, y] of [from, to]) { xs.add(x + s * GRID); ys.add(y + s * GRID); }
  const ways = [[from, [bx, ay], to], [from, [ax, by], to]];
  for (const x of xs) ways.push([from, [x, ay], [x, by], to]);
  for (const y of ys) ways.push([from, [ax, y], [bx, y], to]);
  for (const x of xs) for (const y of ys) ways.push([from, [x, ay], [x, y], [bx, y], to], [from, [ax, y], [x, y], [x, by], to]);
  const far = 2 * GRID;
  for (const s of [-far, far]) for (const e of [-far, far]) {
    for (const y of ys) ways.push([from, [ax + s, ay], [ax + s, y], [bx + e, y], [bx + e, by], to]);
    for (const x of xs) ways.push([from, [ax, ay + s], [x, ay + s], [x, by + e], [bx, by + e], to]);
  }
  let best = null, least = Infinity;
  for (const way of ways) {
    const poly = tidy(way), n = poly.length;
    if (n < 2) continue;
    let cost = (n - 2) * 30;
    for (let i = 1; i < n; i++) cost += Math.abs(poly[i][0] - poly[i - 1][0]) + Math.abs(poly[i][1] - poly[i - 1][1]);
    const leaves = (end, next, way) => way && Math.sign(next[0] - end[0]) * way[0] + Math.sign(next[1] - end[1]) * way[1];
    if (out) cost += { 1: 0, 0: 110, "-1": 300 }[leaves(from, poly[1], out)];
    if (into) cost += { 1: 0, 0: 110, "-1": 300 }[leaves(to, poly[n - 2], into)];
    if (cost >= least) continue;
    for (let i = 1; i < n && cost < least; i++) {
      for (const body of parts) if (through(body, poly[i - 1], poly[i])) cost += 320;
      // On top of another wire nobody could tell them apart
      for (const w of wires) for (let k = 1; k < w.poly.length; k++) if (overlap(poly[i - 1], poly[i], w.poly[k - 1], w.poly[k]) > 1) cost += 90;
    }
    if (cost < least) [best, least] = [poly, cost];
  }
  return best || [];
}

/** How long two level or two upright pieces run on top of each other. */
function overlap([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const level = Math.abs(ay - by) < 0.01, other = Math.abs(cy - dy) < 0.01;
  if (level !== other || Math.abs(level ? ay - cy : ax - cx) > 1) return 0;
  const [a, b, c, d] = level ? [ax, bx, cx, dx] : [ay, by, cy, dy];
  return Math.min(Math.max(a, b), Math.max(c, d)) - Math.max(Math.min(a, b), Math.min(c, d));
}

/**
 * A wire from a line drawn by hand. Corners that were drawn stay where they were drawn, on the
 * grid; a straight drag finds its way by itself.
 */
export function route(items, path, from, to) {
  const legs = [];
  const corners = simplify(path, GRID * 1.1);
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1], [bx, by] = corners[i], level = Math.abs(bx - ax) >= Math.abs(by - ay), long = distance(ax, ay, bx, by), last = legs[legs.length - 1];
    if (long < GRID * 1.3 && corners.length > 2) continue;
    // A slanted piece is no corner that was meant
    if (last?.level === level) { last.at = (last.at * last.long + (level ? (ay + by) / 2 : (ax + bx) / 2) * long) / (last.long + long); last.long += long; } else legs.push({ level, at: level ? (ay + by) / 2 : (ax + bx) / 2, long });
  }
  if (legs.length < 2) return connect(items, from, to);
  legs[0].at = legs[0].level ? from[1] : from[0];
  const end = legs[legs.length - 1], poly = [from];
  end.at = end.level ? to[1] : to[0];
  for (let i = 1; i < legs.length; i++) {
    const [a, b] = [legs[i - 1], legs[i]], keep = (leg) => (leg === legs[0] || leg === end ? leg.at : onGrid(leg.at));
    poly.push(a.level ? [keep(b), keep(a)] : [keep(a), keep(b)]);
  }
  return tidy([...poly, to]);
}

/** A wire whose first point goes to another place; the rest stays as far as possible. */
function pulled(items, poly, to) {
  if (poly.length === 2) return connect(items, to, poly[1]);
  const [a, b, ...rest] = poly, level = Math.abs(a[1] - b[1]) < 0.01;
  return tidy([to, level ? [b[0], to[1]] : [to[0], b[1]], ...rest]);
}

/**
 * Parts that change their place take the wires at their pins along.
 * `changes`: the new parts by id. The result contains them and the wires that follow.
 */
export function follow(items, changes) {
  const result = new Map(changes), pairs = [], after = items.map((i) => changes.get(i.id) || i);
  for (const item of items) {
    const next = changes.get(item.id);
    if (!next || isWire(item) || !isPart(item)) continue;
    if (isBlock(item)) {
      // Whatever touches the edge keeps its place on it, also when the block gets another size
      for (const wire of items) if (isWire(wire)) for (const p of [wire.poly[0], wire.poly[wire.poly.length - 1]]) if (sideOf(item, p)) { const to = [next.x + ((p[0] - item.x) / item.w) * next.w, next.y + ((p[1] - item.y) / item.h) * next.h]; if (!same(p, to)) pairs.push([p, to]); }
      continue;
    }
    const old = connections(item), now = connections(next);
    old.forEach((p, i) => now[i] && !same(p, now[i]) && pairs.push([p, now[i]]));
  }
  if (!pairs.length) return result;
  for (const wire of items) {
    if (!isWire(wire) || changes.has(wire.id)) continue;
    const a = pairs.find(([p]) => same(p, wire.poly[0])), b = pairs.find(([p]) => same(p, wire.poly[wire.poly.length - 1]));
    if (!a && !b) continue;
    let { poly } = wire;
    const others = after.filter((i) => i !== wire);
    if (a && b && Math.abs(a[1][0] - a[0][0] - b[1][0] + b[0][0]) < 0.01 && Math.abs(a[1][1] - a[0][1] - b[1][1] + b[0][1]) < 0.01) poly = poly.map(([x, y]) => [x + a[1][0] - a[0][0], y + a[1][1] - a[0][1]]);
    else {
      if (a) poly = pulled(others, poly, a[1]);
      if (b) poly = pulled(others, [...poly].reverse(), b[1]).reverse();
    }
    if (poly.length > 1) result.set(wire.id, wireOf(poly, wire));
  }
  return result;
}

/** A piece of a wire moved sideways; its neighbours become longer or shorter. */
export function slid(wire, index, dx, dy) {
  const { poly } = wire, [a, b] = [poly[index], poly[index + 1]], level = Math.abs(a[1] - b[1]) < 0.01, by = onGrid(level ? dy : dx), shift = ([x, y]) => (level ? [x, y + by] : [x + by, y]);
  const next = [...poly.slice(0, index), ...(index === 0 ? [a] : []), shift(a), shift(b), ...(index === poly.length - 2 ? [b] : []), ...poly.slice(index + 2)];
  return wireOf(tidy(next), wire);
}

export function segmentAt(wire, x, y) {
  let best = 0, closest = Infinity;
  for (let i = 1; i < wire.poly.length; i++) { const d = segmentDistance(x, y, ...wire.poly[i - 1], ...wire.poly[i]); if (d < closest) [best, closest] = [i - 1, d]; }
  return best;
}

/** How many lines leave a point. Three or more need a dot. */
function branches(items, p) {
  let count = 0, ends = 0;
  for (const item of items) {
    if (isWire(item)) {
      const n = item.poly.length - 1;
      if (same(item.poly[0], p) || same(item.poly[n], p)) { count++; ends++; } else if (item.poly.some((q, i) => i && segmentDistance(...p, ...item.poly[i - 1], ...q) < 0.6)) count += 2;
    } else if (isPart(item)) for (const q of connections(item)) if (same(q, p)) { count++; ends++; }
  }
  return ends ? count : 0;
}

/** Dots that are missing and dots that are no longer needed after a change, for one page. */
export function dots(before, after, color = "#1e1e1e") {
  const known = new Set(before), touched = after.filter((i) => !known.has(i) && (isWire(i) || isPart(i))), added = [], removed = new Set(), have = after.filter(isDot);
  const places = touched.flatMap((i) => (isWire(i) ? [i.poly[0], i.poly[i.poly.length - 1]] : connections(i)));
  // Something else may end on a wire that was changed
  for (const w of touched.filter(isWire)) for (const o of after) if (o !== w && (isWire(o) || isPart(o))) for (const p of isWire(o) ? [o.poly[0], o.poly[o.poly.length - 1]] : connections(o)) if (w.poly.some((q, i) => i && segmentDistance(...p, ...w.poly[i - 1], ...q) < 0.6)) places.push(p);
  for (const p of places) {
    if (have.some((d) => same(centre(d), p)) || added.some((d) => same(centre(d), p)) || branches(after, p) < 3) continue;
    added.push({ ...newFigure("node", color), id: uid(), x: p[0] - 12, y: p[1] - 12, ...(touched[0]?.p ? { p: touched[0].p } : {}) });
  }
  const kept = new Set(after);
  if (touched.length || before.some((i) => !kept.has(i) && (isWire(i) || isPart(i)))) for (const d of have) if (branches(after, centre(d)) < 3 && branches(before, centre(d)) >= 3) removed.add(d.id);
  return { added, removed };
}

/**
 * A part with two pins in one line that is held over a wire: it turns to the direction of the
 * wire and the wire is cut in two. Null if it does not fit.
 */
export function inline(items, part, reach = 14) {
  const pins = connections(part);
  if (pins.length !== 2) return null;
  const [cx, cy] = centre(part);
  for (const wire of items) {
    if (!isWire(wire)) continue;
    for (let i = 1; i < wire.poly.length; i++) {
      const [ax, ay] = wire.poly[i - 1], [bx, by] = wire.poly[i];
      if (segmentDistance(cx, cy, ax, ay, bx, by) > reach) continue;
      const level = Math.abs(ay - by) < 0.01;
      let fitting = part, [p, q] = pins;
      if ((Math.abs(p[1] - q[1]) < 0.6) !== level) { fitting = turned(part); [p, q] = connections(fitting); }
      if (Math.abs(level ? p[1] - q[1] : p[0] - q[0]) > 0.6) return null; // the pins are not in one line
      const [dx, dy] = level ? [0, ay - p[1]] : [ax - p[0], 0];
      fitting = { ...fitting, x: fitting.x + dx, y: fitting.y + dy };
      [p, q] = connections(fitting);
      const at = level ? 0 : 1, [from, to] = [wire.poly[i - 1][at], wire.poly[i][at]], along = Math.sign(to - from), [first, second] = (q[at] - p[at]) * along > 0 ? [p, q] : [q, p];
      if ((first[at] - from) * along < -0.6 || (to - second[at]) * along < -0.6) continue; // longer than the wire
      const left = tidy([...wire.poly.slice(0, i), first]), right = tidy([second, ...wire.poly.slice(i)]);
      return { part: fitting, wire, pieces: [left, right].filter((poly) => poly.length > 1).map((poly) => wireOf(poly, { ...wire, id: uid() })) };
    }
  }
  return null;
}

/** Parts such as resistors, whose two pins lie in one line, can be drawn within a wire. */
export function twoPins(part) {
  const pins = part ? connections(part) : [];
  return pins.length === 2 && (Math.abs(pins[0][0] - pins[1][0]) < 0.6 || Math.abs(pins[0][1] - pins[1][1]) < 0.6);
}

/**
 * A part in the middle of the longest straight piece of a wire that is being drawn. Null if there
 * is no room.
 */
const ALONG = new Set(["diode", "led", "photo", "zener", "schottky"]), AGAINST = new Set(["idc", "cccs"]);
export function within(poly, part, style = {}) {
  let best = -1, longest = 0;
  for (let i = 1; i < poly.length; i++) { const d = distance(...poly[i - 1], ...poly[i]); if (d > longest) [best, longest] = [i, d]; }
  const f = figure(part.fig) || { w: part.w, h: part.h };
  if (best < 0 || longest < Math.max(part.w, part.h) - 0.5) return null;
  const [a, b] = [poly[best - 1], poly[best]];
  let turnedPart = { ...part, r: 0, w: f.w, h: f.h, x: 0, y: 0 };
  for (let r = 0; r < 4; r++, turnedPart = turned(turnedPart)) {
    const [p, q] = connections(turnedPart), along = (q[0] - p[0]) * (b[0] - a[0]) + (q[1] - p[1]) * (b[1] - a[1]), across = Math.abs((q[0] - p[0]) * (b[1] - a[1]) - (q[1] - p[1]) * (b[0] - a[0]));
    // Diodes and arrows follow the pen; everything else stays as it is drawn in books (plus on top)
    const wanted = ALONG.has(part.fig) ? along > 0 : AGAINST.has(part.fig) ? along < 0 : r < 2;
    if (!wanted || across > 0.6 * longest) continue;
    // The first pin comes to a point of the grid on the wire
    const long = distance(...p, ...q), ux = Math.sign(b[0] - a[0]), uy = Math.sign(b[1] - a[1]), spare = Math.max(0, Math.round((longest - long) / 2 / GRID) * GRID), start = [a[0] + ux * spare, a[1] + uy * spare];
    if (spare + long > longest + 0.5) continue;
    const end = [start[0] + ux * long, start[1] + uy * long], first = along > 0 ? start : end, placed = { ...turnedPart, x: turnedPart.x + first[0] - p[0], y: turnedPart.y + first[1] - p[1] };
    const pieces = [tidy([...poly.slice(0, best), start]), tidy([end, ...poly.slice(best)])].filter((w) => w.length > 1).map((w) => wireOf(w, { ...style, id: uid() }));
    return { part: placed, pieces };
  }
  return null;
}

/** "R1", "R2" ...: the next free name for a part. */
export function nextName(items, id) {
  const letter = LETTERS[id];
  if (!letter) return "";
  const used = new Set(items.map((i) => i.cap && new RegExp(`^${letter}(\\d+)`).exec(i.cap)?.[1]).filter(Boolean).map(Number));
  let n = 1;
  while (used.has(n)) n++;
  return `${letter}${n}`;
}
const LETTERS = {
  res: "R", resiec: "R", resvar: "R", pot: "R", cap: "C", cappol: "C", ind: "L", indcore: "L", trafo: "T", diode: "D", led: "D", photo: "D", zener: "D", schottky: "D", npn: "Q", pnp: "Q", nmos: "M", pmos: "M", nmosl: "M", pmosl: "M",
  opamp: "U", opamp5: "U", vdc: "V", vac: "V", cell: "V", battery: "V", pulse: "V", idc: "I", vcvs: "E", cccs: "F", sw: "S", spdt: "S", push: "S", fuse: "F", lamp: "LA", crystal: "Y",
};

/** What most circuits are made of, for the bar with parts. */
export const COMMON = ["res", "cap", "ind", "vdc", "vac", "idc", "gnd", "vcc", "diode", "led", "sw", "npn", "nmos", "opamp", "and2", "or2", "not", "nand2", "nor2", "xor2", "dff", "mux2"].filter((id) => figure(id));

/** The middle port on each side of a part: [x, y, dx, dy] */
export function sidesOf(item) {
  const ports = portsOf(item);
  return [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => { const mine = ports.filter((p) => p[2] === dx && p[3] === dy).sort((a, b) => a[0] - b[0] || a[1] - b[1]); return mine[Math.floor((mine.length - 1) / 2)]; }).filter(Boolean);
}

const UPRIGHT = new Set(["gnd", "gndc", "gnds", "vcc", "antenna"]);
const touches = (a, b, room) => a.x < b.x + b.w + room && b.x < a.x + a.w + room && a.y < b.y + b.h + room && b.y < a.y + a.h + room;
/**
 * The next part, connected: `from` is a port [x, y, dx, dy]. It turns so that one of its pins looks
 * back, and moves aside if there is something already. Returns { part, wire }.
 */
export function nextTo(items, from, part, style = {}) {
  const [x, y, dx, dy] = from, back = (p) => p[2] === -dx && p[3] === -dy, parts = items.filter(isPart), gap = twoPins(part) || UPRIGHT.has(part.fig) ? 2 * GRID : 4 * GRID;
  let fitting = part;
  if (!UPRIGHT.has(part.fig)) for (let r = 0; r < 4 && !portsOf(fitting).some(back); r++) fitting = turned(fitting);
  const port = portsOf(fitting).find(back) || portsOf(fitting)[0] || [fitting.x + fitting.w / 2, fitting.y, 0, -1];
  // A ground always hangs down: the line goes aside first, then into its pin
  const to = back(port) ? [x + dx * gap, y + dy * gap] : [x + (dx || 1) * 3 * GRID, y + (port[3] < 0 ? 2 : -2) * GRID + dy * GRID];
  const placed = { ...fitting, x: fitting.x + to[0] - port[0], y: fitting.y + to[1] - port[1] }, wide = dx ? fitting.h : fitting.w;
  let shift = 0;
  for (const n of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5]) { shift = Math.ceil((n * (wide + 2 * GRID)) / GRID) * GRID; const there = { ...placed, x: placed.x + (dx ? 0 : shift), y: placed.y + (dx ? shift : 0) }; if (!parts.some((o) => touches(o, there, 4))) break; }
  const final = { ...placed, x: placed.x + (dx ? 0 : shift), y: placed.y + (dx ? shift : 0) }, end = [to[0] + (dx ? 0 : shift), to[1] + (dx ? shift : 0)], poly = connect([...items, final], [x, y], end);
  return { part: final, wire: poly.length > 1 ? wireOf(poly, { ...style, id: uid() }) : null };
}

/** Lines through the middle of other parts that a part is in line with: [["x", value] ...] */
export function guides(items, part) {
  const [cx, cy] = centre(part), found = [];
  for (const o of items) { if (!isPart(o) || o.id === part.id) continue; const [ox, oy] = centre(o); if (Math.abs(ox - cx) < 0.6) found.push(["x", cx, Math.min(o.y, part.y), Math.max(o.y + o.h, part.y + part.h)]); else if (Math.abs(oy - cy) < 0.6) found.push(["y", cy, Math.min(o.x, part.x), Math.max(o.x + o.w, part.x + part.w)]); }
  return found.slice(0, 6);
}
/** Blocks come into line with others by themselves if there is not much missing. */
export function lined(items, part) {
  if (!isBlock(part)) return part;
  const [cx, cy] = centre(part), near = (values, c) => values.filter((v) => Math.abs(v - c) <= 9).sort((a, b) => Math.abs(a - c) - Math.abs(b - c))[0], others = items.filter((o) => isPart(o) && o.id !== part.id && Math.hypot(centre(o)[0] - cx, centre(o)[1] - cy) < 900).map(centre), x = near(others.map((o) => o[0]), cx), y = near(others.map((o) => o[1]), cy);
  return { ...part, x: part.x + (x === undefined ? 0 : x - cx), y: part.y + (y === undefined ? 0 : y - cy) };
}
