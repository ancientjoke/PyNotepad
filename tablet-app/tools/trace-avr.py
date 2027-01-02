"""Records what the registers of the ATmega324A look like after each line of small C programs.

    python3 tools/trace-avr.py          src/catalog/traces/avr/*.c -> src/catalog/traces-avr.js
    python3 tools/trace-avr.py timer    only shows what was recorded for timer.c

Each program runs in simavr, and avr-gdb goes through it line by line. In a program
    //# text              is its title
    //% DDRB PORTB=leds   the registers to show; =leds draws lights, =seg a seven-segment digit
    //% TIFR1.OCF1A       only this bit of a register
    //% steps 40          stop after so many lines (programs for the chip never end)
    ... //@ text          what this line is about to do
    ... //< PINA=4        from outside: this is at the pins before the line runs. "value=614" sets a variable
                          (the simulator has nothing connected to its analog inputs)
Needs gcc-avr, avr-libc, gdb-avr and simavr.
"""

import importlib.machinery
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
GDB = r'''
import gdb, json
job = json.load(open("job.json"))
for c in ("set pagination off", "set confirm off", "set debuginfod enabled off"):
    try: gdb.execute(c, to_string=True)
    except gdb.error: pass
gdb.execute(f"target remote :{job['port']}", to_string=True)
gdb.execute("break main", to_string=True); gdb.execute("continue", to_string=True)
mem = gdb.selected_inferior()
def byte(a):
    return int(gdb.parse_and_eval("$SREG")) & 255 if a == 0x5F else bytes(mem.read_memory(0x800000 + a, 1))[0]  # simavr keeps SREG apart
CODES = (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR, gdb.TYPE_CODE_BOOL, gdb.TYPE_CODE_ENUM)
def cells(v, label=""):
    t = v.type.strip_typedefs(); a = int(v.address) & 0xffff
    if t.code == gdb.TYPE_CODE_ARRAY:
        lo, hi = t.range(); return [c for i in range(lo, hi + 1) for c in cells(v[i], f"[{i}]")]
    if t.code == gdb.TYPE_CODE_STRUCT: return [c for f in t.fields() for c in cells(v[f.name], f.name)]
    if t.code == gdb.TYPE_CODE_PTR: return [{"a": a, "l": label, "p": int(v) & 0xffff}]
    if t.code == gdb.TYPE_CODE_ENUM: return [{"a": a, "l": label, "v": str(v)}]
    n = int(v)
    if t.sizeof == 4:  # simavr gives only a part of four bytes at once
        n = sum(byte(a + i) << 8 * i for i in range(4)) - ((byte(a + 3) >> 7) << 32 if "unsigned" not in str(t) else 0)
    return [{"a": a, "l": label, "v": str(n), "b": t.sizeof * 8 if t.is_signed is False or not hasattr(t, "is_signed") else 0}]
def ours(f):
    s = f.find_sal().symtab
    return s is not None and s.filename.endswith("p.c")
steps, seen = [], {}
for _ in range(job["steps"]):
    f = gdb.newest_frame(); frames = []; line = f.find_sal().line
    for a, v in job["pins"].get(str(line), []):
        if isinstance(a, str): gdb.execute(f"set var {a}={v}", to_string=True)
        else: mem.write_memory(0x800000 + a, bytes([v]))
    g = f
    while g is not None and g.is_valid():
        if ours(g) and g.function():
            name = g.name(); now = g.find_sal().line; variables = []; block = g.block()
            while block is not None:
                for s in block:
                    if s.is_argument or s.is_variable:
                        if s.addr_class == gdb.SYMBOL_LOC_STATIC and not s.name.startswith(tuple("abcdefghijklmnopqrstuvwxyz")): continue
                        k = (name, s.name, s.line)
                        if s.is_argument or s.addr_class == gdb.SYMBOL_LOC_STATIC or seen.get(name, 0) >= s.line and now != s.line: seen[k] = 1
                        try: variables.append({"n": s.name, "t": str(s.type), "line": s.line, "born": k in seen, "cells": cells(s.value(g))})
                        except Exception: pass
                if block.function is not None: break
                block = block.superblock
            variables.sort(key=lambda v: v["line"]); seen[name] = max(seen.get(name, 0), now)
            frames.append({"f": "ISR" if name.startswith("__vector") else name, "vars": variables})
        if g.name() == "main": break
        g = g.older()
    shared = []
    for name in job["globals"]:
        s = gdb.lookup_global_symbol(name) or gdb.lookup_static_symbol(name)
        if s: shared.append({"n": name, "t": str(s.type), "line": s.line, "born": True, "cells": cells(s.value())})
    steps.append({"line": line, "frames": frames, "shared": shared, "regs": [sum(byte(a + i) << 8 * i for i in range(n)) if b is None else byte(a) >> b & 1 for a, n, b in job["regs"]]})
    if line in job["ends"] or job["once"] and line == job["loop"] and sum(s["line"] == line for s in steps) > 1: break
    try:
        if str(line) in job["waits"]:  # waiting for a flag: let it run to the line behind the loop
            gdb.execute(f"tbreak p.c:{job['waits'][str(line)]}", to_string=True); gdb.execute("continue", to_string=True); n = 99
        elif line in job["alone"]:  # the only line of an endless loop: one round
            gdb.execute(f"tbreak p.c:{line}", to_string=True); gdb.execute("continue", to_string=True); n = 99
        elif job["irq"] and line == job["irq"] and sum(s["line"] == line for s in steps) % 2 == 0:  # the next interrupt, without the many rounds before it
            gdb.execute("tbreak __vector_13", to_string=True); gdb.execute("continue", to_string=True); n = 99
        elif gdb.newest_frame().name().startswith("__vector") and job["text"][line - 1].startswith("}"):
            gdb.execute(f"tbreak p.c:{job['irq']}", to_string=True); gdb.execute("continue", to_string=True); n = 99
        else: gdb.execute("step", to_string=True); n = 0
        while not ours(gdb.newest_frame()) and n < 12: gdb.execute("finish", to_string=True); n += 1
    except gdb.error: break
json.dump(steps, open("steps.json", "w"))
gdb.execute("kill", to_string=True)
'''
DELAY = "#pragma once\n#define _delay_ms(x) ((void)0)\n#define _delay_us(x) ((void)0)\n"


def address(names):
    """Where a register lies and how many bytes it has, asked from avr-libc itself."""
    text = "#include <avr/io.h>\n" + "".join(f"@{n.split('.')[0]} bit({n.split('.')[1] if '.' in n else 0})\n" for n in names)
    told = subprocess.run(["avr-gcc", "-mmcu=atmega324a", "-E", "-P", "-"], input=text, capture_output=True, text=True).stdout
    found = {}
    for n, row in zip(names, [r for r in told.split("\n") if r.startswith("@")]):
        m = re.search(r"uint(8|16)_t \*\)\(((?:\(?0x[0-9a-fA-F]+\)?)(?: \+ 0x20)?)\)", row)
        if not m:
            sys.exit(f"no such register: {n}")
        found[n] = (sum(int(x, 16) for x in re.findall(r"0x[0-9a-fA-F]+", m.group(2))), int(m.group(1)) // 8, int(row.split("bit(")[1].strip("() ")) if "." in n else None)
    return found


def parse(text):
    """The program without its signs, and what they say."""
    lines, notes, pins, regs, title, steps = [], {}, {}, [], "", 60
    for row in text.rstrip("\n").split("\n"):
        if row.startswith("//# "):
            title = row[4:]
        elif row.startswith("//% steps"):
            steps = int(row.split()[2])
        elif row.startswith("//% "):
            regs += [(r.split("=")[0], r.split("=")[1] if "=" in r else "") for r in row[4:].split()]
        else:
            code, _, note = row.partition(" //@ ")
            code, _, pin = code.partition(" //< ")
            lines.append(code.rstrip())
            if note:
                notes[len(lines)] = note
            if pin:
                pins[len(lines)] = [tuple(p.split("=")) for p in pin.split()]
    return lines, notes, pins, regs, title, steps


def record(text, name, once=False):
    """`once`: only one round of the endless loop."""
    lines, notes, pins, regs, title, count = parse(text)
    known = address([r for r, _ in regs] + [p for l in pins.values() for p, _ in l if p.isupper()])
    shared = [m.group(1) for l in lines if (m := re.match(r"(?:static )?(?:volatile )?(?:const )?(?:static )?(?:volatile )?(?:u?int\d+_t|char|int|State|[A-Z]\w+) (\w+)(?:\[\w*\])?(?: =.*)?;", l))]
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        (folder / "util").mkdir()
        (folder / "util" / "delay.h").write_text(DELAY)
        (folder / "p.c").write_text("\n".join(lines) + "\n")
        told = subprocess.run("avr-gcc -mmcu=atmega324a -O0 -g -std=gnu99 -Wno-main -DF_CPU=8000000UL -I . -o p.elf p.c".split(), cwd=folder, capture_output=True, text=True)
        if told.returncode:
            sys.exit(f"{name}: {told.stderr}")
        (folder / "job.json").write_text(json.dumps({"port": 1234, "steps": count, "ends": [i + 1 for i, l in enumerate(lines[:-1]) if re.search(r"(while \(1\)|for \(;;\)) \{$", l) and lines[i + 1].strip() == "}"], "waits": {i + 1: i + 3 for i, l in enumerate(lines[:-2]) if re.search(r"while \((?!1\)).*\) \{$", l) and lines[i + 1].strip() == "}"}, "once": once, "loop": next((i + 2 for i, l in enumerate(lines) if re.search(r"while \(1\)", l)), 0), "alone": [i + 2 for i, l in enumerate(lines[:-2]) if re.search(r"while \(1\) \{$", l) and next(x for x in lines[i + 2:] if "_delay_" not in x).strip() == "}"], "irq": 0 if once else next((i + 2 for i, l in enumerate(lines) if re.search(r"while \(1\)", l)), 0) if "ISR(" in text else 0, "text": lines, "globals": shared, "regs": [known[r] for r, _ in regs], "pins": {k: [(known[p][0] if p in known else p, int(v, 0)) for p, v in l] for k, l in pins.items()}}))
        (folder / "t.py").write_text(GDB)
        chip = subprocess.Popen(["simavr", "-g", "-m", "atmega324a", "-f", "8000000", "p.elf"], cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.5)
        try:
            told = subprocess.run(["avr-gdb", "-q", "-nx", "-batch", "-x", "t.py", "p.elf"], cwd=folder, capture_output=True, text=True, timeout=12)
        finally:
            chip.kill()
        if not (folder / "steps.json").exists():
            sys.exit(f"{name}: {told.stdout[-900:]}{told.stderr[-1500:]}")
        steps = json.loads((folder / "steps.json").read_text())
    out = []
    for s in steps:
        show = lambda vs: [{"n": v["n"], "t": v["t"].replace("volatile ", ""), "c": [{k: x for k, x in c.items() if x not in ("", 0, None) or k in ("v", "p", "a")} if v["born"] else {"a": c["a"], **({"l": c["l"]} if c["l"] else {})} for c in v["cells"]]} for v in vs]
        out.append({"line": s["line"], "frames": [{"f": f["f"], "vars": show(f["vars"])} for f in s["frames"]] + ([{"f": "shared", "vars": show(s["shared"])}] if s["shared"] else []), "heap": [], "regs": s["regs"]})
    return {"id": name, "n": title, "code": lines, "notes": notes, "regs": [[r.split(".")[-1], 1 if "." in r else known[r][1] * 8, *([k] if k else [])] for r, k in regs], **({"pins": {k: ", ".join(f"{p} = {v}" for p, v in l if p.isupper() and p[-1] not in "LH") for k, l in pins.items()}} if pins else {}), "steps": out}


if __name__ == "__main__":
    asm = importlib.machinery.SourceFileLoader("trace_asm", str(HERE / "tools/trace-asm.py")).load_module()
    files = sorted(f for f in (HERE / "src/catalog/traces/avr").iterdir() if f.suffix in (".c", ".asm"))
    either = lambda f: (asm.record if f.suffix == ".asm" else record)(f.read_text(), f.stem)
    wanted = sys.argv[1:]
    for f in files if wanted else ():
        if f.stem in wanted:
            t = either(f)
            for s in t["steps"]:
                print(s["line"], [hex(r) for r in s["regs"]], [f"{v['n']}={','.join(str(c.get('v', c.get('p', '?'))) for c in v['c'])}" for f in s["frames"] for v in f["vars"]])
    if wanted:
        sys.exit()
    made = [either(f) for f in files]  # one after the other: simavr always listens on port 1234
    order = {n: i for i, n in enumerate((HERE / "src/catalog/traces/avr/order.txt").read_text().split())}
    made.sort(key=lambda t: order.get(t["id"], 99))
    (HERE / "src/catalog/traces-avr.js").write_text("// Recorded by tools/trace-avr.py from the programs in traces/avr. Do not edit.\n\nexport const CHIP_TRACES = " + json.dumps(made, separators=(",", ":"), ensure_ascii=True) + ";\n")
    for t in made:
        print(f"{t['id']}: {len(t['steps'])} steps, {[hex(r) for r in t['steps'][-1]['regs']]}")
