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
let compared = 0, off = 0;
for (const kind of ["ball", "fountain", "brush", "pencil", "liner", "quill", "dash", "marker"]) {
  for (const calm of ["off", "normal", "strong"]) {
    let seed = 11 + kind.length, time = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const samples = Array.from({ length: 160 }, (_, i) => [100 + i * 1.5 + 20 * Math.sin(i / 6) + random(), 80 + 25 * Math.cos(i / 5) + random(), 0.1 + 0.8 * random(), (time += 3 + random() * 6)]);
    const builder = new StrokeBuilder("pen", "#000000", 2.4, { k: kind }, calm);
    for (const sample of samples) builder.add(...sample);
    const { pts } = builder.now(), ops = [];
    (kind === "marker" ? (p, w, path) => trace({ t: "marker", pts: p, w }, path) : penPath)(pts, 2.4, {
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
  }
}
console.log(`Android and the page draw the same line (${compared} numbers compared, ${off.toFixed(4)} apart at most)`);
