// Learning with the catalogue: cards that come back until they are known, names of figures, and
// exercises with new numbers and their full working.

import { right, TASKS } from "./catalog/tasks.js";
import { figure } from "./figures.js";
import { formula, linesOf, sheet } from "./formulas.js";
import { productsTex, simplest } from "./logic.js";
import { amount } from "./netlist.js";
import { stepwise } from "./lesson.js";
import { settings } from "./settings.js";
import { button, h, iconButton, toast, withSubs } from "./ui.js";

const DAY = 864e5, WAIT = [0, 1, 3, 7, 16, 35]; // days until a card comes back
const code = (text) => { let n = 7; for (const c of text) n = (n * 31 + c.charCodeAt(0)) % 1e9; return n.toString(36); };

/** All cards of a topic: { key, topic, ask, answer, tex, figure } */
export function cardsOf(topic) {
  return [
    ...topic.topic.cards.map(([ask, answer]) => ({ key: `${topic.id}|${code(ask)}`, topic, ask, answer })),
    ...topic.topic.formulas.map(([name, tex, about]) => ({ key: `${topic.id}|${code(name)}`, topic, ask: `Write down the formula: ${name}`, tex, answer: about })),
  ];
}
export const boxOf = (key) => settings.learn[key]?.[0] ?? 0;
const keep = (key, known) => { const box = known ? Math.min(5, boxOf(key) + 1) : 0; settings.learn = { ...settings.learn, [key]: [box, Date.now() + WAIT[box] * DAY] }; };
/** How far one is with some topics: { all, known, due } */
export function progress(topics) {
  const all = topics.flatMap(cardsOf), now = Date.now();
  return { all: all.length, known: all.filter((c) => boxOf(c.key) > 0).length, due: all.filter((c) => settings.learn[c.key] && settings.learn[c.key][1] <= now).length };
}
const shuffled = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };

export class Practice {
  /** `topics()` are those that are chosen in the catalogue, `picture(id)` draws a figure. */
  constructor(host, { topics, picture, insert }) {
    Object.assign(this, { host, topics, picture, insert });
    this.what = settings.practice || "cards";
  }

  start() {
    const topics = this.topics(), { all, known, due } = progress(topics), tasks = topics.reduce((n, t) => n + t.topic.tasks.length, 0), figs = Math.max(0, ...topics.map((t) => t.topic.figs.filter((id) => !figure(id).art).length));
    const way = (id, title, text, ready) => button([h("b", {}, title), h("span", {}, text)], () => { settings.practice = this.what = id; this.next(true); }, { class: "way", disabled: !ready });
    this.host.replaceChildren(h("div", { class: "practice" },
      h("div", { class: "learn-bar", title: `${known} of ${all} known` }, h("i", { style: { width: `${all ? (100 * known) / all : 0}%` } })),
      h("p", { class: "info" }, `${known} of ${all} cards known${due ? `, ${due} to repeat today` : ""}`),
      h("div", { class: "ways" }, way("tasks", "Exercises", tasks ? "New numbers every time, with full working" : "None for this topic yet", tasks), way("cards", "Cards", "Questions and formulas. What you did not know comes back", all), way("figures", "Name the Figure", "Which of four is it?", figs > 3)),
      topics.length > 1 && h("div", { class: "learn-list" }, topics.map((t) => { const p = progress([t]); return h("div", {}, h("span", {}, topics.some((o) => o.course !== t.course) ? `${t.course.id}: ${t.topic.n}` : t.topic.n), h("div", { class: "learn-bar" }, h("i", { style: { width: `${(100 * p.known) / p.all}%` } })), h("small", {}, `${p.known}/${p.all}`)); }))));
  }

  next(fresh = false) {
    if (fresh) { this.done = [0, 0]; this.queue = null; }
    if (this.what === "tasks") return this.task();
    if (this.what === "figures") return this.guess();
    return this.card();
  }

  frame(children, foot) {
    const [good, all] = this.done;
    this.host.replaceChildren(h("div", { class: "practice" }, h("div", { class: "practice-head" }, iconButton("back", "Back to the Choice", () => this.start()), h("span", { class: "info" }, all ? `${good} of ${all} right` : ""), h("span", { class: "space" }), this.where && h("span", { class: "info" }, `${this.where.course.id}, ${this.where.topic.n}`)), h("div", { class: "practice-body" }, children), h("div", { class: "practice-foot" }, foot)));
    this.host.scrollTop = 0;
  }

  card() {
    if (!this.queue) {
      const now = Date.now(), all = this.topics().flatMap(cardsOf), old = all.filter((c) => settings.learn[c.key] && settings.learn[c.key][1] <= now), fresh = all.filter((c) => !settings.learn[c.key]), later = all.filter((c) => settings.learn[c.key]?.[1] > now);
      this.queue = [...shuffled(old), ...shuffled(fresh), ...(old.length + fresh.length ? [] : shuffled(later))].slice(0, 15);
    }
    const c = this.queue.shift();
    if (!c) return this.end();
    this.where = c.topic;
    const answer = h("div", { class: "answer" }), left = this.queue.length;
    const show = () => {
      answer.replaceChildren(...[c.tex && h("div", { class: "tex-line" }, formula(c.tex, { size: 21 })), c.answer && h("p", {}, withSubs(c.answer))].filter(Boolean));
      foot.replaceChildren(button("Again", () => { keep(c.key, false); this.queue.splice(Math.min(3, this.queue.length), 0, c); this.done[1]++; this.card(); }), button("Knew It", () => { keep(c.key, true); this.done[0]++; this.done[1]++; this.card(); }, { class: "main" }));
    };
    this.frame([h("h2", {}, withSubs(c.ask)), answer], [h("span", { class: "info" }, left ? `${left} more` : "the last one"), h("span", { class: "space" }), button("Show Answer", show, { class: "main" })]);
    const foot = this.host.querySelector(".practice-foot");
  }

  end() {
    const [good, all] = this.done;
    this.where = null;
    this.frame([h("h2", {}, "Done for now"), h("p", {}, all ? `${good} of ${all} right. What you did not know comes back first, the rest after some days.` : "There are no cards here.")], [h("span", { class: "space" }), button("Another Round", () => this.next(true), { class: "main" })]);
  }

  guess() {
    const plain = (t) => t.topic.figs.filter((id) => !figure(id).art), topics = this.topics().filter((t) => plain(t).length > 3), t = topics[Math.floor(Math.random() * topics.length)], names = (id) => figure(id).n, picks = shuffled([...new Map(shuffled(plain(t)).map((id) => [names(id), id])).values()]).slice(0, 4);
    const wanted = picks.find((id) => id !== this.lastFigure) || picks[0], order = shuffled(picks);
    this.lastFigure = wanted;
    this.where = t;
    let over = false;
    const choices = h("div", { class: "choices-list" }, order.map((id) => button(names(id), (e) => {
      if (over) return;
      over = true;
      this.done[1]++;
      if (id === wanted) this.done[0]++;
      choices.querySelectorAll("button").forEach((b, i) => { if (order[i] === wanted) b.classList.add("good"); });
      if (id !== wanted) e.currentTarget.classList.add("bad");
      foot.replaceChildren(h("span", { class: "info" }, this.about?.(wanted) || ""), h("span", { class: "space" }), button("Next", () => this.guess(), { class: "main" }));
    })));
    this.frame([this.picture(wanted, 420, 230, true), choices], []);
    const foot = this.host.querySelector(".practice-foot");
  }

  /** An exercise: enter a number, choose, or compare with the solution. */
  task(again = null) {
    const all = this.topics().flatMap((t) => t.topic.tasks.map((id) => [t, id])), rest = all.filter(([, id]) => id !== this.lastTask || all.length === 1), [t, id] = again || rest[Math.floor(Math.random() * rest.length)], task = this.taskNow = made(id);
    this.lastTask = id;
    this.where = t;
    const working = h("div", { class: "answer" }), verdict = h("div", { class: "verdict", role: "status" });
    let counted = false, hints = null;
    const count = (good) => { if (!counted) { counted = true; this.done[1]++; if (good) this.done[0]++; } };
    const input = !task.open && !task.choices && h("input", { type: "text", class: "task-input", autocomplete: "off", autocapitalize: "off", spellcheck: false, placeholder: task.unit ? `Your result in ${task.unit}, such as 4.7${/^(A|V|F|W|Hz|N|T)$/.test(task.unit) ? "m" : ""}` : "Your result", "aria-label": "Your Result" });
    const say = (good, text) => { verdict.textContent = text; verdict.className = `verdict ${good ? "good" : "bad"}`; };
    const show = () => { hints?.remove(); working.replaceChildren(...linesOf(task.steps), ...(task.open ? [h("div", { class: "tex-line result" }, formula(task.solution, { size: 21 }))] : [])); foot(); working.scrollIntoView({ block: "nearest" }); };
    const check = () => {
      if (!input.value.trim()) return input.focus();
      const good = right(task, input.value, (text, unit) => readValue(text, unit));
      count(good);
      say(good, good ? "Right." : "Not yet. Try again, or look at the working.");
      if (good) show(); else input.select();
    };
    const choose = task.choices && h("div", { class: "choices-list row" }, task.choices.map((c) => button(c, (e) => { const good = c === task.answer; count(good); say(good, good ? "Right." : `No: ${task.answer.toLowerCase()}.`); e.currentTarget.classList.add(good ? "good" : "bad"); show(); })));
    const put = async (solved) => { const items = await sheet([...task.ask, ...(solved ? ["", ...task.steps, ...(task.open ? [{ tex: task.solution }] : [])] : [])], { title: TASKS[id].n }); this.insert(items); toast(solved ? "The exercise and its working are on the page." : "Write your working below it."); };
    const foot = () => {
      const seen = working.childElementCount > 0;
      this.host.querySelector(".practice-foot").replaceChildren(...[
        button(seen ? "Put It on the Page" : "Solve on the Page", () => put(seen)), h("span", { class: "space" }),
        !seen && button("Hint", () => { hints ||= stepwise(task.steps.slice(0, -1).length ? task.steps.slice(0, -1) : task.steps, { next: "Another Hint", first: "First Hint" }); if (!hints.isConnected) { working.before(hints); hints.querySelector("button").click(); } }), !seen && button("Show Working", () => { if (!task.open) count(false); show(); }), seen && task.open && !counted && button("Not Right", () => { count(false); this.task(); }),
        seen ? button(task.open && !counted ? "I Had It" : "Next", () => { if (task.open) count(true); this.task(); }, { class: "main" }) : input && button("Check", check, { class: "main" }),
      ].filter(Boolean));
    };
    input && input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); check(); } });
    this.frame([h("h3", {}, TASKS[id].n), ...linesOf(task.ask, 20), task.fig && this.picture(task.fig, 300, 150), input, choose, verdict, working], []);
    foot();
  }
}

export function made(id) {
  const task = TASKS[id].make(Math.random);
  if (!TASKS[id].kmap) return task;
  // The working of a Karnaugh map comes from the shortest sum of products
  const names = ["A", "B", "C"], terms = simplest(task.ones, 3), places = [0, 1, 3, 2, 4, 5, 7, 6], cells = ([v, m]) => places.filter((n) => (n & ~m) === v).map((n) => n.toString(2).padStart(3, "0"));
  return { ...task, solution: `F = ${productsTex(terms, names)}`, steps: [`Write a 1 into the cells ${task.ones.map((n) => n.toString(2).padStart(3, "0")).join(", ")} (A B C).`, "Combine neighbours to groups as large as possible:", ...terms.map((t) => ({ tex: `\\{${cells(t).join(", ")}\\} \\ \\Rightarrow\\ ${productsTex([t], names)}` })), "Every 1 is in a group, and no group is there without need."] };
}

/** "4.7m", "4.7 mA", "3,5": a number in the basic unit, or null. */
export function readValue(text, unit) {
  const clean = text.replace(/\s+/g, "").replace(/%$/, "").replace(/(?:Nm|rpm|rad\/s)$/, "");
  const v = amount(clean);
  if (v !== null) return v;
  const fraction = clean.match(/^(-?[\d.]+)\/([\d.]+)$/), pi = clean.match(/^(-?[\d.]*)(?:\*|\u00b7)?(?:pi|\u03c0)$/i);
  return fraction ? Number(fraction[1]) / Number(fraction[2]) : pi ? (pi[1] === "" ? 1 : Number(pi[1])) * Math.PI : null;
}
