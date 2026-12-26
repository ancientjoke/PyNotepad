// Things that are used again and again: formulas, diagrams, stamps.

import { uid, union } from "./geometry.js";
import { boundsOf, moved, packed } from "./ink.js";
import { store } from "./store.js";
import { cloned } from "./versions.js";

export async function loadElements() {
  return (await store.content("elements"))?.list || [];
}

export async function saveElements(list) {
  const pack = (item) => (item.pts ? { ...item, pts: packed(item.pts) } : item), kept = list.map((e) => ({ ...e, items: e.items.map(pack) }));
  // `items` as in a document, so that pictures in elements are not cleaned up
  await store.saveContent("elements", { pages: [], items: kept.flatMap((e) => e.items), list: kept });
}

export async function addElement(items) {
  const box = items.reduce((all, item) => union(all, boundsOf(item)), null);
  const clean = cloned(items).map(({ p, g, lock, link, ...item }) => moved(item, -box.x, -box.y));
  await saveElements([{ id: uid(), items: clean, w: box.w, h: box.h }, ...(await loadElements())]);
}
