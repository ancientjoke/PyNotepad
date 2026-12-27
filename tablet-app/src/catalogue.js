// The catalogue: figures, ready circuits and formulas by course and topic, with explanations and
// practice. It is a window beside the page, so everything can be used while one writes.

import { TOPICS, COURSES } from "./catalog/courses.js";
import { noteOf } from "./catalog/notes.js";
import { build as buildReady, READY, readyCircuit } from "./catalog/ready.js";
import { figure, FIGURES, GROUPS } from "./figures.js";
import { formula, formulaItem, sheet } from "./formulas.js";
import { courseOverview, EXPLORERS, explorer, lessonPage } from "./lesson.js";
import { drawFigureInto } from "./gadgets.js";
import { boundsOf } from "./ink.js";
import { union } from "./geometry.js";
import { Logic } from "./logic.js";
import { newFigure } from "./figures.js";
import { Practice, progress } from "./practice.js";
import { drawItem } from "./render.js";
import { settings } from "./settings.js";
import { button, h, iconButton, segments } from "./ui.js";
import { icon } from "./icons.js";

const words = (text) => text.toLowerCase().split(/\s+/).filter(Boolean);
const topicsOf = (id) => TOPICS.filter((t) => t.topic.figs.includes(id) || t.topic.ready.includes(id));

/** Draw a ready circuit into a canvas. */
export function drawReadyInto(canvas, id, dark, margin = 26) {
  const items = buildReady(id), ctx = canvas.getContext("2d"), box = items.reduce((b, i) => union(b, boundsOf(i)), null), wide = box.w + 40, high = box.h + 34, k = Math.min((canvas.width - margin) / wide, (canvas.height - margin) / high, 1.8);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(k, 0, 0, k, (canvas.width - wide * k) / 2 - box.x * k, (canvas.height - high * k) / 2 + 16 * k - box.y * k);
  for (const item of items) drawItem(ctx, item, { dark, pixels: k });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** The truth table of a gate or block that has no memory, from trying it out. */
function truthOf(id) {
  const l = new Logic([{ ...newFigure(id), id: "x" }]);
  return l.gates.length === 1 && l.inputs.length <= 4 ? l.table() : null;
}

/**
 * `ws` is the workspace. Returns what fills the window. `start` may be the id of a figure that is
 * shown with its explanation.
 */
export function catalogue(ws, start = null) {
  return (body) => {
    const state = { place: "ELEC2300", tab: "learn", ...settings.catalogue, query: "", detail: start, explore: null }, dark = () => settings.theme !== "light";
    const keep = (values) => { Object.assign(state, values); settings.catalogue = { place: state.place, tab: state.tab }; };
    const side = h("nav", { class: "cat-side", "aria-label": "Courses" }), main = h("div", { class: "cat-main" }), tabs = h("div", { class: "cat-tabs" });
    const search = h("input", { type: "search", placeholder: "Search figures, circuits, formulas", "aria-label": "Search the Catalogue", oninput: () => { state.query = search.value; state.detail = state.explore = null; if (state.tab === "practice") keep({ tab: "figures" }); show(); } });
    let watch = null;
    const lazily = (canvas, paint) => { canvas.paint = paint; watch.observe(canvas); return canvas; };
    const fresh = () => { watch?.disconnect(); watch = new IntersectionObserver((entries) => { for (const { isIntersecting, target } of entries) if (isIntersecting) { watch.unobserve(target); target.paint(target); } }, { root: main, rootMargin: "200px" }); };
    const used = (id) => { settings.recentFigures = [id, ...settings.recentFigures.filter((o) => o !== id)].slice(0, 24); };
    const picture = (id, w, height, big = false) => { const canvas = h("canvas", { width: w * 2, height: height * 2, class: big ? "big" : "", style: { width: `${w}px`, height: `${height}px` } }); (readyCircuit(id) ? drawReadyInto : drawFigureInto)(canvas, id, dark(), big ? 40 : 22); return canvas; };

    // What is chosen at the left ------------------------------------------------------------------------
    const chosen = () => { const [course, index] = state.place.split(" "); return TOPICS.filter((t) => t.course.id === course && (index === undefined || t.index === Number(index))); };
    const showSide = () => {
      const entry = (id, name, count, cls = "") => button([h("span", { class: "text" }, name), count !== null && h("span", { class: "count" }, String(count))], () => { search.value = state.query = ""; state.detail = state.explore = null; keep({ place: id }); if (state.tab === "learn" && !chosen().length) keep({ tab: "figures" }); show(); }, { class: `${cls} ${state.place === id && !state.query ? "on" : ""}`, "aria-pressed": String(state.place === id && !state.query) });
      const parts = [], open = state.place.split(" ")[0];
      for (const course of COURSES) {
        const n = new Set(course.topics.flatMap((t) => [...t.figs, ...t.ready])).size;
        parts.push(entry(course.id, h("span", {}, h("b", {}, course.id), h("small", {}, course.n)), n, "course"));
        if (open === course.id) course.topics.forEach((t, i) => parts.push(entry(`${course.id} ${i}`, t.n, t.figs.length + t.ready.length, "topic")));
      }
      parts.push(h("hr"), entry("recent", "Recent", settings.recentFigures.filter((id) => figure(id) || readyCircuit(id)).length), entry("favorites", "Favorites", settings.favoriteFigures.length), entry("ready", "Ready circuits", READY.length), ...GROUPS.map((g) => entry(`group ${g}`, g, FIGURES.filter((f) => f.g === g).length)));
      const top = side.scrollTop;
      side.replaceChildren(...parts);
      side.scrollTop = top;
      const on = side.querySelector(".on");
      if (on && (on.offsetTop < side.scrollTop || on.offsetTop > side.scrollTop + side.clientHeight - 40)) side.scrollTop = on.offsetTop - 60;
    };

    // Cards ------------------------------------------------------------------------------------------------
    const card = (id) => {
      const ready = readyCircuit(id), f = ready || figure(id), canvas = lazily(h("canvas", ready ? { width: 440, height: 240 } : { width: 220, height: 132 }), (c) => (ready ? drawReadyInto : drawFigureInto)(c, id, dark()));
      const place = button([canvas, h("span", {}, f.n)], () => { used(id); if (ready) ws.placeReady(id); else ws.useFigure(id); }, { "aria-label": f.n, title: f.n });
      if (!ready) ws.draggable(place, id);
      return h("div", { class: ready ? "figure ready" : "figure" }, place, iconButton("info", `About ${f.n}`, () => { state.detail = id; show(); }), settings.favoriteFigures.includes(id) && h("i", { class: "starred", "aria-hidden": "true" }, "\u2605"));
    };
    const grid = (ids) => h("div", { class: "figure-grid" }, ids.map(card));
    const row = ([name, tex, about]) => button([h("span", { class: "formula-name" }, name), formula(tex, { size: 18 }), about && h("small", {}, about)], () => putFormula(tex), { class: "formula-row", "aria-label": name });
    const putFormula = async (tex) => { ws.editor.insert([await formulaItem(tex, { size: 22, color: settings.shape.c })]); ws.showTools(); };
    const heading = (name, extra = null) => h("div", { class: "cat-heading" }, h("h3", {}, name), extra);

    const showFigures = () => {
      const course = chosen();
      if (course.length) {
        return main.append(...course.flatMap(({ topic, course: c, index }) => {
          const ids = [...topic.ready, ...topic.figs];
          return ids.length ? [heading(course.length > 1 ? button(topic.n, () => { keep({ place: `${c.id} ${index}` }); show(); }, { class: "plain" }) : topic.n, course.length === 1 && h("span", { class: "info" }, `${topic.formulas.length} formulas, ${topic.cards.length} questions`)), grid(ids)] : [];
        }));
      }
      const [kind, ...rest] = state.place.split(" "), ids = { recent: () => settings.recentFigures.filter((id) => figure(id) || readyCircuit(id)), favorites: () => settings.favoriteFigures.filter((id) => figure(id) || readyCircuit(id)), ready: () => READY.map((r) => r.id), group: () => FIGURES.filter((f) => f.g === rest.join(" ")).map((f) => f.id) }[kind]?.() || [];
      if (kind === "ready") for (const g of [...new Set(READY.map((r) => r.g))]) main.append(heading(g), grid(READY.filter((r) => r.g === g).map((r) => r.id)));
      else main.append(heading({ recent: "Recent", favorites: "Favorites" }[kind] || rest.join(" ")), ids.length ? grid(ids) : h("p", { class: "info" }, kind === "favorites" ? "Mark figures with the star to find them here." : "Nothing here yet."));
    };

    const showFormulas = () => {
      const course = chosen().length ? chosen() : TOPICS;
      for (const { topic, course: c } of course) if (topic.formulas.length) main.append(heading(course === TOPICS ? `${c.id}: ${topic.n}` : topic.n, button("All on the Page", async () => { ws.editor.insert(await sheet(topic.formulas.flatMap(([name, tex, about]) => [about ? `${name} (${about})` : name, { tex }]), { title: topic.n, color: settings.shape.c })); ws.showTools(); }, { class: "chip" })), h("div", { class: "formula-list" }, topic.formulas.map(row)));
    };

    const found = () => {
      const all = words(state.query), hit = (text) => all.every((w) => text.toLowerCase().includes(w)), score = (name) => (name.toLowerCase().startsWith(all[0]) ? 0 : hit(name) ? 1 : 2);
      const topicNames = new Map();
      for (const { topic, course } of TOPICS) for (const id of [...topic.figs, ...topic.ready]) topicNames.set(id, `${topicNames.get(id) || ""} ${course.id} ${topic.n}`);
      const ready = READY.filter((r) => hit(`${r.n} ${r.g} ${r.words} ${r.about}`)).sort((a, b) => score(a.n) - score(b.n)), figs = FIGURES.filter((f) => hit(`${f.n} ${f.g} ${f.id} ${noteOf(f.id)} ${topicNames.get(f.id) || ""}`)).sort((a, b) => score(a.n) - score(b.n));
      const formulas = TOPICS.flatMap(({ topic, course }) => topic.formulas.filter(([name, , about]) => hit(`${name} ${about} ${topic.n} ${course.id}`)));
      if (figs.length) main.append(heading("Figures"), grid(figs.slice(0, 60).map((f) => f.id)));
      if (ready.length) main.append(heading("Ready circuits"), grid(ready.map((r) => r.id)));
      if (formulas.length) main.append(heading("Formulas"), h("div", { class: "formula-list" }, formulas.slice(0, 40).map(row)));
      if (!main.childElementCount) main.append(h("p", { class: "info" }, "Nothing found."));
    };

    // Learning -----------------------------------------------------------------------------------------------
    const showLearn = () => {
      const course = chosen(), put = (items) => ws.placeItems(items), go = (values) => { keep(values); show(); };
      if (state.explore) { main.append(h("div", { class: "detail-head" }, iconButton("back", "Back to the Course", () => { state.explore = null; show(); }), h("h2", {}, EXPLORERS[state.explore].n)), explorer(state.explore, put)); return; }
      if (!course.length) keep({ place: COURSES[0].id });
      const topics = chosen();
      if (topics.length > 1) return main.append(...courseOverview(topics, (t) => go({ place: t.id }), (id) => { state.explore = id; show(); }));
      const [entry] = topics;
      main.append(lessonPage(entry, { picture, put, formula: row, figures: () => go({ tab: "figures" }), practise: (what) => { settings.practice = practice.what = what; keep({ tab: "practice" }); show(); practice.next(true); }, ready: (id) => { used(id); ws.placeReady(id, true); } }, main.clientWidth));
    };

    // One figure with its explanation ------------------------------------------------------------------------
    const showDetail = (id) => {
      const ready = readyCircuit(id), f = ready || figure(id), star = settings.favoriteFigures.includes(id), topics = topicsOf(id), wide = Math.min(520, main.clientWidth - 30), note = ready ? ready.about : noteOf(id);
      const table = !ready && f.g === "Digital logic" && !f.flat ? truthOf(id) : null, formulas = topics[0]?.topic.formulas.slice(0, 4) || [], near = topics[0] ? [...topics[0].topic.ready, ...topics[0].topic.figs].filter((o) => o !== id).slice(0, 8) : [];
      main.append(
        h("div", { class: "detail-head" }, iconButton("back", "Back to the Catalogue", () => { state.detail = null; show(); }), h("h2", {}, f.n), iconButton("star", star ? `Remove ${f.n} from favorites` : `Add ${f.n} to favorites`, () => { settings.favoriteFigures = star ? settings.favoriteFigures.filter((o) => o !== id) : [...settings.favoriteFigures, id]; show(); }, { class: star ? "on" : "" })),
        picture(id, wide, ready ? Math.round(wide * 0.56) : Math.round(wide * 0.4), true),
        ...[note && h("p", { class: "note" }, note)].filter(Boolean),
        h("div", { class: "detail-actions" }, button("Put on the Page", () => { used(id); if (ready) ws.placeReady(id); else ws.useFigure(id); }, { class: "main" }), ready && ready.id !== "mageq" && button([icon("play"), "Put and Try It"], () => { used(id); ws.placeReady(id, true); }),
          note && button("With Explanation", async () => { const items = ready ? buildReady(id, settings.shape.c) : [{ ...newFigure(id, settings.shape.c), id: "f" }], box = items.reduce((b, i) => union(b, boundsOf(i)), null); used(id); ws.placeItems([...items, ...(await sheet([note], { title: f.n, y: box.y + box.h + 24, width: Math.max(300, Math.min(460, box.w)), color: settings.shape.c }))]); })),
        ...(table ? [heading("Truth table"), h("table", { class: "truth" }, h("tr", {}, [...table.inputs, ...outputsOf(id, table)].map((n) => h("th", {}, n))), table.rows.map((r) => h("tr", {}, r.map((v, i) => h("td", { class: `${v ? "one" : ""} ${i === table.inputs.length ? "first" : ""}` }, v ? "1" : "0")))))] : []),
        ...(formulas.length ? [heading("Formulas of this topic"), h("div", { class: "formula-list" }, formulas.map(row))] : []),
        ...(near.length ? [heading(topics.map((t) => `${t.course.id}: ${t.topic.n}`)[0]), grid(near)] : []),
      );
    };
    const outputsOf = (id, table) => ({ ha: ["S", "C"], fa: ["S", "Cout"], dec24: ["Y0", "Y1", "Y2", "Y3"], enc42: ["Y1", "Y0", "V"] }[id] || table.outputs);

    // ----------------------------------------------------------------------------------------------------------
    const practice = new Practice(main, { topics: () => (chosen().length ? chosen() : TOPICS), picture, insert: (items) => { ws.placeItems(items); } });
    practice.about = noteOf;
    const show = () => {
      fresh();
      main.replaceChildren();
      main.scrollTop = 0;
      const p = progress(chosen().length ? chosen() : TOPICS);
      tabs.replaceChildren(segments([["learn", "Learn"], ["figures", "Figures"], ["formulas", "Formulas"], ["practice", p.due ? `Practise (${p.due})` : "Practise"]], state.tab, (tab) => { state.detail = state.explore = null; search.value = state.query = ""; keep({ tab }); show(); }));
      showSide();
      if (state.detail) showDetail(state.detail);
      else if (state.query.trim()) found();
      else if (state.tab === "learn") showLearn();
      else if (state.tab === "practice") practice.start();
      else if (state.tab === "formulas") showFormulas();
      else showFigures();
    };
    body.replaceChildren(h("div", { class: "catalogue" }, h("div", { class: "cat-top" }, search, tabs), h("div", { class: "cat-body" }, side, main)));
    show();
    body.showFigure = (id) => { state.detail = id; show(); };
    return () => watch?.disconnect();
  };
}
