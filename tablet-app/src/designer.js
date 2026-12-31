// Designing the screen on the screen itself: everything stays where it really is and is dragged to
// where it should be. Bars stand or lie, get another size or go away; buttons for important
// functions are dragged out of a drawer, to a free place or into a bar. "Preview" shows the result
// as it will be, and it can be tried out. For all notes, or only for the one that is open.
import { ACTIONS, actionFace, actionsOf, GROUPS } from "./actions.js";
import { chooseTools, orderedTools } from "./toolchoice.js";
import { anchorOf, barOf, BARS, OWN, PRESETS, readyLayout, SIZES, sketch, turnAt } from "./layout.js";
import { settings } from "./settings.js";
import { button, h, iconButton, segments, toast } from "./ui.js";

/** A small picture of a layout. */
export function layoutPicture(layout, area, width = 76) {
  const k = width / area.w;
  const bars = sketch(layout, area);
  return h("span", { class: "layout-picture", style: { width: `${width}px`, height: `${Math.round(area.h * k)}px` } }, bars.roof > 0 && h("i", { class: "roofing", style: { left: "0", top: "0", width: "100%", height: `${bars.roof * k}px` } }), Object.values(bars).map(({ x, y, w, h: height }) => h("i", { style: { left: `${x * k}px`, top: `${y * k}px`, width: `${Math.max(2, w * k)}px`, height: `${Math.max(2, height * k)}px` } })));
}
const copy = (v) => (v ? structuredClone(v) : v);
const EXTRA = ["position", "gadgets", "dock", "rail", "map"]; // bars that can be switched on and off

export function design(ws) {
  if (ws.designing || !ws.doc) return;
  const { doc } = ws, own = doc.meta.layout, kind = doc.isBoard ? "This Whiteboard" : "This Notebook";
  let scope = own ? "one" : "all", picked = null, changed = false, past = [], coming = [], sheet = null, group = GROUPS[0], lastBar = null;
  const state = ws.designing = { layout: copy(ws.layout) || ws.classicLayout(), preview: false, parts: false };
  state.layout.own ||= {};
  const start = { toolOrder: settings.toolOrder, hiddenTools: settings.hiddenTools };
  const which = () => ws.held; // "land" or "port"
  const bar = (id) => barOf(state.layout[which()], id), area = () => ({ w: ws.stage.clientWidth, h: ws.stage.clientHeight });
  const now = () => ({ layout: copy(state.layout), toolOrder: settings.toolOrder, hiddenTools: settings.hiddenTools });
  const back = (s) => { state.layout = copy(s.layout); settings.toolOrder = s.toolOrder; settings.hiddenTools = s.hiddenTools; };
  const remember = (was = now()) => { past = [...past, was].slice(-60); coming = []; changed = true; };
  const set = (id, values, side = which()) => { const s = state.layout[side] ||= {}; s[id] = { ...s[id], ...values }; };
  const latest = () => Math.max(0, ...Object.values(state.layout[which()] || {}).map((b) => b.n || 0));
  const change = (id, values) => { remember(); set(id, { ...values, n: latest() + 1 }); show(); };
  const step = (from, to) => { const s = from.pop(); if (!s) return; to.push(now()); back(s); if (picked && !ws.rects?.[picked]) picked = null; show(); };

  const frames = h("div", { class: "design-frames" }), tools = h("div", { class: "design-one", role: "toolbar", "aria-label": "Bar" }), panel = h("div", { class: "design-panel", role: "dialog", "aria-label": "Layout" });
  const guides = h("div", { class: "design-guides" }), mark = h("i", { class: "design-mark", hidden: true }), ghost = h("div", { class: "design-ghost", hidden: true });
  const cover = h("div", { class: "design", onpointerdown: (e) => { if (e.target === cover || e.target === frames) { picked = sheet = null; show(); } } }, guides, frames, mark, tools, panel, ghost);
  const pill = h("div", { class: "design-pill", hidden: true }, button("Back to Editing", () => preview(false)), button("Done", () => end(true), { class: "main" }));

  // Bars ---------------------------------------------------------------------------------------------------

  /** Follows a pointer until it is lifted. */
  const follow = (element, down, move, up) => {
    element.setPointerCapture(down.pointerId);
    const stop = (e) => { for (const [type, f] of [["pointermove", move], ["pointerup", stop], ["pointercancel", stop]]) element.removeEventListener(type, f); up(e); };
    for (const [type, f] of [["pointermove", move], ["pointerup", stop], ["pointercancel", stop]]) element.addEventListener(type, f);
  };
  const at = (e) => { const root = ws.stage.getBoundingClientRect(); return [e.clientX - root.left, e.clientY - root.top]; };

  /** Lines that show what a bar keeps to: the middle of the screen, or an edge. */
  const guide = (id) => {
    const lines = [], b = id && bar(id), r = id && ws.rects[id], { w, h: height } = area();
    if (b && r) {
      if (b.a[0] === "c" && !b.x) lines.push({ left: `${w / 2}px`, top: 0, bottom: 0 });
      if (b.a[1] === "m" && !b.y) lines.push({ top: `${height / 2}px`, left: 0, right: 0 });
      if (b.a[0] === "l" && !b.x) lines.push({ left: `${r.x - 1}px`, top: 0, bottom: 0 });
      if (b.a[0] === "r" && !b.x) lines.push({ left: `${r.x + r.w}px`, top: 0, bottom: 0 });
      if (b.a[1] === "t" && !b.y && r.y > 2) lines.push({ top: `${r.y - 1}px`, left: 0, right: 0 });
      if (b.a[1] === "b" && !b.y) lines.push({ top: `${r.y + r.h}px`, left: 0, right: 0 });
    }
    guides.replaceChildren(...lines.map((l) => h("i", { class: l.bottom === 0 ? "upright" : "level", style: l })));
  };

  const dragBar = (id, element, down) => {
    const before = now(), r = { ...ws.rects[id] }, size = area(), [sx, sy] = at(down), [dx, dy] = [sx - r.x, sy - r.y];
    let moved = false, grip = null;
    follow(element, down, (e) => {
      const [px, py] = at(e);
      if (!moved && Math.hypot(px - sx, py - sy) < 6) return;
      if (!moved) { moved = true; cover.classList.add("moving"); }
      // At an edge it turns, everywhere else it stays as it is
      const turn = BARS[id].turns ? turnAt(px, py, size) : null;
      if (turn !== null && turn !== bar(id).v) { set(id, { v: turn, n: 1000 }); ws.arrange(); grip = true; }
      const n = ws.rects[id], x = grip ? px - n.w / 2 : Math.max(0, Math.min(size.w - r.w, px - dx)), y = grip ? py - Math.min(n.h / 2, 60) : Math.max(0, Math.min(size.h - r.h, py - dy));
      set(id, { ...anchorOf({ x, y, w: n.w, h: n.h }, size), n: 1000 });
      ws.arrange();
      place();
      guide(id);
    }, () => {
      cover.classList.remove("moving");
      guide(null);
      if (moved) { remember(before); const side = state.layout[which()]; delete side[id].n; set(id, { n: latest() + 1 }); }
      show();
    });
  };

  const frame = (id) => {
    const r = ws.rects?.[id];
    if (!r) return null;
    const element = h("div", { class: `design-frame${id === picked ? " on" : ""}`, role: "button", tabIndex: 0, "aria-label": BARS[id].n, title: BARS[id].n, style: { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` } });
    element.addEventListener("keydown", (e) => { if (e.key === "Enter") { picked = id; show(); } });
    element.addEventListener("pointerdown", (down) => {
      down.preventDefault();
      // In a bar that was chosen before, single buttons are moved
      const one = picked === id && buttonAt(id, down);
      sheet = null;
      picked = id;
      if (one) return dragButton(element, down, one);
      dragBar(id, element, down);
    });
    element.bar = id;
    return element;
  };
  const place = () => {
    for (const f of frames.children) { const r = ws.rects[f.bar]; if (r) Object.assign(f.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); f.classList.toggle("on", f.bar === picked); }
    placeTools();
  };
  /** The small bar for the chosen one stands beside it, wherever there is room. */
  const placeTools = () => {
    const r = picked && ws.rects[picked];
    tools.hidden = !r;
    if (!r) return;
    const { w, h: height } = area(), [tw, th] = [tools.offsetWidth, tools.offsetHeight], tall = r.h > r.w;
    let [x, y] = tall ? [r.x + r.w + 12 + tw < w ? r.x + r.w + 12 : r.x - tw - 12, r.y + r.h / 2 - th / 2] : [r.x + r.w / 2 - tw / 2, r.y + r.h + 12 + th < height ? r.y + r.h + 12 : r.y - th - 12];
    x = Math.max(6, Math.min(w - tw - 6, x));
    y = Math.max(6, Math.min(height - th - 6, y));
    tools.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  };

  // Single buttons ------------------------------------------------------------------------------------------

  /** Buttons of a bar that can be moved: [{ element, what }] */
  const buttonsOf = (id) => (BARS[id].own ? [...ws.own[id].querySelectorAll("[data-action]")].map((element) => ({ element, id, action: element.dataset.action })) : id === "tools" ? [...ws.tools.querySelectorAll("[data-tool]")].map((element) => ({ element, id, tool: element.dataset.tool })) : []);
  const buttonAt = (id, { clientX: x, clientY: y }) => buttonsOf(id).find(({ element }) => { const r = element.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });

  /** Where a button would go: into a bar before one of its buttons, to a free place, or away. */
  const targetOf = (e, one) => {
    const inside = (r, more) => e.clientX > r.left - more && e.clientX < r.right + more && e.clientY > r.top - more && e.clientY < r.bottom + more;
    if (!panel.hidden && inside(panel.getBoundingClientRect(), 0)) return { away: true };
    for (const id of one.tool ? ["tools"] : OWN) {
      const element = id === "tools" ? ws.tools : ws.own[id];
      if (element.hidden || !element.offsetWidth) continue;
      if (!inside(element.getBoundingClientRect(), 16)) continue;
      const list = buttonsOf(id).filter((b) => b.element !== one.element), upright = id === "tools" ? bar("tools").v : bar(id).v, spots = list.map(({ element: b }) => b.getBoundingClientRect());
      const before = spots.findIndex((r) => (upright && spots.every((s) => Math.abs(s.left - spots[0].left) < 4) ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2 && e.clientY < r.bottom)), index = before < 0 ? list.length : before, r = spots[before < 0 ? spots.length - 1 : before];
      return { id, index, before: list[index], line: r && (upright ? { x: r.left, y: before < 0 ? r.bottom + 1 : r.top - 3, w: r.width, h: 3 } : { x: before < 0 ? r.right + 1 : r.left - 3, y: r.top, w: 3, h: r.height }) };
    }
    return one.tool ? { away: true } : { free: true };
  };

  /** `one`: a button of a bar { element, id, action or tool }, or a new one from the drawer { action }. */
  const dragButton = (element, down, one) => {
    const before = now(), root = ws.stage.getBoundingClientRect();
    let moved = false, target = null;
    follow(element, down, (e) => {
      if (!moved && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 7) return;
      if (!moved) {
        moved = true;
        cover.classList.add("moving");
        ghost.replaceChildren(...(one.action ? actionFace(one.action) : [one.element.querySelector("svg").cloneNode(true)]).filter(Boolean));
        ghost.hidden = false;
        one.element?.classList.add("lifted");
      }
      target = targetOf(e, one);
      ghost.classList.toggle("away", Boolean(target.away));
      ghost.style.transform = `translate(${e.clientX - root.left - 29}px, ${e.clientY - root.top - 27}px)`;
      mark.hidden = !target.line;
      if (target.line) Object.assign(mark.style, { left: `${target.line.x - root.left}px`, top: `${target.line.y - root.top}px`, width: `${target.line.w}px`, height: `${target.line.h}px` });
    }, (e) => {
      cover.classList.remove("moving");
      ghost.hidden = mark.hidden = true;
      one.element?.classList.remove("lifted");
      if (!moved) { if (!one.id) tapTile(one.action); else show(); return; }
      if (e.type === "pointercancel" || !target) return show();
      if (one.tool) dropTool(one, target); else dropAction(one, target, at(e));
      remember(before);
      show();
    });
  };

  const dropTool = ({ tool }, target) => {
    if (target.away) { if (tool !== "pen") settings.hiddenTools = [...settings.hiddenTools.filter((t) => t !== tool), tool]; return; }
    const names = orderedTools().map(([n]) => n).filter((n) => n !== tool), i = target.before ? names.indexOf(target.before.tool) : names.indexOf(buttonsOf("tools").filter((b) => b.tool !== tool).at(-1)?.tool) + 1;
    names.splice(i, 0, tool);
    settings.toolOrder = names;
    settings.hiddenTools = settings.hiddenTools.filter((t) => t !== tool);
  };

  const take = (id, action) => { const { own: bars } = state.layout; bars[id] = bars[id].filter((a) => a !== action); if (!bars[id].length) { delete bars[id]; for (const side of ["land", "port"]) delete state.layout[side]?.[id]; if (picked === id) picked = null; } };
  const dropAction = (one, target, [x, y]) => {
    const bars = state.layout.own;
    if (target.away) { if (one.id) take(one.id, one.action); return; }
    if (target.id) {
      if (one.id && one.id !== target.id) take(one.id, one.action);
      const list = bars[target.id].filter((a) => a !== one.action);
      list.splice(target.index, 0, one.action);
      bars[target.id] = list;
      picked = lastBar = target.id;
      return;
    }
    if (one.id) take(one.id, one.action);
    const size = area(), box = { x: x - 30, y: y - 27, w: 60, h: 54 };
    newBar([one.action], { ...anchorOf(box, size), v: turnAt(x, y, size) ?? 0 });
  };
  const newBar = (actions, values) => {
    const id = OWN.find((o) => !state.layout.own[o]);
    if (!id) return void toast("There is room for six bars. Drop it into one of them.");
    state.layout.own[id] = actions;
    for (const side of ["land", "port"]) set(id, { ...values, n: latest() + 1 }, side);
    picked = lastBar = id;
  };
  /** A tap on a function: into the bar that was used last, or out of it again. */
  const tapTile = (action) => {
    const bars = state.layout.own, there = Object.keys(bars).find((id) => bars[id].includes(action));
    remember();
    if (there) take(there, action);
    else if (bars[lastBar] || Object.keys(bars).length) { const id = bars[lastBar] ? lastBar : Object.keys(bars)[0]; bars[id] = [...bars[id], action]; lastBar = id; }
    else newBar([action], { a: "rm", x: 0, y: 0, v: 1 });
    show();
  };

  // What one can choose ---------------------------------------------------------------------------------------

  /** Beside the chosen bar: how it stands, its size, and whether it is there. */
  const showTools = () => {
    if (!picked || !ws.rects?.[picked]) { tools.replaceChildren(); return placeTools(); }
    const b = bar(picked), id = picked, grip = iconButton("grip", `Move ${BARS[id].n}`, () => {}, { class: "design-grip" });
    grip.addEventListener("pointerdown", (e) => { e.preventDefault(); dragBar(id, grip, e); });
    tools.replaceChildren(...[
      grip, h("strong", {}, BARS[id].n.replace(/ \d$/, "")),
      BARS[id].turns && segments([[0, "Horizontal"], [1, "Vertical"]], b.v ? 1 : 0, (v) => change(id, { v })),
      segments(SIZES, b.s, (s) => change(id, { s })),
      BARS[id].own && button("Names", () => change(id, { names: b.names === 0 ? 1 : 0 }), { class: b.names === 0 ? "chip" : "chip on", "aria-pressed": String(b.names !== 0) }),
      BARS[id].own && iconButton("trash", "Remove Bar", () => { remember(); for (const a of [...state.layout.own[id]]) take(id, a); show(); }, { class: "danger" }),
      id === "options" && button("With the Tools", () => { picked = "tools"; change(id, { own: 0 }); }, { class: "chip" }),
      id === "tools" && button(bar("options").own ? "Join Options" : "Separate Options", () => { const apart = !bar("options").own; change("options", apart ? { own: 1, a: b.a === "ct" ? "cb" : "ct", v: 0, x: 0, y: 0 } : { own: 0 }); if (apart) { picked = "options"; show(); } }, { class: "chip" }),
      id === "tools" && button("Choose Tools...", () => { const was = now(); chooseTools().then(() => { remember(was); show(); }); }, { class: "chip" }),
      EXTRA.includes(id) && button("Hide", () => { picked = null; change(id, { off: 1 }); }, { class: "chip" }),
    ].filter(Boolean));
    placeTools();
  };

  const presets = () => {
    const screen = area(), sameAs = (preset) => { const ready = readyLayout(preset, settings), ids = Object.keys(BARS).filter((id) => !BARS[id].own || state.layout.own[id]); return JSON.stringify(ready.own || {}) === JSON.stringify(state.layout.own) && ids.every((id) => JSON.stringify({ ...barOf(ready[which()], id), n: 0 }) === JSON.stringify({ ...bar(id), n: 0 })); };
    return h("div", { class: "design-presets" }, PRESETS.map(([id, name, preset]) => button([layoutPicture(preset, screen), h("span", {}, name)], () => { remember(); state.layout = { own: {}, ...readyLayout(preset, settings) }; picked = null; show(); }, { class: sameAs(preset) ? "on" : "", "data-preset": id, "aria-pressed": String(sameAs(preset)) })));
  };

  const drawer = () => {
    const inUse = new Set(Object.values(state.layout.own).flat());
    const tile = (action) => {
      const element = h("button", { type: "button", class: `design-tile${inUse.has(action) ? " on" : ""}`, "aria-label": `Add ${ACTIONS[action][0]}`, "aria-pressed": String(inUse.has(action)), title: ACTIONS[action][0] }, ...actionFace(action, false).filter(Boolean), h("span", {}, ACTIONS[action][0]));
      element.addEventListener("pointerdown", (e) => { e.preventDefault(); dragButton(element, e, { action }); });
      element.addEventListener("keydown", (e) => { if (e.key === "Enter") tapTile(action); });
      return element;
    };
    const switches = () => [
      ...EXTRA.filter((id) => id !== "map" || doc.isBoard).map((id) => button(BARS[id].n, () => { picked = bar(id).off ? id : null; change(id, { off: bar(id).off ? 0 : 1 }); }, { class: bar(id).off ? "chip" : "chip on", "aria-pressed": String(!bar(id).off) })),
      button("Place of Circuit Parts", () => { state.parts = !state.parts; picked = state.parts ? "parts" : null; show(); }, { class: state.parts ? "chip on" : "chip", "aria-pressed": String(state.parts) }),
    ];
    return h("div", { class: "design-drawer" }, h("div", { class: "design-groups" }, [...GROUPS, "Bars"].map((g) => button(g, () => { group = g; show(); }, { class: g === group ? "chip on" : "chip", "aria-pressed": String(g === group) }))),
      h("div", { class: group === "Bars" ? "design-switches" : "design-tiles" }, group === "Bars" ? switches() : actionsOf(group).map(tile)));
  };

  const showPanel = () => panel.replaceChildren(...[
    sheet === "ready" && presets(), sheet === "add" && drawer(),
    h("div", { class: "design-strip" }, h("i", { class: "design-hold", title: "Move this bar" }),
      iconButton("undo", "Undo Layout Change", () => step(past, coming), { disabled: !past.length }), iconButton("redo", "Redo Layout Change", () => step(coming, past), { disabled: !coming.length }), h("hr"),
      button("Add Buttons", () => { sheet = sheet === "add" ? null : "add"; show(); }, { class: sheet === "add" ? "chip on" : "chip", "aria-pressed": String(sheet === "add") }), button("Ready Layouts", () => { sheet = sheet === "ready" ? null : "ready"; show(); }, { class: sheet === "ready" ? "chip on" : "chip", "aria-pressed": String(sheet === "ready") }),
      button("Preview", () => preview(true), { class: "chip" }), h("hr"),
      h("div", { class: "design-head" }, segments([["all", "All Notes"], ["one", kind]], scope, (v) => { scope = v; changed = true; show(); })), h("hr"),
      button("Cancel", () => end(false)), button("Done", () => end(true), { class: "main" })),
  ].filter(Boolean));

  const show = () => {
    ws.showTools();
    ws.arrange();
    if (picked && !ws.rects?.[picked]) picked = null;
    frames.replaceChildren(...Object.keys(BARS).map(frame).filter(Boolean));
    showTools();
    showPanel();
    keep();
  };

  /** The bar of the editor stays on the screen, also when something opens above it. */
  const spot = { x: null, y: null };
  const keep = () => {
    const { w, h: height } = area(), [pw, ph] = [panel.offsetWidth, panel.offsetHeight], strip = panel.lastElementChild.offsetHeight;
    const cx = spot.x ?? w / 2, low = spot.y ?? height * 0.64;
    Object.assign(panel.style, { left: `${Math.max(6, Math.min(w - pw - 6, cx - pw / 2))}px`, top: `${Math.max(6, Math.min(height - ph - 6, low - ph + strip))}px` });
  };
  panel.addEventListener("pointerdown", (down) => {
    if (down.target.closest("button, .design-tiles, .design-presets, .design-switches")) return;
    down.preventDefault();
    const strip = panel.lastElementChild.getBoundingClientRect(), root = ws.stage.getBoundingClientRect(), [dx, dy] = [down.clientX - strip.left - strip.width / 2, down.clientY - strip.top];
    follow(panel, down, (e) => { spot.x = e.clientX - dx - root.left; spot.y = e.clientY - dy - root.top; keep(); }, () => {});
  });

  // Trying it out, and the end -----------------------------------------------------------------------------------

  const preview = (on) => {
    state.preview = on;
    cover.hidden = on;
    pill.hidden = !on;
    ws.root.classList.toggle("designing", !on);
    ws.showTools();
    ws.arrange();
    if (!on) show();
  };
  const plain = () => !Object.keys(state.layout.own).length && settings.side !== "right" && !settings.partsRight && ["land", "port"].every((k) => Object.keys(BARS).every((id) => BARS[id].own || JSON.stringify({ ...barOf(state.layout[k], id), n: 0 }) === JSON.stringify({ ...barOf(readyLayout(null, settings)[k], id), n: 0 })));
  const end = async (save) => {
    if (!save) back({ ...start, layout: state.layout });
    ws.designing = null;
    cover.remove();
    pill.remove();
    removeEventListener("resize", onSize);
    ws.root.classList.remove("designing");
    if (save && changed) {
      const layout = plain() ? null : state.layout;
      if (scope === "one") await ws.app.updateMeta(doc.meta.id, { layout: layout || "classic" });
      else { settings.layout = layout; if (own) await ws.app.updateMeta(doc.meta.id, { layout: undefined }); }
      // What the layout shows is not switched off somewhere else
      for (const id of ["dock", "rail", "map"]) if (!["land", "port"].every((k) => barOf(state.layout[k], id).off)) { if (!settings[id] && !barOf(state.layout[which()], id).off) settings[id] = true; }
    }
    ws.showTools();
    ws.arrange();
    ws.editor?.resize();
  };
  state.end = end;
  state.back = () => (state.preview ? preview(false) : end(false));
  const onSize = () => requestAnimationFrame(() => ws.designing === state && !state.preview && show());
  addEventListener("resize", onSize);
  ws.root.classList.add("designing");
  ws.stage.append(cover, pill);
  show();
}
