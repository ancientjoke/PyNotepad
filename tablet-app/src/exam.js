// Practicing an exam paper on a whiteboard, one question after the other.
//
// doc.exam = { questions: [{ id, name, q, s, result, time }], order, pos, placed, x, check, phase }
// q and s are the pieces of the question and its solution. `order` lists the questions of
// this round, `placed` where they lie. phase: solve, check (all solutions at the end), done.

import { uid, union } from "./geometry.js";
import { boundsOf, moved } from "./ink.js";

const GAP = 60, SPACE = 90;
const boxOf = (items) => items.reduce((all, item) => union(all, boundsOf(item)), null) || { x: 0, y: 0, w: 0, h: 0 };

export const newExam = (questions, check = "each") => ({
  questions: questions.map((question) => ({ id: uid(), result: null, time: 0, ...question })), order: questions.map((_, i) => i), pos: 0, placed: {}, x: 0, check, phase: "solve",
});

/** Everything one can do with the questions on a whiteboard. */
export class Exam {
  constructor(doc) {
    this.doc = doc;
    this.data = doc.exam;
  }

  get question() {
    return this.data.questions[this.data.order[this.data.pos]];
  }

  get count() {
    return this.data.order.length;
  }

  get last() {
    return this.data.pos >= this.count - 1;
  }

  get width() {
    return Math.max(...this.data.questions.map(({ q }) => boxOf(q).w));
  }

  onBoard(tag) {
    return this.doc.items.filter((item) => item.e === tag);
  }

  get solutionShown() {
    return this.onBoard(`s:${this.question.id}`).length > 0;
  }

  put(pieces, tag, x, y) {
    const from = boxOf(pieces), items = pieces.map((piece) => ({ ...moved(piece, x - from.x, y - from.y), id: uid(), e: tag, lock: true }));
    this.doc.patch((all) => [...items, ...all]); // below everything that is written
    return boxOf(items);
  }

  /** Show the current question below everything that was written so far. Returns its place. */
  place() {
    const { data, question, doc } = this, tag = `q:${question.id}`;
    if (this.onBoard(tag).length) return data.placed[question.id];
    let bottom = -SPACE;
    for (const item of doc.items) {
      const b = boundsOf(item);
      if (item.t !== "alt" && b.x + b.w > data.x - GAP) bottom = Math.max(bottom, b.y + b.h);
    }
    data.placed = { ...data.placed, [question.id]: this.put(question.q, tag, data.x, bottom + SPACE) };
    return data.placed[question.id];
  }

  /** Lowest point of what belongs to the current question, or null if another one is already below. */
  bottomOf(place) {
    let bottom = place.y + place.h;
    for (const item of this.doc.items) {
      const b = boundsOf(item);
      if (item.t === "alt" || b.x + b.w < place.x - GAP || b.x > place.x + this.width + GAP || b.y < place.y) continue;
      if (item.e?.startsWith("q:") && b.y > place.y + place.h) return null;
      bottom = Math.max(bottom, b.y + b.h);
    }
    return bottom;
  }

  /**
   * Solution next to the question, or away again. On an upright screen it goes below
   * what was written, because side by side both would be tiny. Returns what should be visible.
   */
  toggleSolution(on = !this.solutionShown, upright = false) {
    const { question, data } = this, tag = `s:${question.id}`, place = this.place();
    if (on && !this.solutionShown && question.s.length) {
      const bottom = upright ? this.bottomOf(place) : null;
      return union(place, bottom === null ? this.put(question.s, tag, data.x + this.width + GAP, place.y) : this.put(question.s, tag, data.x, bottom + GAP / 2));
    }
    if (!on && this.solutionShown) this.doc.patch((all) => all.filter((item) => item.e !== tag));
    return on ? union(place, boxOf(this.onBoard(tag).length ? this.onBoard(tag) : this.onBoard(`q:${question.id}`))) : place;
  }

  go(pos, upright = false) {
    this.data.pos = Math.max(0, Math.min(this.count - 1, pos));
    this.doc.changed({});
    return this.data.phase === "check" ? this.toggleSolution(true, upright) : this.place();
  }

  rate(result) {
    this.question.result = result;
    this.doc.changed({});
  }

  /** After the last question: look at all solutions first, or done. */
  finish() {
    if (this.data.phase === "solve" && this.data.check === "end" && this.data.questions.some(({ s }) => s.length)) {
      this.data.phase = "check";
      return false;
    }
    this.data.phase = "done";
    this.doc.changed({});
    return true;
  }

  get summary() {
    const round = this.data.order.map((i) => this.data.questions[i]), time = round.reduce((sum, { time: t }) => sum + t, 0);
    const of = (result) => this.data.order.filter((i) => this.data.questions[i].result === result);
    return { round, time, good: of("good"), again: of("again"), open: of(null) };
  }

  /** Practice some questions again, on free space to the right. */
  again(order) {
    const all = this.doc.extent();
    for (const i of order) Object.assign(this.data.questions[i], { result: null, time: 0 });
    // Names of the old round no longer count, otherwise its questions would be found again
    const old = new Set(this.data.questions.flatMap(({ id }) => [`q:${id}`, `s:${id}`]));
    this.doc.patch((items) => items.map((item) => (old.has(item.e) ? { ...item, e: "old" } : item)));
    Object.assign(this.data, { order, pos: 0, placed: {}, phase: "solve", x: all ? all.x + all.w + 4 * GAP : 0 });
    return this.place();
  }
}
