// The bars of the screen can be put where one wants them
import assert from "node:assert/strict";
import { launch } from "../helpers.mjs";

const start = async (size = { width: 1280, height: 800 }) => {
  const t = await launch({ ...size, pinned: false });
  t.page.setDefaultTimeout(6000);
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(250);
  t.box = (selector) => t.page.locator(selector).boundingBox();
  t.design = async () => { await t.click("More"); await t.page.locator(".popover button", { hasText: "Design Layout" }).click(); await t.page.locator(".design-panel").waitFor(); };
  t.preset = (name) => t.page.locator(".design-presets").getByRole("button", { name, exact: true }).click();
  t.drag = async (name, x, y) => { const f = await t.page.locator(`.design-frame[aria-label="${name}"]`).boundingBox(), [a, b] = [f.x + f.width / 2, f.y + Math.min(20, f.height / 2)]; await t.page.mouse.move(a, b); await t.page.mouse.down(); await t.page.mouse.move((a + x) / 2, (b + y) / 2, { steps: 5 }); await t.page.mouse.move(x, y, { steps: 6 }); await t.page.mouse.up(); await t.wait(220); };
  t.apart = () => t.page.evaluate(() => {
    const list = [...document.querySelectorAll(".workspace .float:not(.toolbar.vertical), .toolbar.vertical > *, .dock")].filter((e) => e.offsetParent && e.getBoundingClientRect().width).map((e) => ({ c: e.className, r: e.getBoundingClientRect() })), bad = [];
    for (const { c, r } of list) if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(`${c} outside`);
    list.forEach((a, i) => list.slice(0, i).forEach((b) => { if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) bad.push(`${a.c} on ${b.c}`); }));
    return bad;
  });
  return t;
};

export async function the_layout_can_be_designed() {
  const t = await start();
  const usual = await t.box(".toolbar");
  await t.design();
  // To the left edge: it stands up by itself; back up again: it lies
  await t.drag("Tools", 24, 420);
  let tools = await t.box(".toolbar .tools");
  assert.ok(tools.x < 30 && tools.height > tools.width * 3, JSON.stringify(tools));
  assert.deepEqual(await t.apart(), []);
  await t.drag("Tools", 640, 790);
  tools = await t.box(".toolbar .tools");
  assert.ok(tools.width > tools.height * 5 && tools.y > 640, JSON.stringify(tools));
  // Horizontal, vertical and the size with buttons
  await t.drag("Windows", 700, 300);
  await t.page.locator(".design-one").getByRole("button", { name: "Vertical", exact: true }).click();
  let windows = await t.box(".corner-br");
  assert.ok(windows.height > windows.width * 3);
  await t.page.locator(".design-one").getByRole("button", { name: "L", exact: true }).click();
  await t.wait(220);
  assert.ok((await t.box(".corner-br")).height > windows.height * 1.15);
  await t.page.locator(".design-one").getByRole("button", { name: "Shown", exact: true }).click();
  await t.click("Undo Layout Change");
  assert.equal(await t.page.locator(".corner-br.put-away").count(), 0);
  await t.click("Done");
  await t.wait(250);
  assert.deepEqual(await t.apart(), []);
  windows = await t.box(".corner-br");
  assert.ok(Math.abs(windows.x + windows.width / 2 - 700) < 90, "where it was put");
  // The tools still work there, and the menu of one opens where it can be seen
  await t.click("Marker");
  await t.pen([[300, 300], [380, 330]]);
  assert.equal((await t.state()).items.length, 1);
  // Other notes look the same, also after starting again
  await t.page.reload();
  await t.wait(500);
  await t.click("New");
  await t.click("Notebook");
  await t.wait(400);
  assert.ok((await t.box(".toolbar")).y > 600);
  await t.design();
  await t.preset("Classic");
  await t.click("Done");
  await t.click("Pen");
  await t.wait(250);
  assert.deepEqual(await t.box(".toolbar"), usual, "exactly as before");
  assert.deepEqual(t.errors, []);
  await t.close();
}

export async function one_whiteboard_has_its_own_layout() {
  const t = await start();
  await t.design();
  await t.page.locator(".design-head").getByRole("button", { name: "This Whiteboard" }).click();
  await t.preset("Tools Left");
  // With "Cancel" nothing changes
  await t.click("Cancel");
  assert.ok((await t.box(".toolbar")).y < 20);
  await t.design();
  await t.page.locator(".design-head").getByRole("button", { name: "This Whiteboard" }).click();
  await t.preset("Tools Left");
  await t.click("Done");
  await t.wait(250);
  assert.ok((await t.box(".toolbar .tools")).height > 400);
  // All options of all tools fit
  for (const tool of ["Pen", "Eraser", "Shape", "Text", "Cover", "Circuit", "Lasso Select"]) {
    await t.click(tool);
    await t.wait(60);
    assert.deepEqual(await t.apart(), [], tool);
    assert.deepEqual(await t.page.evaluate(() => { const o = document.querySelector(".options"), b = o.getBoundingClientRect(); return [...o.querySelectorAll("button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < b.left - 1 || r.right > b.right + 1); }).map((e) => e.getAttribute("aria-label") || e.textContent); }), [], `options of ${tool}`);
  }
  // Another whiteboard has the usual one
  await t.click("Back");
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  assert.ok((await t.box(".toolbar")).y < 20);
  await t.click("Back");
  await t.page.locator(".card", { hasText: "Whiteboard" }).last().click();
  await t.wait(400);
  const first = await t.box(".toolbar .tools");
  await t.click("Back");
  await t.page.locator(".card", { hasText: "Whiteboard" }).first().click();
  await t.wait(400);
  const second = await t.box(".toolbar .tools");
  assert.notEqual(first.height > 400, second.height > 400, "one of the two stands at the side");
  assert.deepEqual(t.errors, []);
  await t.close();
}

export async function ready_layouts_fit_every_screen() {
  for (const size of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]) {
    const t = await start(size);
    for (const name of ["Mirrored", "Tools Left", "Tools Right", "Tools Below", "All Around", "Small"]) {
      await t.design();
      await t.preset(name);
      await t.click("Done");
      await t.wait(200);
      assert.deepEqual(await t.apart(), [], `${name} ${size.width}`);
      await t.click("Circuit");
      await t.wait(80);
      assert.deepEqual(await t.apart(), [], `${name} ${size.width} with parts`);
      await t.click("Pen");
    }
    // From the settings of the library as well
    assert.deepEqual(t.errors, []);
    await t.close();
  }
}

export async function choosing_and_sorting_tools() {
  const t = await start();
  await t.click("More");
  await t.page.locator(".popover button", { hasText: "Choose Tools" }).click();
  await t.click("Eraser Earlier");
  await t.click("Eraser Earlier");
  await t.page.locator(".tool-row", { hasText: "Note" }).locator("input").click();
  await t.click("Done");
  const names = await t.page.locator(".tools button").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label")));
  assert.deepEqual(names.slice(2, 5), ["Eraser", "Pen", "Marker"]);
  assert.ok(!names.includes("Note"));
  await t.click("Back");
  await t.click("View");
  await t.page.locator(".popover button", { hasText: "Settings" }).click();
  await t.page.locator(".layout-choice [data-preset=below]").click();
  await t.page.locator(".dialog").getByRole("button", { name: "Close" }).click();
  await t.click("New");
  await t.click("Whiteboard");
  await t.wait(300);
  assert.ok((await t.box(".toolbar")).y > 600);
  assert.deepEqual(t.errors, []);
  await t.close();
}

export async function the_hovering_pen_is_not_shown() {
  const t = await start();
  await t.click("Pen");
  const hover = async () => { await t.page.evaluate(() => { const host = document.querySelector(".host"); for (const x of [500, 520]) host.dispatchEvent(new PointerEvent("pointermove", { pointerId: 9, pointerType: "pen", clientX: x, clientY: 400, bubbles: true })); }); return t.page.evaluate(() => [document.querySelectorAll(".cursor:not([hidden])").length, getComputedStyle(document.querySelector(".host")).cursor]); };
  assert.deepEqual(await hover(), [0, "none"]);
  await t.click("More");
  await t.page.locator(".popover button", { hasText: "Show Hovering Pen" }).click();
  const [marks, cursor] = await hover();
  assert.equal(marks, 1);
  assert.notEqual(cursor, "none");
  assert.deepEqual(t.errors, []);
  await t.close();
}
