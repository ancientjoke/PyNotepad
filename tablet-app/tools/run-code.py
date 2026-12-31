"""Compiles and runs the programs in the chapters of a course, so that every output in the text is real.

    python3 tools/run-code.py src/catalog/2310/01.md ...        checks: does the text say what happens?
    python3 tools/run-code.py --fill src/catalog/2310/01.md     writes the outputs into the text

A block ```c name.c is a file. A block ```term has commands after "$ " and below each what it prints;
"```term keep" is not run (addresses, sessions with a debugger). A block ```c without a name is a piece
of a program: it has to compile, alone or inside of a function, with the declarations after "|" in its
first line. "```c bad" is wrong on purpose. Needs gcc, make, gdb and valgrind.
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


def clean(text):
    text = text.replace("\r", "")
    text = re.sub(r"\x1b\[[\d;]*m", "", text)
    text = re.sub(r"==\d+==", "==4711==", text)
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


def compiles(text, declared):
    tries = [text, f"{declared or ''}\n{text}", f"void piece(void) {{ {declared or ''}\n{text}\n}}", f"int piece(void) {{ {declared or ''}\n{text}\nreturn 0; }}", f"char *piece(void) {{ {declared or ''}\n{text}\nreturn NULL; }}"]
    told = [subprocess.run(GCC, input=(INCLUDES + "#line 1\n" + t).encode(), capture_output=True).stderr.decode() for t in tries]
    return None if "" in told else min(told, key=len)


def chapter(path, fill):
    path, wrong = Path(path), []
    text = path.read_text()
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)

        def block(m):
            lang, label, declared, body = m.groups()
            line = text[: m.start()].count("\n") + 1
            if lang == "term" and label != "keep":
                new = session(body, folder)
                if new != body:
                    if fill:
                        return m.group()[: m.start(4) - m.start()] + new + "```"
                    wrong.append(f"{path.name}:{line}: the output is different\n--- text\n{body}--- real\n{new}")
            elif label and label not in ("keep", "bad"):
                file = folder / label
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(body)
                if lang == "sh":
                    file.chmod(0o755)
            elif lang == "c" and not label:
                told = compiles(body, declared)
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
