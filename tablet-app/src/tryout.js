// Trying out what was drawn: logic circuits run with switches and lamps right on the page, electric
// circuits are calculated. A window beside them shows tables, formulas and the working.

import { figure, newFigure, placeIn, shapeOf } from "./figures.js";
import { formula, linesOf, sheet } from "./formulas.js";
import { uid } from "./geometry.js";
import { isLogic, Logic, nameTex, productsTex, simplest } from "./logic.js";
import { known, netlist, nice } from "./netlist.js";
import { settings } from "./settings.js";
import { Circuit, isElectric } from "./solver.js";
import { button, h, segments } from "./ui.js";

const SVG = "http://www.w3.org/2000/svg";
const shape = (tag, attributes) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); return e; };
const relevant = (i) => i.s === "wire" || i.fig === "node" || i.fig === "term" || known(i);

/** The circuits on a page: what is joined by wires belongs together. */
export function circuitsOf(items) {
  const all = items.filter(relevant), { parts, nets } = netlist(all.map((i) => (/^gnd|^vcc$/.test(i.fig || "") ? { ...i, fig: i.fig } : i))), group = new Map(), sets = [];
  const add = (set, thing) => { if (group.get(thing) === set) return; if (group.has(thing)) { const old = group.get(thing); for (const t of old) { group.set(t, set); set.add(t); } old.clear(); } group.set(thing, set); set.add(thing); };
  // Grounds and supplies are the same net everywhere, but do not make one circuit of two
  for (const net of nets) {
    const special = net.pins.some((p) => /^gnd|^vcc$/.test(p.item.fig));
    if (!special) { const set = new Set(); sets.push(set); for (const p of net.pins) add(set, p.item); for (const w of net.wires) add(set, w); }
  }
  for (const net of nets) for (const thing of [...net.pins.map((p) => p.item), ...net.wires]) if (!group.has(thing)) {
    // Those of a ground belong to whatever they touch
    const near = parts.map((p) => p.item).concat(all.filter((i) => i.poly)).filter((o) => o !== thing && group.has(o)).map((o) => [distanceTo(o, thing), o]).sort((a, b) => a[0] - b[0])[0], set = near && near[0] < 40 ? group.get(near[1]) : new Set();
    if (!near || near[0] >= 40) sets.push(set);
    add(set, thing);
  }
  return sets.filter((s) => [...s].some((i) => i.fig)).map((s) => { const list = [...s], ids = new Set(list.map((i) => i.id)); return all.filter((i) => ids.has(i.id) || ((i.fig === "node" || i.fig === "term") && list.some((w) => distanceTo(w, i) < 2))); });
}
const boxOf = (list) => { const xs = list.flatMap((i) => [i.x, i.x + i.w]), ys = list.flatMap((i) => [i.y, i.y + i.h]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
const distanceTo = (a, b) => Math.max(0, Math.max(a.x - b.x - b.w, b.x - a.x - a.w), Math.max(a.y - b.y - b.h, b.y - a.y - a.h));

export class Tryout {
  constructor(ws) {
    this.ws = ws;
    this.layer = h("div", { class: "probes", hidden: true });
    this.mode = "dc";
  }

  get open() {
    return Boolean(this.body);
  }

  /** Looks for the circuit that is meant: the selected one, or the one in the middle of the screen. */
  find() {
    const { editor, doc } = this.ws, chosen = editor.selected().filter(relevant), page = chosen[0]?.p || (doc.isBoard ? null : doc.pages[editor.currentPage]?.id), items = doc.itemsOn(page), circuits = circuitsOf(items).filter((c) => c.some((i) => isLogic(i.fig)) || c.filter((i) => isElectric(i.fig)).length > 1);
    if (!circuits.length) return null;
    const ids = new Set(chosen.map((i) => i.id)), o = doc.origin(page), [cx, cy] = editor.toWorld(editor.width / 2, editor.height / 2), far = (c) => { const b = boxOf(c); return Math.hypot(Math.max(0, b.x + o.x - cx, cx - b.x - o.x - b.w), Math.max(0, b.y + o.y - cy, cy - b.y - o.y - b.h)) - Math.sqrt(b.w * b.h) * 0.01; };
    const best = circuits.find((c) => c.some((i) => ids.has(i.id))) || [...circuits].sort((a, b) => far(a) - far(b))[0];
    return { page, seed: best.find((i) => i.fig && !/^gnd|^vcc$/.test(i.fig)).id };
  }

  /** Called when the window opens. */
  start(body) {
    this.body = body;
    this.at = this.find();
    this.doc = this.ws.doc;
    this.key = null;
    this.stop = this.doc.onChange(() => { clearTimeout(this.soon); this.soon = setTimeout(() => this.read(), 140); });
    this.layer.hidden = false;
    this.read();
    return () => this.end();
  }

  end() {
    this.halt();
    this.stop?.();
    clearTimeout(this.soon);
    this.body = this.logic = this.circuit = this.at = null;
    this.layer.hidden = true;
    this.layer.replaceChildren();
  }

  halt() {
    clearInterval(this.running);
    this.running = null;
  }

  /** The drawing may have changed: look at it again, but keep the switches as they are. */
  read() {
    if (!this.body) return;
    if (this.doc !== this.ws.doc) { this.stop?.(); return this.start(this.body); }
    if (this.at && !this.doc.itemsOn(this.at.page).some((i) => i.id === this.at.seed)) this.at = this.find();
    this.at ||= this.find();
    const items = this.at ? circuitsOf(this.doc.itemsOn(this.at.page)).find((c) => c.some((i) => i.id === this.at.seed)) || [] : [], key = JSON.stringify(items.map((i) => [i.id, i.x, i.y, i.r, i.m, i.cap, i.poly]));
    if (key === this.key) return;
    this.key = key;
    this.items = items;
    const logic = items.filter((i) => isLogic(i.fig)).length, electric = items.filter((i) => isElectric(i.fig)).length, before = this.logic;
    this.logic = this.circuit = null;
    if (!items.length) {
      this.halt();
      this.layer.replaceChildren();
      return this.body.replaceChildren(h("div", { class: "tryout" }, h("p", {}, "Draw a circuit with parts and wires, or take a ready one from the catalogue. Then it can be tried out here."), h("p", { class: "info" }, "Logic circuits run: tap the inputs. Electric circuits are calculated: write values such as 10k or 12V beside the parts (tap a part, then Label).")));
    }
    if (logic >= electric) {
      this.logic = new Logic(items);
      if (before) for (const i of this.logic.inputs) { const was = before.inputs.find((o) => o.name === i.name); if (was) this.logic.levels.set(i.net, before.levels.get(was.net)); }
      this.logic.settle();
      this.history = [this.snapshot()];
      this.showLogic();
    } else {
      this.halt();
      this.circuit = new Circuit(items);
      // Filters are looked at with a signal, amplifiers first at rest
      if (this.modeOf !== this.at.seed) [this.modeOf, this.mode, this.hz] = [this.at.seed, this.circuit.hasAc && this.circuit.linear ? "ac" : "dc", undefined];
      if (!this.circuit.hasAc) this.mode = "dc";
      this.showCircuit();
    }
  }

  // On the page ------------------------------------------------------------------------------------------

  /** Keeps what lies over the page in its place. */
  place() {
    if (!this.body || !this.at) return;
    const { editor, stage } = this.ws, { view } = editor, o = this.doc.origin(this.at.page), a = editor.host.getBoundingClientRect(), b = stage.getBoundingClientRect();
    this.layer.style.transform = `translate(${a.left - b.left + view.x + o.x * view.scale}px, ${a.top - b.top + view.y + o.y * view.scale}px) scale(${view.scale})`;
  }

  chip(text, x, y, cls, action = null, label = "") {
    const e = action ? button(text, action, { class: `probe ${cls}`, "aria-label": label }) : h("span", { class: `probe ${cls}` }, text);
    Object.assign(e.style, { left: `${x}px`, top: `${y}px` });
    return e;
  }

  // Logic ------------------------------------------------------------------------------------------------

  snapshot() {
    const { logic } = this;
    return [...logic.inputs, ...logic.outputs].map((o) => logic.values[o.net]);
  }

  change(net, value = null) {
    const { logic } = this;
    logic.set(net, value ?? !logic.levels.get(net));
    this.history = [...this.history, this.snapshot()].slice(-40);
    this.showLogic(true);
  }

  tick() {
    const { logic } = this;
    for (const c of logic.inputs.filter((i) => i.clock)) logic.set(c.net, !logic.levels.get(c.net));
    this.history = [...this.history, this.snapshot()].slice(-40);
    this.showLogic(true);
  }

  drawLogic() {
    const { logic } = this, svg = shape("svg", { class: "probe-lines" }), state = (v) => (v === null ? "none" : v ? "one" : "zero");
    logic.nets.forEach((net, i) => { for (const w of net.wires) svg.append(shape("polyline", { points: w.poly.map((p) => p.join(",")).join(" "), class: logic.clash?.has(i) ? "clash" : state(logic.values[i]) })); });
    for (const p of logic.parts) if (p.id === "seg7") { const at = placeIn(p.item, shapeOf(p.item)); for (const [pin, [x1, y1, x2, y2]] of Object.entries(SEGMENTS)) if (logic.values[p.pins[pin]]) { const [a, b] = [at(x1, y1), at(x2, y2)]; svg.append(shape("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "segment" })); } }
    const chips = logic.inputs.map((i) => { const v = logic.levels.get(i.net), own = i.part, [x, y] = own ? [own.item.x + own.item.w * 0.31, own.item.y + own.item.h / 2] : i.at; return this.chip(v ? "1" : "0", own ? x : x - 11, y, `in ${v ? "on" : ""} ${i.clock ? "clock" : ""}`, () => this.change(i.net), `Input ${i.name}: ${v ? 1 : 0}`); });
    if (!logic.inputs.some((i) => i.part)) logic.inputs.forEach((i, k) => chips.push(this.chip(i.name, i.at[0] - 11, i.at[1] - 17, "name"))); // letters that nobody wrote yet
    for (const o of logic.outputs) { const v = logic.values[o.net]; if (o.part) { const c = o.part.item; svg.append(shape("circle", { cx: c.x + c.w * 0.73, cy: c.y + c.h / 2, r: 11, class: `lamp ${state(v)}` })); } else chips.push(this.chip(`${o.name} = ${v === null ? "?" : v ? 1 : 0}`, o.at[0] + 26, o.at[1] - 12, `out ${v ? "on" : ""}`)); }
    this.layer.replaceChildren(svg, ...chips);
    this.place();
  }

  showLogic(values = false) {
    const { logic, body } = this;
    this.drawLogic();
    const clocks = logic.inputs.filter((i) => i.clock), now = logic.inputs.map((i) => (logic.levels.get(i.net) ? 1 : 0)).join("");
    const top = h("div", { class: "try-values" },
      logic.inputs.map((i) => button([h("span", {}, i.name), h("b", {}, logic.levels.get(i.net) ? "1" : "0")], () => this.change(i.net), { class: `level ${logic.levels.get(i.net) ? "on" : ""}`, "aria-label": `${i.name} is ${logic.levels.get(i.net) ? 1 : 0}` })), h("span", { class: "space" }),
      logic.outputs.map((o) => { const v = logic.values[o.net]; return h("span", { class: `level out ${v ? "on" : ""}` }, h("span", {}, o.name), h("b", {}, v === null ? "?" : v ? "1" : "0")); }));
    const clock = clocks.length > 0 && h("div", { class: "try-clock" }, button("Step", () => { this.tick(); if (logic.levels.get(clocks[0].net)) this.tick(); }, { class: "chip" }), button(this.running ? "Stop" : "Run", () => { if (this.running) this.halt(); else this.running = setInterval(() => this.tick(), 500); this.showLogic(true); }, { class: this.running ? "chip on" : "chip" }), h("span", { class: "info" }, "The clock: one pulse, or by itself"));
    const problem = logic.problem && h("p", { class: "problem" }, logic.problem), history = logic.remembers ? this.waves() : null;
    if (values && this.rest?.isConnected) {
      // Only what changes, so that nothing jumps
      this.head.replaceChildren(...[top, clock, problem, history].filter(Boolean));
      this.rest.querySelectorAll("tr[data-row]").forEach((r) => r.classList.toggle("now", r.dataset.row === now));
      return;
    }
    this.head = h("div", { class: "try-head" }, top, clock, problem, history);
    this.rest = h("div", { class: "try-rest" });
    const table = logic.table();
    if (table) this.showTable(table, now);
    else if (logic.remembers) this.rest.append(h("p", { class: "info" }, "This circuit remembers, so its outputs depend on what happened before. The diagram shows the values over time."));
    else this.rest.append(h("p", { class: "info" }, logic.inputs.length > 6 ? "With more than six inputs there is no table." : "There is no output yet."));
    if (logic.other) this.rest.append(h("p", { class: "info" }, `${logic.other} parts are not digital and are left out.`));
    body.replaceChildren(h("div", { class: "tryout" }, this.head, this.rest));
  }

  showTable({ inputs, outputs, rows }, now) {
    const { logic, rest } = this, n = inputs.length;
    rest.append(h("div", { class: "try-title" }, h("h3", {}, "Truth table"), button("Put on the Page", () => this.ws.placeItems([tableItem([...inputs, ...outputs], rows.map((r) => r.map((v) => (v === null ? "?" : v ? "1" : "0"))), n)]), { class: "chip" })),
      h("table", { class: "truth" }, h("tr", {}, [...inputs, ...outputs].map((name) => h("th", {}, name))), rows.map((r) => { const key = r.slice(0, n).map((v) => (v ? 1 : 0)).join(""); return h("tr", { "data-row": key, class: key === now ? "now" : "", onclick: () => { logic.inputs.forEach((i, k) => logic.levels.set(i.net, r[k])); logic.settle(); this.history = [...this.history, this.snapshot()].slice(-40); this.showLogic(true); } }, r.map((v, i) => h("td", { class: `${v ? "one" : ""} ${i === n ? "first" : ""}` }, v === null ? "?" : v ? "1" : "0"))); })));
    const lines = logic.outputs.flatMap((o, k) => {
      const drawn = logic.expression(o.net), ones = rows.map((r, i) => (r[n + k] ? i : -1)).filter((i) => i >= 0), short = productsTex(simplest(ones, n), inputs), name = nameTex(o.name);
      return [drawn && { text: `${o.name} as it is drawn`, tex: `${name} = ${drawn.tex}` }, { text: drawn && drawn.tex.replace(/\\cdot |\\,|\s/g, "") === short.replace(/\\cdot |\\,|\s/g, "") ? "" : `${o.name} as the shortest sum of products`, tex: `${name} = ${short}` }].filter((l) => l && l.text);
    });
    if (lines.length) rest.append(h("div", { class: "try-title" }, h("h3", {}, "Formulas"), button("Put on the Page", async () => this.ws.placeItems(await sheet(lines.flatMap((l) => [l.text, { tex: l.tex }]), { color: settings.shape.c })), { class: "chip" })), ...lines.map((l) => h("div", { class: "try-formula" }, h("small", {}, l.text), formula(l.tex))));
    if (n >= 2 && n <= 4 && outputs.length) rest.append(h("div", { class: "try-title" }, h("h3", {}, "Karnaugh map"), ...outputs.slice(0, 4).map((o, k) => button(o, () => this.ws.placeItems([mapItem(n, inputs, rows.map((r) => r[n + k]))]), { class: "chip", "aria-label": `Karnaugh map of ${o}` }))));
  }

  /** Values over time. */
  waves() {
    const { logic, history } = this, names = [...logic.inputs, ...logic.outputs], rowH = 24, step = 13, w = 340, canvas = h("canvas", { width: w * 2, height: (names.length * rowH + 6) * 2, class: "waves", style: { height: `${names.length * rowH + 6}px` } }), ctx = canvas.getContext("2d"), light = settings.theme === "light", from = Math.max(0, history.length - Math.floor((w - 50) / step));
    ctx.scale(2, 2);
    names.forEach((o, k) => {
      const y = k * rowH + 5;
      ctx.fillStyle = light ? "#6b727b" : "#a3aab3";
      ctx.font = "12px Inter, Roboto, sans-serif";
      ctx.fillText(o.name.slice(0, 6), 2, y + 13);
      ctx.beginPath();
      ctx.strokeStyle = k < logic.inputs.length ? (light ? "#1f6feb" : "#6ea8ff") : light ? "#2b8a3e" : "#5fc474";
      ctx.lineWidth = 1.6;
      history.slice(from).forEach((h_, i) => { const v = h_[k], x = 46 + i * step, level = y + (v === null ? 8 : v ? 0 : 16); if (i) ctx.lineTo(x, level); else ctx.moveTo(x, level); ctx.lineTo(x + step, level); });
      ctx.stroke();
    });
    return canvas;
  }

  // Electric circuits --------------------------------------------------------------------------------------

  showCircuit() {
    const { circuit, body } = this, ac = this.mode === "ac", result = ac ? circuit.signal(this.hz ?? circuit.hz) : circuit.rest();
    this.drawCircuit(result, ac);
    const polar = ([a, b]) => `${nice(Math.hypot(a, b), "").trim()}`, show = (v, unit) => (!v ? "" : ac ? `${nice(Math.hypot(...v), unit)} \u2220${Math.round((Math.atan2(v[1], v[0]) * 1800) / Math.PI) / 10}\u00b0` : nice(v[0], unit));
    const modes = circuit.hasAc && segments([["dc", "At rest (DC)"], ["ac", "Signal (AC)"]], this.mode, (m) => { this.mode = m; this.showCircuit(); });
    const frequency = ac && h("label", { class: "try-hz" }, "Frequency", h("input", { type: "text", value: nice(this.hz ?? circuit.hz, "Hz"), "aria-label": "Frequency", onchange: (e) => { const m = e.target.value.replace(/\s/g, "").match(/^([\d.]+)([kM]?)/); if (m) { this.hz = Number(m[1]) * ({ k: 1e3, M: 1e6 }[m[2]] || 1); this.showCircuit(); } } }));
    const parts = [h("div", { class: "try-head" }, modes, frequency)];
    if (!result) parts.push(h("p", { class: "problem" }, "There is no solution. Is a source short-circuited, or are two voltage sources in parallel?"));
    else {
      const nodes = circuit.order.filter((n) => n !== circuit.zero && result.volt[n]), rows = result.parts.filter(({ part }) => part.name);
      parts.push(h("div", { class: "try-title" }, h("h3", {}, "Voltages of the nodes"), button("Put on the Page", async () => this.ws.placeItems(await this.report(result, nodes, rows, show, ac)), { class: "chip" })), h("div", { class: "try-nodes" }, nodes.map((n) => h("span", {}, h("b", {}, circuit.names[n]), show(result.volt[n], "V")))),
        h("div", { class: "try-title" }, h("h3", {}, "Parts")), h("table", { class: "try-parts" }, h("tr", {}, ["", "Voltage", "Current", ac ? "" : "Power"].map((t) => h("th", {}, t))), rows.map(({ part, v, i, now }) => h("tr", {}, h("td", {}, part.name), h("td", {}, now ? (now.region ?? "") : show(v, "V")), h("td", {}, now ? show([now.ic ?? now.id ?? NaN, 0], "A").replace("?", "") : show(i, "A")), h("td", {}, !ac && v && i ? nice(v[0] * i[0], "W") : "")))));
      const transistors = !ac && result.parts.filter((p) => p.now?.gm);
      if (transistors?.length) parts.push(h("p", { class: "info" }, transistors.map((p) => `${p.part.name}: g\u2098 = ${nice(p.now.gm, "S")}${p.now.ib ? `, I_B = ${nice(p.now.ib, "A")}` : ""}`).join("; ")));
      const working = !ac && circuit.working();
      if (working) { const box = h("div", { class: "answer" }), more = button("Show Working", () => { box.replaceChildren(...linesOf(working, 16)); more.replaceWith(button("Put on the Page", async () => this.ws.placeItems(await sheet(working, { title: "Nodal analysis", color: settings.shape.c })), { class: "chip" })); }, { class: "chip" }); parts.push(h("div", { class: "try-title" }, h("h3", {}, "How to calculate it"), more), box); }
      if (circuit.hasAc && ac) parts.push(...this.response(nodes, polar));
    }
    const notes = [...circuit.notes, ...circuit.unknown.map((id) => `"${figure(id)?.n || id}" is not calculated.`)];
    if (notes.length) parts.push(h("ul", { class: "try-notes" }, notes.map((n) => h("li", {}, n))));
    const top = body.scrollTop;
    body.replaceChildren(h("div", { class: "tryout" }, parts));
    body.scrollTop = top;
  }

  drawCircuit(result, ac) {
    const { circuit } = this, chips = [], taken = [];
    // Nothing may lie on parts, on what is written beside them, or on each other
    for (const { item } of circuit.parts.concat(circuit.supplies)) {
      const wide = (item.cap || "").length * 7.2 + 6;
      taken.push([item.x + 4, item.y + 4, item.x + item.w - 4, item.y + item.h - 4]);
      if (item.cap) taken.push(item.w >= item.h ? [item.x + item.w / 2 - wide / 2, item.y - 16, item.x + item.w / 2 + wide / 2, item.y - 2] : [item.x + item.w + 2, item.y + item.h / 2 - 8, item.x + item.w + 4 + wide, item.y + item.h / 2 + 8]);
    }
    const covers = ([a, b, c, d]) => taken.reduce((sum, [l, t, r, u]) => sum + Math.max(0, Math.min(c, r) - Math.max(a, l)) * Math.max(0, Math.min(d, u) - Math.max(b, t)), 0);
    const put = (content, text, places, cls) => {
      const w = text.length * 7 + 12, boxes = places.map(([x, y, cost = 0]) => [covers([x - w / 2, y - 9, x + w / 2, y + 9]) + cost, x, y]).sort((a, b) => a[0] - b[0]), [, x, y] = boxes[0];
      taken.push([x - w / 2, y - 9, x + w / 2, y + 9]);
      chips.push(this.chip(content, x, y, cls));
    };
    if (result) {
      const size = (v) => (ac ? Math.hypot(...v) : v[0]);
      for (const n of circuit.order) {
        if (n === circuit.zero || !result.volt[n] || (ac && size(result.volt[n]) < 1e-9)) continue;
        const { wires, points } = circuit.nets[n], places = points.map(([x, y]) => [x, y - 12, 60]);
        for (const w of wires) w.poly.slice(1).forEach(([bx, by], i) => { const [ax, ay] = w.poly[i], level = ay === by; for (const k of [0.5, 0.25, 0.75]) places.push(level ? [ax + (bx - ax) * k, ay - 11, Math.abs(bx - ax) < 40 ? 30 : 0] : [ax, ay + (by - ay) * k, 25]); });
        const value = nice(size(result.volt[n]), "V");
        put([h("b", {}, circuit.names[n]), ` ${value}`], `${circuit.names[n]} ${value}`, places, "volt");
      }
      if (result.parts.length < 16) for (const { part, i, now } of result.parts) {
        const current = now ? now.ic ?? now.id : i && size(i), { item } = part;
        if (current === undefined || current === null || !part.name || Math.abs(current) < 1e-12) continue;
        const text = nice(Math.abs(current), "A"), half = text.length * 3.5 + 8, [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
        put(text, text, item.w >= item.h ? [[cx, item.y + item.h + 9], [cx, item.y - 25, 20]] : [[item.x + item.w + half, cy + 17], [item.x - half, cy, 5], [item.x + item.w + half, cy - 17, 10], [item.x - half, cy + 18, 15]], "amp");
      }
    }
    this.layer.replaceChildren(...chips);
    this.place();
  }

  /** How a node reacts to the frequency. */
  response(nodes, polar) {
    const { circuit } = this, start = this.watched !== undefined && nodes.includes(this.watched) ? this.watched : nodes[nodes.length - 1], canvas = h("canvas", { width: 680, height: 380, class: "response" }), text = h("p", { class: "info" });
    const draw = (n) => {
      this.watched = n;
      const middle = circuit.hz || 1000, from = 10 ** Math.floor(Math.log10(middle) - 2.5), to = from * 1e6, points = circuit.sweep(n, from, to, 150), ctx = canvas.getContext("2d"), light = settings.theme === "light", most = Math.max(...points.map((p) => p[1]), 1e-12), db = (v) => 20 * Math.log10(Math.max(v / most, 1e-5));
      const X = (hz) => 50 + (Math.log10(hz / from) / 6) * 610, Y = (d) => 20 + (-d / 80) * 300;
      ctx.clearRect(0, 0, 680, 380);
      ctx.font = "20px Inter, Roboto, sans-serif";
      ctx.lineWidth = 1;
      for (let i = 0; i <= 6; i++) { const x = X(from * 10 ** i); ctx.strokeStyle = light ? "#dfe2e6" : "#2c3035"; ctx.beginPath(); ctx.moveTo(x, 20); ctx.lineTo(x, 320); ctx.stroke(); ctx.fillStyle = light ? "#6b727b" : "#a3aab3"; ctx.textAlign = "center"; ctx.fillText(nice(from * 10 ** i, "").replace(" ", ""), x, 346); }
      for (let d = 0; d >= -80; d -= 20) { ctx.beginPath(); ctx.moveTo(50, Y(d)); ctx.lineTo(660, Y(d)); ctx.stroke(); ctx.textAlign = "right"; ctx.fillText(String(d).replace("-", "\u2212"), 44, Y(d) + 7); }
      ctx.fillText("Hz", 676, 370);
      ctx.strokeStyle = light ? "#1f6feb" : "#6ea8ff";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      points.forEach(([hz, a], i) => (i ? ctx.lineTo(X(hz), Math.min(322, Y(db(a)))) : ctx.moveTo(X(hz), Math.min(322, Y(db(a))))));
      ctx.stroke();
      const edges = points.slice(1).flatMap(([hz, a], i) => ((db(points[i][1]) + 3.01) * (db(a) + 3.01) < 0 ? [hz] : []));
      text.textContent = `Largest ${nice(most, "V")} (0 dB)${edges.length ? `; \u22123 dB at about ${edges.map((e) => nice(Number(e.toPrecision(2)), "Hz")).join(" and ")}` : ""}.`;
      picks.replaceChildren(...nodes.map((k) => button(circuit.names[k], () => draw(k), { class: k === n ? "chip on" : "chip" })));
    }, picks = h("span", { class: "row" });
    draw(start);
    void polar;
    return [h("div", { class: "try-title" }, h("h3", {}, "Over the frequency"), picks), canvas, text];
  }

  async report(result, nodes, rows, show, ac) {
    const { circuit } = this;
    return sheet([`Voltages: ${nodes.map((n) => `${circuit.names[n]} = ${show(result.volt[n], "V")}`).join(", ")}`, `Currents: ${rows.filter((r) => r.i || r.now).map(({ part, i, now }) => `${part.name} ${now ? nice(now.ic ?? now.id ?? 0, "A") : show(i, "A")}`).join(", ")}`], { title: ac ? `Results at ${nice(this.hz ?? circuit.hz, "Hz")}` : "Results", color: settings.shape.c });
  }
}
const SEGMENTS = { a: [64, 36, 92, 36], b: [94, 40, 94, 78], c: [94, 88, 94, 126], d: [64, 130, 92, 130], e: [62, 88, 62, 126], f: [62, 40, 62, 78], g: [64, 83, 92, 83] };

/** A finished table as one figure. */
export function tableItem(names, rows, line) {
  const cw = Math.max(30, ...names.map((n) => n.length * 8 + 12)), ch = 22, w = names.length * cw, high = (rows.length + 1) * ch, t = names.map((n, i) => [n, (i + 0.5) * cw, ch / 2, 12, "center", true]);
  rows.forEach((r, k) => r.forEach((v, i) => t.push([v, (i + 0.5) * cw, (k + 1.5) * ch, 12, "center"])));
  const d = `M0 0H${w}V${high}H0Z${rows.map((_, i) => `M0 ${(i + 1) * ch}H${w}`).join("")}${names.slice(1).map((_, i) => `M${(i + 1) * cw} 0V${high}`).join("")}M${line * cw - 2} 0V${high}M0 ${ch + 2}H${w}`;
  return { id: uid(), t: "fig", own: { w, h: high, d, t, flat: true, line: true }, x: 0, y: 0, w, h: high, c: settings.shape.c, w0: 1.4 };
}

/** A Karnaugh map with the values filled in. */
export function mapItem(vars, names, values) {
  const f = figure(`kmap${vars}`), gray = [0, 1, 3, 2], [rows, cols, split] = { 2: [[0, 1], [0, 1], 1], 3: [[0, 1], gray, 1], 4: [gray, gray, 2] }[vars], low = vars - split, t = [...f.t];
  t[0] = [names.slice(0, split).join(""), ...f.t[0].slice(1)];
  t[1] = [names.slice(split).join(""), ...f.t[1].slice(1)];
  rows.forEach((r, i) => cols.forEach((c, k) => { const v = values[(r << low) | c]; t.push([v === null ? "?" : v ? "1" : "0", 36 + 36 * (k + 0.5), 36 + 36 * (i + 0.5), 15, "center", Boolean(v)]); }));
  return { ...newFigure(`kmap${vars}`, settings.shape.c), id: uid(), fig: undefined, own: { w: f.w, h: f.h, d: f.d, t, flat: true, line: true } };
}
