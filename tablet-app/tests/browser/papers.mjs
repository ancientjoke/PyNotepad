// Exams: the paper on its own whiteboard, and one more for each question
import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const start = async (find) => {
  const t = await launch({ width: 1366, height: 912, pinned: false });
  t.page.setDefaultTimeout(8000);
  await t.click("New");
  await t.page.locator(".popover button", { hasText: /^Exam\.\.\.$/ }).click();
  await t.choose(() => t.click("From This Tablet..."), `${FILES}exam.pdf`);
  await t.page.locator(".dialog").getByRole("button", { name: find ? "Find Questions" : "I Cut Them Out" }).click();
  if (find) await t.page.waitForSelector(".toast:has-text('5 questions found')");
  await t.wait(450);
  t.items = async () => (await t.state()).items;
  t.cards = async () => (await t.items()).filter((i) => i.q).map((i) => ({ name: i.q.name, doc: i.doc, x: i.x, y: i.y, box: i.q.box }));
  t.title = () => t.page.evaluate(() => npp.workspace.doc.meta.title);
  t.docs = () => t.page.evaluate(async () => { await npp.saveAll(); await npp.library.refresh(); return npp.library.docs.map((d) => ({ title: d.title, kind: d.kind, exam: d.exam, id: d.id, deleted: d.deleted, state: d.state, folder: d.folder })); });
  t.settled = async (title) => { await t.page.waitForFunction((name) => npp.workspace.doc?.meta.title === name, title); await t.wait(380); };
  return t;
};

export async function exam_paper_with_a_whiteboard_for_each_question() {
  const t = await start(true);
  let cards = await t.cards();
  assert.deepEqual(cards.map((c) => c.name), ["1", "2", "3", "4", "5"]);
  assert.ok(cards.every((c) => c.x === cards[0].x) && cards.every((c, i) => !i || c.y > cards[i - 1].y + 200), "one below the other at the right of the paper");
  const paper = (await t.items()).filter((i) => i.sheet);
  assert.ok(paper.length > 1 && cards[0].x > paper[0].x + paper[0].w);
  // By its number at the side
  await t.click("Question 3");
  await t.settled("Question 3");
  let items = await t.items();
  assert.equal(items.filter((i) => i.question).length, 2, "question 3 goes over two pages");
  assert.ok(items.every((i) => i.lock && i.crop));
  await t.pen(line(500, 700, 760, 720));
  assert.equal((await t.items()).length, 3);
  // From one question to the next, and back to the paper
  await t.click("Question 4");
  await t.settled("Question 4");
  await t.click("Mark as Done");
  await t.click("Question 3");
  await t.settled("Question 3");
  assert.equal((await t.items()).length, 3, "what was written is there");
  await t.click("Back to exam");
  await t.settled("exam");
  // A tap with the pen on a card opens it; nothing is written on it
  const [card] = await t.cards(), [x, y] = await t.at(card.x + 60, card.y + 60), before = (await t.items()).length;
  await t.click("Pen");
  await t.pen([[x, y], [x + 1, y + 1]]);
  await t.settled("Question 1");
  await t.click("Exam Paper");
  await t.settled("exam");
  assert.equal((await t.items()).length, before);
  // Each beside its question
  await t.click("Snippet");
  await t.click("Beside the Question");
  await t.wait(100);
  cards = await t.cards();
  assert.equal(cards[0].y, cards[0].box.y);
  assert.ok(cards.every((c, i) => c.y >= c.box.y - 0.5 && (!i || c.y > cards[i - 1].y + 200)));
  await done(t);
}

export async function cutting_questions_out_of_an_exam() {
  const t = await start(false);
  const [sheet] = (await t.items()).filter((i) => i.sheet), drag = async (a, b, c, d) => { const p = await t.at(a, b), q = await t.at(c, d); await t.pen(line(...p, ...q)); await t.wait(250); };
  assert.equal(await t.page.evaluate(() => npp.workspace.editor.tool), "snip");
  await drag(40, 120, 540, 230);
  await drag(40, 240, 540, 440);
  let cards = await t.cards();
  assert.deepEqual(cards.map((c) => c.name), ["1", "2"]);
  // Another piece for the same question
  await t.click("Same Question");
  await drag(40, 460, 540, 560);
  assert.equal((await t.cards()).length, 2);
  await t.click("Question 2");
  await t.settled("Question 2");
  const pieces = (await t.items()).filter((i) => i.question);
  assert.equal(pieces.length, 2);
  assert.ok(pieces[1].y >= pieces[0].y + pieces[0].h && pieces[1].y < pieces[0].y + pieces[0].h + 20, "below each other");
  assert.ok(Math.abs(pieces[0].crop.x - (40 - sheet.x)) < 3 && Math.abs(pieces[0].w - 500) < 3, JSON.stringify(pieces[0].crop));
  await t.click("Back to exam");
  await t.settled("exam");
  // A name instead of the number
  await t.page.getByRole("button", { name: "Question 1", exact: true }).click({ button: "right" });
  await t.page.locator(".popover button", { hasText: "Rename" }).click();
  await t.page.locator(".dialog input").fill("Integrals");
  await t.page.keyboard.press("Enter");
  await t.wait(200);
  assert.deepEqual((await t.docs()).filter((d) => d.exam).map((d) => d.title).sort(), ["Integrals", "Question 2"]);
  // Taking it away puts its whiteboard into the trash; undo brings it back
  await t.page.getByRole("button", { name: "Question Integrals", exact: true }).click({ button: "right" });
  await t.page.locator(".popover button", { hasText: "Remove Question" }).click();
  await t.wait(100);
  assert.deepEqual((await t.docs()).filter((d) => d.deleted).map((d) => d.title), ["Integrals"]);
  assert.equal((await t.items()).filter((i) => i.of).length, 2, "its frame is gone, too");
  await t.click("Undo");
  assert.deepEqual((await t.docs()).filter((d) => d.deleted), []);
  assert.equal((await t.cards()).length, 2);
  await done(t);
}

export async function exams_are_kept_together() {
  const t = await start(true);
  await t.click("Question 2");
  await t.settled("Question 2");
  // The paper beside the question
  await t.click("PDF on the Left");
  await t.wait(500);
  assert.deepEqual(await t.page.evaluate(() => npp.workspace.panes.map((p) => `${p.editor.doc.meta.title}${p.side ? " left" : ""}`)), ["Question 2", "exam left"]);
  await t.click("PDF on the Left");
  await t.click("Mark as Done");
  await t.click("Back to exam");
  await t.settled("exam");
  await t.click("Back");
  await t.wait(300);
  const cards = () => t.page.locator(".card .title").allTextContents();
  assert.deepEqual(await cards(), ["exam"], "whiteboards of questions are not between the notes");
  assert.match(await t.page.locator(".card .info").first().textContent(), /5 questions, 1 done/);
  assert.equal(await t.page.locator(".side button", { hasText: "Exams" }).count(), 1);
  await t.page.locator(".card").first().click({ button: "right" });
  await t.page.locator(".popover button", { hasText: "Whiteboards of the Questions" }).click();
  assert.equal((await cards()).length, 5);
  // Opened from here, Back still leads to the paper
  await t.page.locator(".card", { hasText: "Question 5" }).click();
  await t.settled("Question 5");
  await t.click("Back to exam");
  await t.settled("exam");
  await t.click("Back");
  await t.page.locator(".side button", { hasText: "All" }).first().click();
  // A copy has whiteboards of its own
  await t.page.locator(".card").first().click({ button: "right" });
  await t.page.locator(".popover button", { hasText: "Duplicate" }).click();
  await t.wait(500);
  let docs = await t.docs();
  const [one, two] = docs.filter((d) => d.kind === "exam");
  assert.equal(docs.filter((d) => d.exam === one.id).length, 5);
  assert.equal(docs.filter((d) => d.exam === two.id).length, 5);
  // Deleting and restoring takes everything along
  const copy = docs.find((d) => d.title === "exam (copy)");
  await t.page.locator(".card", { hasText: "exam (copy)" }).click({ button: "right" });
  await t.page.locator(".popover button", { hasText: "Delete" }).click();
  await t.wait(300);
  docs = await t.docs();
  assert.equal(docs.filter((d) => d.deleted).length, 6);
  await t.page.locator(".side button", { hasText: "Trash" }).click();
  assert.deepEqual(await cards(), ["exam (copy)"]);
  await t.page.locator(".card").first().click();
  await t.page.locator(".popover button", { hasText: "Restore" }).click();
  await t.wait(300);
  docs = await t.docs();
  assert.equal(docs.filter((d) => d.deleted).length, 0);
  assert.equal(docs.filter((d) => d.exam === copy.id).length, 5);
  await done(t);
}
