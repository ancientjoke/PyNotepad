// Small C programs, line by line, with the memory after each line: the stack with its frames, the
// heap, and an arrow for each pointer. Programs for the ATmega324A show its registers, bit by bit.
// What is shown was recorded from the real programs, see tools/trace-c.py and tools/trace-avr.py.

import { TRACES } from "./catalog/traces.js";
import { CHIP_TRACES } from "./catalog/traces-avr.js";
import { highlight } from "./highlight.js";
import { uid } from "./geometry.js";
import { rich } from "./formulas.js";
import { button, h } from "./ui.js";

export const STEPPER = { id: "cmemory", n: "Watch the memory of a C program", course: "CSSE2310", about: "Step through small programs: stack frames, the heap, and an arrow for each pointer." };
export const CHIP = { id: "creg", n: "Watch the registers of the chip", course: "CSSE2010", about: "Step through small programs for the ATmega324A: every register bit by bit, LEDs and digits." };
/** "cmemory swap" is the program with the name swap; "cmemory" alone lets one choose. */
export const isStepper = (id) => [STEPPER.id, CHIP.id].includes(id.split(" ")[0]);
const listOf = (id) => (id.split(" ")[0] === CHIP.id ? CHIP_TRACES : TRACES);
export const stepperName = (id) => listOf(id).find((t) => t.id === id.split(" ")[1])?.n || (id === CHIP.id ? CHIP.n : STEPPER.n);

const SVG = "http://www.w3.org/2000/svg";
const shape = (tag, attributes) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); return e; };

/** One variable, or one block of the heap, as a row of cells. */
function row(name, type, cells, places, pointers, top) {
  const boxes = cells.map((c, i) => {
    const box = h("span", { class: `mem-cell${c.p !== undefined && c.p ? " pointer" : ""}${c.v === undefined && c.p === undefined ? " unknown" : ""}` }, c.p === 0 ? "NULL" : c.p ? "\u25cf" : c.v ?? "?"), size = cells.length > 1 ? (cells[i + 1]?.a ?? 2 * c.a - cells[i - 1].a) - c.a : 0;
    places.set(c.a, box);
    if (i === cells.length - 1 && size) places.set(c.a + size, places.get(c.a + size) || { behind: box });
    if (c.p) pointers.push([box, c.p]);
    return cells.length > 1 ? h("span", { class: "mem-part" }, h("small", { class: c.a === top ? "top" : "" }, c.a === top ? "SP" : c.l || ""), box) : box;
  });
  const [only] = cells, bits = cells.length === 1 && only.b === 8 && only.v !== undefined && h("span", { class: "reg-value" }, Number(only.v).toString(2).padStart(8, "0").replace(/(.{4})/, "$1 ")); // on the chip, bytes are looked at bit by bit
  return h("div", { class: "mem-row" }, h("span", { class: "mem-name", title: type }, name), h("span", { class: "mem-cells" }, boxes), bits);
}

const LIT = ["M10 4H30", "M33 7V27", "M33 33V53", "M10 56H30", "M7 33V53", "M7 7V27", "M10 30H30"];
/** A register: its bits, 7 on the left, with those that have just changed marked; its value; and what hangs on it. */
function register([name, size, kind], value, before, first) {
  const bits = Array.from({ length: size }, (_, i) => size - 1 - i), on = (v, b) => (v >> b) & 1, hex = `0x${value.toString(16).toUpperCase().padStart(size / 4, "0")}`;
  const cells = bits.map((b) => h("span", { class: "mem-part" }, h("small", {}, name === "SREG" ? "CZNVSHTI"[b] : size > 1 ? String(b) : ""), h("span", { class: `mem-cell bit${on(value, b) ? " one" : ""}${!first && on(value, b) !== on(before, b) ? " turned" : ""}` }, String(on(value, b)))));
  const leds = kind === "leds" && h("div", { class: "reg-leds", "aria-hidden": "true" }, bits.map((b) => h("i", { class: on(value, b) ? "lit" : "" })));
  const digit = kind === "seg" && shape("svg", { viewBox: "0 0 40 60", class: "reg-digit", "aria-hidden": "true" });
  if (digit) digit.append(...LIT.map((d, i) => shape("path", { d, class: on(value, i) ? "lit" : "" })));
  return h("div", { class: "mem-frame reg" }, h("span", { class: "mem-owner" }, name), h("div", { class: "reg-row" }, h("span", { class: "mem-cells" }, cells), h("span", { class: "reg-value" }, `${hex} = ${value}`), digit), leds);
}

export function stepper(id, put) {
  const all = listOf(id);
  let trace = all.find((t) => t.id === id.split(" ")[1]) || all[0], at = 0, asked = 0;
  const choose = !id.includes(" "), code = h("div", { class: "step-code code" }), stack = h("div", { class: "mem-stack" }), heap = h("div", { class: "mem-heap" }), arrows = shape("svg", { class: "mem-arrows", "aria-hidden": "true" }), chip = h("div", { class: "mem-stack mem-chip" }), memory = h("div", { class: "step-memory" }, chip, stack, heap, arrows);
  const says = h("div", { class: "step-says", role: "status" }), prints = h("div", { class: "step-prints" }), slider = h("input", { type: "range", min: 0, step: 1, "aria-label": "Step", oninput: () => { at = Number(slider.value); show(); } }), count = h("output", {});
  const back = button("Back", () => { at--; show(); }), next = button("Next Line", () => { at = at === trace.steps.length - 1 ? 0 : at + 1; show(); }, { class: "main" });
  let places = new Map(), pointers = [], rows = [];
  const load = () => {
    at = 0;
    slider.max = trace.steps.length - 1;
    rows = highlight(trace.code.join("\n"), trace.lang || "c").map((line, i) => h("div", { class: "step-line" }, h("small", {}, String(i + 1)), h("span", {}, line.map(([s, kind]) => (kind ? h("span", { class: `c-${kind}` }, s) : s)))));
    code.replaceChildren(...rows);
    show();
  };
  const show = () => {
    const s = trace.steps[at], end = at === trace.steps.length - 1;
    places = new Map(); pointers = [];
    rows.forEach((r, i) => r.classList.toggle("now", i + 1 === s.line));
    // Only variables that exist and have a place are worth a row; the newest call is on top
    const top = trace.regs ? s.regs[trace.regs.findIndex(([n]) => n === "SP")] : undefined; // the place the stack pointer shows to
    stack.replaceChildren(h("b", { class: "mem-title" }, trace.lang === "asm" ? "Memory" : trace.regs ? "Variables" : "Stack"), ...s.frames.map((f, i) => h("div", { class: `mem-frame${i ? "" : " now"}` }, h("span", { class: "mem-owner" }, /^(static|shared|data)/.test(f.f) ? f.f : f.f === "ISR" ? "interrupt" : `${f.f}()`), f.vars.length ? f.vars.map((v) => row(v.n, v.t, v.c, places, pointers, top)) : h("small", {}, "no variables yet"))));
    chip.hidden = !trace.regs; memory.classList.toggle("of-chip", Boolean(trace.regs));
    if (trace.regs) chip.replaceChildren(h("b", { class: "mem-title" }, "Registers"), ...trace.regs.map((r, i) => register(r, s.regs[i], trace.steps[at - 1]?.regs[i] ?? 0, !at)));
    stack.hidden = Boolean(trace.regs) && !trace.steps.some((x) => x.frames.some((f) => f.vars.length));
    heap.hidden = !trace.steps.some((x) => x.heap.length);
    heap.replaceChildren(h("b", { class: "mem-title" }, "Heap"), ...(s.heap.length ? s.heap.map((b) => h("div", { class: `mem-frame mem-block${b.live ? "" : " freed"}` }, h("span", { class: "mem-owner" }, b.live ? `${b.size} bytes` : "given back"), row("", b.t, b.c, places, pointers))) : [h("small", {}, "empty")]));
    const note = trace.notes[s.line], outside = trace.pins?.[s.line];
    says.replaceChildren(h("b", {}, end && !trace.regs ? "The end. " : `Line ${s.line}: `), ...(end ? [trace.regs ? "and so on: a program for the chip never ends." : "main returns, and all its variables disappear."] : note ? rich(note, 15) : ["this line is next."]), outside ? h("small", { class: "from-outside" }, `From outside: ${outside}`) : "");
    prints.hidden = Boolean(trace.regs);
    prints.replaceChildren(h("small", {}, "Output "), h("span", {}, s.out || "nothing yet"));
    slider.value = at; count.textContent = `${at + 1} of ${trace.steps.length}`; back.disabled = !at; next.textContent = end ? "From the Beginning" : "Next Line";
    draw();
  };
  /** Where each arrow goes, in the coordinates of the memory. */
  const lines = () => {
    const o = memory.getBoundingClientRect(), place = (e) => { const r = e.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height, right: r.right - o.left, low: r.bottom - o.top, mx: (r.left + r.right) / 2 - o.left, my: (r.top + r.bottom) / 2 - o.top }; };
    const edges = new Map([stack, heap].map((column) => [column, Math.max(0, ...[...column.querySelectorAll(".mem-cell")].map((e) => place(e).right))]));
    return pointers.flatMap(([from, address], n) => {
      const found = places.get(address), to = found?.behind || found;
      if (!to) return [];
      const a = place(from), b = place(to), far = Boolean(found.behind), gone = Boolean(to.closest(".freed")), aside = !stack.contains(from) || stack.contains(to), part = to.closest(".mem-part") && to.closest(".mem-cells").children.length > 1;
      let start = [a.mx, a.my], middle, end;
      if (far) { end = [b.right + 5, a.y > b.low ? b.low + 3 : b.my]; middle = [end[0] + 2, (a.my + b.low) / 2]; }
      else if (part && aside) { const under = a.my > b.my; end = [b.mx, under ? b.low + 2 : b.y - 2]; middle = [b.mx, (a.my + end[1]) / 2 + (under ? 6 : -6)]; }
      else if (aside) { end = [b.right + 2, b.my]; start = [a.mx, a.my]; middle = [edges.get(stack.contains(to) ? stack : heap) + 22 + 9 * (n % 3), (a.my + b.my) / 2]; }
      else { end = part && to !== to.closest(".mem-cells").querySelector(".mem-cell") ? [b.mx, b.low + 2] : [b.x - 2, b.my]; middle = [(start[0] + end[0]) / 2, a.my > b.my + 30 ? a.my : (a.my + b.my) / 2]; }
      return [{ start, middle, end, gone }];
    });
  };
  const draw = () => { cancelAnimationFrame(asked); asked = requestAnimationFrame(() => {
    arrows.setAttribute("width", memory.clientWidth); arrows.setAttribute("height", memory.scrollHeight);
    arrows.replaceChildren(...lines().flatMap(({ start, middle, end, gone }) => { const g = Math.atan2(end[1] - middle[1], end[0] - middle[0]), tip = [-0.45, 0.45].map((k) => `${end[0] - 8 * Math.cos(g + k)} ${end[1] - 8 * Math.sin(g + k)}`), c = gone ? "gone" : ""; return [shape("path", { d: `M${start.join(" ")}Q${middle.join(" ")} ${end.join(" ")}`, class: c }), shape("path", { d: `M${tip[0]}L${end.join(" ")}L${tip[1]}`, class: c })]; }));
  }); };
  /** The memory as it is now, as a picture for the page. */
  const picture = () => {
    const o = memory.getBoundingClientRect(), t = [], boxes = { "#7d8794": "", "#1e66f5": "", "#d62828": "" }, r1 = (v) => Math.round(v * 10) / 10, rect = (e) => { const r = e.getBoundingClientRect(); return [r1(r.left - o.left), r1(r.top - o.top), r1(r.width), r1(r.height)]; };
    const box = (e, c) => { const [x, y, w, high] = rect(e); boxes[c] += `M${x} ${y}h${w}v${high}h${-w}Z`.replace(/h(-?[\d.]+)v([\d.]+)h(-?[\d.]+)Z/, (_, a, b) => `L${r1(x + Number(a))} ${y}L${r1(x + Number(a))} ${r1(y + Number(b))}L${x} ${r1(y + Number(b))}Z`); }, word = (e, size, bold, c, mono = false, align = "left") => { const [x, y, w, high] = rect(e); if (e.textContent && w) t.push([e.textContent, align === "center" ? r1(x + w / 2) : x, r1(y + high / 2), size, align, bold, c, ...(mono ? [true] : [])]); };
    for (const e of memory.querySelectorAll(".mem-frame")) box(e, e.classList.contains("freed") ? "#d62828" : "#7d8794");
    for (const e of memory.querySelectorAll(".mem-cell")) { box(e, "#7d8794"); word(e, 13, false, null, true, "center"); }
    for (const e of memory.querySelectorAll(".mem-title")) word(e, 13, true, null);
    for (const e of memory.querySelectorAll(".mem-owner, .mem-part > small")) word(e, 10.5, false, "#7d8794", true);
    for (const e of memory.querySelectorAll(".mem-name")) word(e, 13, true, null, true);
    for (const e of memory.querySelectorAll(".reg-value")) word(e, 12, false, "#7d8794", true);
    for (const { start, middle, end, gone } of lines()) { const c = gone ? "#d62828" : "#1e66f5", g = Math.atan2(end[1] - middle[1], end[0] - middle[0]), p = (v) => v.map(r1).join(" "); boxes[c] += `M${p(start)}Q${p(middle)} ${p(end)}` + [-0.45, 0.45].map((k) => `M${p([end[0] - 8 * Math.cos(g + k), end[1] - 8 * Math.sin(g + k)])}L${p(end)}`).join(""); }
    const top = memory.scrollHeight + 14, now = trace.steps[at].line;
    trace.code.forEach((s, i) => { if (s.trim()) t.push([s.trim(), 26 + (s.length - s.trimStart().length) * 7.3, top + i * 17, 12, "left", i + 1 === now, i + 1 === now ? "#1e66f5" : null, true]); });
    const w = memory.clientWidth, high = top + trace.code.length * 17 + 4, parts = Object.entries(boxes).filter(([, d]) => d).map(([c, d]) => [c, 1.4, d]);
    return { id: uid(), t: "fig", own: { w, h: high, d: parts.map((p) => p[2]).join(""), parts, t, flat: true, line: true }, x: 0, y: 0, w, h: high, c: "#1e1e1e", w0: 1.4 };
  };
  const element = h("div", { class: "stepper" },
    choose && h("div", { class: "step-choose" }, all.map((t) => button(t.n, (e) => { trace = t; for (const b of e.currentTarget.parentElement.children) b.classList.toggle("on", b === e.currentTarget); load(); }, { class: t === trace ? "chip on" : "chip" }))),
    h("div", { class: "step-panes" }, code, memory), says, prints,
    h("div", { class: "step-bar" }, back, next, slider, count),
    h("div", { class: "detail-actions" }, button("Put on the Page", () => put([picture()]))));
  new ResizeObserver(draw).observe(memory);
  load();
  return element;
}
