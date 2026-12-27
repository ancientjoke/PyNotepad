// The page of a topic: the idea, how to go about it, an example to work through step by step, what
// often goes wrong, something to try out, and questions to check oneself.

import { lessonOf } from "./catalog/lessons.js";
import { readyCircuit } from "./catalog/ready.js";
import { EXPLORERS, explorer } from "./explore.js";
import { linesOf, sheet } from "./formulas.js";
import { cardsOf, progress } from "./practice.js";
import { settings } from "./settings.js";
import { button, h, withSubs } from "./ui.js";
import { icon } from "./icons.js";

/** Lines that appear one after the other, so that one can think about each step first. */
export function stepwise(lines, { size = 17, after = null, next = "Next Step", first = "First Step" } = {}) {
  const shown = h("div", { class: "answer" }), row = h("div", { class: "detail-actions" });
  let at = 0;
  const all = () => at >= lines.length;
  const step = (every = false) => {
    // A text that ends with a colon belongs to the formula after it
    do { shown.append(...linesOf([lines[at++]], size)); } while (!all() && (every || (!lines[at - 1].tex && /:$/.test(lines[at - 1]))));
    show();
  };
  const show = () => { row.replaceChildren(...(all() ? [] : [button(at ? next : first, () => step(), { class: "main" }), button("Show All", () => step(true))])); if (all()) after?.(); };
  show();
  return h("div", { class: "stepwise" }, shown, row);
}

const heading = (name, extra = null) => h("div", { class: "cat-heading" }, h("h3", {}, name), extra);

/** `use`: { picture(id, w, h), put(items), practise(), figures(), ready(id), formula(tex) } */
export function lessonPage(entry, use, width) {
  const { topic, course } = entry, lesson = lessonOf(entry.id), color = settings.shape.c, wide = Math.min(420, width - 40), p = progress([entry]);
  const lines = (list) => list.flatMap((line) => (line.fig ? [use.picture(line.fig, wide, Math.round(wide * 0.42))] : linesOf([line])));
  const page = h("article", { class: "lesson" }, h("h2", {}, topic.n), h("div", { class: "lesson-state" }, h("div", { class: "learn-bar" }, h("i", { style: { width: `${p.all ? (100 * p.known) / p.all : 0}%` } })), h("small", {}, `${p.known} of ${p.all} cards known`)));
  if (lesson) {
    const put = async (what) => {
      const parts = { all: [{ head: "The idea" }, ...lesson.idea, { head: "How to go about it" }, ...lesson.steps.map((s, i) => `${i + 1}.  ${s}`), { head: "Example" }, ...lesson.ask, ...lesson.working, { head: "What goes wrong often" }, ...lesson.watch.map((s) => `\u2022  ${s}`)], example: [...lesson.ask, { head: "Working" }, ...lesson.working], ask: lesson.ask }[what];
      use.put(await sheet(parts, { title: `${course.id}: ${topic.n}`, width: 520, color }));
    };
    page.append(
      heading("The idea", button("All on the Page", () => put("all"), { class: "chip" })), h("div", { class: "lesson-text" }, lines(lesson.idea)),
      heading("How to go about it"), h("ol", {}, lesson.steps.map((s) => h("li", {}, withSubs(s)))),
      heading("Example", h("span", { class: "row" }, button("Solve on the Page", () => put("ask"), { class: "chip" }), button("With Working", () => put("example"), { class: "chip" }))), h("div", { class: "lesson-text ask" }, lines(lesson.ask)), stepwise(lesson.working),
      heading("What goes wrong often"), h("ul", { class: "watch" }, lesson.watch.map((s) => h("li", {}, withSubs(s)))),
    );
    if (lesson.ready && readyCircuit(lesson.ready)) page.append(heading("Try the circuit"), use.picture(lesson.ready, wide, Math.round(wide * 0.5)), h("div", { class: "detail-actions" }, button([icon("play"), "Put and Try It"], () => use.ready(lesson.ready))));
    if (lesson.explore) page.append(heading(EXPLORERS[lesson.explore].n), explorer(lesson.explore, use.put));
  }
  if (topic.formulas.length) page.append(heading("Formulas"), h("div", { class: "formula-list" }, topic.formulas.map(use.formula)));
  page.append(heading("Check yourself"), h("div", { class: "check-list" }, cardsOf(entry).filter((c) => !c.tex).map((c) => h("details", {}, h("summary", {}, withSubs(c.ask)), h("p", {}, withSubs(c.answer))))));
  page.append(h("div", { class: "detail-actions" }, topic.tasks.length > 0 && button("Exercises", () => use.practise("tasks"), { class: "main" }), button("Cards", () => use.practise("cards")), button("Figures", use.figures)));
  return page;
}

/** All topics of a course with how far one is, and what can be tried out. */
export function courseOverview(topics, open, explore) {
  const course = topics[0].course, first = (entry) => lessonOf(entry.id)?.idea[0] || entry.topic.cards[0]?.[0] || "", list = Object.entries(EXPLORERS).filter(([, e]) => e.course === course.id);
  return [
    list.length && heading("Try it out"), list.length && h("div", { class: "ways" }, list.map(([id, e]) => button([h("b", {}, e.n), h("span", {}, e.about.split(/(?<=[.:]) /)[0])], () => explore(id), { class: "way" }))),
    heading("Topics"), h("div", { class: "lesson-list" }, topics.map((entry) => { const p = progress([entry]); return button([h("b", {}, entry.topic.n), h("span", {}, first(entry)), h("div", { class: "learn-bar" }, h("i", { style: { width: `${p.all ? (100 * p.known) / p.all : 0}%` } }))], () => open(entry), { class: "way", "aria-label": entry.topic.n }); })),
  ].filter(Boolean);
}
export { EXPLORERS, explorer };
