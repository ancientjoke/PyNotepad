// Symbols for circuits, digital logic and computer architecture.
//
// A figure is { n: name, g: group, w, h, d: path, f: filled path, k: how thick its lines are,
// t: [[text, x, y, size, align, bold]], flat: nothing can be connected }.
// Units are those of the page; connections lie on a grid of 12, so that parts and wires meet.
// Paths know M, L, H, V, Q, C and Z with absolute numbers, plus "O x y r" for a circle.
//
// They are listed in catalog/, by course and topic in courses.js.

import { FIGURES } from "./catalog/all.js";

export { FIGURES };
export const GROUPS = [...new Set(FIGURES.map((f) => f.g))];
const BY_ID = new Map(FIGURES.map((f) => [f.id, f]));
export const figure = (id) => BY_ID.get(id);
/** More figures, such as the illustrations that come with the catalogue. */
export function addFigures(list) { for (const f of list) if (!BY_ID.has(f.id)) { FIGURES.push(f); BY_ID.set(f.id, f); if (!GROUPS.includes(f.g)) GROUPS.push(f.g); } }
/** What a figure looks like: one of the library, or its own outline if it came from a drawing. */
export const shapeOf = (item) => item.own || BY_ID.get(item.fig);
export const GRID = 12;

// Drawing ---------------------------------------------------------------------------------------------

const parsed = new Map();
/** A path as a list of commands with absolute numbers. */
export function commands(d) {
  let list = parsed.get(d);
  if (!list) {
    list = (d.match(/[MLHVQCZO][^MLHVQCZO]*/g) || []).map((part) => [part[0], ...(part.slice(1).match(/-?[\d.]+/g) || []).map(Number)]);
    if (parsed.size < 500) parsed.set(d, list);
  }
  return list;
}

/** Trace a figure at the place, size and direction of an item: turned by r quarters, mirrored if m. */
export function traceFigure(item, d, path = new Path2D()) {
  const f = shapeOf(item), at = placeIn(item, f);
  let [x, y] = [0, 0];
  for (const [c, ...v] of commands(d)) {
    if (c === "Z") { path.closePath(); continue; }
    if (c === "O") {
      const [cx, cy] = at(v[0], v[1]), r = v[2] * at.scale;
      path.moveTo(cx + r, cy);
      path.arc(cx, cy, r, 0, Math.PI * 2);
      continue;
    }
    if (c === "H") v.push(y);
    if (c === "V") v.unshift(x);
    [x, y] = v.slice(-2);
    const p = [];
    for (let i = 0; i < v.length; i += 2) p.push(...at(v[i], v[i + 1]));
    if (c === "M") path.moveTo(...p);
    else if (c === "Q") path.quadraticCurveTo(...p);
    else if (c === "C") path.bezierCurveTo(...p);
    else path.lineTo(...p);
  }
  return path;
}

/** From the coordinates of a figure to those of the page. */
export function placeIn(item, f) {
  const turned = (item.r || 0) % 2, scale = item.w / (turned ? f.h : f.w);
  const at = (x, y) => {
    let [u, v] = [item.m ? f.w - x : x, y];
    for (let i = 0; i < (item.r || 0); i++) [u, v] = [(i % 2 ? f.w : f.h) - v, u];
    return [item.x + u * scale, item.y + v * scale];
  };
  at.scale = scale;
  return at;
}

export const newFigure = (id, color = "#1e1e1e") => {
  const f = figure(id), item = { t: "fig", x: 0, y: 0, w: f.w, h: f.h, c: color, w0: 1.6 };
  // An illustration takes everything along, so that the page does not depend on the catalogue
  return f.art ? { ...item, own: { w: f.w, h: f.h, d: f.d, parts: f.parts, t: f.t, flat: true, line: true } } : { ...item, fig: id };
};

/** A quarter to the right around the middle; connections stay on the grid. */
export function turned(item) {
  const cx = item.x + item.w / 2, cy = item.y + item.h / 2, snap = (v) => Math.round(v / GRID) * GRID;
  return { ...item, r: ((item.r || 0) + 1) % 4, w: item.h, h: item.w, x: snap(cx - item.h / 2), y: snap(cy - item.w / 2) };
}
