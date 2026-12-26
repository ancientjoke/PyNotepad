"""Shows earlier versions of a file and brings one of them back."""

from __future__ import annotations
import json
from pathlib import Path
from typing import Optional

from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QDialog,
    QFileDialog,
    QHBoxLayout,
    QLabel,
    QListWidget,
    QListWidgetItem,
    QPushButton,
    QSplitter,
    QTextBrowser,
    QVBoxLayout,
    QWidget,
)

from core.filetypes import BOARD, NOTE_SUFFIX, kind_of
from core.pdf_session import write_atomic
from services.history_service import HistoryService, Version

DATA = Qt.ItemDataRole.UserRole


class HistoryDialog(QDialog):
    def __init__(self, path: Path, history: HistoryService, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setWindowTitle(f"Version History - {path.name}")
        self.resize(760, 520)
        self._path = path
        self._history = history
        self.restored: Optional[bytes] = None
        layout = QVBoxLayout(self)
        splitter = QSplitter()
        self._list = QListWidget()
        self._list.currentItemChanged.connect(lambda item, _: self._preview(item))
        self._text = QTextBrowser()
        self._text.setOpenLinks(False)
        splitter.addWidget(self._list)
        splitter.addWidget(self._text)
        splitter.setSizes([220, 540])
        layout.addWidget(splitter)
        buttons = QHBoxLayout()
        buttons.addWidget(QLabel("The current version is kept, too, when you restore."), 1)
        self._copy = QPushButton("Save a Copy...")
        self._copy.clicked.connect(self._save_copy)
        self._restore = QPushButton("Restore")
        self._restore.clicked.connect(self._accept_version)
        close = QPushButton("Close")
        close.clicked.connect(self.reject)
        for button in (self._copy, self._restore, close):
            buttons.addWidget(button)
        layout.addLayout(buttons)

        for version in history.versions(path):
            item = QListWidgetItem(version.time.strftime("%d %b %Y, %H:%M"))
            item.setData(DATA, version)
            self._list.addItem(item)
        available = self._list.count() > 0
        self._copy.setEnabled(available)
        self._restore.setEnabled(available)
        if available:
            self._list.setCurrentRow(0)
        else:
            self._text.setPlainText("There are no earlier versions yet. They are kept from now on whenever you save.")

    def _version(self) -> Optional[Version]:
        item = self._list.currentItem()
        return item.data(DATA) if item is not None else None

    def _preview(self, item: Optional[QListWidgetItem]) -> None:
        if item is None:
            return
        text = self._history.read(item.data(DATA)).decode("utf-8", errors="replace")
        if self._path.suffix.lower() == NOTE_SUFFIX:
            self._text.setHtml(json.loads(text).get("content", ""))
        elif kind_of(self._path) == BOARD:
            entries = json.loads(text).get("items", [])
            notes = "".join(entry["html"] for entry in entries if entry.get("html"))
            self._text.setHtml(f"<p><b>{len(entries)} items</b></p>{notes}")
        else:
            self._text.setPlainText(text)

    def _accept_version(self) -> None:
        version = self._version()
        if version is not None:
            self.restored = self._history.read(version)
            self.accept()

    def _save_copy(self) -> None:
        version = self._version()
        start = self._path.with_name(f"{self._path.stem} {version.time:%Y-%m-%d %H%M}{self._path.suffix}")
        name, _ = QFileDialog.getSaveFileName(self, "Save a Copy", str(start))
        if name:
            write_atomic(Path(name), self._history.read(version))
