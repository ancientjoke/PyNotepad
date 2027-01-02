// The catalogue: courses, topics, things to try out, practice, and course material.
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { strToU8, zipSync } from "fflate";
import { launch } from "../helpers.mjs";

const open = async (options) => { const t = await launch(options); await t.click("New Whiteboard"); await t.wait(300); await t.click("Catalogue"); await t.wait(300); return t; };
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
const course = (t, name) => t.page.locator(".cat-courses button", { hasText: name }).click();
const topic = (t, name) => t.page.locator(".cat-side button", { hasText: name }).first().click();
const tab = (t, name) => t.page.locator(".cat-tabs button", { hasText: name }).click();
const pdf = async (pages) => { const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica); for (const text of pages) doc.addPage([595, 842]).drawText(text, { x: 50, y: 760, size: 14, font, maxWidth: 480, lineHeight: 20 }); return Buffer.from(await doc.save()); };
const upload = async (t, files) => { const [chooser] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.locator(".material").getByRole("button", { name: "Upload Files" }).click()]); await chooser.setFiles(files); };
const rows = (t) => t.page.locator(".material-row b").allTextContents();

export async function every_course_is_a_catalogue_of_its_own() {
  const t = await open();
  assert.deepEqual(await t.page.locator(".cat-courses button").allTextContents(), ["CSSE2010", "CSSE2310", "ELEC2300", "ELEC2400", "MATH1052", "All Figures", ""]);
  for (const [name, first, count] of [["CSSE2010", "Numbers and codes", 10], ["CSSE2310", "Shell, commands, scripts", 12], ["ELEC2300", "Electric field and potential", 12], ["ELEC2400", "Circuit analysis", 10], ["MATH1052", "First-order ODEs", 9]]) {
    await course(t, name);
    const coding = { CSSE2010: "AVR Coding", CSSE2310: "C Coding" }[name]; if (coding) await t.page.waitForSelector(`.cat-side button:has-text("${coding}")`);
    const all = await t.page.locator(".cat-side button").allTextContents(), list = all.filter((n) => n !== coding);
    assert.equal(all.indexOf(coding), coding ? 1 : -1, "the coding concepts stand right below the whole course");
    assert.deepEqual([list[0], list[1], list.filter((n) => !/^(Week|The C Prog)/.test(n)).length], ["Whole course", first, count + 1]);
    await topic(t, first);
    assert.equal(await t.page.locator(".lesson h2").textContent(), first);
    assert.ok(await t.page.locator(".lesson li").count() > 5, "steps and mistakes");
  }
  // An own course has only its material; one of the app can be hidden and shown again
  await t.click("Courses"); await t.page.locator(".popover button", { hasText: "Add a Course" }).click();
  await t.page.locator(".dialog input").fill("PHYS1002"); await t.page.keyboard.press("Enter"); await t.wait(200);
  assert.ok(await t.page.getByRole("button", { name: "Upload Files" }).isVisible());
  assert.ok(await t.page.locator(".cat-tabs").isHidden());
  await t.click("Courses"); await t.page.locator(".popover button", { hasText: "Remove PHYS1002" }).click(); await t.wait(150);
  await course(t, "CSSE2010"); await t.click("Courses"); await t.page.locator(".popover button", { hasText: "Hide CSSE2010" }).click(); await t.wait(150);
  assert.equal((await t.page.locator(".cat-courses button").allTextContents())[0], "CSSE2310");
  await t.click("Courses"); await t.page.locator(".popover button", { hasText: "Show CSSE2010" }).click(); await t.wait(150);
  assert.equal(await t.page.locator(".cat-courses .on").textContent(), "CSSE2010");
  await done(t);
}

export async function a_topic_with_steps_and_a_sheet() {
  const t = await open();
  await course(t, "ELEC2400"); await topic(t, "Bipolar");
  assert.ok(await t.page.locator(".lesson li sub").count() > 4, "names such as V_BB have small letters");
  const steps = () => t.page.locator(".lesson .stepwise .answer > *").count();
  assert.equal(await steps(), 0, "one thinks first");
  await t.click("First Step"); const one = await steps();
  await t.click("Next Step"); const two = await steps();
  await t.click("Show All"); assert.ok(one > 0 && two > one && (await steps()) > two);
  await t.click("With Working"); await t.wait(700);
  const { items } = await t.state();
  assert.ok(items.filter((i) => i.tex).length === 6 && items.some((i) => i.t === "text" && i.b && i.text === "Bipolar transistors: Example 1"), "formulas and texts on the page");
  // Nothing lies on top of something else
  const sorted = items.filter((i) => i.h > 0).sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].y >= sorted[i - 1].y + sorted[i - 1].h - 1, `${sorted[i - 1].text || sorted[i - 1].tex} over ${sorted[i].text || sorted[i].tex}`);
  await done(t);
}

export async function pictures_follow_the_sliders() {
  const t = await open();
  await course(t, "MATH1052"); await t.page.locator(".way", { hasText: "Surface, contours" }).click(); await t.wait(300);
  const says = () => t.page.locator(".explorer-result").innerText();
  assert.match(await says(), /f\(1, 0\.5\) = 0\.75, \u2207f = \u27e82, \u22121\u27e9/);
  await t.page.locator(".explorer-text input").fill("x^2 + y^2"); await t.wait(150);
  assert.match(await says(), /= 1\.25/);
  await t.page.locator(".explorer-text input").fill("x^2 + "); await t.wait(150);
  assert.match(await says(), /not complete/);
  await t.page.locator(".explorer-text input").fill("4 - x^2 - 2y^2"); await t.wait(150);
  // A tap into the contours moves the point, dragging the surface turns it
  await t.page.locator(".cat-main").evaluate((e) => { e.scrollTop = 0; });
  const box = await t.page.locator(".explorer").boundingBox(), picture = () => t.page.locator(".explorer").evaluate((c) => c.toDataURL().length);
  const before = await says(); await t.page.mouse.click(box.x + box.width * 0.72, box.y + 110); await t.wait(150);
  assert.notEqual(await says(), before);
  const flat = await picture(), told = await says(); await t.page.mouse.move(box.x + 120, box.y + 150); await t.page.mouse.down(); await t.page.mouse.move(box.x + 200, box.y + 130, { steps: 4 }); await t.page.mouse.up(); await t.wait(150);
  assert.notEqual(await picture(), flat); assert.equal(await says(), told, "turning does not move the point");
  await t.page.locator(".explore").getByRole("button", { name: "Put on the Page" }).click(); await t.wait(300);
  const [item, ...more] = (await t.state()).items;
  assert.ok(item.own.parts.length > 4 && !more.length, "one thing with all its colors");
  await t.click("Close Catalogue"); await t.wait(400);
  const o = await t.at(item.x, item.y), z = (await t.state()).view.scale, shot = await t.page.evaluate(([x, y, w, high]) => { const c = npp.workspace.editor.base, k = npp.workspace.editor.ratio, d = c.getContext("2d").getImageData(x * k, y * k, w * k, high * k).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; if (b > r + 60) seen.add("blue"); if (r > b + 60 && g > b + 20) seen.add("orange"); if (g > r + 40 && g > b + 30) seen.add("green"); } return [...seen].sort(); }, [o[0], o[1], item.w * z, item.h * z]).catch((e) => String(e));
  assert.deepEqual(shot, ["blue", "green", "orange"]);
  await done(t);
}

export async function practice_with_hints_and_cards() {
  const t = await open();
  await course(t, "ELEC2300"); await topic(t, "Transformers"); await tab(t, "Practise");
  await t.page.locator(".way", { hasText: "Exercises" }).click(); await t.wait(400);
  const steps = () => t.page.locator(".practice-body .answer > *").count();
  await t.click("Hint"); const one = await steps(); assert.ok(one > 0);
  if (await t.page.getByRole("button", { name: "Another Hint" }).count()) { await t.click("Another Hint"); assert.ok(await steps() > one); }
  await t.click("Show Working"); await t.wait(200);
  assert.equal(await t.page.locator(".stepwise").count(), 0); assert.ok(await steps() > one);
  await t.click("Back to the Choice"); await t.page.locator(".way", { hasText: "Cards" }).click(); await t.wait(200);
  await t.click("Show Answer"); await t.click("Knew It"); await t.click("Show Answer"); await t.click("Again");
  await t.click("Back to the Choice"); assert.match(await t.page.locator(".practice .info").first().textContent(), /^1 of \d+ cards known, 1 to repeat today/);
  await tab(t, "Learn"); assert.match(await t.page.locator(".lesson-state").textContent(), /^1 of/);
  await done(t);
}

export async function a_ready_circuit_is_tried_out() {
  const t = await open();
  await course(t, "CSSE2010"); await topic(t, "Counters"); await tab(t, "Figures");
  await t.page.locator(".figure.ready button[aria-label='About 2-bit counter']").click(); await t.click("Put and Try It"); await t.wait(700);
  assert.equal(await t.page.locator(".catalogue").count(), 0);
  assert.ok(await t.page.locator(".probe.in").count() > 0 && (await t.state()).items.length > 6, `${await t.page.locator(".probe").count()} ${(await t.state()).items.length}`);
  await done(t);
}

export async function a_formula_in_latex() {
  const t = await open();
  await t.click("Close Catalogue"); await t.click("Insert"); await t.page.locator(".popover button", { hasText: "Formula (LaTeX)" }).click();
  await t.page.locator(".tex-input").fill("\\frac{a}{"); await t.wait(400);
  assert.ok((await t.page.locator(".tex-edit .calc-hint").textContent()).length > 5, "it tells what is wrong");
  await t.page.locator(".tex-input").fill("\\frac{a}{b}"); await t.wait(300); await t.page.locator(".dialog").getByRole("button", { name: "Put on the Page" }).click(); await t.wait(300);
  const [item] = (await t.state()).items;
  assert.equal(item.tex, "\\frac{a}{b}"); assert.ok(item.own.d.length > 100);
  await done(t);
}

const PAGES = ["Transformers. The turns ratio relates the primary and secondary voltage of an ideal transformer.", "Open circuit test and short circuit test of a transformer: core losses and copper losses, efficiency and regulation.", "Three-phase systems. Line voltage and phase voltage in star and delta connection of a balanced load.", "The zebra crossing is a page about nothing in this course."];
export async function material_is_uploaded_sorted_and_found() {
  const t = await open();
  await course(t, "ELEC2300"); await tab(t, "Material");
  await t.page.waitForSelector(".material");
  assert.ok(await t.page.locator(".material .info").count() === 2 && !(await rows(t)).length);
  const lecture = await pdf(PAGES), zip = zipSync({ "Week 3/Tutorial 3.pdf": new Uint8Array(await pdf(["Kirchhoff's voltage law, nodal analysis and the Thevenin equivalent of a circuit."])), "__MACOSX/x.pdf": strToU8("no"), "Final exam 2022.pdf": new Uint8Array(await pdf(["Question 1. A DC motor has an armature resistance and a back EMF.", "Question 2. Induced voltage"])), "notes.docx": strToU8("x"), "readme.txt": strToU8("Slip of an induction motor\nsynchronous speed") });
  await upload(t, [{ name: "Lecture 9.pdf", mimeType: "application/pdf", buffer: lecture }, { name: "all.zip", mimeType: "application/zip", buffer: Buffer.from(zip) }]);
  await t.page.waitForSelector(".material-row"); await t.wait(200);
  assert.match(await t.page.locator(".toast").textContent(), /^4 files added to ELEC2300\. Not read: notes\.docx\. Save Word and PowerPoint files as PDF first\.$/);
  assert.deepEqual(await t.page.locator(".material h3").allTextContents(), ["Lectures", "Tutorials and practicals", "Past exams", "Notes and other"]);
  assert.deepEqual(await rows(t), ["Lecture 9", "Tutorial 3", "Final exam 2022", "readme.txt"]);
  // The same file is not taken twice
  await upload(t, [{ name: "Lecture 9.pdf", mimeType: "application/pdf", buffer: lecture }]); await t.wait(400);
  assert.equal(await t.page.locator(".toast").textContent(), "Nothing was added. 1 was there already."); assert.equal((await rows(t)).length, 4);
  // By topic, page by page
  await topic(t, "Transformers"); await t.page.waitForSelector(".material h3");
  assert.deepEqual([await rows(t), await t.page.locator(".material .page-runs button").allTextContents()], [["Lecture 9"], ["p. 1\u20132"]]);
  await topic(t, "Three phases"); await t.wait(200); assert.deepEqual(await t.page.locator(".material .page-runs button").allTextContents(), ["p. 3"]);
  // The lesson knows it, too
  await topic(t, "Transformers"); await tab(t, "Learn"); await t.page.waitForSelector(".lesson .page-runs");
  assert.deepEqual(await t.page.locator(".lesson .page-runs button").allTextContents(), ["Lecture 9, p. 1\u20132"]);
  // Every word is found, and leads to its page beside the note
  await t.page.locator(".cat-top input").fill("zebra crossing"); await t.page.waitForSelector(".hit");
  assert.equal(await t.page.locator(".hit mark").textContent(), "zebra crossing");
  await t.page.locator(".hit").click(); await t.wait(700);
  assert.deepEqual(await t.page.evaluate(() => { const side = npp.workspace.panes.find((p) => p.side).editor; return [side.doc.meta.title, side.currentPage, npp.workspace.main.editor.doc.isBoard, npp.workspace.panes.length]; }), ["Lecture 9", 3, true, 2]);
  assert.equal(await t.page.locator(".catalogue").count(), 0);
  // It is a normal document in the collection of the course
  await t.click("Back"); await t.wait(400);
  assert.ok((await t.page.evaluate(() => npp.library.folders)).includes("ELEC2300"));
  await done(t);
}

export async function material_can_be_moved_renamed_and_taken_apart() {
  const t = await open();
  await course(t, "ELEC2400"); await tab(t, "Material");
  await upload(t, [{ name: "Diodes.pdf", mimeType: "application/pdf", buffer: await pdf(["A diode rectifier with a smoothing capacitor and its ripple voltage", "Zener diode regulator"]) }]);
  await t.page.waitForSelector(".material-row"); await t.wait(200);
  const more = async (name) => { await t.page.getByRole("button", { name: /^More for/ }).click(); await t.page.locator(".popover button", { hasText: name }).first().click(); await t.wait(250); };
  await more("Move to Past exams"); assert.deepEqual(await t.page.locator(".material h3").allTextContents(), ["Past exams"]);
  await more("Topic..."); await t.page.locator(".popover button", { hasText: "Operational amplifiers" }).click(); await t.wait(250);
  assert.match(await t.page.locator(".material-row small").textContent(), /2 pages, Operational amplifiers/);
  await more("Rename..."); await t.page.locator(".dialog input").fill("Rectifiers"); await t.page.keyboard.press("Enter"); await t.wait(250); assert.deepEqual(await rows(t), ["Rectifiers"]);
  await more("Take Pages or Snippets"); await t.wait(500); assert.ok(await t.page.locator(".dialog, .picker, .pieces").count() > 0); await t.page.locator(".picker").getByRole("button", { name: "Cancel" }).first().click(); await t.wait(200);
  await more("Take Out of the Course"); assert.deepEqual(await rows(t), []);
  assert.equal(await t.page.evaluate(async () => { const d = await new Promise((r) => { const q = indexedDB.open("notepadppp"); q.onsuccess = () => { q.result.transaction("docs").objectStore("docs").getAll().onsuccess = (e) => r(e.target.result); }; }); return d.filter((x) => x.title === "Rectifiers" && !x.deleted && !x.course && !x.folder).length; }), 1, "the file itself stays");
  await done(t);
}

export async function a_shared_pdf_goes_to_a_course() {
  const file = (await pdf(["Kirchhoff's laws, node voltages and the Thevenin equivalent"])).toString("base64");
  const t = await launch({ shell: `window.shared = [{ url: URL.createObjectURL(new Blob([Uint8Array.from(atob("${file}"), (c) => c.charCodeAt(0))])), name: "Circuits.pdf", type: "application/pdf" }]; window.NppShell = { canRecognize: () => false, languages: () => "[]", setPen() {}, penStyle() {}, penDone() {}, takeIncoming: () => { const all = JSON.stringify(window.shared); window.shared = []; return all; } };` });
  await t.page.waitForSelector(".dialog", { timeout: 6000 }); await t.page.locator(".dialog").getByRole("button", { name: "Add to a Course" }).click();
  await t.page.locator(".dialog .entry", { hasText: "ELEC2300" }).click(); await t.page.waitForSelector(".toast:has-text('1 file added to ELEC2300')");
  const [doc] = await t.page.evaluate(() => npp.library.docs.map(({ title, course, folder, topic }) => ({ title, course, folder, topic })));
  assert.deepEqual(doc, { title: "Circuits", course: "ELEC2300", folder: "ELEC2300", topic: 6 });
  await t.close();
}

/** Nothing lies on top of something else. */
const apart = (items) => { for (const [i, a] of items.entries()) for (const b of items.slice(i + 1)) assert.ok(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1 || a.p !== b.p, `${a.text || a.tex || "picture"} over ${b.text || b.tex || "picture"}`); };

export async function notes_in_depth_with_pictures() {
  const t = await open();
  await course(t, "ELEC2400"); await topic(t, "Bipolar"); await t.wait(200);
  const names = await t.page.locator(".lesson-nav button").allTextContents(), heads = await t.page.locator(".lesson h3").allTextContents();
  assert.ok(names.length >= 10 && heads.some((n) => n.startsWith("6. ")) && heads.includes("Where it is used"), heads.join());
  assert.ok(await t.page.locator(".lesson .example").count() >= 3 && await t.page.locator(".lesson table.notes").count() >= 1 && await t.page.locator(".lesson-figure canvas").count() >= 6);
  assert.ok(await t.page.locator(".lesson p .tex").count() > 5, "formulas inside of sentences");
  // A part is one tap away, and stays in view below the bar
  await t.page.locator(".lesson-nav button", { hasText: "Three stages compared" }).click(); await t.wait(700);
  const top = () => t.page.locator(".lesson h3", { hasText: "Three stages compared" }).evaluate((e) => e.getBoundingClientRect().top - e.closest(".cat-main").getBoundingClientRect().top);
  const at = await top(); assert.ok(at >= 0 && at < 120, `${at}`);
  // A picture tells more, and the way back leads to the same place
  await t.page.locator(".lesson-figure[aria-label='About The three basic stages']").click(); await t.wait(250);
  assert.match(await t.page.locator(".note").textContent(), /common one/);
  await t.click("Back to the Catalogue"); await t.wait(250); assert.ok(Math.abs((await top()) - at) < 60, `${await top()}`);
  // As large as the screen, and back
  const size = () => t.page.locator(".window").evaluate((e) => e.offsetWidth), small = await size();
  await t.click("Read Large"); await t.wait(250); const large = await size(); await t.click("Read Large"); await t.wait(250);
  assert.ok(large > 1200 && small < 900 && Math.abs((await size()) - small) < 2, `${small} ${large}`);
  // One part on the page: text, table, formulas and the picture with its colors
  await t.page.locator(".lesson .cat-heading", { hasText: "From DC to the signal" }).getByRole("button", { name: "On the Page" }).click(); await t.wait(700);
  const { items } = await t.state();
  assert.ok(items.some((i) => i.own?.parts.length > 5 && i.own.t.length > 3) && items.every((i) => !i.fig?.startsWith("i")), "the page does not need the catalogue");
  apart(items);
  await done(t);
}

export async function long_notes_go_on_in_columns_and_on_pages() {
  const t = await open();
  await course(t, "CSSE2310"); await topic(t, "Threads"); await t.page.getByRole("button", { name: "Whole Topic on the Page" }).click(); await t.wait(1200);
  const { items } = await t.state(), columns = new Set(items.filter((i) => i.b && i.size < 18).map((i) => Math.round(i.x / 100)));
  assert.ok(columns.size >= 3, "columns beside each other"); apart(items);
  assert.ok(Math.max(...items.map((i) => i.y + i.h)) - Math.min(...items.map((i) => i.y)) < 1900);
  await t.click("Close Catalogue"); await t.click("Back"); await t.wait(300);
  // In a notebook they fill new pages, and one step takes all of them back
  await t.click("New"); await t.page.locator(".popover button, .dialog button", { hasText: /^Notebook/ }).first().click(); await t.wait(400); await t.click("Catalogue"); await t.wait(400);
  await t.page.getByRole("button", { name: "Whole Topic on the Page" }).click(); await t.wait(1200);
  const notes = await t.state();
  assert.ok(notes.pages.length >= 4 && notes.undo === 1, `${notes.pages.length} ${notes.undo}`);
  for (const page of notes.pages) { const on = notes.items.filter((i) => i.p === page.id); assert.ok(on.length && on.every((i) => i.x >= 30 && i.x + i.w <= page.w - 20 && i.y >= 30 && i.y + i.h <= page.h - 20), "inside of the page"); const last = on.reduce((a, b) => (b.y + b.h > a.y + a.h ? b : a)); assert.ok(!(last.b && last.size < 18), "no heading at the end of a page"); }
  apart(notes.items);
  await done(t);
}

const guidePack = async () => {
  const lecture = (from, texts) => ({ book: texts.map((s, i) => (s === null ? null : from + i - texts.slice(0, i).filter((x) => x === null).length)), texts: texts.map((s) => s || "a page written by hand"), pages: texts.length });
  const files = [
    { id: "L1", file: "l1.pdf", title: "Lecture 1", date: "Mon", weeks: [1], part: "lecture", topic: 0, bytes: 1, ...lecture(11, ["Slope fields", null, "Equilibrium solutions", "The unicorn equation"]) },
    { id: "L2", file: "l2.pdf", title: "Lecture 2", date: "Mon", weeks: [2], part: "lecture", topic: 1, bytes: 2, ...lecture(14, ["Second order equations", "Damped springs"]) },
    { id: "PS1", file: "ps1.pdf", title: "Problem Sheet 1", weeks: [2], part: "tutorial", topic: 0, group: "Problem Sheet 1", role: "questions", pages: 1, bytes: 3, texts: ["Find the equilibrium solutions"] },
    { id: "G0", file: "g0.pdf", title: "Every Concept", weeks: [], part: "notes", topic: null, pages: 2, bytes: 4, texts: ["Slope fields", "Springs"] },
  ];
  const drawing = { w: 100, h: 60, d: "M0 0", parts: [[null, 1, "M0 0L100 60"], ["#d62828", 0.9, "M0 60L100 0"]], t: [], flat: true, line: true };
  const lines = { a: ["A slope field shows $y' = f(t, y)$, see p. 13 and **p. 99**.", { box: "example", title: "Example (p. 11): $y'=y$", lines: ["__Try__ it.", { tex: "y = Ce^t" }] }, { own: drawing }, { head: "More" }, { table: [["a", "b"], ["$x$", "2"]] }], b: ["Characteristic equation"], q: [{ box: "question", title: "Question", lines: ["Solve $y'=0$."] }, { box: "answer", lines: ["$y = C$, a kangaroo."] }] };
  const index = {
    course: "MATH1052", weeks: [{ n: 1, name: "First-order equations", dates: "Nov", about: "Slopes." }, { n: 2, name: "Second-order equations", dates: "", about: "Springs." }], files,
    book: [{ n: "1.1", name: "Slope fields", topic: 0, week: 1, entries: [{ page: 11, text: "What it is", file: "L1", at: 0 }, { page: 13, text: "$y'=y$", file: "L1", at: 3 }] }, { n: "1.2", name: "Springs", topic: 1, week: 2, entries: [{ page: 14, text: "Linear", file: "L2", at: 0 }] }],
    chapters: [{ id: "a", title: "Slope fields of $y'$", guide: "G0", page: 0, week: 1, topic: 0 }, { id: "b", title: "Springs", guide: "G0", page: 1, week: 2, topic: 1 }, { id: "q", title: "A constant", q: 1, sheet: "Problem Sheet 1", guide: "G0", page: 1, week: 2, topic: 0 }],
  };
  return { "index.json": JSON.stringify({ courses: ["MATH1052"] }), "MATH1052/index.json": JSON.stringify(index), "MATH1052/guides.json": JSON.stringify(lines), ...Object.fromEntries(await Promise.all(files.map(async (f) => [`MATH1052/${f.file}`, await pdf(f.texts)]))) };
};
const beside = (t) => t.page.evaluate(() => { const side = npp.workspace.panes.find((p) => p.side)?.editor; return side && [side.doc.meta.title, side.currentPage]; });

export async function a_course_by_week() {
  const t = await open({ material: await guidePack() });
  await course(t, "MATH1052"); await t.page.waitForSelector(".cat-side button:has-text('Week 1')");
  assert.deepEqual((await t.page.locator(".cat-side button").allTextContents()).slice(-4), ["Week 1", "Week 2", "Week 3", "Workbook"]);
  await topic(t, "Week 2"); await t.wait(200);
  assert.deepEqual(await t.page.locator(".lesson h3").allTextContents(), ["Lectures", "Explained in depth", "Applied classes and problem sheets", "Explanations from your study guides", "Topics of the catalogue"]);
  const ofGuides = () => t.page.locator(".class-group .chapter-row, .guide-part .chapter-row");
  assert.deepEqual(await ofGuides().allTextContents(), ["Q1A constant", "Springs"]);
  // A question with its working, and back to the week
  await ofGuides().first().click(); await t.wait(250);
  assert.match(await t.page.locator(".lesson h2").textContent(), /^Q1\. A constant/); assert.match(await t.page.locator(".box.answer").textContent(), /kangaroo/);
  await t.click("Back to the List"); await t.wait(200); assert.equal(await t.page.locator(".lesson h2").textContent(), "Week 2: Second-order equations");
  // A chapter: formulas, a drawing, and page numbers that lead to the workbook (only those that exist)
  await topic(t, "Week 1"); await t.wait(200); await ofGuides().first().click(); await t.wait(250);
  assert.deepEqual(await t.page.locator(".page-link").allTextContents(), ["p. 13", "p. 11"]);
  assert.ok(await t.page.locator(".notes-page canvas.big").count() === 1 && await t.page.locator(".notes-page i").count() === 1 && await t.page.locator(".notes-page .tex").count() >= 4);
  await t.page.locator(".lesson > .detail-actions").getByRole("button", { name: "On the Page" }).click(); await t.wait(500);
  const { items } = await t.state(); apart(items);
  assert.ok(!items.some((i) => /\$/.test(i.text || "")), "no formula stays as LaTeX, not even in the title");
  assert.ok(items.some((i) => i.tex === "y = Ce^t") && items.some((i) => i.own?.parts?.some(([c]) => c === "#d62828")));
  await t.page.locator(".page-link").first().click(); await t.page.waitForFunction(() => npp.workspace.panes.length === 2); await t.wait(500);
  assert.deepEqual(await beside(t), ["Lecture 1", 3]);
  // The workbook: any page by its number; a lecture that was opened is not taken over twice
  await t.click("Catalogue"); await t.wait(300); await topic(t, "Workbook"); await t.wait(200);
  await t.page.getByRole("spinbutton", { name: "Page of the Workbook" }).fill("12"); await t.click("Go"); await t.wait(700);
  assert.deepEqual(await beside(t), ["Lecture 1", 2]);
  const docs = await t.page.evaluate(async () => { const d = await new Promise((r) => { const q = indexedDB.open("notepadppp"); q.onsuccess = () => { q.result.transaction("docs").objectStore("docs").getAll().onsuccess = (e) => r(e.target.result); }; }); return d.filter((x) => x.pack).map((x) => [x.title, x.pack, x.course, x.part]); });
  assert.deepEqual(docs, [["Lecture 1", "MATH1052 L1", "MATH1052", "lecture"]]);
  // The explained chapters lead to the workbook as well
  await t.click("Catalogue"); await t.wait(300); await topic(t, "Week 1"); await t.wait(200); await t.page.locator(".deep .chapter-row").first().click(); await t.wait(300); await t.page.locator(".views button", { hasText: "In Detail" }).click(); await t.wait(300);
  assert.ok((await t.page.locator(".page-link").allTextContents()).includes("p. 13") && await t.page.getByRole("button", { name: "Open the Workbook" }).isVisible());
  await done(t);
}

export async function material_of_the_app_is_found_like_uploads() {
  const t = await open({ material: await guidePack() });
  await course(t, "MATH1052"); await tab(t, "Material"); await t.page.waitForSelector(".material-row");
  assert.deepEqual(await rows(t), ["Lecture 1", "Lecture 2", "Problem Sheet 1", "Every Concept"]);
  // In what was never opened, and in the guides
  await t.page.locator(".cat-top input").fill("unicorn"); await t.page.waitForSelector(".hit");
  assert.deepEqual(await t.page.locator(".hit b").allTextContents(), ["Lecture 1, p. 4"]);
  await t.page.locator(".cat-top input").fill("kangaroo"); await t.page.waitForSelector(".cat-main .chapter-row");
  assert.match(await t.page.locator(".cat-main .chapter-row").textContent(), /A constant Problem Sheet 1/);
  await t.page.locator(".cat-main .chapter-row").click(); await t.wait(250); assert.match(await t.page.locator(".lesson h2").textContent(), /A constant/);
  // An upload that names its week makes that week
  await tab(t, "Material"); await t.page.waitForSelector(".material-row");
  await upload(t, [{ name: "Week 5 slides.pdf", mimeType: "application/pdf", buffer: await pdf(["Gradient and directional derivative of a function of two variables"]) }]);
  await t.page.waitForSelector(".cat-side button:has-text('Week 5')");
  await tab(t, "Learn"); await topic(t, "Week 5"); await t.wait(200);
  assert.deepEqual([await t.page.locator(".lesson h2").textContent(), await t.page.locator(".chapter-row").allTextContents()], ["Week 5", ["Week 5 slides"]]);
  await tab(t, "Material"); await t.page.waitForSelector(".material-row"); assert.deepEqual(await rows(t), ["Week 5 slides"]);
  // Something of the pack for a new exam or its pages: it is taken over first
  await topic(t, "Whole course"); await t.page.waitForSelector(".material-row >> nth=3");
  await t.page.getByRole("button", { name: "More for Problem Sheet 1" }).click(); await t.page.locator(".popover button", { hasText: "Open Alone" }).click(); await t.page.waitForFunction(() => npp.workspace.editor?.doc?.meta.title === "Problem Sheet 1");
  await done(t);
}

export async function math1052_explained_in_depth() {
  const t = await open();
  await course(t, "MATH1052"); await t.page.waitForSelector(".deep");
  assert.equal(await t.page.locator(".deep .chapter-row").count(), 39); assert.deepEqual(await t.page.locator(".deep h4").allTextContents(), ["Ordinary differential equations", "Functions of several variables", "Derivatives in several variables", "Curves and fields", "The exam", "Questions by topic, each solved in two views"]);
  await topic(t, "First-order ODEs"); await t.page.waitForSelector(".deep"); assert.equal(await t.page.locator(".deep .chapter-row").count(), 7);
  await t.page.locator(".deep .chapter-row", { hasText: "Euler" }).click(); await t.wait(400); assert.equal(await t.page.locator(".in-text").count(), 1, "the moving picture is in the short version too"); await t.page.locator(".views button", { hasText: "In Detail" }).click(); await t.wait(400);
  assert.match(await t.page.locator(".lesson h2").textContent(), /^3\. Euler\u2019s method/); assert.match(await t.page.locator(".lesson .info").first().textContent(), /Workbook 1\.3 \u00b7 pages 30\u201334 \u00b7 Week 1/);
  assert.ok(await t.page.locator(".lesson-nav button").count() >= 4 && await t.page.locator(".box.question").count() >= 2 && await t.page.locator(".lesson .tex").count() > 40);
  assert.ok(!/\$|\*\*|\\[a-z]/.test(await t.page.locator(".notes-page").evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll(".tex").forEach((x) => x.remove()); return c.textContent; })), "no signs are left over");
  assert.equal(await t.page.getByRole("button", { name: "Open the Workbook" }).count(), 0, "without the lectures there is nothing to open");
  // The picture in the text can be moved
  await t.page.locator(".in-text").scrollIntoViewIfNeeded(); await t.wait(200);
  const says = () => t.page.locator(".in-text .explorer-result").innerText(), before = await says();
  await t.page.locator(".in-text .explorer-slider input").first().evaluate((e) => { e.value = Number(e.min) + 0.8 * (e.max - e.min); e.dispatchEvent(new Event("input", { bubbles: true })); }); await t.wait(200); assert.notEqual(await says(), before);
  // One question for the page
  await t.page.locator(".box.question").first().getByRole("button", { name: "On the Page" }).click(); await t.wait(900);
  const { items } = await t.state(); apart(items); assert.ok(items.length >= 6 && !items.some((i) => /\$|\*\*/.test(i.text || "")), JSON.stringify(items.map((i) => i.text || i.tex || i.t)));
  // What was read gets a tick, and the next chapter follows
  await t.click("Mark as Read"); await t.page.getByRole("button", { name: "Next Chapter" }).click(); await t.wait(300);
  assert.match(await t.page.locator(".lesson h2").textContent(), /^4\. Separable/);
  await t.click("Back to the List"); await t.wait(200); assert.equal(await t.page.locator(".deep .info").first().textContent(), "1 of 7 read"); assert.equal(await t.page.locator(".deep .tick").count(), 1);
  // Every word is found
  await t.page.locator(".cat-top input").fill("halibut"); await t.page.waitForSelector(".cat-main .chapter-row"); assert.match(await t.page.locator(".cat-main .chapter-row").first().textContent(), /Turning the world into equations/);
  await done(t);
}

export async function math1052_questions_with_full_solutions() {
  const t = await open();
  await course(t, "MATH1052"); await topic(t, "Limits"); await t.page.waitForSelector(".solved");
  // Below the chosen questions, which have two views: all the others
  const others = t.page.locator(".solved", { hasText: "More questions with full solutions" }).locator(".chapter-row"), rows = await others.allTextContents();
  assert.ok(rows.length >= 6 && /^Summer 2025Question 3.*10 marks$/.test(rows[0]) && /^Semester 1 2026Question 2.*12 marks$/.test(rows[1]) && rows.some((r) => r.startsWith("Chapter 14")), rows.join("\n"));
  // A question of a past paper: the solution comes with a tap, with a remark beside it and a picture
  await others.nth(1).click(); await t.wait(900);
  assert.match(await t.page.locator(".lesson h2").textContent(), /^28\. Past paper: Semester 1 2026/); assert.equal(await t.page.locator(".box.task").count(), 8);
  const q = t.page.locator(".box.task").nth(1), top = () => q.evaluate((e) => e.getBoundingClientRect().top - e.closest(".cat-main").getBoundingClientRect().top);
  assert.ok(await top() >= 0 && await top() < 160, `${await top()}`);
  assert.equal(await q.locator(".work").isVisible(), false); await q.getByRole("button", { name: "Full Solution" }).click(); await t.wait(500);
  assert.ok(await q.locator(".work .tex").count() > 25 && await q.locator(".work .box.mind").count() === 1 && await q.locator(".work .lesson-figure").count() === 1);
  assert.ok(!/\$|\*\*|\\[a-z]/.test(await q.evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll(".tex").forEach((x) => x.remove()); return c.textContent; })), "no signs are left over");
  // To the chapter that explains it, and back to the same place
  const before = await top();
  await q.getByRole("button", { name: /^Chapter 14: Limits/ }).first().click(); await t.wait(400); assert.match(await t.page.locator(".lesson h2").textContent(), /^14\. Limits/);
  await t.click("Back to Chapter 28"); await t.wait(400); assert.match(await t.page.locator(".lesson h2").textContent(), /^28\./); assert.ok(Math.abs(await top() - before) < 900);
  // The question alone for the page, to solve it by hand, and with everything
  await q.getByRole("button", { name: "Solve on the Page" }).click(); await t.wait(700);
  const alone = (await t.state()).items; apart(alone); assert.ok(alone.length >= 2 && alone.length < 8, `${alone.length}`);
  await q.getByRole("button", { name: "With Solution" }).click(); await t.wait(900);
  const all = (await t.state()).items; assert.ok(all.length > alone.length + 12 && !all.some((i) => /\$|\*\*/.test(i.text || "")), `${all.length}`);
  // All solutions at once, also in the next chapter
  await t.page.getByRole("button", { name: "Show All Solutions" }).click(); await t.wait(600); assert.equal(await t.page.locator(".box.task .work:visible").count(), 8);
  await t.page.getByRole("button", { name: "Next Chapter" }).click(); await t.wait(700); assert.equal(await t.page.locator(".box.task .work:visible").count(), 10);
  await t.page.getByRole("button", { name: "Hide All Solutions" }).click(); await t.wait(200); assert.equal(await t.page.locator(".box.task .work:visible").count(), 0);
  // What is written in a solution is found as well
  await t.page.locator(".cat-top input").fill("spokes"); await t.page.waitForSelector(".cat-main .chapter-row"); assert.match(await t.page.locator(".cat-main .chapter-row").first().textContent(), /Curves/);
  await done(t);
}

export async function csse2310_c_from_the_beginning() {
  const t = await open();
  await course(t, "CSSE2310"); await t.page.waitForSelector(".deep");
  assert.equal(await t.page.locator(".deep .chapter-row").count(), 62); assert.deepEqual(await t.page.locator(".deep h4").allTextContents(), ["C from the beginning: weeks 1 to 4", "The system behind the program: weeks 5 to 13", "The exam", "Programs built step by step: the coding process", "C from the inside: how it works, and how to build with it"]);
  // Each week has its chapters
  await topic(t, "Week 2"); await t.page.waitForSelector(".week .chapter-row"); const names = await t.page.locator(".week .chapter-row").allTextContents(); assert.ok(names.filter((n) => /^\d+[A-Z]/.test(n) && !/Essential|Helpful|In passing|Outdated/.test(n)).length === 7 && /^9Pointers/.test(names[0]), names.join("\n"));
  await t.page.locator(".week .chapter-row").first().click(); await t.wait(500);
  assert.equal(await t.page.locator(".stepper").count(), 2); await t.page.locator(".views button", { hasText: "In Detail" }).click(); await t.wait(500);
  assert.match(await t.page.locator(".lesson .info").first().textContent(), /Week 2 \u00b7 3 questions with full solutions/);
  // Programs in colors with the name of their file, sessions, wrong ones, and code inside of sentences
  assert.equal(await t.page.locator(".code-name").first().textContent(), "first.c"); assert.match(await t.page.locator(".code.term").first().innerText(), /^\$ gcc .*\n\$ \.\/first\n42\n42\n7$/);
  assert.ok(await t.page.locator(".code .c-type").count() > 10 && await t.page.locator(".code.bad").count() >= 2 && await t.page.locator(".lesson p code").count() > 40);
  assert.ok(!/`|\*\*/.test(await t.page.locator(".notes-page").evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll(".tex, code, pre, .stepper").forEach((x) => x.remove()); return c.textContent; })), "no signs are left over");
  // The memory, line by line: after five lines swap has overwritten x, and two arrows lead into main
  const s = t.page.locator(".stepper"), cells = () => s.locator(".mem-cell").allTextContents(), next = () => s.getByRole("button", { name: "Next Line" }).click();
  await s.scrollIntoViewIfNeeded(); assert.deepEqual(await cells(), ["?", "?"]); for (let i = 0; i < 5; i++) await next();
  assert.deepEqual(await cells(), ["\u25cf", "\u25cf", "3", "8", "8"]); assert.match(await s.locator(".step-line.now").textContent(), /^6\s+\*b = saved;/); await t.wait(100); assert.equal(await s.locator(".mem-arrows path").count(), 4);
  await s.getByRole("button", { name: "Back", exact: true }).click(); assert.deepEqual(await cells(), ["\u25cf", "\u25cf", "3", "3", "8"]);
  await s.getByRole("button", { name: "Put on the Page" }).click(); await t.wait(300);
  const { items } = await t.state(); assert.equal(items.length, 1); assert.ok(items[0].own.t.some(([w]) => w === "swap()") && items[0].own.parts.length >= 2 && !/NaN/.test(items[0].own.d));
  // A question for the page: code keeps its columns there
  await t.page.locator(".box.task").first().getByRole("button", { name: "Solve on the Page" }).click(); await t.wait(700);
  const after = (await t.state()).items, code = after.find((i) => i.own?.t?.some(([w]) => w.includes("*p = *q +"))); assert.ok(code && code.own.t.every((w) => w[7] === true || w[0] === "arrows.c"), JSON.stringify(code?.own.t.slice(0, 4))); apart(after.slice(1));
  // Words of programs are found
  await t.page.locator(".cat-top input").fill("pthread_cond_wait"); await t.page.waitForSelector(".cat-main .chapter-row"); assert.match(await t.page.locator(".cat-main .chapter-row").first().textContent(), /Waiting for each other/);
  await done(t);
}

export async function the_c_book_section_by_section() {
  const t = await open(), row = (name) => t.page.locator(".cat-main .chapter-row", { hasText: name }).first();
  await course(t, "CSSE2310"); await t.page.waitForSelector(".deep"); await topic(t, "The C Programming Language"); await t.page.waitForSelector(".cbook .chapter-row");
  const numbers = await t.page.locator(".cbook .chapter-row .number").allTextContents(); assert.equal(numbers.length, 105); assert.deepEqual(numbers.filter((n) => /^5\./.test(n)), Array.from({ length: 12 }, (_, i) => `5.${i + 1}`));
  assert.deepEqual((await t.page.locator(".cbook h3").allTextContents()).slice(0, 3), ["Before you begin", "1. A Tutorial Introduction", "2. Types, Operators and Expressions"]);
  await t.click("Essential for CSSE2310"); assert.equal(await t.page.locator(".cbook .chapter-row").count(), 43); assert.equal(await t.page.locator(".cbook .level:not(.core)").count(), 0); await t.click("All Sections");
  // A section: what it is, a question whose solution opens, links to a chapter of ours and back
  await row("Table Lookup").click(); await t.wait(400); assert.equal(await t.page.locator(".lesson h2").textContent(), "6.6 Table Lookup"); assert.match(await t.page.locator(".lesson .info").first().textContent(), /Helpful.*Week 3 . page 127 of the PDF . 1 question/);
  await t.page.locator(".box.task").getByRole("button", { name: "Full Solution" }).click(); assert.match(await t.page.locator(".box.task .work").innerText(), /predecessor/);
  await t.page.locator(".lesson .chip", { hasText: "17. Growing things" }).click(); await t.wait(300); assert.match(await t.page.locator(".lesson h2").textContent(), /^17\. Growing/); await t.page.getByRole("button", { name: "Back to Section 6.6" }).click(); await t.wait(200); assert.equal(await t.page.locator(".lesson h2").textContent(), "6.6 Table Lookup");
  await t.page.getByRole("button", { name: "Mark as Read" }).click(); await t.page.getByRole("button", { name: "Next Section" }).click(); await t.wait(200); assert.equal(await t.page.locator(".lesson h2").textContent(), "6.7 Typedef");
  await t.page.getByRole("button", { name: "Back to the List" }).click(); await t.wait(200); assert.equal(await t.page.locator(".cbook .tick").count(), 1);
  // No signs are left over in any section with many tables or code
  for (const name of ["Misprints in your PDF", "Bitwise Operators", "Complicated Declarations"]) { await row(name).click(); await t.wait(250); assert.ok(!/`|\*\*|\\\|/.test(await t.page.locator(".notes-page").evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll(".tex, pre, .stepper, code").forEach((x) => x.remove()); return c.textContent; })), name); await t.page.getByRole("button", { name: "Back to the List" }).click(); await t.wait(150); }
  // The sections stand with the weeks, the topics and the chapters, too, and are found
  await topic(t, "Week 6"); await t.page.waitForSelector(".week .level"); assert.deepEqual((await t.page.locator(".week .chapter-row:has(.level) .number").allTextContents()), ["8.1", "8.2", "8.3", "8.4", "8.5"]);
  await topic(t, "Files and system calls"); await t.wait(200); assert.ok(await t.page.locator(".lesson .chapter-row:has(.level)").count() >= 5);
  await t.page.locator(".cat-top input").fill("reverse polish"); await t.page.waitForSelector(".cat-main .chapter-row"); assert.equal(await t.page.locator(".cat-main .cat-heading", { hasText: "In the C book" }).count(), 1); assert.equal(await row("External Variables").count(), 1); await t.page.locator(".cat-top input").fill("");
  // The PDF of the reader: added once, then every section opens it at its page
  await topic(t, "The C Programming Language"); await row("Pointers and Arrays").count(); await t.page.locator(".cbook .chapter-row", { hasText: "Address Arithmetic" }).click(); await t.wait(300);
  const file = { name: "The.C.Programming.Language.2Nd.Ed_Kernighan.pdf", mimeType: "application/pdf", buffer: await pdf(["Contents 5.3 Pointers and Arrays 3 5.4 Address Arithmetic 4", "Chapter 5", "5.3 Pointers and Arrays: see Section 5.4", "5.4 Address Arithmetic", "5.5 Character Pointers and Functions"]) };
  const [chooser] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.getByRole("button", { name: "Add Your PDF of the Book" }).click()]); await chooser.setFiles([file]); await t.page.getByRole("button", { name: "Open the Book Here" }).click(); await t.wait(1200);
  assert.match(await t.page.locator(".side-page").textContent(), /^4\b/);
  await done(t);
}

export async function elec_exams_solved_at_the_end_of_each_topic() {
  const t = await open({ dark: true, pinned: false }), inks = () => t.page.locator(".cat-main").evaluate((m) => [...new Set([...m.querySelectorAll("p, h2, h3, h4, li, b, span, small, .code, .tex")].filter((e) => e.offsetParent && !e.closest("button.main, .segments, .stepper")).map((e) => getComputedStyle(e).color))]);
  await course(t, "ELEC2300"); await t.page.waitForSelector(".deep"); assert.equal(await t.page.locator(".deep h3").first().textContent(), "Explained in depth"); assert.equal(await t.page.locator(".deep .chapter-row").count(), 38); assert.equal(await t.page.locator(".cat-side button", { hasText: "Workbook" }).count(), 0);
  await topic(t, "Transformers"); await t.wait(400); const parts = await t.page.locator(".lesson-body > section").evaluateAll((l) => l.map((e) => e.className)); assert.match(parts[parts.length - 1], /exams/);
  assert.deepEqual(await t.page.locator(".exams .box.task .cat-heading b").allTextContents(), ["Question 3: design of a toroidal transformer", "Question 5: input voltage and regulation of a transformer"]);
  await t.page.locator(".exams .box.task").nth(1).getByRole("button", { name: "Full Solution" }).click(); await t.wait(500); assert.equal(await t.page.locator(".exams .box.task").nth(1).locator(".lesson-figure").count(), 2); assert.ok(await t.page.locator(".exams .box.task").nth(1).locator(".framed").count() === 2);
  assert.deepEqual(await inks(), ["rgb(255, 255, 255)"], "white letters only"); assert.equal(await t.page.locator(".cat-main").evaluate((e) => getComputedStyle(e).backgroundColor), "rgb(0, 0, 0)");
  // A question that also touches another topic leads to its place in the paper
  await topic(t, "Inductance and magnetic circuits"); await t.wait(300); await t.page.locator(".exams .chapter-row", { hasText: "Question 3" }).click(); await t.wait(700); assert.match(await t.page.locator(".lesson h2").textContent(), /Exam, Semester 1 2026/); assert.equal(await t.page.locator(".box.task").count(), 5);
  await t.page.locator(".box.task").nth(2).getByRole("button", { name: "With Solution" }).click(); await t.wait(900); const { items } = await t.state(); assert.ok(items.filter((i) => i.t === "fig" && i.own?.parts).length >= 3); apart(items.filter((i) => !/^M0 0H[\d.]+V[\d.]+H0Z$/.test(i.own?.d || ""))); // without the frames around results
  await course(t, "ELEC2400"); await topic(t, "Field-effect transistors"); await t.wait(400); assert.equal(await t.page.locator(".exams .box.task").count(), 1); await topic(t, "Diodes"); await t.wait(300); assert.equal(await t.page.locator(".exams").count(), 0);
  await course(t, "CSSE2010"); await topic(t, "Numbers and codes"); await t.wait(200); assert.ok(!(await t.page.locator(".cat-main").getAttribute("class")).includes("bw"));
  await done(t);
}

export async function elec_topics_in_full() {
  // Somebody who had read the exam of ELEC2300 before the new chapters came: its mark goes with it
  const t = await open({ dark: true, pinned: false, shell: () => { localStorage.settings = JSON.stringify({ version: 4, resume: false, read: { "ELEC2300 d18": 1, "ELEC2300 d3": 1 } }); } });
  const signs = () => t.page.locator(".notes-page").evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll(".tex").forEach((x) => x.remove()); return /\$|\*\*|\\[a-z]|<<|%%/.exec(c.textContent)?.input.slice(0, 200) || null; });
  const fits = () => t.page.locator(".proof-left, .tex-line, .table-box").evaluateAll((l) => l.filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).length);
  const chapter = async (name) => { await topic(t, "Whole course"); await t.page.locator(".deep .chapter-row", { hasText: name }).click(); await t.wait(600); };
  await course(t, "ELEC2300"); await t.page.waitForSelector(".deep");
  assert.deepEqual(await t.page.locator(".deep .chapter-row").evaluateAll((l) => l.filter((e) => e.querySelector(".tick")).map((e) => e.querySelector(".number").textContent)), ["3", "38"]);
  assert.ok((await t.page.locator(".deep h4").allTextContents()).includes("Each topic in full: theory, methods, analysis"));
  await chapter("Any circuit: all methods");
  assert.equal(await signs(), null); assert.equal(await fits(), 0, "no formula has to be moved sideways");
  assert.ok(await t.page.locator(".proof-row").count() >= 20 && await t.page.locator(".lesson-figure").count() >= 1 && await t.page.locator(".box.recipe").count() >= 1);
  // The question as in an exam: marks, each part with its result in a frame, and the whole of it on the page
  const q = t.page.locator(".box.task"); assert.equal(await q.count(), 1); assert.match(await q.textContent(), /\d+ marks/); await q.getByRole("button", { name: "Full Solution" }).click(); await t.wait(300);
  assert.ok(await q.locator(".framed").count() >= 3); assert.equal(await fits(), 0);
  await q.getByRole("button", { name: "With Solution" }).click(); await t.wait(1200); const { items } = await t.state(); assert.ok(items.length > 20); apart(items.filter((i) => !/^M0 0H[\d.]+V[\d.]+H0Z$/.test(i.own?.d || "")));
  // The topics lead to both passes, and the last chapter of ELEC2400 takes the paper apart
  await topic(t, "Transformers"); await t.wait(400); const rows = await t.page.locator(".deep .chapter-row").allTextContents(); assert.ok(rows.some((r) => /Designing a transformer/i.test(r)) && rows.length >= 3, rows.join("\n"));
  await course(t, "ELEC2400"); await chapter("The questions of the paper"); assert.equal(await signs(), null); assert.equal(await fits(), 0); assert.match(await t.page.locator(".lesson h2").textContent(), /^35\./); assert.equal(await t.page.locator(".box.task").count(), 0);
  await done(t);
}

export async function a_search_before_the_chapters_are_there() {
  const t = await open({ dark: true, pinned: false });
  await t.page.route("**/more-deep-2310*.js", async (route) => { await new Promise((go) => setTimeout(go, 900)); await route.continue(); });
  await course(t, "CSSE2310"); const field = t.page.locator(".cat-top input"); await field.click(); for (const key of "subnet") { await t.page.keyboard.press(key); await t.wait(20); }
  assert.equal(await t.page.locator(".cat-main .chapter-row").count(), 0, "the chapters are still on their way");
  await t.page.locator(".cat-main .chapter-row").first().waitFor({ timeout: 5000 }); await t.page.keyboard.press("s"); await t.wait(300);
  assert.equal(await field.inputValue(), "subnets", "and one can go on typing"); await done(t);
}

export async function solutions_in_two_views() {
  const t = await open();
  await course(t, "MATH1052"); await topic(t, "First-order"); await t.page.waitForSelector(".solved");
  // The chosen questions come first: ten, three of each sheet
  assert.deepEqual((await t.page.locator(".lesson h3").allTextContents()).slice(0, 3), ["Explained in depth", "The most relevant questions", "More questions with full solutions"]);
  const best = t.page.locator(".solved").first().locator(".chapter-row"), names = await best.allTextContents();
  assert.equal(names.length, 10); assert.deepEqual([1, 2].map((n) => names.filter((s) => s.includes(`Problem Sheet ${n},`)).length), [3, 3]);
  await best.first().click(); await t.wait(900); assert.match(await t.page.locator(".lesson h2").textContent(), /^31\. Questions: first-order equations/);
  const q = t.page.locator(".box.task").first(), tab = (name) => q.getByRole("button", { name, exact: true }), shown = () => q.locator(".work:visible"), pressed = () => q.locator(".detail-actions .btn.on, .detail-actions .on").allTextContents();
  assert.equal(await shown().count(), 0);
  // The working, then the same with reasons, and a second tap closes it
  await tab("Full Working").click(); await t.wait(400); const work = await shown().innerText(); assert.match(work, /falls to/); assert.ok(!/one point for each region/.test(work));
  await tab("Explained").click(); await t.wait(400); assert.equal(await shown().count(), 1, "one view at a time"); const why = await shown().innerText(); assert.match(why, /one point for each region/); assert.ok(await shown().locator(".proof-row").count() >= 10 && await shown().locator(".proof-why").count() >= 7 && await shown().locator(".lesson-figure").count() >= 1, "each line with its reason, and a picture");
  assert.ok(!/\$|\*\*|\\[a-z]/.test(await q.evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll(".tex").forEach((x) => x.remove()); return c.textContent; })), `no signs are left over ${await pressed()}`);
  await tab("Explained").click(); await t.wait(200); assert.equal(await shown().count(), 0);
  // The view that is open goes onto the page; a frame around a result may lie over it
  const placed = async () => { const { items } = await t.state(), loose = items.filter((a) => a.text || a.tex || !items.some((b) => b !== a && b.tex && a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h)); apart(loose); return items; };
  await q.getByRole("button", { name: "With Solution" }).click(); await t.wait(1200); const short = await placed(); assert.ok(short.some((i) => i.text?.trim() === "Solution") && short.length >= 10);
  await tab("Explained").click(); await t.wait(300); await q.getByRole("button", { name: "With Solution" }).click(); await t.wait(1500); const long = await placed(); assert.ok(long.some((i) => i.text?.trim() === "Explained") && long.length > short.length + 15, `${short.length}, ${long.length}`);
  await done(t);
}

export async function concise_and_in_detail() {
  const t = await open();
  const chapter = async (id, name) => { await course(t, id); await t.page.locator(".cat-side button", { hasText: "Whole course" }).first().click(); await t.page.locator(".deep .chapter-row", { hasText: name }).click(); await t.wait(600); };
  await chapter("MATH1052", "Constant coefficients"); const views = t.page.locator(".views button"), body = () => t.page.locator(".lesson-body").innerText();
  // The short version comes first: working with the reason beside each line, and the questions at the end
  assert.deepEqual(await views.allTextContents(), ["Concise", "In Detail"]); const short = await body(); assert.match(short, /One example for each case/); assert.match(short, /Questions with full solutions/); assert.ok(await t.page.locator(".proof").count() >= 6 && await t.page.locator(".lesson-body .box.task").count() === 4);
  const beside = () => t.page.locator(".proof-row", { has: t.page.locator(".proof-why") }).first().evaluate((e) => { const [a, b] = [...e.children].map((c) => c.getBoundingClientRect()); return b.left >= a.right - 1 && b.top < a.bottom; });
  assert.equal(await beside(), true); assert.ok(await t.page.locator(".proof-row").evaluateAll((l) => l.every((e) => e.scrollWidth <= e.clientWidth + 1)), "nothing is cut off");
  await views.nth(1).click(); await t.wait(500); const long = await body(); assert.ok(!/One example for each case/.test(long) && /The right guess/.test(long) && long.length > 1.5 * short.length); assert.match(await t.page.locator(".lesson h2").textContent(), /Constant coefficients/); assert.equal(await t.page.locator(".lesson-body .box.task").count(), 4);
  // The choice stays, also for other chapters, and chapters with one version only have no switch
  await chapter("CSSE2310", "Networks: layers"); assert.equal(await t.page.locator(".views .on, .views [aria-pressed=true], .views .active").first().textContent(), "In Detail"); await t.page.locator(".views button", { hasText: "Concise" }).click(); await t.wait(500); assert.match(await body(), /Subnet by hand/);
  await chapter("ELEC2400", "Biasing"); assert.equal(await t.page.locator(".views").count(), 0); assert.ok(await t.page.locator(".proof").count() >= 6);
  // On the page each reason stands beside its line
  await t.page.locator(".lesson > .detail-actions").first().getByRole("button", { name: "On the Page" }).click(); await t.wait(1800); const { items } = await t.state(); assert.ok(items.length > 60, `${items.length}`); apart(items.filter((a) => a.text || a.tex));
  const middle = (i) => i.y + i.h / 2, reasons = items.filter((i) => i.t === "fig" && !i.tex && items.some((f) => f.tex && f.x + f.w <= i.x + 1 && i.x - f.x - f.w < 40 && Math.abs(middle(i) - middle(f)) < 30)); assert.ok(reasons.length >= 12, `${reasons.length} reasons beside formulas`);
  // What stands only in the short version is found too
  await course(t, "CSSE2310"); await t.page.locator(".cat-top input").fill("Subnet by hand"); await t.page.waitForSelector(".cat-main .chapter-row"); assert.ok((await t.page.locator(".cat-main .chapter-row").allTextContents()).some((s) => /Networks: layers/.test(s)));
  await done(t);
}

export async function a_program_piece_by_piece() {
  const t = await open();
  await course(t, "CSSE2310"); await topic(t, "Processes"); await t.page.waitForSelector(".deep"); await t.page.locator(".deep .chapter-row", { hasText: "try it again" }).click(); await t.wait(600);
  const walk = t.page.locator(".walk").first(), steps = walk.locator(".walk-step");
  assert.equal(await walk.locator("b").first().textContent(), "again.c"); assert.ok(await steps.count() >= 9);
  // The numbers of the lines go on from piece to piece
  const numbers = (await walk.locator(".walk-numbers").allInnerTexts()).join("\n").split(/\s+/).filter(Boolean).map(Number); assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
  const side = () => steps.nth(1).evaluate((e) => { const [a, b] = [...e.children].map((c) => c.getBoundingClientRect()); return b.top < a.bottom - 2; });
  assert.equal(await side(), false, "in a narrow window the text stands below the code");
  await walk.getByRole("button", { name: "Whole Program" }).click(); await t.wait(200); assert.equal(await steps.first().isVisible(), false); const all = await walk.locator("pre:visible").innerText(); assert.ok(all.startsWith("#include <stdio.h>") && all.trimEnd().endsWith("}") && all.split("\n").length >= numbers.length - 1);
  await walk.getByRole("button", { name: "Piece by Piece" }).click(); await t.wait(200); assert.ok(await steps.first().isVisible());
  await t.page.getByRole("button", { name: "Read Large" }).first().click(); await t.wait(500); assert.equal(await side(), true, "and beside it in a wide one");
  // What is written beside a piece is found
  await t.page.locator(".cat-top input").fill("fork bomb"); await t.page.waitForSelector(".cat-main .chapter-row"); assert.ok((await t.page.locator(".cat-main .chapter-row").allTextContents()).some((s) => /try it again/.test(s)));
  await done(t);
}

export async function csse2010_by_week_with_slides() {
  const file = (o) => ({ weeks: [1], topic: 0, pages: 2, bytes: 1, texts: ["Binary", "Gates"], ...o });
  const files = [file({ id: "L1", file: "L1.pdf", title: "Lecture 1: Bits", part: "lecture" }), file({ id: "B1", file: "B1.pdf", title: "Lab 1: Gates", part: "tutorial", group: "Lab 1: Gates", role: "slides" }), file({ id: "B1c", file: "B1c.pdf", title: "Lab 1: Code", part: "tutorial", group: "Lab 1: Gates", role: "code" }), file({ id: "M1", file: "M1.pdf", title: "Midsem", part: "exam", weeks: [] })];
  const index = { course: "CSSE2010", slides: true, weeks: [{ n: 1, name: "Numbers and gates", dates: "", about: "Binary." }], files, book: [{ n: "L1", name: "Bits", topic: 0, week: 1, entries: [{ page: 2, text: "Gates of a kind", file: "L1", at: 1 }] }], chapters: [] };
  const dot = Buffer.from("UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=", "base64");
  const t = await open({ material: { "index.json": JSON.stringify({ courses: ["CSSE2010"] }), "CSSE2010/index.json": JSON.stringify(index), "CSSE2010/guides.json": "{}", "CSSE2010/img/ioboard.webp": dot, ...Object.fromEntries(await Promise.all(files.map(async (f) => [`CSSE2010/${f.file}`, await pdf(f.texts)]))) } });
  await course(t, "CSSE2010"); await t.page.waitForSelector(".cat-side button:has-text('All Slides')");
  await topic(t, "Week 1"); await t.wait(300); const week = await t.page.locator(".cat-main").innerText(); assert.ok(/Lecture 1/.test(week) && /2 slides/.test(week) && /Labs and exercises/.test(week) && /Gates of a kind/.test(week) && /Bits, bytes and number systems/.test(week), week);
  await topic(t, "All Slides"); await t.wait(300); await t.page.locator(".cat-main button", { hasText: "Gates of a kind" }).first().click(); await t.wait(1500); assert.deepEqual(await beside(t), ["Lecture 1: Bits", 1]);
  if (!await t.page.locator(".cat-side").isVisible()) { await t.click("Catalogue"); await t.wait(400); }
  // A chapter shows the picture that the pack has, and leaves out those it does not have
  await topic(t, "Whole course"); await t.wait(300); assert.equal(await t.page.locator(".deep .chapter-row").count(), 53); await t.page.locator(".deep .chapter-row", { hasText: "C on the chip" }).click(); await t.wait(500); await t.page.locator(".views button", { hasText: "In Detail" }).click(); await t.wait(900);
  for (const e of await t.page.locator(".slide").all()) { await e.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {}); await t.wait(300); } // pictures are loaded when they come into view
  assert.equal(await t.page.locator(".slide:visible").count(), 1); assert.ok(await t.page.locator(".slide.photo").count() === 1);
  assert.ok(t.errors.every((e) => /404/.test(e)), `only the picture that is not there: ${t.errors}`); await t.close();
}

export async function coding_concepts_line_by_line() {
  const t = await open(), side = (name) => t.page.locator(".cat-side button", { hasText: name }).first().click(), on = () => t.page.locator(".views button.on, .views [aria-pressed=true]").first().textContent();
  await course(t, "CSSE2310"); await side("C Coding"); await t.page.waitForSelector(".concepts"); assert.ok(await t.page.locator(".concept-list button").count() >= 160); assert.match(await t.page.locator(".concepts .info").first().textContent(), /^\d+ concepts in 42 chapters/);
  // A concept opens its chapter at the right place, and each text stands beside its line
  await t.page.locator(".concept-list button", { hasText: "Exchange two variables" }).click(); await t.wait(700);
  assert.match(await t.page.locator(".lesson h2").textContent(), /^9\. Pointers/); assert.equal(await on(), "Code"); assert.equal(await t.page.locator(".lesson .box.task, .lesson .box.question").count(), 0, "nothing to practise here");
  const head = t.page.locator(".lesson-body > h4", { hasText: "Exchange two variables" }); assert.ok(await head.evaluate((e) => { const m = document.querySelector(".cat-main").getBoundingClientRect(), r = e.getBoundingClientRect(); return r.top >= m.top && r.top < m.top + 120; }), "the concept is at the top");
  await t.page.getByRole("button", { name: "Read Large" }).first().click(); await t.wait(500);
  const walk = t.page.locator(".walk.tight", { has: t.page.locator("b", { hasText: "swap.c" }) }), step = walk.locator(".walk-step", { hasText: "swap(&x, &y)" });
  assert.match(await step.locator(".after").textContent(), /x = 8\s+y = 3/); assert.ok(await step.evaluate((e) => { const [a, b] = [...e.children].map((c) => c.getBoundingClientRect()); return b.left >= a.right - 1 && Math.abs(a.top - b.top) < 2; }));
  await walk.getByRole("button", { name: "Whole Program" }).click(); assert.match(await walk.locator(".code:visible").innerText(), /int saved = \*a;[\s\S]*\n\nint main\(void\)/);
  // The choice of the view stays, and concepts are found by the search
  await t.page.locator(".views button", { hasText: "In Detail" }).click(); await t.wait(400); await side("Whole course"); await t.page.locator(".deep .chapter-row", { hasText: "Arrays" }).first().click(); await t.wait(500); assert.equal(await on(), "In Detail");
  await t.page.locator(".cat-top input").fill("deadlock"); const found = t.page.locator(".cat-main .concept-list button", { hasText: "Deadlock: each waits" }); await found.waitFor(); await found.click(); await t.wait(600); assert.equal(await on(), "Code"); assert.match(await t.page.locator(".lesson h2").textContent(), /^30\./);
  // The chip: registers bit by bit
  await course(t, "CSSE2010"); await side("AVR Coding"); await t.page.locator(".concept-list button", { hasText: "Set, clear, turn round" }).click(); await t.wait(600);
  const stepper = t.page.locator(".in-text", { hasText: "Set, clear and flip one bit" }), bits = async () => (await stepper.locator(".reg", { hasText: "PORTB" }).locator(".bit").allTextContents()).join("");
  await stepper.scrollIntoViewIfNeeded(); assert.equal(await bits(), "00000000"); for (let i = 0; i < 3; i++) await stepper.getByRole("button", { name: "Next Line" }).click(); await t.wait(150);
  assert.equal(await bits(), "00101000"); assert.equal(await stepper.locator(".turned").count(), 1); assert.equal(await stepper.locator(".reg-leds .lit").count(), 2); assert.match(await stepper.locator(".step-says").innerText(), /^Line 7: Two bits with one mask/);
  await stepper.getByRole("button", { name: "Put on the Page" }).click(); await t.wait(500); assert.ok((await t.state()).items.some((i) => i.t === "fig" && i.own.t.some(([s]) => s === "0x28 = 40")));
  await done(t);
}
