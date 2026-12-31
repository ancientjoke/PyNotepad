// The courses explained in depth, chapter by chapter, for the tests and tools. In the app each course
// has a file of its own (deep-1052.js, ...), which the build turns into JSON, so nothing is read there.

import { readdirSync, readFileSync } from "node:fs";
import { chapter } from "./md.js";

export const read = (folder) => { const at = new URL(`./${folder}/`, import.meta.url); return readdirSync(at).filter((f) => f.endsWith(".md")).sort().map((f, i) => ({ id: `d${i + 1}`, number: i + 1, ...chapter(readFileSync(new URL(f, at), "utf8")) })); };

export const DEEP = { MATH1052: read("1052"), CSSE2310: read("2310") };
