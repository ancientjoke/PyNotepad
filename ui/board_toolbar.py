"""Whiteboard toolbar: adding content and changing how the board looks."""

from __future__ import annotations
from typing import Callable, Optional

from PyQt6.QtGui import QAction
from PyQt6.QtWidgets import QMenu, QToolBar, QToolButton, QWidget


class BoardToolBar(QToolBar):
    """Runs its commands on whichever whiteboard is open."""

    def __init__(self, get_board: Callable, present: Callable, parent: Optional[QWidget] = None):
        super().__init__("Whiteboard Toolbar", parent)
        self.setObjectName("BoardToolBar")
        self.setFloatable(False)
        self._get_board = get_board
        self._add("Add Files", "Add PDFs, notes, code or pictures (or drop them on the board)",
                  lambda b: b.add_files_dialog())
        self._add("Add Folder", "Add everything in a folder", lambda b: b.add_folder_dialog())
        self._add("Add Picture", "Add pictures", lambda b: b.add_image_dialog())
        self._add("Frame", "Group things in a titled frame", lambda b: b.add_frame())
        self.addSeparator()
        self._add("Zoom to Fit", "Show everything, or the selection (Ctrl+Shift+P)", lambda b: b.fit_page())
        self._add("Arrange", "Arrange the selected items in a grid", lambda b: b.arrange_selection())
        self.addSeparator()

        self._snap = QAction("Snap", self)
        self._snap.setCheckable(True)
        self._snap.setToolTip("Snap to the grid while moving and resizing")
        self._snap.triggered.connect(lambda checked: self._run(lambda b: b.set_snap(checked)))
        self.addAction(self._snap)
        self._grid = self._menu("Grid", (("Dots", "dots"), ("Lines", "lines"), ("None", "none")),
                                lambda b, value: b.set_grid(value))
        self._background = self._menu("Background", (("Dark", "dark"), ("Black", "black"), ("Light", "light")),
                                      lambda b, value: b.set_background(value))
        self._map = QAction("Map", self)
        self._map.setCheckable(True)
        self._map.setToolTip("Show an overview when the board is larger than the window")
        self._map.triggered.connect(lambda checked: self._run(lambda b: b.set_minimap(checked)))
        self.addAction(self._map)
        self.addSeparator()
        self._add("Present", "Full screen, frame by frame (Shift+F11)", lambda b: present(b))
        self._add("Export", "Export the whiteboard as PDF or picture (Ctrl+E)", lambda b: b.export())

    def _run(self, command: Callable) -> None:
        board = self._get_board()
        if board is not None:
            command(board)

    def _add(self, text: str, tip: str, command: Callable) -> None:
        action = QAction(text, self)
        action.setToolTip(tip)
        action.triggered.connect(lambda: self._run(command))
        self.addAction(action)

    def _menu(self, text: str, entries, command: Callable) -> dict:
        button = QToolButton()
        button.setText(text)
        button.setPopupMode(QToolButton.ToolButtonPopupMode.InstantPopup)
        menu = QMenu(button)
        actions = {}
        for label, value in entries:
            action = menu.addAction(label, lambda v=value: (self._run(lambda b: command(b, v)), self.sync()))
            action.setCheckable(True)
            actions[value] = action
        button.setMenu(menu)
        self.addWidget(button)
        return actions

    def sync(self) -> None:
        """Show the settings of the current board."""
        board = self._get_board()
        if board is None:
            return
        self._snap.setChecked(board.view.snap)
        self._map.setChecked(board.view.minimap.wanted)
        for value, action in self._grid.items():
            action.setChecked(value == board.view.grid)
        for value, action in self._background.items():
            action.setChecked(value == board.view.background)
