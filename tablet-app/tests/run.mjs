// Runs all browser tests at the same time and reports what failed.
import { readdir } from "node:fs/promises";
const folder = new URL("./browser/", import.meta.url), only = process.argv[2];
const tests = [];
for (const file of (await readdir(folder)).sort()) {
  const module = await import(new URL(file, folder));
  for (const [name, test] of Object.entries(module)) if (!only || name.includes(only)) tests.push([name, test]);
}
let failed = 0;
const next = async () => {
  while (tests.length) {
    const [name, test] = tests.shift(), start = Date.now();
    try {
      await test();
      console.log(`ok      ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
    } catch (error) {
      failed++;
      console.log(`FAILED  ${name}\n${String(error.stack || error).split("\n").slice(0, 26).join("\n")}`);
    }
  }
};
await Promise.all([next(), next(), next(), next()]);
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
