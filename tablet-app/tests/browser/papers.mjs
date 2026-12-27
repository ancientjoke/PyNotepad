// Exams: the paper on its own whiteboard, and one more for each question
import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const FILES = new URL("../files/", import.meta.url).pathname;
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const start = async (find, layout = null) => {
  const t = await launch({ width: 1366, height: 912, pinned: false });
  t.page.setDefaultTimeout(8000);
  if (layout) {
    await t.page.evaluate(() => npp.showSettings());
    await t.page.locator(".dialog button", { hasText: layout }).click();
    await t.click("Close");
  }
  await t.click("New");
  await t.page.locator(".popover button", { hasText: /^Exam\.\.\.$/ }).click();
  await t.choose(() => t.click("From This Tablet..."), `${FILES}exam.pdf`);
  await t.page.locator(".dialog .plan").waitFor();
  await t.page.locator(".plan-ways button", { hasText: find ? "Find Questions" : "I Cut Them Out" }).click();
  await t.click("Create Exam");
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
  assert.ok(cards.every((c) => c.x === cards[0].x) && cards.every((c, i) => !i || c.y > cards[i - 1].y + 90), "one below the other at the right of the paper");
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
  assert.ok(cards.every((c, i) => c.y >= c.box.y - 0.5 && (!i || c.y > cards[i - 1].y + 90)));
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

/** A whiteboard with four separate things on it: a line, two lines near each other, a cross. */
const boards = async () => {
  const t = await launch({ width: 1366, height: 912, pinned: false });
  t.page.setDefaultTimeout(6000);
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(250);
  await t.pen(line(300, 250, 420, 250));
  await t.pen(line(700, 250, 820, 250));
  await t.pen(line(700, 262, 820, 270));
  await t.pen(line(300, 600, 420, 640));
  await t.pen(line(900, 600, 980, 680));
  await t.page.evaluate(() => npp.updateMeta(npp.workspace.doc.meta.id, { title: "Source", unnamed: false }));
  await t.click("Back");
  await t.wait(200);
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(250);
  await t.pen(line(500, 400, 700, 430));
  t.pick = async () => { await t.click("Insert"); await t.click("Whiteboard or notes from my library..."); await t.page.locator(".dialog .entry", { hasText: "Source" }).click(); await t.page.locator(".picker").waitFor(); await t.wait(150); };
  t.state_ = () => t.page.locator(".picker .tools strong").textContent();
  /** Places in the preview by the things of the source: where a line of it is on the screen. */
  t.placeOf = (index) => t.page.evaluate((i) => { const doc = [...npp.open_.values()].map((e) => e.doc).find((d) => d.meta.title === "Source"), b = doc.worldBounds(doc.items[i]), host = document.querySelector(".picker .host"), canvas = host.getBoundingClientRect(); const all = doc.extent(), w = host.clientWidth, h = host.clientHeight; return { b, all, w, h, left: canvas.left, top: canvas.top }; }, index);
  return t;
};

export async function importing_a_whiteboard_with_a_preview() {
  const t = await boards();
  await t.pick();
  assert.equal(await t.state_(), "4 Pieces of 4");
  const at = async (i) => { const { b, all, w, h, left, top } = await t.placeOf(i), s = Math.min((w - 80) / all.w, (h - 80) / all.h, 1.5), up = 0; return [left + w / 2 + (b.x + b.w / 2 - all.x - all.w / 2) * s, top + up + (h - up) / 2 + (b.y + b.h / 2 - all.y - all.h / 2) * s]; };
  // Tapping a piece cuts it off; it is shown at the side
  const p = await at(3);
  await t.pen([p, p]);
  assert.equal(await t.state_(), "3 Pieces of 4");
  const shift = await t.page.evaluate(() => document.querySelector(".picker .away").offsetWidth);
  assert.ok(shift > 100);
  // Dragging over something cuts off as well
  const q = await at(4);
  await t.pen(line(q[0] - 90, q[1] - 90, q[0] + 60, q[1] + 90));
  assert.equal(await t.state_(), "2 Pieces of 4");
  // Each piece comes back on its own: the first one, although another one was cut off after it
  await t.click("Put Back Piece 2");
  assert.equal(await t.state_(), "3 Pieces of 4");
  assert.equal(await t.page.locator(".picker .away .piece").count(), 1);
  await t.page.locator(".picker").getByRole("button", { name: "Undo" }).click();
  assert.equal(await t.state_(), "2 Pieces of 4");
  await t.page.locator(".picker").getByRole("button", { name: "Redo" }).click();
  assert.equal(await t.state_(), "3 Pieces of 4");
  // Check, go back, check, add
  await t.click("Check");
  assert.match(await t.page.locator(".picker .bar strong").first().textContent(), /This goes to "Whiteboard/);
  assert.equal(await t.page.locator(".picker .away:not([hidden])").count(), 0);
  await t.click("Back to Choosing");
  await t.click("Check");
  await t.click("Add 3 Pieces");
  await t.wait(300);
  let items = (await t.state()).items;
  assert.equal(items.length, 5, "one of its own and four of the five lines");
  const own = items[0], others = items.slice(1);
  assert.ok(others.every((i) => Math.min(...i.pts.filter((_, k) => k % 3 === 0)) > Math.max(...own.pts.filter((_, k) => k % 3 === 0))), "beside what was there");
  await t.page.evaluate(() => npp.workspace.doc.undo());
  assert.equal((await t.state()).items.length, 1, "one step");
  // Keep only what is dragged over
  await t.pick();
  await t.page.locator(".picker").getByRole("button", { name: "Keep", exact: true }).click();
  const r = await at(1);
  await t.pen(line(r[0] - 120, r[1] - 60, r[0] + 120, r[1] + 60));
  assert.equal(await t.state_(), "1 Piece of 4");
  await t.click("Check");
  await t.click("Add 1 Piece");
  await t.wait(200);
  items = (await t.state()).items;
  assert.equal(items.length, 3, "both lines of the piece");
  // As a card that leads to it
  await t.pick();
  await t.click("As a Card");
  await t.wait(200);
  const card = (await t.state()).items.at(-1);
  assert.equal(card.t, "pdf");
  await t.page.evaluate((id) => npp.openCard(npp.workspace.editor, npp.workspace.doc.items.find((i) => i.id === id)), card.id);
  await t.page.waitForFunction(() => npp.workspace.doc.meta.title === "Source");
  await done(t);
}

export async function removed_pieces_come_back_one_by_one() {
  const t = await boards();
  await t.pen(line(300, 250, 420, 250));
  await t.pen(line(300, 600, 420, 640));
  assert.equal((await t.state()).items.length, 3);
  await t.click("Eraser");
  for (const [x, y] of [[360, 250], [600, 415], [360, 620]]) await t.pen(line(x, y - 30, x, y + 30));
  assert.equal((await t.state()).items.length, 0);
  await t.click("More");
  await t.page.locator(".popover button", { hasText: "Removed Pieces" }).click();
  assert.equal(await t.page.locator(".away-list .piece").count(), 3);
  // The second one only, not the last
  await t.click("Put Back Piece 2");
  await t.wait(250);
  const { items } = await t.state();
  assert.equal(items.length, 1);
  assert.ok(Math.abs((await t.at(items[0].pts[0], items[0].pts[1]))[1] - 400) < 25, "the line in the middle");
  assert.equal(await t.page.locator(".away-list .piece").count(), 2);
  await t.click("Undo");
  await t.wait(200);
  assert.equal(await t.page.locator(".away-list .piece").count(), 3);
  await done(t);
}

export async function the_panel_of_an_exam() {
  const t = await start(true);
  const panel = t.page.locator(".exam-panel"), rows = panel.locator(".q-row:not(.paper)");
  assert.equal(await rows.count(), 5);
  assert.equal(await panel.locator(".q-count").textContent(), "0 of 5 done");
  // Attached to the edge, and nothing lies below it
  const box = await panel.boundingBox(), bar = await t.page.locator(".toolbar").boundingBox();
  assert.deepEqual([box.x + box.width, Math.round(box.y), Math.round(box.y + box.height)], [1366, Math.round(bar.y + bar.height), 912]);
  const windows = await t.page.locator(".corner-br").boundingBox();
  assert.ok(windows.x + windows.width <= box.x);
  await rows.nth(1).click();
  await t.settled("Question 2");
  await panel.locator(".segments button", { hasText: "Again" }).click();
  await t.click("Question After");
  await t.settled("Question 3");
  await panel.locator(".segments button", { hasText: "Done" }).click();
  assert.equal(await panel.locator(".q-count").textContent(), "1 of 5 done");
  await t.click("Question Before");
  await t.settled("Question 2");
  // The states are seen on the paper as well, and that is not a step to undo
  await t.click("Exam Paper");
  await t.settled("exam");
  const frames = (await t.items()).filter((i) => i.of), color = (name) => [...new Set(frames.filter((f) => f.label === name).map((f) => f.c))];
  assert.deepEqual([color("1"), color("2"), color("3")], [["#4c8dff"], ["#f77f00"], ["#2e9e44"]]);
  // A high answer makes a high card; the others move down
  const before = await t.cards();
  await t.click("Question 1");
  await t.settled("Question 1");
  await t.pen(line(400, 300, 420, 800));
  await t.click("Exam Paper");
  await t.settled("exam");
  const after = await t.cards();
  assert.ok(after[1].y > before[1].y + 40, `${before[1].y} -> ${after[1].y}`);
  // Narrow, with numbers only
  await t.click("Narrow List");
  await t.wait(100);
  assert.ok((await panel.boundingBox()).width < 70);
  await t.click("Question 5");
  await t.settled("Question 5");
  // Timer
  await t.click("Exam Timer");
  await t.page.locator(".popover button", { hasText: "60 Minutes" }).click();
  await t.wait(2300);
  const left = await t.page.evaluate(() => npp.workspace.questions.paper.meta.timer.left);
  assert.ok(left < 3600 && left > 3590, `${left}`);
  await t.click("Exam Timer");
  await t.page.locator(".popover button", { hasText: "Pause" }).click();
  await t.wait(1200);
  const still = await t.page.evaluate(() => npp.workspace.questions.paper.meta.timer.left);
  await t.wait(1100);
  assert.equal(await t.page.evaluate(() => npp.workspace.questions.paper.meta.timer.left), still);
  // In an ordinary note it is not there
  await t.click("Back to exam");
  await t.settled("exam");
  await t.click("Back");
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  assert.equal(await panel.isVisible(), false);
  assert.equal(await t.page.evaluate(() => getComputedStyle(npp.workspace.root).getPropertyValue("--exam")), "0px");
  await done(t);
}

export async function the_paper_is_free_of_the_bars() {
  for (const name of ["Classic", "Tools Left", "Tools Right", "All Around"]) {
    const t = await start(true, name);
    await t.wait(500);
    const seen = await t.page.evaluate(() => {
      const { editor } = npp.workspace, card = editor.doc.items.find((i) => i.q), sheets = editor.doc.items.filter((i) => i.sheet), at = (x) => x * editor.view.scale + editor.view.x, box = (s) => { const e = document.querySelector(s); return e && e.offsetWidth && !e.hidden ? e.getBoundingClientRect().toJSON() : null; };
      return { left: at(Math.min(...sheets.map((i) => i.x))), right: at(card.x + card.w), tools: box(".arranged .toolbar.vertical"), panel: box(".exam-panel") };
    });
    assert.ok(seen.right <= seen.panel.x, `${name}: cards before the list ${JSON.stringify(seen)}`);
    if (seen.tools) assert.ok(seen.tools.x < 300 ? seen.left >= seen.tools.x + 40 : seen.right <= seen.tools.right - 40, `${name}: nothing below the tools ${JSON.stringify(seen)}`);
    assert.deepEqual(t.errors, []);
    await t.close();
  }
}
