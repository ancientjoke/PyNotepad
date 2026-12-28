// The courses explained in depth, chapter by chapter. The build turns the texts into JSON (see
// build.mjs), so the app itself reads no files.

import { readdirSync, readFileSync } from "node:fs";
import { chapter } from "./md.js";

const read = (folder) => { const at = new URL(`./${folder}/`, import.meta.url); return readdirSync(at).filter((f) => f.endsWith(".md")).sort().map((f, i) => ({ id: `d${i + 1}`, number: i + 1, ...chapter(readFileSync(new URL(f, at), "utf8")) })); };

export const DEEP = { MATH1052: read("1052") };
