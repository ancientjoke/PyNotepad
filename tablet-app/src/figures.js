// Symbols for circuits, digital logic and computer architecture.
//
// A figure is { n: name, g: group, w, h, d: path, f: filled path, k: how thick its lines are,
// t: [[text, x, y, size, align, bold]], flat: nothing can be connected }.
// Units are those of the page; connections lie on a grid of 12, so that parts and wires meet.
// Paths know M, L, H, V, Q, C and Z with absolute numbers, plus "O x y r" for a circle.

const line = (...p) => p.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
const box = (x, y, w, h) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// Digital logic --------------------------------------------------------------------------

/** Inputs of a gate, spread over its height; `edge(y)` is where the body begins. */
const pins = (n, h, edge) => range(n, (i) => { const y = n === 1 ? h / 2 : n === 2 ? [12, h - 12][i] : n === 3 ? [12, h / 2, h - 12][i] : [12, 24, 48, 60][i]; return `M0 ${y}H${edge(y)}`; }).join("");
const AND = (h) => `M24 0H44C70 0 78 ${h * 0.3} 78 ${h / 2}C78 ${h * 0.7} 70 ${h} 44 ${h}H24Z`;
const OR = (h) => `M20 0H38C58 0 72 ${h * 0.26} 80 ${h / 2}C72 ${h * 0.74} 58 ${h} 38 ${h}H20C33 ${h * 0.68} 33 ${h * 0.32} 20 0Z`;
const back = (h) => (y) => { const t = y / h; return 20 + 4 * 9.75 * t * (1 - t); };

function gates() {
  const all = [];
  for (const n of [2, 3, 4]) {
    const h = n === 4 ? 72 : 48, s = n === 2 ? "" : `, ${n} inputs`, end = 108;
    all.push(
      { id: `and${n}`, n: `AND gate${s}`, w: end, h, d: AND(h) + pins(n, h, () => 24) + `M78 ${h / 2}H${end}` },
      { id: `nand${n}`, n: `NAND gate${s}`, w: end, h, d: AND(h) + pins(n, h, () => 24) + `O82 ${h / 2} 4M86 ${h / 2}H${end}` },
      { id: `or${n}`, n: `OR gate${s}`, w: end, h, d: OR(h) + pins(n, h, back(h)) + `M80 ${h / 2}H${end}` },
      { id: `nor${n}`, n: `NOR gate${s}`, w: end, h, d: OR(h) + pins(n, h, back(h)) + `O84 ${h / 2} 4M88 ${h / 2}H${end}` },
    );
    if (n < 4) {
      const extra = `M13 0C26 ${h * 0.32} 26 ${h * 0.68} 13 ${h}`, edge = (y) => back(h)(y) - 7;
      all.push({ id: `xor${n}`, n: `XOR gate${s}`, w: end, h, d: OR(h) + extra + pins(n, h, edge) + `M80 ${h / 2}H${end}` }, { id: `xnor${n}`, n: `XNOR gate${s}`, w: end, h, d: OR(h) + extra + pins(n, h, edge) + `O84 ${h / 2} 4M88 ${h / 2}H${end}` });
    }
  }
  const triangle = "M24 0L64 24L24 48ZM0 24H24";
  all.push({ id: "buffer", n: "Buffer", w: 96, h: 48, d: `${triangle}M64 24H96` }, { id: "not", n: "NOT gate (inverter)", w: 96, h: 48, d: `${triangle}O68 24 4M72 24H96` },
    { id: "tristate", n: "Tri-state buffer", w: 96, h: 60, d: "M24 0L72 24L24 48ZM0 24H24M72 24H96M48 36V60" }, { id: "schmitt", n: "Schmitt trigger", w: 96, h: 48, d: `${triangle}M64 24H96M31 30H38V18H45M34 30V18` });
  return all;
}

/** A labelled box with pins: { l, r, t, b } are lists of names for its sides, ">" marks a clock. */
function block(id, n, w, h, sides, title = "", o = {}) {
  const [x0, y0, x1, y1] = [24, sides.t ? 24 : 0, 24 + w, (sides.t ? 24 : 0) + h], d = [box(x0, y0, w, h)], t = [], step = (list, size, i) => Math.round((size * (i + 1)) / (list.length + 1) / 12) * 12;
  const put = (name, x, y, align) => { if (name && name !== ">") t.push([name.replace(">", ""), x, y, 11, align]); };
  (sides.l || []).forEach((name, i, list) => { const y = y0 + (o.even ? (h * (i + 0.5)) / list.length : step(list, h, i)); d.push(`M0 ${y}H${x0}`); if (name.startsWith(">")) d.push(`M${x0} ${y - 6}L${x0 + 9} ${y}L${x0} ${y + 6}`); put(name, x0 + (name.startsWith(">") ? 13 : 5), y, "left"); });
  (sides.r || []).forEach((name, i, list) => { const y = y0 + (o.even ? (h * (i + 0.5)) / list.length : step(list, h, i)); d.push(`M${x1} ${y}H${x1 + 24}`); put(name, x1 - 5, y, "right"); });
  (sides.t || []).forEach((name, i, list) => { const x = x0 + step(list, w, i); d.push(`M${x} 0V${y0}`); put(name, x, y0 + 9, "center"); });
  (sides.b || []).forEach((name, i, list) => { const x = x0 + step(list, w, i); d.push(`M${x} ${y1}V${y1 + 24}`); put(name, x, y1 - 9, "center"); });
  title.split("\n").forEach((text, i, all) => t.push([text, x0 + w / 2, y0 + (o.at ?? (o.high ? 14 : h / 2)) + (i - (all.length - 1) / 2) * 15, o.size || 13, "center", true]));
  return { id, n, w: w + 48, h: y1 + (sides.b ? 24 : 0), d: d.join(""), t };
}

function mux(id, n, inputs, select, reverse = false) {
  const h = inputs * 24, w = 48, names = range(inputs, (i) => String(i)), slope = 12, L = reverse ? slope : 0, R = reverse ? 0 : slope;
  const d = [line([24, L], [24 + w, R], [24 + w, h - R], [24, h - L]), "Z"], t = [];
  const many = (x0, x1, x, align) => names.forEach((name, i) => { const y = 12 + i * 24; d.push(`M${x0} ${y}H${x1}`); t.push([name, x, y, 10, align]); });
  if (reverse) { many(24 + w, 48 + w, 20 + w, "right"); d.push(`M0 ${h / 2}H24`); } else { many(0, 24, 29, "left"); d.push(`M${24 + w} ${h / 2}H${48 + w}`); }
  d.push(`M48 ${h - slope / 2}V${h + 24}`);
  t.push([select, 54, h + 16, 10, "left"]);
  return { id, n, w: w + 48, h: h + 24, d: d.join(""), t };
}

const table = (id, n, columns, rows, cw, ch, texts = []) => ({ id, n, w: columns * cw, h: rows * ch, flat: true, d: box(0, 0, columns * cw, rows * ch) + range(rows - 1, (i) => `M0 ${(i + 1) * ch}H${columns * cw}`).join("") + range(columns - 1, (i) => `M${(i + 1) * cw} 0V${rows * ch}`).join(""), t: texts });

function truth(inputs) {
  const names = ["A", "B", "C", "D"].slice(0, inputs), rows = 2 ** inputs;
  const texts = [...names, "Y"].map((name, i) => [name, i * 30 + 15, 11, 12, "center", true]);
  for (let r = 0; r < rows; r++) names.forEach((_, i) => texts.push([String((r >> (inputs - 1 - i)) & 1), i * 30 + 15, (r + 1) * 22 + 11, 12, "center"]));
  const made = table(`truth${inputs}`, `Truth table, ${inputs} inputs`, inputs + 1, rows + 1, 30, 22, texts);
  return { ...made, d: `${made.d}M${inputs * 30 - 2} 0V${(rows + 1) * 22}` };
}

function kmap(vars) {
  const gray = ["00", "01", "11", "10"], [rows, cols] = { 2: [["0", "1"], ["0", "1"]], 3: [["0", "1"], gray], 4: [gray, gray] }[vars], [rn, cn] = { 2: ["A", "B"], 3: ["A", "BC"], 4: ["AB", "CD"] }[vars], c = 36, [x, y] = [36, 36];
  const [w, h] = [cols.length * c, rows.length * c], t = [[rn, 10, 26, 12, "center", true], [cn, 26, 10, 12, "center", true]];
  cols.forEach((name, i) => t.push([name, x + c * (i + 0.5), 26, 11, "center"]));
  rows.forEach((name, i) => t.push([name, 24, y + c * (i + 0.5), 11, "center"]));
  return { id: `kmap${vars}`, n: `Karnaugh map, ${vars} variables`, w: x + w, h: y + h, flat: true, d: box(x, y, w, h) + range(rows.length - 1, (i) => `M${x} ${y + c * (i + 1)}H${x + w}`).join("") + range(cols.length - 1, (i) => `M${x + c * (i + 1)} ${y}V${y + h}`).join("") + `M8 8L${x} ${y}`, t };
}

const wave = (n, half, high, low, x = 0) => { let d = `M${x} ${low}`; for (let i = 0; i < n; i++) d += `V${i % 2 ? low : high}H${x + (i + 1) * half}`; return d; };

const LOGIC = [
  ...gates(),
  block("srlatch", "SR latch", 60, 72, { l: ["S", "R"], r: ["Q", "Q\u0305"] }), block("dlatch", "D latch", 60, 72, { l: ["D", "EN"], r: ["Q", "Q\u0305"] }),
  block("dff", "D flip-flop", 60, 72, { l: ["D", ">"], r: ["Q", "Q\u0305"] }), block("jkff", "JK flip-flop", 60, 96, { l: ["J", ">", "K"], r: ["Q", "Q\u0305"] }), block("tff", "T flip-flop", 60, 72, { l: ["T", ">"], r: ["Q", "Q\u0305"] }),
  block("dffr", "D flip-flop with set and reset", 60, 72, { l: ["D", ">"], r: ["Q", "Q\u0305"], t: ["S"], b: ["R"] }),
  mux("mux2", "Multiplexer 2 to 1", 2, "S"), mux("mux4", "Multiplexer 4 to 1", 4, "S\u2081S\u2080"), mux("mux8", "Multiplexer 8 to 1", 8, "S\u2082..S\u2080"), mux("demux4", "Demultiplexer 1 to 4", 4, "S\u2081S\u2080", true),
  block("dec24", "Decoder 2 to 4", 72, 120, { l: ["A1", "A0", "EN"], r: ["Y0", "Y1", "Y2", "Y3"] }, "2:4", { high: true }), block("dec38", "Decoder 3 to 8", 72, 216, { l: ["A2", "A1", "A0"], r: range(8, (i) => `Y${i}`) }, "3:8", { high: true }),
  block("enc42", "Priority encoder 4 to 2", 72, 120, { l: ["D3", "D2", "D1", "D0"], r: ["Y1", "Y0", "V"] }, "4:2", { high: true }),
  block("ha", "Half adder", 72, 72, { l: ["A", "B"], r: ["S", "C"] }, "HA"), block("fa", "Full adder", 72, 96, { l: ["A", "B", "Cin"], r: ["S", "Cout"] }, "FA"),
  block("reg", "Register", 72, 96, { l: ["D", "EN", ">"], r: ["Q"] }, "REG", { high: true }), block("shift", "Shift register", 120, 72, { l: ["SI", ">"], r: ["SO"], b: ["Q3", "Q2", "Q1", "Q0"] }, ""), block("count", "Counter", 84, 96, { l: ["EN", ">", "CLR"], r: ["Q"] }, "CTR", { high: true }),
  { id: "clock", flat: true, n: "Clock signal", w: 240, h: 36, d: wave(10, 24, 6, 30), t: [] },
  { id: "timing", flat: true, n: "Timing diagram", w: 336, h: 144, d: wave(12, 24, 8, 32, 48) + range(3, (i) => `M48 ${68 + i * 36}H336`).join("") + range(12, (i) => `M${60 + i * 24 - 12} 38V144`).join("").replace(/M/g, "M"), t: [["CLK", 40, 20, 11, "right"], ["A", 40, 60, 11, "right"], ["B", 40, 96, 11, "right"], ["Q", 40, 132, 11, "right"]] },
  truth(2), truth(3), truth(4), kmap(2), kmap(3), kmap(4),
  { id: "state", n: "State", w: 60, h: 60, d: "O30 30 30", t: [["S0", 30, 30, 14, "center", true]] }, { id: "state2", n: "State, accepting", w: 60, h: 60, d: "O30 30 30O30 30 25", t: [["S1", 30, 30, 14, "center", true]] },
].map((f) => ({ ...f, g: "Digital logic" }));

// Circuits ----------------------------------------------------------------------------------

const zig = (x, y, n = 6, s = 6, a = 8) => { let d = `M${x} ${y}L${x + s / 2} ${y - a}`; for (let i = 1; i < n; i++) d += `L${x + s / 2 + i * s} ${y + (i % 2 ? a : -a)}`; return `${d}L${x + n * s} ${y}`; };
const coil = (x, y, n = 4, r = 6) => { let d = `M${x} ${y}`; for (let i = 0; i < n; i++) { const a = x + i * 2 * r, b = a + 2 * r; d += `C${a} ${y - r * 1.5} ${b} ${y - r * 1.5} ${b} ${y}`; } return d; };
const lead = (w, y, a, b) => `M0 ${y}H${a}M${b} ${y}H${w}`;
const arrow = (ax, ay, bx, by, s = 6) => { const a = Math.atan2(by - ay, bx - ax), p = (k) => `L${(bx - s * Math.cos(a + k)).toFixed(1)} ${(by - s * Math.sin(a + k)).toFixed(1)}`; return `M${ax} ${ay}L${bx} ${by}M${bx} ${by}${p(0.5)}M${bx} ${by}${p(-0.5)}`; };
const two = (id, n, d, o = {}) => ({ id, n, w: 72, h: o.h || 24, d, ...o });
const round = (id, n, inside, o = {}) => ({ id, n, w: 48, h: 96, d: `O24 48 20M24 0V28M24 68V96${inside}`, ...o });
const diamond = (id, n, inside, o = {}) => ({ id, n, w: 48, h: 96, d: `M24 24L46 48L24 72L2 48ZM24 0V24M24 72V96${inside}`, ...o });
const PLUS = "M24 34V42M20 38H28M20 60H28", bar = (y = 12) => `M46 ${y - 9}V${y + 9}`, diode = (y = 12) => `M26 ${y - 9}L46 ${y}L26 ${y + 9}Z${lead(72, y, 26, 46)}`;
const FET = "M0 36H20M20 22V50M26 20V28M26 32V40M26 44V52M26 24H48V0M26 48H48V72M26 36H48V48";

const CIRCUIT = [
  two("res", "Resistor", lead(72, 12, 18, 54) + zig(18, 12)), two("resiec", "Resistor (IEC)", lead(72, 12, 18, 54) + box(18, 5, 36, 14)), two("resvar", "Variable resistor", lead(72, 24, 18, 54) + zig(18, 24) + arrow(22, 36, 50, 9), { h: 36 }), two("pot", "Potentiometer", lead(72, 24, 18, 54) + zig(18, 24) + arrow(36, 0, 36, 14), { h: 36 }),
  two("cap", "Capacitor", `${lead(72, 12, 33, 39)}M33 1V23M39 1V23`), two("cappol", "Capacitor, polarized", `${lead(72, 12, 33, 38)}M33 1V23M43 1Q34 12 43 23M22 3V9M19 6H25`), two("ind", "Inductor", lead(72, 12, 12, 60) + coil(12, 12)), two("indcore", "Inductor with core", `${lead(72, 24, 12, 60) + coil(12, 24)}M14 11H58M14 7H58`, { h: 36 }),
  { id: "trafo", n: "Transformer", w: 72, h: 72, d: `M0 0H24M0 72H24M48 0H72M48 72H72M24 0V12M24 60V72M48 0V12M48 60V72${range(4, (i) => `M24 ${12 + i * 12}C34 ${12 + i * 12} 34 ${24 + i * 12} 24 ${24 + i * 12}M48 ${12 + i * 12}C38 ${12 + i * 12} 38 ${24 + i * 12} 48 ${24 + i * 12}`).join("")}M35 10V62M38 10V62` },
  two("diode", "Diode", diode() + bar()), two("led", "LED", diode(24) + bar(24) + arrow(40, 12, 48, 2, 5) + arrow(48, 14, 56, 4, 5), { h: 36 }), two("photo", "Photodiode", diode(24) + bar(24) + arrow(48, 2, 40, 12, 5) + arrow(56, 4, 48, 14, 5), { h: 36 }), two("zener", "Zener diode", `${diode()}M50 1L46 3V21L42 23`), two("schottky", "Schottky diode", `${diode()}M50 7V3H46V21H42V17`),
  { id: "npn", n: "Transistor NPN", w: 60, h: 72, d: `O32 36 24M0 36H22M22 22V50M22 30L48 14V0M22 42L48 58V72${arrow(22, 42, 41, 53.7, 7)}` }, { id: "pnp", n: "Transistor PNP", w: 60, h: 72, d: `O32 36 24M0 36H22M22 22V50M22 30L48 14V0M22 42L48 58V72${arrow(46, 15.2, 26, 27.5, 7)}` },
  { id: "nmos", n: "MOSFET, N channel", w: 48, h: 72, d: FET + arrow(44, 36, 27, 36, 6) }, { id: "pmos", n: "MOSFET, P channel", w: 48, h: 72, d: FET + arrow(28, 36, 46, 36, 6) },
  { id: "nmosl", n: "NMOS, simple", w: 48, h: 72, d: "M0 36H22M22 22V50M28 20V52M28 24H48V0M28 48H48V72" }, { id: "pmosl", n: "PMOS, simple", w: 48, h: 72, d: "M0 36H14O18 36 4M22 22V50M28 20V52M28 24H48V0M28 48H48V72" },
  { id: "opamp", n: "Operational amplifier", w: 120, h: 72, d: "M24 0L96 36L24 72ZM0 24H24M0 48H24M96 36H120M29 24H37M29 48H37M33 44V52" }, { id: "opamp5", n: "Operational amplifier with supply", w: 120, h: 96, d: "M24 12L96 48L24 84ZM0 36H24M0 60H24M96 48H120M29 36H37M29 60H37M33 56V64M60 30V0M60 66V96", t: [["V+", 66, 6, 10, "left"], ["V\u2212", 66, 90, 10, "left"]] },
  round("vdc", "Voltage source", PLUS), round("vac", "Voltage source, AC", "M13 48C17 36 21 36 24 48C27 60 31 60 35 48"), round("idc", "Current source", arrow(24, 60, 24, 36, 7)), diamond("vcvs", "Dependent voltage source", PLUS), diamond("cccs", "Dependent current source", arrow(24, 62, 24, 34, 7)),
  { id: "cell", n: "Battery cell", w: 48, h: 72, d: "M24 0V32M24 40V72M6 32H42M14 40H34M34 22V28M31 25H37" }, { id: "battery", n: "Battery", w: 48, h: 72, d: "M24 0V24M24 48V72M6 24H42M14 32H34M6 40H42M14 48H34M34 14V20M31 17H37" }, round("pulse", "Pulse source", "M12 54H18V42H30V54H36"),
  { id: "gnd", n: "Ground", w: 48, h: 36, d: "M24 0V16M8 16H40M14 22H34M20 28H28" }, { id: "gndc", n: "Chassis ground", w: 48, h: 36, d: "M24 0V16M8 16H40M10 16L6 28M24 16L20 28M38 16L34 28" }, { id: "gnds", n: "Signal ground", w: 48, h: 36, d: "M24 0V14M8 14H40L24 32Z" }, { id: "vcc", n: "Supply (Vcc)", w: 48, h: 36, d: "M24 36V14M10 14H38", t: [["VCC", 24, 6, 11, "center"]] },
  two("sw", "Switch", "M0 24H20M52 24H72O22 24 2.5O50 24 2.5M24 22L49 8", { h: 36 }), two("spdt", "Changeover switch", "M0 24H20O22 24 2.5M24 22L48 13M52 12H72M52 36H72O50 12 2.5O50 36 2.5", { h: 48 }), two("push", "Push button", "M0 24H20M52 24H72O22 24 2.5O50 24 2.5M20 14H52M36 14V5", { h: 36 }), two("fuse", "Fuse", `${lead(72, 12, 14, 58)}${box(14, 5, 44, 14)}M14 12H58`),
  two("lamp", "Lamp", `${lead(72, 24, 20, 52)}O36 24 16M25 13L47 35M47 13L25 35`, { h: 48 }), two("crystal", "Crystal", `${lead(72, 12, 26, 46)}M26 3V21M46 3V21${box(30, 2, 12, 20)}`), two("speaker", "Speaker", "M0 12H24M0 36H24M24 8H34V40H24ZM34 14L50 2V46L34 34", { h: 48 }), { id: "antenna", n: "Antenna", w: 48, h: 60, d: "M24 60V0M8 0L24 22L40 0" },
  ...[["amm", "Ammeter", "A"], ["volt", "Voltmeter", "V"], ["ohm", "Ohmmeter", "\u03a9"], ["motor", "Motor", "M"]].map(([id, n, text]) => two(id, n, `${lead(72, 24, 18, 54)}O36 24 18`, { h: 48, t: [[text, 36, 24, 17, "center", true]] })),
  { id: "node", n: "Junction", w: 24, h: 24, d: "O12 12 2.5", f: "O12 12 2.5" }, { id: "term", n: "Terminal", w: 24, h: 24, d: "O4 12 3.5M7.5 12H24" }, { id: "cross", n: "Crossing without contact", w: 48, h: 48, d: "M0 24H16C16 12 32 12 32 24H48M24 0V48" },
].map((f) => ({ ...f, g: "Circuit components" }));

// Computer architecture --------------------------------------------------------------------------

/** Instruction formats: [[name, bits], ...], the highest bit on the left. */
function bits(id, n, fields, unit = 15) {
  const total = fields.reduce((sum, [, b]) => sum + b, 0), t = [], d = [box(0, 16, total * unit, 30)];
  let at = 0;
  for (const [name, b] of fields) {
    const x = at * unit, w = b * unit, high = total - at - 1, low = high - b + 1;
    if (at) d.push(`M${x} 16V46`);
    t.push([name, x + w / 2, 31, name.length * 6.4 > w ? 8.5 : 12, "center", true], [String(high), x + (b > 1 ? 3 : w / 2), 8, 9, b > 1 ? "left" : "center"], [`${b} bit`, x + w / 2, 55, 9, "center"]);
    if (b > 1) t.push([String(low), x + w - 3, 8, 9, "right"]);
    at += b;
  }
  return { id, n, w: total * unit, h: 62, flat: true, d: d.join(""), t };
}

const alu = (id, n, w, h, pin, texts) => ({ id, n, w: w + 48, h: h + (texts.op ? 24 : 0), d: `M24 0L${24 + w} ${h * 0.24}V${h * 0.76}L24 ${h}V${h * 0.62}L${24 + w * 0.22} ${h / 2}L24 ${h * 0.38}ZM0 ${pin}H24M0 ${h - pin}H24M${24 + w} ${h / 2}H${48 + w}${texts.op ? `M${24 + w / 2} ${h * 0.88}V${h + 24}` : ""}`, t: [[texts.name, 24 + w * 0.6, h / 2, 13, "center", true], ...(texts.op ? [["op", 30 + w / 2, h + 16, 10, "left"]] : [])] });
const oval = (id, n, text, w = 72, h = 96) => ({ id, n, w: w + 48, h, d: `M24 ${h / 2}C24 ${-h * 0.17} ${24 + w} ${-h * 0.17} ${24 + w} ${h / 2}C${24 + w} ${h * 1.17} 24 ${h * 1.17} 24 ${h / 2}M0 ${h / 2}H24M${24 + w} ${h / 2}H${48 + w}`, t: text.split("\n").map((line_, i, all) => [line_, 24 + w / 2, h / 2 + (i - (all.length - 1) / 2) * 15, 12, "center", true]) });

const COMPUTER = [
  alu("alu", "ALU", 72, 120, 24, { name: "ALU", op: true }), alu("adder", "Adder", 48, 72, 12, { name: "+" }), block("pc", "Program counter", 48, 84, { l: [""], r: [""] }, "PC"),
  block("imem", "Instruction memory", 108, 120, { l: ["Addr"], r: ["Instr"] }, "Instruction\nmemory", { at: 25 }), block("dmem", "Data memory", 120, 144, { l: ["Addr", "Write\u00a0data"], r: ["Read\u00a0data"], t: ["MemWrite"], b: ["MemRead"] }, "Data memory", { at: 28 }),
  block("rf", "Register file", 144, 180, { l: ["Read reg 1", "Read reg 2", "Write reg", "Write data"], r: ["Data 1", "Data 2"], t: ["RegWrite"] }, "Registers", { at: 166 }), oval("control", "Control unit", "Control"), oval("aluctl", "ALU control", "ALU\ncontrol", 60, 72), oval("signext", "Sign extension", "Sign\nextend", 60, 72), oval("shl2", "Shift left by 2", "<< 2", 48, 48), oval("immgen", "Immediate generator", "Imm\nGen", 60, 72),
  mux("mux2d", "Multiplexer (data path)", 2, "Sel"), ...["IF/ID", "ID/EX", "EX/MEM", "MEM/WB"].map((name) => ({ id: `pipe${name.replace("/", "")}`, n: `Pipeline register ${name}`, w: 24, h: 264, d: box(0, 24, 24, 240), t: [[name, 12, 12, 11, "center", true]] })),
  bits("rvr", "RISC-V R-type", [["funct7", 7], ["rs2", 5], ["rs1", 5], ["funct3", 3], ["rd", 5], ["opcode", 7]]), bits("rvi", "RISC-V I-type", [["imm[11:0]", 12], ["rs1", 5], ["funct3", 3], ["rd", 5], ["opcode", 7]]), bits("rvs", "RISC-V S-type", [["imm[11:5]", 7], ["rs2", 5], ["rs1", 5], ["funct3", 3], ["imm[4:0]", 5], ["opcode", 7]]),
  bits("rvb", "RISC-V B-type", [["imm[12|10:5]", 7], ["rs2", 5], ["rs1", 5], ["funct3", 3], ["imm[4:1|11]", 5], ["opcode", 7]]), bits("rvu", "RISC-V U-type", [["imm[31:12]", 20], ["rd", 5], ["opcode", 7]]), bits("rvj", "RISC-V J-type", [["imm[20|10:1|11|19:12]", 20], ["rd", 5], ["opcode", 7]]),
  bits("mipsr", "MIPS R-type", [["op", 6], ["rs", 5], ["rt", 5], ["rd", 5], ["shamt", 5], ["funct", 6]]), bits("mipsi", "MIPS I-type", [["op", 6], ["rs", 5], ["rt", 5], ["immediate", 16]]), bits("mipsj", "MIPS J-type", [["op", 6], ["address", 26]]),
  bits("f32", "Float, 32 bit (IEEE 754)", [["S", 1], ["exponent", 8], ["fraction", 23]]), bits("addr", "Cache address", [["tag", 20], ["index", 7], ["offset", 5]]), bits("byte", "Byte", range(8, (i) => [`b${7 - i}`, 1]), 36),
  table("cache", "Cache, direct mapped", 4, 9, 72, 22, ["Index", "V", "Tag", "Data"].map((name, i) => [name, i * 72 + 36, 11, 12, "center", true]).concat(range(8, (i) => [i.toString(2).padStart(3, "0"), 36, (i + 1) * 22 + 11, 12, "center"]))),
  { id: "mem", flat: true, n: "Memory map", w: 168, h: 192, d: box(72, 0, 96, 192) + range(5, (i) => `M72 ${(i + 1) * 32}H168`).join(""), t: [["0xFFFF", 66, 8, 11, "right"], ["0x0000", 66, 184, 11, "right"], ["Stack", 120, 16, 12, "center"], ["\u2193", 120, 48, 12, "center"], ["\u2191", 120, 80, 12, "center"], ["Heap", 120, 112, 12, "center"], ["Data", 120, 144, 12, "center"], ["Text", 120, 176, 12, "center"]] },
  { id: "pyramid", flat: true, n: "Memory hierarchy", w: 264, h: 192, d: `M132 0L264 192H0Z${range(4, (i) => { const y = 48 + i * 36, half = (y / 192) * 132; return `M${132 - half} ${y}H${132 + half}`; }).join("")}`, t: ["Reg", "L1 cache", "L2 / L3 cache", "Main memory", "Disk"].map((name, i) => [name, 132, [32, 66, 102, 138, 174][i], i ? 13 : 10, "center"]) },
  { id: "pipeline", flat: true, n: "Pipeline diagram", w: 9 * 42 + 72, h: 132, d: range(4, (r) => range(5, (c) => box(72 + (r + c) * 42, 24 + r * 27, 42, 21)).join("")).join(""), t: range(9, (i) => [String(i + 1), 93 + i * 42, 10, 11, "center"]).concat(range(4, (r) => [`instr ${r + 1}`, 64, 34.5 + r * 27, 11, "right"]), range(4, (r) => ["IF", "ID", "EX", "MEM", "WB"].map((s, c) => [s, 93 + (r + c) * 42, 34.5 + r * 27, 11, "center"])).flat()) },
  { id: "bus", flat: true, n: "Bus", w: 240, h: 36, d: "M0 18L18 0V9H222V0L240 18L222 36V27H18V36Z", t: [["Bus", 120, 18, 12, "center", true]] }, { id: "buswidth", n: "Width of a bus", w: 48, h: 24, d: "M0 12H48M18 20L30 4", t: [["32", 34, 4, 10, "left"]] },
].map((f) => ({ ...f, g: "Computer architecture" }));

// Diagrams ---------------------------------------------------------------------------------------

const axes = (id, n, w, h, x, y, names, more = "") => ({ id, n, w, h, d: arrow(0, y, w, y, 8) + arrow(x, h, x, 0, 8) + more, t: [[names[0], w - 4, y + 12, 13, "right"], [names[1], x + 8, 8, 13, "left"]] });
const logs = (x0, y0, w, h, decades) => range(decades, (d) => range(9, (i) => { const x = x0 + (w * (d + Math.log10(i + 1))) / decades; return `M${x.toFixed(1)} ${y0}V${y0 + h}`; }).join("")).join("");
const DIAGRAMS = [
  axes("plane", "Phasors (complex plane)", 240, 240, 120, 120, ["Re", "Im"], "O120 120 72"), axes("time", "Signal over time", 288, 168, 24, 84, ["t", "v(t)"]), axes("sine", "Sine wave", 288, 168, 24, 84, ["t", "v(t)"], range(2, (i) => { const x = 24 + i * 120; return `M${x} 84C${x + 22} 4 ${x + 38} 4 ${x + 60} 84C${x + 82} 164 ${x + 98} 164 ${x + 120} 84`; }).join("")), axes("iv", "Characteristic I(V)", 240, 240, 120, 120, ["V", "I"]),
  { id: "bode", n: "Bode plot", k: 0.45, w: 360, h: 276, d: [0, 144].map((y) => box(36, y + 6, 324, 120) + range(5, (i) => `M36 ${y + 26 + i * 20}H360`).join("") + logs(36, y + 6, 324, 120, 4)).join(""), t: [["dB", 18, 66, 12, "center"], ["\u03c6", 18, 210, 13, "center"], ["\u03c9", 352, 272, 12, "right"]] },
  { id: "twoport", n: "Two-port network", w: 168, h: 96, d: `${box(36, 0, 96, 96)}M0 24H36M0 72H36M132 24H168M132 72H168`, t: [["+", 8, 36, 13, "center"], ["\u2212", 8, 61, 13, "center"], ["+", 160, 36, 13, "center"], ["\u2212", 160, 61, 13, "center"]] },
  { id: "thev", n: "Th\u00e9venin equivalent", w: 168, h: 144, d: `M24 40V12H48${zig(48, 12)}M84 12H150O24 60 20M24 80V120H150O153 12 3O153 120 3M24 46V54M20 50H28M20 72H28`, t: [["Rth", 66, 32, 12, "center"], ["Vth", 58, 62, 12, "center"], ["a", 164, 12, 12, "center"], ["b", 164, 120, 12, "center"]] },
  { id: "norton", n: "Norton equivalent", w: 192, h: 144, d: `M24 40V12H174M24 80V120H174O24 60 20${arrow(24, 72, 24, 50, 7)}O177 12 3O177 120 3M108 12V42L116 45L100 51L116 57L100 63L116 69L100 75L108 78V120`, t: [["In", 54, 60, 12, "center"], ["Rn", 134, 60, 12, "center"], ["a", 188, 12, 12, "center"], ["b", 188, 120, 12, "center"]] },
  ...[["start", "Start or end", "M20 0H100C126 0 126 48 100 48H20C-6 48 -6 0 20 0Z", 120, 48], ["process", "Process", box(0, 0, 120, 48), 120, 48], ["decision", "Decision", "M60 0L120 36L60 72L0 36Z", 120, 72], ["io", "Input or output", "M18 0H120L102 48H0Z", 120, 48]].map(([id, n, d, w, h]) => ({ id, n, w, h, d, t: [] })),
].map((f) => ({ ...f, g: "Diagrams", flat: !["thev", "norton", "twoport"].includes(f.id) }));

export const FIGURES = [...LOGIC, ...CIRCUIT, ...COMPUTER, ...DIAGRAMS];
export const GROUPS = [...new Set(FIGURES.map((f) => f.g))];
const BY_ID = new Map(FIGURES.map((f) => [f.id, f]));
export const figure = (id) => BY_ID.get(id);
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

export const newFigure = (id, color = "#1e1e1e") => { const f = figure(id); return { t: "fig", fig: id, x: 0, y: 0, w: f.w, h: f.h, c: color, w0: 1.6 }; };

/** A quarter to the right around the middle; connections stay on the grid. */
export function turned(item) {
  const cx = item.x + item.w / 2, cy = item.y + item.h / 2, snap = (v) => Math.round(v / GRID) * GRID;
  return { ...item, r: ((item.r || 0) + 1) % 4, w: item.h, h: item.w, x: snap(cx - item.h / 2), y: snap(cy - item.w / 2) };
}
