// Puts the finished web part of the app into www/.
import { build } from "esbuild";
import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";

const out = new URL("./www/", import.meta.url).pathname, here = new URL("./", import.meta.url).pathname;
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({ entryPoints: [`${here}src/maths.js`], bundle: true, format: "esm", minify: true, target: "chrome100", outfile: `${out}maths.js`, logLevel: "warning", legalComments: "none" });
const { typeset } = await import(`${out}maths.js`), { withFormulas } = await import(`${here}src/catalog/art.js`), json = (value) => `JSON.parse(${JSON.stringify(JSON.stringify(value))})`;
/** Figures and illustrations with their formulas are worked out here, not on the tablet at each start. */
const figures = {
  name: "figures",
  setup: ({ onLoad }) => {
    onLoad({ filter: /src\/catalog\/all\.js$/ }, async ({ path }) => ({ contents: `export const FIGURES = ${json((await import(path)).FIGURES)};` }));
    onLoad({ filter: /src\/catalog\/deep-\d+\.js$/ }, async ({ path }) => ({ contents: `export const CHAPTERS = ${json((await import(path)).CHAPTERS)};` }));
    onLoad({ filter: /src\/catalog\/cbook\.js$/ }, async ({ path }) => ({ contents: `export const PARTS = ${json((await import(path)).PARTS)};` }));
    onLoad({ filter: /src\/catalog\/illustrations\.js$/ }, async ({ path }) => ({ contents: `export const ILLUSTRATIONS = ${json(withFormulas((await import(path)).ILLUSTRATIONS, typeset))};` }));
  },
};
// What is needed only sometimes, such as the catalogue, is in files of its own ("more-...")
await build({
  entryPoints: [`${here}src/app.js`], bundle: true, splitting: true, format: "esm", minify: true, target: "chrome100", outdir: out, chunkNames: "more-[name]-[hash]", plugins: [figures], logLevel: "warning", legalComments: "none",
});
await build({ entryPoints: [`${here}src/pdfpaint.js`], bundle: true, format: "esm", minify: true, target: "chrome100", outfile: `${out}pdfpaint.js`, logLevel: "warning", legalComments: "none" });
await cp(`${here}src/index.html`, `${out}index.html`);
await cp(`${here}src/style.css`, `${out}style.css`);
await cp(`${here}src/logo.png`, `${out}logo.png`);
await cp(`${here}src/fonts`, `${out}fonts`, { recursive: true });
// Course material that is part of the app, if there is any (see README). It is not in the repository.
const packs = [];
for (const course of await readdir(`${here}material`).catch(() => [])) { await cp(`${here}material/${course}`, `${out}material/${course}`, { recursive: true }); packs.push(course); }
await mkdir(`${out}material`, { recursive: true });
await writeFile(`${out}material/index.json`, JSON.stringify({ courses: packs }));
await cp(`${here}../notepadplusplusplus.png`, `${out}icon.png`);
const pdfjs = `${here}node_modules/pdfjs-dist/`;
await cp(`${pdfjs}legacy/build/pdf.worker.min.mjs`, `${out}pdf.worker.mjs`);
for (const folder of ["cmaps", "standard_fonts"]) await cp(pdfjs + folder, out + folder, { recursive: true });
