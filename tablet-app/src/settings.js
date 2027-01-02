// Preferences, kept in localStorage.

const VERSION = 5;
const DEFAULTS = {
  theme: "dark", // dark, light or system
  calm: "off", // how much a line is smoothed: off, light, normal, strong
  touch: "normal", // how firmly one presses: soft, normal, firm, or off for even lines
  side: "left", // where the favorite pens are
  snapMarker: false, // the marker follows lines of text in PDFs
  ahead: true, // show where the pen will be in a moment
  finger: "auto", // draw with a finger: auto (until a pen is used), on, off
  penSeen: false,
  scratch: true, // zigzag over something deletes it
  holdShapes: false, // holding the pen still turns a drawing into a shape
  endless: true, // a new page appears when the last one is used
  darkPages: true,
  motion: true,
  paper: "lined",
  ground: "none", // behind whiteboards: none, dots, grid, lines
  language: (navigator.language || "en-US").replace("_", "-"),
  tool: "pen",
  darkPdf: false, // PDFs keep their own colors on a dark table
  todo: true, // the to-do note on the home screen
  todoCarry: false, // what was not done moves on to today by itself
  quickScreen: true, // the highest refresh rate of the screen
  resume: true, // after a break, open the note that was open
  session: null, // that note: { id, view, at }
  awake: false, // the screen stays on while a note is open
  examPanel: "wide", // the list of questions beside an exam: wide or slim
  penCursor: false, // a mark on the screen where the pen is while it does not touch
  directInk: true, // Android draws the line under the pen
  rail: true, // bookmarks at the side
  map: true, // small overview of a whiteboard
  windows: {}, // where calculator and figures were
  sides: {}, // PDF beside a note: { note: { id, open } }
  groups: [], // notes that stand beside each other: [[id, id], ...]
  lastSide: null,
  sideWidth: 46, // percent
  recentFigures: [], favoriteFigures: [],
  catalogue: { place: "ELEC2300", tab: "learn" }, // what the catalogue shows
  courses: [], hiddenCourses: [], read: {}, solutions: false, detail: false, codeView: "code", cbookAll: true, // courses that were added, and those of the app that are not wanted
  learn: {}, // cards of the catalogue: { key: [how often known, when it comes back] }
  practice: "tasks",
  quick: true, // tapping twice on an empty place opens a menu there
  boxKinds: [], // own kinds of boxes: [id, name, color]
  mark: "ask", // which mark a tap beside a line makes
  ruler: {}, // its last angle
  zoomWrite: {}, // the strip to write large in: how large, and its height
  wheel: {}, // the pen wheel: its two pens and its colors, see quick.js
  dock: false, // favorite pens at the side
  favorites: [
    { tool: "pen", k: "fountain", c: "#1e1e1e", w: 2 }, { tool: "pen", k: "fountain", c: "#1e66f5", w: 2 }, { tool: "pen", k: "fountain", c: "#d62828", w: 2 },
    { tool: "pen", k: "ball", c: "#2e9e44", w: 3.5 }, { tool: "marker", c: "#ffe600", w: 16 },
  ],
  hiddenTools: [],
  toolOrder: [],
  layout: null, // where the bars are, see layout.js; whiteboards can have their own
  lockZoom: false,
  options: true, // show the second row of the toolbar
  preview: true, // show what was recognised above the writing
  covers: true, // notebooks have colored covers in the library
  pen: { k: "fountain", c: "#1e1e1e", w: 2, o: 1, s: 1 }, // o: opacity, s: how much pressure matters
  penWidths: {}, // how thick each kind of pen was the last time
  marker: { c: "#ffe600", w: 16, straight: false, tip: "flat" },
  shape: { s: "line", c: "#1e1e1e", w: 2, fill: false, d: false },
  text: { c: "#1e1e1e", size: 16, b: false },
  note: "#fff2a8",
  eraser: { mode: "stroke", size: 2, markers: false, back: false }, // mode: stroke or part; back: return to the pen
  lasso: "free", // free or box
  tape: { c: "#f2a65a", w: 26, box: false },
  scientific: {}, // calculator: app, settings, variables, data
  arrows: { Computer: true, Diagram: true }, // wires with an arrow at their end
  partsGroup: "Circuit", partsRight: false, // the parts beside a circuit
  numbered: false, // new parts of circuits get names: R1, R2 ...
};

let values = { ...DEFAULTS };
try {
  const stored = JSON.parse(localStorage.getItem("settings") || "{}");
  // Since version 2 the app is dark unless one chooses otherwise
  if (Object.keys(stored).length && (stored.version || 1) < 2) { delete stored.darkPages; delete stored.theme; }
  // Since version 4 a line stays exactly as it was drawn, unless one chooses otherwise
  if ((stored.version || 1) < 4) { delete stored.calm; delete stored.holdShapes; delete stored.snapMarker; }
  // Version 3 brought the floating toolbars
  if ((stored.version || 1) < 3) { delete stored.dock; delete stored.options; delete stored.hiddenTools; }
  // Since version 5 the exams of these courses stand behind further chapters: the marks "read" go with them
  if ((stored.version || 1) < 5) for (const [course, old] of [["ELEC2300", "d18"], ["ELEC2400", "d17"]]) if (stored.read?.[`${course} ${old}`]) { stored.read[`${course} d99`] = 1; delete stored.read[`${course} ${old}`]; }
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
