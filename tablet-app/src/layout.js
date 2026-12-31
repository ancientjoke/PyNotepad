// Where the bars of a note are. A layout says for each bar at which edge or corner it is, how far
// from there, whether it stands or lies, and its size. Bars never cover each other: what was moved
// last keeps its place, the others go aside.

/** a: where it is held, l c r and t m b; v: standing; turns: it can stand as well as lie */
export const BARS = {
  title: { n: "Name", a: "lt", turns: true, always: true },
  actions: { n: "Menu", a: "rt", turns: true, always: true },
  tools: { n: "Tools", a: "ct", turns: true, always: true },
  options: { n: "Options", a: "ct", turns: true, always: true },
  position: { n: "Page and Zoom", a: "lb", turns: true },
  gadgets: { n: "Windows", a: "rb", turns: true },
  dock: { n: "Favorite Pens", a: "lm", v: 1, turns: true },
  rail: { n: "Bookmarks", a: "rm", v: 1, turns: true },
  parts: { n: "Parts", a: "lm", v: 1, turns: true },
  map: { n: "Overview", a: "lb" },
  // Bars with buttons that one chose; which ones is kept in `own` of the layout
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`own${i}`, { n: i === 1 ? "My Buttons" : `My Buttons ${i}`, a: "rm", v: 1, turns: true, own: true }])),
};
export const OWN = Object.keys(BARS).filter((id) => BARS[id].own);
const ORDER = Object.keys(BARS), EDGE = 10, GAP = 6;
export const SIZES = [[0.85, "S"], [1, "M"], [1.2, "L"]];

/** How one bar is set up in a layout for one way of holding the tablet. */
export const barOf = (layout, id) => ({ a: BARS[id].a, v: BARS[id].v || 0, x: 0, y: 0, s: 1, ...layout?.[id] });

/** Bars that lie at the top edge are one piece with it, see "roof" in the styles. */
const roofed = ({ id, bar, h }) => bar.a[1] === "t" && !bar.v && bar.y < 5 && h < 140 && !["map", "parts"].includes(id);

const base = (side, offset, size, room, edge = EDGE) => (side === "l" || side === "t" ? edge + offset : side === "r" || side === "b" ? room - EDGE - size - offset : (room - size) / 2 + offset);
const meet = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * `items`: [{ id, bar, w, h }] with the sizes on the screen. A bar can have `rows`: [{ x, y, w, h }] within
 * it, if it does not fill its corners; the name of the note may stand there. Returns { id: { x, y, w, h } }
 * and the height of the roof.
 */
export function place(items, area, blocked = []) {
  const placed = {}, taken = [...blocked];
  const sorted = [...items].sort((a, b) => roofed(b) - roofed(a) || (b.bar.n || 0) - (a.bar.n || 0) || ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  let roof = 0, closed = false;
  for (const one of sorted) {
    const { id, bar, w, h } = one, top = roofed(one) ? 0 : EDGE, rows = !top && one.rows ? one.rows : [{ x: 0, y: 0, w, h }];
    // Everything else stays below the whole width of the roof
    if (top && !closed) { closed = true; if (roof) taken.push({ x: 0, y: 0, w: area.w, h: roof }); }
    const inside = (v, size, room, edge = EDGE) => Math.max(edge, Math.min(v, room - EDGE - size));
    const x = inside(base(bar.a[0], bar.x, w, area.w), w, area.w), y = inside(base(bar.a[1], bar.y, h, area.h, top), h, area.h, top);
    const free = (px, py) => !rows.some((r) => taken.some((t) => meet({ x: px + r.x, y: py + r.y, w: r.w, h: r.h }, t, top ? GAP - 0.5 : -0.5)));
    let at = [x, y];
    if (!free(x, y)) {
      const near = (list, size, room, edge = EDGE) => list.filter((v) => v >= edge - 0.5 && v + size <= room - EDGE + 0.5);
      const xs = near([x, ...taken.flatMap((t) => [t.x - w - GAP, t.x + t.w + GAP])], w, area.w), ys = near([y, ...taken.flatMap((t) => [t.y - h - GAP, t.y + t.h + (top ? GAP : 0)])], h, area.h, top);
      const ways = xs.flatMap((px) => ys.map((py) => [px, py, Math.hypot(px - x, py - y)])).sort((a, b) => a[2] - b[2]);
      at = ways.find(([px, py]) => free(px, py)) || at;
    }
    placed[id] = { x: at[0], y: at[1], w, h };
    taken.push(...rows.map((r) => ({ x: at[0] + r.x, y: at[1] + r.y, w: r.w, h: r.h })));
    if (!top) roof = Math.max(roof, at[1] + h);
  }
  return Object.defineProperty(placed, "roof", { value: roof });
}

/** What a bar holds on to when it is let go somewhere: the nearest edges or the middle. */
export function anchorOf(rect, area, snap = 20) {
  const along = (from, size, room, [low, middle, high]) => {
    const ways = [[low, from - EDGE], [middle, from + size / 2 - room / 2], [high, room - EDGE - from - size]].sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]));
    return [ways[0][0], Math.abs(ways[0][1]) < snap ? 0 : Math.round(ways[0][1])];
  };
  const [h, x] = along(rect.x, rect.w, area.w, "lcr"), [v, y] = along(rect.y, rect.h, area.h, "tmb");
  return { a: h + v, x, y };
}

/** Bars turn by themselves where that fits: standing at the sides, lying above and below. */
export function turnAt(px, py, area, reach = 76) {
  const side = Math.min(px, area.w - px), end = Math.min(py, area.h - py);
  return side < reach && side < end ? 1 : end < reach ? 0 : null;
}

/** The part of the screen that bars at the edges take: [left, right, above, below] */
export function insets(rects, area) {
  let [left, right, above, below] = [0, 0, 0, 0];
  for (const { x, y, w, h } of rects) {
    const stands = h > w * 1.3;
    if (stands && x < 80) left = Math.max(left, x + w + 6);
    else if (stands && x + w > area.w - 80) right = Math.max(right, area.w - x + 6);
    else if (!stands && y < 90) above = Math.max(above, y + h);
    else if (!stands && y + h > area.h - 90 && w > area.w * 0.35) below = Math.max(below, area.h - y);
  }
  return [left, right, above, below];
}

const FLIP = { l: "r", r: "l", c: "c" };
const flipped = (layout) => Object.fromEntries(ORDER.map((id) => { const b = barOf(layout, id); return [id, { ...layout?.[id], a: FLIP[b.a[0]] + b.a[1], ...(b.x && b.a[0] === "c" ? { x: -b.x } : {}) }]; }));
const LEFT = { tools: { a: "lm", v: 1, n: 2 }, rail: { a: "rm" }, parts: { a: "rm" } };
export const PRESETS = [
  ["classic", "Classic", null],
  ["mirrored", "Mirrored", flipped({})],
  ["left", "Tools Left", LEFT],
  ["right", "Tools Right", flipped(LEFT)],
  ["below", "Tools Below", { tools: { a: "cb", n: 2 }, options: { own: 1, a: "ct", n: 1 } }],
  ["around", "All Around", { tools: { a: "lm", v: 1, n: 3 }, options: { own: 1, a: "cb", n: 2 }, gadgets: { a: "rm", v: 1, n: 1 }, rail: { a: "ct", v: 0 }, map: { a: "rb" }, parts: { a: "rm" } }],
  ["lecture", "Lecture", { own: { own1: ["record", "missed", "zoom", "definition", "exam", "pin", "todo"] }, own1: { a: "rm", v: 1, n: 1 }, rail: { a: "lm" } }],
  ["exercises", "Exercises", { own: { own1: ["next", "formula", "pin", "calc", "catalogue", "zoom", "paste"] }, own1: { a: "rm", v: 1, n: 1 }, rail: { a: "lm" } }],
  ["small", "Small", { tools: { a: "lm", v: 1, s: 0.85, n: 2 }, options: { own: 1, a: "ct", s: 0.85 }, title: { s: 0.85 }, actions: { s: 0.85 }, position: { off: 1 }, gadgets: { off: 1 }, rail: { off: 1 }, map: { off: 1 }, dock: { off: 1 } }],
];

/** Sizes of the bars for small pictures of a layout, in pixels of a real screen. */
const TYPICAL = { title: [180, 44], actions: [120, 44], tools: [640, 44], options: [420, 40], position: [190, 44], gadgets: [196, 44], dock: [50, 330], rail: [48, 48], map: [160, 110] };
export function sketch(layout, area) {
  const mine = Object.entries(layout?.own || {}).map(([id, list]) => { const bar = barOf(layout, id), long = 48 * list.length; return { id, bar, w: bar.v ? 58 : long, h: bar.v ? long : 50 }; });
  const items = Object.entries(TYPICAL).filter(([id]) => !barOf(layout, id).off && !["dock", "rail"].includes(id)).map(([id, [w, h]]) => {
    const bar = barOf(layout, id), joined = id === "options" && !bar.own, stands = bar.v && w > h;
    return joined ? null : { id, bar, w: (stands ? h : w) * bar.s, h: (stands ? Math.min(w, area.h - 130) : h) * bar.s };
  }).filter(Boolean);
  return place([...items, ...mine], area);
}

/** A ready layout for both ways of holding the tablet. Bars that are switched off stay off. */
export function readyLayout(preset, on = {}) {
  const one = () => { const { own, ...layout } = structuredClone(preset) || {}; for (const id of ["dock", "rail", "map"]) if (on[id] === false && layout[id]?.off === undefined) layout[id] = { ...layout[id], off: 1 }; return layout; };
  return { land: one(), port: one(), ...(preset?.own ? { own: structuredClone(preset.own) } : {}) };
}
