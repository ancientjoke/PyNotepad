// Puts the finished web part of the app into www/.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";

const out = new URL("./www/", import.meta.url).pathname, here = new URL("./", import.meta.url).pathname;
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: [`${here}src/app.js`], bundle: true, format: "esm", minify: true, target: "chrome100", outfile: `${out}app.js`, logLevel: "warning", legalComments: "none",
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

// Code documents: the editor, and what runs Python and C. Nothing of it is loaded before it is needed.
await build({ entryPoints: [`${here}src/codemirror.js`], bundle: true, format: "esm", minify: true, target: "chrome100", outfile: `${out}codemirror.js`, logLevel: "warning", legalComments: "none" });
await build({ entryPoints: [`${here}src/coderun.js`], bundle: true, format: "esm", minify: true, target: "chrome100", platform: "browser", outfile: `${out}coderun.js`, logLevel: "warning", legalComments: "none" });
const code = `${out}code/`, clang = `${here}node_modules/@live-codes/clang-wasm/assets/`, python = `${here}node_modules/pyodide/`;
await mkdir(`${code}c/bin`, { recursive: true });
await mkdir(`${code}py`, { recursive: true });
await cp(`${clang}runtime-manifest.v1.json`, `${code}c/runtime-manifest.v1.json`);
// Android would unpack files that end with .gz, so they are called .bin
for (const name of ["clang.wasm", "lld.wasm", "memfs.wasm"]) await cp(`${clang}bin/${name}.gz`, `${code}c/bin/${name}.bin`);
await writeFile(`${code}c/bin/sysroot.tar.bin`, gzipSync(onlyC(gunzipSync(await readFile(`${clang}bin/sysroot.tar.gz`))), { level: 9 }));
for (const name of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) await cp(python + name, `${code}py/${name}`);
await cp(await wheel("numpy-2.6.0rc1-cp314-cp314-pyemscripten_2026_0_wasm32.whl", "https://files.pythonhosted.org/packages/17/b2/61f2d05541958d904dd53fc991ad5f40211958b96a78fd79ecc5f3b18d3f/numpy-2.6.0rc1-cp314-cp314-pyemscripten_2026_0_wasm32.whl", "e716de8a724cf127b8a0accf200d13cc1f985021dfa99894085ea60c16755da8"), `${code}py/numpy-2.6.0rc1-cp314-cp314-pyemscripten_2026_0_wasm32.whl`);

/** The headers and libraries of C++ are left out of the archive; they are most of it. Its folders have to stay. */
function onlyC(tar) {
  const kept = [];
  for (let at = 0; at + 512 <= tar.length;) {
    const name = tar.toString("latin1", at, at + 100).replace(/\0.*$/s, ""), size = parseInt(tar.toString("latin1", at + 124, at + 136).trim() || "0", 8) || 0, long = 512 + Math.ceil(size / 512) * 512;
    if (!name) break;
    if (tar[at + 156] === 53 || !/c\+\+/.test(name)) kept.push(tar.subarray(at, at + long));
    at += long;
  }
  return Buffer.concat([...kept, Buffer.alloc(1024)]);
}

/** NumPy for Python in the browser comes from PyPI once and is kept in node_modules. */
async function wheel(name, url, sha) {
  const folder = `${here}node_modules/.cache/npp/`, file = folder + name, right = (data) => createHash("sha256").update(data).digest("hex") === sha;
  const kept = await readFile(file).catch(() => null);
  if (kept && right(kept)) return file;
  const data = Buffer.from(await (await fetch(url)).arrayBuffer());
  if (!right(data)) throw new Error(`${name} is not the file it should be.`);
  await mkdir(folder, { recursive: true });
  await writeFile(file, data);
  return file;
}
