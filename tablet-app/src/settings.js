// Preferences, kept in localStorage.

const DEFAULTS = {
  finger: "auto", // draw with a finger: auto (until a pen is used), on, off
  penSeen: false,
  scratch: true, // zigzag over something deletes it
  holdShapes: true, // holding the pen still turns a drawing into a shape
  endless: true, // a new page appears when the last one is used
  darkPages: false,
  motion: true,
  paper: "lined",
  language: (navigator.language || "en-US").replace("_", "-"),
  tool: "pen",
  options: true, // show the options of the chosen tool
  pen: { k: "fountain", c: "#1e1e1e", w: 2 },
  marker: { c: "#ffe600", w: 16, straight: false },
  shape: { s: "line", c: "#1e1e1e", w: 2, fill: false, d: false },
  text: { c: "#1e1e1e", size: 16, b: false },
  note: "#fff2a8",
  eraser: { mode: "stroke", size: 2, markers: false }, // mode: stroke or part
  lasso: "free", // free or box
  tape: { c: "#f2a65a", w: 26, box: false },
};

let values = { ...DEFAULTS };
try {
  values = { ...values, ...JSON.parse(localStorage.getItem("settings") || "{}") };
} catch { /* damaged settings: start with the defaults */ }

const listeners = new Set();
export const settings = new Proxy(values, {
  set(target, key, value) {
    target[key] = value;
    localStorage.setItem("settings", JSON.stringify(target));
    listeners.forEach((listener) => listener(key, value));
    return true;
  },
});
export const onSetting = (listener) => (listeners.add(listener), () => listeners.delete(listener));
