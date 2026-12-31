// Small windows above the page that can be moved, resized, folded and closed.

import { settings } from "./settings.js";
import { h, iconButton } from "./ui.js";

const open = new Map();

export const isOpen = (id) => open.has(id);
export const closeWindow = (id) => open.get(id)?.close();

/** Open a window, or close it if it is there. `build(body)` fills it and may return what to do on closing. */
export function toggleWindow(id, title, { w, h: height, least = [240, 180], right = false, x = 16, down = 0, aside = 0 }, build, parent) {
  if (open.has(id)) return closeWindow(id);
  const kept = settings.windows[id] || {}, place = { x: kept.x ?? (right ? parent.clientWidth - w - 16 - aside : x), y: kept.y ?? Math.max(120, (parseFloat(getComputedStyle(parent).getPropertyValue("--below")) || 0) + 6) + down, w: kept.w ?? w, h: kept.h ?? height };
  const body = h("div", { class: "window-body" }), handle = h("div", { class: "window-bar" }, h("span", { class: "grip" }), h("strong", {}, title), iconButton("minus", "Fold", () => { root.classList.toggle("folded"); tell(); }), iconButton("close", `Close ${title}`, () => entry.close()));
  const corner = h("span", { class: "corner", "aria-hidden": "true" }), root = h("div", { class: "window", role: "dialog", "aria-label": title }, handle, body, corner);
  const tell = () => dispatchEvent(new Event("layers")); // the pen may not draw where a window is
  let first = true; // a new window is seen as a whole, later one may push it over the edge
  const put = () => {
    const area = parent.getBoundingClientRect();
    place.w = Math.max(least[0], Math.min(place.w, area.width - 16));
    place.h = Math.max(least[1], Math.min(place.h, area.height - 16));
    place.x = Math.max(8, Math.min(place.x, area.width - place.w - 8));
    place.y = Math.max(8, Math.min(place.y, area.height - 60));
    if (first) place.y = Math.max(8, Math.min(place.y, area.height - place.h - 8));
    first = false;
    Object.assign(root.style, { transform: `translate(${place.x}px, ${place.y}px)`, width: `${place.w}px`, height: `${place.h}px` });
  };
  const drag = (element, move) => {
    let from = null;
    element.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; e.preventDefault(); element.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, ...{ ox: place.x, oy: place.y, ow: place.w, oh: place.h } }; });
    element.addEventListener("pointermove", (e) => { if (from) { move(from, e.clientX - from.x, e.clientY - from.y); put(); } });
    for (const type of ["pointerup", "pointercancel"]) element.addEventListener(type, () => { if (from) { from = null; settings.windows = { ...settings.windows, [id]: { ...place } }; tell(); } });
  };
  drag(handle, (f, dx, dy) => { place.x = f.ox + dx; place.y = f.oy + dy; });
  drag(corner, (f, dx, dy) => { place.w = f.ow + dx; place.h = f.oh + dy; });
  const entry = { close: () => { open.delete(id); root.remove(); removeEventListener("resize", put); left?.(); tell(); } };
  open.set(id, entry);
  parent.append(root);
  put();
  addEventListener("resize", put);
  // What is inside can ask for a window that lies or stands
  // For reading: as large as the screen, and back
  let small = null;
  body.addEventListener("growwindow", () => { if (small) { Object.assign(place, small); small = null; } else { small = { ...place }; Object.assign(place, { x: 8, y: 8, w: 1e5, h: 1e5 }); } root.classList.toggle("large", Boolean(small)); put(); tell(); });
  body.addEventListener("turnwindow", (e) => { [place.w, place.h] = e.detail.wide ? [Math.max(place.w, 780), 440] : [Math.min(place.w, 400), 800]; put(); settings.windows = { ...settings.windows, [id]: { ...place } }; tell(); });
  const left = build(body, () => entry.close());
  tell();
  return entry;
}
