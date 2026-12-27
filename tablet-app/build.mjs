// Puts the finished web part of the app into www/.
import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

const out = new URL("./www/", import.meta.url).pathname, here = new URL("./", import.meta.url).pathname;
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
/** The figures are worked out here and not on the tablet each time the app starts. */
const figures = {
  name: "figures",
  setup: ({ onLoad }) => onLoad({ filter: /src\/catalog\/all\.js$/ }, async ({ path }) => { const { FIGURES } = await import(path); return { contents: `export const FIGURES = JSON.parse(${JSON.stringify(JSON.stringify(FIGURES))});` }; }),
};
// What is needed only sometimes, such as the catalogue, is in files of its own ("more-...")
await build({
  entryPoints: [`${here}src/app.js`], bundle: true, splitting: true, format: "esm", minify: true, target: "chrome100", outdir: out, chunkNames: "more-[name]-[hash]", plugins: [figures], logLevel: "warning", legalComments: "none",
});
await build({ entryPoints: [`${here}src/pdfpaint.js`], bundle: true, format: "esm", minify: true, target: "chrome100", outfile: `${out}pdfpaint.js`, logLevel: "warning", legalComments: "none" });
await build({ entryPoints: [`${here}src/maths.js`], bundle: true, format: "esm", minify: true, target: "chrome100", outfile: `${out}maths.js`, logLevel: "warning", legalComments: "none" });
await cp(`${here}src/index.html`, `${out}index.html`);
await cp(`${here}src/style.css`, `${out}style.css`);
await cp(`${here}src/logo.png`, `${out}logo.png`);
await cp(`${here}src/fonts`, `${out}fonts`, { recursive: true });
await cp(`${here}../notepadplusplusplus.png`, `${out}icon.png`);
const pdfjs = `${here}node_modules/pdfjs-dist/`;
await cp(`${pdfjs}legacy/build/pdf.worker.min.mjs`, `${out}pdf.worker.mjs`);
for (const folder of ["cmaps", "standard_fonts"]) await cp(pdfjs + folder, out + folder, { recursive: true });
