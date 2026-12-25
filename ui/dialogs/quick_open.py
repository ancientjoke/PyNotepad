"""Quick Open: type a few letters to open any file or run any command."""

from __future__ import annotations
from pathlib import Path
from typing import List, Optional, Tuple

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QAction
from PyQt6.QtWidgets import QDialog, QLabel, QLineEdit, QListWidget, QListWidgetItem, QVBoxLayout, QWidget

DATA = Qt.ItemDataRole.UserRole
LIMIT = 60


def match_score(query: str, text: str) -> Optional[int]:
    """Lower is better; None if the letters do not appear in order."""
    text = text.lower()
    position = text.find(query)
    if position >= 0:
        return position
    score, start = 100, 0
    for char in query:
        found = text.find(char, start)
        if found < 0:
            return None
        score += found - start
        start = found + 1
    return score


class QuickOpenDialog(QDialog):
    def __init__(self, files: List[Path], actions: List[Tuple[str, QAction]], parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setWindowTitle("Quick Open")
        self.resize(560, 420)
        self._files = files
        self._actions = actions
        self.chosen: Optional[Path] = None
        self.action: Optional[QAction] = None
        layout = QVBoxLayout(self)
        self._edit = QLineEdit()
        self._edit.setPlaceholderText("File name, or > for a command")
        self._edit.textChanged.connect(self._update)
        self._edit.installEventFilter(self)
        layout.addWidget(self._edit)
        self._list = QListWidget()
        self._list.itemActivated.connect(lambda _: self._accept())
        layout.addWidget(self._list)
        layout.addWidget(QLabel("Enter: open    Esc: close"))
        self._update("")

    def _update(self, text: str) -> None:
        self._list.clear()
        query = text.strip().lower()
        if query.startswith(">"):
            query = query[1:].strip()
            entries = [(name, action) for name, action in self._actions]
        else:
            entries = [(path.name, path) for path in self._files]
        if query:
            scored = ((match_score(query, name), index, name, value) for index, (name, value) in enumerate(entries))
            ranked = sorted((entry for entry in scored if entry[0] is not None), key=lambda entry: entry[:2])
            entries = [(name, value) for _, _, name, value in ranked]
        for name, value in entries[:LIMIT]:
            if isinstance(value, QAction):
                keys = value.shortcut().toString()
                label = f"{name}    {keys}" if keys else name
            else:
                label = f"{name}    {value.parent.name}"
            item = QListWidgetItem(label)
            item.setData(DATA, value)
            self._list.addItem(item)
        self._list.setCurrentRow(0)

    def _accept(self) -> None:
        item = self._list.currentItem()
        if item is not None:
            value = item.data(DATA)
            if isinstance(value, QAction):
                self.action = value
            else:
                self.chosen = value
            self.accept()

    def eventFilter(self, watched, event) -> bool:
        if event.type() == event.Type.KeyPress:
            step = {Qt.Key.Key_Down: 1, Qt.Key.Key_Up: -1}.get(event.key())
            if step and self._list.count():
                self._list.setCurrentRow((self._list.currentRow() + step) % self._list.count())
                return True
            if event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
                self._accept()
                return True
        return super().eventFilter(watched, event)
