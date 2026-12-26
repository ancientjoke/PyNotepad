// Reads notebooks and boards of Nebo (MyScript Notes) and makes pen strokes of them that
// can be edited. The format is not documented by its maker. What is known comes from
// people who examined files, mainly docs/nebo-format.md of github.com/Giuseppe499/nebo-xopp.
// Everything here is therefore careful: what cannot be read is counted, not guessed.

import { strFromU8, unzipSync } from "fflate";

const MM = 72 / 25.4; // a millimeter in the units of a page

/** Reads numbers and texts one after the other; everything is little-endian. */
class Bytes {
  constructor(bytes) {
    this.bytes = bytes;
    this.data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.at = 0;
  }

  take(size) { const at = this.at; if (at + size > this.data.byteLength) throw new Error("The file ends too early."); this.at += size; return at; }
  u8() { return this.data.getUint8(this.take(1)); }
  u16() { return this.data.getUint16(this.take(2), true); }
  u32() { return this.data.getUint32(this.take(4), true); }
  i32() { return this.data.getInt32(this.take(4), true); }
  f32() { return this.data.getFloat32(this.take(4), true); }
  f64() { return this.data.getFloat64(this.take(8), true); }
  i64() { return Number(this.data.getBigInt64(this.take(8), true)); }
  text() { const size = this.u32(), at = this.take(size); return strFromU8(this.bytes.subarray(at, at + size)); }
  magic(word) { const at = this.take(4); if (strFromU8(this.bytes.subarray(at, at + 4)) !== word) throw new Error(`This is no ${word} file.`); }
}

/** Binary XML as { name, attributes, children, text }. */
export function readBdom(bytes) {
  const r = new Bytes(bytes), names = [];
  r.magic("BDOM");
  r.take(2);
  for (let size = r.u32(); size !== 0xff; size = r.u32()) { r.at -= 4; names.push(r.text()); }
  const value = { 1: () => r.text(), 2: () => r.text(), 3: () => true, 4: () => r.i64(), 5: () => r.f64(), 6: () => r.u8(), 7: () => r.i32(), 8: () => r.u32(), 10: () => r.f32() };
  const element = () => {
    const node = { name: names[r.u32()], attributes: {}, children: [], text: "" };
    while (r.u32() !== 0xff) r.text(); // name spaces
    while (r.u8() !== 0xff) {
      const name = names[r.u32()], type = r.u8();
      if (!value[type]) throw new Error(`Unknown kind of attribute ${type}.`);
      node.attributes[name] = value[type]();
    }
    for (let kind = r.u8(); kind !== 0xff; kind = r.u8()) {
      if (kind === 3) node.children.push(element());
      else if (kind === 1) node.text += r.text();
      else throw new Error(`Unknown kind of node ${kind}.`);
    }
    return node;
  };
  r.u8();
  if (r.u8() !== 3) throw new Error("The structure of the page is not understood.");
  return element();
}

const all = (node, name, found = []) => { if (node.name === name) found.push(node); node.children.forEach((child) => all(child, name, found)); return found; };

const ERASED = 0xffffffff, PACKED = 0x80000000;

/** Strokes in millimeters as { points: [[x, y, force]] } or null, plus the tags that style them. */
export function readBink(bytes) {
  const r = new Bytes(bytes), formats = [];
  r.magic("BINK");
  r.u8();
  const version = r.u32();
  r.u8();
  for (let left = r.u32(); left > 0; left--) {
    const channels = Array.from({ length: r.u32() }, () => { const name = r.text(), bits = r.u8(), type = r.u8(); r.take(2); for (let units = r.u32(); units > 0; units--) r.text(); return { name, bits, type }; });
    r.u32();
    const layout = Array.from({ length: r.u32() }, () => { const place = { offset: r.u32(), block: r.u32(), stride: r.u32() }; r.take(4); return place; });
    channels.forEach((channel, i) => Object.assign(channel, layout[i]));
    formats.push({ channels, size: channels.reduce((sum, c) => sum + c.bits / 8, 0), px: r.u32(), py: r.u32(), third: r.u32() });
    r.u8();
  }
  const count = r.u32(), strokes = [], [format] = formats, places = format && ["X", "Y", "F"].map((name) => format.channels.find((c) => c.name === name));
  if (count && (!places?.[0] || !places[1])) throw new Error("The strokes have an unknown format.");

  const near = (v) => Number.isFinite(v) && Math.abs(v) < 1e6;
  const record = () => {
    const flags = r.u32();
    if (flags === ERASED) return null;
    if (flags === PACKED) {
      r.take(8);
      let x = r.f32(), y = r.f32();
      r.take(6);
      const n = r.u32();
      if (!near(x) || !near(y) || !n || n > 1e6) throw new Error("No stroke.");
      const xs = r.take(2 * n), ys = r.take(2 * n), fs = r.take(n), points = [];
      if (r.data.getInt16(xs, true) || r.data.getInt16(ys, true)) throw new Error("No stroke.");
      for (let i = 0; i < n; i++) {
        x += (2 * r.data.getInt16(xs + 2 * i, true)) / format.px;
        y += (2 * r.data.getInt16(ys + 2 * i, true)) / format.py;
        points.push([x, y, r.bytes[fs + i] / 255]);
      }
      return { points };
    }
    if (flags === 0) {
      r.take(12);
      const n = r.u32();
      if (!n || n > 1e6) throw new Error("No stroke.");
      const start = r.take(n * format.size), get = (c, i) => (c ? r.data[c.type === 4 ? "getFloat32" : "getInt32"](start + c.block * n + i * c.stride + c.offset, true) : 0);
      const points = Array.from({ length: n }, (_, i) => places.map((c) => get(c, i)));
      if (points.some(([x, y]) => !near(x) || !near(y))) throw new Error("No stroke.");
      return { points };
    }
    throw new Error("Unknown kind of stroke.");
  };
  const KNOWN = [0, 1, PACKED, ERASED];
  /** Whether a stroke that makes sense starts here, followed by another one or by the rest. */
  const fits = (at, last) => {
    r.at = at;
    try { return record() !== null && (last ? Boolean(rest(r.at)) : KNOWN.includes(r.u32())); } catch { return false; }
  };
  const cursor = () => ({ kind: r.u8(), fraction: r.u8() / 256, point: r.u16(), stroke: r.u32() }), ranges = (n) => { if (n > 1e6) throw new Error("No ranges."); return Array.from({ length: n }, () => ({ from: cursor(), to: cursor() })); };
  /** What follows the strokes: how some were moved, and tags that say how they look. */
  const rest = (at) => {
    r.at = at;
    const moves = [], tags = [];
    try {
      for (let n = r.u32(); n; n = r.u32()) moves.push({ covered: ranges(n), matrix: Array.from({ length: 6 }, () => r.f64()) });
      const n = r.u32();
      if (n > 1e6) return null;
      if (n) r.u8();
      for (let i = 0; i < n; i++) { const name = r.text(), covered = ranges(r.u32()), payload = r.text(); r.take(12); if (!/^[\w. -]*$/.test(name)) return null; tags.push({ name, ranges: covered, payload }); }
      return { moves, tags };
    } catch { return null; }
  };

  let unread = 0, after = null, gap = 0;
  while (strokes.length < count) {
    const at = r.at;
    try { strokes.push(record()); continue; } catch { /* something that is not known: go on with the next stroke */ }
    after = strokes.length && unread ? rest(at) : null;
    if (after?.tags.length) {
      // More strokes were skipped at once than it seemed: the numbers of the later ones move
      unread += count - strokes.length;
      strokes.splice(gap, 0, ...Array(count - strokes.length).fill(null));
      break;
    }
    unread++;
    gap = strokes.push(null);
    let next = at + 4;
    const last = strokes.length === count;
    while (next < bytes.length - 8 && !(last ? (after = rest(next))?.tags.length : fits(next, strokes.length === count - 1))) next++;
    if (next >= bytes.length - 8) { unread += count - strokes.length; return { version, strokes, tags: [], unread }; }
    r.at = next;
  }
  after ??= rest(r.at);
  for (const { covered, matrix: [a, b, c, d, e, f] } of after?.moves || []) {
    for (const { from, to } of covered) for (let i = from.stroke; i <= Math.min(to.stroke, count - 1); i++) if (strokes[i]) strokes[i].points = strokes[i].points.map(([x, y, p]) => [a * x + b * y + c, d * x + e * y + f, p]);
  }
  return { version, strokes, tags: after?.tags || [], unread };
}

const styleOf = (css) => Object.fromEntries([...css.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map(([, name, value]) => [name, value.trim()]));

/** The part of a stroke between two cursors of a range, or null. */
function between(points, index, { from, to }) {
  const last = points.length - 1, start = from.stroke === index && from.kind === 7 ? from.point + from.fraction : 0, end = to.stroke === index && to.kind === 1 ? Math.min(last, to.point + to.fraction) : last;
  if (start === 0 && end === last) return points;
  if (end <= start) return null;
  const at = (t) => { const i = Math.min(last, Math.floor(t)), next = points[Math.min(last, i + 1)], u = t - i; return points[i].map((v, k) => v + (next[k] - v) * u); };
  return [at(start), ...points.slice(Math.floor(start) + 1, Math.ceil(end)), at(end)];
}

/** Strokes of a page as items; `black` is what the app uses for black. */
export function inkOf({ strokes, tags }, uid, black = "#1e1e1e") {
  const styles = strokes.map(() => ({})), visible = new Map(), layout = tags.find((t) => t.name === "LAYOUT_STROKES"), items = [];
  for (const { name, ranges, payload } of tags) {
    if (name !== ".STYLE") continue;
    const style = styleOf(payload);
    for (const { from, to } of ranges) for (let i = from.stroke; i <= Math.min(to.stroke, strokes.length - 1); i++) Object.assign(styles[i], style);
  }
  strokes.forEach((stroke, i) => { if (stroke && !layout) visible.set(i, [stroke.points]); });
  for (const range of layout?.ranges || []) {
    for (let i = range.from.stroke; i <= Math.min(range.to.stroke, strokes.length - 1); i++) {
      const part = strokes[i] && between(strokes[i].points, i, range);
      if (part) visible.set(i, [...(visible.get(i) || []), part]);
    }
  }
  for (const [i, parts] of [...visible].sort((a, b) => a[0] - b[0])) {
    const style = styles[i], [, rgb = "000000", alpha = "ff"] = (style.color || "").match(/^#([\da-f]{6})([\da-f]{2})?$/i) || [], seen = parseInt(alpha, 16) / 255, size = Number(style["-myscript-pen-width"]) || 0.625, brush = style["-myscript-pen-brush"] || "FeltPen";
    if (seen === 0) continue;
    const color = rgb === "000000" ? black : `#${rgb.toLowerCase()}`, marker = seen < 0.9, pressed = strokes[i].points.some((p) => p[2] > 0.02);
    // Widths as they come out of the app itself, see "Rendered widths" of the description
    const [k, w] = /pencil/i.test(brush) ? ["pencil", size * 0.83] : /calligraphic/i.test(brush) ? ["brush", size * 0.5] : /fountain/i.test(brush) && pressed ? ["fountain", size * 0.36] : ["ball", size * 0.83];
    for (const part of parts) {
      const pts = [];
      for (const [x, y, p] of part) {
        const [px, py] = [x * MM, y * MM], n = pts.length;
        if (!n || Math.hypot(px - pts[n - 3], py - pts[n - 2]) > 0.2) pts.push(px, py, pressed ? Math.max(0.05, Math.min(1, p)) : 0.5);
      }
      items.push({ id: uid(), t: marker ? "marker" : "pen", ...(marker ? {} : { k }), c: color, w: Math.max(0.3, Math.min(60, w * MM)), pts });
    }
  }
  return items;
}

const json = (bytes) => { try { return JSON.parse(strFromU8(bytes)); } catch { return {}; } };
/** Look for a value anywhere in the metadata: every app keeps its own at another place. */
function find(data, test) {
  if (!data || typeof data !== "object") return null;
  for (const [key, value] of Object.entries(data)) { const found = test(key, value) ? value : find(value, test); if (found !== null && found !== undefined) return found; }
  return null;
}

const IMAGE = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

/**
 * What is in a file of Nebo, without reading all of it: [{ title, read() }]. A library that
 * was backed up has many notes in it, as files or as folders.
 */
export function openNebo(bytes, title) {
  const names = [];
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("This is not a file of Nebo, or an older kind.");
  unzipSync(bytes, { filter: ({ name }) => { names.push(name); return false; } });
  const part = (wanted) => unzipSync(bytes, { filter: ({ name }) => wanted(name) }), notes = [];
  for (const inner of names.filter((n) => /\.nebo$/i.test(n))) {
    const name = inner.split("/").pop().replace(/\.nebo$/i, "");
    notes.push({ title: name, folder: inner.split("/").slice(-2, -1)[0] || "", read: () => { const [note] = openNebo(part((n) => n === inner)[inner], name); if (!note) throw new Error("The note is empty."); return note.read(); } });
  }
  for (const root of new Set(names.map((n) => n.match(/^(.*?)pages\/[^/]+\/(?:ink\.bink|page\.bdom)$/)?.[1]).filter((r) => r !== undefined))) {
    const own = root.split("/").filter(Boolean).pop();
    notes.push({ title: root ? own : title, folder: "", read: () => readNote(part((n) => n.startsWith(root)), root, root ? own : title) });
  }
  return notes;
}

function readNote(files, root, title) {
  const get = (path) => files[root + path], meta = get("meta.json") ? json(get("meta.json")) : {};
  const ids = [...new Set(Object.keys(files).map((n) => n.slice(root.length).match(/^pages\/([^/]+)\//)?.[1]).filter(Boolean))];
  let order = [];
  try { order = all(readBdom(get("index.bdom")), "page").map((p) => p.attributes.id); } catch { /* without an order, as they come */ }
  ids.sort((a, b) => (order.indexOf(a) + 1 || 1e9) - (order.indexOf(b) + 1 || 1e9));
  const geometry = find(meta, (k, v) => k === "geometry" && v), dpi = find(meta, (k, v) => k === "dpi" && v), side = (v, i) => (Array.isArray(v) ? v[i] : typeof v === "object" && v ? Object.values(v)[i] : typeof v === "string" ? Number(v.split(/[^\d.]+/)[i]) : v);
  const size = geometry && dpi ? [0, 1].map((i) => (side(geometry, i) / (side(dpi, i) || side(dpi, 0))) * 72) : null;
  const named = find(meta, (k, v) => /^(title|name|documentname|notebookname)$/i.test(k) && typeof v === "string" && v.trim());
  const pages = ids.map((id) => {
    const page = { ink: null, objects: [], unread: 0, problem: "" }, base = `pages/${id}/`;
    try {
      const ink = get(`${base}ink.bink`);
      page.ink = ink?.length ? readBink(ink) : { strokes: [], tags: [], unread: 0 };
      page.unread = page.ink.unread;
    } catch (error) { page.problem = error.message; page.ink = { strokes: [], tags: [], unread: 0 }; }
    try {
      const tree = readBdom(get(`${base}page.bdom`)), transforms = new Map(all(tree, "transform").map(({ attributes: t }) => [t.id, ["a", "b", "c", "d", "e", "f"].map((k, i) => Number(t[k] ?? (i === 0 || i === 4 ? 1 : 0)))]));
      for (const { attributes: a } of all(tree, "object")) {
        const key = String(a.url || ""), path = key && Object.keys(files).find((n) => n.endsWith(key) || (n.includes(key.split("/").pop()) && !/\.(json|bdom|bink|css)$/.test(n))), type = IMAGE[path?.split(".").pop().toLowerCase()] || (/^image\//.test(a.mimeType) ? a.mimeType : "");
        const m = transforms.get(a.transform) || [1, 0, 0, 0, 1, 0], [ax, ay] = [Number(a.x), Number(a.y)], [x, y, w, h] = [m[0] * ax + m[1] * ay + m[2], m[3] * ax + m[4] * ay + m[5], m[0] * Number(a.width), m[4] * Number(a.height)];
        if (path && type && [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) page.objects.push({ blob: new Blob([files[path]], { type }), x: x * MM, y: y * MM, w: w * MM, h: h * MM });
        else if (!/section-borders/.test(a.mimeType || "")) page.unread++;
      }
      page.words = all(tree, "word").map((w) => w.attributes.label || w.text).filter(Boolean);
    } catch { /* the strokes do not need it */ }
    page.kind = find(json(get(`${base}meta.json`) || new Uint8Array()), (k, v) => /^type$/i.test(k) && typeof v === "string") || "";
    return page;
  });
  return { title: named || title, size, pages };
}

/** Where the ink of a page is: { x, y, w, h }. */
function spread(items) {
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { pts, x, y, w, h } of items) {
    if (!pts) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + w); b = Math.max(b, y + h); }
    else for (let i = 0; i < pts.length; i += 3) { l = Math.min(l, pts[i]); t = Math.min(t, pts[i + 1]); r = Math.max(r, pts[i]); b = Math.max(b, pts[i + 1]); }
  }
  return l > r ? { x: 0, y: 0, w: 0, h: 0 } : { x: l, y: t, w: r - l, h: b - t };
}

const shift = (item, dx, dy) => (item.pts ? { ...item, pts: item.pts.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)) } : { ...item, x: item.x + dx, y: item.y + dy });

/**
 * A note as content of a document. `how` is board or notebook; `picture(blob)` stores an
 * image and returns an item. Also says what is in it and what could not be read.
 */
export async function contentOf(note, how, { uid, black, picture }) {
  const content = { layout: how === "board" ? "board" : "pages", pages: [], items: [] }, report = { lines: 0, pictures: 0, unread: 0, problems: [] };
  let below = 0;
  for (const [i, page] of note.pages.entries()) {
    const pictures = [];
    for (const { blob, ...place } of page.objects) try { pictures.push({ ...(await picture(blob)), ...place }); } catch { report.unread++; }
    const ink = inkOf(page.ink, uid, black), items = [...pictures, ...ink], b = spread(items);
    report.lines += ink.length;
    report.pictures += pictures.length;
    report.unread += page.unread;
    if (page.problem) report.problems.push(page.problem);
    if (how === "board") {
      if (!items.length) continue;
      const several = note.pages.length > 1;
      if (several) content.items.push({ id: uid(), t: "title", text: `${note.title}, page ${i + 1}`, size: 24, c: black, x: 0, y: below, w: 400, h: 36 });
      content.items.push(...items.map((item) => shift(item, several ? -b.x : 0, several ? below + 60 - b.y : 0)));
      below += b.h + 180;
    } else {
      // Pages without a size of their own get one that holds everything
      const [dx, dy] = note.size ? [0, 0] : [Math.max(0, 24 - b.x), Math.max(0, 24 - b.y)], id = uid();
      content.pages.push({ id, paper: "blank", w: Math.ceil(note.size ? note.size[0] : Math.max(595, b.x + dx + b.w + 24)), h: Math.ceil(note.size ? Math.max(note.size[1], b.y + b.h) : Math.max(842, b.y + dy + b.h + 24)) });
      content.items.push(...items.map((item) => ({ ...shift(item, dx, dy), p: id })));
    }
  }
  return { content, report };
}
