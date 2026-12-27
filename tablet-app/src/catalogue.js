// The catalogue: figures, ready circuits and formulas by course and topic, with explanations and
// practice. It is a window beside the page, so everything can be used while one writes.

import { TOPICS } from "./catalog/courses.js";
import { noteOf } from "./catalog/notes.js";
import { build as buildReady, READY, readyCircuit } from "./catalog/ready.js";
import { figure, FIGURES, GROUPS } from "./figures.js";
import { formula, formulaItem, sheet } from "./formulas.js";
import { allCourses } from "./material.js";
import { addCourse, askCourse, materialPage, pagesAbout } from "./materialpage.js";
import { courseOverview, EXPLORERS, explorer, lessonPage } from "./lesson.js";
import { drawFigureInto } from "./gadgets.js";
import { boundsOf } from "./ink.js";
import { union } from "./geometry.js";
import { Logic } from "./logic.js";
import { newFigure } from "./figures.js";
import { Practice, progress } from "./practice.js";
import { drawItem } from "./render.js";
import { settings } from "./settings.js";
import { button, h, iconButton, menu, segments, withSubs } from "./ui.js";
import { icon } from "./icons.js";

const words = (text) => text.toLowerCase().split(/\s+/).filter(Boolean);
export { askCourse };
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
    const courses = h("nav", { class: "cat-courses", "aria-label": "Courses" }), side = h("nav", { class: "cat-side", "aria-label": "Topics" }), main = h("div", { class: "cat-main" }), tabs = h("div", { class: "cat-tabs" });
    const search = h("input", { type: "search", placeholder: "Search this catalogue", "aria-label": "Search the Catalogue", oninput: () => { state.query = search.value; state.detail = state.explore = null; if (state.tab === "practice") keep({ tab: "figures" }); show(); } });
    let watch = null;
    const lazily = (canvas, paint) => { canvas.paint = paint; watch.observe(canvas); return canvas; };
    const fresh = () => { watch?.disconnect(); watch = new IntersectionObserver((entries) => { for (const { isIntersecting, target } of entries) if (isIntersecting) { watch.unobserve(target); target.paint(target); } }, { root: main, rootMargin: "200px" }); };
    const used = (id) => { settings.recentFigures = [id, ...settings.recentFigures.filter((o) => o !== id)].slice(0, 24); };
    const picture = (id, w, height, big = false) => { const canvas = h("canvas", { width: w * 2, height: height * 2, class: big ? "big" : "", style: { width: `${w}px`, height: `${height}px` } }); (readyCircuit(id) ? drawReadyInto : drawFigureInto)(canvas, id, dark(), big ? 40 : 22); return canvas; };

    // Each course is a catalogue of its own, and one has all figures ------------------------------------
    const GENERAL = /^(recent|favorites|ready|group .*)$/;
    const courseNow = () => { const id = state.place.replace(/ \d+$/, ""); return allCourses().find((c) => c.id === id) || null; };
    const chosen = () => { const [, course, index] = state.place.match(/^(.*?)(?: (\d+))?$/); return TOPICS.filter((t) => t.course.id === course && (index === undefined || t.index === Number(index))); };
    const goTo = (place, values = {}) => { search.value = state.query = ""; state.detail = state.explore = null; keep({ place, ...values }); show(); };
    const courseMenu = (anchor) => {
      const now = courseNow(), hidden = settings.hiddenCourses || [];
      menu(anchor, [
        { icon: "plus", label: "Add a Course...", action: async () => { const id = await addCourse(); if (id) goTo(id, { tab: "material" }); } },
        now && allCourses().length > 1 && { label: `${now.own ? "Remove" : "Hide"} ${now.id}`, action: () => { if (now.own) settings.courses = settings.courses.filter((c) => c.id !== now.id); else settings.hiddenCourses = [...hidden, now.id]; goTo(allCourses()[0].id); } },
        ...hidden.map((id) => ({ label: `Show ${id}`, action: () => { settings.hiddenCourses = hidden.filter((c) => c !== id); goTo(id); } })),
      ].filter(Boolean));
    };
    const showSide = () => {
      const now = courseNow(), general = GENERAL.test(state.place);
      courses.replaceChildren(...allCourses().map((c) => button(c.id, () => goTo(c.id, c.own ? { tab: "material" } : {}), { class: now?.id === c.id ? "on" : "", title: c.n, "aria-pressed": String(now?.id === c.id) })), button("All Figures", () => goTo("recent", { tab: "figures" }), { class: general ? "on" : "", "aria-pressed": String(general) }), iconButton("plus", "Courses", (e) => courseMenu(e.currentTarget)));
      courses.querySelector(".on")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      const count = (n) => (state.tab === "figures" || general ? n : null);
      const entry = (id, name, n) => button([h("span", { class: "text" }, name), n !== null && h("span", { class: "count" }, String(n))], () => goTo(id), { class: state.place === id && !state.query ? "on" : "", "aria-pressed": String(state.place === id && !state.query) });
      const parts = general
        ? [entry("recent", "Recent", settings.recentFigures.filter((id) => figure(id) || readyCircuit(id)).length), entry("favorites", "Favorites", settings.favoriteFigures.length), entry("ready", "Ready circuits", READY.length), ...GROUPS.map((g) => entry(`group ${g}`, g, FIGURES.filter((f) => f.g === g).length))]
        : [now?.n && h("p", { class: "info" }, now.n), entry(now.id, "Whole course", count(new Set(now.topics.flatMap((t) => [...t.figs, ...t.ready])).size)), ...now.topics.map((t, i) => entry(`${now.id} ${i}`, t.n, count(t.figs.length + t.ready.length)))].filter(Boolean);
      side.hidden = !general && !now.topics.length;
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
      const all = words(state.query), hit = (text) => all.every((w) => text.toLowerCase().includes(w)), score = (name) => (name.toLowerCase().startsWith(all[0]) ? 0 : hit(name) ? 1 : 2), here = new Set(chosen().flatMap((t) => (courseNow()?.topics || [t.topic]).flatMap((o) => [...o.figs, ...o.ready]))), far = (id) => (here.size && !here.has(id) ? 3 : 0);
      const topicNames = new Map();
      for (const { topic, course } of TOPICS) for (const id of [...topic.figs, ...topic.ready]) topicNames.set(id, `${topicNames.get(id) || ""} ${course.id} ${topic.n}`);
      const ready = READY.filter((r) => hit(`${r.n} ${r.g} ${r.words} ${r.about}`)).sort((a, b) => far(a.id) + score(a.n) - far(b.id) - score(b.n)), figs = FIGURES.filter((f) => hit(`${f.n} ${f.g} ${f.id} ${noteOf(f.id)} ${topicNames.get(f.id) || ""}`)).sort((a, b) => far(a.id) + score(a.n) - far(b.id) - score(b.n));
      const formulas = [...TOPICS].sort((a, b) => (b.course.id === courseNow()?.id) - (a.course.id === courseNow()?.id)).flatMap(({ topic, course }) => topic.formulas.filter(([name, , about]) => hit(`${name} ${about} ${topic.n} ${course.id}`)));
      if (figs.length) main.append(heading("Figures"), grid(figs.slice(0, 60).map((f) => f.id)));
      if (ready.length) main.append(heading("Ready circuits"), grid(ready.map((r) => r.id)));
      if (formulas.length) main.append(heading("Formulas"), h("div", { class: "formula-list" }, formulas.slice(0, 40).map(row)));
      const none = main.childElementCount ? null : h("p", { class: "info" }, "Nothing found.");
      if (none) main.append(none);
      const now = courseNow(), mark = turn;
      if (now) materialPage({ ...materialUse(now), query: state.query.trim() }).then((page) => { if (mark === turn && page) { none?.remove(); main.prepend(page); } });
    };

    // The material of a course --------------------------------------------------------------------------------
    const materialUse = (now) => ({ app: ws.app, course: now.id, refresh: () => show(), open: (doc, page) => ws.openMaterial(doc.id, page), snippets: (doc) => ws.materialPieces(doc.id), exam: async (doc) => ws.app.newExam({ title: doc.title, doc: await ws.app.load(doc.id) }, doc.folder) });
    const showMaterial = () => {
      const now = courseNow(), mark = turn, index = state.place === now.id ? null : Number(state.place.match(/\d+$/)[0]), wait = h("p", { class: "info" }, "Looking through the material...");
      main.append(wait);
      materialPage({ ...materialUse(now), topic: index, query: state.query.trim() }).then((page) => { if (mark === turn) main.replaceChildren(page || h("p", { class: "info" }, "Nothing found in the material.")); });
    };

    // Learning -----------------------------------------------------------------------------------------------
    const showLearn = () => {
      const course = chosen(), put = (items) => ws.placeItems(items), go = (values) => { keep(values); show(); };
      if (state.explore) { main.append(h("div", { class: "detail-head" }, iconButton("back", "Back to the Course", () => { state.explore = null; show(); }), h("h2", {}, EXPLORERS[state.explore].n)), explorer(state.explore, put)); return; }
      const topics = course;
      if (topics.length > 1) return main.append(...courseOverview(topics, (t) => go({ place: t.id }), (id) => { state.explore = id; show(); }));
      const [entry] = topics;
      main.append(lessonPage(entry, { picture, put, formula: row, figures: () => go({ tab: "figures" }), practise: (what) => { settings.practice = practice.what = what; keep({ tab: "practice" }); show(); practice.next(true); }, ready: (id) => { used(id); ws.placeReady(id, true); } }, main.clientWidth));
      const mark = turn, box = h("div", {});
      main.querySelector(".check-list").previousElementSibling.before(box);
      pagesAbout(ws.app, entry.course.id, entry.index).then((found) => { if (mark === turn && found.length) box.append(heading("In your material"), h("div", { class: "page-runs" }, found.slice(0, 5).flatMap(({ doc, pages }) => pages.slice(0, 4).map(([a, b]) => button(`${doc.title}, p. ${a + 1}${b > a ? `\u2013${b + 1}` : ""}`, () => ws.openMaterial(doc.id, a), { class: "chip" }))))); });
    };

    // One figure with its explanation ------------------------------------------------------------------------
    const showDetail = (id) => {
      const ready = readyCircuit(id), f = ready || figure(id), star = settings.favoriteFigures.includes(id), topics = topicsOf(id), wide = Math.min(520, main.clientWidth - 30), note = ready ? ready.about : noteOf(id);
      const table = !ready && f.g === "Digital logic" && !f.flat ? truthOf(id) : null, formulas = topics[0]?.topic.formulas.slice(0, 4) || [], near = topics[0] ? [...topics[0].topic.ready, ...topics[0].topic.figs].filter((o) => o !== id).slice(0, 8) : [];
      main.append(
        h("div", { class: "detail-head" }, iconButton("back", "Back to the Catalogue", () => { state.detail = null; show(); }), h("h2", {}, f.n), iconButton("star", star ? `Remove ${f.n} from favorites` : `Add ${f.n} to favorites`, () => { settings.favoriteFigures = star ? settings.favoriteFigures.filter((o) => o !== id) : [...settings.favoriteFigures, id]; show(); }, { class: star ? "on" : "" })),
        picture(id, wide, ready ? Math.round(wide * 0.56) : Math.round(wide * 0.4), true),
        ...[note && h("p", { class: "note" }, withSubs(note))].filter(Boolean),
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
    let turn = 0;
    const show = () => {
      turn++;
      const now = courseNow();
      if (!now && !GENERAL.test(state.place)) keep({ place: allCourses()[0].id }); // a course that was removed
      if (GENERAL.test(state.place)) state.tab = "figures"; else if (!courseNow().topics.length) state.tab = "material";
      fresh();
      main.replaceChildren();
      main.scrollTop = 0;
      const p = progress(chosen().length ? chosen() : TOPICS);
      const own = !courseNow()?.topics.length;
      tabs.hidden = own;
      if (!own) tabs.replaceChildren(segments([["learn", "Learn"], ["figures", "Figures"], ["formulas", "Formulas"], ["practice", p.due ? `Practise (${p.due})` : "Practise"], ["material", "Material"]], state.tab, (tab) => { state.detail = state.explore = null; search.value = state.query = ""; keep({ tab }); show(); }));
      showSide();
      if (state.detail) showDetail(state.detail);
      else if (state.tab === "material") showMaterial();
      else if (state.query.trim()) found();
      else if (state.tab === "learn") showLearn();
      else if (state.tab === "practice") practice.start();
      else if (state.tab === "formulas") showFormulas();
      else showFigures();
    };
    body.replaceChildren(h("div", { class: "catalogue" }, courses, h("div", { class: "cat-top" }, tabs, search), h("div", { class: "cat-body" }, side, main)));
    show();
    body.showFigure = (id) => { state.detail = id; show(); };
    return () => watch?.disconnect();
  };
}
