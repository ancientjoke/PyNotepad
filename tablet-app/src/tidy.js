// Tidy Up: handwriting that was written in a hurry gets straight lines, even gaps and letters of one
// size. Every stroke stays what it was, it is only moved, turned a little and made larger or smaller.

import { boundsOf } from "./ink.js";

const STEP = 3;
const sorted = (list) => [...list].sort((a, b) => a - b), at = (list, part) => sorted(list)[Math.min(list.length - 1, Math.floor(list.length * part))], median = (list) => at(list, 0.5);
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const join = (boxes) => { const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y)); return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }; };

/** The box of the middle of a line, without its width. */
function boxOf({ pts }) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i += STEP) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** How large one writes at a place: larger letters have larger gaps. */
const between = (a, b, H) => clamp((a.b.h + b.b.h) / 2, 0.85 * H, 1.9 * H);

/**
 * How far letters of one word are apart at most, in heights. Everybody writes differently, so the gaps
 * themselves tell: they fall into two groups, those within words and those between them.
 */
function reach(all, H) {
  const gaps = all.filter((a) => !a.small).map((a) => Math.min(...all.filter((b) => b !== a && !b.small && Math.abs(a.mid - b.mid) < 0.8 * H && b.b.x + b.b.w / 2 > a.b.x + a.b.w / 2).map((b) => Math.max(0, b.b.x - a.r) / between(a, b, H)))).filter((g) => g > 0.1 && g < 2.4).sort((a, b) => a - b); // strokes that touch are one letter and tell nothing
  let best = null;
  for (let i = 2; i <= gaps.length - 2; i++) {
    const low = gaps.slice(0, i), high = gaps.slice(i), mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, [m, n] = [mean(low), mean(high)], apart = (low.length * high.length * (n - m) ** 2) / gaps.length ** 2;
    if (n - m > 0.4 && (!best || apart > best.apart)) best = { apart, limit: (low.at(-1) + high[0]) / 2 };
  }
  return clamp(best?.limit ?? 0.6, 0.4, 0.95);
}

/** Strokes that belong together: letters of a word, dots, powers, a fraction with its bar, "=". */
function wordsOf(strokes, H) {
  const all = strokes.map((s) => { const b = boxOf(s); return { s, b, r: b.x + b.w, low: b.y + b.h, mid: b.y + b.h / 2, flat: b.h < 0.35 * H && b.w > 0.5 * H, small: Math.max(b.w, b.h) < 0.5 * H }; }).sort((a, b) => a.b.x - b.b.x), group = all.map((_, i) => i);
  const root = (i) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  const limit = reach(all, H), near = (a, b) => {
    const gap = Math.max(a.b.x, b.b.x) - Math.min(a.r, b.r), apart = Math.max(a.b.y, b.b.y) - Math.min(a.low, b.low);
    // Two strokes that lie on each other are parts of one letter, such as a Q and its tail
    if (gap < 0 && apart < 0 && gap * apart > 0.35 * Math.max(1, Math.min(a.b.w * a.b.h, b.b.w * b.b.h))) return true;
    if (gap < limit * between(a, b, H) && Math.abs(a.mid - b.mid) < (a.small || b.small ? 0.95 : 0.7) * H && apart < 0.25 * H) return !(a.flat && !b.flat && gap > 0.12 * H) && !(b.flat && !a.flat && gap > 0.12 * H);
    // Above or below each other: only what is small or flat holds on to something else
    return apart < 0.7 * H && (a.small || b.small ? gap < 0.35 * H : (a.flat || b.flat) && -gap > 0.3 * Math.min(a.b.w, b.b.w));
  };
  for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length && all[k].b.x < all[i].r + H; k++) if (near(all[i], all[k])) group[root(k)] = root(i);
  const words = new Map();
  all.forEach((e, i) => { const r = root(i); words.set(r, [...(words.get(r) || []), e]); });
  return [...words.values()].map((list) => {
    const box = join(list.map((e) => e.b)), tall = list.filter((e) => e.b.h >= 0.45 * H && !e.flat), full = tall.length > 0;
    const whole = tall.map((e) => e.b.h).filter((v) => v >= 0.6 * Math.max(...tall.map((e) => e.b.h))); // without small strokes of a letter, such as the tail of a Q
    // Tails of g and y hang below the line, so what lies higher counts more
    return { list, box, full, tall, base: full ? at(tall.map((e) => e.low), 0.35) : box.y + box.h / 2, size: full ? at(whole, 0.3) : 0, even: full && Math.max(...whole) < 1.3 * Math.min(...whole), limit };
  });
}

/** The word that the stroke with this id belongs to, out of the strokes around it. What is no handwriting stays alone. */
export function wordWith(strokes, id) {
  const boxes = strokes.map(boxOf), heights = boxes.filter((b) => b.h > 3).map((b) => b.h), alone = strokes.filter((s) => s.id === id);
  if (strokes.length < 2 || !heights.length) return alone;
  const H = Math.max(5, at(heights, 0.55)), ink = strokes.filter((s, i) => boxes[i].h < 4 * H && boxes[i].w < 16 * H);
  return wordsOf(ink, H).find((w) => w.list.some((e) => e.s.id === id))?.list.map((e) => e.s) || alone;
}

/** What makes a word as large as the others. Numbers and capitals alone are as high as a "d", not as an "a". */
const towards = ({ size, even }, T) => { const [low, high] = [T / size, (1.42 * T) / size]; return even && Math.abs(Math.log(high)) < Math.abs(Math.log(low)) ? high : low; };

/** How much a word climbs or falls: the middle of all slopes between its letters. */
function slopeOf({ tall, box }, H) {
  if (tall.length < 3 || box.w < 2.2 * H) return 0;
  const slopes = [];
  for (let i = 0; i < tall.length; i++) for (let k = i + 1; k < tall.length; k++) { const dx = tall[k].b.x + tall[k].b.w / 2 - tall[i].b.x - tall[i].b.w / 2; if (Math.abs(dx) > 0.9 * H) slopes.push((tall[k].low - tall[i].low) / dx); }
  const angle = slopes.length ? Math.atan(median(slopes)) : 0;
  return Math.abs(angle) < 0.018 ? 0 : clamp(angle, -0.26, 0.26);
}

/**
 * `strokes` of handwriting, `rule`: the distance of the lines on ruled paper, or 0. Returns a map from
 * ids to the strokes as they are afterwards; drawings and what is too large stay as they are.
 */
export function tidied(strokes, rule = 0) {
  const boxes = strokes.map(boxOf), heights = boxes.filter((b) => b.h > 3).map((b) => b.h), result = new Map();
  if (strokes.length < 2 || !heights.length) return result;
  const H = Math.max(5, at(heights, 0.55)), ink = strokes.filter((s, i) => boxes[i].h < 4 * H && boxes[i].w < 16 * H), words = wordsOf(ink, H), lines = [];
  // From left to right each word goes on with the line that it continues best
  for (const w of words.filter((o) => o.full).sort((a, b) => a.box.x - b.box.x)) {
    const last = (l) => l.at(-1), best = lines.map((l) => [l, Math.abs(last(l).base - w.base)]).filter(([l, d]) => d < 1.6 * H && last(l).box.x + last(l).box.w < w.box.x + 0.3 * Math.min(w.box.w, last(l).box.w)).sort((a, b) => a[1] - b[1])[0];
    if (best) best[0].push(w); else lines.push([w]);
  }
  if (!lines.length) return result;
  /** The height of a line at a place, between the words beside it. */
  const baseAt = (line, x) => { const before = line.filter((w) => w.full && w.box.x <= x).at(-1), after = line.find((w) => w.full && w.box.x > x); return before && after ? (before.base + after.base) / 2 : (before || after).base; };
  for (const w of words.filter((o) => !o.full)) { const x = w.box.x + w.box.w / 2, best = lines.map((l) => [l, Math.abs(baseAt(l, x) - 0.5 * H - w.base)]).sort((a, b) => a[1] - b[1])[0]; if (best[1] < 1.3 * H) best[0].push(w); }
  for (const l of lines) l.sort((a, b) => a.box.x - b.box.x);
  const own = (l) => median(l.filter((w) => w.full).map((w) => w.base));
  lines.sort((a, b) => own(a) - own(b));

  const sizes = lines.flat().filter((w) => w.full).flatMap((w) => w.tall.map(() => w.size)), T = median(sizes), left = Math.min(...lines.map((l) => l[0].box.x));
  const gaps = lines.flatMap((l) => l.slice(1).map((w, i) => w.box.x - l[i].box.x - l[i].box.w)).filter((g) => g > 0 && g < 4.5 * H), least = T * Math.max(1.05, 1.4 * words[0].limit), even = clamp(gaps.length ? median(gaps) : 0, least, 1.6 * T);
  const bases = lines.map(own), pitches = bases.slice(1).map((b, i) => b - bases[i]), P = pitches.length ? median(pitches) : 2 * T, pitch = rule ? Math.max(1, Math.ceil((Math.max(1.3 * T, P) - 0.4 * rule) / rule)) * rule : Math.max(1.55 * T, P);
  let base = rule ? Math.round(bases[0] / rule) * rule - 1.5 : bases[0];
  lines.forEach((line, n) => {
    if (n) base += pitch * clamp(Math.round(pitches[n - 1] / P), 1, 3);
    const indent = line[0].box.x - left;
    let x = left + (indent < 2.5 * H ? 0 : indent);
    line.forEach((w, i) => {
      const last = line[i - 1], gap = last ? w.box.x - last.box.x - last.box.w : 0;
      // A wide gap is meant, such as between two columns; a comma stays close to its word
      // A gap that is only just one may be inside of a word: it is not made wider
      const part = last && gap / Math.max(1, ((last.size || H) + (w.size || H)) / 2);
      if (last) x += gap > 4.5 * H ? gap : !w.full && w.box.w < 0.4 * H ? clamp(gap, 0.1 * T, even) : part < 1.4 * w.limit ? Math.min(even, Math.max(0.1, part) * T) : even;
      const certain = w.tall.length > 2, factor = w.full ? clamp(towards(w, T) ** 0.85, certain ? 0.6 : 0.8, certain ? 1.7 : 1.25) : 1, k = Math.abs(factor - 1) < 0.05 ? 1 : factor, angle = w.full ? slopeOf(w, H) : 0;
      const [cx, cy] = [w.box.x + w.box.w / 2, w.base], [cos, sin] = [Math.cos(-angle) * k, Math.sin(-angle) * k], to = w.full ? base : base + w.base - baseAt(line, cx);
      const turned = w.list.map(({ s }) => { const pts = Float32Array.from(s.pts); for (let p = 0; p < pts.length; p += STEP) { const dx = s.pts[p] - cx, dy = s.pts[p + 1] - cy; pts[p] = dx * cos - dy * sin; pts[p + 1] = dx * sin + dy * cos; } return { s, pts }; });
      // After turning, the letters decide again where the line is
      const tall = new Set(w.tall.map((e) => e.s)), lows = turned.filter((t) => tall.has(t.s)).map((t) => { const b = boxOf(t); return b.y + b.h; }), low = w.full ? at(lows, 0.35) : 0, box = join(turned.map(boxOf));
      for (const { s, pts } of turned) { for (let p = 0; p < pts.length; p += STEP) { pts[p] += x - box.x; pts[p + 1] += to - low; } result.set(s.id, { ...s, pts }); }
      x += box.w;
    });
  });
  return result;
}

/** What a highlighter covered is covered again afterwards. `before` and `after`: maps from ids to strokes. */
export function remarked(markers, before, after) {
  const result = new Map();
  for (const m of markers) {
    const b = boundsOf(m), inside = [...before.values()].filter((s) => { const o = boundsOf(s), x = o.x + o.w / 2, y = o.y + o.h / 2; return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h && after.has(s.id); });
    if (!inside.length) continue;
    const was = join(inside.map((s) => boundsOf(s))), now = join(inside.map((s) => boundsOf(after.get(s.id)))), k = was.w > 2 ? now.w / was.w : 1, pts = Float32Array.from(m.pts), dy = now.y + now.h / 2 - was.y - was.h / 2;
    for (let p = 0; p < pts.length; p += STEP) { pts[p] = now.x + (pts[p] - was.x) * k; pts[p + 1] += dy; }
    result.set(m.id, { ...m, pts });
  }
  return result;
}
