"""Records what the memory of small C programs looks like after each line, for the app.

    python3 tools/trace-c.py        src/catalog/traces/*.c -> src/catalog/traces.js

Each program runs under gdb. In a program, "//# text" is its title and "//@ text" behind a line says
what this line is about to do. malloc and free are replaced by ones that keep a list of the blocks.
Needs gcc and gdb.
"""

import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HOOK = """
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
unsigned long hook_blocks[64][3];
unsigned long hook_count;
void *hook_malloc(size_t n) { unsigned long *b = hook_blocks[hook_count++]; void *p = memset(malloc(n + 64), 0x5a, n); b[0] = (unsigned long) p; b[1] = n; b[2] = 1; return p; }
void hook_free(void *p) { for (unsigned long i = 0; i < hook_count; i++) if (hook_blocks[i][0] == (unsigned long) p) hook_blocks[i][2] = 0; }
__attribute__((constructor)) static void hook_start(void) { setvbuf(stdout, NULL, _IONBF, 0); }
"""
HEADER = "#include <stdlib.h>\nvoid *hook_malloc(size_t);\nvoid hook_free(void *);\n#define malloc hook_malloc\n#define free hook_free\n"

GDB = r'''
import gdb, json
gdb.execute("set pagination off"); gdb.execute("set confirm off"); gdb.execute("set debuginfod enabled off"); gdb.execute("set disable-randomization on")
gdb.execute("break main"); gdb.execute("run > out.txt")
CODES = (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR, gdb.TYPE_CODE_BOOL, gdb.TYPE_CODE_ENUM)
def cells(v, label=""):
    t = v.type.strip_typedefs(); a = int(v.address)
    if t.code == gdb.TYPE_CODE_ARRAY:
        lo, hi = t.range(); return [c for i in range(lo, hi + 1) for c in cells(v[i], f"{label}[{i}]")]
    if t.code == gdb.TYPE_CODE_STRUCT:
        return [c for f in t.fields() for c in cells(v[f.name], f"{label}.{f.name}" if label else f.name)]
    if t.code == gdb.TYPE_CODE_PTR and t.target().strip_typedefs().code == gdb.TYPE_CODE_FUNC:
        name = gdb.block_for_pc(int(v)) if int(v) else None
        return [{"a": a, "l": label, "v": f"{name.function}()" if name and name.function else "NULL"}]
    if t.code == gdb.TYPE_CODE_FLT:
        return [{"a": a, "l": label, "v": format(float(v), ".4g")}]
    if t.code == gdb.TYPE_CODE_ENUM:
        return [{"a": a, "l": label, "v": str(v)}]
    if t.code == gdb.TYPE_CODE_UNION:
        return [c for f in t.fields()[-1:] for c in cells(v[f.name], f.name)]
    if t.code == gdb.TYPE_CODE_PTR:
        return [{"a": a, "l": label, "p": int(v), "of": str(t.target().unqualified())}]
    text = str(int(v))
    if t.sizeof == 1 and "unsigned" not in str(t):
        n = int(v) & 255; text = {0: "\\0", 10: "\\n"}.get(n, chr(n) if 32 <= n < 127 else "?")
    return [{"a": a, "l": label, "v": text}]
steps, born, last, early, filled = [], set(), {}, {}, set()
def ours(f):
    s = f.find_sal().symtab
    return s is not None and s.filename.endswith("p.c")
def go():
    """One line further. What the C library does inside is left out."""
    gdb.execute("step", to_string=True)
    while not ours(gdb.newest_frame()):
        f = gdb.newest_frame().older()
        while f is not None and not ours(f): f = f.older()
        if f is None: return False
        gdb.execute("finish", to_string=True)
        f = gdb.newest_frame()
        if ours(f) and f.find_sal().pc != f.pc(): gdb.execute("step", to_string=True)
    return True
while True:
    try: f = gdb.newest_frame()
    except gdb.error: break
    frames = []
    while f is not None and f.is_valid():
        name = f.name(); key = (name, int(f.read_register("rbp")) if f.level() == 0 else None)
        if f.find_sal().symtab is None: break
        block = f.block(); seen = []; line = f.find_sal().line; depth = 0
        frames.append((f, name, line)); 
        if name == "main": break
        f = f.older()
    if not frames or frames[-1][1] != "main": break
    out = []
    for f, name, line in frames:
        base = int(f.read_register("rbp")); variables = []; block = f.block()
        while block is not None:
            for s in block:
                if (s.is_argument or s.is_variable) and s.addr_class != gdb.SYMBOL_LOC_STATIC:
                    k = (base, name, s.name, s.line)
                    if last.get((base, name)) == s.line and line != s.line or s.is_argument: born.add(k)
                    try: v = s.value(f); own = cells(v)
                    except (gdb.error, gdb.MemoryError): continue  # an array whose length is not known yet
                    for c in own:  # a variable without a start value shows each place as soon as something is written there
                        key, now_ = (*k, c["a"]), c.get("p", c.get("v"))
                        if early.setdefault(key, now_) != now_: filled.add(key)
                        c["set"] = key in filled
                    variables.append({"n": s.name, "t": str(s.type), "line": s.line, "arg": s.is_argument, "born": k in born, "cells": own})
            if block.function is not None: break
            block = block.superblock
        variables.sort(key=lambda v: (not v["arg"], v["line"]))
        out.append({"f": name, "line": line, "vars": variables, "base": base})
    shared = []
    for name in open("globals.txt").read().split():
        found = gdb.lookup_static_symbol(name) or gdb.lookup_global_symbol(name)
        v = found.value() if found else gdb.parse_and_eval(name)
        shared.append({"n": name.split("::")[-1], "t": str(v.type), "line": 0, "arg": False, "born": True, "cells": cells(v)})
    if shared: out.append({"f": "static data", "line": 0, "vars": shared, "base": 0})
    alive = {(o["base"], o["f"]) for o in out}
    early = {k: v for k, v in early.items() if (k[0], k[1]) in alive}; filled = {k for k in filled if (k[0], k[1]) in alive}
    born = {k for k in born if (k[0], k[1]) in alive}; last = {(o["base"], o["f"]): o["line"] for o in out}
    n = int(gdb.parse_and_eval("*(unsigned long*)&hook_count")); mem = gdb.selected_inferior(); heap = []
    table = int(gdb.parse_and_eval("(unsigned long)&hook_blocks"))
    word = lambda a: int.from_bytes(bytes(mem.read_memory(a, 8)), "little")
    types = {}
    def note(cs):
        for c in cs:
            if c.get("p"): types.setdefault(c["p"], c["of"])
    for o in out:
        for v in o["vars"]:
            if v["born"]: note(v["cells"])
    for i in range(n):
        a, size, live = word(table + 24 * i), word(table + 24 * i + 8), word(table + 24 * i + 16); heap.append({"a": a, "size": size, "live": live})
    for _ in range(3):
        for b in heap:
            if b["a"] in types and "cells" not in b:
                t = types[b["a"]]; size = 8 if t.endswith("*") else gdb.lookup_type(t).sizeof; k = b["size"] // size; b["t"] = t
                b["cells"] = [c for i in range(k) for c in cells(gdb.parse_and_eval(f"*({t}*){b['a'] + i * size}"), f"[{i}]" if k > 1 else "")]
                if b["live"]: note(b["cells"])
    steps.append({"line": out[0]["line"], "out": open("out.txt").read(), "frames": out, "heap": heap})
    try:
        if not go(): break
    except gdb.error: break
    if len(steps) > 200: break
json.dump(steps, open("steps.json", "w"))
'''


def trace(path):
    lines, notes, title, shared = [], {}, "", []
    for row in path.read_text().rstrip("\n").split("\n"):
        if row.startswith("//# "):
            title = row[4:]
            continue
        if row.startswith("//% "):  # variables that live as long as the program: "count" or "next::count"
            shared = row[4:].split()
            continue
        code, _, note = row.partition(" //@ ")
        lines.append(code)
        if note:
            notes[len(lines)] = note
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        (folder / "p.c").write_text("\n".join(lines) + "\n")
        (folder / "hook.c").write_text(HOOK)
        (folder / "hook.h").write_text(HEADER)
        (folder / "t.py").write_text(GDB)
        (folder / "globals.txt").write_text(" ".join(shared))
        run = lambda *c: subprocess.run(c, cwd=folder, capture_output=True, text=True, timeout=60)
        for c in (("gcc", "-c", "hook.c"), ("gcc", "-std=gnu99", "-g", "-O0", "-fno-stack-protector", "-include", "hook.h", "-c", "p.c"), ("gcc", "-o", "p", "p.o", "hook.o")):
            told = run(*c)
            if told.returncode:
                sys.exit(told.stderr)
        told = run("gdb", "-q", "-nx", "-batch", "-x", "t.py", "./p")
        if not (folder / "steps.json").exists():
            sys.exit(told.stdout + told.stderr)
        steps = json.loads((folder / "steps.json").read_text())
    return {"id": path.stem, "n": title, "code": lines, "notes": notes, "steps": [small(s) for s in tidy(steps)]}


def tidy(steps):
    """Bytes of the heap that nobody has written yet are unknown. A released block keeps its last look."""
    first, written, last = {}, set(), {}
    for s in steps:
        for k, b in enumerate(s["heap"]):
            if not b["live"] or "cells" not in b:
                b["cells"], b["t"] = last.get(k, ([], ""))
                continue
            for c in b["cells"]:
                key, now = (k, c["a"]), c.get("p", c.get("v"))
                if first.setdefault(key, now) != now:
                    written.add(key)
                c["new"] = key not in written
            last[k] = (b["cells"], b["t"])
    return steps


def small(s):
    """Only what the app needs, with short names."""
    cell = lambda c, born: {"a": c["a"], **({"l": c["l"]} if c["l"] else {}), **({} if not born else {"p": c["p"]} if "p" in c else {"v": c["v"]})}
    return {
        "line": s["line"], **({"out": s["out"]} if s["out"] else {}),
        "frames": [{"f": f["f"], "vars": [{"n": v["n"], "t": v["t"], "c": [cell(c, v["born"] or c.get("set")) for c in v["cells"]]} for v in f["vars"]]} for f in s["frames"]],
        "heap": [{"a": b["a"], "size": b["size"], "live": b["live"], "t": b.get("t", ""), "c": [cell(c, not c["new"]) for c in b.get("cells", [])]} for b in s["heap"]],
    }


def main():
    here = Path(__file__).parent.parent / "src" / "catalog"
    order = (here / "traces" / "order.txt").read_text().split()
    with ThreadPoolExecutor(4) as pool:
        found = list(pool.map(lambda n: trace(here / "traces" / f"{n}.c"), order))
    # Addresses are only compared with each other: short numbers are enough
    text = json.dumps(found)
    known = sorted({int(n) for n in re.findall(r'"[ap]": (\d+)', text) if n != "0"})
    short, at = {}, 0
    for i, a in enumerate(known):
        at += min(a - known[i - 1], 1000) if i else 1000
        short[a] = at
    text = re.sub(r'"([ap])": (\d+)', lambda m: f'"{m[1]}": {short.get(int(m[2]), 0)}', text)
    (here / "traces.js").write_text("// Made by tools/trace-c.py from the programs in catalog/traces: the memory after each line.\n\nexport const TRACES = " + json.dumps(json.loads(text), ensure_ascii=False, separators=(",", ":")) + ";\n")
    for t in found:
        print(t["id"], len(t["steps"]), "steps,", t["steps"][-1].get("out", "").split())


if __name__ == "__main__":
    main()
