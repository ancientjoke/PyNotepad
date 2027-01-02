// The page of a topic: the idea, how to go about it, an example to work through step by step, what
// often goes wrong, something to try out, and questions to check oneself.

import { DEPTH } from "./catalog/depth.js";
import { lessonOf } from "./catalog/lessons.js";
import { readyCircuit } from "./catalog/ready.js";
import { EXPLORERS, explorer as slider } from "./explore.js";
import { CHIP, STEPPER, isStepper, stepper, stepperName } from "./stepper.js";
import { figure } from "./figures.js";
import { linesOf, rich, sheet } from "./formulas.js";
import { cardsOf, progress } from "./practice.js";
import { settings } from "./settings.js";
import { button, h, iconButton, withSubs } from "./ui.js";
import { icon } from "./icons.js";

/** Lines that appear one after the other, so that one can think about each step first. */
export function stepwise(lines, { size = 17, after = null, next = "Next Step", first = "First Step", render = (list) => linesOf(list, size) } = {}) {
  const shown = h("div", { class: "answer" }), row = h("div", { class: "detail-actions" });
  let at = 0;
  const all = () => at >= lines.length;
  const step = (every = false) => {
    // A text that ends with a colon belongs to the formula after it
    do { shown.append(...render([lines[at++]])); } while (!all() && (every || (!lines[at - 1].tex && /:$/.test(lines[at - 1]))));
    show();
  };
  const show = () => { row.replaceChildren(...(all() ? [] : [button(at ? next : first, () => step(), { class: "main" }), button("Show All", () => step(true))])); if (all()) after?.(); };
  show();
  return h("div", { class: "stepwise" }, shown, row);
}

/** Something to try out, by its name: a picture with sliders, or a C program to step through. */
export const explorer = (id, put) => (isStepper(id) ? stepper(id, put) : slider(id, put));
export const nameOf = (id) => (isStepper(id) ? stepperName(id) : EXPLORERS[id].n);

const heading = (name, extra = null) => h("div", { class: "cat-heading" }, h("h3", {}, name), extra);

/** Bring a part of a long page to the top, and keep it there while formulas above it still come. */
export function jump(element) {
  const box = element.closest(".cat-main"), above = [...box.querySelectorAll(".tex")].filter((f) => element.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_PRECEDING), end = performance.now() + 4000;
  let mine = true;
  const stop = () => { mine = false; }, signs = ["pointerdown", "wheel", "keydown"], go = () => {
    if (mine && element.isConnected) element.scrollIntoView({ block: "start" }); else mine = false;
    if (mine && performance.now() < end && above.some((f) => !f.firstChild)) return setTimeout(go, 60);
    if (mine) setTimeout(() => { if (mine && element.isConnected) element.scrollIntoView({ block: "start" }); }, 90);
    setTimeout(() => signs.forEach((s) => box.removeEventListener(s, stop)), 100);
  };
  signs.forEach((s) => box.addEventListener(s, stop, { passive: true }));
  go();
}
/** Buttons that lead to the parts of a long page. `parts`: [name, element] */
export const contents = (parts) => h("nav", { class: "lesson-nav", "aria-label": "On This Page" }, parts.map(([name, element]) => button([name].flat(), () => jump(element), { class: "chip" })));

/** Pictures in notes: `use.picture(id)` draws a figure in the right size, a tap on it tells more. */
export const pictures = (use) => (line) => (line.fig ? button([use.picture(line.fig)], () => use.about(line.fig), { class: "lesson-figure", "aria-label": `About ${figure(line.fig)?.n || line.fig}` }) : line.own ? use.drawing(line.own) : line.explore ? h("div", { class: "in-text" }, h("b", { class: "box-title" }, `${isStepper(line.explore) ? "Step through it" : "Try it"}: ${nameOf(line.explore)}`), explorer(line.explore, use.put)) : null);
export const notes = (list, use) => linesOf(list, 17, use.draw || pictures(use));

/** An example: what is asked, then the working step by step. */
export function example(name, { ask, working }, use, put) {
  return h("section", { class: "example" }, h("div", { class: "cat-heading" }, h("h4", {}, name), h("span", { class: "row" }, button("Solve on the Page", () => put(ask, name), { class: "chip" }), button("With Working", () => put([...ask, { head: "Working" }, ...working], name), { class: "chip" }))), h("div", { class: "lesson-text ask" }, notes(ask, use)), stepwise(working, { render: (l) => notes(l, use) }));
}

/**
 * `use`: { picture(id), about(id), put(items), practise(what), figures(), ready(id), formula([...]), grow() },
 * `more`: further parts, such as the lectures about the topic: [[short name, element] ...]; `first`: those at the top, `last`: those at the end
 */
export function lessonPage(entry, use, more = [], first = [], last = []) {
  const { topic, course } = entry, lesson = lessonOf(entry.id), depth = DEPTH[entry.id], color = settings.shape.c, p = progress([entry]), parts = [];
  const put = async (lines, name) => use.put(await sheet(lines, { title: name ? `${topic.n}: ${name}` : `${course.id}: ${topic.n}`, width: 540, color }));
  const part = (name, short, ...children) => { const s = h("section", {}, name && heading(name, children[0]), ...children.slice(1).filter(Boolean)); parts.push([short, s]); return s; };
  const page = h("article", { class: "lesson" }, h("div", { class: "lesson-title" }, h("h2", {}, topic.n), topic.week && h("span", { class: "info" }, /^\d/.test(topic.week) ? `Week ${topic.week}` : ""), use.grow && iconButton("full", "Read Large", use.grow)), h("div", { class: "lesson-state" }, h("div", { class: "learn-bar" }, h("i", { style: { width: `${p.all ? (100 * p.known) / p.all : 0}%` } })), h("small", {}, `${p.known} of ${p.all} cards known`)));
  const body = h("div", { class: "lesson-body" });
  for (const [short, element] of first) { parts.push([short, element]); body.append(element); }
  if (lesson) {
    body.append(part("The idea", "Idea", button("On the Page", () => put(lesson.idea, "the idea"), { class: "chip" }), h("div", { class: "lesson-text" }, notes(lesson.idea, use))));
    if (depth) depth.parts.forEach(([name, ...lines], i) => body.append(part(`${i + 1}. ${name}`, name.length > 26 ? `${name.slice(0, 24)}\u2026` : name, button("On the Page", () => put(lines, name), { class: "chip" }), h("div", { class: "lesson-text" }, notes(lines, use)))));
    body.append(part("How to go about it", "Method", null, h("ol", {}, lesson.steps.map((s) => h("li", {}, rich(s))))));
    const all = [{ ask: lesson.ask, working: lesson.working }, ...(depth?.more || [])];
    body.append(part("Worked examples", "Examples", null, ...all.map((e, i) => example(all.length > 1 ? `Example ${i + 1}` : "Example", e, use, put))));
    if (depth?.uses.length) body.append(part("Where it is used", "Uses", null, h("div", { class: "uses" }, depth.uses.map(([name, text]) => h("div", {}, h("b", {}, name), h("p", {}, rich(text, 15)))))));
    body.append(part("What goes wrong often", "Mistakes", null, h("ul", { class: "watch" }, lesson.watch.map((s) => h("li", {}, rich(s))))));
    if (lesson.ready && readyCircuit(lesson.ready)) body.append(part("Try the circuit", "Circuit", null, button([use.picture(lesson.ready)], () => use.about(lesson.ready), { class: "lesson-figure", "aria-label": `About ${readyCircuit(lesson.ready).n}` }), h("div", { class: "detail-actions" }, button([icon("play"), "Put and Try It"], () => use.ready(lesson.ready)))));
    if (lesson.explore) body.append(part(nameOf(lesson.explore), "Try it out", null, explorer(lesson.explore, use.put)));
  }
  for (const [short, element] of more) { parts.push([short, element]); body.append(element); }
  if (topic.formulas.length) body.append(part("Formulas", "Formulas", null, h("div", { class: "formula-list" }, topic.formulas.map(use.formula))));
  body.append(part("Check yourself", "Questions", null, h("div", { class: "check-list" }, cardsOf(entry).filter((c) => !c.tex).map((c) => h("details", {}, h("summary", {}, withSubs(c.ask)), h("p", {}, withSubs(c.answer)))))));
  for (const [short, element] of last) { parts.push([short, element]); body.append(element); }
  page.append(contents(parts), body, h("div", { class: "detail-actions" }, topic.tasks.length > 0 && button("Exercises", () => use.practise("tasks"), { class: "main" }), button("Cards", () => use.practise("cards")), button("Figures", use.figures), lesson && button("Whole Topic on the Page", () => put([{ head: "The idea" }, ...lesson.idea, ...(depth?.parts || []).flatMap(([name, ...lines]) => [{ head: name }, ...lines]), { head: "How to go about it" }, { list: lesson.steps, numbered: true }, { head: "Example" }, ...lesson.ask, ...lesson.working, ...(depth?.more || []).flatMap((e, i) => [{ head: `Example ${i + 2}` }, ...e.ask, ...e.working]), { head: "What goes wrong often" }, { list: lesson.watch }]))));
  return page;
}

/** All topics of a course with how far one is, and what can be tried out. */
export function courseOverview(topics, open, explore) {
  const course = topics[0].course, first = (entry) => lessonOf(entry.id)?.idea[0] || entry.topic.cards[0]?.[0] || "", list = [...Object.entries(EXPLORERS), [STEPPER.id, STEPPER], [CHIP.id, CHIP]].filter(([, e]) => e.course === course.id);
  return [
    list.length && heading("Try it out"), list.length && h("div", { class: "ways" }, list.map(([id, e]) => button([h("b", {}, e.n), h("span", {}, e.about.split(/(?<=[.:]) /)[0])], () => explore(id), { class: "way" }))),
    heading("Topics"), h("div", { class: "lesson-list" }, topics.map((entry) => { const p = progress([entry]); return button([h("b", {}, entry.topic.n), h("span", {}, first(entry)), h("div", { class: "learn-bar" }, h("i", { style: { width: `${p.all ? (100 * p.known) / p.all : 0}%` } }))], () => open(entry), { class: "way", "aria-label": entry.topic.n }); })),
  ].filter(Boolean);
}

