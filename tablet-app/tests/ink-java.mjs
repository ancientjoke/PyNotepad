// The pen is drawn twice: by Android while writing, by the page afterwards. Both have to agree.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CALM, penPath, StrokeBuilder, trace } from "../src/ink.js";

const source = new URL("../android/app/src/main/java/app/notepadppp/tablet/InkLine.java", import.meta.url).pathname, folder = mkdtempSync(join(tmpdir(), "ink-"));
writeFileSync(join(folder, "Main.java"), `package app.notepadppp.tablet;
import java.util.*;
public class Main { public static void main(String[] a) { Scanner s = new Scanner(System.in).useLocale(Locale.ROOT); StringBuilder o = new StringBuilder(); int n = s.nextInt();
  InkLine line = new InkLine(a[0], 2.4, Double.parseDouble(a[1]), Double.parseDouble(a[2]), 0.35);
  for (int i = 0; i < n; i++) line.add(s.nextDouble(), s.nextDouble(), s.nextDouble(), s.nextDouble());
  double[] p = line.tail(0, new double[]{}); for (double v : p) o.append(v).append(' '); o.append('\\n');
  InkLine.Outline out = new InkLine.Outline() { void w(String c, double... v) { o.append(c); for (double d : v) o.append(' ').append(d); o.append('\\n'); }
    public void moveTo(double x, double y) { w("m", x, y); } public void lineTo(double x, double y) { w("l", x, y); } public void quadTo(double c, double d, double x, double y) { w("q", c, d, x, y); }
    public void halfCircle(double x, double y, double r, double f) { w("h", x, y, r, f); } public void circle(double x, double y, double r) { w("c", x, y, r); } public void close() { w("z"); } };
  if (a[0].equals("marker")) line.center(p, out); else line.outline(p, out);
  System.out.print(o); } }`);
const quiet = { stdio: ["pipe", "pipe", "ignore"], encoding: "utf8" };
execFileSync("javac", ["-d", folder, source, join(folder, "Main.java")], quiet);
/** A path as points, close enough to measure from. */
const flat = () => { const out = []; let x = 0, y = 0; return { out, moveTo(a, b) { out.push(null, [x = a, y = b]); }, lineTo(a, b) { out.push([x = a, y = b]); }, closePath() {},
  quadraticCurveTo(c, d, a, b) { for (let i = 1; i <= 4; i++) { const t = i / 4, u = 1 - t; out.push([u * u * x + 2 * u * t * c + t * t * a, u * u * y + 2 * u * t * d + t * t * b]); } x = a; y = b; },
  arc(a, b, r, from, to) { for (let i = 0; i <= 12; i++) { const f = from + ((to - from) * i) / 12; out.push([x = a + r * Math.cos(f), y = b + r * Math.sin(f)]); } } }; };
/** How far the filled shape `a` sticks out of the filled shape `b` at most. */
const apart = (a, b) => {
  const parts = [];
  for (const p of b) if (p) parts.at(-1).push(p); else parts.push([]);
  return Math.max(...a.filter(Boolean).map(([x, y]) => {
    let best = Infinity, turns = 0;
    for (const part of parts) part.forEach((p, i) => {
      const q = part[(i + 1) % part.length], dx = q[0] - p[0], dy = q[1] - p[1];
      if (p[1] <= y !== q[1] <= y && p[0] + ((y - p[1]) * dx) / dy > x) turns += dy > 0 ? 1 : -1;
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(p[0] + t * dx - x, p[1] + t * dy - y));
    });
    return turns ? 0 : best;
  }));
};
let compared = 0, off = 0, farthest = 0;
for (const kind of ["ball", "fountain", "brush", "pencil", "liner", "quill", "dash", "marker"]) {
  for (const calm of ["off", "normal", "strong"]) {
    let seed = 11 + kind.length, time = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const samples = Array.from({ length: 160 }, (_, i) => [100 + i * 1.5 + 20 * Math.sin(i / 6) + random(), 80 + 25 * Math.cos(i / 5) + random(), 0.1 + 0.8 * random(), (time += 3 + random() * 6)]);
    const builder = new StrokeBuilder("pen", "#000000", 2.4, { k: kind }, calm);
    for (const sample of samples) builder.add(...sample);
    const { pts } = builder.now(), ops = [];
    (kind === "marker" ? (p, w, path) => trace({ t: "marker", pts: p, w }, path) : (...a) => penPath(...a, true))(pts, 2.4, {
      moveTo: (x, y) => ops.push(["m", x, y]), lineTo: (x, y) => ops.push(["l", x, y]), quadraticCurveTo: (...v) => ops.push(["q", ...v]), closePath: () => ops.push(["z"]),
      arc: (x, y, r, from, to) => { if (to - from > 4) { if (ops.at(-1)?.[0] === "m") ops.pop(); ops.push(["c", x, y, r]); } else ops.push(["h", x, y, r, from]); },
    }, kind);
    const text = execFileSync("java", ["-cp", folder, "app.notepadppp.tablet.Main", kind, ...CALM[calm].map(String)], { ...quiet, input: `${samples.length} ${samples.flat().join(" ")}` });
    const [first, ...rest] = text.trim().split("\n"), theirs = first.trim().split(" ").map(Number), lines = rest.map((l) => l.trim().split(" "));
    assert.equal(theirs.length, pts.length, `${kind}, ${calm}: number of points`);
    theirs.forEach((v, i) => assert.ok(Math.abs(v - pts[i]) < 1e-6, `${kind}, ${calm}: point ${i}`));
    assert.deepEqual(lines.map((l) => l[0]), ops.map((o) => o[0]), `${kind}, ${calm}: shape of the outline`);
    // The page looks the thickness up in a table with 1024 steps, so a thousandth may be between them
    lines.forEach((l, i) => l.slice(1).forEach((v, k) => { const far = Math.abs(Number(v) - ops[i][k + 1]); off = Math.max(off, far); assert.ok(far < 2e-3, `${kind}, ${calm}: ${l} instead of ${ops[i]}`); compared++; }));
    // When the line is done the page leaves out the points that change nothing. Nobody may see that
    if (kind === "marker") continue;
    const loops = Array.from({ length: 200 }, (_, i) => [100 + i * 0.5 + 6 * Math.sin(i / 5), 80 + 9 * Math.cos(i / 4.1), 0.5 + 0.2 * Math.sin(i / 9)]).flat();
    for (const line of [pts, loops]) { const all = flat(), few = flat(); penPath(line, 2.4, all, kind, true); penPath(line, 2.4, few, kind); const far = Math.max(apart(few.out, all.out), apart(all.out, few.out)); farthest = Math.max(farthest, far); assert.ok(far < 0.2, `${kind}, ${calm}: ${far} beside the line`); }
  }
}
console.log(`Android and the page draw the same line (${compared} numbers compared, ${off.toFixed(4)} apart at most; points left out later move the edge by ${farthest.toFixed(3)} at most)`);
