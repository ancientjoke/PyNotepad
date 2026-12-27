// Pieces of PDFs: whole pages or snippets that lie on whiteboards and pages.
//
// A group is a list of items that belong together: the piece itself comes first,
// followed by the notes that were written on it.

import { extractPages, pictureOf } from "./export.js";
import { encloses, grow, uid } from "./geometry.js";
import { boundsOf, moved } from "./ink.js";
import { pdfText } from "./pdf.js";
import { store } from "./store.js";

/** Cut a part (or everything) out of a page of a document. */
export async function cutOut(doc, page, crop = null, { notes = true, source = null } = {}) {
  const area = crop || { x: 0, y: 0, w: page.w, h: page.h };
  if (!page.pdf) return [await pictureOf(doc, page, area)];
  const piece = {
    id: uid(), t: "clip", file: page.pdf.file, page: page.pdf.page, ...(page.pdf.night === undefined ? {} : { night: page.pdf.night }), x: 0, y: 0, w: Math.round(area.w), h: Math.round(area.h),
    words: (await pdfText({ ...page.pdf, crop }).catch(() => "")).slice(0, 5000),
    ...(crop ? { crop } : {}), ...(source ? { src: { doc: source, page: page.id } } : {}),
  };
  const written = notes ? doc.itemsOn(page.id).filter((item) => item.t !== "alt" && encloses(grow(area, 6), boundsOf(item))) : [];
  return [piece, ...written.map((item) => {
    const { p, g, lock, ...rest } = moved(item, -area.x, -area.y);
    return { ...rest, id: uid() };
  })];
}

/** Store only the pages of a borrowed PDF that are really used. */
export async function keepUsedPages(groups, file, blob, name) {
  const mine = groups.map(([piece]) => piece).filter((piece) => piece.file === file);
  const numbers = [...new Set(mine.map((piece) => piece.page))].sort((a, b) => a - b);
  if (!numbers.length) return groups;
  const bytes = await blob.arrayBuffer();
  let small = null;
  try {
    small = await extractPages(bytes, numbers);
  } catch (error) {
    console.warn("The pages could not be taken out, so the whole PDF is kept", error);
  }
  const id = await store.addFile(small ? new Blob([small], { type: "application/pdf" }) : blob, name);
  return groups.map(([piece, ...notes]) => (piece.file === file ? [{ ...piece, file: id, page: small ? numbers.indexOf(piece.page) : piece.page }, ...notes] : [piece, ...notes]));
}

/** Items in groups, so that what lies on a page or picture stays on it. */
export function grouped(items) {
  const bases = items.filter((i) => ["clip", "image", "pdf"].includes(i.t)), groups = new Map(), alone = [];
  for (const base of bases) groups.set(base, [base]);
  for (const item of items) {
    if (groups.has(item)) continue;
    const base = bases.find((b) => encloses(grow(boundsOf(b), 4), boundsOf(item)));
    if (base) groups.get(base).push(item);
    else alone.push([item]);
  }
  return [...groups.values(), ...alone].sort((a, b) => items.indexOf(a[0]) - items.indexOf(b[0]));
}

/** Groups in rows, side by side or below each other, starting at 0, 0. */
export function arranged(groups, layout = "grid", gap = 28) {
  const columns = layout === "row" ? groups.length : layout === "column" ? 1 : Math.ceil(Math.sqrt(groups.length * 1.3));
  const result = [];
  let y = 0;
  for (let i = 0; i < groups.length; i += columns) {
    let x = 0, height = 0;
    for (const group of groups.slice(i, i + columns)) {
      const b = boundsOf(group[0]);
      result.push(...group.map((item) => moved(item, x - b.x, y - b.y)));
      x += b.w + gap;
      height = Math.max(height, b.h);
    }
    y += height + gap;
  }
  return result;
}

/** "1-3, 7" as page indexes. */
export function parsePages(text, count) {
  const pages = new Set();
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const match = part.match(/^(\d+)?(?:([-\u2013])(\d+)?)?$/);
    if (!match) continue;
    const from = Number(match[1] || 1), to = match[2] ? Number(match[3] || count) : from;
    for (let i = Math.max(1, from); i <= Math.min(count, to); i++) pages.add(i - 1);
  }
  return [...pages];
}

/** Page indexes as "1-3, 7". */
export function namePages(pages) {
  const sorted = [...pages].sort((a, b) => a - b), parts = [];
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i++;
    parts.push(from === sorted[i] ? `${from + 1}` : `${from + 1}-${sorted[i] + 1}`);
  }
  return parts.join(", ");
}
