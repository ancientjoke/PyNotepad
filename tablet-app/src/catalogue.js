// The catalogue: figures, ready circuits and formulas by course and topic, with explanations and
// practice. It is a window beside the page, so everything can be used while one writes.

import { TOPICS } from "./catalog/courses.js";
import { noteOf } from "./catalog/notes.js";
import { build as buildReady, READY, readyCircuit } from "./catalog/ready.js";
import { figure, FIGURES, GROUPS } from "./figures.js";
import { formula, formulaItem, rich, sheet } from "./formulas.js";
import { allCourses, materialOf, topicsIn } from "./material.js";
import { addCourse, askCourse, materialPage, pagesAbout, uploadInto } from "./materialpage.js";
import { bring, notesOf, packOf, plainNotes, wordsOf } from "./pack.js";
import { bookPage, chapterPage, conceptPage, deepParts, examParts, taskParts, topicParts, weekPage, weeksWith } from "./weeks.js";
import { cbookPage, cbookSection, sectionsOf } from "./cbook.js";
import { courseOverview, explorer, jump, lessonPage, nameOf, pictures } from "./lesson.js";
import { drawFigureInto } from "./gadgets.js";
import { boundsOf } from "./ink.js";
import { uid, union } from "./geometry.js";
import { Logic } from "./logic.js";
import { newFigure } from "./figures.js";
import { Practice, progress } from "./practice.js";
import { drawItem } from "./render.js";
import { settings } from "./settings.js";
import { button, h, iconButton, menu, segments, withSubs } from "./ui.js";
import { icon } from "./icons.js";

/** Courses that are explained in depth; each is loaded when it is opened. */
const BOOKS = { CSSE2010: () => import("./catalog/deep-2010.js"), MATH1052: () => import("./catalog/deep-1052.js"), CSSE2310: () => import("./catalog/deep-2310.js"), ELEC2300: () => import("./catalog/deep-2300.js"), ELEC2400: () => import("./catalog/deep-2400.js") };
/** A course may also have a guide to its book. */
const GUIDES = { CSSE2310: () => import("./catalog/cbook.js") };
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
    const state = { place: "ELEC2300", tab: "learn", ...settings.catalogue, query: "", detail: start, explore: null, chapter: null }, dark = () => settings.theme !== "light";
    const keep = (values) => { Object.assign(state, values); settings.catalogue = { place: state.place, tab: state.tab }; };
    const courses = h("nav", { class: "cat-courses", "aria-label": "Courses" }), side = h("nav", { class: "cat-side", "aria-label": "Topics" }), main = h("div", { class: "cat-main" }), tabs = h("div", { class: "cat-tabs" });
    const search = h("input", { type: "search", placeholder: "Search this catalogue", "aria-label": "Search the Catalogue", oninput: () => { state.query = search.value; state.detail = state.explore = state.chapter = null; if (state.tab === "practice") keep({ tab: "figures" }); show(); } });
    let watch = null;
    const lazily = (canvas, paint) => { canvas.paint = paint; watch.observe(canvas); return canvas; };
    const fresh = () => { watch?.disconnect(); watch = new IntersectionObserver((entries) => { for (const { isIntersecting, target } of entries) if (isIntersecting) { watch.unobserve(target); target.paint(target); } }, { root: main, rootMargin: "200px" }); };
    const used = (id) => { settings.recentFigures = [id, ...settings.recentFigures.filter((o) => o !== id)].slice(0, 24); };
    const picture = (id, w, height, big = false, later = false) => {
      const canvas = h("canvas", { width: w * 2, height: height * 2, class: big ? "big" : "", style: { width: `${w}px`, height: `${height}px` } }), paint = () => (readyCircuit(id) ? drawReadyInto : drawFigureInto)(canvas, id, dark(), figure(id)?.art ? 8 : big ? 40 : 22);
      if (later) return lazily(canvas, paint); // long notes: only what one sees
      paint();
      return canvas;
    };

    // Each course is a catalogue of its own, and one has all figures ------------------------------------
    const GENERAL = /^(recent|favorites|ready|group .*)$/;
    const PLACE = /^(.*?)(?: (\d+|w\d+|book|cbook|code))?$/; // a course, its topic 3, its week 3, or its workbook
    const split = () => (allCourses().some((c) => c.id === state.place) ? [state.place] : state.place.match(PLACE).slice(1));
    const courseNow = () => { const [id] = split(); return allCourses().find((c) => c.id === id) || null; };
    const special = () => split()[1]?.match(/^(book|cbook|code|w)(\d*)$/)?.slice(1) || null;
    const chosen = () => { const [course, index] = split(), all = TOPICS.filter((t) => t.course.id === course), of = special(); return of ? all.filter((t) => of[0] !== "w" || pack?.book.some((s) => s.week === Number(of[1]) && s.topic === t.index)) : all.filter((t) => index === undefined || t.index === Number(index)); };
    // What belongs to the course besides the topics: { pack, docs, weeks }, read when the course is opened
    let pack = null, docs = [], weeks = [], deep = [], cbook = [], readFor = null;
    const readCourse = async (again = false) => {
      const now = courseNow();
      if (!now || (readFor === now.id && !again)) return;
      if (readFor !== now.id) { pack = null; docs = []; weeks = []; deep = []; cbook = []; }
      readFor = now.id;
      const [found, material, texts, guide] = await Promise.all([packOf(now.id), materialOf(now.id), BOOKS[now.id] ? BOOKS[now.id]().then((m) => m.CHAPTERS) : [], GUIDES[now.id] ? GUIDES[now.id]().then((m) => m.PARTS) : []]);
      if (readFor !== now.id) return;
      const before = `${Boolean(pack)}${weeks}${deep.length}`;
      pack = found; docs = material; deep = texts; cbook = guide; weeks = weeksWith(pack, docs, deep);
      if (`${Boolean(pack)}${weeks}${deep.length}` !== before || special()) { if (!state.detail && !state.explore && (state.query.trim() || state.tab === "learn")) show(); else showSide(); } // whoever searched before all was there gets the rest now
    };
    const goTo = (place, values = {}) => { search.value = state.query = ""; state.detail = state.explore = state.chapter = null; keep({ place, ...values }); show(); };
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
        : [now?.n && h("p", { class: "info" }, now.n), entry(now.id, "Whole course", count(new Set(now.topics.flatMap((t) => [...t.figs, ...t.ready])).size)), deep.some((c) => c.code) && entry(`${now.id} code`, now.id === "CSSE2010" ? "AVR Coding" : "C Coding", null), ...now.topics.map((t, i) => entry(`${now.id} ${i}`, t.n, count(t.figs.length + t.ready.length))),
          weeks.length > 0 && h("p", { class: "info" }, "By week"), ...weeks.map((n) => entry(`${now.id} w${n}`, `Week ${n}`, null)), pack?.book.length > 0 && entry(`${now.id} book`, pack.slides ? "All Slides" : "Workbook", null), cbook.length > 0 && h("p", { class: "info" }, "The book"), cbook.length > 0 && entry(`${now.id} cbook`, "The C Programming Language", null)].filter(Boolean);
      side.hidden = !general && !now.topics.length && !weeks.length;
      const top = side.scrollTop;
      side.replaceChildren(...parts);
      side.scrollTop = top;
      const on = side.querySelector(".on");
      if (on && (on.offsetTop < side.scrollTop || on.offsetTop > side.scrollTop + side.clientHeight - 40)) side.scrollTop = on.offsetTop - 60;
    };

    // Cards ------------------------------------------------------------------------------------------------
    /** Parts follow the pen to their place; circuits and illustrations come to a free place at once. */
    const place_ = (id) => { used(id); if (readyCircuit(id)) ws.placeReady(id); else if (figure(id).art) ws.placeItems([{ ...newFigure(id, settings.shape.c), id: uid() }]); else ws.useFigure(id); };
    const card = (id) => {
      const ready = readyCircuit(id), f = ready || figure(id), canvas = lazily(h("canvas", ready ? { width: 440, height: 240 } : f.art ? { width: 560, height: Math.round((560 * f.h) / f.w) } : { width: 220, height: 132 }), (c) => (ready ? drawReadyInto : drawFigureInto)(c, id, dark(), f.art ? 6 : undefined));
      const place = button([canvas, h("span", {}, f.n)], () => place_(id), { "aria-label": f.n, title: f.n });
      if (!ready && !f.art) ws.draggable(place, id);
      return h("div", { class: ready ? "figure ready" : f.art ? "figure ready art" : "figure" }, place, iconButton("info", `About ${f.n}`, () => { state.detail = id; show(); }), settings.favoriteFigures.includes(id) && h("i", { class: "starred", "aria-hidden": "true" }, "\u2605"));
    };
    const grid = (ids) => h("div", { class: "figure-grid" }, ids.map(card));
    const row = ([name, tex, about]) => button([h("span", { class: "formula-name" }, name), formula(tex, { size: 18 }), about && h("small", {}, about)], () => putFormula(tex), { class: "formula-row", "aria-label": name });
    const putFormula = async (tex) => { ws.editor.insert([await formulaItem(tex, { size: 22, color: settings.shape.c })]); ws.showTools(); };
    const heading = (name, extra = null) => h("div", { class: "cat-heading" }, h("h3", {}, name), extra);

    const showFigures = () => {
      const course = chosen();
      if (course.length) {
        return main.append(...course.flatMap(({ topic, course: c, index }) => {
          const art = topic.figs.filter((id) => figure(id).art), ids = [...art, ...topic.ready, ...topic.figs.filter((id) => !art.includes(id))];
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

    /** The chapters of the study guides with all the words of the search. */
    const inGuides = async () => {
      const now = courseNow(), where = now && pack, all = words(state.query), inDepth = now ? deep.filter((c) => { const text = `${c.title} ${wordsOf(c.brief || [])} ${wordsOf(c.code || [])} ${wordsOf(c.lines)}`.toLowerCase(); return all.length && all.every((w) => text.includes(w)); }).slice(0, 8) : [], hit = (text) => all.every((w) => text.toLowerCase().includes(w));
      const inBook = now && all.length ? sectionsOf(cbook).filter((s) => { const text = `${s.n} ${s.title} ${wordsOf(s.lines)}`.toLowerCase(); return all.every((w) => text.includes(w)); }).sort((a, b) => hit(b.title) - hit(a.title)).slice(0, 10) : [];
      const concepts = now && all.length ? deep.flatMap((c) => (c.code || []).filter((l) => l.head).map((l, i) => [c, l.head, i])).filter(([, head]) => hit(wordsOf(head))).slice(0, 12) : [];
      const first = [...(concepts.length ? [heading("Coding concepts"), h("div", { class: "concept-list" }, concepts.map(([c, head, i]) => button(h("span", { class: "text" }, rich(head, 14)), () => openChapter(c.id, { concept: i }), { class: "chip" })))] : []), ...(inDepth.length ? [heading(inDepth.every((c) => c.short) ? "Past exams, solved in full" : "Explained in depth"), h("div", {}, inDepth.map((c) => button([h("span", { class: "number" }, String(c.number)), h("span", { class: "text" }, c.title), icon("next")], () => openChapter(c.id), { class: "chapter-row" })))] : []), ...(inBook.length ? [heading("In the C book"), h("div", {}, inBook.map((s) => button([h("span", { class: "number" }, s.n), h("span", { class: "text" }, s.title), icon("next")], () => openChapter(s.id), { class: "chapter-row" })))] : [])];
      if (!where || !all.length) return first.length ? first : null;
      const texts = await plainNotes(now.id).catch(() => ({})), hits = where.chapters.filter((c) => hit(`${c.title} ${c.sheet || ""} ${texts[c.id]}`)).sort((a, b) => hit(b.title) - hit(a.title)).slice(0, 14);
      return hits.length || first.length ? [...first, ...(hits.length ? [heading("In your study guides"), h("div", {}, hits.map((c) => button([c.q && h("span", { class: "number" }, `Q${c.q}`), h("span", { class: "text" }, c.title.replace(/\$/g, ""), h("small", {}, ` ${c.sheet || where.file(c.guide).title}`)), icon("next")], () => openChapter(c.id), { class: "chapter-row" })))] : [])] : null;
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
      inGuides().then((list) => { if (mark === turn && list) { none?.remove(); main.prepend(...list); } });
      if (now) materialPage({ ...materialUse(now), query: state.query.trim() }).then((page) => { if (mark === turn && page) { none?.remove(); main.prepend(page); } });
    };

    // The material of a course --------------------------------------------------------------------------------
    /** The document itself; what comes with the app is taken over first. */
    const real = async (doc) => (doc.file ? bring(ws.app, doc.course, doc.file).catch((error) => { ws.app.failed("The file could not be opened", error); return null; }) : doc);
    const openDoc = async (doc, page = null) => { const have = await real(doc); if (have) { ws.openMaterial(have.id, page); readCourse(true); } };
    const openFile = (id, page) => openDoc({ file: pack.file(id), course: pack.course }, page);
    const materialUse = (now) => ({ app: ws.app, course: now.id, refresh: () => { show(); readCourse(true); }, open: openDoc, real, snippets: (doc) => ws.materialPieces(doc.id), exam: async (doc) => ws.app.newExam({ title: doc.title, doc: await ws.app.load(doc.id) }, doc.folder) });
    const showMaterial = () => {
      const now = courseNow(), mark = turn, of = special(), index = of || state.place === now.id ? null : Number(state.place.match(/\d+$/)[0]), week = of?.[0] === "w" ? Number(of[1]) : null, wait = h("p", { class: "info" }, "Looking through the material...");
      main.append(wait);
      materialPage({ ...materialUse(now), topic: index, week, query: state.query.trim() }).then(async (page) => { const guides = await inGuides(); if (mark === turn) main.replaceChildren(...(guides || []), page || (guides ? "" : h("p", { class: "info" }, "Nothing found in the material."))); });
    };

    /** Figures inside of notes: as wide as there is room, each with its own proportions. */
    const fitted = (id) => { const ready = readyCircuit(id), f = ready ? null : figure(id), room = Math.max(240, main.clientWidth - 26), wide = Math.min(room, f?.art ? 640 : ready ? 560 : 420), high = f ? (wide * f.h) / f.w : wide * 0.52, k = Math.min(1, 360 / high); return picture(id, Math.round(wide * k), Math.round(high * k) + (f?.art ? 0 : 10), true, true); };
    const drawing = (own) => { const room = Math.max(240, main.clientWidth - 60), k = Math.min(room / own.w, 1.3), canvas = h("canvas", { class: "big", width: Math.round(own.w * k * 2) + 16, height: Math.round(own.h * k * 2) + 16, style: { width: `${Math.round(own.w * k) + 8}px`, height: `${Math.round(own.h * k) + 8}px` } }), paint = () => { const ctx = canvas.getContext("2d"); ctx.setTransform(2 * k, 0, 0, 2 * k, 8, 8); drawItem(ctx, { t: "fig", own, x: 0, y: 0, w: own.w, h: own.h, c: "#1e1e1e", w0: 1.4 }, { dark: dark(), pixels: 2 * k }); }; return lazily(canvas, paint); };
    /** `at`: which question to go to; `link`: it was a link in a chapter, so back leads there again */
    const openChapter = (id, { at = null, link = false, concept = null } = {}) => { if (concept !== null) settings.codeView = "code"; state.concept = concept; if (!state.chapter) state.from = main.scrollTop; state.trail = link ? [...(state.trail || []), [state.chapter, main.scrollTop]] : []; state.at = at; search.value = state.query = ""; state.detail = null; state.chapter = id; keep({ tab: "learn" }); show(); };
    const reader = () => ({ drawing, picture: fitted, about: (id) => { state.back = main.scrollTop; state.detail = id; show(); }, grow: () => body.dispatchEvent(new Event("growwindow")) });

    // Learning -----------------------------------------------------------------------------------------------
    /** Pages about weeks, the workbook and the guides get these: */
    const weekUse = () => { const now = courseNow(), use = { ...reader(), pack, docs, deep, cbook, app: ws.app, course: now.id, topics: topicsIn(now.id), file: openFile, open: openDoc, chapter: openChapter, redraw: () => show(), topic: (i) => goTo(`${now.id} ${i}`), put: (items) => ws.placeNotes(items), again: () => readCourse(true).then(() => show()), addBook: () => uploadInto(ws.app, now.id), upload: async () => { if (await uploadInto(ws.app, now.id, null, Number(special()?.[1]) || null)) readCourse(true); }, ...(state.trail?.length ? { backTo: ((id) => (/^k/.test(id) ? `Back to Section ${id.slice(1)}` : `Back to Chapter ${deep.find((c) => c.id === id)?.number}`))(state.trail[state.trail.length - 1][0]) } : {}), back: () => { const [before, top] = state.trail?.pop() || []; state.chapter = before || null; show(); main.scrollTop = before ? top : state.from || 0; } }; return { ...use, draw: pictures(use) }; };
    const showChapter = () => {
      const mark = turn, id = state.chapter, own = deep.find((c) => c.id === id);
      if (/^k/.test(id)) { main.append(cbookSection(weekUse(), id)); return; }
      if (own) { main.append(chapterPage(weekUse(), id, own.lines)); if (state.at !== null && state.at !== undefined) jump(main.querySelectorAll(".box.task")[state.at]); if (state.concept > 0) jump(main.querySelectorAll(".lesson-body > h4")[state.concept]); state.at = state.concept = null; return; }
      notesOf(courseNow().id).then((all) => { if (mark === turn) main.replaceChildren(chapterPage(weekUse(), id, all[id])); }, (error) => ws.app.failed("The guide could not be read", error));
    };
    const showLearn = () => {
      const course = chosen(), put = (items) => ws.placeItems(items), go = (values) => { keep(values); show(); };
      if (state.explore) { main.append(h("div", { class: "detail-head" }, iconButton("back", "Back to the Course", () => { state.explore = null; show(); }), h("h2", {}, nameOf(state.explore))), explorer(state.explore, put)); return; }
      const topics = course, of = special();
      if (state.chapter && (pack || deep.length)) return showChapter();
      if (of?.[0] === "cbook") { if (cbook.length) main.append(cbookPage(weekUse())); return; }
      if (of?.[0] === "code") { if (deep.length) main.append(conceptPage(weekUse())); return; }
      if (of) { if (of[0] === "book" ? pack : weeks.length) main.append(of[0] === "book" ? bookPage(weekUse()) : weekPage(weekUse(), Number(of[1]))); return; }
      if (topics.length > 1) return main.append(...deepParts(weekUse(), deep).map(([, element]) => element), ...courseOverview(topics, (t) => go({ place: t.id }), (id) => { state.explore = id; show(); }));
      const [entry] = topics;
      main.append(lessonPage(entry, { ...reader(), put: (items) => ws.placeNotes(items), formula: row, figures: () => go({ tab: "figures" }), practise: (what) => { settings.practice = practice.what = what; keep({ tab: "practice" }); show(); practice.next(true); }, ready: (id) => { used(id); ws.placeReady(id, true); } }, topicParts(weekUse(), entry.index), [...deepParts(weekUse(), deep.filter((c) => c.topic === entry.index)), ...taskParts(weekUse(), entry.index)], examParts(weekUse(), entry.index)));
      const mark = turn, box = h("div", {});
      main.querySelector(".check-list").closest("section").before(box);
      pagesAbout(ws.app, entry.course.id, entry.index, docs.filter((d) => !d.file && !d.pack)).then((found) => { if (mark === turn && found.length) box.append(heading("In your material"), h("div", { class: "page-runs" }, found.slice(0, 5).flatMap(({ doc, pages }) => pages.slice(0, 4).map(([a, b]) => button(`${doc.title}, p. ${a + 1}${b > a ? `\u2013${b + 1}` : ""}`, () => ws.openMaterial(doc.id, a), { class: "chip" }))))); });
    };

    // One figure with its explanation ------------------------------------------------------------------------
    const showDetail = (id) => {
      const ready = readyCircuit(id), f = ready || figure(id), star = settings.favoriteFigures.includes(id), topics = topicsOf(id), wide = Math.min(520, main.clientWidth - 30), note = ready ? ready.about : noteOf(id);
      const table = !ready && f.g === "Digital logic" && !f.flat ? truthOf(id) : null, formulas = topics[0]?.topic.formulas.slice(0, 4) || [], near = topics[0] ? [...topics[0].topic.ready, ...topics[0].topic.figs].filter((o) => o !== id).slice(0, 8) : [];
      main.append(
        h("div", { class: "detail-head" }, iconButton("back", "Back to the Catalogue", () => { state.detail = null; show(); if (state.back) { main.scrollTop = state.back; state.back = 0; } }), h("h2", {}, f.n), iconButton("star", star ? `Remove ${f.n} from favorites` : `Add ${f.n} to favorites`, () => { settings.favoriteFigures = star ? settings.favoriteFigures.filter((o) => o !== id) : [...settings.favoriteFigures, id]; show(); }, { class: star ? "on" : "" })),
        f.art ? fitted(id) : picture(id, wide, ready ? Math.round(wide * 0.56) : Math.round(wide * 0.4), true),
        ...[note && h("p", { class: "note" }, withSubs(note))].filter(Boolean),
        h("div", { class: "detail-actions" }, button("Put on the Page", () => place_(id), { class: "main" }), ready && ready.id !== "mageq" && button([icon("play"), "Put and Try It"], () => { used(id); ws.placeReady(id, true); }),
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
      if (GENERAL.test(state.place)) state.tab = "figures"; else if (!courseNow().topics.length && !(special() && weeks.length)) state.tab = "material"; else if (/book$|^code$/.test(special()?.[0]) && state.tab !== "learn") keep({ place: courseNow().id }); // the workbook has no figures of its own
      fresh();
      main.classList.toggle("bw", ["ELEC2300", "ELEC2400"].includes(courseNow()?.id) || special()?.[0] === "cbook" || /^k/.test(state.chapter || "")); // letters in black and white only
      main.replaceChildren();
      main.scrollTop = 0;
      const p = progress(chosen().length ? chosen() : TOPICS);
      const own = !courseNow()?.topics.length;
      tabs.hidden = own;
      if (!own) tabs.replaceChildren(segments([["learn", "Learn"], ["figures", "Figures"], ["formulas", "Formulas"], ["practice", p.due ? `Practise (${p.due})` : "Practise"], ["material", "Material"]], state.tab, (tab) => { state.detail = state.explore = state.chapter = null; search.value = state.query = ""; keep({ tab }); show(); }));
      readCourse(); // first: it forgets what belongs to the course before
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
