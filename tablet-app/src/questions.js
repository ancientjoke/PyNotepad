// Finds the questions of an exam paper, and their solutions, by their numbers.
//
// `pages` are { w, h, lines } with lines { x, y, w, h, text }. The result is a list of
// { name, areas: [{ page, x, y, w, h }] }; a question can go over several pages.

const QUESTION = /^(?:question|quest\.?|q|exercise|ex\.?|problem|task|aufgabe|frage|zadanie|\u0107wiczenie|pytanie|exercice|pregunta|ejercicio|esercizio)\s*\.?\s*#?\s*(\d{1,3})\b/i;
// Exams are full of sentences such as "Answer all questions" or "Answer 3 of the following",
// so a solution needs a number with nothing but a mark after it, a colon, or a line of its own.
const WORD = "(?:model |sample |suggested )?(?:solution|answer|l\u00f6sung|rozwi\u0105zanie|odpowied\u017a|respuesta|soluzione)";
const SOLUTION = new RegExp(`^${WORD}(?: (?:to|for|zu))?(?: (?:question|exercise|problem|aufgabe|zadanie|q))?\\s*\\.?\\s*#?\\s*(\\d{1,3})\\s*(?:$|[:.)(\u2013-])`, "i");
// "Solution 3 Slope fields" could also be a sentence: it counts if the numbers go 1, 2, 3 ...
const SOLUTION_TITLED = /^(?:solution|answer|l\u00f6sung|rozwi\u0105zanie|soluzione)\s+#?(\d{1,3})\s+\S/i;
const SOLUTION_ALONE = new RegExp(`^${WORD}\\s*(?:$|:)|^(?:solution|l\u00f6sung|rozwi\u0105zanie|soluzione)\\.\\s`, "i");
const SOLUTIONS = /^(?:(?:model|sample|suggested|worked)\s+)?(?:solutions|answers|answer key|marking (?:guide|scheme|key)|l\u00f6sungen|rozwi\u0105zania|odpowiedzi|respuestas|soluzioni)(?:\s+(?:to|for|zu)\b.{0,40}[^.])?\s*:?$/i;
const HEADING = /^\P{Ll}/u; // "question 3 shows" in the middle of a sentence is no heading
const PLAIN = /^\(?(\d{1,3})\s*(?:[.):]|\s|$)/;
const EDGE = 0.055; // headers and footers are in this part of the height

const before = (a, b) => a.page < b.page || (a.page === b.page && a.y < b.y);

/** Every line that could start something: kind is q, plain, s (solution) or all (heading "Solutions"). */
function signs(pages) {
  const found = [];
  pages.forEach(({ h, lines }, page) => {
    const body = lines.filter((l) => l.y > h * EDGE && l.y + l.h < h * (1 - EDGE)), margin = Math.min(...body.map((l) => l.x));
    for (const { text, x, y } of body) {
      const heading = HEADING.test(text), question = heading && text.match(QUESTION), solution = heading && text.match(SOLUTION), plain = text.match(PLAIN);
      if (heading && SOLUTIONS.test(text)) found.push({ kind: "all", page, y });
      else if (solution || (heading && SOLUTION_ALONE.test(text))) found.push({ kind: "s", number: solution ? Number(solution[1]) : null, page, y });
      else if (heading && SOLUTION_TITLED.test(text)) found.push({ kind: "titled", number: Number(text.match(SOLUTION_TITLED)[1]), page, y });
      else if (question) found.push({ kind: "q", number: Number(question[1]), page, y });
      else if (plain && x < margin + 12) found.push({ kind: "plain", number: Number(plain[1]), page, y });
    }
  });
  return found;
}

/** The numbers that really count: named ones that rise, or plain ones that go 1, 2, 3 ... */
function run(candidates, named) {
  const chosen = candidates.filter((c) => c.kind === named && c.number), rising = [];
  for (const c of chosen) if (!rising.length || c.number > rising[rising.length - 1].number) rising.push(c);
  if (rising.length > 1) return rising;
  const plain = candidates.filter((c) => c.kind === "plain");
  let best = [];
  // Numbers also occur in lists and tables, so only an unbroken row is trusted
  for (const first of [...plain.filter((p) => p.number === 1), ...plain.slice(0, 1)]) {
    const row = [first];
    for (const next of plain.slice(plain.indexOf(first) + 1)) if (next.number === row[row.length - 1].number + 1) row.push(next);
    if (row.length > best.length) best = row;
  }
  return best.length > 1 ? best : rising;
}

const inOrder = (list) => list.reduce((row, next) => (next.number === (row.length ? row[row.length - 1].number + 1 : 1) ? [...row, next] : row), []);

function areas(pages, start, end) {
  const result = [], last = end?.page ?? pages.length - 1;
  for (let page = start.page; page <= last; page++) {
    const { w, h } = pages[page], top = page === start.page ? start.y - 5 : h * EDGE, bottom = Math.min(end && page === last ? end.y - 5 : Infinity, h * (1 - EDGE));
    if (bottom - top > 12) result.push({ page, x: 0, y: Math.max(0, top), w, h: bottom - top });
  }
  return result;
}

const until = (pages, starts, stops) => starts.map((start) => {
  const end = [...starts, ...stops].filter((s) => before(start, s)).reduce((first, s) => (!first || before(s, first) ? s : first), null);
  return { name: String(start.name ?? start.number), areas: areas(pages, start, end) };
});

/** Where questions end for good: at a heading "Solutions", or where the numbers start again. */
function split(all) {
  const heading = all.find((s) => s.kind === "all" && all.some((q) => q.kind !== "all" && before(q, s)));
  const starts = run(heading ? all.filter((s) => before(s, heading)) : all, "q"), last = starts[starts.length - 1];
  const again = last && all.find((s) => s.kind === starts[0].kind && s.number === starts[0].number && before(last, s));
  return { starts, end: heading || again || null };
}

export function findQuestions(pages) {
  const all = signs(pages), { starts, end } = split(all);
  return until(pages, starts, [...all.filter((s) => s.kind === "s"), ...(end ? [end] : [])]);
}

/** `same`: the solutions are in the same PDF as the questions. */
export function findSolutions(pages, same = false) {
  const all = signs(pages);
  if (!same) {
    const named = run(all, "s"), titled = inOrder(all.filter((s) => s.kind === "titled" || (s.kind === "s" && s.number)));
    if (titled.length > 2 && titled.length > named.filter((s) => s.kind === "s").length) return until(pages, titled, []);
    return until(pages, named.length > 1 && named[0].kind === "s" ? named : run(all, "q"), []);
  }
  const { starts, end } = split(all), between = all.filter((s) => s.kind === "s" && starts.length && before(starts[0], s) && (!end || before(s, end)));
  if (between.length) {
    // Question 1, its solution, question 2, its solution ...
    const mine = between.map((s) => ({ ...s, name: s.number ?? starts.filter((q) => before(q, s)).pop().number }));
    return until(pages, mine.filter((s, i) => mine.findIndex((o) => o.name === s.name) === i), [...starts, ...(end ? [end] : [])]);
  }
  if (!end) return [];
  const rest = all.filter((s) => !before(s, end)), named = run(rest, "s");
  return until(pages, named.length > 1 && named[0].kind === "s" ? named : run(rest, "q"), []);
}
