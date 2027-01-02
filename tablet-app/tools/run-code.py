"""Compiles and runs the programs in the chapters of a course, so that every output in the text is real.

    python3 tools/run-code.py src/catalog/2310/01.md ...        checks: does the text say what happens?
    python3 tools/run-code.py --fill src/catalog/2310/01.md     writes the outputs into the text

A block ```c name.c is a file. A block ```term has commands after "$ " and below each what it prints;
"```term keep" is not run (addresses, sessions with a debugger). A block ```c without a name is a piece
of a program: it has to compile, alone or inside of a function, with the declarations after "|" in its
first line. "```c bad" is wrong on purpose. The pieces of a ":::walk name.c" are one file together, and ":::lines name.c" is a file with a text behind each line.
Needs gcc, make, gdb and valgrind.

Texts in a folder 2010 are about the ATmega324A: their C is compiled with avr-gcc, and "```asm name.asm"
or a piece in "```asm" is assembled with avra (packages gcc-avr, avr-libc, avra).
"""

import os
import pty
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

INCLUDES = "".join(f"#include <{h}.h>\n" for h in "stdio stdlib string ctype stdbool stdint limits errno unistd fcntl signal pthread semaphore time math assert stddef inttypes getopt sys/types sys/stat sys/wait sys/socket netdb netinet/in arpa/inet dirent sys/mman".split())
GCC = "gcc -std=gnu99 -Wall -Wextra -pedantic -Wno-unused -Wno-missing-field-initializers -fsyntax-only -x c -".split()
FENCE = re.compile(r"^```(\w+)[ \t]*([^\s|]*)[^\n|]*(?:\|([^\n]*))?\n(.*?)^```$", re.M | re.S)


AVR = "avr-gcc -mmcu=atmega324a -Os -std=gnu99 -Wall -Wextra -Wno-unused -Wno-main -x c -c -o /dev/null -".split()
AVR_INCLUDES = "#define F_CPU 8000000UL\n" + "".join(f"#include <{h}.h>\n" for h in "avr/io avr/interrupt avr/pgmspace util/delay stdint stdio".split())
LINES = re.compile(r"^:::lines (\S+)\n(.*?)^:::$", re.M | re.S)
WALK = re.compile(r"^:::walk (\S+)\n(.*?)^:::$", re.M | re.S)


def joined(text):
    """The files that the walks of a text give: name, language, code, line."""
    for m in WALK.finditer(text):
        # Boxes inside of a walk end with ::: as well; the pieces are what counts
        pieces = [(lang, body) for lang, label, _, body in FENCE.findall(m.group(2)) if lang not in ("term", "text") and label != "bad"]
        yield m.group(1), pieces[0][0], "".join(b for _, b in pieces), text[: m.start()].count("\n") + 1
    for m in LINES.finditer(text):
        body = re.sub(r"(?m)[ \t]*(?:(?://|;|#)@ |(?://|;)< ).*$", "", m.group(2))
        yield m.group(1), m.group(1).split(".")[-1].replace("h", "c") if m.group(1)[-2:] in (".h", ".c") or m.group(1).endswith(".asm") else "sh", body, text[: m.start()].count("\n") + 1


def assembles(text, folder):
    """What avra says about a piece of assembly; registers and labels of the chip are known."""
    file = folder / ".piece.asm"
    text = text.replace('.include "m324Adef.inc"\n', "")
    file.write_text(f'.include "{Path(__file__).parent / "m324Adef.inc"}"\n.cseg\n' + text + "\n")
    told = subprocess.run(["avra", "-W", "NoRegDef", str(file)], capture_output=True, text=True, cwd=folder)
    wrong = [l for l in (told.stdout + told.stderr).split("\n") if "rror" in l and "no errors" not in l and "0 errors" not in l]
    return "\n".join(wrong) if told.returncode or wrong else None


def gas(text):
    """A file of assembly that stands beside C: avr-gcc translates it."""
    told = subprocess.run("avr-gcc -mmcu=atmega324a -x assembler-with-cpp -c -o /dev/null -".split(), input=text.encode(), capture_output=True)
    return told.stderr.decode() if told.returncode else None


def clean(text):
    text = text.replace("\r", "")
    text = re.sub(r"\x1b\[[\d;]*m", "", text)
    text = re.sub(r"==\d+==", "==4711==", text)
    text = re.sub(r" \(BuildId: [0-9a-f]+\)", "", re.sub(r"\(pid=\d+\)", "(pid=4711)", text))
    text = re.sub(r"(?m)^\S+ line \d+: +\d+ (Segmentation fault|Aborted|Floating point exception|Bus error).*$", r"\1 (core dumped)", text)
    text = re.sub(r"(?m)^\S+ line \d+: +\d+ (Killed|Terminated|User defined signal \d|Hangup).*$", r"\1", text)
    text = re.sub(r"(?m)^\.run\.sh: line \d+: ", "bash: ", text)
    text = re.sub(r"/tmp/cc\w{6}\.", "/tmp/ccK3bT8w.", text)
    text = re.sub(r"\| \w+ \| \d{4}-\d\d-\d\d \d\d:\d\d:\d\d [+-]\d{4} \([^)]*\)", "| ada | 2026-03-12 14:05:33 +1000 (Thu, 12 Mar 2026)", text)
    text = re.sub(r"/tmp/tmp[\w-]{8}\b", "/home/ada", text)
    text = re.sub(r"/home/ada/(?=[\w.]+:\d)", "", text)
    return re.sub(r"[ \t]+$", "", text, flags=re.M).rstrip("\n")


def commands(body):
    """The commands of a session; a line that starts with "> " goes on with the one before."""
    found = []
    for line in body.split("\n"):
        if line.startswith("$ "):
            found.append(line[2:])
        elif line.startswith("> ") and found and ("<<" in found[-1] or found[-1].rstrip().endswith("\\") or found[-1].count("'") % 2 or "\n" in found[-1] and not found[-1].endswith("\nEND")):
            found[-1] += "\n" + line[2:]
    return found


def session(body, folder):
    todo, script = commands(body), ["next() { local s=$?; printf '\\001%d\\002' $1; return $s; }", "export TERM=dumb COLUMNS=80", f"export LC_ALL=C LANG=C HOME={folder} TZ=Australia/Brisbane USER=ada PATH=$PATH", "[ -f .state ] && . ./.state"]
    for i, c in enumerate(todo):
        script += [f"next {i}", c]
    script.append(f"echo \"cd '$PWD'\" > {folder}/.state")
    (folder / ".run.sh").write_text("\n".join(script) + "\n")
    # In a terminal of its own: programs write differently when their output goes into a pipe
    ours, theirs = pty.openpty()
    run, got = subprocess.Popen(["bash", ".run.sh"], cwd=folder, stdout=theirs, stderr=theirs, stdin=subprocess.DEVNULL, start_new_session=True), []
    os.close(theirs)
    while True:
        try:
            data = os.read(ours, 65536)
        except OSError:
            break
        if not data:
            break
        got.append(data)
    os.close(ours)
    run.wait(timeout=60)
    out = b"".join(got).decode("utf-8", "replace").replace("\r\n", "\n")
    parts, shown = re.split(r"\x01\d+\x02", out)[1:], []
    for c, text in zip(todo, parts):
        shown.append("$ " + c.replace("\n", "\n> "))
        if clean(text):
            shown.append(clean(text))
    return "\n".join(shown) + "\n"


def compiles(text, declared, avr=False, folder=None):
    tries = [text, f"{declared or ''}\n{text}", f"void piece(void) {{ {declared or ''}\n{text}\n}}", f"int piece(void) {{ {declared or ''}\n{text}\nreturn 0; }}", f"char *piece(void) {{ {declared or ''}\n{text}\nreturn NULL; }}"]
    told = [subprocess.run((AVR + (["-I", str(folder)] if folder else [])) if avr else GCC, input=((AVR_INCLUDES if avr else INCLUDES) + "#line 1\n" + t).encode(), capture_output=True).stderr.decode() for t in tries]
    return None if "" in told else min(told, key=len)


def chapter(path, fill):
    path, wrong = Path(path), []
    text, avr = path.read_text(), "2010" in path.parts
    walks = [(m.start(), m.end()) for m in WALK.finditer(text)]
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        for m in FENCE.finditer(text) if avr else ():  # headers first, so that the programs find them
            if (m.group(2) or "").endswith(".h"):
                (folder / m.group(2)).write_text(m.group(4))
        for file, lang, body, line in joined(text):
            (folder / file).parent.mkdir(parents=True, exist_ok=True)
            (folder / file).write_text(body)
            told = (compiles(body, "", avr, folder) if lang == "c" else assembles(body, folder) if lang == "asm" else None) if avr else None
            if told:
                wrong.append(f"{path.name}:{line}: {file} does not build\n{told[:900]}")

        def block(m):
            lang, label, declared, body = m.groups()
            line = text[: m.start()].count("\n") + 1
            inside = any(a <= m.start() < b for a, b in walks) and lang not in ("term", "text")
            if lang == "term" and label != "keep":
                # In the texts about single concepts "$ ./name" stands alone: name.c is built first, without a warning
                for name in {n for c in commands(body) for n in re.findall(r"(?:^|[ |(;])\./(\w+)", c)} if path.parent.name == "code" else ():
                    if (folder / f"{name}.c").exists() and not (folder / name).exists() and not re.search(rf"-o {name}\b|\bmake\b", body):
                        told = subprocess.run(["gcc", "-std=gnu99", "-Wall", "-Wextra", "-pedantic", "-g", "-pthread", "-o", name, f"{name}.c", "-lm"], cwd=folder, capture_output=True, text=True).stderr
                        if told:
                            wrong.append(f"{path.name}: {name}.c\n{told[:900]}")
                new = session(body, folder)
                if new != body:
                    if fill:
                        return m.group()[: m.start(4) - m.start()] + new + "```"
                    wrong.append(f"{path.name}:{line}: the output is different\n--- text\n{body}--- real\n{new}")
            elif inside or label == "bad":
                pass
            elif avr and (lang == "asm" or (lang == "c" and label)):
                told = gas(body) if label.endswith(".S") else assembles(body, folder) if lang == "asm" else compiles(body, "", True)
                if told:
                    wrong.append(f"{path.name}:{line}: does not build\n{told[:900]}")
            elif label and label not in ("keep", "bad"):
                file = folder / label
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(body)
                if lang == "sh":
                    file.chmod(0o755)
            elif lang == "c" and not label:
                told = compiles(body, declared, avr)
                if told:
                    wrong.append(f"{path.name}:{line}: a piece does not compile\n{told[:900]}")
            for n, l in enumerate(body.split("\n")):
                if len(l) > (125 if lang in ("term", "text") else 90):
                    wrong.append(f"{path.name}:{line + n + 1}: {len(l)} letters in a line")
            return m.group()

        new = FENCE.sub(block, text)
    if fill and new != text:
        path.write_text(new)
    return path.name, wrong


if __name__ == "__main__":
    names = [a for a in sys.argv[1:] if a != "--fill"]
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda p: chapter(p, "--fill" in sys.argv), names))
    for name, wrong in results:
        print(name, "ok" if not wrong else "\n" + "\n".join(wrong))
    sys.exit(any(w for _, w in results))
