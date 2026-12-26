"""Installs new program code into the running .exe, or goes back to the code before."""

from __future__ import annotations
from pathlib import Path
from typing import Optional

from PyQt6.QtWidgets import QCheckBox, QDialog, QFileDialog, QGridLayout, QLabel, QMessageBox, QPushButton, QWidget

import updater


class UpdateDialog(QDialog):
    """`changed` is true when another version will run after a restart."""

    def __init__(self, manager: updater.Updater, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setWindowTitle("Update")
        self.setMinimumWidth(480)
        self._manager = manager
        self.changed = False
        layout = QGridLayout(self)
        current = manager.current
        text = QLabel(
            f"Running version {current.version if current else '?'}.\n\n"
            "Choose new program code: a downloaded zip file, or the folder with your copy of the project. "
            "The program file itself stays the same, and your documents are not touched."
        )
        text.setWordWrap(True)
        layout.addWidget(text, 0, 0, 1, 2)
        zip_button = QPushButton("Update from Zip File...")
        zip_button.clicked.connect(self._from_zip)
        folder_button = QPushButton("Update from Folder...")
        folder_button.clicked.connect(self._from_folder)
        layout.addWidget(zip_button, 1, 0)
        layout.addWidget(folder_button, 1, 1)
        self._watch = QCheckBox("Look for new code in this folder on every start")
        self._watch.setChecked(manager.watched is not None)
        self._watch.toggled.connect(self._set_watching)
        self._folder = QLabel()
        self._folder.setWordWrap(True)
        layout.addWidget(self._watch, 2, 0, 1, 2)
        layout.addWidget(self._folder, 3, 0, 1, 2)
        previous = manager.previous
        back = QPushButton(f"Go Back to Version {previous.version}" if previous else "Go Back")
        back.setEnabled(previous is not None)
        back.clicked.connect(self._go_back)
        close = QPushButton("Close")
        close.clicked.connect(self.reject)
        layout.addWidget(back, 4, 0)
        layout.addWidget(close, 4, 1)
        self._show_folder()

    def _show_folder(self) -> None:
        folder = self._manager.watched
        self._folder.setText(str(folder) if folder else "")
        self._folder.setVisible(folder is not None)

    def _set_watching(self, enabled: bool) -> None:
        if not enabled:
            self._manager.watch(None)
        elif self._manager.watched is None:
            name = QFileDialog.getExistingDirectory(self, "Folder with the Program Code")
            if name:
                self._manager.watch(Path(name))
            else:
                self._watch.setChecked(False)
        self._show_folder()

    def _from_zip(self) -> None:
        name, _ = QFileDialog.getOpenFileName(self, "Update from Zip File", "", "Zip Files (*.zip)")
        if name:
            self.install(Path(name))

    def _from_folder(self) -> None:
        name = QFileDialog.getExistingDirectory(self, "Update from Folder", str(self._manager.watched or ""))
        if name and self.install(Path(name)) and self._manager.watched is None:
            self._manager.watch(Path(name))

    def install(self, source: Path) -> bool:
        before = self._manager.current
        try:
            release = self._manager.install(source)
        except (updater.UpdateError, OSError) as error:
            QMessageBox.warning(self, "Update", str(error))
            return False
        if before is not None and before.id == release.id:
            QMessageBox.information(self, "Update", "This is exactly the version that is running already.")
            return False
        self.changed = True
        self.accept()
        return True

    def _go_back(self) -> None:
        self._manager.go_back()
        self.changed = True
        self.accept()
