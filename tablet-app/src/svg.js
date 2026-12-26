// Turns the lines of an SVG into items that can be moved, colored and erased one by one.
// Nebo and most drawing programs can export SVG.

const COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** An arc of an ellipse as Bézier curves (see the notes on implementation of the SVG standard). */
function arc(x0, y0, rx, ry, turn, large, sweep, x, y) {
  if (!rx || !ry) return [["L", x, y]];
  const phi = (turn * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi), dx = (x0 - x) / 2, dy = (y0 - y) / 2, u = cos * dx + sin * dy, v = cos * dy - sin * dx;
  [rx, ry] = [Math.abs(rx), Math.abs(ry)];
  const grown = Math.sqrt(Math.max(1, (u / rx) ** 2 + (v / ry) ** 2));
  rx *= grown;
  ry *= grown;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u || 1))), cu = (k * rx * v) / ry, cv = (-k * ry * u) / rx;
  const cx = cos * cu - sin * cv + (x0 + x) / 2, cy = sin * cu + cos * cv + (y0 + y) / 2, start = Math.atan2((v - cv) / ry, (u - cu) / rx);
  let sweepAngle = Math.atan2((-v - cv) / ry, (-u - cu) / rx) - start;
  if (sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI;
  if (!sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2) - 1e-9)), step = sweepAngle / parts, h = (4 / 3) * Math.tan(step / 4), at = (a, b) => [cx + rx * a * cos - ry * b * sin, cy + rx * a * sin + ry * b * cos], out = [];
  for (let i = 0; i < parts; i++) {
    const a = start + i * step, b = a + step;
    out.push(["C", ...at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)), ...at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)), ...at(Math.cos(b), Math.sin(b))]);
  }
  return out;
}

/** A path as commands M, L, Q, C and Z with absolute coordinates. */
export function absolute(d) {
  const out = [];
  let [x, y, sx, sy, px, py, last] = [0, 0, 0, 0, 0, 0, ""];
  for (const [, letter, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const kind = letter.toUpperCase(), relative = letter !== kind, size = COUNT[kind];
    // The flags of an arc may be written without a gap: "0 01.5"
    const numbers = kind === "A" ? [...rest.matchAll(/([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([01])[\s,]*([01])[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/gi)].flatMap((m) => m.slice(1).map(Number))
      : (rest.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
    if (kind === "Z") { out.push(["Z"]); [x, y, last] = [sx, sy, "Z"]; continue; }
    for (let i = 0; i + size <= numbers.length; i += size) {
      const v = numbers.slice(i, i + size), [ox, oy] = relative ? [x, y] : [0, 0];
      if (kind === "H") { x = v[0] + ox; out.push(["L", x, y]); }
      else if (kind === "V") { y = v[0] + oy; out.push(["L", x, y]); }
      else if (kind === "A") { const end = [v[5] + ox, v[6] + oy]; out.push(...arc(x, y, v[0], v[1], v[2], v[3], v[4], ...end)); [x, y] = end; }
      else {
        const p = v.map((n, k) => n + (k % 2 ? oy : ox));
        if (kind === "M") { out.push([i ? "L" : "M", ...p]); if (!i) [sx, sy] = p; }
        else if (kind === "S") p.unshift(...(/[CS]/.test(last) ? [2 * x - px, 2 * y - py] : [x, y]));
        else if (kind === "T") p.unshift(...(/[QT]/.test(last) ? [2 * x - px, 2 * y - py] : [x, y]));
        if (kind !== "M") out.push([{ S: "C", T: "Q" }[kind] || kind, ...p]);
        [px, py] = p.slice(-4, -2);
        [x, y] = p.slice(-2);
      }
      last = kind;
    }
  }
  return out;
}

const by = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f];
const times = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
function matrixOf(text) {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, name, inside] of (text || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = (inside.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number), a = ((v[0] || 0) * Math.PI) / 180;
    m = times(m, name === "matrix" && v.length === 6 ? v : name === "translate" ? [1, 0, 0, 1, v[0], v[1] || 0] : name === "scale" ? [v[0], 0, 0, v[1] ?? v[0], 0, 0]
      : name === "rotate" ? times(times([1, 0, 0, 1, v[1] || 0, v[2] || 0], [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]), [1, 0, 0, 1, -(v[1] || 0), -(v[2] || 0)]) : name === "skewX" ? [1, 0, Math.tan(a), 1, 0, 0] : name === "skewY" ? [1, Math.tan(a), 0, 1, 0, 0] : [1, 0, 0, 1, 0, 0]);
  }
  return m;
}

/** A color as #rrggbb with how much of it is seen, or null for none. */
const canvas = () => (canvas.context ??= document.createElement("canvas").getContext("2d"));
function colorOf(text) {
  if (!text || text === "none" || text === "transparent" || /^url/.test(text)) return null;
  const context = canvas();
  context.fillStyle = "#000000";
  context.fillStyle = text === "currentColor" ? "#000000" : text;
  const rgba = context.fillStyle.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  return rgba ? [`#${rgba.slice(1, 4).map((v) => Number(v).toString(16).padStart(2, "0")).join("")}`, Number(rgba[4])] : [context.fillStyle, 1];
}

const outline = (e) => {
  const v = (name) => parseFloat(e.getAttribute(name)) || 0, name = e.localName;
  if (name === "path") return e.getAttribute("d") || "";
  if (name === "line") return `M${v("x1")} ${v("y1")}L${v("x2")} ${v("y2")}`;
  if (name === "rect") return `M${v("x")} ${v("y")}h${v("width")}v${v("height")}h${-v("width")}Z`;
  if (name === "polyline" || name === "polygon") return `M${e.getAttribute("points") || ""}${name === "polygon" ? "Z" : ""}`;
  if (name === "circle" || name === "ellipse") { const rx = name === "circle" ? v("r") : v("rx"), ry = name === "circle" ? v("r") : v("ry"); return `M${v("cx") - rx} ${v("cy")}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`; }
  return "";
};

/** Lines without a filling become pen strokes; filled outlines, such as those of handwriting, stay as they are. */
function strokeOf({ list, fill, line, width, seen }, uid, black) {
  const made = [], shade = (color) => (color === "#000000" ? black : color);
  if (fill && fill[1] * seen[0] > 0.02) {
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [, ...p] of list) for (let i = 0; i < p.length; i += 2) { l = Math.min(l, p[i]); r = Math.max(r, p[i]); t = Math.min(t, p[i + 1]); b = Math.max(b, p[i + 1]); }
    const w = Math.max(0.2, r - l), h = Math.max(0.2, b - t), d = list.map(([c, ...p]) => c + p.map((v, i) => Number((v - (i % 2 ? t : l)).toFixed(2))).join(" ")).join(""), o = fill[1] * seen[0];
    made.push({ id: uid(), t: "fig", own: { w, h, d, f: d, flat: true }, x: l, y: t, w, h, c: shade(fill[0]), w0: 1, ...(o < 0.98 ? { o } : {}) });
  }
  if (line && line[1] * seen[1] > 0.02) {
    let points = [], first = null;
    const end = () => { if (points.length) made.push({ id: uid(), t: line[1] * seen[1] < 0.9 ? "marker" : "pen", ...(line[1] * seen[1] < 0.9 ? {} : { k: "ball" }), c: shade(line[0]), w: Math.max(0.3, Math.min(60, width)), pts: points.flatMap(([x, y]) => [x, y, 0.5]) }); points = []; };
    for (const [c, ...p] of list) {
      const from = points[points.length - 1];
      if (c === "M") { end(); points = [(first = p)]; }
      else if (c === "L") points.push(p);
      else if (c === "Z") { if (first) points.push(first); }
      else {
        const far = Math.hypot(p[p.length - 2] - from[0], p[p.length - 1] - from[1]) + Math.hypot(p[0] - from[0], p[1] - from[1]), steps = Math.max(2, Math.min(24, Math.ceil(far / 3)));
        for (let i = 1; i <= steps; i++) {
          const s = i / steps, u = 1 - s;
          points.push([0, 1].map((k) => (c === "Q" ? u * u * from[k] + 2 * u * s * p[k] + s * s * p[k + 2] : u ** 3 * from[k] + 3 * u * u * s * p[k] + 3 * u * s * s * p[k + 2] + s ** 3 * p[k + 4])));
        }
      }
    }
    end();
  }
  return made;
}

/** { items, pictures: [{ href, x, y, w, h }], skipped } with sizes in units of a page. */
export function readSvg(text, uid, black) {
  const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  if (root.localName !== "svg") throw new Error("This is no SVG.");
  const rules = new Map(), items = [], pictures = [];
  let skipped = 0;
  for (const sheet of root.getElementsByTagName("style")) for (const [, names, body] of sheet.textContent.matchAll(/([^{}]+)\{([^}]*)\}/g)) for (const name of names.split(",")) rules.set(name.trim(), (rules.get(name.trim()) || "") + `;${body}`);
  const units = { mm: 72 / 25.4, cm: 720 / 25.4, in: 72, pt: 1, pc: 12 }, width = (root.getAttribute("width") || "").match(/^([\d.]+)(mm|cm|in|pt|pc)?/), box = (root.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
  const real = width ? Number(width[1]) * (units[width[2]] || 0.75) : 0, scale = box.length === 4 && box[2] > 0 ? (real || box[2] * 0.75) / box[2] : 0.75;

  const walk = (e, matrix, before) => {
    const own = [...(e.getAttribute("class") || "").split(/\s+/).map((c) => rules.get(`.${c}`)), rules.get(e.localName), rules.get(`#${e.id}`), e.getAttribute("style")].filter(Boolean).join(";"), style = { ...before };
    for (const key of ["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "font-size"]) if (e.hasAttribute(key)) style[key] = e.getAttribute(key);
    for (const part of own.split(";")) { const [key, value] = part.split(/:(.*)/s); if (value) style[key.trim()] = value.trim(); }
    if (style.display === "none" || style.visibility === "hidden") return;
    style.seen = (before.seen ?? 1) * (parseFloat(e.getAttribute("opacity") ?? style.opacity) || (e.getAttribute("opacity") === "0" ? 0 : 1));
    delete style.opacity;
    const m = times(matrix, matrixOf(e.getAttribute("transform"))), size = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    if (["defs", "clipPath", "mask", "symbol", "style", "title", "desc", "metadata", "pattern", "marker"].includes(e.localName)) return;
    if (e.localName === "image") {
      const href = e.getAttribute("href") || e.getAttributeNS("http://www.w3.org/1999/xlink", "href") || "", v = (n) => parseFloat(e.getAttribute(n)) || 0, [ax, ay] = by(m, v("x"), v("y")), [bx, by_] = by(m, v("x") + v("width"), v("y") + v("height"));
      if (/^data:image\//.test(href)) pictures.push({ href, x: Math.min(ax, bx), y: Math.min(ay, by_), w: Math.abs(bx - ax), h: Math.abs(by_ - ay) });
      else skipped++;
    } else if (e.localName === "text") {
      const words = e.textContent.replace(/\s+/g, " ").trim(), letter = (parseFloat(style["font-size"]) || 16) * size, first = e.querySelector("tspan[x]"), place = (n) => parseFloat(e.getAttribute(n) ?? first?.getAttribute(n)) || 0, [x, y] = by(m, place("x"), place("y")), color = colorOf(style.fill ?? "#000000");
      if (words && color) items.push({ id: uid(), t: "text", text: words, size: letter, c: color[0] === "#000000" ? black : color[0], x, y: y - letter * 1.05, w: words.length * letter * 0.62 + 8, h: letter * 1.32 });
    } else if (["path", "line", "rect", "polyline", "polygon", "circle", "ellipse"].includes(e.localName)) {
      const list = absolute(outline(e)).map(([c, ...v]) => { const p = []; for (let i = 0; i < v.length; i += 2) p.push(...by(m, v[i], v[i + 1])); return [c, ...p]; });
      const [[, cx, cy] = [], , [, dx, dy] = []] = list, paper = e.localName === "rect" && Math.abs((dx - cx) * (dy - cy)) > 0.9 * (box[2] || 0) * (box[3] || 0) * scale * scale && box[2];
      if (list.length && !paper) items.push(...strokeOf({ list, fill: colorOf(style.fill ?? "#000000"), line: colorOf(style.stroke), width: (parseFloat(style["stroke-width"]) || 1) * size, seen: [style.seen * (parseFloat(style["fill-opacity"]) || 1), style.seen * (parseFloat(style["stroke-opacity"]) || 1)] }, uid, black));
    } else if (e.localName === "use") skipped++;
    else for (const child of e.children) walk(child, m, style);
  };
  walk(root, [scale, 0, 0, scale, 0, 0], {});
  return { items, pictures, skipped };
}
