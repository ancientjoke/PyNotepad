# Notepad+++ for Android tablets

Handwritten notes, PDFs and endless whiteboards. Everything is stored on the tablet.

## Install

1. Copy `Notepad+++.apk` to the tablet and tap it.
2. Android asks whether this source may install apps. Allow it.

It needs Android 8 or newer. To update, install a newer `.apk` over it; your notes stay.
Removing the app deletes the notes, so make a backup now and then: *View > Settings > Back Up Everything*.

## What it can do

**Write**
- Lines are smoothed while you write and stay exactly as they were drawn. In the settings you choose how much, and how firmly you press.
- Ballpoint, fountain pen, brush and pencil, with pressure. The palm is ignored while the pen is in use.
- While you write, the recognized text appears above the line. Tap it if a word was misread. Tap your writing twice to turn it into text.
- In PDFs, the marker and covers follow the lines of text.
- *Make Room* pushes everything below apart, or closes a gap.
- Tap the active pen for its options; they go away when you write. The pin keeps them open.
- Hold the pen still at the end of a line, circle, triangle or rectangle to get a clean shape.
- Scribble over something to delete it. Tap with two fingers to undo, with three to redo.
- Marker (with a straight mode), two kinds of eraser, lasso, shapes, axes, typed text, checklists, sticky notes, a pointer for presenting.
- Paper: lined, narrow, grid, dots, blank, Cornell, music, week planner.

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
- Favorite pens at the side: one tap changes color and width. Under *More > Choose Tools* you decide which tools you see.
- Graphs of functions, tables, links to other notes, pages and web sites, and your own elements to use again.
- The contents of a PDF, a slider for long documents, and a zoom that can be locked (tap the page number).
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
| Painting | `src/render.js`, `src/pdf.js` |
| Pieces of PDFs | `src/clips.js`, `src/picker.js` |
| Exam practice | `src/questions.js`, `src/exampicker.js`, `src/exam.js` |
| Versions | `src/versions.js` |
| Screens | `src/library.js`, `src/workspace.js`, `src/app.js` |
| PDF export, backup | `src/export.js` |
| Android: files, camera, handwriting | `android/app/src/main/java` |
| Tests, most of them in a real browser | `tests/` |
