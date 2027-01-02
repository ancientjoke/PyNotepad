// The courses explained in depth, chapter by chapter, for the tests and tools. In the app each course
// has a file of its own (deep-1052.js, ...), which the build turns into JSON, so nothing is read there.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { bookChapter, chapter, lines } from "./md.js";

/** More versions of a chapter, if there are any: `brief` is short text with all of the working, `code` teaches every coding concept of it. */
const version = (name, at) => (existsSync(at) ? { [name]: lines(readFileSync(at, "utf8")) } : {});
export const read = (folder) => { const at = new URL(`./${folder}/`, import.meta.url); return readdirSync(at).filter((f) => f.endsWith(".md")).sort().map((f, i) => ({ id: `d${parseInt(f, 10)}`, number: i + 1, ...chapter(readFileSync(new URL(f, at), "utf8")), ...version("brief", new URL(`brief/${f}`, at)), ...version("code", new URL(`code/${f}`, at)) })); };

export const DEEP = { CSSE2010: read("2010"), MATH1052: read("1052"), CSSE2310: read("2310"), ELEC2300: read("2300"), ELEC2400: read("2400") };
/** "The C Programming Language", section by section, for CSSE2310 (see src/cbook.js) */
export const readBook = (folder) => { const at = new URL(`./${folder}/`, import.meta.url); return readdirSync(at).filter((f) => f.endsWith(".md")).sort().map((f) => bookChapter(readFileSync(new URL(f, at), "utf8"))); };
