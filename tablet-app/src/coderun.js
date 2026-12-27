// Runs code in a thread of its own, so the interface stays quick and everything can be stopped.
// One thread translates C (Clang), one runs a finished C program, one has Python (CPython).

import { compilerDiagnostics, CLANG_DRIVER_DEFAULT_ARGS, createToolchain } from "@live-codes/clang-wasm/toolchain";
import { crash, Exit, NeedInput, surroundings } from "./wasi.js";

const here = new URL("code/", self.location.href), encoder = new TextEncoder(), LIMIT = 600000; // characters of output
const say = (message) => postMessage(message);

// Output is collected for a moment, a message for each letter would be slow
let waiting = [], last = 0, total = 0;
const flush = () => { if (waiting.length) say({ out: waiting }); waiting = []; last = performance.now(); };
function show(text, kind = "out") {
  if (!text) return;
  total += text.length;
  const tail = waiting[waiting.length - 1];
  if (tail?.[1] === kind) tail[0] += text; else waiting.push([text, kind]);
  if (total > LIMIT) { flush(); throw new Error("The program wrote too much, so it was stopped. Is there a loop without an end?"); }
  if (performance.now() - last > 60) flush();
}
/** Lines that were typed so far, one after the other. `lines` ends with null if the input is closed. */
const keyboard = (lines) => { let at = 0; return () => { if (at >= lines.length) { flush(); throw new NeedInput(); } const line = lines[at++]; if (line !== null) show(`${line}\n`, "in"); return line; }; };

// C -------------------------------------------------------------------------------------------------------

let tools = null;
/** Packed files have an ending that Android leaves alone. */
const plain = self.fetch.bind(self);
self.fetch = async (address, options) => {
  const wanted = String(address?.url || address), other = wanted.replace(/\.gz(?=$|\?)/, ".bin");
  if (other === wanted) return plain(address, options);
  const answer = await plain(other, options);
  Object.defineProperty(answer, "url", { value: wanted }); // it is compared with what was asked for
  return answer;
};

// Without this, a question would not be on the screen yet when the program waits for the answer
const START = "\n#include <stdio.h>\n__attribute__((constructor)) static void npp_start_(void) { setvbuf(stdout, 0, _IONBF, 0); }\n";

async function translate({ files, main, strict }) {
  tools ??= createToolchain({ baseUrl: new URL("c/", here), onProgress: (value) => say({ progress: value }) }).catch((error) => { tools = null; throw error; });
  const chain = await tools, { runtime } = chain, sources = Object.keys(files).filter((n) => /\.c$/i.test(n)), folder = `p${Date.now()}`, objects = [], problems = [];
  const read = (raw) => { for (const line of compilerDiagnostics(raw)) if (!/^Error: process exited|^\d+ (error|warning)s? (and|generated)/.test(line)) problems.push(line.replaceAll(`${folder}/`, "")); };
  const done = await chain.lock(async () => {
    for (const [name, text] of Object.entries(files)) chain.addFile(`${folder}/${name}`, name === main ? text + START : text);
    let good = true;
    for (const name of [main, ...sources.filter((n) => n !== main)]) {
      const object = `${folder}/${name.replace(/\W/g, "_")}.o`, clang = await runtime.getModule(runtime.assetUrls.clang), resource = runtime.compilerConfig?.resourceDir || "/lib/clang/22";
      const { raw, error } = await chain.captureCompilerOutput(() => runtime.run(clang, true, "clang", "-cc1", "-triple", "wasm32-wasi", "-emit-obj", "-disable-free", ...CLANG_DRIVER_DEFAULT_ARGS, "-isysroot", "/", "-resource-dir", resource, "-internal-isystem", `${resource}/include`, "-internal-isystem", "/include/wasm32-wasi", "-internal-isystem", "/include", "-I", folder, "-ferror-limit", "20", "-O1", "-std=gnu17", ...(strict ? ["-Wall", "-Wextra"] : ["-Wall"]), "-Wno-unused-parameter", "-o", object, "-x", "c", `${folder}/${name}`));
      read(raw);
      if (error) good = false; else objects.push(object);
    }
    if (!good) return null;
    const out = `${folder}/program.wasm`, { raw, error } = await chain.captureCompilerOutput(() => runtime.link(objects, out, "none", "C"));
    if (error) { read(raw); return null; }
    return Uint8Array.from(runtime.memfs.getFileContents(out));
  });
  say({ compiled: done && (await WebAssembly.compile(done)), problems });
}

async function execute({ module, lines, files, args, seed }) {
  const store = new Map(Object.entries(files).map(([name, text]) => [name, encoder.encode(text)])), before = new Map(store), decoders = { out: new TextDecoder(), err: new TextDecoder() }, next = keyboard(lines);
  const world = surroundings({
    files: store, seed, args: ["program", ...args], read: () => { const line = next(); return line === null ? null : encoder.encode(`${line}\n`); },
    write: (bytes, error, now) => { const kind = error ? "err" : "out"; show(decoders[kind].decode(bytes, { stream: true }), kind); if (now) flush(); },
  });
  let code = 0, trouble = "";
  const start = performance.now();
  try {
    const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: world.imports, wasi_unstable: world.imports });
    world.use(instance.exports.memory);
    instance.exports._start();
  } catch (error) {
    if (error instanceof NeedInput) return say({ wants: true });
    if (error instanceof Exit) code = error.code; else { trouble = crash(String(error.message || error)); code = null; }
  }
  flush();
  say({ done: true, code, trouble, time: performance.now() - start, files: changed(store, before) });
}
const changed = (store, before) => Object.fromEntries([...store].filter(([name, data]) => before.get(name) !== data && data.length < 200000).map(([name, data]) => [name, new TextDecoder().decode(data)]));

// Python ---------------------------------------------------------------------------------------------------

const HARNESS = `
import sys, os, io, builtins, traceback, linecache, json

class NeedInput(BaseException):
    pass

class Keyboard(io.TextIOBase):
    def __init__(self, read): self.read_line = read
    def readable(self): return True
    def isatty(self): return True
    def readline(self, size=-1):
        sys.stdout.flush()
        line = self.read_line()
        if line == "\\0wait": raise NeedInput()
        return "" if line is None else line + "\\n"
    def read(self, size=-1): return "".join(iter(self.readline, ""))
    def __next__(self):
        line = self.readline()
        if not line: raise StopIteration
        return line

def run(main, names, read):
    keyboard = Keyboard(read)
    sys.stdin = sys.__stdin__ = keyboard
    def ask(prompt=""):
        sys.stdout.write(str(prompt))
        line = keyboard.readline()
        if not line: raise EOFError("There is no more input")
        return line[:-1]
    builtins.input = ask
    linecache.clearcache()
    for name in names:
        if name.endswith(".py"): sys.modules.pop(name[:-3], None)
    try:
        with open(main, encoding="utf-8") as f: source = f.read()
        space = {"__name__": "__main__", "__file__": main, "__builtins__": builtins}
        sys.argv = [main]
        exec(compile(source, main, "exec"), space)
        sys.stdout.flush(); sys.stderr.flush()
        return json.dumps({"code": 0})
    except NeedInput:
        return json.dumps({"wants": True})
    except SystemExit as e:
        sys.stdout.flush()
        if isinstance(e.code, str): return json.dumps({"code": 1, "trouble": e.code})
        return json.dumps({"code": e.code or 0})
    except BaseException as e:
        sys.stdout.flush()
        if isinstance(e, SyntaxError):
            where = [e.filename if e.filename in names else main, e.lineno or 1, e.offset or 1]
            text = "".join(traceback.format_exception_only(type(e), e))
        else:
            frames = [f for f in traceback.extract_tb(e.__traceback__) if f.filename in names or os.path.basename(f.filename) in names]
            where = [os.path.basename(frames[-1].filename), frames[-1].lineno, 1] if frames else None
            text = "Traceback (most recent call last):\\n" + "".join(traceback.format_list(frames)) + "".join(traceback.format_exception_only(type(e), e))
        missing = e.name.split(".")[0] if isinstance(e, ModuleNotFoundError) and e.name else None
        return json.dumps({"code": 1, "error": text, "where": where, "missing": missing})
`;

// A small stand-in for matplotlib: enough to look at curves
const PYPLOT = `
import json
_now = None
def _numbers(v):
    if hasattr(v, "tolist"): v = v.tolist()
    if not hasattr(v, "__iter__"): return [float(v)]
    return [float(x) for x in v]
class Axes:
    def __init__(self): self.d = {"lines": [], "title": "", "x": "", "y": "", "legend": False, "grid": False, "xlim": None, "ylim": None, "log": ""}
    def _add(self, kind, args, kw):
        args, fmt = list(args), ""
        while args:
            fmt = ""
            if len(args) > 1 and not isinstance(args[1], str): x, y, args = _numbers(args[0]), _numbers(args[1]), args[2:]
            else: y = _numbers(args[0]); x, args = [float(i) for i in range(len(y))], args[1:]
            if args and isinstance(args[0], str): fmt, args = args[0], args[1:]
            if len(x) != len(y): raise ValueError(f"x and y must have the same length, but have {len(x)} and {len(y)}")
            self.d["lines"].append({"kind": kind, "x": x, "y": y, "fmt": fmt, "label": str(kw.get("label", "")), "color": str(kw.get("color", kw.get("c", "")) or ""), "style": str(kw.get("linestyle", kw.get("ls", "")) or ""), "marker": str(kw.get("marker", "") or "")})
        return self
    def plot(self, *a, **k): return [self._add("line", a, k)]
    def scatter(self, x, y, *a, **k): return self._add("dots", (x, y), k)
    def step(self, x, y, *a, **k): return self._add("step", (x, y), k)
    def bar(self, x, height, *a, **k):
        names = [str(v) for v in x] if len(x) and isinstance(list(x)[0], str) else None
        if names: self.d["names"] = names
        return self._add("bar", (list(range(len(names))) if names else x, height), k)
    def stem(self, *a, **k): return self._add("stem", a, k)
    def hist(self, v, bins=10, **k):
        v = _numbers(v); lo, hi = min(v), max(v); w = (hi - lo) / bins or 1; n = [0] * bins
        for q in v: n[min(bins - 1, int((q - lo) / w))] += 1
        return self._add("bar", ([lo + (i + .5) * w for i in range(bins)], n), k)
    def axhline(self, y=0, **k): self.d["lines"].append({"kind": "h", "x": [], "y": [float(y)], "fmt": "", "label": str(k.get("label", "")), "color": str(k.get("color", "") or ""), "style": str(k.get("linestyle", "") or ""), "marker": ""})
    def axvline(self, x=0, **k): self.d["lines"].append({"kind": "v", "x": [float(x)], "y": [], "fmt": "", "label": str(k.get("label", "")), "color": str(k.get("color", "") or ""), "style": str(k.get("linestyle", "") or ""), "marker": ""})
    def semilogx(self, *a, **k): self.d["log"] += "x"; return self.plot(*a, **k)
    def semilogy(self, *a, **k): self.d["log"] += "y"; return self.plot(*a, **k)
    def loglog(self, *a, **k): self.d["log"] = "xy"; return self.plot(*a, **k)
    def title(self, t, **k): self.d["title"] = str(t)
    def xlabel(self, t, **k): self.d["x"] = str(t)
    def ylabel(self, t, **k): self.d["y"] = str(t)
    def legend(self, *a, **k): self.d["legend"] = True
    def grid(self, on=True, *a, **k): self.d["grid"] = bool(on)
    def xlim(self, a=None, b=None, **k): self.d["xlim"] = list(a) if b is None else [float(a), float(b)]
    def ylim(self, a=None, b=None, **k): self.d["ylim"] = list(a) if b is None else [float(a), float(b)]
    set_title, set_xlabel, set_ylabel, set_xlim, set_ylim = title, xlabel, ylabel, xlim, ylim
class Figure:
    def __init__(self): self.axes = [Axes()]
    def add_subplot(self, *a, **k): return self.axes[0]
    def tight_layout(self, *a, **k): pass
    def savefig(self, *a, **k): pass
    def suptitle(self, t, **k): self.axes[0].title(t)
def gca():
    global _now
    if _now is None: _now = Figure()
    return _now.axes[0]
def gcf(): gca(); return _now
def figure(*a, **k):
    global _now
    if _now is not None and _now.axes[0].d["lines"]: show()
    _now = Figure(); return _now
def subplots(rows=1, cols=1, *a, **k):
    if rows * cols != 1: raise NotImplementedError("Only one graph per figure is possible here. Use plt.figure() for the next one.")
    f = figure(); return f, f.axes[0]
def show(*a, **k):
    global _now
    if _now is not None and _now.axes[0].d["lines"]:
        import js
        js.nppPlot(json.dumps(_now.axes[0].d))
    _now = None
def close(*a, **k):
    global _now
    _now = None
def tight_layout(*a, **k): pass
def savefig(*a, **k): pass
def clf(): close()
def __getattr__(name):
    if name in ("plot", "scatter", "step", "bar", "stem", "hist", "axhline", "axvline", "title", "xlabel", "ylabel", "legend", "grid", "xlim", "ylim", "semilogx", "semilogy", "loglog"): return lambda *a, **k: getattr(gca(), name)(*a, **k)
    raise AttributeError(f"The small matplotlib of this app has no '{name}'")
`;

let snake = null, known = new Set(["sys", "os", "io"]);
async function python() {
  const { loadPyodide } = await import(new URL("py/pyodide.mjs", here).href), py = await loadPyodide({ indexURL: new URL("py/", here).href });
  const decoders = { out: new TextDecoder(), err: new TextDecoder() };
  py.setStdout({ write: (b) => { show(decoders.out.decode(b, { stream: true }), "out"); return b.length; }, isatty: true });
  py.setStderr({ write: (b) => { show(decoders.err.decode(b, { stream: true }), "err"); return b.length; }, isatty: true });
  self.nppPlot = (json) => { flush(); say({ plot: JSON.parse(json) }); };
  py.FS.mkdirTree("/home/pyodide/work"); py.FS.mkdirTree("/npp/matplotlib");
  py.FS.writeFile("/npp/matplotlib/__init__.py", ""); py.FS.writeFile("/npp/matplotlib/pyplot.py", PYPLOT);
  py.runPython(`import sys, os\nos.chdir("/home/pyodide/work")\nsys.path.insert(0, "/home/pyodide/work")\nsys.path.append("/npp")`);
  return { py, run: py.runPython(`${HARNESS}\nrun`) };
}

async function serpent({ files, main, lines, packages = [] }) {
  const { py, run } = await (snake ??= python().catch((error) => { snake = null; throw error; }));
  const all = Object.values(files).join("\n");
  if (/^\s*(?:import|from)\s+numpy\b/m.test(all) && !known.has("numpy")) { say({ status: "Loading NumPy..." }); await py.loadPackage(new URL("py/numpy-2.6.0rc1-cp314-cp314-pyemscripten_2026_0_wasm32.whl", here).href, { messageCallback() {} }); known.add("numpy"); }
  for (const name of packages) if (!known.has(name)) await fetchPackage(py, name);
  const work = "/home/pyodide/work", gone = py.FS.readdir(work).filter((n) => n !== "." && n !== ".." && !(n in files));
  for (const n of gone) try { py.FS.unlink(`${work}/${n}`); } catch { /* a folder, such as __pycache__ */ }
  for (const [name, text] of Object.entries(files)) py.FS.writeFile(`${work}/${name}`, text);
  const next = keyboard(lines), start = performance.now(), names = py.toPy(Object.keys(files));
  say({ status: "" });
  const read = () => { try { return next(); } catch (error) { if (error instanceof NeedInput) return "\0wait"; throw error; } };
  let result;
  try { result = JSON.parse(run(main, names, read)); } catch (error) { result = { code: null, trouble: /too much/.test(error.message) ? "The program wrote too much, so it was stopped. Is there a loop without an end?" : /call stack|recursion/i.test(error.message) ? "The stack is full: does a function call itself without an end?" : String(error.message).split("\n").slice(-2).join(" ") }; }
  names.destroy();
  flush();
  if (result.wants) return say({ wants: true });
  const made = Object.fromEntries(py.FS.readdir(work).filter((n) => /\.\w+$/.test(n)).map((n) => { try { return [n, py.FS.readFile(`${work}/${n}`, { encoding: "utf8" })]; } catch { return [n, null]; } }).filter(([n, text]) => text !== null && text.length < 200000 && files[n] !== text));
  if (result.error) say({ out: [[result.error, "err"]] });
  say({ done: true, code: result.code, trouble: result.trouble || "", where: result.where, missing: result.missing, time: performance.now() - start, files: made });
}

/** Packages that are written in Python only come from PyPI, with what they need. */
async function fetchPackage(py, name, depth = 0) {
  if (known.has(name) || depth > 4) return;
  known.add(name);
  say({ status: `Downloading ${name}...` });
  const answer = await plain(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
  if (!answer.ok) { known.delete(name); throw new Error(`PyPI does not know a package "${name}".`); }
  const { info, urls } = await answer.json(), wheel = urls.find((u) => /py3-none-any\.whl$/.test(u.filename)) || urls.find((u) => /cp314-pyemscripten_2026_0_wasm32\.whl$/.test(u.filename));
  if (!wheel) { known.delete(name); throw new Error(`"${name}" cannot be used here: it has parts that are not written in Python.`); }
  for (const need of info.requires_dist || []) if (!/extra\s*==/.test(need) && !/sys_platform|platform_system|python_version\s*</.test(need)) await fetchPackage(py, need.match(/^[\w.-]+/)[0].toLowerCase(), depth + 1);
  await py.loadPackage(wheel.url, { messageCallback() {} });
}

// ------------------------------------------------------------------------------------------------------------

self.onmessage = async ({ data }) => {
  [waiting, last, total] = [[], performance.now(), 0];
  try {
    if (data.job === "translate") await translate(data);
    else if (data.job === "execute") await execute(data);
    else if (data.job === "python") await serpent(data);
    else if (data.job === "warm") { if (data.what === "python") await (snake ??= python()); else await (tools ??= createToolchain({ baseUrl: new URL("c/", here) })); say({ warm: true }); }
  } catch (error) {
    flush();
    say({ done: true, code: null, trouble: String(error?.message || error), stack: String(error?.stack || "").slice(0, 900) });
  }
};
