// Draws pages of PDFs in a thread of its own, so that writing and moving never wait for them.
// Asked with { id, file, blob, page, crop, width, night }, it answers { id, picture }, or
// { id, dom: true } if a page needs something that exists only beside a document.

import "./pdfpaint-setup.js"; // has to come before pdf.js
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const here = (path) => new URL(path, self.location.href).href;
pdfjs.GlobalWorkerOptions.workerSrc = here("pdf.worker.mjs");
let needsDom = false;
const missing = () => { needsDom = true; return "none"; };
/** Some transparent pictures need filters made of SVG. */
class Filters {
  addFilter(maps) { return maps ? missing() : "none"; }
  addHCMFilter() { return "none"; }
  addAlphaFilter() { return missing(); }
  addLuminosityFilter() { return missing(); }
  addHighlightHCMFilter() { return "none"; }
  destroy() {}
}
const ownerDocument = { fonts: self.fonts, createElement: () => new OffscreenCanvas(1, 1) };
const OPTIONS = { cMapUrl: here("cmaps/"), cMapPacked: true, standardFontDataUrl: here("standard_fonts/"), isEvalSupported: false, useWorkerFetch: true, ownerDocument, FilterFactory: Filters };
const open = new Map(); // file -> document, the one used last at the end

async function documentOf(file, blob) {
  let pdf = open.get(file);
  open.delete(file);
  pdf ??= pdfjs.getDocument({ data: await blob.arrayBuffer(), ...OPTIONS }).promise;
  open.set(file, pdf);
  if (open.size > 4) { const [[old, first]] = open; open.delete(old); first.then((d) => d.destroy(), () => {}); }
  return pdf;
}

async function paint({ file, blob, page, crop, width, night }) {
  const source = await (await documentOf(file, blob)).getPage(page + 1), whole = source.getViewport({ scale: 1 }), area = crop || { x: 0, y: 0, w: whole.width, h: whole.height };
  const scale = Math.min(width / area.w, Math.sqrt(16e6 / (area.w * area.h))), canvas = new OffscreenCanvas(Math.max(1, Math.round(area.w * scale)), Math.max(1, Math.round(area.h * scale)));
  needsDom = false;
  await source.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport: source.getViewport({ scale, offsetX: -area.x * scale, offsetY: -area.y * scale }), background: "white" }).promise;
  if (needsDom) return null;
  if (!night) return canvas.transferToImageBitmap();
  const dark = new OffscreenCanvas(canvas.width, canvas.height), ctx = dark.getContext("2d", { alpha: false });
  ctx.filter = "invert(1) hue-rotate(180deg)";
  ctx.drawImage(canvas, 0, 0);
  return dark.transferToImageBitmap();
}

let last = Promise.resolve();
self.onmessage = ({ data }) => {
  last = last.then(async () => {
    try {
      const picture = await paint(data);
      if (picture) self.postMessage({ id: data.id, picture }, [picture]); else self.postMessage({ id: data.id, dom: true });
    } catch (error) {
      self.postMessage({ id: data.id, dom: true, error: String(error?.message || error) });
    }
  });
};
