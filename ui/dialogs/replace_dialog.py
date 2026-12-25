"""Find and replace for documents and code."""

from __future__ import annotations
from typing import Callable, Optional

from PyQt6.QtWidgets import QCheckBox, QDialog, QGridLayout, QLabel, QLineEdit, QPushButton, QWidget


class ReplaceDialog(QDialog):
    """Stays open next to the document and always works on the active one."""

    def __init__(self, get_editor: Callable, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setWindowTitle("Find and Replace")
        self.setMinimumWidth(460)
        self._get_editor = get_editor
        layout = QGridLayout(self)
        self._find = QLineEdit()
        self._replace = QLineEdit()
        self._case = QCheckBox("Match case")
        self._result = QLabel()
        layout.addWidget(QLabel("Find:"), 0, 0)
        layout.addWidget(self._find, 0, 1)
        layout.addWidget(QLabel("Replace with:"), 1, 0)
        layout.addWidget(self._replace, 1, 1)
        layout.addWidget(self._case, 2, 1)
        layout.addWidget(self._result, 3, 0, 1, 2)
        for row, (text, slot) in enumerate((
            ("Find Next", self._find_next), ("Replace", self._replace_one), ("Replace All", self._replace_all),
        )):
            button = QPushButton(text)
            button.setAutoDefault(row == 0)
            button.clicked.connect(slot)
            layout.addWidget(button, row, 2)

    def show_for(self, text: str) -> None:
        self._result.clear()
        if text and "\u2029" not in text:
            self._find.setText(text)
        self.show()
        self.raise_()
        self.activateWindow()
        (self._replace if self._find.text() else self._find).setFocus()

    def _editor(self):
        editor = self._get_editor()
        if editor is None or not editor.can_replace:
            self._result.setText("Open a document or code file first.")
            return None
        return editor

    def _find_next(self) -> None:
        editor = self._editor()
        if editor and self._find.text():
            found = editor.find(self._find.text(), match_case=self._case.isChecked())
            self._result.setText("" if found else "Not found")

    def _replace_one(self) -> None:
        editor = self._editor()
        if editor and self._find.text():
            editor.replace(self._find.text(), self._replace.text(), self._case.isChecked())

    def _replace_all(self) -> None:
        editor = self._editor()
        if editor and self._find.text():
            count = editor.replace_all(self._find.text(), self._replace.text(), self._case.isChecked())
            self._result.setText(f"{count} replaced")
