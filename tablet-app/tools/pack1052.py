"""The MATH1052 pack: what the app shows for each week, with the files that belong to it.

    python3 tools/pack1052.py WORK

WORK holds: pages/L1-00.pdf ... (pages of the lectures), ocr.json ([[lecture, page, bytes, text] ...]),
guides.json (from guides.py), files/ (all other PDFs). The pack goes to material/MATH1052, which is
not part of the repository: the files belong to the university and to the person who uses the app.
"""

import json
import re
import sys
from pathlib import Path

import pymupdf

WEEKS = {
    1: {"name": "First-order equations", "dates": "30 Nov \u2013 2 Dec", "about": "What a differential equation is, slope fields and equilibria, Euler\u2019s method, and the two ways to solve first-order equations: separating and the integrating factor."},
    2: {"name": "Second-order equations", "dates": "7 \u2013 9 Dec", "about": "Linear equations with constant coefficients, springs with and without damping, and undetermined coefficients. The classes work on week 1: first-order equations."},
    3: {"name": "Energy, conics, contours", "dates": "14 \u2013 16 Dec", "about": "The energy principle ends chapter 1. Then functions of two variables: conic sections, contour diagrams, cross-sections, and the first limits. The class works on first-order equations."},
    4: {"name": "Second-order equations and energy in class", "dates": "", "about": "The two applied classes of this week work on Problem Sheet 3 (second-order equations) and Problem Sheet 4 (energy)."},
}
# number, name, lecture, topic in the catalogue, [page of the workbook, what is there]
BOOK = [
    ("1.1", "Introduction", 1, 0, [[11, "What a differential equation is"], [12, "How ODEs arise: populations, falling bodies, springs"], [13, "Checking a solution: $y=Ae^{x^2/2}$ solves $y'=xy$"], [14, "Initial value problem: a flow meter, $V'=2+\\sin t$"], [15, "Riding a bike at constant speed"], [16, "A falling apple: $y''=-g$"], [17, "Throwing an apple"], [18, "Extra: air resistance"], [20, "Analytical and numerical solutions"]]),
    ("1.2", "Slope fields and equilibrium solutions", 1, 0, [[21, "What a slope field shows"], [22, "$y'=2y$"], [23, "$y'=-3(y-1)$"], [24, "$y'=2t+1$ has no equilibrium"], [25, "$y'=y(1-y)$"], [26, "Stability"], [27, "$y'=\\sin 4y$"], [28, "Long-term behaviour"], [29, "Main points"]]),
    ("1.3", "Euler\u2019s method", 2, 0, [[30, "The idea: follow the tangent"], [31, "$y'=2t$, $y(0)=0$ with $\\Delta t=0.2$"], [33, "In Matlab: $y'=\\sin(xy)$"], [34, "When it goes wrong: $y'=y(1-y)$"]]),
    ("1.4", "Separable ODEs", 2, 0, [[35, "Which ones are separable?"], [36, "The steps"], [37, "$y'=x/y$"], [38, "$y'=\\sin x/y$, $y(0)=1$"], [39, "Singular solutions"], [40, "The logistic equation $y'=y(1-y)$"], [41, "$y'=y^2$, main points"]]),
    ("1.5", "Cooling and population growth", 3, 0, [[42, "Newton\u2019s law of cooling"], [43, "Finding the time of death"], [45, "Malthus: exponential growth"], [47, "Verhulst: logistic growth"], [49, "The Pacific halibut fishery"], [50, "Numerical solutions, main points"]]),
    ("1.6", "Linear first-order equations", 3, 0, [[51, "Which ones are linear?"], [52, "The product rule backwards"], [53, "The integrating factor"], [54, "Summary of the steps"], [55, "$y'=y+t$"], [56, "$x^2y'+xy=1$, $y(1)=2$"], [57, "$y'-x^2y=x^2$"], [58, "RL circuit"]]),
    ("1.7", "Second-order equations with constant coefficients", 4, 1, [[60, "Linear, homogeneous"], [61, "Superposition"], [62, "The general solution"], [63, "Reduction of order"], [64, "$x^2y''+2xy'-6y=0$"], [65, "The characteristic equation"], [66, "Two real roots: $y''-3y'+2y=0$"], [67, "A double root"], [68, "$y''+6y'+9y=0$, $y(0)=2$"], [69, "Complex roots: $y''+9y=0$"], [70, "$y''-4y'+5y=0$, $y(0)=1$"], [71, "Challenge: fourth order"], [72, "Main points"]]),
    ("1.8", "Harmonic motion and damping", 5, 1, [[73, "Hooke\u2019s law"], [75, "Amplitude and phase"], [77, "A mass of 9 kg"], [78, "The damped spring"], [80, "Underdamped motion"], [81, "Example: underdamped"], [82, "Critical damping"], [84, "Overdamping"], [85, "Example: overdamped"], [86, "Summary"], [87, "The pendulum"]]),
    ("1.9", "Inhomogeneous equations", 6, 1, [[89, "$y=y_H+y_P$"], [90, "Polynomials: $y''+y'-2y=x^2-2x+3$"], [91, "$3y''-2y'+4y=2x^3+1$"], [92, "$y''+y'-2y=4xe^{2x}$"], [93, "Sums on the right side"], [94, "$y''+4y'+5y=12\\cos x+4\\sin x$, clashes, resonance"]]),
    ("1.10", "The energy principle", 7, 1, [[95, "Conservation of energy"], [98, "Energy diagrams and turning points"], [99, "Equilibrium"], [100, "Constant gravity"], [102, "Elastic energy"], [104, "Speed of a spring"]]),
    ("2.1", "Functions of several variables", 7, 2, [[105, "Introduction"], [106, "A cylinder: $V=\\pi r^2l$"], [107, "Surfaces in Matlab"]]),
    ("2.2", "Conic sections", 7, 2, [[108, "Parabolas"], [109, "Completing the square"], [110, "$y=-3x^2-6x+1$"], [111, "Cutting a cone"], [112, "Circles"], [113, "$x^2+10x+y^2-4y+20=0$"], [114, "Ellipses"], [115, "$x^2-x+9y^2=0$"], [116, "Hyperbolas"], [117, "$x^2-4y^2=9$"], [118, "Quiz"], [119, "Main points"]]),
    ("2.3", "Contour diagrams", 8, 2, [[120, "Lines of equal height"], [121, "$x^2+y^2$"], [122, "The cone"], [123, "$x^2+4y^2-2x+1$"], [124, "The saddle $x^2-y^2$"], [125, "$9x^2-4y^2+2$"], [126, "The trough $z=x^2$"], [127, "$z=x-y^2$, planes"], [128, "Main points"]]),
    ("2.4", "Cross-sections of a surface", 9, 2, [[129, "What a cross-section is"], [130, "A guitar string"], [131, "A cone: $V=\\pi r^2h/3$"], [132, "The saddle"], [133, "Sketching with cross-sections"]]),
    ("3.1", "Limits and continuity", 9, 3, [[134, "One variable"], [136, "Several variables: along the axes"], [138, "Showing that there is no limit"], [139, "Polar coordinates"]]),
]
DAYS = ["Mon 30 Nov", "Tue 1 Dec", "Wed 2 Dec", "Mon 7 Dec", "Tue 8 Dec", "Wed 9 Dec", "Mon 14 Dec", "Tue 15 Dec", "Wed 16 Dec"]
# id, file, title, weeks, part, topic, group, and what it is in that group
FILES = [
    ("AC1", "AppEx1_solutions.pdf", "Applied Class 1 with solutions", [2], "tutorial", 0, "Applied Class 1", "solutions"),
    ("AC2", "AppEx2_solutions.pdf", "Applied Class 2 with solutions", [2], "tutorial", 0, "Applied Class 2", "solutions"),
    ("PS1", "T01-ODE1.pdf", "Problem Sheet 1", [2], "tutorial", 0, "Problem Sheet 1", "questions"),
    ("PS1s", "T01-ODE1-sols.pdf", "Problem Sheet 1 Solutions", [2], "tutorial", 0, "Problem Sheet 1", "solutions"),
    ("PS2", "T02-ODE2-q (revised).pdf", "Problem Sheet 2", [2, 3], "tutorial", 0, "Problem Sheet 2", "questions"),
    ("PS2s", "T02-ODE2 sols.pdf", "Problem Sheet 2 Solutions", [2, 3], "tutorial", 0, "Problem Sheet 2", "solutions"),
    ("PS3", "T03-ODE3(1).pdf", "Problem Sheet 3", [3, 4], "tutorial", 1, "Problem Sheet 3", "questions"),
    ("PS3s", "T03-ODE3-sols.pdf", "Problem Sheet 3 Solutions", [3, 4], "tutorial", 1, "Problem Sheet 3", "solutions"),
    ("PS4", "T04-energy-q.pdf", "Problem Sheet 4", [4], "tutorial", 1, "Problem Sheet 4", "questions"),
    ("PS4p", "MATH1052_Week4_Applied_Class2_Course_Pages.pdf", "Applied Class 2, Week 4: Course Pages", [4], "tutorial", 1, "Problem Sheet 4", "pages"),
    ("G0", "MATH1052_Every_Concept_Step_by_Step.pdf", "Every Concept Step by Step", [], "notes", None, "", ""),
    ("G1", "MATH1052_First_Order_ODEs_Review.pdf", "First-Order ODEs Review", [1], "notes", 0, "", ""),
    ("G2", "MATH1052_Week1-2_Study_Guide.pdf", "Week 1 and 2 Study Guide", [1, 2], "notes", 0, "", ""),
    ("G3", "MATH1052_Week2_Concepts_Explained.pdf", "Week 2 Concepts Explained", [2], "notes", 0, "", ""),
    ("G4", "MATH1052_Week4_Applied_Class1_Review.pdf", "Week 4 Applied Class 1 Review", [4], "notes", 1, "", ""),
    ("G5", "MATH1052_Week4_Applied_Class2_Review.pdf", "Week 4 Applied Class 2 Review", [4], "notes", 1, "", ""),
    ("E1", "Exam Summer 2025.pdf", "Exam Summer 2025", [], "exam", None, "", ""),
    ("E2", "Exam Semester 1 2026.pdf", "Exam Semester 1 2026", [], "exam", None, "", ""),
    ("A1", "MATH1052_Assignment1_Solutions.pdf", "Assignment 1 Solutions", [], "assignment", 0, "", ""),
    ("DB", "MATH1052 Databank.pdf", "Databank", [], "notes", None, "", ""),
    ("FP", "MATH1052 Formulas and procedures.pdf", "Formulas and Procedures", [], "notes", None, "", ""),
    *[(f"P{k}{'s' * s}", f"MATH1052 Practice {k} {'Solutions' if s else 'Questions'}.pdf", f"Practice {k}{' Solutions' * s}", [], "tutorial", None, f"Practice {k}", "solutions" if s else "questions") for k in (1, 2, 3) for s in (0, 1)],
]
# Which week and topic the sections of the guides belong to
EVERY = [(1, 0)] * 10 + [(2, 1)] * 6 + [(3, 1)] + [(3, 2)] * 8 + [(3, 3)] * 3
PLAN = [
    lambda i: EVERY[i],
    lambda i: (1, 0),
    lambda i: None if i in (0, 13) else (1, 0) if i < 8 or i == 12 else (2, 0),
    lambda i: (2, 0),
    lambda i: (4, 1),
    lambda i: (4, 1),
]
SHEETS = {(2, 8): "Problem Sheet 1", (2, 9): "Problem Sheet 2", (2, 10): "Applied Class 1", (2, 11): "Applied Class 2", **{(4, i): "Problem Sheet 3" for i in range(6, 15)}, **{(5, i): "Problem Sheet 4" for i in range(5, 10)}}


def main(work):
    out = Path(__file__).parent.parent / "material" / "MATH1052"
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*"):
        old.unlink()
    files, letters = [], lambda s: re.sub(r"[^a-z0-9]", "", re.sub(r"\$[^$]*\$", "", s.lower()))

    # The lectures, with the page of the workbook on each of their pages
    ocr = json.loads((work / "ocr.json").read_text())
    where = {}
    for n in range(1, 10):
        pages, texts, book = [r for r in ocr if r[0] == n], [], []
        doc = pymupdf.open()
        for _, k, _, text in pages:
            doc.insert_pdf(pymupdf.open(work / "pages" / f"L{n}-{k:02}.pdf"))
            texts.append(re.sub(r"\s+", " ", text).strip())
            found = [int(v) for v in re.findall(r"\b(\d{2,3})\b", " ".join([x for x in text.split("\n") if x.strip()][:3])[:110])]
            last = next((b for b in reversed(book) if b), None)
            # Pages in between were put in by hand
            book.append(next((v for v in found if (last is None and 10 < v < 140) or (last and last < v <= last + 2)), None))
        # Numbers that could not be read, but follow from those around them
        if not book[0] and book[1]:
            book[0] = book[1] - 1
        for k in range(1, len(book) - 1):
            if not book[k] and book[k - 1] and book[k + 1] == book[k - 1] + 2:
                book[k] = book[k - 1] + 1
        doc.save(out / f"lecture-{n}.pdf", garbage=4, deflate=True)
        for k, b in enumerate(book):
            if b:
                where[b] = (n, k)
        print(f"Lecture {n}: {len(pages)} pages, workbook", [b for b in book])
        files.append({"id": f"L{n}", "file": f"lecture-{n}.pdf", "title": f"Lecture {n}", "date": DAYS[n - 1], "weeks": [(n + 2) // 3], "part": "lecture", "topic": next((t for _, _, l, t, _ in BOOK if l == n), 2 if n == 8 else None), "pages": len(pages), "book": book, "texts": texts})
    # Lecture 9 begins with the last page of lecture 8 again: the first place counts
    for f in files:
        for k, b in enumerate(f["book"]):
            if b and where[b][0] > int(f["id"][1:]):
                where[b] = (int(f["id"][1:]), k)
    book = []
    for number, name, _, topic, entries in BOOK:
        for page, _ in entries:
            assert page in where, (number, page)
        first = where[entries[0][0]]
        book.append({"n": number, "name": name, "topic": topic, "week": (first[0] + 2) // 3, "entries": [{"page": p, "text": t, "file": f"L{where[p][0]}", "at": where[p][1]} for p, t in entries]})

    for id, name, title, weeks, part, topic, group, role in FILES:
        source = work / "files" / name
        doc = pymupdf.open(source)
        texts = [re.sub(r"\s+", " ", p.get_text()).strip() for p in doc]
        short = f"{id}.pdf"
        (out / short).write_bytes(source.read_bytes())
        files.append({"id": id, "file": short, "title": title, "weeks": weeks, "part": part, "topic": topic, "group": group, "role": role, "pages": len(doc), "texts": texts})
    for f in files:
        f["bytes"] = (out / f["file"]).stat().st_size

    # The guides
    guides, chapters, lines = json.loads((work / "guides.json").read_text()), [], {}
    names = {f["id"]: f for f in files}
    for g, guide in enumerate(guides):
        file, at = names[f"G{g}"], 0
        texts = [letters(t) for t in file["texts"]]
        titles = [letters(s["title"]) for s in guide["sections"]]
        toc = [sum(t in x for t in titles if len(t) > 6) > 4 for x in texts]
        question = 0
        if guide["intro"]:
            chapters.append({"id": f"g{g}-in", "title": "What each question needs", "guide": f"G{g}", "page": 0, "week": PLAN[g](0)[0], "topic": PLAN[g](0)[1]})
            lines[f"g{g}-in"] = guide["intro"]
        for i, section in enumerate(guide["sections"]):
            at = next((k for k in range(at, len(texts)) if not toc[k] and titles[i][:40] in texts[k]), at)
            plan = PLAN[g](i)
            if not plan:
                continue
            sheet = SHEETS.get((g, i))
            base = {"guide": f"G{g}", "page": at, "week": plan[0], "topic": plan[1], **({"sheet": sheet} if sheet else {})}
            heads = [k for k, l in enumerate(section["lines"]) if isinstance(l, dict) and re.match(r"Q\d+\.", l.get("head", ""))]
            if heads:
                for a, b in zip(heads, [*heads[1:], len(section["lines"])]):
                    question = int(re.match(r"Q(\d+)", section["lines"][a]["head"]).group(1))
                    id, title = f"g{g}-{i}-{question}", re.sub(r"^Q\d+\.\s*", "", section["lines"][a]["head"])
                    at = next((k for k in range(at, len(texts)) if re.search(rf"Q{question}\.", file["texts"][k])), at)
                    chapters.append({"id": id, "title": title, "q": question, **base, "page": at})
                    lines[id] = section["lines"][a + 1:b]
                continue
            id = f"g{g}-{i}"
            q = i - (5 if g == 4 else 4) if g in (4, 5) and sheet else None
            chapters.append({"id": id, "title": section["title"], **({"q": q} if q else {}), **base})
            lines[id] = section["lines"]
    (out / "guides.json").write_text(json.dumps(lines, ensure_ascii=False, separators=(",", ":")))
    index = {"course": "MATH1052", "weeks": [{"n": n, **w} for n, w in WEEKS.items()], "book": book, "files": files, "chapters": chapters}
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    print(len(files), "files,", len(chapters), "chapters,", sum(f["pages"] for f in files), "pages,", round(sum(p.stat().st_size for p in out.iterdir()) / 1e6, 1), "MB")
    for c in chapters:
        print(c["id"], c["guide"], "p.", c["page"] + 1, "week", c["week"], c.get("sheet", ""), c.get("q", ""), c["title"])


main(Path(sys.argv[1]))
