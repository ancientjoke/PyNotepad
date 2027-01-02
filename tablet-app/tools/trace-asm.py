"""Steps through small assembly programs for the ATmega324A and records registers, flags and memory.

Used by tools/trace-avr.py for the files traces/avr/*.asm and by tools/check-lines.py. In a program
    ;# text             is its title
    ;% r16 SREG PORTB   what to show; X, Y, Z and SP are 16 bits, "0x0100:4" are four bytes of the data memory
    ;% steps 30         stop after so many instructions
    ... ;< PINC=4       from outside: this is at the pins before the instruction runs
    ... ;@ text         what this line is about to do
Needs avra, gdb-avr and simavr.
"""

import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

INC = Path(__file__).resolve().parent / "m324Adef.inc"
GDB = r'''
import gdb, json
job = json.load(open("job.json"))
for c in ("set pagination off", "set confirm off", "set debuginfod enabled off", "set architecture avr:5"):
    try: gdb.execute(c, to_string=True)
    except gdb.error: pass
gdb.execute("target remote :1234", to_string=True)
mem = gdb.selected_inferior()
reg = lambda n: int(gdb.parse_and_eval(f"${n}")) & 0xffff
byte = lambda a: reg("SREG") & 255 if a == 0x5F else bytes(mem.read_memory(0x800000 + a, 1))[0]
def value(what):
    if what in ("X", "Y", "Z"): n = 26 + 2 * "XYZ".index(what); return reg(f"r{n}") & 255 | (reg(f"r{n + 1}") & 255) << 8
    if what == "SP": return reg("SP")
    if what[0] == "r": return reg(what) & 255
    return None
steps = []
for _ in range(job["steps"]):
    pc = int(gdb.parse_and_eval("$pc")) & 0xffff; line = job["lines"].get(str(pc))
    if line is None: gdb.execute("stepi", to_string=True); continue  # inside of a macro
    for a, v in job["pins"].get(str(line), []): mem.write_memory(0x800000 + a, bytes([v]))
    steps.append({"line": line, "regs": [value(n) if a is None else byte(a) for n, a in job["regs"]], "mem": [[byte(a + i) for i in range(n)] for a, n in job["memory"]]})
    if line in job["ends"]: break
    gdb.execute("stepi", to_string=True)
json.dump(steps, open("steps.json", "w"))
gdb.execute("kill", to_string=True)
'''


def parse(text):
    lines, notes, pins, regs, title, steps = [], {}, {}, [], "", 60
    for row in text.rstrip("\n").split("\n"):
        if row.startswith(";# "):
            title = row[3:]
        elif row.startswith(";% steps"):
            steps = int(row.split()[2])
        elif row.startswith(";% "):
            regs += row[3:].split()
        else:
            code, _, note = row.partition(" ;@ ")
            code, _, pin = code.partition(" ;< ")
            lines.append(code.rstrip())
            if note:
                notes[len(lines)] = note
            if pin:
                pins[len(lines)] = [tuple(p.split("=")) for p in pin.split()]
    return lines, notes, pins, regs, title, steps


def places():
    """The addresses of the registers in the data memory, from Atmel's own file."""
    found = {}
    for n, v in re.findall(r"(?m)^\.equ\s+(\w+)\s*=\s*(0x[0-9a-fA-F]+)", INC.read_text(errors="replace")):
        found[n] = int(v, 16) + (0x20 if int(v, 16) < 0x40 else 0)
    return found


def record(text, name):
    lines, notes, pins, regs, title, count = parse(text)
    known = places()
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        (folder / "a.asm").write_text(f'.include "{INC}"\n.cseg\n' + "\n".join(lines) + "\n")
        told = subprocess.run(["avra", "-W", "NoRegDef", "-l", "a.lst", "a.asm"], cwd=folder, capture_output=True, text=True)
        if not (folder / "a.hex").exists() or "no errors" not in told.stdout + told.stderr:
            sys.exit(f"{name}: {(told.stdout + told.stderr)[-900:]}")
        where, at = {}, 0
        listing = (folder / "a.lst").read_text(errors="replace").split("\n")
        for row in listing:
            m = re.match(r"C:([0-9a-f]{6}) (?:[0-9a-f]{4}(?: [0-9a-f]{4})*|  \+)\s+(.*)$", row)
            if m and m.group(2).strip():
                found = next((i for i in range(at, len(lines)) if lines[i].strip() == m.group(2).strip()), None)
                if found is not None:  # what a macro was replaced by is not in the program
                    where[int(m.group(1), 16) * 2] = found + 1
                    at = found + 1
        shown = [r for r in regs if ":" not in r]
        memory = [(int(a, 16), int(n)) for a, n in (r.split(":") for r in regs if ":" in r)]
        ends = [i + 1 for i, l in enumerate(lines) if (m := re.match(r"(\w+):\s+rjmp\s+(\w+)", l)) and m.group(1) == m.group(2)]
        (folder / "job.json").write_text(json.dumps({"steps": count, "lines": where, "ends": ends, "regs": [(r, None if re.fullmatch(r"r\d+|[XYZ]|SP", r) else known[r]) for r in shown], "memory": memory, "pins": {k: [(known[p], int(v, 0)) for p, v in l] for k, l in pins.items()}}))
        (folder / "t.py").write_text(GDB)
        chip = subprocess.Popen(["simavr", "-g", "-m", "atmega324a", "-f", "8000000", "a.hex"], cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.4)
        try:
            told = subprocess.run(["avr-gdb", "-q", "-nx", "-batch", "-x", "t.py"], cwd=folder, capture_output=True, text=True, timeout=20)
        finally:
            chip.kill()
        if not (folder / "steps.json").exists():
            sys.exit(f"{name}: {told.stdout[-900:]}{told.stderr[-1500:]}")
        steps = json.loads((folder / "steps.json").read_text())
    cells = lambda s: [{"n": f"0x{a:04X}", "t": "data memory", "c": [{"a": a + i, "l": f"+{i}" if i else "", "v": str(v)} for i, v in enumerate(vs)]} for (a, n), vs in zip(memory, s["mem"])]
    return {"id": name, "n": title, "lang": "asm", "code": lines, "notes": notes, "regs": [[r, 16 if r in ("X", "Y", "Z", "SP") else 8] for r in shown], **({"pins": {k: ", ".join(f"{p} = {v}" for p, v in l) for k, l in pins.items()}} if pins else {}),
            "steps": [{"line": s["line"], "frames": [{"f": "data memory", "vars": cells(s)}] if memory else [], "heap": [], "regs": s["regs"]} for s in steps]}
