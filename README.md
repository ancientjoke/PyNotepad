
<div align="center">

# Notepad+++


<img style="width: 25%; aspect-ratio: 1" src="https://github.com/user-attachments/assets/482deab5-9f21-4c34-baa5-9a45d22a4563" />

</div>

<br/>
<br/>
<br/>

PDF annotation, whiteboards, notes and a small code editor in one app, built with Python + PyQt6.

## What it does

**Whiteboards** (`Ctrl+Shift+N`)
- Infinite canvas. Drop PDFs, whole folders, pictures, notes and code files on it.
- Double-click a PDF (or press *Edit*): the board zooms into it and opens the full editor. `Esc` zooms back out, and every change is kept.
- Draw directly on a PDF on the board: the ink belongs to that PDF page and also shows up in its own tab.
- Sticky notes, text, checklists, shapes, frames, arrows between cards, *Spread All Pages*, export to PDF or PNG.
- Collect excerpts: send selected text or a snipped area of a PDF (`S`) to the board. Each one links back to the exact spot it came from.
- *Present* (`Shift+F11`) flies from frame to frame in full screen. `L` turns the mouse into a laser pointer.
- Cards line up with their neighbours while you move them, and a small map shows where you are.

**PDFs**
- Pen, text marker, shapes, text boxes, sticky notes, eraser (whole drawing or only what it touches), lens.
- Select text to copy, highlight, underline or strike it out. Search, outline, thumbnails, list of all notes.
- Five pens on the keys `1` to `5`; right-click one to replace it with the current pen.
- Bookmarks (`Ctrl+F2`, then `F2` for the next one).
- Insert empty, lined or grid pages, or start an empty notebook.
- Annotations save themselves. The PDF file stays clean; *Export* writes a copy with everything drawn in.

**Library**
- Link any folder on your computer, or import files and folders into collections.
- Select many files or whole folders to open, move, copy, rename, tag, favorite, merge, trash or put on a whiteboard.
- Annotations follow a file when it is moved or renamed.
- Search by name, by `#tag`, or inside all files (`Ctrl+Shift+F`).

**Documents**
- Headings, lists, checklists, tables, pictures, links, code blocks, LaTeX equations. Markdown-style typing (`# `, `- `, `1. `, `[] `).
- Unsaved text comes back after a crash. *Version History* keeps earlier versions of documents, whiteboards and code.
- One note per day with `Ctrl+Alt+D`.

**Code** (Python, C, C++)
- Syntax colors, line numbers, auto-indent, brackets, completion, comments, line commands, find and replace.
- `F5` saves and runs the file in a PowerShell panel, `Ctrl+F5` in its own PowerShell window. C files are compiled first.
- Double-click an error message to jump to the line.
- C and C++ need a compiler such as [MinGW-w64](https://www.mingw-w64.org/) (gcc) or LLVM (clang). Without PowerShell (macOS, Linux) the system shell is used.

**Layout**
- Drag, float, tab or hide every panel and toolbar. *View > Layout* has presets and saves your own.
- Two documents side by side with `Ctrl+Alt+M`. Light and dark theme.
- `Alt+Left` and `Alt+Right` (or the side buttons of the mouse) go back and forward between the places you have been.
- The *Document* panel (`F10`) shows pages, headings, functions or frames of whatever is open.
- Smooth zooming, scrolling and page turns. Switch them off with *View > Smooth Transitions*.

`Ctrl+K` opens any file or command by name. `F1` lists all shortcuts.

## Windowns Installation 1/2

---

1. **Create & activate venv**

	```powershell
	python -m venv .venv
	.\.venv\Scripts\Activate.ps1

  	# If PowerShell blocks scripts, run:
	# Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
	```
2. **Install dependencies**

	```powershell
	pip install -r requirements.txt
	```

3. **Run the app**

	```powershell
	python main.py
	```

---

## Build a Standalone .exe App

1. **Install PyInstaller and Pillow**

	```powershell
	pip install pyinstaller pillow
	```

2. **Build the executable app**

	```powershell
	pyinstaller --noconfirm --onefile --windowed --name "Notepad+++" --icon notepadplusplusplus.ico --add-data "notepadplusplusplus.png;." main.py
	```

	- Output: `dist\Notepad+++.exe`
	- If the icon does not show, ensure notepadplusplusplus.ico is valid and in the project root, alternatively whatever .ico image u choose
	- `--windowed` removes the console window; omit it for debug output, if choosing to modify the app

3. **Run the app**
	located in dist folder as .exe file, pin to taskbar
	```powershell
	.\dist\Notepad+++.exe
	```
---

## Mac Installation 2/2

---

1. **Create & activate venv**

	```bash
	python3 -m venv .venv
	source .venv/bin/activate
	```

2. **Install dependencies**

	```bash
	pip install -r requirements.txt
	```

3. **Run the app**

	```bash
	python3 main.py
	```

---

## Build a Standalone .app

1. **Install PyInstaller and Pillow**

	```bash
	pip install pyinstaller pillow
	```

2. **Build the app bundle**

	```bash
	pyinstaller --noconfirm --onefile --windowed --name "Notepad+++" --icon notepadplusplusplus.icns --add-data "notepadplusplusplus.png:." main.py
	```
	- For a proper Mac icon, use a `.icns` file. Convert your icon if needed with `iconutil` or online tools
	- `--windowed` removes the terminal window , omit for debug output

3. **Run the app**

	located in dist folder as Notepad+++ file, pin to taskbar
	```bash
	./dist/Notepad+++
	```
 
---

## Preview

windows preview
<div align="center">
	<img width="1442" height="951" alt="image" src="https://github.com/user-attachments/assets/4b27dd3a-de4e-466d-8f27-efeda08316b8" />
	<img width="1405" height="934" alt="image" src="https://github.com/user-attachments/assets/f2dbcb58-1163-47f7-85a3-5be9cccbd54d" />
	<img width="1404" height="932" alt="image" src="https://github.com/user-attachments/assets/984e08cb-4c75-4141-879c-bc51bf674d3a" />
</div>

mac preview
<div align="center">
	...
</div>

---

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest -n auto
```

---

## todo:
	- ...
	- etc etc.
