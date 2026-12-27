// Which tools are in the bar, and in which order
import { icon } from "./icons.js";
import { settings } from "./settings.js";
import { dialog, h, iconButton } from "./ui.js";

export const TOOLS = [];
/** The tools in the order that was chosen. New ones are at their usual place. */
export function orderedTools() {
  const at = (name) => { const i = settings.toolOrder.indexOf(name); return i < 0 ? TOOLS.findIndex(([n]) => n === name) : i; };
  return settings.toolOrder.length ? [...TOOLS].sort((a, b) => at(a[0]) - at(b[0])) : TOOLS;
}

export function chooseTools() {
  const list = h("div", { class: "tool-list" });
  const move = (name, by) => { const names = orderedTools().map(([n]) => n), i = names.indexOf(name), k = i + by; if (k < 0 || k >= names.length) return; [names[i], names[k]] = [names[k], names[i]]; settings.toolOrder = names; show(); };
  const show = () => list.replaceChildren(...orderedTools().map(([name, label], i, all) => h("div", { class: "tool-row" }, h("label", {}, h("input", {
    type: "checkbox", checked: !settings.hiddenTools.includes(name), disabled: name === "pen",
    onchange: (e) => { settings.hiddenTools = e.target.checked ? settings.hiddenTools.filter((t) => t !== name) : [...settings.hiddenTools, name]; },
  }), icon(name), label), iconButton("up", `${label} Earlier`, () => move(name, -1), { disabled: i === 0 }), iconButton("down", `${label} Later`, () => move(name, 1), { disabled: i === all.length - 1 }))));
  show();
  return dialog("Which tools do you use?", list, [["Done", true]]);
}
