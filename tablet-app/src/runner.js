// Runs the files of a code document and keeps everything that a program says. A program that asks
// for something is stopped and started again with the answer: that works on every tablet, and it
// is quick, because it is translated only once.

const TOO_LONG = 1500; // milliseconds until something is said about waiting

export class Runner {
  /** `tell` is called whenever something changed. */
  constructor(tell) {
    this.tell = tell;
    this.workers = {};
    this.reset();
  }

  reset() {
    Object.assign(this, { output: [], problems: [], lines: [], state: "idle", status: "", code: null, trouble: "", where: null, missing: null, time: 0, made: {} });
  }

  get busy() {
    return this.state === "running" || this.state === "translating";
  }

  worker(role) {
    return (this.workers[role] ??= new Worker(new URL("coderun.js", import.meta.url), { type: "module" }));
  }

  /** Load what a language needs while one is still writing. */
  warm(language) {
    const role = language === "py" ? "python" : "compiler";
    if (this.workers[role]) return;
    this.worker(role).postMessage({ job: "warm", what: role === "python" ? "python" : "c" });
  }

  drop(role) {
    this.workers[role]?.terminate();
    delete this.workers[role];
  }

  /** Give the memory back. */
  close() {
    this.turn = null;
    for (const role of Object.keys(this.workers)) this.drop(role);
    this.reset();
  }

  /** `files` maps names to texts, `main` is the one to start. */
  start({ files, main, args = [], strict = false, lines = [], packages = [] }) {
    if (this.busy) this.stop();
    const { packages: had = [] } = this.job || {};
    this.reset();
    this.lines = [...lines];
    this.job = { files, main, args, strict, packages: [...new Set([...had, ...packages])], seed: 1 + Math.floor(Math.random() * 1e6), language: /\.py$/i.test(main) ? "py" : "c" };
    this.began = performance.now();
    this.module = null;
    if (this.job.language === "py") this.go(); else this.translate();
  }

  ask(role, message, got) {
    const worker = this.worker(role), turn = (this.turn = {});
    worker.onmessage = ({ data }) => { if (this.turn === turn) got(data); };
    worker.onerror = (e) => { if (this.turn === turn) { this.drop(role); this.finish({ code: null, trouble: e.message || "The program could not be started." }); } };
    worker.postMessage(message);
    clearTimeout(this.slow);
    this.slow = setTimeout(() => { if (this.turn === turn && !this.status && !this.output.length) { this.status = role === "python" ? "Starting Python..." : role === "compiler" ? "Loading the compiler..." : ""; this.tell(); } }, TOO_LONG);
  }

  translate() {
    this.state = "translating";
    this.tell();
    const { files, main, strict } = this.job;
    this.ask("compiler", { job: "translate", files, main, strict }, (data) => {
      if (data.progress !== undefined) return;
      if (data.done) return this.finish(data);
      this.problems = readProblems(data.problems || []);
      this.status = "";
      if (!data.compiled) return this.finish({ code: null, failed: true });
      this.module = data.compiled;
      this.go();
    });
  }

  go() {
    this.state = "running";
    this.fresh = [];
    this.tell();
    const { files, main, args, seed, language, packages } = this.job, got = (data) => {
      if (data.status !== undefined) { this.status = data.status; return this.tell(); }
      if (data.out) { this.fresh.push(...data.out); if (this.fresh.length > this.output.length || !this.replay) this.output = joined(this.fresh); return this.tell(); }
      if (data.plot) { this.fresh.push([data.plot, "plot"]); this.output = joined(this.fresh); return this.tell(); }
      this.replay = false;
      this.output = joined(this.fresh);
      if (data.wants) { this.state = "waiting"; this.status = ""; return this.tell(); }
      if (data.done) this.finish(data);
    };
    if (language === "py") return this.ask("python", { job: "python", files, main, lines: this.lines, packages }, got);
    this.drop("program"); // each run gets a clean thread
    this.ask("program", { job: "execute", module: this.module, lines: this.lines, files, args, seed }, got);
  }

  /** The program waits for a line; null closes the input. */
  answer(line) {
    if (this.state !== "waiting") return;
    this.lines.push(line);
    this.replay = true; // what was seen already stays until the new run has got as far
    this.go();
  }

  stop() {
    if (this.state === "idle" || this.state === "done") return;
    const role = this.state === "translating" ? "compiler" : this.job.language === "py" ? "python" : "program", waiting = this.state === "waiting";
    this.turn = null;
    if (!waiting) { this.drop(role); if (role !== "program") setTimeout(() => this.warm(this.job.language), 50); }
    this.finish({ code: null, stopped: true });
  }

  finish({ code = null, trouble = "", where = null, missing = null, time = null, files = {}, stopped = false, failed = false }) {
    clearTimeout(this.slow);
    this.turn = null;
    Object.assign(this, { state: "done", status: "", code, trouble, where: where && { file: where[0], line: where[1], column: where[2] }, missing, time: time ?? 0, made: files, stopped, failed });
    this.tell();
  }
}

/** Neighbouring pieces of the same kind become one. */
function joined(list) {
  const out = [];
  for (const [text, kind] of list) { const last = out[out.length - 1]; if (last && last[1] === kind && kind !== "plot") last[0] += text; else out.push([text, kind]); }
  return out;
}

/** What Clang says: [{ file, line, column, severity, message, rest }] */
export function readProblems(lines) {
  const out = [];
  let far = false; // what is said about places in the headers of C
  for (const line of lines) {
    const m = line.match(/^(.+?):(\d+):(\d+): (?:fatal )?(error|warning|note): (.*)$/), last = out[out.length - 1], symbol = line.match(/(undefined|duplicate) symbol: (\w+)/);
    if (m) {
      far = m[1].startsWith("/");
      if (m[4] === "note") { if (last && !far) { if (/^did you mean/.test(m[5])) last.message += ` (${m[5]})`; else last.rest.push(`Line ${m[2]}: ${m[5]}`); } far = true; } else out.push({ file: m[1], line: Number(m[2]), column: Number(m[3]), severity: m[4], message: m[5].replace(/ \[-W[^\]]*\]$/, "").replace("; ISO C99 and later do not support implicit function declarations", ""), rest: [] });
    } else if (symbol) {
      far = true;
      const [, kind, name] = symbol, main = name === "main" || name === "__main_argc_argv";
      out.push({ file: null, severity: "error", message: main && kind === "undefined" ? "There is no function main." : kind === "duplicate" ? `${name} is defined in more than one file.` : `The function ${name} is used but not defined anywhere.`, rest: [] });
    } else if (last) { if (!far) last.rest.push(line); } else if (line.trim()) out.push({ file: null, severity: /warning/.test(line) ? "warning" : "error", message: line, rest: [] });
  }
  return out.filter((p, i) => out.findIndex((o) => o.message === p.message && o.line === p.line && o.file === p.file) === i);
}
