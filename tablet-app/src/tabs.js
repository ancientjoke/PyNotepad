// Notes that belong together. They stand beside the name of the note that is open, so that one tap
// switches between them. A group stays together until a note is taken out of it.

import { icon } from "./icons.js";
import { settings } from "./settings.js";
import { button, h, iconButton, menu } from "./ui.js";

export const groupOf = (id) => settings.groups.find((g) => g.includes(id)) || [id];

const put = (change) => { settings.groups = change(settings.groups.map((g) => [...g])).filter((g) => g.length > 1); };

/** Puts a note right behind another one. */
export function join(id, other) {
  if (id === other) return;
  put((groups) => {
    const rest = groups.map((g) => g.filter((x) => x !== other)), own = rest.find((g) => g.includes(id));
    if (own) own.splice(own.indexOf(id) + 1, 0, other); else rest.push([id, other]);
    return rest;
  });
}

export const leave = (id) => put((groups) => groups.map((g) => g.filter((x) => x !== id)));

export function shift(id, step) {
  put((groups) => groups.map((g) => {
    const at = g.indexOf(id), to = at + step;
    if (at < 0 || to < 0 || to >= g.length) return g;
    const next = g.filter((x) => x !== id);
    next.splice(to, 0, id);
    return next;
  }));
}

/** The note before or after in the group, round and round; null if it is alone. */
export function beside(id, step) {
  const group = groupOf(id);
  return group.length > 1 ? group[(group.indexOf(id) + step + group.length) % group.length] : null;
}

/** The name of a note and everything beside it. `show` is called when something about it changed. */
export function tabStrip(app, doc, { name, show, side = null, room = Infinity }) {
  const id = doc.meta.id, group = groupOf(id), metas = group.map((other) => (other === id ? doc.meta : app.linked(other, show)?.meta || (app.gone?.has(other) ? false : null)));
  const alive = group.map((other, i) => [other, metas[i]]).filter(([, meta]) => meta !== false && !meta?.deleted);
  // As many as there is room for; the others are in a menu at the end
  const at = alive.findIndex(([other]) => other === id), fits = Math.max(1, Math.min(alive.length, room)), from = Math.max(0, Math.min(at - Math.floor(fits / 2), alive.length - fits)), seen = alive.slice(from, from + fits), rest = alive.filter((entry) => !seen.includes(entry));
  const options = (anchor, other, meta) => menu(anchor, [
    { icon: "board", label: "Open", action: () => app.switchTo(other) }, side && { icon: "split", label: "Show Side by Side", action: () => side(other) }, "-",
    group.indexOf(other) > 0 && { icon: "back", label: "Move Left", action: () => { shift(other, -1); show(); } }, group.indexOf(other) < group.length - 1 && { icon: "next", label: "Move Right", action: () => { shift(other, 1); show(); } },
    { icon: "close", label: `Take "${meta?.title || "it"}" Out`, action: () => { leave(other); show(); } },
  ].filter(Boolean));
  const tab = ([other, meta]) => {
    if (other === id) return name;
    const element = button([meta && meta.kind !== doc.meta.kind && icon(meta.kind), h("span", {}, meta?.title || "...")], () => app.switchTo(other), { class: "tab", "aria-label": `Switch to ${meta?.title || "note"}`, title: meta?.title || "" });
    element.addEventListener("contextmenu", (e) => { e.preventDefault(); options(element, other, meta); });
    return element;
  };
  return h("div", { class: `tabs ${seen.length > 1 ? "many" : ""}`, role: "group", "aria-label": "Notes that belong together" }, seen.map(tab),
    rest.length > 0 && button(`+${rest.length}`, (e) => menu(e.currentTarget, rest.map(([other, meta]) => ({ icon: meta?.kind || "board", label: meta?.title || "...", action: () => app.switchTo(other) }))), { class: "tab more", "aria-label": `${rest.length} More Notes` }),
    iconButton("plus", "Add a Note Beside It", (e) => addMenu(app, e.currentTarget, doc), { class: "tab-add" }));
}

/** Another note next to this one: a new one, or one that is there already. */
async function addMenu(app, anchor, doc) {
  const id = doc.meta.id, group = groupOf(id), docs = (await app.allNotes()).filter((d) => !d.deleted && !d.exam && !group.includes(d.id)).sort((a, b) => b.modified - a.modified);
  const open = (other) => { join(id, other); return app.switchTo(other); }, fresh = (kind) => async () => { const other = await app.makeNote(kind, doc.meta.folder); if (other) await open(other); };
  menu(anchor, [
    { icon: "board", label: "New Whiteboard", action: fresh("board") }, { icon: "notebook", label: "New Notebook", action: fresh("notebook") }, { icon: "code", label: "New Code...", action: fresh("code") },
    docs.length > 0 && "-", ...docs.slice(0, 6).map((d) => ({ icon: d.kind, label: d.title, action: () => open(d.id) })),
    docs.length > 6 && { icon: "search", label: "Another Note...", action: async () => { const chosen = await app.chooseDocument("Which note?", (d) => !d.exam && !group.includes(d.id)); if (chosen?.id) open(chosen.id); } },
  ]);
}
