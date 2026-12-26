// Writes files as Nebo does, for the tests: a container with binary XML and binary ink.
import { zipSync } from "fflate";

class Out {
  constructor() { this.parts = []; }
  put(size, set) { const b = Buffer.alloc(size); set(b); this.parts.push(b); return this; }
  u8(...v) { return this.put(v.length, (b) => v.forEach((x, i) => b.writeUInt8(x, i))); }
  u16(v) { return this.put(2, (b) => b.writeUInt16LE(v)); }
  u32(...v) { return this.put(4 * v.length, (b) => v.forEach((x, i) => b.writeUInt32LE(x >>> 0, 4 * i))); }
  i16(...v) { return this.put(2 * v.length, (b) => v.forEach((x, i) => b.writeInt16LE(x, 2 * i))); }
  f32(...v) { return this.put(4 * v.length, (b) => v.forEach((x, i) => b.writeFloatLE(x, 4 * i))); }
  f64(...v) { return this.put(8 * v.length, (b) => v.forEach((x, i) => b.writeDoubleLE(x, 8 * i))); }
  text(t) { const b = Buffer.from(t); this.u32(b.length); this.parts.push(b); return this; }
  raw(t) { this.parts.push(Buffer.from(t)); return this; }
  get bytes() { return new Uint8Array(Buffer.concat(this.parts)); }
}

/** A tree of [name, attributes, ...children] as binary XML; numbers become float32. */
export function bdom(tree) {
  const names = [], collect = ([name, attributes, ...children]) => { for (const n of [name, ...Object.keys(attributes)]) if (!names.includes(n)) names.push(n); children.forEach(collect); };
  collect(tree);
  const out = new Out().raw("BDOM").u8(0, 2);
  names.forEach((n) => out.text(n));
  out.u32(0xff).u8(4);
  const write = ([name, attributes, ...children]) => {
    out.u8(3).u32(names.indexOf(name), 0xff);
    for (const [key, value] of Object.entries(attributes)) { out.u8(0).u32(names.indexOf(key)); if (typeof value === "number") out.u8(10).f32(value); else out.u8(1).text(value); }
    out.u8(0xff);
    children.forEach(write);
    out.u8(0xff);
  };
  write(tree);
  return out.u8(0xff).bytes;
}

/** strokes: { packed: [[x, y, force]] }, { points }, "erased" or "strange"; tags: [name, css, [[from, to]]]. */
export function bink({ strokes, tags = [], moves = [] }) {
  const out = new Out().raw("BINK").u8(0).u32(5).u8(0).u32(1).u32(4);
  for (const [name, type] of [["X", 4], ["Y", 4], ["F", 4], ["T", 2]]) out.text(name).u8(32, type, 1, 0).u32(name === "F" ? 0 : 1), name !== "F" && out.text(name === "T" ? "ms" : "mm");
  out.u32(68, 4);
  for (const [offset, blockAt, stride, type] of [[0, 0, 8, 4], [4, 0, 8, 4], [0, 8, 4, 4], [0, 12, 4, 2]]) out.u32(offset, blockAt, stride).u8(32, type, 1, 0);
  out.u32(1000, 1000, 3).u8(0).u32(strokes.length);
  for (const s of strokes) {
    if (s === "erased") out.u32(0xffffffff);
    else if (s === "strange") out.u32(1).f32(3.5, 7.25, 12, 99.5).u32(4, 9, 0xffffffff);
    else if (s.packed) {
      const p = s.packed, d = (k) => p.map((q, i) => (i ? Math.round((q[k] - p[0][k]) * 500) - Math.round((p[i - 1][k] - p[0][k]) * 500) : 0));
      out.u32(0x80000000, 1, 0).f32(p[0][0], p[0][1]).u16(5000).u32(3145, p.length).i16(...d(0)).i16(...d(1)).u8(...p.map((q) => Math.round(q[2] * 255)));
    } else {
      out.u32(0, 1, 0, 3145, s.points.length).f32(...s.points.flatMap(([x, y]) => [x, y])).f32(...s.points.map((q) => q[2])).u32(...s.points.map((_, i) => i * 5));
    }
  }
  const range = ([from, to, a, b]) => { a === undefined ? out.u8(3, 0).u16(0) : out.u8(7, 0).u16(a); out.u32(from); b === undefined ? out.u8(5, 255).u16(0) : out.u8(1, 0).u16(b); out.u32(to); };
  for (const [ranges, matrix] of moves) { out.u32(ranges.length); ranges.forEach(range); out.f64(...matrix); }
  out.u32(0, tags.length);
  if (tags.length) out.u8(0);
  for (const [name, css, ranges] of tags) { out.text(name).u32(ranges.length); ranges.forEach(range); out.text(css).u32(12, 1, 0); }
  return out.u8(0xfe, 0, 0, 8, ...Array(11).fill(0)).bytes;
}

const text = (v) => new TextEncoder().encode(JSON.stringify(v));
/** pages: [{ id, ink, objects, files, type }] in the order in which they are shown. */
export function neboFile(pages, meta = {}) {
  const files = { "meta.json": text({ "format-version": "4.0", ...meta }), "index.bdom": bdom(["document", {}, ...pages.map((p) => ["page", { id: p.id }])]) };
  for (const p of [...pages].reverse()) {
    files[`pages/${p.id}/meta.json`] = text({ Type: p.type || "Drawing" });
    files[`pages/${p.id}/ink.bink`] = bink(p.ink);
    files[`pages/${p.id}/page.bdom`] = bdom(["page", {}, ["layout", { x: 0, y: 0 }, ["layer", {}, ...(p.objects || []).map((o) => ["object", o])], ["transforms", {}, ["transform", { id: "half", a: 0.5, b: 0, c: 10, d: 0, e: 0.5, f: 20 }]]]]);
    Object.assign(files, p.files || {});
  }
  return zipSync(files);
}
export const zipped = (files) => zipSync(files);
