// All formulas of the catalogue can be typeset.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOPICS } from "../../src/catalog/courses.js";
import { TASKS } from "../../src/catalog/tasks.js";
import { LESSONS } from "../../src/catalog/lessons.js";
import { commands, figure } from "../../src/figures.js";

const file = join(tmpdir(), `npp-maths-${process.pid}.mjs`);
await build({ entryPoints: [new URL("../../src/maths.js", import.meta.url).pathname], bundle: true, format: "esm", outfile: file, logLevel: "error" });
const { typeset } = await import(file);

test("formulas become outlines", () => {
  const f = typeset("\\frac{a}{b}");
  assert.ok(f.w > 5 && f.h > 20 && f.up > 0 && f.up < f.h);
  // Everything lies within the frame, also stretched parts
  for (const tex of ["\\overline{A+B+C}", "\\underbrace{x+y+z}_{n}", "\\sqrt{\\frac{1}{x^2+1}}", "\\left(\\begin{matrix}1\\\\2\\\\3\\\\4\\end{matrix}\\right)"]) {
    const g = typeset(tex);
    for (const [, ...v] of commands(g.d)) for (let i = 0; i + 1 < v.length; i += 2) assert.ok(v[i] > -2 && v[i] < g.w + 2 && v[i + 1] > -2 && v[i + 1] < g.h + 2, `${tex}: ${v}`);
  }
  assert.throws(() => typeset("\\frac{a"), /brace/);
  assert.throws(() => typeset("\\nosuch{a}"), /nosuch/);
});

test("every formula in courses and exercises", () => {
  let count = 0;
  const check = (tex, where) => { count++; let f; try { f = typeset(tex); } catch (error) { assert.fail(`${where}: ${error.message} in ${tex}`); } assert.ok(f.d.length > 20 && !f.words.length, `${where}: ${JSON.stringify(f.words)}`); };
  for (const { topic } of TOPICS) for (const [name, tex] of topic.formulas) check(tex, name);
  for (const [id, l] of Object.entries(LESSONS)) for (const line of [...l.idea, ...l.ask, ...l.working]) { if (line.tex) check(line.tex, id); if (line.fig) assert.ok(figure(line.fig), line.fig); }
  for (const [id, { make }] of Object.entries(TASKS)) for (let i = 0; i < 12; i++) { let seed = 77 * i + 5; const task = make(() => ((seed = (seed * 16807) % 2147483647) / 2147483647)); for (const line of [...task.ask, ...(task.steps || []), ...(task.solution ? [{ tex: task.solution }] : [])]) if (line.tex) check(line.tex, id); }
  assert.ok(count > 1000);
});

test("a frame around a formula is drawn", () => {
  const plain = typeset("a = b"), framed = typeset("\\boxed{a = b}");
  assert.equal((framed.d.match(/M/g) || []).length, (plain.d.match(/M/g) || []).length + 4, "four sides more");
  assert.ok(framed.w > plain.w && framed.h > plain.h);
});
