"""The CSSE2010 pack: lectures, labs, exercises and exams by week, with an index of the slides.

    python3 -I tools/pack2010.py WORK

WORK holds zip/ and rar2/, the two archives of the course as they were unpacked. The pack goes to
material/CSSE2010, which is not part of the repository: the files belong to the university and to the
person who uses the app. Midsem, final and lab exam are included as they are, without explanations.
"""

import html
import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pymupdf

pymupdf.TOOLS.mupdf_display_errors(False)

WEEKS = {
    1: ("Numbers and gates", "Binary, hexadecimal and the five ways to write negative numbers. Then the seven gates."),
    2: ("Boolean algebra and adders", "From a truth table to the smallest circuit, the breadboard, and circuits that add and subtract."),
    3: ("Multiplexers and flip-flops", "Parts that choose and decode, and the first circuits that remember something."),
    4: ("Shift registers and counters", "Registers that shift, the combination lock, and counters designed by a table."),
    5: ("State machines and the processor", "State diagrams and the 101 detector, the ALU from bit slices, the control unit, and first steps in AVR assembly."),
    6: ("Instruction set architecture", "Memory, buses, endianness, instructions and addressing modes."),
    7: ("C for the chip", "Bits, pointers and macros in C, and the seven-segment display."),
    8: ("Ports and timers", "GPIO in C, flow of control and the stack, and timers that count on their own."),
    9: ("PWM and interrupts", "Pulse width modulation, interrupts and the stopwatch, and how the assembler works."),
    10: ("Serial, ADC and SPI", "The UART with a ring buffer, the joystick, and the LED matrix."),
}
# id, part of the path, title, week, topic, and what is on which slide
LECTURES = [
    ("L1", "lectures/Lec01", "Lecture 1: Bits, Bytes and Binary", 1, 0, "9 Levels of abstraction;12 Bits, bytes, words;13 Binary to decimal;14 Decimal to binary: powers of two;15 Decimal to binary: dividing;16 MSB and LSB;17 Range of numbers;18 Octal and hexadecimal;20 How one writes the base"),
    ("L2", "lectures/Lec02", "Lecture 2: Logic Gates", 1, 1, "6 NOT, AND, OR;7 NAND, NOR, XOR;8 XNOR;11 Boolean functions;13 Four ways to write a function;14 Logic diagrams;15 Gates in chips;16 Sum of products;18 The majority circuit;19 Equivalent functions;20 Boolean identities;21 Simplifying;22 De Morgan;23 Everything from NAND or NOR"),
    ("L3", "lectures/lec03", "Lecture 3: Binary Arithmetic", 2, 2, "3 Signed magnitude;4 Two\u2019s complement;8 Adding in two formats;9 Overflow;11 Half adder;14 Full adder: the table;15 Full adder: the circuit;16 Ripple-carry adder"),
    ("L4", "wk2/Lec04", "Lecture 4: Combinational Logic", 2, 2, "5 Subtracting;7 Adder-subtractor;9 Multiplexer;10 4-to-1 multiplexer from gates;13 Decoder;14 3-to-8 decoder from gates;15 Timing diagrams;18 Propagation delay"),
    ("L5", "lectures/Lec05", "Lecture 5: Flip-Flops", 3, 3, "4 Circuits that remember;5 D flip-flop;7 Characteristic table;10 SR latch;12 Latch or flip-flop?;13 A real D flip-flop;14 Symbols;15 Flip-flop chips;17 Sequential circuits"),
    ("L6", "lectures/Lec06", "Lecture 6: Shift Registers", 3, 3, "4 Preset and clear;8 Registers;9 Shift register;10 Serial and parallel;11 Parallel load;13 In both directions;14 Universal shift register;17 The combination lock"),
    ("L7", "wk4/lec07", "Lecture 7: Counters", 4, 4, "4 Kinds of shift registers;8 One-bit counter;9 Binary counting;10 Present and next state;11 Designing a counter;12 From the circuit to the sequence;14 Unused states"),
    ("L8", "wk5/Lec08", "Lecture 8: State Machines", 4, 4, "3 State, input, output;5 Finding the states;7 Moore and Mealy;9 State diagrams;11 Up/down counter;13 With two inputs;14 Completeness;15 One-dimensional table;16 Two-dimensional table;18 State encoding;20 Sequence detector 101;21 The eight steps"),
    ("L9", "avr/lec09", "Lecture 9: ALU and Control Unit", 5, 5, "3 Parts of a processor;4 Registers;6 One bit of the ALU;8 The whole slice;10 Eight slices;11 B \u2212 A;12 Useful control inputs;13 Fetch, decode, execute;15 Data path;17 Control signals;21 Status register;22 Example: 8 \u2212 9"),
    ("L11", "wk6/Lec11", "Lecture 11: Instruction Set Architecture 1", 6, 7, "2 What an ISA is;5 Memory;6 A memory of 4 \u00d7 3 bits;8 Bus sizes;10 Alignment;13 Address spaces;14 The memories of the AVR;15 Endianness;21 AVR registers;22 X, Y and Z;23 I/O registers;25 Instructions;27 in and out"),
    ("L12", "wk6/Lec12", "Lecture 12: Instruction Set Architecture 2", 6, 5, "6 Load and store;8 Dyadic instructions;9 Monadic instructions;10 Shifting;11 Rotating;13 Comparing;14 Branches;15 Addressing modes;16 Indirect addressing;18 Data types;20 Adding 16 bits"),
    ("L13", "wk7/Lec13", "Lecture 13: Introduction to C", 7, 6, "4 Structure of a program;5 Variables;7 Functions;8 Constants;9 Operators;10 Shifting and assigning;11 i++ and ++i;13 if"),
    ("L14", "wk7/Lec14", "Lecture 14: More C", 7, 6, "3 Arrays;4 Pointers;6 Calculating with pointers;7 Going through an array;11 Preprocessor;13 How registers become variables;15 Seven-segment display;17 The program for it"),
    ("L15", "Lec15-Flow", "Lecture 15: Flow of Control", 8, 6, "4 Flow of control;7 A branch in assembly;8 The S bit;9 All branches;10 Jumps;11 Procedures;14 The return address;15 Use of the stack;16 Setting up the stack;18 Timers;20 Prescaling;21 Clock selection"),
    ("L16", "Lec16-Pulse", "Lecture 16: Pulse Width Modulation", 9, 6, "5 The three timers;6 Duty cycle;7 Average value;11 Fast PWM;12 Mode 3;13 Mode 7;14 Phase correct"),
    ("L17", "Lec17-Inter", "Lecture 17: Interrupts", 9, 6, "3 Stack;4 A function call;7 Polling;8 Interrupts;10 Finding the handler;12 Vector table;13 Preserving registers;14 What the hardware does;15 What the software does;18 Template in assembly;20 In C;21 Setting up;22 volatile;24 Priority"),
    ("L18", "Lec18-Serial", "Lecture 18: Serial I/O and ADC", 10, 8, "5 Three switches;6 Serial communication;9 UART frames;10 Parity;13 Recovering the data;14 Baud rate;15 UBRR;16 The UART inside;18 UCSR registers;20 Interrupts;23 Analogue to digital;24 The ADC of the ATmega324A"),
]
# group, week, topic, [id, part of the path, title, role]
LABS = [
    ("Lab 2: Logic Gates", 2, 1, [("B2", "wk2/Lab02", "Lab 2: Logic Gates", "Slides")]),
    ("Exercises Week 2", 2, 1, [("X2", "week_2_exercises", "Exercises Week 2", "Questions")]),
    ("Lab 4: Combinational Logic", 3, 2, [("B4p", "Lab04-prep", "Lab 4 Preparation", "Preparation"), ("B4", "Lab04-Comb", "Lab 4: Combinational Logic", "Slides")]),
    ("Lab 5: Flip-Flops", 3, 3, [("B5", "Lab05-Flip", "Lab 5: Flip-Flops", "Slides")]),
    ("Lab 6: Shift Registers", 4, 3, [("B6p", "Lab06-prep", "Lab 6 Preparation", "Preparation"), ("B6", "Lab06-Shift", "Lab 6: Shift Registers", "Slides")]),
    ("Lab 7: Counters", 4, 4, [("B7p", "Lab07-prep", "Lab 7 Preparation", "Preparation"), ("B7", "Lab07-Count", "Lab 7: Counters", "Slides"), ("B7t", "lab7_task1", "Lab 7 Task 1", "Task 1")]),
    ("Lab 8: State Machines", 5, 4, [("B8", "Lab08-State", "Lab 8: State Machines", "Slides"), ("F1", "FSM_Binary", "State Machine Example: Binary Counter", "Example 1"), ("F2", "FSM_seq", "State Machine Example: Sequence Detector", "Example 2")]),
    ("Lab 9: AVR Assembly", 5, 5, [("B9", "Lab9-AVR", "Lab 9: AVR Assembly", "Slides")]),
    ("Exercises Week 7", 7, 7, [("X7", "week_7_exercises", "Exercises Week 7", "Questions")]),
    ("Lab 11: C, Ports and Display", 8, 6, [("B11", "Lab11-AVR-C.pdf", "Lab 11: AVR C Programming", "Slides"), ("C11", "Week 8 - Lab 11", "Lab 11 Code", "Code")]),
    ("Lab 12: Timers", 8, 6, [("B12", "Lab12-AVRTimers(1)", "Lab 12: AVR Timers", "Slides"), ("C12", "Week 8 - Lab 12", "Lab 12 Code", "Code")]),
    ("Lab 13: PWM", 9, 6, [("B13", "Lab13-AVR PWM_P1B", "Lab 13: PWM", "Slides"), ("C13", "Week 9 - Lab 13", "Lab 13 Code", "Code")]),
    ("Lab 14: Interrupts", 9, 6, [("B14p", "Lab14-prep", "Lab 14 Preparation", "Preparation"), ("B14", "Lab14-Interrupts_P7A", "Lab 14: Interrupts", "Slides"), ("C14", "Week 9 - Lab 14", "Lab 14 Code", "Code")]),
    ("Lab 15: Serial Communication", 10, 8, [("B15", "Lab15-SerialComms.pdf", "Lab 15: Serial Communication", "Slides"), ("C15", "Week 10 - Lab 15", "Lab 15 Code", "Code")]),
    ("Lab 16: ADC and SPI", 10, 8, [("B16p", "prep_task", "Lab 16 Preparation", "Preparation"), ("B16", "Lab16-ADC_SPI.pdf", "Lab 16: ADC and SPI", "Slides"), ("C16", "Week 10 - Lab 16", "Lab 16 Code", "Code"), ("M16", "LED Matrix SPI", "LED Matrix Reference", "LED Matrix")]),
]
OTHERS = [
    ("N1", "wk3/CSSE2010_Device", "Device Symbols", [2, 3], "notes", 1), ("N2", "GuideToSch", "Guide to Schematics", [2, 3], "notes", 1), ("N3", "IOboard", "IO Board Manual", [3], "notes", 1),
    *[(f"Q{n}", f"final/Q{n}_", f"Final Q{n}: {t}", [], "exam", None) for n, t in enumerate(("Numbers, Arithmetic, IEEE", "Boolean Logic, Mux, Decoder, Latches", "State Machines and Sequential Circuits", "ALU Bit Slice", "AVR Assembly", "C, GPIO, Timers, Interrupts, PWM", "Assembler, Linker, UART, Memory"), 1)],
    *[(f"S{n}", f"Sample_midsem_exam_{n}", f"Midsem Sample Paper {n}", [], "exam", None) for n in range(1, 7)],
    ("SA", "Sample paper answers", "Midsem Sample Papers: Answers", [], "exam", None), ("S3w", "Paper3_Worked", "Midsem Sample Paper 3: Worked Solutions", [], "exam", None),
    ("P0", "exam_sample", "Lab Exam Sample", [], "exam", None), ("P1", "exam_2024a", "Lab Exam 2024 A", [], "exam", None), ("P2", "past_exam_2024b", "Lab Exam 2024 B", [], "exam", None), ("P3", "past_exam_2026a", "Lab Exam 2026 A", [], "exam", None),
]
# Pictures for the chapters: file, slide, and what of it (left, top, right, bottom as parts of the slide)
PICTURES = {
    "board": ("B2", 12, (.03, .28, .985, .965)), "neat": ("B2", 13, (.02, .285, .98, .965)), "schematic": ("B2", 19, (0, .27, 1, .965)), "ff": ("L5", 13, (.02, .21, .9, .98)), "universal": ("L6", 14, (0, .02, 1, .98)),
    "updown": ("L8", 13, (0, 0, 1, .98)), "slice": ("L9", 8, (0, 0, 1, .98)), "control": ("L9", 17, (0, 0, 1, .98)), "cells": ("L11", 6, (.24, 0, 1, 1)), "branches": ("L15", 9, (0, .22, 1, .96)),
    "pins": ("B12", 3, (0, .25, 1, .97)), "tccr": ("B12", 10, (0, .24, 1, .97)), "clocks": ("B12", 17, (0, .24, 1, .97)), "com": ("B12", 19, (0, .26, 1, .97)), "mode3": ("L16", 12, (0, .2, 1, .97)), "mode7": ("L16", 13, (0, .2, 1, .97)),
    "vectors": ("L17", 12, (0, .2, 1, .95)), "switches": ("L18", 5, (0, 0, 1, 1)), "frame": ("L18", 9, (0, 0, 1, .92)), "uart": ("L18", 16, (0, 0, 1, 1)), "ucsr": ("L18", 18, (0, .25, 1, .9)), "ioboard": ("L14", 16, (0, .225, .75, .68)),
    "joystick": ("B16", 7, (0, .25, 1, .97)), "matrix": ("B16", 16, (0, .26, 1, .97)), "spi": ("B16", 11, (0, .3, 1, .84)),
}


def find(files, part):
    hits = [f for f in files if part in str(f)]
    assert hits, part
    return hits[0]


PATH = re.compile(rb"(?:-?\d*\.?\d+[ \n]){2,6}[mlcvy]\b")
NUMBER = re.compile(rb"-?\d*\.\d{3,}")


def same(a, b):
    """Do two documents look the same? Compared page by page."""
    for p, q in zip(a, b):
        x, y = (d.get_pixmap(matrix=pymupdf.Matrix(0.8, 0.8), colorspace=pymupdf.csGRAY).samples for d in (p, q))
        if sum(abs(i - j) > 90 for i, j in zip(x[::3], y[::3])) > len(x) // 3 * 0.002:
            return False
    return True


def smaller(source, target):
    """Pictures with 130 dots per inch are enough for a tablet, and the strokes of the lecturer get two decimals."""
    doc = pymupdf.open(source)
    for xref in range(1, doc.xref_length()):
        if doc.xref_is_stream(xref) and not re.search(r"/(ObjStm|XRef|XML|CMap|Image|FontFile|Length1)", doc.xref_object(xref, compressed=True)):
            old = doc.xref_stream(xref)
            new = PATH.sub(lambda m: NUMBER.sub(lambda n: b"%.2f" % float(n.group()), m.group()), old)
            if len(new) < len(old):
                doc.update_stream(xref, new)
    if not same(pymupdf.open(source), doc):
        print("as it was:", source.name)
        doc = pymupdf.open(source)
    try:
        doc.rewrite_images(dpi_threshold=170, dpi_target=130, quality=66)
    except Exception as error:  # a picture that cannot be read stays as it is
        print("pictures as they are:", source.name, error)
    doc.set_metadata({})
    doc.save(target, garbage=4, deflate=True, use_objstms=1)
    if target.stat().st_size > source.stat().st_size:
        target.write_bytes(source.read_bytes())


def listing(folder, target):
    """The programs of a lab as one PDF: first what was given, then the solution."""
    parts = []
    for f in sorted(folder.glob("*.[ch]"), key=lambda f: (f.name.split("-sol")[0].split("_sol")[0].replace(".c", ""), "sol" in f.name)):
        code = f.read_text("utf-8", "replace").replace("\r", "").expandtabs(4).strip()
        parts.append(f"<h2>{html.escape(f.name)}</h2><pre>{html.escape(code)}</pre>")
    page = target.with_suffix(".html")
    page.write_text("<meta charset=utf-8><style>@page{size:A4;margin:12mm}h2{font:700 13pt Arial;margin:0 0 6pt;break-before:page}h2:first-of-type{break-before:auto}pre{font:8pt/1.4 'DejaVu Sans Mono',monospace;white-space:pre-wrap;margin:0}</style>" + "".join(parts))
    subprocess.run(["/opt/pw-browsers/chromium", "--headless", "--no-sandbox", "--no-pdf-header-footer", f"--print-to-pdf={target}", page.as_uri()], check=True, capture_output=True)
    page.unlink()


def main(work):
    out = Path(__file__).resolve().parent.parent / "material" / "CSSE2010"
    (out / "img").mkdir(parents=True, exist_ok=True)
    for old in [*out.glob("*.pdf"), *out.glob("*.json"), *(out / "img").glob("*")]:
        old.unlink()
    pdfs = sorted([*(work / "zip").rglob("*.pdf"), *(work / "rar2").rglob("*.pdf")])
    plan = [(i, p, {"title": t, "weeks": [w], "part": "lecture", "topic": topic}) for i, p, t, w, topic, _ in LECTURES]
    plan += [(i, p, {"title": t, "weeks": [w], "part": "tutorial", "topic": topic, "group": group, "role": role}) for group, w, topic, rows in LABS for i, p, t, role in rows]
    plan += [(i, p, {"title": t, "weeks": w, "part": part, "topic": topic}) for i, p, t, w, part, topic in OTHERS]

    def make(row):
        id, part, about = row
        target = out / f"{id}.pdf"
        if about.get("role") == "Code":
            listing(next(f.parent for f in (work / "rar2").rglob("*.c") if part in str(f)), target)
        else:
            smaller(find(pdfs, part), target)
        doc = pymupdf.open(target)
        return {"id": id, "file": target.name, "group": "", "role": "", **about, "pages": len(doc), "texts": [" ".join(p.get_text().split())[:1500] for p in doc], "bytes": target.stat().st_size}

    with ThreadPoolExecutor(4) as pool:
        files = list(pool.map(make, plan))
    book = [{"n": i, "name": t.split(": ", 1)[1], "topic": topic, "week": w, "entries": [{"page": int(s.split(" ", 1)[0]), "text": s.split(" ", 1)[1], "file": i, "at": int(s.split(" ", 1)[0]) - 1} for s in slides.split(";")]} for i, _, t, w, topic, slides in LECTURES]
    pages = {f["id"]: f["pages"] for f in files}
    assert all(e["page"] <= pages[e["file"]] for s in book for e in s["entries"])
    for name, (id, slide, (l, t, r, b)) in PICTURES.items():
        page = pymupdf.open(out / f"{id}.pdf")[slide - 1]
        box = pymupdf.Rect(page.rect.width * l, page.rect.height * t, page.rect.width * r, page.rect.height * b)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(1200 / box.width, 1200 / box.width), clip=box)
        pix.pil_save(out / "img" / f"{name}.webp", quality=70, method=6)
    index = {"course": "CSSE2010", "slides": True, "weeks": [{"n": n, "name": a, "dates": "", "about": b} for n, (a, b) in WEEKS.items()], "book": book, "files": files, "chapters": []}
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    (out / "guides.json").write_text("{}")
    print(len(files), "files,", sum(f["pages"] for f in files), "pages,", round(sum(p.stat().st_size for p in out.rglob("*") if p.is_file()) / 1e6, 1), "MB")


main(Path(sys.argv[1]))
