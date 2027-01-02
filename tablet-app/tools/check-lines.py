"""Runs the programs in ":::lines" boxes and checks what stands behind "=>" in them.

    python3 tools/check-lines.py src/catalog/2010/code/17.md ...

"... //@ text => x = 5, PORTB = 0010 1000" says what x and PORTB are after this line has run for the
first time. Programs for the ATmega324A run in simavr, the others under gdb. What is right is not printed.
"""

import importlib.machinery
import re
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
load = lambda n: importlib.machinery.SourceFileLoader(n.replace("-", "_"), str(HERE / f"{n}.py")).load_module()
LINES = re.compile(r"^:::lines (\S+)\n(.*?)^:::$", re.M | re.S)
FLAGS = "CZNVSHTI"


def number(text):
    text = text.strip()
    if re.fullmatch(r"[01]{4}( [01]{4})+", text):
        return int(text.replace(" ", ""), 2)
    try:
        return int(text, 0)
    except ValueError:
        return text.strip("\"'")


def claims(body):
    """What is said: line -> [(name, value)], and the program without it."""
    said, rows = {}, []
    for i, row in enumerate(body.rstrip("\n").split("\n")):
        if " => " in row and re.search(r"(//|;)@", row):
            row, after = row.split(" => ")
            row += " "
            said[i + 1] = [tuple(x.strip() for x in a.split(" = ")) for a in after.split(", ")]
        rows.append(row)
    return said, "\n".join(rows) + "\n"


def look(trace, said, regs):
    wrong, steps = [], trace["steps"]
    for line, values in said.items():
        at = next((i for i, s in enumerate(steps) if s["line"] == line), None)
        if at is None or at + 1 >= len(steps):
            wrong.append(f"line {line} never ran")
            continue
        depth = len(steps[at]["frames"])  # a call goes through other lines first; what counts is when it has come back
        after = next((s for j, s in enumerate(steps) if j > at and len(s["frames"]) <= depth and s["line"] != line), steps[-1])
        back = next((s for j, s in enumerate(steps) if j > at and s["line"] == line + 1), None) if "call" in trace["code"][line - 1] and trace.get("lang") == "asm" else None
        found = dict(zip(regs, after["regs"])) if regs else {}
        pointer = found.get("Z")  # Z is a flag and a pointer; an address is written in hex
        if "SREG" in found:
            found |= {f: found["SREG"] >> b & 1 for b, f in enumerate(FLAGS)}
        for f in reversed(after["frames"][:]):
            for v in f["vars"]:
                for c in v["c"]:
                    found[v["n"] + (c.get("l", "") if c.get("l", "").startswith("[") else f".{c['l']}" if c.get("l") else "")] = c.get("v", "NULL" if c.get("p") == 0 else c.get("p"))
        for name, value in values:
            real = pointer if name == "Z" and value.startswith("0x") else found.get(name, "not there")
            if regs and re.fullmatch(r"'.'", value):
                value = str(ord(value[1]))
            if back and name in regs and back["regs"][regs.index(name)] == number(value):  # after the procedure has come back
                continue
            if str(number(str(real))) != str(number(value)):
                wrong.append(f"line {line}: {name} = {real}, not {value}")
    return wrong


def host(name, body, tool):
    said, text = claims(body)
    if not said:
        return []
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "p.c"
        file.write_text(text)
        return [f"{name}: {w}" for w in look(tool.trace(file), said, [])]


def chip(name, body, avr, asm, whole=False):
    said, text = claims(body)
    if not said:
        return []
    names = {re.sub(r"\[.*", "", n) for v in said.values() for n, _ in v}
    # If everything that is said comes before the loop of main, the loop is left empty: inside one may wait for ever
    rows = text.split("\n")
    loop = max((i for i, r in enumerate(rows) if r == "    while (1) {"), default=None)
    empty = name.endswith(".c") and loop is not None and max(said) <= loop and not whole
    if empty:
        open_ifs = sum(r.startswith("#if") - r.startswith("#endif") for r in rows[:loop])
        text = "\n".join(rows[:loop] + ["    while (1) {", "    }", *["#endif"] * open_ifs, "}"]) + "\n"
    if name.endswith(".asm"):
        regs = sorted({"SREG" if n in FLAGS and len(n) == 1 else n for n in names if not n.startswith("0x")} | {"SREG"} | ({"Z"} if any(n == "Z" and x.startswith("0x") for v in said.values() for n, x in v) else set()))
        places = sorted(n for n in names if n.startswith("0x"))
        t = asm.record(";% " + " ".join(regs + [f"{p}:1" for p in places]) + "\n;% steps 1100\n" + text, name)
    else:
        regs = sorted(n for n in names if re.fullmatch(r"[A-Z][A-Z0-9]+(\.[A-Z0-9_]+)?", n))
        t = avr.record("//% " + " ".join(regs) + "\n//% steps 70\n" + text, name, True) if regs else avr.record("//% steps 70\n" + text, name, True)
        regs = [r for r in regs]
    wrong = look(t, said, regs)
    if empty and any("never ran" in w for w in wrong):  # a function that is called from the loop
        return chip(name, body, avr, asm, True)
    return [f"{name}: {w}" for w in wrong]


if __name__ == "__main__":
    bad, avr, asm, c = 0, load("trace-avr"), load("trace-asm"), load("trace-c")
    for p in sys.argv[1:]:
        programs = [(m.group(1), m.group(2)) for m in LINES.finditer(Path(p).read_text())]
        def one(job):
            try:
                return chip(*job, avr, asm) if "2010" in p else host(*job, c)
            except (SystemExit, Exception) as e:
                return [f"{job[0]}: {type(e).__name__} {str(e)[:600]}"]
        with ThreadPoolExecutor(1 if "2010" in p else 4) as pool:
            wrong = [w for ws in pool.map(one, programs) for w in ws]
        count = sum(len(v) for _, b in programs for v in claims(b)[0].values())
        print(f"{p.split('catalog/')[-1]}: {len(programs)} programs, {count} values", "ok" if not wrong else "\n  " + "\n  ".join(wrong))
        bad += len(wrong)
    sys.exit(bad > 0)
