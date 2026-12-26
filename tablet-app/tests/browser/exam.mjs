import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const setUp = async (solutions = true, options) => {
  const t = await launch(options);
  await t.click("New");
  await t.click("Practice an exam paper...");
  await t.choose(() => t.click("From This Tablet..."), `${FILES}exam.pdf`);
  await t.page.waitForSelector(".toast:has-text('5 questions found')");
  if (solutions) {
    await t.click("Solutions");
    await t.click("In Another PDF...");
    await t.choose(() => t.click("From This Tablet..."), `${FILES}solutions.pdf`);
    await t.page.waitForSelector(".toast:has-text('5 solutions found')");
  }
  return t;
};
const exam = (t) => t.page.evaluate(() => { const { data } = npp.workspace.exam; return { ...data, questions: data.questions.map(({ name, q, s, result, time }) => ({ name, q: q.map((i) => ({ w: i.w, h: i.h, words: i.words })), s: s.length, result, time })) }; });
const boxes = (t) => t.page.evaluate(() => npp.workspace.doc.items.filter((i) => i.e).map((i) => ({ e: i.e.slice(0, 1), x: i.x, y: i.y, w: i.w, h: i.h })));
const write = async (t, y) => t.pen(line(500, y, 700, y + 20));

export async function exam_questions_are_found_and_practiced() {
  const t = await setUp();
  await t.click("Start Practice");
  await t.page.waitForSelector(".exam:not([hidden])");
  await t.wait(400);
  let e = await exam(t);
  assert.deepEqual(e.questions.map((q) => [q.name, q.q.length, q.s]), [["1", 1, 1], ["2", 1, 1], ["3", 2, 1], ["4", 1, 1], ["5", 1, 1]], "question 3 goes over two pages");
  assert.match(e.questions[0].q[0].words, /\(b\) Compute the inverse/);
  assert.ok(!/Answer all|Final Examination|Page 1/.test(e.questions.map((q) => q.q.map((i) => i.words)).flat().join()), "no headers and instructions");
  assert.ok(e.questions[1].q[0].h > 150, "the picture belongs to question 2");
  assert.match(e.questions[2].q[1].words, /second item/, "lists inside do not count as questions");
  // Write an answer, check it, rate it: the next question appears below the writing
  await write(t, 520);
  await t.click("Check Solution");
  await t.wait(500);
  let b = await boxes(t);
  assert.deepEqual(b.map((i) => i.e).sort(), ["q", "s"]);
  const [q, s] = [b.find((i) => i.e === "q"), b.find((i) => i.e === "s")];
  assert.ok(s.x > q.x + q.w && Math.abs(s.y - q.y) < 1, "the solution is next to the question");
  await t.click("Got It");
  await t.wait(500);
  const ink = await t.page.evaluate(() => { const i = npp.workspace.doc.items.find((n) => n.t === "pen"), ys = [...i.pts].filter((_, k) => k % 3 === 1); return Math.max(...ys); });
  b = await boxes(t);
  const second = b.filter((i) => i.e === "q").sort((m, n) => n.y - m.y)[0];
  assert.ok(second.y > ink + 40 && second.y > s.y + s.h, "below everything");
  const top = await t.page.evaluate((y) => npp.workspace.editor.toScreen(0, y)[1], second.y);
  assert.ok(top > 0 && top < 200, `the next question is at the top of the screen, ${top}`);
  // Undo takes back writing, never the question
  await write(t, 600);
  await t.click("Undo");
  await t.click("Undo");
  assert.equal((await boxes(t)).filter((i) => i.e === "q").length, 2);
  assert.equal((await t.state()).items.filter((i) => i.t === "pen").length, 0);
  await t.click("Check Solution");
  await t.click("Again");
  await t.wait(400);
  await t.click("Next Question");
  await t.wait(400);
  // Everything is still there after a restart
  await t.click("Back");
  await t.page.locator(".card").first().waitFor();
  await t.page.reload();
  await t.page.locator(".card", { hasText: "Practice: exam" }).click();
  await t.page.waitForSelector(".exam:not([hidden])");
  e = await exam(t);
  assert.deepEqual([e.pos, e.questions.map((n) => n.result)], [3, ["good", "again", null, null, null]]);
  for (let i = 0; i < 2; i++) { await t.click("Check Solution"); await t.click("Got It"); await t.wait(400); }
  await t.page.waitForSelector(".dialog:has-text('3 of 5 right')");
  await t.click("Practice 2 Again");
  await t.wait(500);
  e = await exam(t);
  assert.deepEqual([e.order, e.pos], [[1, 2], 0]);
  assert.ok((await boxes(t)).filter((i) => i.e === "q").at(0).x > 500, "on free space");
  await done(t);
}

export async function exam_checked_at_the_end() {
  const t = await setUp();
  await t.click("Check at the End");
  await t.click("Start Practice");
  await t.page.waitForSelector(".exam:not([hidden])");
  for (let i = 0; i < 4; i++) { assert.equal(await t.page.getByRole("button", { name: "Check Solution" }).count(), 0); await t.click("Next Question"); await t.wait(380); }
  await t.click("Finish");
  await t.wait(500);
  assert.equal((await boxes(t)).filter((i) => i.e === "s").length, 1, "the first solution is shown");
  for (let i = 0; i < 5; i++) { await t.click("Got It"); await t.wait(380); }
  await t.page.waitForSelector(".dialog:has-text('5 of 5 right')");
  await t.click("Close");
  await done(t);
}

export async function exam_questions_by_hand_and_without_solutions() {
  const t = await setUp(false);
  await t.click("Clear");
  const host = await t.page.locator(".picker .host").boundingBox(), at = (y) => line(host.x + 60, host.y + y, host.x + 700, host.y + y + 90);
  await t.pen(at(60));
  await t.pen(at(200));
  await t.click("Same Question");
  await t.pen(at(340));
  await t.click("Start Practice");
  await t.page.waitForSelector(".exam:not([hidden])");
  await t.wait(300);
  const e = await exam(t);
  assert.deepEqual(e.questions.map((q) => [q.name, q.q.length, q.s]), [["1", 1, 0], ["2", 2, 0]]);
  await t.click("Next Question");
  await t.wait(400);
  await t.click("Finish");
  await t.page.waitForSelector(".dialog");
  await t.click("Close");
  await done(t);
}

export async function exam_upright_shows_the_solution_below_the_writing() {
  const t = await setUp(true, { width: 800, height: 1280 });
  await t.click("Start Practice");
  await t.page.waitForSelector(".exam:not([hidden])");
  await t.wait(400);
  await t.pen(line(100, 560, 600, 620));
  await t.click("Check Solution");
  await t.wait(500);
  const b = await boxes(t), [q, s] = [b.find((i) => i.e === "q"), b.find((i) => i.e === "s")], ink = (await t.state()).items.find((i) => i.t === "pen").pts.filter((_, k) => k % 3 === 1);
  assert.ok(s.y > Math.max(...ink) && Math.abs(s.x - q.x) < 1, "below the writing");
  const bottom = await t.page.evaluate((y) => npp.workspace.editor.toScreen(0, y)[1], s.y + s.h);
  assert.ok(bottom < 1200, "and visible");
  await t.click("Hide Solution");
  await t.wait(400);
  assert.equal((await boxes(t)).length, 1);
  await t.click("Next Question");
  await done(t);
}

export async function exam_without_solutions_in_the_same_pdf() {
  const t = await setUp(false);
  await t.click("Solutions");
  await t.click("In the Same PDF");
  await t.page.waitForSelector(".toast:has-text('No solutions were found')");
  // By hand: one after the other
  const host = await t.page.locator(".picker .host").boundingBox();
  await t.pen(line(host.x + 60, host.y + 60, host.x + 600, host.y + 200));
  await t.pen(line(host.x + 60, host.y + 260, host.x + 600, host.y + 400));
  await t.click("Start Practice");
  await t.page.waitForSelector(".exam:not([hidden])");
  assert.deepEqual((await exam(t)).questions.map((q) => q.s), [1, 1, 0, 0, 0]);
  await done(t);
}
