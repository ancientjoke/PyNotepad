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
    const list = await t.page.locator(".cat-side button").allTextContents();
    assert.deepEqual([list[0], list[1], list.length], ["Whole course", first, count + 1]);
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
  assert.ok(items.filter((i) => i.tex).length === 6 && items.some((i) => i.t === "text" && i.b && i.text === "ELEC2400: Bipolar transistors"), "formulas and texts on the page");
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
  const o = await t.at(item.x, item.y), z = (await t.state()).view.scale, shot = await t.page.evaluate(([x, y, w, high]) => { const c = document.querySelector("canvas.page, .host canvas"), k = c.width / c.clientWidth, d = c.getContext("2d").getImageData(x * k, y * k, w * k, high * k).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; if (b > r + 60) seen.add("blue"); if (r > b + 60 && g > b + 20) seen.add("orange"); if (g > r + 40 && g > b + 30) seen.add("green"); } return [...seen].sort(); }, [o[0], o[1], item.w * z, item.h * z]).catch((e) => String(e));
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
  await t.page.locator(".figure.ready button[aria-label^='About']").first().click(); await t.click("Put and Try It"); await t.wait(700);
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
