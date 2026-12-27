// Line icons, 24 x 24.
const PATHS = {
  clock: "M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4.500l3 2", play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14",   layout: "M3 4h18v16H3zM3 9h18M8 9v11",   history: "M4 12a8 8 0 102.300-5.700M4 4v4.500h4.500M12 8v4.500l3 2", copy: "M9 8h11v12H9zM5 16V4h11", insert: "M5 3.500h9l5 5v12H5zM12 9v8M8.500 13.500L12 17l3.500-3.500",   dots: "M6 6h.1M12 6h.1M18 6h.1M6 12h.1M12 12h.1M18 12h.1M6 18h.1M12 18h.1M18 18h.1",
  turnright: "M18.500 12a6.500 6.500 0 11-2-4.700M17 3.500v4.200h-4.200",
  sidepdf: "M4 5h16v14H4zM11.500 5v14M6.500 9h2.500M6.500 12h2.500M6.500 15h2.500",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 7m-2 0a2 2 0 104 0 2 2 0 10-4 0M9 17m-2 0a2 2 0 104 0 2 2 0 10-4 0", right: "M5 4v15h14z", diamond: "M12 4l8 8-8 8-8-8z", slanted: "M8 6h12l-4 12H4z", hexagon: "M8 5h8l4.500 7-4.500 7H8l-4.500-7z",
  home: "M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6", minus: "M5 12h14", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", eyeoff: "M4 4l16 16M10 5.8A9 9 0 0112 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 01-3 3.700M6.500 7.700A17 17 0 002.500 12S6 18.500 12 18.500a9 9 0 004-.900",
  gate: "M8 5h4a7 7 0 010 14H8zM3 9h5M3 15h5M19 12h3", wire: "M4 18h7V6h9M4 18m-1.500 0a1.500 1.500 0 103 0 1.500 1.500 0 10-3 0M20 6m-1.500 0a1.500 1.500 0 103 0 1.500 1.500 0 10-3 0", calc: "M6 3.500h12v17H6zM9 7h6M9 11.500h.01M12 11.500h.01M15 11.500h.01M9 14.500h.01M12 14.500h.01M15 14.500h.01M9 17.500h.01M12 17.500h3", columns: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", single1: "M6 4h12v7H6zM6 13h12v7H6z", mark: "M7 4h10v16l-5-4-5 4z", penset: "M5 19l1-4L15 6l3 3-9 9zM14 21h6", rotate: "M19 12a7 7 0 11-2.500-5.400M17 3v4h-4", mirror: "M12 3v18M9 7L3 17h6zM15 7l6 10h-6z", stamp: "M8 5h4a7 7 0 010 14H8z",
  pin: "M9 4h6l-1 6 3 3H7l3-3zM12 13v7", room: "M4 9.5h16M4 14.5h16M12 7V2.500M9.500 5L12 2.500 14.500 5M12 17v4.500M9.500 19l2.500 2.500 2.500-2.500", share: "M12 15V4M8 8l4-4 4 4M6 12H5v8h14v-8h-1", side: "M4 5h16v14H4zM9.500 5v14",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1", table: "M4 5h16v14H4zM4 9.7h16M4 14.3h16M9.3 5v14M14.7 5v14", graph: "M4 4v16h16M6.5 16.5c3 0 3.5-9 6.5-9s3 5 6 5",
  element: "M12 4l2.3 5.2L20 10l-4.2 3.7L17 19.5 12 16.5 7 19.5l1.2-5.8L4 10l5.7-.8z", tools: "M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M10 16v4", hint: "M12 3.5a6 6 0 00-3.5 10.9V17h7v-2.6A6 6 0 0012 3.5zM9.5 20.5h5", turn: "M4 9h11v11H4zM15 4a5 5 0 015 5M18 9.5l2-.5.5-2.5",
  tape: "M3.5 8.5h17v7h-17zM7 8.5v7M10.5 8.5v7M14 8.5v7M17.5 8.5v7", versions: "M8 8h12v12H8zM4 16V4h12", eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.3a2.7 2.7 0 100 5.4 2.7 2.7 0 000-5.4",
  exam: "M6 3.5h9l4 4v13H6zM9 11l1.5 1.5L13.5 9.5M9 16.5h6", next: "M9 5l7 7-7 7", again: "M19 8a7.5 7.5 0 10.5 6M19 4v4h-4", list: "M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01",
  line: "M5 19L19 5", arrow: "M5 19L19 5M11 5h8v8", rect: "M4 6h16v12H4z", ellipse: "M12 6c5 0 8.5 2.7 8.5 6s-3.5 6-8.5 6-8.5-2.7-8.5-6S7 6 12 6", triangle: "M12 5l8.5 14h-17z", axes: "M12 21V3M9 6l3-3 3 3M3 12h18M18 9l3 3-3 3",
  back: "M15 5l-7 7 7 7", close: "M6 6l12 12M18 6L6 18", check: "M5 12.5l4.5 4.5L19 7.5", plus: "M12 5v14M5 12h14",
  more: "M12 5.5v.01M12 12v.01M12 18.5v.01", undo: "M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11h-3", redo: "M16 5l4 4-4 4M20 9H10a5.5 5.5 0 000 11h3",
  pen: "M4 20l1.2-4.6L16.5 4.1a1.6 1.6 0 012.3 0l1.1 1.1a1.6 1.6 0 010 2.3L8.6 18.8 4 20zM14.5 6.2l3.3 3.3",
  marker: "M9 14.5L17 4.5l3.5 3-8.5 9.5zM9 14.5l3 2.5-2 2.5H6l3-5zM4 21h16", eraser: "M9 19.5l-5-5a1.5 1.5 0 010-2.1L12.4 4a1.5 1.5 0 012.1 0l5 5a1.5 1.5 0 010 2.1L11 19.5zM8.2 8.2l7.1 7.1M9 19.5h11",
  lasso: "M12 4.5c-4.7 0-8.5 2.5-8.5 5.8s3.8 5.8 8.5 5.8 8.5-2.5 8.5-5.8S16.7 4.5 12 4.5M7.5 15.3c-1.6.5-2.2 2-1.2 3s2.7.3 2.4 2.7",
  shape: "M4 4.5h9v9H4zM15.5 9.7a5.4 5.4 0 11-6 6", text: "M5 7V5h14v2M12 5v14M9.5 19h5", note: "M5 4.5h14v9.5l-5.5 5.5H5zM19 14h-5.5v5.5",
  snip: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z", hand: "M8 12V6.5a1.4 1.4 0 012.8 0V11M10.8 10.5V4.8a1.4 1.4 0 012.8 0V11M13.6 11V6a1.4 1.4 0 012.8 0v6M16.4 12V8.5a1.4 1.4 0 012.8 0V14c0 4-2.5 7-6.5 7-3.2 0-4.8-1.6-6.2-4.3L4.3 13c-.7-1.5 1.2-2.5 2.2-1.2L8 14",
  laser: "M12 12h.01M12 4v3M12 17v3M4 12h3M17 12h3M6.5 6.5l2 2M15.5 15.5l2 2M17.5 6.5l-2 2M8.5 15.5l-2 2",
  search: "M10.5 4.5a6 6 0 100 12 6 6 0 000-12zM15 15l5 5", pages: "M5 3.5h9v13H5zM9 20.5h10v-13", split: "M4 5h16v14H4zM12 5v14", single: "M4 5h16v14H4z",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15 9.5h.01", camera: "M4 8h4l1.5-2.5h5L16 8h4v11H4zM12 10a3.3 3.3 0 100 6.6 3.3 3.3 0 000-6.6",
  pdf: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 15.5h6", board: "M3.5 5h17v11h-17zM12 16v2M8.5 20.5L12 18l3.5 2.5", notebook: "M6 3.5h13v17H6zM9.5 3.5v17M4 7.5h3M4 12h3M4 16.5h3",
  folder: "M3.5 6h6l2 2.5h9V19h-17z", star: "M12 4l2.4 5.2 5.6.7-4.2 3.9 1.1 5.6L12 16.6l-4.9 2.8 1.1-5.6L4 9.9l5.6-.7z", trash: "M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13M10.5 10.5v6M13.5 10.5v6",
  all: "M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z", settings: "M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h9M17 17h3M15 15v4",
  mic: "M12 4a2.5 2.5 0 00-2.5 2.5v5a2.5 2.5 0 005 0v-5A2.5 2.5 0 0012 4zM6.5 11.5a5.5 5.5 0 0011 0M12 17v3.5", box: "M5 5h14v14H5zM8.5 12l2.5 2.5 4.5-5", dot: "M5 7h.01M5 12h.01M5 17h.01M9 7h11M9 12h11M9 17h11",
  import: "M12 4v11M8 11l4 4 4-4M5 19.5h14", select: "M4 6l1.5 1.5L8 5M4 12.5L5.5 14 8 11.5M4 19l1.5 1.5L8 18M11 6.5h9M11 13h9M11 19.5h9", fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
};

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}
