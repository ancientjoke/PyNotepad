// The courses explained in depth, chapter by chapter, for the tests and tools. In the app each course
// has a file of its own (deep-1052.js, ...), which the build turns into JSON, so nothing is read there.

import { readdirSync, readFileSync } from "node:fs";
import { bookChapter, chapter } from "./md.js";

export const read = (folder) => { const at = new URL(`./${folder}/`, import.meta.url); return readdirSync(at).filter((f) => f.endsWith(".md")).sort().map((f, i) => ({ id: `d${i + 1}`, number: i + 1, ...chapter(readFileSync(new URL(f, at), "utf8")) })); };

export const DEEP = { CSSE2010: read("2010"), MATH1052: read("1052"), CSSE2310: read("2310"), ELEC2300: read("2300"), ELEC2400: read("2400") };
/** "The C Programming Language", section by section, for CSSE2310 (see src/cbook.js) */
export const readBook = (folder) => { const at = new URL(`./${folder}/`, import.meta.url); return readdirSync(at).filter((f) => f.endsWith(".md")).sort().map((f) => bookChapter(readFileSync(new URL(f, at), "utf8"))); };
