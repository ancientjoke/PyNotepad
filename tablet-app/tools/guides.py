"""Study guides written in LaTeX as notes for the catalogue.

    python3 -I tools/guides.py out.json guide.tex ...

The result is a list of guides, each with its sections and their lines in the form that
src/formulas.js shows: texts with $formulas$, **bold** and __italic__, { tex }, { list }, { table },
{ box }, { code } and { own } for a drawing. Drawings (tikz, pgfplots) are compiled with pdflatex
and taken over as outlines, so that they follow the colours of the page.
"""

import colorsys
import json
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SCALE = 1.35
BOXES = {"idea": "idea", "keyidea": "idea", "bigidea": "idea", "keybox": "idea", "why": "idea", "sheet": "note", "example": "example", "mine": "example", "trap": "trap", "warn": "trap", "method": "recipe", "recipe": "recipe", "template": "recipe", "qbox": "question"}
TITLES = {"idea": "The idea", "keyidea": "Key idea", "bigidea": "The big idea", "why": "Why does this work?", "sheet": "Where this shows up in the worksheets", "trap": "Watch out", "warn": "Common mistake", "qbox": "Question"}
DROP = re.compile(r"\\(?:small|scriptsize|footnotesize|normalsize|large|Large|LARGE|Huge|centering|noindent|medskip|smallskip|bigskip|hfill|newpage|clearpage|tableofcontents|maketitle|displaystyle|raggedright|quad|qquad|par|hline|bfseries|itshape|ensuremath|vfill)(?![a-zA-Z])")
unknown = {}


def group(s, i):
    """The end of the group in braces that starts at i, and what is in it."""
    assert s[i] == "{", s[i - 30:i + 30]
    depth = 0
    for k in range(i, len(s)):
        if s[k] == "\\":
            continue
        if s[k] in "{}" and s[k - 1] != "\\":
            depth += 1 if s[k] == "{" else -1
            if not depth:
                return k + 1, s[i + 1:k]
    raise ValueError("no end of a group: " + s[i:i + 80])


def optional(s, i):
    if i < len(s) and s[i] == "[":
        depth = 0
        for k in range(i, len(s)):
            depth += (s[k] in "[{") - (s[k] in "]}")
            if not depth:
                return k + 1, s[i + 1:k]
    return i, ""


def environment(s, i):
    """s[i:] starts with \\begin{name}: the end of it, its name and what is in it."""
    name = re.match(r"\\begin\{(\w+\*?)\}", s[i:]).group(1)
    depth, at = 0, i
    for m in re.finditer(r"\\(begin|end)\{" + re.escape(name) + r"\}", s[i:]):
        depth += 1 if m.group(1) == "begin" else -1
        if not depth:
            at = i + m.end()
            inner = s[i + len(f"\\begin{{{name}}}"):i + m.start()]
            return at, name, inner
    raise ValueError("no end of " + name)


class Guide:
    def __init__(self, path):
        source = "\n".join(line for line in path.read_text().split("\n") if not re.match(r"\s*%", line))
        source = re.sub(r"(?<!\\)%[^\n]*\n[ \t]*", "", source)
        self.head, body = source.split("\\begin{document}", 1)
        body = body.split("\\end{document}")[0]
        self.name, self.drawings, self.macros = path.stem, [], {}
        for m in re.finditer(r"\\newcommand\{\\(dd|ddt|ddx|dydx)\}(?:\[(\d)\])?", self.head):
            _, inner = group(self.head, m.end())
            self.macros[m.group(1)] = (int(m.group(2) or 0), inner)
        self.labels, self.intro = {}, None
        self.sections = self.split(body)

    # Text ------------------------------------------------------------------------------------------
    def expand(self, s):
        for name, (count, inner) in self.macros.items():
            while (m := re.search(r"\\" + name + r"(?![a-zA-Z])", s)):
                end, value = m.end(), inner
                if count:
                    if s[end] != "{":
                        value, end = inner.replace("#1", s[end]), end + 1
                    else:
                        end, arg = group(s, end)
                        value = inner.replace("#1", arg)
                s = s[:m.start()] + value + (" " if s[end:end + 1].isalpha() else "") + s[end:]
        return s

    def maths(self, s):
        s = re.sub(r"\\label\{[^}]*\}", "", self.expand(s))
        s = s.replace("\\nonumber", "").replace("\\ensuremath", "")
        return re.sub(r"\s+", " ", s).strip()

    def text(self, s):
        out, i = [], 0
        while i < len(s):
            c = s[i]
            if c == "$":
                end = i + 1
                while s[end] != "$" or s[end - 1] == "\\":
                    end += 1
                inner = self.maths(s[i + 1:end])
                i = end + 1
                # Letters right behind it belong to it: 20 degrees C, the nth
                letters = re.match(r"[A-Za-z]*", s[i:]).group(0) if inner else ""
                out.append(f"${inner}\\text{{{letters}}}$" if letters else f"${inner}$" if inner else "")
                i += len(letters)
            elif c == "{":
                i, inner = group(s, i)
                out.append(f"**{self.text(inner).strip()}**" if re.match(r"\s*(\\\w+\s*)*\\bfseries", inner) else self.text(inner))
            elif c == "\\":
                m = re.match(r"\\([a-zA-Z]+)\*?|\\(.)", s[i:], re.S)
                word, mark = m.group(1), m.group(2)
                i += m.end()
                if mark is not None:
                    if mark == "(":
                        end = s.index("\\)", i)
                        out.append(f"${self.maths(s[i:end])}$")
                        i = end + 2
                    elif mark == "\\":
                        i, _ = optional(s, i)
                        out.append("\n")
                    else:
                        out.append({",": " ", " ": " ", ";": " ", "!": "", "%": "%", "&": "&", "#": "#", "$": "$", "_": "_", "{": "{", "}": "}", "\n": " ", "-": "", "/": "", "@": ""}.get(mark, mark))
                elif word in ("textbf", "emph", "textit", "underline"):
                    i, inner = group(s, i)
                    sign, inner = "**" if word == "textbf" else "__", self.text(inner)
                    # A sign may not stand beside a blank
                    out.append(re.sub(r"^(\s*)(.*?)(\s*)$", lambda k: f"{k[1]}{sign}{k[2]}{sign}{k[3]}" if k[2] else k[0], inner, flags=re.S))
                elif word in ("fbox", "mbox", "text", "textrm", "texttt", "url", "textcolor", "ensuremath", "parbox"):
                    if word in ("textcolor", "parbox"):
                        i, _ = group(s, i)
                    i, inner = group(s, i)
                    out.append(f"${self.maths(inner)}$" if word == "ensuremath" else inner if word in ("url",) else self.text(inner))
                elif word == "href":
                    i, _ = group(s, i)
                    i, inner = group(s, i)
                    out.append(self.text(inner))
                elif word == "ref":
                    i, inner = group(s, i)
                    out.append(self.labels.get(inner, "?"))
                elif word in ("label", "color", "renewcommand", "addcontentsline", "setlength", "vspace", "hspace", "needspace", "setcounter"):
                    for _ in range({"renewcommand": 2, "addcontentsline": 3, "setlength": 2, "setcounter": 2}.get(word, 1)):
                        while s[i:i + 1].isspace():
                            i += 1
                        i, _ = group(s, i)
                elif word in ("checkmark", "dots", "ldots", "times", "textendash", "S", "to", "rightarrow"):
                    out.append({"checkmark": "\u2713", "dots": "\u2026", "ldots": "\u2026", "times": "\u00d7", "textendash": "\u2013", "S": "\u00a7", "to": "\u2192", "rightarrow": "\u2192"}[word])
                    while s[i:i + 1] == " ":
                        i += 1
                        if out[-1] != " ":
                            out.append(" ")
                elif not DROP.fullmatch("\\" + word):
                    unknown[word] = unknown.get(word, 0) + 1
                else:
                    out.append(" ")
            else:
                out.append("\u00a0" if c == "~" else c)
                i += 1
        result = "".join(out)
        # Only outside of formulas
        parts = re.split(r"(\$[^$]*\$)", result)
        parts = [p if k % 2 else p.replace("---", "\u2013").replace("--", "\u2013").replace("``", "\u201c").replace("''", "\u201d").replace("`", "\u2018").replace("'", "\u2019") for k, p in enumerate(parts)]
        return "".join(parts)

    def say(self, s):
        """Text as lines: one for each line that is broken on purpose."""
        lines = [re.sub(r"\s+([.,;:!?])(?=\s|$)", r"\1", re.sub(r"[ \t\n]+", " ", part)).strip() for part in self.text(s).split("\n\n")]
        return [line for line in lines if re.sub(r"[\s*_.,]", "", line)]

    # Blocks -----------------------------------------------------------------------------------------
    TOKEN = re.compile(r"\\begin\{(\w+\*?)\}|\\\[|\n[ \t]*\n|\\(step|why|ans|answer|sol|question|par|newpage|newcommand|renewcommand|subsection|subsubsection|paragraph|fbox)(?![a-zA-Z])\*?|\\\\(?:\[[^\]]*\])?|\$|\\[%$&#]")

    def lines(self, s):
        out, buffer, i = [], "", 0

        def flush():
            nonlocal buffer
            for line in self.say(buffer):
                out.append(line)
            buffer = ""
        while i < len(s):
            m = self.TOKEN.search(s, i)
            if not m:
                buffer += s[i:]
                break
            buffer += s[i:m.start()]
            i, token = m.end(), m.group(0)
            word = m.group(2)
            if token == "$":
                end = i
                while s[end] != "$" or s[end - 1] == "\\":
                    end += 1
                buffer += s[m.start():end + 1]
                i = end + 1
            elif token == "\\[":
                flush()
                end = s.index("\\]", i)
                out.append({"tex": self.maths(s[i:end])})
                i = end + 2
            elif m.group(1):
                i, name, inner = environment(s, m.start())
                flush()
                out += self.block(name, inner)
            elif not token.strip() or token.startswith("\\\\") or word in ("par", "newpage"):
                flush()
            elif word == "step":
                i, inner = group(s, i)
                flush()
                buffer = f"\\textbf{{Step {inner}.}} "
            elif word == "sol":
                i, inner = group(s, i)
                flush()
                out.append({"head": f"Question {inner}"})
            elif word == "why":
                i, inner = group(s, i)
                flush()
                out.append({"text": "Why: " + " ".join(self.say(inner)), "soft": True})
            elif word in ("ans", "answer"):
                i, inner = group(s, i)
                flush()
                if word == "ans" and "ensuremath" in self.definition("ans"):
                    out.append({"box": "answer", "lines": [{"tex": self.maths(inner)}]})
                else:
                    out.append({"box": "answer", "lines": self.lines(inner)})
            elif word == "question":
                i, _ = group(s, i)
            elif word in ("subsection", "subsubsection", "paragraph"):
                i, inner = group(s, i)
                flush()
                out.append({"head": " ".join(self.say(inner))})
            elif word == "fbox":
                i, inner = group(s, i)
                flush()
                out.append({"box": "answer", "lines": self.lines(inner)})
            elif word in ("newcommand", "renewcommand"):
                while s[i] == "{" or s[i] == "[":
                    i, _ = group(s, i) if s[i] == "{" else optional(s, i)
            else:
                buffer += token
        flush()
        return out

    def definition(self, name):
        m = re.search(r"\\newcommand\{\\" + name + r"\}\[\d\]", self.head)
        return group(self.head, m.end())[1] if m else ""

    def block(self, name, inner):
        if name in ("center", "flushleft", "minipage", "scope"):
            if name == "minipage":
                i, _ = optional(inner, 0)
                i, _ = group(inner, i)
                inner = inner[i:]
            return self.lines(inner)
        if name in ("align*", "align", "gather*", "equation*", "equation"):
            tex = self.maths(inner)
            return [{"tex": f"\\begin{{aligned}}{tex}\\end{{aligned}}" if "align" in name else tex}]
        if name in ("itemize", "enumerate"):
            i, options = optional(inner, 0)
            return [self.items(inner[i:], name == "enumerate" and ("a" if "alph" in options else "i" if "roman" in options else "1"))]
        if name in ("tabular", "array"):
            return [self.table(inner)]
        if name == "verbatim":
            return [{"code": inner.strip("\n")}]
        if name == "tikzpicture":
            self.drawings.append("\\begin{tikzpicture}" + inner + "\\end{tikzpicture}")
            return [{"own": len(self.drawings) - 1}]
        if name in BOXES:
            title, i = TITLES.get(name, ""), 0
            m = re.search(r"\\newtcolorbox\{" + name + r"\}(\[\d\])?(\[\])?", self.head)
            shape = group(self.head, m.end())[1]
            if m.group(1):
                i, given = optional(inner, 0) if m.group(2) else group(inner, 0)
                pattern = re.search(r"(?<![a-z])title=\{?([^},]*)", shape).group(1)
                title = pattern.replace("#1", given) if given or "#1" in pattern else pattern
            return [{"box": BOXES[name], "title": " ".join(self.say(title)), "lines": self.lines(inner[i:])}]
        unknown["env " + name] = 1
        return self.lines(inner)

    def items(self, s, numbered):
        parts, depth, start = [], 0, None
        for m in re.finditer(r"\\begin\{\w+\*?\}|\\end\{\w+\*?\}|\\item(?![a-zA-Z])(\[[^\]]*\])?", s):
            token = m.group(0)
            if token.startswith("\\begin"):
                depth += 1
            elif token.startswith("\\end"):
                depth -= 1
            elif not depth:
                if start is not None:
                    parts.append(s[start[0]:m.start()] if not start[1] else f"\\textbf{{{start[1][1:-1]}}} " + s[start[0]:m.start()])
                start = (m.end(), m.group(1))
        if start:
            parts.append(s[start[0]:] if not start[1] else f"\\textbf{{{start[1][1:-1]}}} " + s[start[0]:])
        entries = [self.lines(p) for p in parts]
        entries = [e[0] if len(e) == 1 and isinstance(e[0], str) else e for e in entries if e]
        return {"list": entries, **({"numbered": numbered} if numbered else {})}

    def table(self, s):
        s = s[optional(s, 0)[0]:]
        i, _ = group(s, 0)
        s = re.sub(r"\\(?:cmidrule|cline)(?:\([a-z]+\))?\{[^}]*\}", "", s[i:]).replace("\\addlinespace", "")
        rows, cell, row, depth, i, rule, head = [], "", [], 0, 0, False, False
        while i < len(s):
            if s.startswith("\\\\", i) and not depth:
                i, _ = optional(s, i + 2)
                row.append(cell)
                rows.append(row)
                row, cell = [], ""
                if len(rows) == 1:
                    head = bool(re.match(r"\s*\\(midrule|hline)", s[i:]))
                continue
            if s[i] == "\\" and s[i + 1:i + 2] in ("&", "%", "{", "}", "$"):
                cell += s[i:i + 2]
                i += 2
                continue
            if m := re.match(r"\\(toprule|midrule|bottomrule|hline)", s[i:]):
                i += m.end()
                continue
            if m := re.match(r"\\begin\{\w+\*?\}", s[i:]):
                end, _, _ = environment(s, i)
                cell += s[i:end]
                i = end
                continue
            depth += (s[i] == "{") - (s[i] == "}")
            if s[i] == "&" and not depth:
                row.append(cell)
                cell = ""
            else:
                cell += s[i]
            i += 1
        if cell.strip() or row:
            rows.append([*row, cell])
        cells = [[" ".join(self.say(c)) for c in r] for r in rows]
        cells = [r for r in cells if any(r)]
        head = head and s.count("\\hline") < len(rows) + 2 or all(not c or c.startswith("**") for c in cells[0]) and len(cells) > 1
        return {"table": [[c.strip("*") if c.startswith("**") and c.endswith("**") and c.count("**") == 2 else c for c in cells[0]] if head else cells[0], *cells[1:]], **({} if head else {"plain": True})}

    # Sections ---------------------------------------------------------------------------------------
    def split(self, body):
        found, part, n = [], "", 0
        marks = list(re.finditer(r"\\(part|section|setcounter)(\*?)\{", body))
        heads = []
        for m in marks:
            end, name = group(body, m.end() - 1)
            if m.group(1) == "setcounter":
                if name == "section":
                    n = 0
                continue
            heads.append((m.start(), end, m.group(1), bool(m.group(2)), name))
        numbered = []
        for k, (start, end, kind, star, name) in enumerate(heads):
            if not star and kind == "section":
                n += 1
            label = re.match(r"\s*\\label\{([^}]*)\}", body[end:])
            if label:
                self.labels[label.group(1)] = str(n)
            numbered.append((start, end, kind, star, name, n))
        # What stands before the first section counts only if it is more than a title
        intro = self.lines(body[:numbered[0][0]])
        if any(isinstance(l, dict) and "table" in l for l in intro):
            first = next(k for k, l in enumerate(intro) if isinstance(l, dict) and "table" in l)
            self.intro = intro[first:]
        for k, (start, end, kind, star, name, n) in enumerate(numbered):
            stop = numbered[k + 1][0] if k + 1 < len(numbered) else len(body)
            title = " ".join(self.say(re.sub(r"\\label\{[^}]*\}", "", name)))
            if kind == "part" or star and re.match(r"Part|Chapter|Lecture", title):
                part = title
                rest = self.lines(body[end:stop])
                if rest:
                    found.append({"part": part, "title": title, "lines": rest})
                continue
            found.append({"part": part, "title": title, "n": None if star else n, "lines": self.lines(body[end:stop])})
        return found

    def draw(self):
        """The drawings as outlines."""
        keep = [line for line in re.findall(r"\\(?:usepackage|usetikzlibrary|definecolor|colorlet)[^\n]*", self.head) if not re.search(r"geometry|hyperref|titlesec|tcolorbox|parskip|enumitem|fancyhdr|microtype|needspace", line)]
        rest = [self.head[m.start():group(self.head, m.end() - 1)[0]] for m in re.finditer(r"\\pgfplotsset\{", self.head)]
        for m in re.finditer(r"\\newcommand\{\\(\w+)\}(\[\d\])?", self.head):
            if m.group(1) not in ("ans", "answer", "question", "step", "why", "sol"):
                rest.append(self.head[m.start():group(self.head, m.end())[0]])
        front = "\\documentclass[border=3pt]{standalone}\n\\usepackage{tikz}\n" + "\n".join(keep + rest) + "\n\\begin{document}\n"

        def one(source):
            with tempfile.TemporaryDirectory() as folder:
                Path(folder, "d.tex").write_text(front + source + "\n\\end{document}")
                run = subprocess.run(["pdflatex", "-interaction=nonstopmode", "d.tex"], cwd=folder, capture_output=True, text=True, errors="replace")
                if not Path(folder, "d.pdf").exists():
                    raise RuntimeError(self.name + "\n" + "\n".join(x for x in run.stdout.split("\n") if x.startswith("!"))[:600] + source[:300])
                subprocess.run(["pdftocairo", "-svg", "d.pdf", "d.svg"], cwd=folder, check=True)
                return outlines(Path(folder, "d.svg").read_text())
        with ThreadPoolExecutor(4) as pool:
            return list(pool.map(one, self.drawings))


# Drawings ---------------------------------------------------------------------------------------------

def tint(value):
    """A colour of the drawing: (name in the app or None for that of the ink, how strongly)."""
    rgb = [float(v) / 100 for v in re.findall(r"([\d.]+)%", value)]
    if len(rgb) != 3:
        return "#7d8794", 0.3
    hue, light, full = colorsys.rgb_to_hls(*rgb)
    spread = max(rgb) - min(rgb)
    if spread < 0.06:
        return (None, 1) if light < 0.35 else ("#7d8794", 1) if light < 0.75 else ("#7d8794", 0.25) if light < 0.97 else (None, 0)
    colours = {0: "#d62828", 30: "#f77f00", 120: "#2e9e44", 180: "#0e9f9a", 230: "#1e66f5", 275: "#7c3aed", 360: "#d62828"}
    name = colours[min(colours, key=lambda h: abs(h - hue * 360))]
    return name, 0.2 if light > 0.85 else 1


def points(d, m):
    """A path as polylines with curves: [[('M'|'L'|'C'|'Z', coordinates)]] after the matrix m."""
    out, current = [], None
    for c, rest in re.findall(r"([MLCZHV])([^MLCZHV]*)", d):
        v = [float(x) for x in re.findall(r"-?[\d.]+(?:e-?\d+)?", rest)]
        if c == "H":
            c, v = "L", [v[0], current[1]]
        elif c == "V":
            c, v = "L", [current[0], v[0]]
        if v:
            current = v[-2:]
        out.append((c, [k for i in range(0, len(v), 2) for k in (m[0] * v[i] + m[2] * v[i + 1] + m[4], m[1] * v[i] + m[3] * v[i + 1] + m[5])]))
    return out


def times(a, b):
    return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]


def flat(path):
    """Curves as short lines: [[(x, y) ...]]"""
    lines, now = [], []
    for c, v in path:
        if c == "M":
            now = [(v[0], v[1])]
            lines.append(now)
        elif c == "L":
            now.append((v[0], v[1]))
        elif c == "C":
            (x0, y0) = now[-1]
            for k in range(1, 13):
                t = k / 12
                a, b, e, f = (1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3
                now.append((a * x0 + b * v[0] + e * v[2] + f * v[4], a * y0 + b * v[1] + e * v[3] + f * v[5]))
        elif c == "Z" and now:
            now.append(now[0])
    return lines


def cut(lines, box):
    """What of the lines is inside of the box."""
    x0, y0, x1, y1 = box
    out = []
    for line in lines:
        now = []
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            t0, t1, dx, dy = 0, 1, bx - ax, by - ay
            for p, q in ((-dx, ax - x0), (dx, x1 - ax), (-dy, ay - y0), (dy, y1 - ay)):
                if p == 0:
                    if q < 0:
                        t0 = 2
                elif p < 0:
                    t0 = max(t0, q / p)
                else:
                    t1 = min(t1, q / p)
            if t0 > t1:
                now = []
                continue
            a, b = (ax + t0 * dx, ay + t0 * dy), (ax + t1 * dx, ay + t1 * dy)
            if now and abs(now[-1][0] - a[0]) + abs(now[-1][1] - a[1]) < 0.01:
                now.append(b)
            else:
                now = [a, b]
                out.append(now)
    return out


def dashed(lines, pattern):
    out = []
    for line in lines:
        k, left, on, now = 0, pattern[0], True, [line[0]]
        for a, b in zip(line, line[1:]):
            long = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5
            done = 0
            while long - done > left:
                done += left
                p = (a[0] + (b[0] - a[0]) * done / long, a[1] + (b[1] - a[1]) * done / long)
                if on:
                    out.append([*now, p])
                now, on, k = [p], not on, (k + 1) % len(pattern)
                left = pattern[k]
            left -= long - done
            now.append(b)
        if on and len(now) > 1:
            out.append(now)
    return out


def outlines(svg):
    space = "{http://www.w3.org/2000/svg}"
    root = ET.fromstring(svg)
    ids = {e.get("id"): e for e in root.iter() if e.get("id")}
    parts, number = [], lambda v: str(round(v * SCALE, 1)).removesuffix(".0")
    write = lambda path: "".join(c + " ".join(number(x) for x in v) for c, v in path)

    def add(colour, strength, width, d, filled):
        if not d or not strength:
            return
        last = parts[-1] if parts else None
        if last and last[0] == colour and last[1] == width and bool(last[3]) == filled and last[4] == strength and strength == 1:
            last[2] += d
        else:
            parts.append([colour, width, d, filled, strength])

    def walk(e, m, look, box):
        look = {**look, **{k: v for k, v in e.attrib.items() if k in ("fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "stroke-dasharray")}}
        if e.get("transform"):
            m = times(m, [float(v) for v in re.findall(r"-?[\d.]+(?:e-?\d+)?", e.get("transform"))])
        if e.get("clip-path"):
            clip = ids[re.search(r"#([\w-]+)", e.get("clip-path")).group(1)]
            xy = [p for q in clip.iter(space + "path") for line in flat(points(q.get("d"), m)) for p in line]
            if xy:
                mine = (min(p[0] for p in xy), min(p[1] for p in xy), max(p[0] for p in xy), max(p[1] for p in xy))
                box = mine if not box else (max(box[0], mine[0]), max(box[1], mine[1]), min(box[2], mine[2]), min(box[3], mine[3]))
        tag = e.tag.removeprefix(space)
        if tag in ("defs", "clipPath", "pattern", "symbol"):
            return
        if tag == "use":
            target = ids[e.get("{http://www.w3.org/1999/xlink}href")[1:]]
            walk(target, times(m, [1, 0, 0, 1, float(e.get("x", 0)), float(e.get("y", 0))]), look, box)
            return
        if tag in ("path", "rect"):
            d = e.get("d") if tag == "path" else f"M {e.get('x', 0)} {e.get('y', 0)} h 0"
            path = points(d, m) if tag == "path" else []
            if path and look.get("fill", "none") != "none":
                colour, strength = tint(look["fill"])
                add(colour, round(strength * float(look.get("fill-opacity", 1)), 2), 1, write(path), True)
            if path and look.get("stroke", "none") != "none":
                colour, strength = tint(look["stroke"])
                width = float(look.get("stroke-width", 1)) * abs(m[0] * m[3] - m[1] * m[2]) ** 0.5
                lines = flat(path)
                outside = box and any(not (box[0] - 1 <= x <= box[2] + 1 and box[1] - 1 <= y <= box[3] + 1) for line in lines for x, y in line)
                pattern = [float(v) for v in re.findall(r"[\d.]+", look.get("stroke-dasharray", ""))]
                if outside or pattern:
                    lines = cut(lines, box) if outside else lines
                    lines = dashed(lines, pattern * (2 if len(pattern) % 2 else 1)) if pattern and sum(pattern) else lines
                    d = "".join("M" + "L".join(f"{number(x)} {number(y)}" for x, y in line) for line in lines)
                else:
                    d = write(path)
                add(colour, strength, round(max(0.8, width * 1.5), 2), d, False)
            return
        for child in e:
            walk(child, m, look, box)
    walk(root, [1, 0, 0, 1, 0, 0], {}, None)
    w, h = (float(re.sub(r"[^\d.]", "", root.get(k))) * SCALE for k in ("width", "height"))
    for p in parts:
        if p[4] == 1:
            del p[4 if p[3] else 3:]
    return {"w": round(w), "h": round(h), "d": "M0 0", "parts": parts, "t": [], "flat": True, "line": True}


def main(out, *names):
    guides = []
    for name in names:
        guide = Guide(Path(name))
        drawings = guide.draw()

        def fill(lines):
            for line in lines:
                if isinstance(line, list):
                    fill(line)
                elif isinstance(line, dict):
                    if isinstance(line.get("own"), int):
                        line["own"] = drawings[line["own"]]
                    fill(line.get("lines", []))
                    fill(line.get("list", []))
        for section in guide.sections:
            fill(section["lines"])
        guides.append({"name": guide.name, "intro": guide.intro, "sections": guide.sections})
        print(f"{guide.name}: {len(guide.sections)} sections, {len(drawings)} drawings")
    Path(out).write_text(json.dumps(guides, ensure_ascii=False, separators=(",", ":")))
    if unknown:
        print("Not understood:", unknown)


if __name__ == "__main__":
    main(*sys.argv[1:])
