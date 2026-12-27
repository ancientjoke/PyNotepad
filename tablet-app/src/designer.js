// Designing the screen: the real bars are dragged to where they should be, stand or lie, get another
// size or go away. For all notes, or only for the one that is open.
import { chooseTools } from "./toolchoice.js";
import { anchorOf, barOf, BARS, PRESETS, readyLayout, SIZES, sketch, turnAt } from "./layout.js";
import { settings } from "./settings.js";
import { button, h, iconButton, segments } from "./ui.js";

/** A small picture of a layout. */
export function layoutPicture(layout, area, width = 76) {
  const k = width / area.w;
  const bars = sketch(layout, area);
  return h("span", { class: "layout-picture", style: { width: `${width}px`, height: `${Math.round(area.h * k)}px` } }, bars.roof > 0 && h("i", { class: "roofing", style: { left: "0", top: "0", width: "100%", height: `${bars.roof * k}px` } }), Object.values(bars).map((r) => h("i", { style: { left: `${r.x * k}px`, top: `${r.y * k}px`, width: `${Math.max(3, r.w * k)}px`, height: `${Math.max(3, r.h * k)}px` } })));
}
const copy = (v) => (v ? structuredClone(v) : v);

export function design(ws) {
  if (ws.designing || !ws.doc) return;
  const { doc } = ws, own = doc.meta.layout, kind = doc.isBoard ? "This Whiteboard" : "This Notebook";
  let scope = own ? "one" : "all", picked = null, changed = false, past = [];
  const state = ws.designing = { layout: copy(ws.layout) || ws.classicLayout() };
  const which = () => ws.held; // "land" or "port"
  const bar = (id) => barOf(state.layout[which()], id);
  const remember = () => { past.push(copy(state.layout)); past = past.slice(-60); changed = true; };
  const set = (id, values) => { const side = state.layout[which()] ||= {}; side[id] = { ...side[id], ...values }; };
  const latest = () => Math.max(0, ...Object.values(state.layout[which()] || {}).map((b) => b.n || 0));
  const change = (id, values) => { remember(); set(id, { ...values, n: latest() + 1 }); show(); };

  const frames = h("div", { class: "design-frames" }), panel = h("div", { class: "design-panel", role: "dialog", "aria-label": "Layout" }), cover = h("div", { class: "design", onpointerdown: (e) => { if (e.target === cover || e.target === frames) { picked = null; show(); } } }, frames, panel);
  const area = () => ({ w: ws.stage.clientWidth, h: ws.stage.clientHeight });

  const frame = (id) => {
    const r = ws.rects?.[id], b = bar(id);
    if (!r) return null;
    const element = h("div", { class: `design-frame ${id === picked ? "on" : ""} ${b.off ? "off" : ""} ${r.w < 100 ? (r.h > 120 ? "narrow" : "tiny") : ""} ${r.x + r.w > area().w - 60 ? "at-edge" : ""}`, role: "button", tabIndex: 0, "aria-label": BARS[id].n, style: { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` } }, h("b", {}, BARS[id].n));
    element.addEventListener("keydown", (e) => { if (e.key === "Enter") { picked = id; show(); } });
    element.addEventListener("pointerdown", (down) => {
      down.preventDefault();
      element.setPointerCapture(down.pointerId);
      const before = copy(state.layout), [dx, dy] = [down.clientX - r.x, down.clientY - r.y], size = area(), root = ws.stage.getBoundingClientRect();
      let moved = false;
      picked = id;
      const at = (e) => ({ ...ws.rects[id], x: Math.max(0, Math.min(size.w - r.w, e.clientX - dx)), y: Math.max(0, Math.min(size.h - r.h, e.clientY - dy)) });
      const move = (e) => {
        if (!moved && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6) return;
        moved = true;
        // At an edge it turns, everywhere else it stays as it is
        const now = bar(id), turn = BARS[id].turns ? turnAt(e.clientX - root.left, e.clientY - root.top, size) : null;
        if (turn !== null && turn !== now.v) {
          set(id, { v: turn, n: 1000 });
          ws.arrange(true);
          const n = ws.rects[id], [px, py] = [e.clientX - root.left, e.clientY - root.top];
          Object.assign(r, { w: n.w, h: n.h });
          element.grip = [n.w / 2, Math.min(n.h / 2, 60)];
          set(id, anchorOf({ x: px - n.w / 2, y: py - n.h / 2, w: n.w, h: n.h }, size));
        } else {
          const box = element.grip ? { ...ws.rects[id], x: e.clientX - root.left - ws.rects[id].w / 2, y: e.clientY - root.top - ws.rects[id].h / 2 } : at(e);
          set(id, { ...anchorOf(box, size), n: 1000 });
        }
        ws.arrange(true);
        place();
      };
      const up = () => {
        for (const [type, f] of [["pointermove", move], ["pointerup", up], ["pointercancel", up]]) element.removeEventListener(type, f);
        if (moved) { past.push(before); changed = true; const list = state.layout[which()]; delete list[id].n; set(id, { n: latest() + 1 }); }
        show();
      };
      for (const [type, f] of [["pointermove", move], ["pointerup", up], ["pointercancel", up]]) element.addEventListener(type, f);
    });
    element.bar = id;
    return element;
  };
  /** Frames follow the bars while one is dragged. */
  const place = () => { for (const f of frames.children) { const r = ws.rects[f.bar]; if (r) Object.assign(f.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); } frames.querySelectorAll(".design-frame").forEach((f) => f.classList.toggle("on", f.bar === picked)); };

  const inspector = () => {
    if (!picked) return h("div", { class: "design-bars" }, Object.keys(BARS).filter((id) => ws.rects?.[id] && !BARS[id].always).map((id) => button(BARS[id].n, () => change(id, { off: bar(id).off ? 0 : 1 }), { class: bar(id).off ? "chip" : "chip on", "aria-pressed": String(!bar(id).off) })));
    const b = bar(picked), name = BARS[picked].n;
    return h("div", { class: "design-one" }, h("strong", {}, name),
      BARS[picked].turns && segments([[0, "Horizontal"], [1, "Vertical"]], b.v ? 1 : 0, (v) => change(picked, { v })),
      segments(SIZES, b.s, (s) => change(picked, { s })),
      picked === "options" && button("With the Tools", () => { const id = picked; picked = "tools"; change(id, { own: 0 }); }, { class: "chip" }),
      picked === "tools" && button(bar("options").own ? "Join Options" : "Separate Options", () => { change("options", bar("options").own ? { own: 0 } : { own: 1, a: b.a === "ct" ? "cb" : "ct", v: 0, x: 0, y: 0 }); if (bar("options").own) { picked = "options"; show(); } }, { class: "chip" }),
      picked === "tools" && button("Choose Tools...", () => chooseTools().then(() => show()), { class: "chip" }),
      !BARS[picked].always && button(b.off ? "Hidden" : "Shown", () => change(picked, { off: b.off ? 0 : 1 }), { class: b.off ? "chip" : "chip on", "aria-pressed": String(!b.off) }));
  };
  const show = () => {
    ws.showTools();
    ws.arrange(true);
    frames.replaceChildren(...Object.keys(BARS).map(frame).filter(Boolean));
    const screen = area(), same = (preset) => JSON.stringify(Object.keys(BARS).map((id) => ({ ...barOf(readyLayout(preset, settings).land, id), n: 0 }))) === JSON.stringify(Object.keys(BARS).map((id) => ({ ...bar(id), n: 0 })));
    panel.replaceChildren(
      h("div", { class: "design-head" }, h("strong", {}, "Layout"), segments([["all", "All Notes"], ["one", kind]], scope, (v) => { scope = v; changed = true; show(); })),
      h("div", { class: "design-presets" }, PRESETS.map(([id, name, preset]) => button([layoutPicture(preset, screen), h("span", {}, name)], () => { remember(); state.layout = readyLayout(preset, settings); picked = null; show(); }, { class: same(preset) ? "on" : "", "aria-label": name, "data-preset": id }))),
      inspector(),
      h("div", { class: "design-foot" }, iconButton("undo", "Undo Layout Change", () => { state.layout = past.pop() || state.layout; picked = null; show(); }, { disabled: !past.length }), h("span", { class: "space" }), button("Cancel", () => end(false)), button("Done", () => end(true), { class: "main" })));
  };
  const plain = () => settings.side !== "right" && !settings.partsRight && ["land", "port"].every((k) => Object.keys(BARS).every((id) => JSON.stringify({ ...barOf(state.layout[k], id), n: 0 }) === JSON.stringify({ ...barOf(readyLayout(null, settings)[k], id), n: 0 })));
  const end = async (save) => {
    ws.designing = null;
    cover.remove();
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
  ws.root.classList.add("designing");
  ws.stage.append(cover);
  show();
  // It can be pushed away if something is below it
  panel.addEventListener("pointerdown", (down) => {
    if (!down.target.closest(".design-head") || down.target.closest("button")) return;
    const box = panel.getBoundingClientRect(), [dx, dy] = [down.clientX - box.left, down.clientY - box.top];
    panel.setPointerCapture(down.pointerId);
    const move = (e) => Object.assign(panel.style, { left: `${Math.max(4, Math.min(innerWidth - box.width - 4, e.clientX - dx))}px`, top: `${Math.max(4, Math.min(innerHeight - box.height - 4, e.clientY - dy))}px`, transform: "none" });
    panel.addEventListener("pointermove", move);
    panel.addEventListener("pointerup", () => panel.removeEventListener("pointermove", move), { once: true });
  });
}
