import assert from "node:assert/strict";
import { circle, launch, line } from "../helpers.mjs";

const start = async (options, kind = "New Notebook") => {
  const t = await launch(options);
  await t.click(kind);
  await t.page.waitForSelector(".workspace:not([hidden])");
  await t.wait(400);
  return t;
};
const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };

export async function pen_writes_with_pressure_and_undo() {
  const t = await start();
  const [x, y] = await t.at(100, 100);
  await t.pen(line(x, y, x + 200, y + 60).map(([a, b], i) => [a, b, 0.1 + i * 0.04]));
  let s = await t.state();
  assert.equal(s.items.length, 1);
  const [stroke] = s.items, pressures = stroke.pts.filter((_, i) => i % 3 === 2);
  assert.ok(pressures[0] < 0.2 && pressures.at(-1) > 0.6, `pressure ${pressures[0]} to ${pressures.at(-1)}`);
  assert.ok(Math.abs(stroke.pts[0] - 100) < 1 && Math.abs(stroke.pts[1] - 100) < 1, "starts under the pen");
  const end = [stroke.pts.at(-3), stroke.pts.at(-2)], want = [100 + 200 / s.view.scale, 100 + 60 / s.view.scale];
  assert.ok(Math.hypot(end[0] - want[0], end[1] - want[1]) < 1, "ends under the pen");
  assert.equal(s.pages.length, 2, "an empty page follows");
  await t.click("Undo");
  assert.equal((await t.state()).items.length, 0);
  await t.click("Redo");
  assert.equal((await t.state()).items.length, 1);
  await done(t);
}

export async function finger_draws_until_a_pen_is_used_then_scrolls() {
  const t = await start();
  const [x, y] = await t.at(150, 200);
  await t.finger(line(x, y, x + 100, y, 8));
  assert.equal((await t.state()).items.length, 1, "finger draws first");
  await t.pen(line(x, y + 60, x + 100, y + 60));
  await t.wait(650);
  const before = (await t.state()).view;
  await t.finger(line(x, y + 150, x, y + 30, 8));
  await t.wait(900);
  const s = await t.state();
  assert.equal(s.items.length, 2, "finger no longer draws");
  assert.ok(s.view.y < before.y - 90, "finger scrolls");
  await done(t);
}

export async function palm_is_ignored() {
  const t = await start();
  const [x, y] = await t.at(150, 200);
  const before = (await t.state()).view;
  // Palm first, then the pen, then the palm moves and leaves
  await t.touch("touchStart", [[x + 200, y + 200, 30]]);
  await t.mouse("mousePressed", x, y);
  await t.touch("touchMove", [[x + 230, y + 260, 30]]);
  for (const [a, b] of line(x, y, x + 120, y)) await t.mouse("mouseMoved", a, b);
  await t.touch("touchEnd", []);
  await t.mouse("mouseReleased", x + 120, y);
  await t.finger(line(x + 300, y + 200, x + 300, y + 100, 5));
  const s = await t.state();
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].t, "pen");
  assert.deepEqual(s.view, before, "the page did not move");
  await done(t);
}

export async function holding_makes_shapes() {
  const t = await start();
  const [hx, hy] = await t.at(330, 300);
  await t.pen(line(hx, hy, hx + 60, hy + 2), { hold: 750 });
  assert.equal((await t.state()).items.at(-1).t, "pen", "nothing changes what was drawn, unless one chooses it");
  await t.page.evaluate(() => { npp.settings.holdShapes = true; });
  const cases = [
    ["ellipse", circle(0, 0, 60, 58)], ["rect", [...line(-60, -40, 60, -38), ...line(60, -38, 59, 40), ...line(59, 40, -60, 41), ...line(-60, 41, -58, -38)]],
    ["polygon", [...line(-60, 40, 0, -50), ...line(0, -50, 60, 40), ...line(60, 40, -58, 41)]], ["line", line(-60, 0, 60, 2)],
  ];
  for (const [i, [shape, points]] of cases.entries()) {
    const [x, y] = await t.at(110 + (i % 2) * 200, 110 + Math.floor(i / 2) * 120);
    await t.pen(points.map(([a, b]) => [x + a, y + b]), { hold: 750 });
    const item = (await t.state()).items.at(-1);
    assert.equal(item.t, "shape", `${shape} was recognised`);
    assert.equal(item.s, shape);
  }
  // Without holding still, writing stays writing
  const [x, y] = await t.at(500, 110);
  await t.pen(circle(x, y, 20, 20));
  assert.equal((await t.state()).items.at(-1).t, "pen");
  await done(t);
}

export async function scribbling_deletes() {
  const t = await start();
  const [x, y] = await t.at(120, 150);
  await t.pen(line(x, y, x + 60, y));
  await t.pen(line(x, y + 120, x + 60, y + 120));
  const zigzag = [];
  for (let i = 0; i < 7; i++) zigzag.push(...line(i % 2 ? x + 75 : x - 12, y - 12 + i * 4, i % 2 ? x - 12 : x + 75, y - 8 + i * 4, 10));
  await t.pen(zigzag);
  let s = await t.state();
  assert.equal(s.items.length, 1, "only what was scribbled over is gone");
  assert.ok(s.items[0].pts[1] > 160);
  await t.click("Undo");
  assert.equal((await t.state()).items.length, 2);
  // Over nothing, a zigzag is just a drawing
  await t.pen(zigzag.map(([a, b]) => [a + 220, b + 20]));
  assert.equal((await t.state()).items.length, 3);
  await done(t);
}

export async function erasers() {
  const t = await start();
  const [x, y] = await t.at(120, 150);
  await t.pen(line(x, y, x + 300, y, 40));
  await t.click("Eraser");
  await t.click("Precise");
  await t.pen(line(x + 150, y - 40, x + 150, y + 40));
  let s = await t.state();
  assert.equal(s.items.length, 2, "the line is cut in two");
  assert.equal(s.undo, 2, "one step to undo");
  await t.click("Undo");
  assert.equal((await t.state()).items.length, 1);
  // The other end of the pen erases, whatever tool is chosen
  await t.click("Whole Strokes");
  await t.click("Pen");
  await t.page.evaluate(([px, py]) => {
    const { host } = npp.workspace.editor;
    const send = (type, dx, buttons, button) => host.dispatchEvent(new PointerEvent(type, { pointerId: 77, pointerType: "pen", clientX: px + dx, clientY: py, buttons, button, bubbles: true, cancelable: true, pressure: 0.5 }));
    host.setPointerCapture = () => {};
    send("pointerdown", 40, 32, 5); send("pointermove", 50, 32, -1); send("pointerup", 50, 0, 5);
  }, [x, y]);
  assert.equal((await t.state()).items.length, 0);
  await done(t);
}

export async function lasso_moves_scales_and_copies() {
  const t = await start();
  const [x, y] = await t.at(120, 150);
  await t.pen(line(x, y, x + 60, y + 30));
  await t.pen(line(x + 300, y, x + 360, y + 30));
  await t.click("Lasso Select");
  await t.pen([[x - 20, y - 20], [x + 90, y - 20], [x + 90, y + 60], [x - 20, y + 60], [x - 20, y - 15]]);
  let s = await t.state();
  assert.equal(s.selected.length, 1);
  assert.ok(await t.page.isVisible(".selection"));
  const from = s.items[0].pts.slice(0, 2);
  await t.pen(line(x + 30, y + 15, x + 130, y + 115));
  s = await t.state();
  const by = 100 / s.view.scale;
  assert.ok(Math.abs(s.items[0].pts[0] - from[0] - by) < 1 && Math.abs(s.items[0].pts[1] - from[1] - by) < 1, "moved with the pen");
  const box = await t.page.evaluate(() => { const e = npp.workspace.editor, b = e.selectionBox(), r = e.host.getBoundingClientRect(), [sx, sy] = e.toScreen(b.x + b.w, b.y + b.h); return [sx + r.left, sy + r.top]; });
  const width = (i) => i.pts.at(-3) - i.pts[0], before = width(s.items[0]);
  await t.pen(line(...box, box[0] + 75, box[1] + 45));
  s = await t.state();
  assert.ok(width(s.items[0]) > before * 1.7, "scaled");
  await t.click("Duplicate");
  s = await t.state();
  assert.equal(s.items.length, 3);
  await t.click("Delete");
  assert.equal((await t.state()).items.length, 2);
  await done(t);
}

export async function pinch_zooms_and_two_finger_tap_undoes() {
  const t = await start();
  const [x, y] = await t.at(200, 250);
  await t.pen(line(x, y, x + 60, y));
  await t.wait(650);
  const before = (await t.state()).view;
  await t.touch("touchStart", [[x - 50, y], [x + 50, y]]);
  for (let i = 1; i <= 10; i++) await t.touch("touchMove", [[x - 50 - i * 5, y], [x + 50 + i * 5, y]]);
  await t.touch("touchEnd", []);
  let s = await t.state();
  assert.ok(Math.abs(s.view.scale / before.scale - 2) < 0.05, `zoomed ${s.view.scale / before.scale}`);
  await t.touch("touchStart", [[x - 50, y], [x + 50, y]]);
  await t.touch("touchEnd", []);
  assert.equal((await t.state()).items.length, 0, "undone");
  await t.touch("touchStart", [[x - 50, y], [x + 50, y], [x, y + 60]]);
  await t.touch("touchEnd", []);
  assert.equal((await t.state()).items.length, 1, "redone");
  await done(t);
}

export async function text_and_notes() {
  const t = await start();
  const [x, y] = await t.at(80, 120);
  await t.click("Text");
  await t.pen([[x, y], [x, y]]);
  await t.page.keyboard.type("Hello tablet");
  await t.click("Note");
  await t.pen([[x + 100, y + 200], [x + 100, y + 200]]);
  await t.page.keyboard.type("Remember: \u0142\u00f3d\u017a \u03b1\u03b2");
  await t.click("Lasso Select");
  let s = await t.state();
  assert.deepEqual(s.items.map((i) => [i.t, i.text]), [["text", "Hello tablet"], ["note", "Remember: \u0142\u00f3d\u017a \u03b1\u03b2"]]);
  // Two taps edit it again
  const [nx, ny] = [x + 120, y + 215];
  await t.wait(500);
  await t.pen([[nx, ny], [nx, ny]]);
  await t.pen([[nx, ny], [nx, ny]]);
  await t.page.keyboard.press("End");
  await t.page.keyboard.type("!");
  await t.click("Lasso Select");
  assert.ok((await t.state()).items[1].text.endsWith("!"));
  await done(t);
}

const tablet = () => {
    window.NppShell = {
      canRecognize: () => true, languages: () => '[["en-US","English"]]', takeIncoming: () => "[]",
      languageReady: (id) => setTimeout(() => window.nppReply(id, true, "yes")), downloadLanguage: (id) => setTimeout(() => window.nppReply(id, true, "")),
      recognize: (id, language, strokes) => setTimeout(() => window.nppReply(id, true, JSON.stringify(JSON.parse(strokes).length === 3 ? ["vector space", "vector spare", "victor space"] : ["basis", "bases"])), 5),
      beginFile: () => "1", writeFile: () => {}, finishFile: (id) => window.nppReply(id, true, "done"), cancelFile: () => {},
    };
  };

export async function handwriting_becomes_text_and_is_found() {
  const t = await start({ shell: tablet });
  const [x, y] = await t.at(80, 120);
  for (let i = 0; i < 3; i++) await t.pen(circle(x + i * 50, y, 18, 18));
  for (let i = 0; i < 2; i++) await t.pen(circle(x + i * 50, y + 90, 18, 18));
  await t.wait(3300); // read in the background
  assert.equal(await t.page.evaluate(() => npp.workspace.doc.find("Vector").length), 1);
  await t.click("More");
  await t.click("Handwriting on This Page to Text");
  await t.wait(200);
  let s = await t.state();
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].text, "vector space\nbasis");
  await t.click("Undo");
  assert.equal((await t.state()).items.length, 5);
  await done(t);
}

export async function ink_is_visible_while_drawing_and_after() {
  for (const kind of ["New Notebook", "New Whiteboard"]) {
    const t = await start({}, kind);
    const [x, y] = kind === "New Notebook" ? await t.at(100, 130) : [400, 400];
    const near = (color, want) => color.every((v, i) => Math.abs(v - want[i]) < 45);
    for (const [i, [tool, want]] of [["Pen", [30, 30, 30]], ["Marker", [255, 242, 127]]].entries()) {
      await t.click(tool);
      if (tool === "Pen") { await t.click("Pen"); await t.click("Width 6"); }
      const row = y + i * 70, points = line(x, row, x + 300, row);
      await t.mouse("mousePressed", x, row);
      for (const [a, b] of points) await t.mouse("mouseMoved", a, b);
      await t.wait(60);
      const during = await t.color(x + 150, row);
      assert.ok(near(during, want), `${kind}, ${tool}: visible while drawing, ${during}`);
      await t.mouse("mouseReleased", x + 300, row);
      await t.wait(60);
      const after = await t.color(x + 150, row);
      assert.ok(near(after, want), `${kind}, ${tool}: visible afterwards, ${after}`);
      await t.page.evaluate(() => npp.workspace.editor.paint());
      await t.wait(60);
      const again = await t.color(x + 150, row);
      assert.ok(near(again, want), `${kind}, ${tool}: visible after painting again, ${again}`);
    }
    await done(t);
  }
}

export async function page_stays_in_the_middle_when_the_room_changes() {
  const t = await start();
  // In the middle of the room that the favorite pens leave free
  const middle = () => t.page.evaluate(() => { const { editor } = npp.workspace, { view, span, doc } = editor; return [(view.x - span.x) / span.w, (view.scale * doc.pages[0].w) / (span.w - 24)]; });
  assert.deepEqual((await middle()).map((v) => Math.round(v * 100)), [50, 100]);
  await t.click("Pages");
  await t.wait(200);
  assert.deepEqual((await middle()).map((v) => Math.round(v * 100)), [50, 100]);
  await t.click("Pages");
  await t.page.setViewportSize({ width: 800, height: 1280 });
  await t.wait(200);
  assert.deepEqual((await middle()).map((v) => Math.round(v * 100)), [50, 100]);
  assert.ok(await t.page.evaluate(() => { const tools = document.querySelector(".toolbar"); return tools.scrollWidth <= tools.clientWidth && [...tools.querySelectorAll("button")].every((b) => b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().left >= 0); }), "all tools fit upright");
  await done(t);
}

export async function kinds_of_pens_and_straight_marker() {
  const t = await start();
  const [x, y] = await t.at(80, 110);
  const widths = {};
  for (const [i, kind] of ["Ballpoint", "Fountain", "Brush", "Pencil"].entries()) {
    await t.click(kind);
    await t.pen(line(x, y + i * 60, x + 200, y + i * 60).map(([a, b], j) => [a, b, 0.05 + j * 0.045]));
    const item = (await t.state()).items.at(-1);
    widths[item.k] = await t.page.evaluate((id) => { const e = npp.workspace.editor; return e.doc.worldBounds(e.doc.items.find((n) => n.id === id)).h; }, item.id);
  }
  assert.deepEqual((await t.state()).items.map((i) => i.k), ["ball", "fountain", "brush", "pencil"]);
  await t.click("Marker");
  await t.click("Straight");
  await t.pen([[x, y + 260], [x + 60, y + 268], [x + 120, y + 252], [x + 200, y + 262]]);
  assert.equal((await t.state()).items.at(-1).pts.length, 6, "straight");
  await t.click("Straight");
  await t.page.evaluate(() => { npp.settings.holdShapes = true; });
  await t.pen([[x, y + 300], [x + 60, y + 308], [x + 120, y + 292], [x + 200, y + 302]], { hold: 750 });
  assert.equal((await t.state()).items.at(-1).pts.length, 6, "held still");
  await done(t);
}

export async function shapes_and_paper() {
  const t = await start();
  const [x, y] = await t.at(80, 100);
  await t.click("Shape");
  for (const [i, name] of ["Line", "Arrow", "Rectangle", "Ellipse", "Triangle", "Axes"].entries()) {
    await t.click(name);
    if (name === "Rectangle") { await t.click("Fill"); await t.click("Dashed"); }
    const [ax, ay] = [x + (i % 3) * 150, y + Math.floor(i / 3) * 150];
    await t.pen(line(ax, ay, ax + 100, ay + 90));
  }
  const s = await t.state();
  assert.deepEqual(s.items.map((i) => i.s), ["line", "arrow", "rect", "ellipse", "polygon", "axes"]);
  assert.deepEqual(s.items.map((i) => [Boolean(i.f), Boolean(i.d)]), [[false, false], [false, false], [true, true], [true, true], [true, true], [false, true]]);
  await t.click("Pages");
  for (const paper of ["Cornell notes", "Music", "Week planner", "Dots", "Narrow lines"]) {
    await t.click("Page 1 options");
    await t.click("Paper...");
    await t.click(paper, { role: "menuitemcheckbox" });
  }
  assert.equal((await t.state()).pages[0].paper, "narrow");
  await done(t);
}

export async function checklists() {
  const t = await start();
  const [x, y] = await t.at(80, 120);
  await t.click("Text");
  await t.pen([[x, y], [x, y]]);
  await t.click("Checklist");
  await t.page.keyboard.type("Read chapter 3");
  await t.page.keyboard.press("Enter");
  await t.page.keyboard.type("Exercises");
  await t.click("Title");
  await t.click("Bold");
  await t.click("Lasso Select");
  let [item] = (await t.state()).items;
  assert.equal(item.text, "\u2610 Read chapter 3\n\u2610 Exercises");
  assert.ok(item.b && item.size === 24);
  const [bx, by] = await t.at(item.x + 8, item.y + item.size * 1.32 * 1.5);
  await t.wait(500);
  await t.pen([[bx, by], [bx, by]]);
  [item] = (await t.state()).items;
  assert.equal(item.text, "\u2610 Read chapter 3\n\u2611 Exercises", "ticked with a tap");
  await done(t);
}

export async function locked_things_stay() {
  const t = await start({}, "New Whiteboard");
  await t.pen(line(400, 400, 600, 420));
  await t.click("Lasso Select");
  await t.click("Select All");
  await t.click("More for Selection");
  await t.click("Lock");
  await t.click("Eraser");
  await t.pen(line(500, 350, 500, 470));
  await t.click("Lasso Select");
  await t.pen([[350, 350], [650, 350], [650, 480], [350, 480], [350, 355]]);
  let s = await t.state();
  assert.equal(s.items.length, 1, "cannot be erased");
  assert.equal(s.selected.length, 0, "nor caught with the lasso");
  await t.pen([[500, 410], [500, 410]]);
  await t.click("Unlock");
  assert.equal(Boolean((await t.state()).items[0].lock), false);
  await done(t);
}

export async function quick_painting_equals_full_painting() {
  for (const kind of ["New Notebook", "New Whiteboard"]) {
    const t = await start({ scale: 1.5 }, kind);
    await t.click("Hand");
    const result = await t.page.evaluate(async (board) => {
      const { editor } = npp.workspace, { doc } = editor, next = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      let seed = 7;
      const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const page = board ? {} : { p: doc.pages[0].id };
      const stroke = (i) => { const x = random() * 500 + 20, y = random() * 700 + 20, pts = []; for (let k = 0; k < 20; k++) pts.push(x + k * 3 + random() * 6, y + Math.sin(k) * 12, random()); return { id: `s${i}`, t: i % 5 ? "pen" : "marker", k: "fountain", c: ["#1e1e1e", "#d62828", "#ffe600"][i % 3], w: i % 5 ? 2.4 : 14, pts: Float32Array.from(pts), ...page }; };
      doc.add(Array.from({ length: 220 }, (_, i) => stroke(i)));
      doc.add([{ id: "n", t: "note", c: "#1e1e1e", f: "#fff2a8", size: 16, text: "Note", x: 200, y: 200, w: 150, h: 90, ...page }]);
      await next();
      const pixels = () => editor.base.ctx.getImageData(0, 0, editor.base.width, editor.base.height).data;
      const worst = [];
      const compare = (name) => {
        const quick = pixels();
        editor.snapView = null;
        editor.paint();
        const full = pixels();
        let different = 0;
        // Edges are smoothed a little differently, depending on where a painted part ends. Smears are far stronger.
        for (let i = 0; i < full.length; i += 4) if (Math.max(Math.abs(full[i] - quick[i]), Math.abs(full[i + 1] - quick[i + 1]), Math.abs(full[i + 2] - quick[i + 2])) > 80) different++;
        worst.push([name, different]);
      };
      for (const [dx, dy] of [[0, -37.4], [13.3, -80], [-29.7, 55.2], [0, 200], [-3, -3]]) { editor.view = { ...editor.view, x: editor.view.x + dx, y: editor.view.y + dy }; editor.quick(); }
      compare("scrolling");
      doc.remove(new Set(["s3", "s40", "s41", "s100"]));
      await next();
      compare("deleting");
      doc.replace(new Map([["n", { ...doc.items.find((i) => i.id === "n"), x: 300, y: 260 }]]));
      await next();
      compare("moving a note");
      doc.undo(); doc.undo();
      await next();
      compare("undo");
      return worst;
    }, kind === "New Whiteboard");
    for (const [name, different] of result) assert.ok(different < 30, `${kind}, ${name}: ${different} pixels differ`);
    await done(t);
  }
}

export async function preview_while_writing() {
  const t = await start({ shell: tablet });
  const [x, y] = await t.at(80, 160);
  for (let i = 0; i < 3; i++) await t.pen(circle(x + i * 50, y, 18, 18));
  await t.page.waitForSelector(".guide:has-text('vector space')");
  const guide = await t.page.locator(".guide").boundingBox();
  assert.ok(guide.y + guide.height < y - 15 && guide.y > y - 90, "right above the writing");
  await t.click("Recognized text");
  await t.click("vector spare");
  await t.page.waitForSelector(".guide:has-text('vector spare')");
  assert.equal(await t.page.evaluate(() => npp.workspace.doc.find("spare").length), 1, "the correction is remembered for search");
  // Two taps on the writing make text of it, with the correction
  await t.wait(400);
  await t.click("Hand");
  await t.pen([[x + 18, y], [x + 18, y]]);
  await t.pen([[x + 18, y], [x + 18, y]]);
  await t.page.waitForSelector(".toast:has-text('Converted')");
  const s = await t.state();
  assert.deepEqual(s.items.map((i) => i.text), ["vector spare"]);
  assert.equal(await t.page.locator(".guide").count(), 0);
  await done(t);
}

export async function making_room() {
  const t = await start();
  const [x, y] = await t.at(80, 120);
  for (let i = 0; i < 3; i++) await t.pen(line(x, y + i * 60, x + 200, y + i * 60));
  const rows = async () => {
    const { items } = await t.state();
    assert.deepEqual(items.map((i) => i.t), ["pen", "pen", "pen"], JSON.stringify(items.map(({ t: type, s: shape, w, h, w0 }) => [type, shape, w, h, w0])));
    return items.map((i) => Math.round(i.pts[1]));
  };
  const before = await rows(), { view } = await t.state();
  await t.click("Make Room");
  await t.pen(line(x + 300, y + 30, x + 300, y + 130));
  let after = await rows();
  assert.equal(after[0], before[0]);
  assert.ok(Math.abs(after[1] - before[1] - 100 / view.scale) < 2 && Math.abs(after[2] - before[2] - 100 / view.scale) < 2);
  await t.pen(line(x + 300, y + 130, x + 300, y - 200));
  after = await rows();
  assert.ok(after[1] > after[0], "closing a gap stops before the lines touch");
  await done(t);
}

export async function options_are_a_second_row_that_can_be_hidden() {
  const t = await start(), rows = () => t.page.evaluate(() => [document.querySelector(".tools"), document.querySelector(".options")].map((e) => Math.round(e.getBoundingClientRect().height)));
  await t.click("Color #1e66f5");
  const [x, y] = await t.at(100, 260);
  await t.pen(line(x, y, x + 100, y));
  assert.equal((await t.state()).items[0].c, "#1e66f5");
  assert.ok((await rows())[1] > 30, "they stay while writing");
  await t.click("Hide Options");
  assert.equal((await rows())[1], 0);
  await t.click("Marker");
  assert.ok((await rows())[1] > 30, "another tool shows its own");
  await t.click("Hide Tools");
  assert.equal(await t.page.locator(".float:visible").count(), 0, "nothing but the page");
  await t.pen(line(x, y + 40, x + 100, y + 40));
  await t.click("Show Tools");
  assert.equal((await t.state()).items.length, 2);
  await done(t);
}

export async function line_stays_as_it_was_drawn() {
  const t = await start({ scale: 2 });
  for (const count of [60, 420]) {
    const y = count === 60 ? 330 : 520, points = Array.from({ length: count }, (_, i) => [300 + (i * 500) / count, y + Math.sin(i / (count / 20)) * 40, 0.2 + 0.6 * Math.abs(Math.sin(i / 7))]);
    await t.mouse("mousePressed", points[0][0], points[0][1], { force: points[0][2] });
    for (const [x, py, force] of points.slice(1)) await t.mouse("mouseMoved", x, py, { force });
    await t.wait(120);
    const picture = () => t.page.evaluate((top) => {
      const { editor } = npp.workspace, c = document.createElement("canvas");
      [c.width, c.height] = [editor.base.width, 220];
      const x = c.getContext("2d"), at = -(top - 70) * editor.ratio;
      for (const [layer, dx, dy] of [[editor.base, 0, 0], [editor.live, 0, 0], ...(editor.end.on ? [[editor.end, editor.end.x, editor.end.y]] : [])]) x.drawImage(layer, dx, at + dy);
      return Array.from(x.getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 === 0));
    }, y - 53);
    const before = await picture();
    await t.mouse("mouseReleased", points.at(-1)[0], points.at(-1)[1]);
    await t.wait(80);
    const after = await picture(), ink = after.filter((v) => v < 100).length, changed = after.filter((v, i) => Math.abs(v - before[i]) > 60).length;
    assert.ok(ink > 3000 && changed < ink * 0.004, `${changed} of ${ink} pixels changed with ${count} points`);
    if (count > 60) assert.ok((await t.state()).items.at(-1).pts.length / 3 > 300, "long enough to be drawn in parts");
  }
  await done(t);
}

export async function pages_cannot_be_lost() {
  const t = await start();
  await t.click("Hand");
  for (let i = 0; i < 4; i++) await t.pen(line(300, 200, 900, 700, 6));
  await t.wait(700);
  let s = await t.state();
  assert.ok(s.view.y > 0 && s.view.y < 130, `the top of the page is still there, ${s.view.y}`);
  for (let i = 0; i < 9; i++) await t.pen(line(900, 700, 300, 150, 6));
  await t.wait(700);
  s = await t.state();
  const { bottom, middle } = await t.page.evaluate(() => { const { editor } = npp.workspace, all = editor.doc.extent(); return { bottom: editor.toScreen(0, all.y + all.h)[1], middle: Math.abs(editor.view.x - editor.span.middle) }; });
  assert.ok(bottom > s.height * 0.6 && middle < 20, `${bottom} ${middle}`);
  await done(t);
}

export async function small_letters_stay_letters_and_pen_taps_covers() {
  const t = await start();
  const [x, y] = await t.at(150, 150);
  await t.pen(circle(x, y, 14, 14, 20), { hold: 800 });
  assert.equal((await t.state()).items[0].t, "pen", "a small o is no ellipse, even if the pen rests");
  await t.click("Undo");
  await t.click("Cover");
  await t.pen(line(x, y, x + 150, y));
  await t.click("Pen");
  await t.pen([[x + 60, y], [x + 60, y]]);
  assert.deepEqual([(await t.state()).items.length, await t.page.evaluate(() => npp.workspace.doc.revealed.size)], [1, 1], "lifted, without a dot");
  await done(t);
}

export async function dark_by_default_with_readable_ink() {
  const t = await launch({ pinned: false });
  assert.equal(await t.page.evaluate(() => document.documentElement.dataset.theme), "dark");
  await t.click("New Notebook");
  await t.wait(300);
  assert.ok((await t.color(900, 500)).every((v) => v < 60), "dark pages");
  const contrast = await t.page.evaluate(async () => {
    const dots = [...document.querySelectorAll(".options .dot:not(.any)")].map((d) => d.style.background.match(/\d+/g).map(Number));
    const light = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    return dots.map((c) => (light(c) + 0.05) / (light([0, 0, 0]) + 0.05));
  });
  assert.ok(contrast.length > 5 && contrast.every((c) => c >= 6), `contrast of the pens: ${contrast.map((c) => c.toFixed(1))}`);
  // Black of every kind is white there, also one that somebody mixed
  await t.page.evaluate(() => { const { doc } = npp.workspace; doc.add([{ id: "black", t: "pen", p: doc.pages[0].id, w: 14, c: "#000000", k: "liner", pts: [100, 300, 0.5, 200, 300, 0.5, 300, 300, 0.5] }]); });
  await t.wait(400); assert.ok((await t.color(...(await t.at(200, 300)))).every((v) => v > 245));
  await t.click("More");
  await t.click("Dark Mode", { role: "menuitemcheckbox" });
  await t.wait(200);
  assert.ok((await t.color(900, 500)).every((v) => v > 230), "and light with one tap");
  await t.close();
  // Whoever used the first version gets the new look once
  const old = await launch({ pinned: false, shell: () => { if (!localStorage.settings) localStorage.settings = JSON.stringify({ darkPages: false, pen: { k: "ball", c: "#1e1e1e", w: 3.5 } }); } });
  assert.deepEqual(await old.page.evaluate(() => [document.documentElement.dataset.theme, document.body.classList.contains("dark-pages")]), ["dark", true]);
  await done(old);
}

export async function zooming_a_full_board_gets_sharp_in_steps() {
  const t = await start({ scale: 1.5 }, "New Whiteboard");
  const result = await t.page.evaluate(async () => {
    const { editor } = npp.workspace, { doc } = editor, next = () => new Promise((r) => requestAnimationFrame(r));
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    doc.add(Array.from({ length: 3000 }, (_, i) => { const x = random() * 2400 - 400, y = random() * 1700 - 300, pts = []; for (let k = 0; k < 20; k++) pts.push(x + k * 3 + random() * 6, y + Math.sin(k) * 12, 0.5 + random() / 2); return { id: `s${i}`, t: "pen", c: "#1e1e1e", w: 2, k: "pen", pts: new Float32Array(pts) }; }));
    await next(); await next();
    editor.sheet.cost = 100; // as on a slow tablet
    for (let i = 0; i < 10; i++) { editor.zoomAt(editor.view.scale * 1.07, 500, 400); await next(); }
    editor.rest();
    const waiting = editor.sheet.open;
    // Moving on before everything is sharp
    for (let i = 0; i < 4; i++) { editor.view = { ...editor.view, x: editor.view.x - 23, y: editor.view.y + 31 }; editor.quick(); await next(); }
    for (let i = 0; i < 400 && editor.sheet.open; i++) await next();
    const read = () => editor.base.ctx.getImageData(0, 0, editor.base.width, editor.base.height).data, steps = read();
    editor.redraw();
    await next(); await next();
    const all = read();
    let wrong = 0;
    for (let i = 0; i < all.length; i += 4) if (Math.abs(all[i] - steps[i]) > 80) wrong++;
    return [waiting, wrong, all.length / 4];
  });
  assert.ok(result[0] > 1, "tile by tile");
  assert.ok(result[1] < result[2] * 0.0005, `${result[1]} of ${result[2]} pixels differ`);
  await done(t);
}

/** Writing drawn by the threads looks exactly like writing drawn by the page itself, also between other things and in the dark. */
export async function threads_draw_the_same_as_the_page() {
  for (const [kind, dark] of [["New Notebook", false], ["New Whiteboard", true]]) {
    const t = await start({ scale: 1.5, dark }, kind);
    const result = await t.page.evaluate(async (board) => {
      const { editor } = npp.workspace, { doc } = editor, next = () => new Promise((r) => requestAnimationFrame(r)), pages = board ? [null] : [doc.pages[0].id];
      let seed = 11;
      const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), kinds = ["fountain", "ball", "brush", "pencil", "liner", "quill", "dash"], on = pages[0] ? { p: pages[0] } : {};
      const line = (i) => { const x = random() * 480 + 30, y = random() * 560 + 60, pts = []; for (let k = 0; k < 24; k++) pts.push(x + k * 3 + random() * 5, y + Math.sin(k / 2) * 12, random()); return { id: `s${i}`, t: "pen", k: kinds[i % 7], c: ["#1e1e1e", "#d62828", "#1971c2"][i % 3], w: 1 + (i % 4), pts: new Float32Array(pts), ...on }; };
      const items = Array.from({ length: 420 }, (_, i) => line(i));
      items.splice(200, 0, { id: "m", t: "marker", c: "#ffe600", w: 16, pts: new Float32Array([60, 200, 0.5, 400, 210, 0.5]), ...on }, { id: "n", t: "note", c: "#1e1e1e", f: "#fff2a8", size: 16, text: "Between", x: 200, y: 260, w: 150, h: 70, ...on });
      items.push({ id: "c", t: "tape", c: "#4a90ff", w: 22, pts: new Float32Array([100, 400, 0.5, 300, 400, 0.5]), ...on });
      doc.add(items);
      const ready = async () => { await next(); await next(); for (let i = 0; i < 400 && (editor.sheet.open || editor.sheet.orders); i++) await next(); await next(); };
      const pixels = () => { const c = editor.base; return c.ctx.getImageData(0, 0, c.width, c.height).data; };
      const wrong = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 48) n++; return n; };
      let orders = 0;
      const { sheet } = editor, { inkOf } = sheet.work;
      sheet.work.inkOf = (plan) => { const order = inkOf(plan); if (order) orders++; return order; };
      const found = [];
      for (const scale of [1.3, 0.5]) {
        editor.view = { scale, x: 20, y: 40 };
        editor.redraw();
        await ready();
        const threads = pixels();
        sheet.work.inkOf = () => null;
        editor.redraw();
        await ready();
        found.push(wrong(threads, pixels()));
        sheet.work.inkOf = (plan) => { const order = inkOf(plan); if (order) orders++; return order; };
      }
      // A line that is written while the threads are still at work is not lost
      editor.view = { scale: 1.1, x: 10, y: 30 };
      editor.redraw();
      const extra = { ...line(9001), id: "late", w: 9, pts: new Float32Array([40, 300, 0.9, 500, 320, 0.9]) };
      await next();
      doc.add([extra]);
      await ready();
      const quick = pixels();
      editor.redraw();
      await ready();
      return { orders, found, late: wrong(quick, pixels()), size: quick.length };
    }, kind === "New Whiteboard");
    assert.ok(result.orders > 2, `${result.orders} orders for the threads`);
    for (const n of [...result.found, result.late]) assert.ok(n < result.size * 0.0004, `${JSON.stringify(result)} ${kind}`);
    await done(t);
  }
}

/** Where there are no threads, or where they fail, everything is painted all the same. */
export async function painting_works_without_threads() {
  for (const broken of ["missing", "silent"]) {
    const t = await start({ scale: 1.5 }, "New Whiteboard");
    await t.page.evaluate((how) => { const { Worker } = window; if (how === "missing") window.Worker = undefined; else window.Worker = class extends Worker { constructor(url, o) { super(String(url).includes("inkpaint") ? "nothing-there.js" : url, o); } }; }, broken);
    const seen = await t.page.evaluate(async () => {
      const { editor } = npp.workspace, next = () => new Promise((r) => requestAnimationFrame(r));
      editor.doc.add(Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, t: "pen", k: "ball", c: "#1e1e1e", w: 3, pts: new Float32Array([40 + (i % 30) * 20, 60 + Math.floor(i / 30) * 30, 0.5, 52 + (i % 30) * 20, 70 + Math.floor(i / 30) * 30, 0.5]) })));
      editor.view = { scale: 1, x: 0, y: 60 };
      editor.redraw();
      await next(); await next();
      for (let i = 0; i < 500 && (editor.sheet.open || editor.sheet.orders); i++) await next();
      const c = editor.base, d = c.ctx.getImageData(0, 0, c.width, c.height).data;
      let ink = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 90) ink++;
      return [ink, editor.sheet.open];
    });
    assert.ok(seen[0] > 9000 && !seen[1], `${broken}: ${seen}`);
    await t.close();
  }
}
