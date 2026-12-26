// Runs all browser tests and reports what failed. They run in several processes, a few at a
// time in each: node tests/run.mjs [part of a name]
import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const PROCESSES = 3, AT_ONCE = 2;
const folder = new URL("./browser/", import.meta.url), only = process.argv[2] || "", part = process.env.TEST_PART;
const tests = [];
for (const file of (await readdir(folder)).sort()) {
  const module = await import(new URL(file, folder));
  for (const [name, test] of Object.entries(module)) if (name.includes(only)) tests.push([name, test]);
}

if (part === undefined && tests.length > AT_ONCE) {
  const codes = await Promise.all(Array.from({ length: PROCESSES }, (_, i) => new Promise((resolve) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), only], { env: { ...process.env, TEST_PART: String(i) }, stdio: "inherit" }).on("close", resolve);
  })));
  const failed = codes.reduce((sum, code) => sum + code, 0);
  console.log(failed ? `${failed} failed` : `all ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
}

const mine = tests.filter((_, i) => part === undefined || i % PROCESSES === Number(part));
let failed = 0;
const next = async () => {
  while (mine.length) {
    const [name, test] = mine.shift(), start = Date.now();
    try {
      await test();
      console.log(`ok      ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
    } catch (error) {
      failed++;
      console.log(`FAILED  ${name}\n${String(error.stack || error).split("\n").slice(0, 26).join("\n")}`);
    }
  }
};
await Promise.all(Array.from({ length: AT_ONCE }, next));
if (part === undefined) console.log(failed ? `${failed} failed` : `all ${tests.length} passed`);
process.exit(failed);
