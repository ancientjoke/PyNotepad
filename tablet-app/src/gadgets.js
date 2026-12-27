// What is in the tool windows: a calculator and the library of figures.

import { calculate, floatBits, format, fraction, integer, views } from "./calc.js";
import { figure, FIGURES, GROUPS, newFigure } from "./figures.js";
import { drawItem } from "./render.js";
import { settings } from "./settings.js";
import { copyText } from "./shell.js";
import { button, h, iconButton, segments, toast } from "./ui.js";

// Calculator -----------------------------------------------------------------------------

const KEYS = [
  ["sin", "cos", "tan", "(", ")", "\u232b"], ["log", "ln", "e^", "^", "\u221a", "||"], ["7", "8", "9", "/", "\u2220", "j"], ["4", "5", "6", "*", "k", "m"], ["1", "2", "3", "-", "M", "\u00b5"], ["0", ".", "ans", "+", "n", "="],
];
const HEX_KEYS = [["A", "B", "C", "D", "E", "F"], ["7", "8", "9", "/", "<<", "\u232b"], ["4", "5", "6", "*", ">>", "("], ["1", "2", "3", "-", "&", ")"], ["0", "~", "%", "+", "|", "="]];

export function calculator(insert, mode) {
  return (body, home) => {
    const state = settings.calculator || {}, keep = (values) => { Object.assign(state, values); settings.calculator = { ...state, vars: undefined }; };
    const vars = Object.fromEntries((state.saved || []).map(([name, re, im]) => [name, { re, im }]));
    let history = state.history || [];
    const show = () => {
      const machine = mode === "bits", input = h("input", { type: "text", class: "calc-input", spellcheck: false, autocapitalize: "off", autocomplete: "off", "aria-label": "Calculation", value: (machine ? state.lineBits : state.line) || "" });
      const list = h("div", { class: "calc-list" }), hint = h("div", { class: "calc-hint" });
      const top = h("div", { class: "calc-top" }, iconButton("home", "Calculator Home", home), h("b", {}, machine ? "Bits" : "Engineering"), h("span", { class: "space" }));
      const chip = (label, on, action) => button(label, () => { action(); show(); }, { class: on ? "chip on" : "chip" });
      const type = (text) => { const [a, b] = [input.selectionStart, input.selectionEnd]; input.setRangeText(text, a, b, "end"); live(); };
      const erase = () => { const [a, b] = [input.selectionStart, input.selectionEnd]; input.setRangeText("", a === b ? Math.max(0, a - 1) : a, b, "end"); live(); };
      const press = (key) => {
        if (key === "\u232b") erase();
        else if (key === "=") enter();
        else if (/^(sin|cos|tan|log|ln|\u221a)$/.test(key)) type(`${key}(`);
        else type(key);
      };
      const look = () => ({ how: state.eng === false ? "auto" : "eng", polar: state.polar, degrees: state.degrees !== false });
      let live, enter;
      if (machine) {
        const bits = state.bits || 32, base = state.base || 16, table = h("div", { class: "calc-views" }), grid = h("div", { class: "calc-bits" });
        top.append(chip(`${bits} bit`, false, () => keep({ bits: { 8: 16, 16: 32, 32: 64, 64: 8 }[bits] })), chip({ 2: "BIN", 8: "OCT", 10: "DEC", 16: "HEX" }[base], true, () => keep({ base: { 16: 10, 10: 2, 2: 8, 8: 16 }[base], lineBits: "" })));
        let value = 0n;
        const render = () => {
          const v = views(value, bits), row = (name, text) => button([h("span", {}, name), h("b", {}, text)], () => { copyText(text.replaceAll(" ", "")); toast(`${name} copied.`); }, { class: "calc-view" });
          table.replaceChildren(row("HEX", v.hex), row("DEC", v.signed), ...(v.unsigned === v.signed ? [] : [row("Unsigned", v.unsigned)]), row("BIN", v.bin), row("OCT", v.oct), ...(v.float ? [row(bits === 64 ? "Double" : "Float", v.float)] : []), ...(v.char ? [row("ASCII", v.char)] : []));
          grid.replaceChildren(...Array.from({ length: bits }, (_, i) => bits - 1 - i).map((n) => button(String((value >> BigInt(n)) & 1n), () => { value ^= 1n << BigInt(n); input.value = `0x${value.toString(16).toUpperCase()}`; keep({ lineBits: input.value }); render(); }, { class: `${(value >> BigInt(n)) & 1n ? "bit on" : "bit"}${n % 4 === 3 ? " first" : ""}`, title: `Bit ${n}`, "aria-label": `Bit ${n}` })));
        };
        live = () => {
          keep({ lineBits: input.value });
          try {
            // "3.14" means the bits of a floating point number
            const decimal = input.value.trim().match(/^[-+]?\d*\.\d+(?:e[-+]?\d+)?$/i);
            value = decimal && bits >= 32 ? floatBits(Number(decimal[0]), bits) : integer(input.value || "0", base, bits);
            hint.textContent = "";
            render();
          } catch (error) { hint.textContent = error.message; }
        };
        enter = () => { live(); if (!hint.textContent) { input.value = `${{ 2: "0b", 8: "0o", 10: "", 16: "0x" }[base]}${value.toString(base).toUpperCase()}`; keep({ lineBits: input.value }); } };
        body.replaceChildren(top, input, hint, table, grid, h("div", { class: "keys" }, HEX_KEYS.flat().map((k) => button(k, () => press(k), { class: k === "=" ? "main" : /[\dA-F]/.test(k) && k.length === 1 ? "number" : "" }))));
      } else {
        top.append(chip(state.degrees === false ? "RAD" : "DEG", false, () => keep({ degrees: state.degrees === false })), chip("k, m, \u00b5", state.eng !== false, () => keep({ eng: state.eng === false })), chip("r\u2220\u03b8", state.polar, () => keep({ polar: !state.polar })));
        const line = ({ text, re, im }) => {
          const value = { re, im }, result = format(value, look()), exact = im === 0 ? fraction(re) : "";
          return h("div", { class: "calc-line" }, button(text, () => { input.value = text; live(); }, { class: "calc-asked" }), button([exact && h("small", {}, `${exact} = `), result].filter(Boolean), () => { type(im === 0 ? String(Number(re.toPrecision(12))) : `(${format(value)})`); }, { class: "calc-result", title: "Use this result" }),
            iconButton("more", "Result Options", (e) => { e.currentTarget.parentElement.classList.toggle("open"); }), h("div", { class: "calc-more" }, button("Copy", () => { copyText(result); toast("Copied."); }, { class: "chip" }), button("Put on the Page", () => insert(`${text} = ${result}`), { class: "chip" })));
        };
        live = () => {
          keep({ line: input.value });
          try { hint.textContent = input.value.trim() ? `= ${format(calculate(input.value, { ...vars }, state.degrees !== false), look())}` : ""; hint.classList.remove("wrong"); } catch { hint.textContent = ""; }
        };
        enter = () => {
          const text = input.value.trim();
          if (!text) return;
          try {
            const value = calculate(text, vars, state.degrees !== false);
            history = [...history, { text, re: value.re, im: value.im }].slice(-40);
            input.value = "";
            keep({ line: "", history, saved: Object.entries(vars).map(([name, v]) => [name, v.re, v.im]).slice(-40) });
            hint.textContent = "";
            fill();
          } catch (error) { hint.textContent = error.message; hint.classList.add("wrong"); }
        };
        const fill = () => {
          list.replaceChildren(...history.map(line));
          if (!history.length) list.append(h("p", { class: "info" }, "Try 2.2k || 1.2k, 10\u222030 / (3+4j), or R1 = 4.7k"));
          list.scrollTop = list.scrollHeight;
        };
        body.replaceChildren(top, list, input, hint, h("div", { class: "keys" }, KEYS.flat().map((k) => button(k, () => press(k), { class: k === "=" ? "main" : /^[\d.]$/.test(k) ? "number" : "" }))));
        fill();
        if (history.length) top.append(chip("Clear", false, () => { history = []; keep({ history }); }));
      }
      input.addEventListener("input", live);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); enter(); } });
      // The keys below are enough; the keyboard of the tablet would cover half of the screen
      input.inputMode = "none";
      input.setSelectionRange(input.value.length, input.value.length);
      live();
    };
    show();
  };
}

// Figures -------------------------------------------------------------------------------------

export function drawFigureInto(canvas, id, dark, margin = 22) {
  const f = figure(id), ctx = canvas.getContext("2d"), scale = Math.min((canvas.width - margin) / f.w, (canvas.height - margin) / f.h, 2.6), w = f.w * scale, height = f.h * scale;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawItem(ctx, { ...newFigure(id), x: (canvas.width - w) / 2, y: (canvas.height - height) / 2, w, h: height, w0: Math.max(1.6, Math.min(3, scale * 1.4)) }, { dark, pixels: 1 });
}

/** `choose(id)` is called with the figure that should be placed. */
export function figureLibrary(choose, drag) {
  return (body) => {
    let group = settings.figureGroup || "All", query = "";
    const side = h("nav", { class: "figure-side" }), grid = h("div", { class: "figure-grid" }), search = h("input", { type: "search", placeholder: "Search symbols and diagrams", oninput: () => { query = search.value; fill(); } });
    const lists = () => ({ All: FIGURES, Recent: settings.recentFigures.map(figure).filter(Boolean), Favorites: settings.favoriteFigures.map(figure).filter(Boolean), ...Object.fromEntries(GROUPS.map((g) => [g, FIGURES.filter((f) => f.g === g)])) });
    let seen;
    const fill = () => {
      const all = lists(), words = query.toLowerCase().split(/\s+/).filter(Boolean), found = (words.length ? FIGURES : all[group] || FIGURES).filter((f) => words.every((word) => `${f.n} ${f.g} ${f.id}`.toLowerCase().includes(word)));
      side.replaceChildren(...Object.entries(all).map(([name, list]) => button([h("span", { class: "text" }, name), h("span", { class: "count" }, String(list.length))], () => { group = settings.figureGroup = name; query = search.value = ""; fill(); }, { class: name === group && !words.length ? "on" : "" })));
      seen?.disconnect();
      seen = new IntersectionObserver((entries) => { for (const { isIntersecting, target } of entries) if (isIntersecting) { seen.unobserve(target); drawFigureInto(target, target.id_, settings.theme !== "light"); } }, { root: grid, rootMargin: "200px" });
      grid.replaceChildren(...found.map((f) => {
        const canvas = h("canvas", { width: 220, height: 132 }), favorite = settings.favoriteFigures.includes(f.id);
        canvas.id_ = f.id;
        seen.observe(canvas);
        const main = button([canvas, h("span", {}, f.n)], () => {
          settings.recentFigures = [f.id, ...settings.recentFigures.filter((id) => id !== f.id)].slice(0, 16);
          choose(f.id);
        }, { "aria-label": f.n });
        drag?.(main, f.id);
        return h("div", { class: "figure" }, main, iconButton("star", favorite ? `Remove ${f.n} from favorites` : `Add ${f.n} to favorites`, () => { settings.favoriteFigures = favorite ? settings.favoriteFigures.filter((id) => id !== f.id) : [...settings.favoriteFigures, f.id]; fill(); }, { class: favorite ? "on" : "" }));
      }));
      if (!found.length) grid.append(h("p", { class: "info" }, words.length ? "Nothing found." : "Nothing here yet."));
    };
    body.replaceChildren(h("div", { class: "figures" }, side, h("div", { class: "figure-main" }, search, grid)), h("p", { class: "info" }, "Tap a figure and then the page, or drag it there."));
    fill();
    return () => seen?.disconnect();
  };
}
