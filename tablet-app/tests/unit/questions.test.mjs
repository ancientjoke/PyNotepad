import assert from "node:assert/strict";
import { test } from "node:test";
import { findQuestions, findSolutions } from "../../src/questions.js";

/** Pages from lists of [text, y, x]. */
const pages = (...all) => all.map((lines) => ({ w: 595, h: 842, lines: lines.map(([text, y, x = 60]) => ({ text, x, y, w: 300, h: 11 })) }));
const brief = (found) => found.map(({ name, areas }) => `${name}: ${areas.map((a) => `p${a.page + 1} ${Math.round(a.y)}-${Math.round(a.y + a.h)}`).join(", ")}`);

test("plain numbers, over a page break, without lists inside", () => {
  const paper = pages([["Header", 20], ["1. First", 100], ["1. a list", 130, 100], ["2. of two", 145, 100], ["2. Second", 300]], [["goes on", 80, 85], ["3. Third", 400], ["17", 815]]);
  assert.deepEqual(brief(findQuestions(paper)), ["1: p1 95-295", "2: p1 295-796, p2 46-395", "3: p2 395-796"]);
});

test("named questions win over numbers", () => {
  const paper = pages([["Question 1 (5 marks)", 100], ["1. part", 130], ["2. part", 150], ["Question 2", 300], ["Q3", 500]]);
  assert.deepEqual(findQuestions(paper).map((q) => q.name), ["1", "2", "3"]);
});

test("solutions after the questions, under a heading", () => {
  const paper = pages([["1. First", 100], ["2. Second", 300]], [["Solutions", 80], ["1. Because", 120], ["2. Therefore", 400]]);
  assert.deepEqual(brief(findQuestions(paper)), ["1: p1 95-295", "2: p1 295-796, p2 46-75"]);
  assert.deepEqual(brief(findSolutions(paper, true)), ["1: p2 115-395", "2: p2 395-796"]);
});

test("solutions after the questions, without a heading", () => {
  const paper = pages([["Question 1", 100], ["Question 2", 300]], [["Question 1", 80], ["Question 2", 400]]);
  assert.deepEqual(brief(findQuestions(paper))[1], "2: p1 295-796, p2 46-75");
  assert.deepEqual(brief(findSolutions(paper, true)), ["1: p2 75-395", "2: p2 395-796"]);
});

test("each solution right after its question", () => {
  const paper = pages([["Question 1", 100], ["Solution:", 200], ["Question 2", 300], ["Solution to Question 2:", 400], ["Question 3", 600]]);
  assert.deepEqual(brief(findQuestions(paper)), ["1: p1 95-195", "2: p1 295-395", "3: p1 595-796"]);
  assert.deepEqual(brief(findSolutions(paper, true)), ["1: p1 195-295", "2: p1 395-595"]);
});

test("a separate PDF with solutions", () => {
  assert.deepEqual(findSolutions(pages([["Solutions", 60], ["Answer 1", 100], ["Answer 2", 300]])).map((s) => s.name), ["1", "2"]);
  assert.deepEqual(findSolutions(pages([["1) x = 2", 100], ["2) y = 3", 300]])).map((s) => s.name), ["1", "2"]);
});

test("sentences about answers and questions are not headings", () => {
  const lines = ["Answer all questions.", "Answer 3 of the following 5 questions.", "answer. State the theorem.", "Answers must be written in the booklet.", "question 2 shows that this holds", "solution exists and is unique", "Solutions of this equation are real."];
  const paper = pages([["1. First", 100], ...lines.map((text, i) => [text, 130 + i * 15]), ["2. Second", 400]]);
  assert.deepEqual(brief(findQuestions(paper)), ["1: p1 95-395", "2: p1 395-796"]);
});

test("nothing to find", () => {
  assert.deepEqual(findQuestions(pages([["Just some text", 100], ["2026 was a good year", 200]])), []);
  assert.deepEqual(findSolutions(pages([["1. First", 100], ["2. Second", 300]]), true), []);
  assert.deepEqual(findQuestions(pages([])), []);
});

test("solutions whose headings have a title", () => {
  const line = (text, y) => ({ x: 50, y, w: 300, h: 14, text }), pages = [
    { w: 595, h: 842, lines: [line("Solution 1 1.1-1, What an ODE is", 60), line("Solution 7 would be wrong here", 100), line("Answer. third order", 200), line("Solution 2 1.1-2, What an ODE is", 300), line("1.5 is the slope", 340)] },
    { w: 595, h: 842, lines: [line("x = 3", 80), line("Solution 3 1.2-1, Slope fields", 400)] },
  ];
  assert.deepEqual(findSolutions(pages).map((s) => [s.name, s.areas.length]), [["1", 1], ["2", 2], ["3", 1]]);
});
