// Draws writing in a thread of its own, so that the pen never waits for it (see inkers.js).
//
// Asked with { id, w, h, runs }, it answers { id, pictures }: for each run of lines one picture
// with a clear background. A run is { scale, x, y, least, looks, data }: where it lies, below which
// width in pixels a line is only a thin stroke, how its lines look [color, opacity, width, kind],
// and for each line the number of its look, how many points it has, and the points.

import { penPath, ThinLines } from "./penpath.js";

function paint({ w, h, runs }) {
  return runs.map(({ scale, x, y, least, looks, data }) => {
    const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext("2d", { willReadFrequently: true }), thin = new ThinLines(ctx, scale);
    ctx.setTransform(scale, 0, 0, scale, x, y);
    let last = -1;
    for (let i = 0; i < data.length;) {
      const look = data[i], end = i + 2 + data[i + 1] * 3, pts = data.subarray(i + 2, end), [color, alpha, width, kind] = looks[look];
      i = end;
      if (width * scale < least) { thin.add(pts, width, kind, color, alpha); continue; }
      thin.flush();
      if (look !== last) { ctx.fillStyle = color; ctx.globalAlpha = alpha; last = look; }
      ctx.fill(penPath(pts, width, new Path2D(), kind));
    }
    thin.flush();
    return canvas.transferToImageBitmap();
  });
}

self.onmessage = ({ data }) => {
  try {
    const pictures = paint(data);
    self.postMessage({ id: data.id, pictures }, pictures);
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message || error) });
  }
};
