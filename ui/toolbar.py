"""
Main Toolbar

Primary application toolbar with common actions.
"""

from __future__ import annotations
from typing import Optional

from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtGui import QAction
from PyQt6.QtWidgets import QComboBox, QLabel, QLineEdit, QSpinBox, QToolBar, QWidget


class SearchEdit(QLineEdit):
    """Enter finds the next match, Shift+Enter the previous one, Esc closes the search."""

    find_requested = pyqtSignal(str, bool)
    closed = pyqtSignal()

    def keyPressEvent(self, event) -> None:
        if event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
            if self.text():
                self.find_requested.emit(self.text(), bool(event.modifiers() & Qt.KeyboardModifier.ShiftModifier))
        elif event.key() == Qt.Key.Key_Escape:
            self.clear()
            self.closed.emit()
        else:
            super().keyPressEvent(event)


class MainToolBar(QToolBar):
    """
    Main application toolbar.
    
    Signals:
        page_changed: Emitted when page number is changed (0-based)
        zoom_changed: Emitted when zoom level is changed (-1: fit width, -2: fit page)
        find_requested: Text to search for, and whether to search backward
        find_closed: The search was cancelled
    """
    
    open_clicked = pyqtSignal()
    save_clicked = pyqtSignal()
    page_changed = pyqtSignal(int)
    zoom_changed = pyqtSignal(float)
    find_requested = pyqtSignal(str, bool)
    find_closed = pyqtSignal()
    
    def __init__(self, parent: Optional[QWidget] = None):
        super().__init__("Main Toolbar", parent)
        self.setObjectName("MainToolBar")
        self.setFloatable(False)
        self._setup()
    
    def _action(self, text: str, tip: str) -> QAction:
        # No shortcuts here: the menus define them, and a shortcut that exists
        # twice in a window is ambiguous and does nothing at all.
        action = QAction(text, self)
        action.setToolTip(tip)
        self.addAction(action)
        return action
    
    def _setup(self) -> None:
        self._action("Open", "Open files (Ctrl+O)").triggered.connect(self.open_clicked)
        self._action("Save", "Save (Ctrl+S)").triggered.connect(self.save_clicked)
        self.addSeparator()
        
        self._action_first = self._action("First", "Go to first page")
        self._action_prev = self._action("Previous", "Go to previous page (PgUp)")
        self._page_spin = QSpinBox()
        self._page_spin.setMinimum(1)
        self._page_spin.setToolTip("Current page")
        self._page_spin.setKeyboardTracking(False)  # jump once the number is complete
        self._page_spin.valueChanged.connect(lambda value: self.page_changed.emit(value - 1))
        self.addWidget(self._page_spin)
        self._page_label = QLabel(" / 1")
        self.addWidget(self._page_label)
        self._action_next = self._action("Next", "Go to next page (PgDown)")
        self._action_last = self._action("Last", "Go to last page")
        self.addSeparator()
        
        self._action_zoom_out = self._action("-", "Zoom out (Ctrl+-)")
        self._zoom_combo = QComboBox()
        self._zoom_combo.setEditable(True)
        self._zoom_combo.setInsertPolicy(QComboBox.InsertPolicy.NoInsert)
        self._zoom_combo.addItems([
            "50%", "75%", "100%", "125%", "150%", "200%", "300%", "400%",
            "Fit Width", "Fit Page", "Actual Size"
        ])
        self._zoom_combo.setCurrentText("100%")
        self._zoom_combo.setToolTip("Zoom level")
        self._zoom_combo.setMinimumWidth(100)
        self._zoom_combo.textActivated.connect(self._on_zoom_chosen)
        self._zoom_combo.lineEdit().returnPressed.connect(
            lambda: self._on_zoom_chosen(self._zoom_combo.currentText())
        )
        self.addWidget(self._zoom_combo)
        self._action_zoom_in = self._action("+", "Zoom in (Ctrl++)")
        self.addSeparator()
        
        self._action_rotate_left = self._action("Rotate Left", "Rotate the view left (Ctrl+L)")
        self._action_rotate_right = self._action("Rotate Right", "Rotate the view right (Ctrl+R)")
        self.addSeparator()
        
        self._search_edit = SearchEdit()
        self._search_edit.setPlaceholderText("Search...")
        self._search_edit.setToolTip("Find in the current document (Ctrl+F)\nEnter: next, Shift+Enter: previous")
        self._search_edit.setMaximumWidth(200)
        self._search_edit.setClearButtonEnabled(True)
        self._search_edit.find_requested.connect(self.find_requested)
        self._search_edit.closed.connect(self.find_closed)
        self._search_edit.textChanged.connect(lambda text: None if text else self.find_closed.emit())
        self.addWidget(self._search_edit)
        self._find_prev = self._action("<", "Previous match (Shift+F3)")
        self._find_prev.triggered.connect(lambda: self.find_again(backward=True))
        self._find_next = self._action(">", "Next match (F3)")
        self._find_next.triggered.connect(lambda: self.find_again())
    
    # Search ---------------------------------------------------------------
    
    def focus_search(self, text: str = "") -> None:
        if text:
            self._search_edit.setText(text)
        self._search_edit.setFocus()
        self._search_edit.selectAll()
    
    def find_again(self, backward: bool = False) -> None:
        if self._search_edit.text():
            self.find_requested.emit(self._search_edit.text(), backward)
        else:
            self.focus_search()
    
    # State ----------------------------------------------------------------
    
    def _on_zoom_chosen(self, text: str) -> None:
        text = text.strip().rstrip("%").strip()
        special = {"Fit Width": -1.0, "Fit Page": -2.0, "Actual Size": 1.0}
        if text in special:
            self.zoom_changed.emit(special[text])
            return
        try:
            self.zoom_changed.emit(float(text.replace(",", ".")) / 100)
        except ValueError:
            pass
    
    def set_pages_enabled(self, enabled: bool) -> None:
        """Page controls only make sense for PDFs."""
        for widget in (
            self._action_first, self._action_prev, self._action_next, self._action_last,
            self._action_rotate_left, self._action_rotate_right, self._page_spin,
        ):
            widget.setEnabled(enabled)
        if not enabled:
            self.set_pages(0, 1)
    
    def set_zoom_enabled(self, enabled: bool) -> None:
        for widget in (self._action_zoom_out, self._action_zoom_in, self._zoom_combo):
            widget.setEnabled(enabled)
    
    def set_find_enabled(self, enabled: bool) -> None:
        for widget in (self._search_edit, self._find_prev, self._find_next):
            widget.setEnabled(enabled)
    
    def set_pages(self, page: int, count: int) -> None:
        """Show the current page (0-based) and the number of pages."""
        self._page_spin.blockSignals(True)
        self._page_spin.setMaximum(max(1, count))
        self._page_spin.setValue(page + 1)
        self._page_spin.blockSignals(False)
        self._page_label.setText(f" / {count}")
    
    def set_zoom_level(self, zoom: float) -> None:
        if not self._zoom_combo.lineEdit().hasFocus():
            self._zoom_combo.setCurrentText(f"{round(zoom * 100)}%")
    
    def get_first_action(self) -> QAction:
        return self._action_first
    
    def get_prev_action(self) -> QAction:
        return self._action_prev
    
    def get_next_action(self) -> QAction:
        return self._action_next
    
    def get_last_action(self) -> QAction:
        return self._action_last
    
    def get_zoom_in_action(self) -> QAction:
        return self._action_zoom_in
    
    def get_zoom_out_action(self) -> QAction:
        return self._action_zoom_out
    
    def get_rotate_left_action(self) -> QAction:
        return self._action_rotate_left
    
    def get_rotate_right_action(self) -> QAction:
        return self._action_rotate_right
