// What a drawn circuit is: which pins are joined, and what the parts are called and worth.

import { figure, placeIn, shapeOf } from "./figures.js";
import { segmentDistance } from "./geometry.js";
import { connections } from "./ink.js";

const near = (a, b) => Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1;

/** Names of the pins of a figure on each side: left and right from top to bottom, above and below from left to right. */
const SIDES = {};
const add = (ids, l, r = "", t = "", b = "") => { for (const id of ids.split(" ")) SIDES[id] = [l, r, t, b].map((names) => names.split(" ").filter(Boolean)); };
add("and2 nand2 or2 nor2 xor2 xnor2 nandor norand", "a b", "y"); add("and3 nand3 or3 nor3 xor3 xnor3", "a b c", "y"); add("and4 nand4 or4 nor4", "a b c d", "y");
add("buffer not schmitt", "a", "y"); add("tristate", "a", "y", "", "en"); add("lin clk", "", "y"); add("lout", "a");
add("srlatch", "s r", "q n"); add("dlatch", "d en", "q n"); add("dff", "d c", "q n"); add("dffe", "d en c", "q n"); add("dffr", "d c", "q n", "s", "r"); add("jkff", "j c k", "q n"); add("tff", "t c", "q n");
add("mux2 mux2d", "i0 i1", "y", "", "s"); add("mux4", "i0 i1 i2 i3", "y", "", "s"); add("mux8", "i0 i1 i2 i3 i4 i5 i6 i7", "y", "", "s"); add("demux4", "a", "y0 y1 y2 y3", "", "s");
add("dec24", "a1 a0 en", "y0 y1 y2 y3"); add("dec38", "a2 a1 a0", "y0 y1 y2 y3 y4 y5 y6 y7"); add("enc42", "d3 d2 d1 d0", "y1 y0 v"); add("ha", "a b", "s c"); add("fa", "a b cin", "s cout");
add("reg4", "d3 d2 d1 d0", "q3 q2 q1 q0", "", "c"); add("add4", "a3 a2 a1 a0 b3 b2 b1 b0", "s3 s2 s1 s0", "cout", "cin"); add("seg7", "a b c d e f g");
add("res resiec resvar cap cappol ind indcore diode led photo zener schottky sw push fuse lamp crystal amm volt ohm motor impz diodem", "a", "b");
add("vdc vac idc pulse vcvs cccs cell battery wattm mmf", "", "", "p", "n"); add("npn pnp", "b", "", "c", "e"); add("nmos pmos nmosl pmosl", "g", "", "d", "s"); add("njf pjf", "g", "", "d", "s");
add("bridge", "minus", "plus", "ac1", "ac2"); add("opamp", "minus plus", "out"); add("opamp5", "minus plus", "out", "vp", "vn"); add("trafo trafoid", "p1 p2", "s1 s2"); add("gnd gndc gnds", "", "", "a"); add("vcc", "", "", "", "a");

const kept = new Map();
/** The pins of a figure in its own coordinates: { name: [x, y] } */
export function pinsOf(id) {
  if (kept.has(id)) return kept.get(id);
  const names = SIDES[id], f = figure(id);
  if (!names || !f) { kept.set(id, null); return null; }
  const groups = [[], [], [], []];
  for (const [x, y] of connections({ t: "fig", fig: id, id: `pins ${id}`, x: 0, y: 0, w: f.w, h: f.h, w0: 1 })) { const side = [x < 1, x > f.w - 1, y < 1, y > f.h - 1].findIndex((is, i) => is && names[i].length); if (side >= 0) groups[side].push([x, y]); }
  const pins = {};
  groups.forEach((list, i) => { list.sort((a, b) => (i < 2 ? a[1] - b[1] : a[0] - b[0])); names[i].forEach((name, k) => { if (list[k]) pins[name] = list[k]; }); });
  kept.set(id, pins);
  return pins;
}

const isWire = (i) => i.s === "wire" && i.poly;
export const known = (item) => item.t === "fig" && Boolean(pinsOf(item.fig));

/**
 * { parts: [{ item, id, name, value, pins: { a: net ... } }], nets: [{ points, wires, pins }], ground }
 * A net is everything that is joined by wires. Wires that only cross are not joined; a wire that
 * ends on another one is, and so is a crossing with a dot.
 */
export function netlist(items) {
  const wires = items.filter(isWire), parts = items.filter(known), dots = items.filter((i) => i.fig === "node" || i.fig === "term"), parent = [], places = [];
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }, join = (a, b) => { parent[root(a)] = root(b); };
  const node = (kind, at, what) => { parent.push(parent.length); places.push({ kind, at, what }); return parent.length - 1; };
  const wireNodes = wires.map((w) => node("wire", w.poly[0], w)), touches = (w, p) => w.poly.some((q, i) => i && segmentDistance(p[0], p[1], w.poly[i - 1][0], w.poly[i - 1][1], q[0], q[1]) < 1);
  wires.forEach((w, i) => { for (const end of [w.poly[0], w.poly[w.poly.length - 1]]) wires.forEach((o, k) => { if (k !== i && touches(o, end)) join(wireNodes[i], wireNodes[k]); }); });
  for (const d of dots) { const p = d.fig === "node" ? [d.x + d.w / 2, d.y + d.h / 2] : connections(d)[0], on = wires.map((w, i) => [w, i]).filter(([w]) => p && touches(w, p)); on.forEach(([, i]) => join(wireNodes[on[0][1]], wireNodes[i])); }
  const pinNodes = [];
  const list = parts.map((item) => {
    const at = placeIn(item, shapeOf(item)), pins = {};
    for (const [name, [x, y]] of Object.entries(pinsOf(item.fig))) {
      const p = at(x, y), n = node("pin", p, { item, name });
      wires.forEach((w, i) => { if (touches(w, p)) join(n, wireNodes[i]); });
      for (const [q, m] of pinNodes) if (near(p, q)) join(n, m);
      pinNodes.push([p, n]);
      pins[name] = n;
    }
    return { item, id: item.fig, pins };
  });
  // One ground, and one net for each name of a supply
  const same = new Map();
  for (const p of list) {
    const key = /^gnd/.test(p.id) ? "ground" : p.id === "vcc" ? `supply ${(p.item.cap || "Vcc").trim()}` : null;
    if (!key) continue;
    if (same.has(key)) join(p.pins.a, same.get(key)); else same.set(key, p.pins.a);
  }
  const numbers = new Map(), nets = [];
  const net = (i) => { const r = root(i); if (!numbers.has(r)) { numbers.set(r, nets.length); nets.push({ points: [], wires: [], pins: [] }); } return numbers.get(r); };
  places.forEach(({ kind, at, what }, i) => { const n = nets[net(i)]; if (kind === "wire") n.wires.push(what); else { n.points.push(at); n.pins.push(what); } });
  const count = {};
  for (const p of list) {
    for (const name of Object.keys(p.pins)) p.pins[name] = net(p.pins[name]);
    Object.assign(p, readCaption(p.item.cap || ""));
    const letter = LETTER[p.id];
    if (!p.name && letter) { do count[letter] = (count[letter] || 0) + 1; while (list.some((o) => o.item.cap?.startsWith(letter + count[letter]))); p.name = letter + count[letter]; }
  }
  return { parts: list, nets, ground: same.has("ground") ? net(same.get("ground")) : null };
}

const LETTER = {
  res: "R", resiec: "R", resvar: "R", cap: "C", cappol: "C", ind: "L", indcore: "L", impz: "Z", diode: "D", led: "D", photo: "D", zener: "D", schottky: "D", npn: "Q", pnp: "Q", nmos: "M", pmos: "M", nmosl: "M", pmosl: "M", njf: "J", pjf: "J",
  opamp: "U", opamp5: "U", vdc: "V", vac: "V", cell: "V", battery: "V", pulse: "V", idc: "I", vcvs: "E", cccs: "F", sw: "S", push: "S", lamp: "LA", trafo: "T", trafoid: "T", amm: "A", volt: "VM", lin: "", lout: "",
};
const POWERS = { T: 1e12, G: 1e9, M: 1e6, meg: 1e6, k: 1e3, K: 1e3, "": 1, m: 1e-3, "\u00b5": 1e-6, "\u03bc": 1e-6, u: 1e-6, n: 1e-9, p: 1e-12 };
const NUMBER = String.raw`([-+\u2212]?\d+(?:[.,]\d+)?(?:e[-+]?\d+)?)\s*(meg|[TGMkKm\u00b5\u03bcunp]?)`;

/** "4.7k", "10 \u00b5F", "2k2": a number with its power of ten, or null. */
export function amount(text) {
  const inside = text.trim().match(/^(\d+)([RkKM])(\d+)$/); // 2k2, 4R7
  if (inside) return Number(`${inside[1]}.${inside[3]}`) * (POWERS[inside[2]] || 1);
  const m = text.trim().match(new RegExp(`^${NUMBER}\\s*(?:\u03a9|\u2126|ohms?|Ohms?|R|F|H|V|A|Hz|W|rad)?$`));
  return m ? Number(m[1].replace(",", ".").replace("\u2212", "-")) * POWERS[m[2]] : null;
}

/** What stands beside a part: "R1", "10k", "R1 = 10k", "V1 5V 50Hz 30\u00b0". */
export function readCaption(caption) {
  const out = { name: "", value: null, hz: null, angle: 0, ratio: null, beta: null, raw: caption }, words = caption.replace(/[=,;:](?!\d)/g, " ").replace(/(\d)\s+(?=(?:meg|[TGMkm\u00b5\u03bcunp])?(?:\u03a9|\u2126|ohm|F\b|H\b|V\b|A\b|Hz\b))/g, "$1").split(/\s+/).filter(Boolean);
  for (const word of words) {
    let m;
    if ((m = word.match(/^\u2220?([-\u2212]?\d+(?:\.\d+)?)\u00b0$/))) out.angle = Number(m[1].replace("\u2212", "-"));
    else if ((m = word.match(/^(.+)\u2220([-\u2212]?\d+(?:\.\d+)?)\u00b0?$/)) && amount(m[1]) !== null) { out.value = amount(m[1]); out.angle = Number(m[2].replace("\u2212", "-")); }
    else if ((m = word.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/))) out.ratio = Number(m[1]) / Number(m[2]);
    else if (/Hz$/.test(word) && amount(word) !== null) out.hz = amount(word);
    else if (amount(word) !== null) out.value = amount(word);
    else if (!out.name && /^[A-Za-z\u0370-\u03ff][\w\u2080-\u2089\u0370-\u03ff'/+-]*$/.test(word)) out.name = word;
    else if (/^(closed|on)$/i.test(word)) out.closed = true;
  }
  if (/\b(closed|on)\b/i.test(caption)) { out.closed = true; if (/^(closed|on)$/i.test(out.name)) out.name = ""; }
  return out;
}

/** 0.0047 -> "4.7 m"; the unit follows. */
export function nice(v, unit = "") {
  if (!Number.isFinite(v)) return "?";
  if (Math.abs(v) < 1e-13) return `0 ${unit}`.trim();
  const steps = [["T", 1e12], ["G", 1e9], ["M", 1e6], ["k", 1e3], ["", 1], ["m", 1e-3], ["\u00b5", 1e-6], ["n", 1e-9], ["p", 1e-12]], [letter, size] = steps.find(([, s]) => Math.abs(v) * 1.0000001 >= s) || steps[8], n = Number((v / size).toPrecision(4));
  if (Math.abs(n) >= 1000 && size < 1e12) return nice(Math.sign(v) * size * 1000, unit); // 999.96 is rounded up
  return `${n} ${letter}${unit}`.trim();
}
