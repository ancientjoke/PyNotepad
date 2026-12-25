"""Searches the contents of every file in the library, including PDF notes."""

from __future__ import annotations
import json
from collections import deque
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

from PyQt6.QtCore import Qt, QTimer, pyqtSignal
from PyQt6.QtGui import QTextDocument
from PyQt6.QtWidgets import (
    QDialog,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPushButton,
    QTreeWidget,
    QTreeWidgetItem,
    QVBoxLayout,
    QWidget,
)

from core.filetypes import BOARD, CODE, IMAGE, NOTE, PDF, kind_of
from core.mupdf import fitz

DATA = Qt.ItemDataRole.UserRole
MAX_PER_FILE = 20
MAX_TEXT_BYTES = 5_000_000


def snippet(text: str, position: int, length: int) -> str:
    start, end = max(0, position - 40), position + length + 60
    return ("..." if start else "") + " ".join(text[start:end].split()) + ("..." if end < len(text) else "")


def html_to_text(html: str) -> str:
    document = QTextDocument()
    document.setHtml(html)
    return document.toPlainText()


class SearchDialog(QDialog):
    """
    Signals:
        result_activated: Go to a match (path, page or line starting at 0, search text)
    """

    result_activated = pyqtSignal(str, int, str)

    def __init__(self, services: Dict[str, Any], parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setWindowTitle("Search in All Files")
        self.resize(680, 520)
        self._library = services["library"]
        self._store = services["annotations"]
        self._files: deque = deque()
        self._work: Optional[Iterator] = None
        self._term = ""
        self._matches = self._total = 0

        layout = QVBoxLayout(self)
        row = QHBoxLayout()
        self._edit = QLineEdit()
        self._edit.setPlaceholderText("Search inside PDFs, notes, whiteboards and code...")
        self._edit.returnPressed.connect(self._start)
        button = QPushButton("Search")
        button.setAutoDefault(False)
        button.clicked.connect(self._start)
        row.addWidget(self._edit)
        row.addWidget(button)
        layout.addLayout(row)
        self._results = QTreeWidget()
        self._results.setHeaderHidden(True)
        self._results.itemActivated.connect(self._activate)
        layout.addWidget(self._results)
        self._status = QLabel()
        layout.addWidget(self._status)
        self._timer = QTimer(self)
        self._timer.timeout.connect(self._search_some)

    def search(self, text: str = "") -> None:
        self.show()
        self.raise_()
        self.activateWindow()
        self._edit.setFocus()
        self._edit.selectAll()
        if text:
            self._edit.setText(text)
            self._start()

    def _start(self) -> None:
        self._term = self._edit.text().strip().lower()
        self._results.clear()
        self._matches = 0
        if not self._term:
            return
        files = [path for path in self._library.all_files() if kind_of(path) != IMAGE]
        self._files, self._total = deque(files), len(files)
        self._work = self._run()
        self._timer.start(0)

    def _run(self) -> Iterator[None]:
        """Generator that searches a little at a time, so the window stays usable."""
        while self._files:
            path = self._files.popleft()
            parent: Optional[QTreeWidgetItem] = None
            found = 0
            try:
                for place, label, text in self._sections(path):
                    position = text.lower().find(self._term)
                    if position >= 0:
                        if parent is None:
                            parent = QTreeWidgetItem([path.name])
                            parent.setToolTip(0, str(path))
                            parent.setData(0, DATA, (str(path), place))
                            self._results.addTopLevelItem(parent)
                            parent.setExpanded(True)
                        child = QTreeWidgetItem([f"{label}: {snippet(text, position, len(self._term))}"])
                        child.setData(0, DATA, (str(path), place))
                        parent.addChild(child)
                        self._matches += 1
                        found += 1
                        if found >= MAX_PER_FILE:
                            break
                    yield
            except Exception:
                pass  # an unreadable file must not stop the search in all others
            yield

    def _sections(self, path: Path) -> Iterator[Tuple[int, str, str]]:
        """Searchable pieces of a file as (page or line, label, text)."""
        kind = kind_of(path)
        if kind == PDF:
            record = self._library.find_record(path)
            if record is not None:
                for page, items in self._store.load(record.id).items():
                    for item in items:
                        if item.text:
                            yield page, f"Page {page + 1}, note", item.text
            with fitz.open(str(path)) as document:
                if not document.needs_pass:
                    for page in range(len(document)):
                        yield page, f"Page {page + 1}", document[page].get_text("text")
            return
        if path.stat().st_size > MAX_TEXT_BYTES and kind == CODE:
            return
        text = path.read_text(encoding="utf-8", errors="replace")
        if kind == BOARD:
            for item in json.loads(text).get("items", []):
                if item.get("html"):
                    yield 0, "Whiteboard", html_to_text(item["html"])
                elif item.get("title"):
                    yield 0, "Frame", item["title"]
        elif kind == NOTE:
            if path.suffix.lower() == ".npp":
                text = html_to_text(json.loads(text).get("content", ""))
            elif path.suffix.lower().startswith(".htm"):
                text = html_to_text(text)
            yield 0, "Text", text
        else:
            lines: List[str] = text.split("\n")
            for number, line in enumerate(lines):
                if self._term in line.lower():
                    yield number, f"Line {number + 1}", line

    def _search_some(self) -> None:
        for _ in range(12):
            if next(self._work, self) is self:
                self._timer.stop()
                self._status.setText(f"{self._matches} matches in {self._total} files")
                return
        self._status.setText(f"Searching... {self._total - len(self._files)} of {self._total} files")

    def _activate(self, item: QTreeWidgetItem, _column: int) -> None:
        path, place = item.data(0, DATA)
        self.result_activated.emit(path, place, self._term)

    def hideEvent(self, event) -> None:
        self._timer.stop()
        super().hideEvent(event)
