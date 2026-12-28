// The notes in depth of all topics: "ELEC2300 0" -> { week, parts, uses, more }

import { DEPTH_2300 } from "./depth-2300.js";
import { DEPTH_2310 } from "./depth-2310.js";
import { DEPTH_2400 } from "./depth-2400.js";

export const DEPTH = Object.fromEntries([["ELEC2300", DEPTH_2300], ["ELEC2400", DEPTH_2400], ["CSSE2310", DEPTH_2310]].flatMap(([course, list]) => list.map((d, i) => [`${course} ${i}`, d])));
