// Preferences, kept in localStorage.

const VERSION = 3;
const DEFAULTS = {
  theme: "dark", // dark, light or system
  calm: "normal", // how much a line is smoothed: off, light, normal, strong
  touch: "normal", // how firmly one presses: soft, normal, firm, or off for even lines
  side: "left", // where the favorite pens are
  snapMarker: true, // the marker follows lines of text in PDFs
  finger: "auto", // draw with a finger: auto (until a pen is used), on, off
  penSeen: false,
  scratch: true, // zigzag over something deletes it
  holdShapes: true, // holding the pen still turns a drawing into a shape
  endless: true, // a new page appears when the last one is used
  darkPages: true,
  motion: true,
  paper: "lined",
  language: (navigator.language || "en-US").replace("_", "-"),
  tool: "pen",
  darkPdf: false, // PDFs keep their own colors on a dark table
  directInk: true, // Android draws the line under the pen
  rail: true, // bookmarks at the side
  map: true, // small overview of a whiteboard
  windows: {}, // where calculator and figures were
  recentFigures: [], favoriteFigures: [],
  dock: false, // favorite pens at the side
  favorites: [
    { tool: "pen", k: "fountain", c: "#1e1e1e", w: 2 }, { tool: "pen", k: "fountain", c: "#1e66f5", w: 2 }, { tool: "pen", k: "fountain", c: "#d62828", w: 2 },
    { tool: "pen", k: "ball", c: "#2e9e44", w: 3.5 }, { tool: "marker", c: "#ffe600", w: 16 },
  ],
  hiddenTools: [],
  lockZoom: false,
  options: true, // show the second row of the toolbar
  preview: true, // show what was recognised above the writing
  covers: true, // notebooks have colored covers in the library
  pen: { k: "fountain", c: "#1e1e1e", w: 2 },
  marker: { c: "#ffe600", w: 16, straight: false },
  shape: { s: "line", c: "#1e1e1e", w: 2, fill: false, d: false },
  text: { c: "#1e1e1e", size: 16, b: false },
  note: "#fff2a8",
  eraser: { mode: "stroke", size: 2, markers: false, back: false }, // mode: stroke or part; back: return to the pen
  lasso: "free", // free or box
  tape: { c: "#f2a65a", w: 26, box: false },
};

let values = { ...DEFAULTS };
try {
  const stored = JSON.parse(localStorage.getItem("settings") || "{}");
  // Since version 2 the app is dark unless one chooses otherwise
  if (Object.keys(stored).length && (stored.version || 1) < 2) { delete stored.darkPages; delete stored.theme; }
  // Version 3 brought the floating toolbars
  if ((stored.version || 1) < 3) { delete stored.dock; delete stored.options; delete stored.hiddenTools; }
  values = { ...values, ...stored, version: VERSION };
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
