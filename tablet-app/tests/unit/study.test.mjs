// Tidy Up, folds, marks and highlighted pieces: nothing gets lost, and everything lands where it belongs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { nextLine } from "../../src/boxes.js";
import { Doc } from "../../src/doc.js";
import { all, closed, contentOf, countOf, folded, foldsIn, followed, opened, unfolded, words } from "../../src/fold.js";
import { boundsOf, moved } from "../../src/ink.js";
import { highlighted, lineBeside, marked, markFor, MARKS } from "../../src/pieces.js";
import { filesOf } from "../../src/store.js";
import { remarked, tidied } from "../../src/tidy.js";
import { cloned } from "../../src/versions.js";

let n = 0, seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), pen = (pts, p) => ({ id: `t${++n}`, t: "pen", c: "#1e1e1e", w: 2, k: "ball", pts: Float32Array.from(pts.flatMap(([x, y]) => [x, y, 0.5])), ...(p ? { p } : {}) });
/** A letter as high as `h`, with an arch, so that it has a size and a baseline. */
const letter = (x, base, h, p) => pen([[x, base - h], [x, base], [x + h * 0.35, base - h * 0.8], [x + h * 0.6, base]], p);
/** Words as they come in a hurry, with small and tall letters: every one has its own size and height, and climbs or falls. */
const word = (x, base, count, h, slope = 0) => Array.from({ length: count }, (_, i) => letter(x + i * h * 0.95, base + i * h * 0.95 * slope, i % 3 === 1 ? h * 1.42 : h));
const ends = (s) => { let low = -Infinity, high = Infinity; for (let i = 1; i < s.pts.length; i += 3) { low = Math.max(low, s.pts[i]); high = Math.min(high, s.pts[i]); } return [high, low]; };
const spread = (list) => Math.max(...list) - Math.min(...list), board = (items) => new Doc({ id: "b", kind: "board" }, { layout: "board", pages: [], items }), book = (items, pages = 2, paper = "lined") => new Doc({ id: "n", kind: "notebook" }, { layout: "pages", pages: Array.from({ length: pages }, (_, i) => ({ id: `p${i + 1}`, w: 595, h: 842, paper })), items });
const look = (items) => items.map((i) => `${i.id}:${Math.round(boundsOf(i).x)},${Math.round(boundsOf(i).y)}`).sort();

test("tidy up: one baseline for a line, letters of one size, even gaps", () => {
  const first = [word(0, 100, 5, 14, -0.06), word(110, 92, 4, 9, 0.08), word(190, 106, 4, 18)], second = [word(20, 160, 4, 10, 0.1), word(95, 170, 5, 15, -0.05)], strokes = [...first, ...second].flat(), after = tidied(strokes), get = (w) => w.map((s) => after.get(s.id));
  assert.equal(after.size, strokes.length); assert.ok([...after.values()].every((s) => s.pts.length === 12 && s.w === 2 && s.pts.every(Number.isFinite)));
  for (const line of [first, second]) { const lows = line.flatMap((w) => get(w).map((s) => ends(s)[1])); assert.ok(spread(lows) < 3.5, `${spread(lows)} instead of ${spread(line.flat().map((s) => ends(s)[1]))}`); }
  const sizes = [...first, ...second].map((w) => { const [s] = get(w), [a, b] = ends(s); return b - a; }); assert.ok(Math.max(...sizes) / Math.min(...sizes) < 1.25, String(sizes));
  const box = (w) => { const b = get(w).map(boundsOf); return [Math.min(...b.map((o) => o.x)), Math.max(...b.map((o) => o.x + o.w))]; }, gaps = [box(first[1])[0] - box(first[0])[1], box(first[2])[0] - box(first[1])[1], box(second[1])[0] - box(second[0])[1]]; assert.ok(gaps.every((g) => g > 2) && spread(gaps) < 2, String(gaps)); assert.ok(Math.abs(box(first[0])[0] - box(second[0])[0]) < 1, "both lines begin at the same place");
  // Once more changes hardly anything; on ruled paper the lines are on the rules
  const again = tidied([...after.values()]); for (const s of after.values()) { const [a, b] = [boundsOf(again.get(s.id)), boundsOf(s)]; assert.ok(Math.abs(a.y - b.y) < 3.5 && Math.abs(a.x - b.x) < 12, `${a.x - b.x} ${a.y - b.y}`); }
  for (const w of [first[0], second[1]]) for (const s of w) { const low = ends(tidied(strokes, 24).get(s.id))[1]; assert.ok(Math.abs(((low + 1.5) % 24) - 0) < 1.6 || Math.abs(((low + 1.5) % 24) - 24) < 1.6, String(low)); }
});

test("tidy up: what belongs together stays together, drawings stay as they are", () => {
  const a = word(0, 100, 5, 14), dot = pen([[16, 82], [16.5, 82.5]]), power = pen([[72, 84], [75, 90], [70, 92]]), big = pen([[300, 20], [420, 240], [300, 240], [300, 20]]), b = word(110, 100, 4, 14), after = tidied([...a, dot, power, big, ...b]);
  assert.equal(after.has(big.id), false); const was = boundsOf(dot).y - boundsOf(a[1]).y, now = boundsOf(after.get(dot.id)).y - boundsOf(after.get(a[1].id)).y; assert.ok(Math.abs(was - now) < 1, `${was} ${now}`);
  // Two columns keep their distance; a single stroke or nothing is no writing
  const far = word(600, 103, 4, 14), two = tidied([...a, ...far]); assert.ok(boundsOf(two.get(far[0].id)).x > 560); assert.equal(tidied([a[0]]).size, 0); assert.equal(tidied([]).size, 0);
  // A highlighter follows what it covered
  const mark = { id: "m", t: "marker", c: "#ffe600", w: 16, pts: Float32Array.from([-4, 93, 0.5, 70, 93, 0.5]) }, messy = [...word(0, 100, 5, 14, 0.1), ...word(120, 90, 4, 9)], tidy = tidied(messy), moved_ = remarked([mark], new Map(messy.map((s) => [s.id, s])), tidy).get("m"), cover = boundsOf(moved_), over = messy.slice(0, 5).map((s) => boundsOf(tidy.get(s.id))); assert.ok(over.every((o) => o.x + o.w / 2 > cover.x && o.x + o.w / 2 < cover.x + cover.w && o.y + o.h / 2 > cover.y && o.y + o.h / 2 < cover.y + cover.h));
  // Anything may come: no stroke is lost or becomes nonsense
  for (let k = 0; k < 60; k++) { const mess = Array.from({ length: 2 + Math.floor(rnd() * 50) }, () => { const [x, y, s] = [rnd() * 500, rnd() * 300, rnd() * 40]; return pen(Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => [x + rnd() * s, y + rnd() * s])); }); const out = tidied(mess, pickRule(k)); for (const [id, s] of out) assert.ok(mess.some((m) => m.id === id) && s.pts.every(Number.isFinite)); }
});
const pickRule = (k) => [0, 24, 18][k % 3];

const lines = (x, y, count, p, gap = 30) => Array.from({ length: count }, (_, i) => [letter(x, y + i * gap, 14, p), letter(x + 16, y + i * gap, 14, p), letter(x + 32, y + i * gap, 14, p)]).flat();

test("folding: away and back again, exactly as it was", () => {
  const head = lines(0, 100, 1), rest = lines(20, 140, 3), after = lines(0, 250, 2), beside = lines(500, 180, 1), doc = board([...head, ...rest, ...after, ...beside]), before = look(doc.items), made = folded(doc, [...head, ...rest]);
  assert.equal(words(made.fold.n !== undefined ? made.items.find((i) => i.t === "fold") : {}), "3 lines"); assert.equal(made.items.length, 1 + 3 + 6 + 3); doc.apply({ items: made.items });
  const [fold] = foldsIn(doc), up = (i) => boundsOf(doc.items.find((o) => o.id === i.id)).y; assert.equal(fold.v[0].length, 9); assert.ok(up(after[0]) < boundsOf(after[0]).y - 60 && up(after[0]) > fold.y + fold.h, "what is below moved up, but not onto the heading"); assert.equal(up(beside[0]), boundsOf(beside[0]).y, "the column beside it stays");
  const back = opened(doc, fold); assert.equal(back.pages, null); assert.deepEqual(look(back.items.filter((i) => i.t !== "fold")), before);
  // Moved while it was closed: everything comes back relative to its heading
  doc.apply({ items: doc.items.map((i) => moved(i, 30, 50)) }); const moved_ = opened(doc, foldsIn(doc)[0]).items.find((i) => i.id === rest[0].id); assert.ok(Math.abs(boundsOf(moved_).x - boundsOf(rest[0]).x - 30) < 0.01 && Math.abs(boundsOf(moved_).y - boundsOf(rest[0]).y - 50) < 0.01);
  // The fold goes, its content stays and is free again
  const free = unfolded(doc, foldsIn(doc)[0]); assert.ok(free.items.every((i) => i.t !== "fold" && i.fo === undefined)); assert.equal(free.items.length, 9 + 12);
});

test("folding: what was written into an open one belongs to it, and folds in folds", () => {
  const head = lines(0, 100, 1), rest = lines(20, 140, 2), doc = board([...head, ...rest]); doc.apply({ items: folded(doc, doc.items).items }); doc.apply({ items: opened(doc, foldsIn(doc)[0]).items }); doc.add(lines(20, 200, 1)); doc.add(lines(20, 420, 1));
  assert.equal(contentOf(doc, foldsIn(doc)[0]).length, 9, "the next line, but not what is far below"); doc.apply({ items: closed(doc, foldsIn(doc)[0]).items }); assert.equal(foldsIn(doc)[0].v[0].length, 9); assert.equal(foldsIn(doc)[0].n, 3);
  // However often it opens and closes, what comes after it stays outside
  const text = lines(20, 232, 1); doc.add(text); for (let k = 0; k < 4; k++) { const [f] = foldsIn(doc); doc.apply({ items: (f.open ? closed : opened)(doc, f).items }); if (!foldsIn(doc)[0].open) assert.equal(foldsIn(doc)[0].v[0].length, 9, `${k}`); if (k === 1) doc.add(lines(20, 215, 1).slice(0, 0)); } assert.ok(text.every((i) => doc.items.some((o) => o.id === i.id && !o.fo))); doc.remove(new Set(text.map((i) => i.id))); if (foldsIn(doc)[0].open) doc.apply({ items: closed(doc, foldsIn(doc)[0]).items });
  // A closed one inside of another one; the files of pictures in it are still known
  const outer = lines(0, 40, 1), picture = { id: "pic", t: "image", file: "f1", x: 20, y: 300, w: 60, h: 40 }; doc.add([...outer, picture]); const inner = foldsIn(doc)[0]; doc.apply({ items: folded(doc, doc.items.filter((i) => i.t !== "fold")).items.filter((i) => i.id !== "none") });
  assert.ok(foldsIn(doc).length >= 1 && inner); const nested = { ...picture, id: "deep", file: "f2" }, nest = [{ id: "a", t: "fold", x: 0, y: 0, w: 9, h: 9, v: [[{ id: "b", t: "fold", x: 0, y: 0, w: 9, h: 9, v: [[nested]] }]] }]; assert.deepEqual([...filesOf({ pages: [], items: nest })], ["f2"]);
  assert.deepEqual(countOf([...lines(0, 0, 2), picture]), { n: 2, m: 1 }); assert.equal(folded(board(head), head), null, "a heading alone does not fold");
});

test("folding on a page: what has no room any more goes to a new one, and all at once", () => {
  const doc = book([...lines(60, 100, 1, "p1"), ...lines(60, 140, 4, "p1"), ...lines(60, 300, 1, "p1"), ...lines(60, 340, 3, "p1"), ...lines(60, 480, 11, "p1")]), before = look(doc.items), part = (a, b) => doc.items.filter((i) => boundsOf(i).y > a && boundsOf(i).y < b && i.t !== "fold");
  doc.apply({ items: folded(doc, part(80, 250)).items }); const second = doc.items.filter((i) => i.t === "pen" && !i.fo).sort((a, b) => boundsOf(a).y - boundsOf(b).y).slice(3, 15); doc.apply({ items: folded(doc, second).items }); assert.equal(foldsIn(doc).length, 2);
  const open = all(doc, true); assert.deepEqual(look(open.items.filter((i) => i.t !== "fold")), before); assert.equal(open.pages.length, 2); assert.equal(all(doc, false).items.length, doc.items.length);
  // Meanwhile the free space was used: then the end of the page moves on to a new one
  const low = Math.max(...doc.items.map((i) => boundsOf(i).y + boundsOf(i).h)); doc.add(lines(60, low + 40, 3, "p1")); const full = all(doc, true); assert.equal(full.pages.length > 2, true); const sheet = new Map(full.pages.map((p) => [p.id, p])); for (const i of full.items) assert.ok(boundsOf(i).y + boundsOf(i).h <= sheet.get(i.p).h + 1 && boundsOf(i).y > 0);
  assert.equal(full.items.filter((i) => i.t === "pen").length, doc.items.filter((i) => i.t === "pen").length + foldsIn(doc).reduce((s, f) => s + f.v[0].length, 0));
});

/** What a tap on the triangle does. */
const toggle = (doc, fold) => { const { items, pages } = (fold.open ? closed : opened)(doc, fold); doc.apply({ items, ...(pages ? { pages } : {}) }); };
const sound = (doc, strokes, note) => {
  const pages = new Map(doc.pages.map((p) => [p.id, p])), deep = (list) => list.flatMap((i) => [i, ...deep(i.v?.[0] || [])]), ids = deep(doc.items).map((i) => i.id); assert.equal(new Set(ids).size, ids.length, `${note}: every name once`); assert.equal(deep(doc.items).filter((i) => i.t === "pen").length, strokes, `${note}: nothing is lost`);
  for (const i of doc.items) { const b = boundsOf(i), p = pages.get(i.p); assert.ok(p && b.y >= 0 && b.y + b.h <= p.h + 1, `${note}: ${i.t} at ${Math.round(b.y)} to ${Math.round(b.y + b.h)}`); }
};

test("folding on a page: the content of a fold that was pushed down has room as well", () => {
  const doc = book([...lines(60, 80, 9, "p1"), ...lines(60, 360, 9, "p1"), ...lines(60, 640, 5, "p1")]), before = look(doc.items), part = (a, b) => doc.items.filter((i) => i.t === "pen" && !i.fo && boundsOf(i).y > a && boundsOf(i).y < b);
  doc.apply({ items: folded(doc, part(340, 620)).items }); const second = foldsIn(doc)[0].id; doc.apply({ items: folded(doc, part(40, 340)).items }); const first = foldsIn(doc).find((f) => f.id !== second).id, get = (id) => foldsIn(doc).find((f) => f.id === id), start = look(doc.items); assert.equal(doc.pages.length, 2);
  // More is written at the end while both are closed, so that not everything fits any more
  const low = Math.max(...doc.items.map((i) => boundsOf(i).y + boundsOf(i).h)); doc.add(lines(60, low + 36, 8, "p1")); const shut = look(doc.items), strokes = 69 + 24;
  for (const order of [[first, second, first, second], [first, second, second, first], [second, first, second, first], [second, first, first, second]]) {
    for (const [k, id] of order.entries()) { toggle(doc, get(id)); sound(doc, strokes, `${order.indexOf(id)} ${k}`); }
    assert.deepEqual(look(doc.items), shut, "closed again, everything is where it was"); assert.equal(doc.pages.length, 2, "and the new pages are gone");
  }
  // The strokes of one line are never on two pages
  toggle(doc, get(first)); toggle(doc, get(second)); const ys = new Map(); for (const i of doc.items.filter((o) => o.t === "pen")) { const key = `${i.p} ${Math.round(boundsOf(i).y)}`; ys.set(key, (ys.get(key) || 0) + 1); } assert.ok([...ys.values()].every((v) => v === 3), JSON.stringify([...ys])); assert.ok(doc.pages.length > 2); assert.equal(before.length, 69); assert.ok(start.length);
});

test("folds in random order on pages, with more writing in between", () => {
  for (let round = 0; round < 25; round++) {
    const doc = book([0, 1, 2, 3].flatMap((k) => lines(60, 70 + k * 190, 6, "p1", 28))); let strokes = 72;
    for (const k of [3, 2, 1, 0]) { const made = folded(doc, doc.items.filter((i) => i.t === "pen" && !i.fo && boundsOf(i).y > 40 + k * 190 && boundsOf(i).y < 225 + k * 190)); doc.apply({ items: made.items }); } assert.equal(foldsIn(doc).length, 4); sound(doc, strokes, "made");
    for (let n = 0; n < 24; n++) { const list = foldsIn(doc), f = list[Math.floor(rnd() * list.length)]; if (rnd() < 0.15) { const page = doc.pages[Math.floor(rnd() * doc.pages.length)], end = Math.max(40, ...doc.itemsOn(page.id).map((i) => boundsOf(i).y + boundsOf(i).h)); if (end < 780) { doc.add(lines(60, end + 30, 1, page.id)); strokes += 3; } } else toggle(doc, f); sound(doc, strokes, `${round} ${n}`); }
    const shut = all(doc, false); doc.apply(shut); sound(doc, strokes, "all closed"); const open = all(doc, true); doc.apply(open); sound(doc, strokes, "all open"); assert.ok(foldsIn(doc).every((f) => f.open));
  }
});

test("folds made anywhere, also on pages that came from another fold", () => {
  for (let round = 0; round < 40; round++) {
    const doc = book(Array.from({ length: 22 }, (_, i) => lines(60 + (i % 3) * 20, 70 + i * 34, 1, "p1")).flat(), 2, round % 2 ? "lined" : "blank");
    for (let n = 0; n < 30; n++) {
      const list = foldsIn(doc); if (list.length && rnd() > 0.3) { const f = list[Math.floor(rnd() * list.length)]; if (!f.open || contentOf(doc, f).length) toggle(doc, f); }
      else { const ink = doc.itemsOn(doc.pages[Math.floor(rnd() * doc.pages.length)].id); if (!ink.length) continue; const y = boundsOf(ink[Math.floor(rnd() * ink.length)]).y, made = folded(doc, ink.filter((i) => boundsOf(i).y >= y - 2 && boundsOf(i).y < y + 40 + rnd() * 200)); if (made) doc.apply({ items: made.items, ...(made.pages ? { pages: made.pages } : {}) }); }
      sound(doc, 66, `${round} ${n}`);
    }
  }
});

test("folds in folds, and a heading that is folded twice", () => {
  const doc = book(Array.from({ length: 12 }, (_, i) => lines(60 + (i % 4 ? 20 : 0), 80 + i * 30, 1, "p1")).flat()), before = look(doc.items), from = (a, b) => doc.items.filter((i) => boundsOf(i).y > 60 + a * 30 && boundsOf(i).y < 60 + b * 30), only = () => foldsIn(doc)[0], make = (list) => { const m = folded(doc, list); doc.apply({ items: m.items, ...(m.pages ? { pages: m.pages } : {}) }); return m.fold.id; };
  // The inner one first, and it is open when the outer one is made around it
  const inner = make(from(4, 8)); toggle(doc, only()); const outer = make(from(0, 12)); assert.equal(foldsIn(doc).length, 1); assert.equal(only().id, outer); assert.equal(words(only()), "11 lines"); assert.equal(only().v[0].find((i) => i.id === inner).n, 3, "what was chosen, not the line below it"); sound(doc, 36, "outer");
  toggle(doc, only()); assert.deepEqual(foldsIn(doc).map((f) => [f.id === inner, f.open]).sort(), [[false, true], [true, false]]); const all_ = all(doc, true); assert.deepEqual(look(all_.items.filter((i) => i.t !== "fold")), before); doc.apply(all_); toggle(doc, foldsIn(doc).find((f) => f.id === outer)); assert.equal(doc.items.length, 4, "the open inner one went along");
  // Made inside of an open one, it belongs to that one
  doc.apply(all(doc, true)); const third = make(from(8, 12)); assert.equal(foldsIn(doc).find((f) => f.id === third).fo, outer); toggle(doc, foldsIn(doc).find((f) => f.id === outer)); assert.equal(foldsIn(doc).length, 1); assert.equal(doc.items.length, 4); doc.apply(all(doc, true)); assert.deepEqual(look(doc.items.filter((i) => i.t !== "fold")), before);
  // A heading has one fold: what it had and what is chosen now
  const plain = book(lines(60, 80, 6, "p1")), part = (b) => plain.items.filter((i) => boundsOf(i).y < b); plain.apply({ items: folded(plain, part(150)).items }); plain.apply({ items: folded(plain, plain.items.filter((i) => boundsOf(i).y < 160)).items }); assert.equal(foldsIn(plain).length, 1); assert.ok(foldsIn(plain)[0].n > 2); plain.apply(all(plain, true)); assert.equal(plain.items.length, 19);
});

test("a fold goes with its heading", () => {
  const doc = board([...lines(0, 100, 1), ...lines(20, 140, 2), ...lines(0, 240, 1)]), head = doc.items.slice(0, 3), before = look(doc.items); doc.apply({ items: folded(doc, doc.items.slice(0, 9)).items }); const changes = new Map(head.map((i) => [i.id, moved(i, 12, -9)])), next = followed(foldsIn(doc), changes, doc.items), [f] = next.values(); assert.equal(next.size, 1); assert.equal(followed(foldsIn(doc), new Map(), doc.items).size, 0);
  doc.replace(new Map([...changes, ...next])); toggle(doc, foldsIn(doc)[0]); const at = (i) => boundsOf(doc.items.find((o) => o.id === i)); assert.ok(Math.abs(at("" + head[0].id).x - f.x - 26) < 1); assert.equal(look(doc.items.filter((i) => i.fo)).every((l) => { const [id, xy] = l.split(":"), [x, y] = xy.split(",").map(Number), [a, b] = before.find((o) => o.startsWith(`${id}:`)).split(":")[1].split(",").map(Number); return Math.abs(x - a - 12) < 1.1 && Math.abs(y - b + 9) < 1.1; }), true);
});

test("a copy of a fold is on its own", () => {
  const doc = board([...lines(0, 100, 1), ...lines(20, 140, 3)]); doc.apply({ items: folded(doc, doc.items).items }); doc.add(cloned(doc.items.map((i) => moved(i, 400, 0)))); const [a, b] = foldsIn(doc), ids = (f) => f.v[0].map((i) => i.id); assert.equal(new Set([...ids(a), ...ids(b)]).size, 18);
  toggle(doc, a); toggle(doc, b); doc.add(cloned(doc.items.map((i) => moved(i, 0, 600)))); assert.equal(foldsIn(doc).length, 4); for (const f of foldsIn(doc)) assert.equal(contentOf(doc, f).length, 9); toggle(doc, foldsIn(doc)[3]); assert.equal(doc.items.filter((i) => i.t === "pen").length, 48 - 9);
});

test("marks and highlighted pieces find their lines", () => {
  const a = lines(100, 100, 1, "p1"), b = lines(100, 140, 1, "p1"), c = lines(100, 180, 1, "p1"), d = lines(100, 200, 1, "p2"), marker = (x, y, w, p, color = "#ffe600") => ({ id: `m${++n}`, t: "marker", c: color, w: 16, p, pts: Float32Array.from([x, y, 0.5, x + w, y, 0.5]) });
  const doc = book([...a, ...b, ...c, ...d, marker(96, 93, 50, "p1"), marker(96, 173, 50, "p1"), marker(96, 193, 50, "p2", "#a5f28f")]), pieces = highlighted(doc);
  assert.deepEqual(pieces.map((p) => [p.page, p.c, p.items.length]), [["p1", "#ffe600", 3], ["p1", "#ffe600", 3], ["p2", "#a5f28f", 3]], "a line in between that is not marked parts them"); assert.deepEqual(new Set(pieces[1].items.map((i) => i.id)), new Set(c.map((i) => i.id)));
  // Two lines right below each other are one piece; on a PDF the place itself is taken
  const close = book([...lines(100, 100, 2, "p1", 20), marker(96, 93, 50, "p1"), marker(96, 113, 50, "p1")]); assert.deepEqual(highlighted(close).map((p) => p.items.length), [6]); const pdf = book([marker(96, 93, 200, "p1")]); pdf.pages[0].pdf = { file: "x", page: 3 }; const [clip] = highlighted(pdf)[0].items; assert.deepEqual([clip.t, clip.file, clip.page, clip.crop.w === clip.w], ["clip", "x", 3, true]);
  const mark = markFor(doc, lineBeside(doc, "p1", 133), MARKS[0]); assert.ok(mark.x < 100 && mark.x > 50 && Math.abs(mark.y + mark.h / 2 - 133) < 3); doc.add([mark]); const second = markFor(doc, b, MARKS[1]); assert.ok(second.x < mark.x - 20, "beside the first one"); assert.deepEqual(new Set(marked(doc)[0].items.map((i) => i.id)), new Set(b.map((i) => i.id))); assert.deepEqual(lineBeside(doc, "p1", 600), []);
});

test("the next line has room, also when the following page is full", () => {
  for (const full of [false, true]) {
    const doc = book([...lines(60, 820, 1, "p2"), ...lines(60, 100, 24, "p1")].filter((i) => full || i.p === "p1")), { items, pages, line } = nextLine(doc), b = boundsOf(line[0]), p = (pages || doc.pages).find((o) => o.id === line[0].p);
    assert.ok(b.y > 0 && b.y + b.h < p.h, `${b.y}`); assert.equal(items.length, doc.items.length + 3); assert.equal(Boolean(pages), full); assert.notEqual(line[0].p, "p1"); if (full) assert.equal(pages.indexOf(p), 1); const dy = b.y - boundsOf(doc.items.at(-3)).y; assert.ok(Math.abs(dy / 24 - Math.round(dy / 24)) < 0.01, "on the lines of the paper");
  }
});
