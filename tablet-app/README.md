# Notepad+++ for Android tablets

Handwritten notes, PDFs and endless whiteboards. Everything is stored on the tablet.

## Install

1. Copy `Notepad+++.apk` to the tablet and tap it.
2. Android asks whether this source may install apps. Allow it.

It needs Android 8 or newer. To update, install a newer `.apk` over it; your notes stay.
Removing the app deletes the notes, so make a backup now and then: *View > Settings > Back Up Everything*.

## What it can do

**Write**
- Android itself draws the line under the pen, before the page gets to it. If that causes trouble on your tablet, switch off *Settings > Fastest pen*.
- Lines are smoothed while you write and stay exactly as they were drawn. In the settings you choose how much, and how firmly you press.
- Ballpoint, fountain pen, brush and pencil, with pressure. The palm is ignored while the pen is in use.
- While you write, the recognized text appears above the line. Tap it if a word was misread. Tap your writing twice to turn it into text.
- In PDFs, the marker and covers follow the lines of text.
- *Make Room* pushes everything below apart, or closes a gap.
- The second row of the toolbar has the options of the tool. The arrow hides it, the eye hides everything but the page.
- Hold the pen still at the end of a line, circle, triangle or rectangle to get a clean shape.
- Scribble over something to delete it. Tap with two fingers to undo, with three to redo.
- Marker (with a straight mode), two kinds of eraser, lasso, shapes, axes, typed text, checklists, sticky notes, a pointer for presenting.
- Paper: lined, narrow, grid, dots, blank, Cornell, music, week planner.

**Notes from Nebo**
- In Nebo (now called MyScript Notes), export a board or notebook in the Nebo format (`.nebo`) and share it to Notepad+++. Or use *New > Notes from Nebo* here. The backup of the whole library (`.nebobackup`) works the same way; you choose which notes to take.
- Your handwriting stays handwriting: every line can be erased, moved and colored. Pictures come along if they can be read.
- Text that Nebo has already converted to type cannot be read. The app tells you when something is missing. Export that note as SVG or PDF and import it instead; lines in an SVG can be edited as well.
- The format is not documented by its maker. The reader follows what [others found out](https://github.com/Giuseppe499/nebo-xopp/blob/main/docs/nebo-format.md).

**Circuits and computer architecture**
- *Figures* (bottom right) has 143 symbols and diagrams: gates, flip-flops, multiplexers, resistors to op-amps, ALU, register file, RISC-V and MIPS formats, Karnaugh maps, truth tables, timing and Bode diagrams. Choose one, then tap where you want it.
- *Wire* connects pins. Wires keep to the grid and get a dot where they meet.
- Select a figure to turn, mirror or label it (`R1 = 4.7 kΩ`).
- The calculator knows `4.7k`, `2.2k || 1.2k`, `10∠30 / (3+4j)` and names such as `R1 = 800`. *Bits* shows a number as hex, binary, signed, unsigned and floating point, from 8 to 64 bits.

**Finding your way**
- Bookmarks at the right side: *+* keeps the page, or the place on a whiteboard.
- Whiteboards have a small map. Drag on it to go somewhere. Section titles stay readable when you zoom out.
- PDFs can be shown with two pages side by side. They keep their white paper in dark mode; *More > Dark PDFs, too* changes that.

**PDFs on a whiteboard**
- *Insert > PDF: pages or snippets*. Choose one or several PDFs, then tap the pages you want or type `1-3, 7`.
- Under *Snippets*, drag over the parts you need. Only the pages you use are stored, not the whole file.
- *Whole PDF* puts a card on the board. *Open* it, write in it, go back: the changes are on the card.
- In an open PDF, the *Snippet* tool copies a part or sends it to a whiteboard, with your notes on it. *Open Its PDF* leads back to the page.
- Pieces can be cropped, arranged in a grid, row or column, and locked. They stay sharp when you zoom in, and their text can be searched.

**Practice**
- *New > Practice an exam paper*: choose the paper and, if there is one, the PDF with the solutions. The questions are found by their numbers; drag to correct them.
- On the whiteboard, write below the question. *Check Solution* shows the solution next to your work, *Got It* or *Again* leads to the next question, below everything you wrote.
- Or check everything at the end, as in a real exam. Time is measured for each question, and the ones you missed can be practiced again.
- *Cover* is a thick pen (or a box) that hides text and pictures. Tap a cover to look below it, show or hide all of them, or go from one to the next.

**Versions**
- Select something and choose *Versions* to put it aside and try again in the same place. Switch between A, B, C, compare them side by side, and keep the one you like.

**Everything else**
- Handwriting to text, and search in handwriting. The language is downloaded once (about 20 MB); after that it works offline.
- Record sound while you write. Select something you wrote and tap *Play* to hear what was said at that moment.
- *Saved Pens*, the first button of the second row: one tap changes color and width. They can also stay at the side. Under *More > Choose Tools* you decide which tools you see.
- Graphs of functions, tables, links to other notes, pages and web sites, and your own elements to use again.
- The contents of a PDF, a slider for long documents, and a zoom that can be locked (tap the percentage).
- Dark by default; *More > Dark Mode* switches to light. Files that you save or share stay white.
- Tap the title for the notes that you used last.
- *More > Gestures* lists everything you can do with the pen and your fingers.
- Two documents side by side, collections, notebook covers, favorites, trash, dark pages.
- Save or share as PDF, picture or text. In other apps, share a PDF to Notepad+++.

## Build it

You need Node 20, a JDK 17 or newer, Gradle 8.9 or newer, and the Android SDK (platform 34) with `ANDROID_HOME` set.

```bash
npm install && npm test
```

```bash
cd android && gradle assembleRelease
```

The app is in `android/app/build/outputs/apk/release`.

Android only accepts an update that is signed with the same key as the installed app. Put your `notepadppp.keystore` and `key.properties` into `android/` before building. Both are ignored by git: never publish them.

## How it is made

| Part | Where |
|---|---|
| Drawing, erasing, shapes | `src/ink.js`, `src/editor.js` |
| Painting | `src/render.js`, `src/pdf.js`, `src/atlas.js` |
| Figures, calculator | `src/figures.js`, `src/calc.js`, `src/gadgets.js` |
| Import from Nebo, SVG | `src/nebo.js`, `src/svg.js` |
| Pieces of PDFs | `src/clips.js`, `src/picker.js` |
| Exam practice | `src/questions.js`, `src/exampicker.js`, `src/exam.js` |
| Versions | `src/versions.js` |
| Screens | `src/library.js`, `src/workspace.js`, `src/app.js` |
| PDF export, backup | `src/export.js` |
| Android: the line under the pen, files, camera, handwriting | `android/app/src/main/java` |
| Tests, most of them in a real browser | `tests/` |
