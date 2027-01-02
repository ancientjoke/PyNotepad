// Runs the built app in Chromium and drives it with pen, fingers and palm.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { inflateSync } from "node:zlib";

const { chromium } = createRequire(import.meta.url)("playwright");
const WWW = process.env.WWW || new URL("../www", import.meta.url).pathname; // WWW: another build, for example to measure
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png" };

/** The single pixel of a 1x1 PNG. */
function pngPixel(png) {
  const parts = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  return [...inflateSync(Buffer.concat(parts)).subarray(1, 4)];
}

export async function launch({ width = 1280, height = 800, scale = 1, shell = null, dark = false, pinned = true, resume = false, material = false } = {}) {
  const server = createServer(async (request, response) => {
    let path = decodeURIComponent(new URL(request.url, "http://x").pathname);
    if (path === "/") path = "/index.html";
    try {
      // Material that comes with the app: only for the tests about it. `material` can be an own one: { path: content }
      if (path.startsWith("/material/") && material !== true) { const own = (material || { "index.json": "{}" })[path.slice(10)]; if (own === undefined) throw new Error("none"); return void response.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" }).end(own); }
      const body = await readFile(WWW + path);
      response.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(process.env.CHROME_ARGS?.split(" ") || [])] });
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, deviceScaleFactor: scale, acceptDownloads: true, colorScheme: dark ? "dark" : "light" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.stack || String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  // Most tests want light pages, so that colors are easy to compare
  if (pinned) await page.addInitScript(() => { if (!localStorage.settings) localStorage.settings = JSON.stringify({ options: true, theme: "light", darkPages: false, version: 4 }); });
  // Most tests that load the page again want to see the library
  if (!resume) await page.addInitScript(() => { const s = JSON.parse(localStorage.settings || '{"version":4}'); localStorage.settings = JSON.stringify({ ...s, resume: false }); });
  if (shell) await page.addInitScript(shell);
  const url = `http://localhost:${server.address().port}/`;
  await page.goto(url);
  await page.waitForSelector(".grid > *");
  const cdp = await context.newCDPSession(page);
  const wait = (ms) => page.waitForTimeout(ms);

  const mouse = (type, x, y, extra = {}) => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "pen", force: 0.5, ...extra });
  /** Draw with the pen along points [x, y, pressure]. */
  const pen = async (points, { hold = 0, ...extra } = {}) => {
    await mouse("mousePressed", points[0][0], points[0][1], { force: points[0][2] ?? 0.5, ...extra });
    for (const [x, y, force = 0.5] of points.slice(1)) await mouse("mouseMoved", x, y, { force, ...extra });
    if (hold) await wait(hold);
    const [x, y] = points[points.length - 1];
    await mouse("mouseReleased", x, y, extra);
  };
  const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y, radius = 10], id) => ({ x, y, id, radiusX: radius, radiusY: radius })) });
  const finger = async (points) => {
    await touch("touchStart", [points[0]]);
    for (const p of points.slice(1)) await touch("touchMove", [p]);
    await touch("touchEnd", []);
  };
  /** What is in the open document. */
  const state = () => page.evaluate(() => {
    const { editor } = npp.workspace, { doc } = editor;
    return {
      items: doc.items.map((i) => (i.pts ? { ...i, pts: Array.from(i.pts) } : i)), pages: doc.pages, rects: [...doc.rects.values()], view: editor.view, title: doc.meta.title,
      selected: [...editor.selection], undo: doc.undoStack.length, tool: editor.tool, width: editor.width, height: editor.height,
    };
  });
  /** Screen position of a point on a page. */
  const at = async (x, y, index = 0) => page.evaluate(([px, py, i]) => {
    const { editor } = npp.workspace, o = editor.doc.isBoard ? { x: 0, y: 0 } : editor.doc.rects.get(editor.doc.pages[i].id);
    const box = editor.host.getBoundingClientRect(), [sx, sy] = editor.toScreen(px + o.x, py + o.y);
    return [sx + box.left, sy + box.top];
  }, [x, y, index]);
  /** Color on the screen, [r, g, b]. */
  const color = async (x, y) => {
    const picture = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }, scale: "css" });
    return pngPixel(picture);
  };
  const click = (name, options = {}) => page.getByRole(options.role || "button", { name, exact: options.exact ?? true }).first().click();
  const close = async () => { await browser.close(); server.close(); };
    const choose = async (action, files) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), action()]);
    await chooser.setFiles(files);
  };
  return { choose, color, page, context, cdp, errors, wait, pen, mouse, touch, finger, state, at, click, close, url };
}

export const line = (ax, ay, bx, by, n = 20) => Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
export const circle = (x, y, rx, ry, n = 40) => Array.from({ length: n + 1 }, (_, i) => [x + rx * Math.cos((i / n) * 2 * Math.PI), y + ry * Math.sin((i / n) * 2 * Math.PI)]);
