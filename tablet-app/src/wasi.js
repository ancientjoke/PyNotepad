// What a C program needs from its surroundings: screen, keyboard, files, time. The program runs as
// WebAssembly and calls these functions (WASI, preview 1).

const OK = 0, BADF = 8, EXIST = 20, INVAL = 28, NOENT = 44, NOSYS = 52;
export class Exit extends Error { constructor(code) { super(`exit ${code}`); this.code = code; } }
/** The program wants more input than there is so far. */
export class NeedInput extends Error {}

/**
 * `files` maps names to bytes and is changed by the program. `read()` gives the next line as bytes,
 * null at the end of the input, or throws NeedInput. `write(bytes, error)` shows something.
 */
export function surroundings({ files, read, write, args = ["program"], seed = 1 }) {
  let memory = null, line = null, at = 0, next = 4;
  const open = new Map(), view = () => new DataView(memory.buffer), bytes = (p, n) => new Uint8Array(memory.buffer, p, n), encoder = new TextEncoder(), decoder = new TextDecoder(), start = performance.now();
  const clean = (name) => name.replace(/^(\.?\/)+/, "");
  const strings = (list) => list.map((s) => encoder.encode(`${s}\0`));
  const put = (list, table, buffer) => { for (const s of list) { view().setUint32(table, buffer, true); table += 4; bytes(buffer, s.length).set(s); buffer += s.length; } return OK; };
  const sizes = (list, count, size) => { view().setUint32(count, list.length, true); view().setUint32(size, list.reduce((n, s) => n + s.length, 0), true); return OK; };
  const each = (iovs, count, f) => { let total = 0; for (let i = 0; i < count; i++) { const p = view().getUint32(iovs + 8 * i, true), n = view().getUint32(iovs + 8 * i + 4, true), done = f(p, n); total += done; if (done < n) break; } return total; };
  const stat = (p, type, size) => { bytes(p, 64).fill(0); view().setUint8(p + 16, type); view().setBigUint64(p + 24, 1n, true); view().setBigUint64(p + 32, BigInt(size), true); return OK; };
  const argv = strings(args), env = strings(["HOME=/", "TERM=dumb"]);
  let random = seed;
  const now = () => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1e3)) * 1000n;

  const calls = {
    args_sizes_get: (c, s) => sizes(argv, c, s), args_get: (t, b) => put(argv, t, b), environ_sizes_get: (c, s) => sizes(env, c, s), environ_get: (t, b) => put(env, t, b),
    clock_res_get: (id, p) => { view().setBigUint64(p, 1000000n, true); return OK; },
    clock_time_get: (id, precision, p) => { view().setBigUint64(p, id === 0 ? now() : BigInt(Math.round((performance.now() - start) * 1e6)), true); return OK; },
    random_get: (p, n) => { const b = bytes(p, n); for (let i = 0; i < n; i++) { random = (random * 48271) % 2147483647; b[i] = random & 255; } return OK; },
    sched_yield: () => OK, proc_exit: (code) => { throw new Exit(code); }, proc_raise: () => { throw new Exit(134); },
    poll_oneoff: (p, out, n, count) => { // only waiting: sleep and usleep
      const wait = Number(view().getBigUint64(p + 24, true)) / 1e6, end = performance.now() + Math.min(wait, 5000);
      write(new Uint8Array(0), false, true);
      while (performance.now() < end);
      view().setBigUint64(out, view().getBigUint64(p, true), true); view().setUint16(out + 8, 0, true); view().setUint8(out + 10, 0); view().setUint32(count, 1, true);
      return OK;
    },
    fd_write: (fd, iovs, count, size) => {
      const file = open.get(fd);
      if (fd !== 1 && fd !== 2 && !file) return BADF;
      const total = each(iovs, count, (p, n) => {
        const part = bytes(p, n).slice();
        if (!file) write(part, fd === 2);
        else { const data = files.get(file.name) || new Uint8Array(0); if (file.append) file.at = data.length; const all = new Uint8Array(Math.max(data.length, file.at + n)); all.set(data); all.set(part, file.at); files.set(file.name, all); file.at += n; }
        return n;
      });
      view().setUint32(size, total, true);
      return OK;
    },
    fd_read: (fd, iovs, count, size) => {
      const file = open.get(fd);
      if (fd !== 0 && !file) return BADF;
      if (!file && (!line || at >= line.length)) { line = read(); at = 0; }
      const total = each(iovs, count, (p, n) => {
        const data = file ? files.get(file.name) || new Uint8Array(0) : line || new Uint8Array(0), from = file ? file.at : at, part = data.subarray(from, from + n);
        bytes(p, part.length).set(part);
        if (file) file.at += part.length; else at += part.length;
        return part.length;
      });
      view().setUint32(size, total, true);
      return OK;
    },
    fd_seek: (fd, offset, whence, p) => { const file = open.get(fd); if (!file) return fd < 3 ? 70 : BADF; const to = Number(offset) + (whence === 0 ? 0 : whence === 1 ? file.at : (files.get(file.name) || []).length); if (to < 0) return INVAL; file.at = to; view().setBigUint64(p, BigInt(to), true); return OK; },
    fd_tell: (fd, p) => { const file = open.get(fd); if (!file) return BADF; view().setBigUint64(p, BigInt(file.at), true); return OK; },
    fd_close: (fd) => (open.delete(fd) || fd < 4 ? OK : BADF), fd_sync: () => OK, fd_datasync: () => OK, fd_fdstat_set_flags: () => OK, fd_advise: () => OK,
    fd_fdstat_get: (fd, p) => { if (fd > 3 && !open.has(fd)) return BADF; bytes(p, 24).fill(0); view().setUint8(p, fd < 3 ? 2 : fd === 3 ? 3 : 4); view().setUint16(p + 2, open.get(fd)?.append ? 1 : 0, true); view().setBigUint64(p + 8, fd < 3 ? 0x1fffffdbn : 0x1fffffffn, true); view().setBigUint64(p + 16, 0x1fffffffn, true); return OK; },
    fd_filestat_get: (fd, p) => { const file = open.get(fd); return file ? stat(p, 4, (files.get(file.name) || []).length) : fd < 4 ? stat(p, fd < 3 ? 2 : 3, 0) : BADF; },
    fd_prestat_get: (fd, p) => { if (fd !== 3) return BADF; view().setUint32(p, 0, true); view().setUint32(p + 4, 1, true); return OK; },
    fd_prestat_dir_name: (fd, p, n) => { if (fd !== 3) return BADF; if (n) bytes(p, 1)[0] = 47; return OK; },
    path_open: (dir, dirflags, p, n, oflags, rights, inheriting, fdflags, result) => {
      const name = clean(decoder.decode(bytes(p, n).slice()));
      if (!files.has(name)) { if (!(oflags & 1)) return NOENT; files.set(name, new Uint8Array(0)); } else if (oflags & 4) return EXIST;
      if (oflags & 8) files.set(name, new Uint8Array(0));
      open.set(next, { name, at: 0, append: Boolean(fdflags & 1) });
      view().setUint32(result, next++, true);
      return OK;
    },
    path_filestat_get: (dir, flags, p, n, out) => { const name = clean(decoder.decode(bytes(p, n).slice())); return name === "" ? stat(out, 3, 0) : files.has(name) ? stat(out, 4, files.get(name).length) : NOENT; },
    path_unlink_file: (dir, p, n) => (files.delete(clean(decoder.decode(bytes(p, n).slice()))) ? OK : NOENT),
    path_rename: (dir, p, n, to, q, m) => { const [a, b] = [clean(decoder.decode(bytes(p, n).slice())), clean(decoder.decode(bytes(q, m).slice()))]; if (!files.has(a)) return NOENT; files.set(b, files.get(a)); files.delete(a); return OK; },
  };
  const imports = new Proxy(calls, { get: (all, name) => all[name] || (() => NOSYS), has: () => true });
  return { imports, use: (m) => { memory = m; } };
}

/** What a crash of a WebAssembly program means in C. */
export function crash(message) {
  if (/out of bounds memory|memory access out of bounds/i.test(message)) return "The program reached for memory that does not belong to it: a wrong pointer or an index outside of an array (segmentation fault).";
  if (/divide by zero|division by zero|remainder by zero/i.test(message)) return "The program divided a whole number by zero.";
  if (/call stack|stack overflow|Maximum call/i.test(message)) return "The stack is full: does a function call itself without an end?";
  if (/unreachable/i.test(message)) return "The program was stopped (abort, a failed assert, or something C does not define).";
  if (/table index|indirect call|signature/i.test(message)) return "A function was called with the wrong kind of arguments, or through a wrong pointer.";
  return message;
}
