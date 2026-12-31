// Pinned pieces: a formula, a drawing or a question floats above the page and stays while one
// scrolls, zooms, changes the page or opens another note. A tap leads to where it is from.

import { uid, union } from "./geometry.js";
import { boundsOf, moved, packed } from "./ink.js";
import { preparePdfPicture } from "./pdf.js";
import { BLACK, drawItem, loadImages, onImage } from "./render.js";
import { onSetting, settings } from "./settings.js";
import { store } from "./store.js";
import { h, menu, toast } from "./ui.js";
import { cloned } from "./versions.js";
import { closeWindow, isOpen, toggleWindow } from "./windows.js";

const MOST = 8;

export class Pins {
  constructor(ws) {
    this.ws = ws;
    this.list = [];
    this.draws = new Map();
    onImage(() => this.redraw());
    onSetting((key) => ["darkPages", "theme"].includes(key) && this.redraw());
  }

  async load() {
    const pack = (i) => (i.pts ? { ...i, pts: packed(i.pts) } : i);
    this.list = ((await store.content("pins"))?.list || []).map((p) => ({ ...p, items: p.items.map(pack) }));
  }

  /** `items` as in a document, so that pictures in pins are not cleaned up. */
  save() {
    store.saveContent("pins", { pages: [], items: this.list.flatMap((p) => p.items), list: this.list }).catch((error) => this.ws.app.failed("The pin could not be saved", error));
  }

  add(items, { title = "", page = items[0]?.p || null, at = null } = {}) {
    if (!items.length) return;
    if (this.list.length >= MOST) return toast(`There is room for ${MOST} pins. Close one of them first.`);
    const { doc } = this.ws, box = items.reduce((all, i) => union(all, boundsOf(i)), null), pin = {
      id: uid(), title: title || doc.meta.title, doc: doc.meta.id, page, at: at || box, w: box.w, h: box.h, k: this.ws.editor.view.scale,
      items: cloned(items).map(({ p, g, lock, link, a, ...i }) => moved(i, -box.x, -box.y)),
    };
    this.list = [...this.list, pin];
    this.save();
    this.show();
  }

  remove(id) {
    this.list = this.list.filter((p) => p.id !== id);
    this.draws.delete(id);
    const { [`pin-${id}`]: _, ...rest } = settings.windows;
    settings.windows = rest;
    this.save();
  }

  /** Every pin has its window as long as a note is open. */
  show() {
    if (!this.list.length || this.ws.root.hidden) return;
    // A note that is just being opened has no size yet, and the windows would all lie in its corner
    if (!this.ws.stage.clientWidth) { cancelAnimationFrame(this.waiting); this.waiting = requestAnimationFrame(() => this.show()); return; }
    this.list.forEach((pin, n) => {
      const id = `pin-${pin.id}`;
      if (isOpen(id)) return;
      const k = Math.min(Math.max(0.6, pin.k || 1), 380 / pin.w, 300 / pin.h), w = Math.max(170, pin.w * k + 26), height = Math.max(96, pin.h * k + 66);
      toggleWindow(id, "Pin", { w, h: height, least: [130, 84], right: true, down: n * 34 }, (body) => {
        body.parentNode.classList.add("pin");
        body.parentNode.querySelector("strong").replaceChildren("Pin", h("span", {}, pin.title));
        const canvas = h("canvas", { "aria-label": `Pin from ${pin.title}`, role: "button" });
        body.append(canvas);
        const draw = () => this.draw(canvas, body, pin), size = new ResizeObserver(draw);
        size.observe(body);
        this.draws.set(pin.id, draw);
        let from = null, timer = null;
        canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); from = [e.clientX, e.clientY]; timer = setTimeout(() => { from = null; this.options(pin, e); }, 500); });
        canvas.addEventListener("pointermove", (e) => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) { from = null; clearTimeout(timer); } });
        canvas.addEventListener("pointerup", () => { clearTimeout(timer); if (from) this.go(pin); from = null; });
        canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); clearTimeout(timer); if (from) { from = null; this.options(pin, e); } });
        this.prepare(pin).then(draw, draw);
        return () => { size.disconnect(); this.draws.delete(pin.id); if (this.closing !== true) this.remove(pin.id); };
      }, this.ws.stage);
    });
  }

  /** How much the pins take at the right, so that other windows open beside them. */
  get wide() {
    const all = [...this.ws.stage.querySelectorAll(".window.pin")].map((e) => e.getBoundingClientRect()).filter((r) => r.right > this.ws.stage.clientWidth - 60);
    return all.length ? Math.max(...all.map((r) => r.width)) + 10 : 0;
  }

  /** The windows go when the note is closed; the pins stay for the next one. */
  hide() {
    this.closing = true;
    for (const pin of this.list) closeWindow(`pin-${pin.id}`);
    this.closing = false;
  }

  async prepare(pin) {
    await loadImages(pin.items);
    for (const clip of pin.items.filter((i) => i.t === "clip")) await preparePdfPicture(clip, clip.w * 2).catch(() => {});
  }

  redraw() {
    this.draws.forEach((draw) => draw());
  }

  draw(canvas, body, pin) {
    const ratio = Math.min(3, devicePixelRatio || 1), w = body.clientWidth, height = body.clientHeight;
    if (!w || !height) return;
    const [cw, ch] = [Math.round(w * ratio), Math.round(height * ratio)], ctx = canvas.getContext("2d"), k = Math.min((w - 14) / pin.w, (height - 14) / pin.h, 3) * ratio, dark = settings.darkPages;
    if (canvas.width !== cw || canvas.height !== ch) [canvas.width, canvas.height] = [cw, ch];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = dark ? "#000000" : "#ffffff";
    ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(k, 0, 0, k, 7 * ratio, Math.max(7 * ratio, (ch - pin.h * k) / 2));
    for (const item of pin.items) drawItem(ctx, item, { dark, pixels: k, linked: () => null, ink: BLACK });
  }

  async go(pin) {
    const { ws } = this;
    if (ws.doc?.meta.id !== pin.doc) {
      const meta = await store.doc(pin.doc);
      if (!meta || meta.deleted) return toast("The note of this pin is not there any more.");
      await ws.app.switchTo(pin.doc);
    }
    if (pin.page && !ws.doc.pages.some((p) => p.id === pin.page)) return;
    ws.goTo({ page: pin.page, box: pin.at });
  }

  options(pin, { clientX, clientY }) {
    menu({ getBoundingClientRect: () => new DOMRect(clientX, clientY, 1, 1) }, [
      { icon: "next", label: "Go There", action: () => this.go(pin) },
      { icon: "insert", label: "Put on the Page", action: () => { this.ws.editor.insert(pin.items); this.ws.showTools(); } },
      { icon: "trash", label: "Remove Pin", danger: true, action: () => closeWindow(`pin-${pin.id}`) },
    ]);
  }
}
