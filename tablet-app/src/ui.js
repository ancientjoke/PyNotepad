// Small building blocks for the interface.

import { icon } from "./icons.js";

export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false || value === null) continue;
    if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else if (key === "class") element.className = value;
    else if (key === "style") Object.assign(element.style, value);
    else if (key in element && key !== "list") element[key] = value;
    else element.setAttribute(key, value);
  }
  element.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return element;
}

/** Scroll a box so that something in it can be seen. Unlike scrollIntoView, nothing around it moves. */
export function reveal(element, box) {
  if (!element || !box) return;
  const e = element.getBoundingClientRect(), b = box.getBoundingClientRect();
  if (e.top < b.top) box.scrollTop -= b.top - e.top; else if (e.bottom > b.bottom) box.scrollTop += Math.min(e.bottom - b.bottom, e.top - b.top);
  if (e.left < b.left) box.scrollLeft -= b.left - e.left + 6; else if (e.right > b.right) box.scrollLeft += e.right - b.right + 6;
}

export const button = (label, action, props = {}) => h("button", { type: "button", onclick: action, ...props }, label);

/** A button with a picture; its name is there for screen readers and as a hint. */
export const iconButton = (name, label, action, props = {}) =>
  button(icon(name), action, { "aria-label": label, title: label, ...props, class: `round ${props.class || ""}`.trim() });

/** A few choices side by side of which one is active. */
/** "V_CE" with a small CE: for texts with the names of electrical quantities. */
export const withSubs = (text) => String(text).split(/(?<![\w\\])([A-Za-z\u0370-\u03ff\u2207]_[A-Za-z0-9]{1,5})(?![\w(])/).map((part, i) => (i % 2 ? [part[0], h("sub", {}, part.slice(2))] : part)).flat();

export const segments = (choices, current, choose) => h("div", { class: "segments", role: "group" }, choices.map(([value, label]) =>
  button(label, () => choose(value), { class: value === current ? "on" : "", "aria-pressed": String(value === current) })));

export const time = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

// Everything that lies on top, so that Back closes it first
const layers = [];
export function closeTop() {
  const top = layers[layers.length - 1];
  top?.close();
  return Boolean(top);
}

export function layer(element, close) {
  const entry = {
    close: () => {
      const index = layers.indexOf(entry);
      if (index < 0) return;
      layers.splice(index, 1);
      element.remove();
      dispatchEvent(new Event("layers"));
      close?.();
    },
  };
  layers.push(entry);
  document.body.append(element);
  dispatchEvent(new Event("layers"));
  return entry;
}

/** A panel next to a button. `build(close)` returns what is in it. */
export function popover(anchor, build) {
  const panel = h("div", { class: "popover", role: "dialog" });
  const cover = h("div", { class: "cover", onpointerdown: (e) => { if (e.target === cover) { e.preventDefault(); entry.close(); } } }, panel);
  const entry = layer(cover);
  panel.append(...[build(entry.close)].flat());
  const from = anchor.getBoundingClientRect(), size = { width: panel.offsetWidth, height: panel.offsetHeight }; // unlike the rectangle, not affected by the animation
  const below = from.bottom + 6 + size.height <= innerHeight - 8;
  panel.style.left = `${Math.max(8, Math.min(from.left, innerWidth - size.width - 8))}px`;
  panel.style.top = `${below ? from.bottom + 6 : Math.max(8, from.top - size.height - 6)}px`;
  return entry;
}

/** Entries: { label, icon, action, checked, disabled, danger }, "-" for a line, or an element. */
export function menu(anchor, entries) {
  return popover(anchor, (close) => entries.filter(Boolean).map((entry) => {
    if (entry === "-") return h("hr");
    if (entry instanceof Node) return entry;
    return button(entry.icon ? [icon(entry.icon), entry.label] : entry.label, () => { close(); entry.action(); }, {
      class: `entry${entry.danger ? " danger" : ""}`, disabled: entry.disabled,
      ...(entry.checked === undefined ? {} : { role: "menuitemcheckbox", "aria-checked": String(entry.checked) }),
    });
  }));
}

/** Resolves to the chosen value, or null if the dialog was closed. */
export function dialog(title, body, choices = [["Cancel", null], ["OK", true]], look = "") {
  return new Promise((resolve) => {
    let result = null;
    const box = h("form", { class: `dialog ${look}`, role: "dialog", "aria-label": title },
      h("h2", {}, title), h("div", { class: "content" }, body),
      h("div", { class: "choices" }, choices.map(([label, value], i) => {
        const main = i === choices.length - 1;
        return h("button", { type: main ? "submit" : "button", class: main ? "main" : "", onclick: main ? undefined : () => { result = value; entry.close(); } }, label);
      })));
    box.addEventListener("submit", (e) => { e.preventDefault(); result = choices[choices.length - 1][1]; entry.close(); });
    const entry = layer(h("div", { class: "cover shade" }, box), () => resolve(result));
    (box.querySelector("input, select") || box.querySelector(".main"))?.focus();
    const content = box.querySelector(".content"), hint = () => box.classList.toggle("longer", content.scrollHeight - content.clientHeight - content.scrollTop > 6);
    content.addEventListener("scroll", hint);
    hint();
  });
}

export async function askText(title, value = "", props = {}) {
  const input = h("input", { type: "text", value, ...props });
  const answer = dialog(title, input);
  input.select();
  return (await answer) ? input.value.trim() : null;
}

let toastTimer;
export function toast(message, action) {
  document.querySelector(".toast")?.remove();
  clearTimeout(toastTimer);
  const element = h("div", { class: "toast", role: "status" }, message);
  if (action) element.append(button(action.label, () => { element.remove(); action.action(); }));
  document.body.append(element);
  toastTimer = setTimeout(() => element.remove(), action ? 7000 : 3500);
}

export function pickFiles(accept, multiple = true, capture = false) {
  return new Promise((resolve) => {
    const input = h("input", { type: "file", accept, multiple, style: { display: "none" } });
    if (capture) input.setAttribute("capture", "environment");
    input.addEventListener("change", () => { resolve([...input.files]); input.remove(); });
    input.addEventListener("cancel", () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

const COLORS = [
  "#1e1e1e", "#6b7280", "#d62828", "#f77f00", "#ffe600", "#2e9e44", "#0e9f9a", "#1e66f5",
  "#4aa3ff", "#7c3aed", "#d946ef", "#8b5e34", "#fff2a8", "#ffd6d6", "#d7f5d0", "#cfe8ff",
];

export function palette(current, choose) {
  const custom = h("input", { type: "color", value: current, "aria-label": "Other color", oninput: () => choose(custom.value) });
  return h("div", { class: "palette" }, COLORS.map((color) => button("", () => choose(color), {
    class: color === current ? "color on" : "color", style: { background: color }, "aria-label": `Color ${color}`,
  })), custom);
}

/** A row of colors with room for any other one. */
export function colorDots(colors, current, choose, look) {
  const other = !colors.includes(current);
  return h("div", { class: "dots-row" }, colors.map((color) => button("", () => choose(color), {
    class: color === current ? "dot on" : "dot", style: { background: look(color) }, "aria-label": `Color ${color}`, "aria-pressed": String(color === current),
  })), button("", (e) => popover(e.currentTarget, (close) => palette(current, (c) => { choose(c); close(); })), {
    class: other ? "dot any on" : "dot any", style: other ? { background: look(current) } : {}, "aria-label": "Other colors",
  }));
}

export function slider(label, value, min, max, step, change) {
  const shown = h("output", {}, String(value));
  return h("label", { class: "slider" }, label,
    h("input", { type: "range", min, max, step, value, oninput: (e) => { shown.textContent = e.target.value; change(Number(e.target.value)); } }), shown);
}
