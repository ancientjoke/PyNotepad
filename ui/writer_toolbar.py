"""
Writer Toolbar

Formatting toolbar for documents and for text on whiteboards.
"""

from __future__ import annotations
from typing import Callable, Dict, Optional

from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtGui import QAction, QColor, QFontDatabase
from PyQt6.QtWidgets import QComboBox, QMenu, QToolBar, QToolButton, QWidget

from ui.color_button import ColorButton

HEADINGS = ("Normal", "Heading 1", "Heading 2", "Heading 3")
PREFERRED_FONTS = (
    "Arial", "Times New Roman", "Calibri", "Cambria", "Georgia", "Verdana", "Tahoma",
    "Trebuchet MS", "Comic Sans MS", "Courier New", "Consolas", "Lucida Console",
)


class WriterToolBar(QToolBar):
    """
    Formatting toolbar.
    
    Signals:
        command: A method of RichTextCommands to run, with its argument (name, value or None)
        insert_requested: Something that needs a dialog: image, table, equation or link
    """
    
    command = pyqtSignal(str, object)
    insert_requested = pyqtSignal(str)
    
    def __init__(self, parent: Optional[QWidget] = None):
        super().__init__("Writer", parent)
        self.setObjectName("WriterToolBar")
        self.setFloatable(False)
        self._toggles: Dict[str, QAction] = {}
        self._setup_ui()
    
    def _add(self, text: str, tip: str, slot: Callable, shortcut: str = "", checkable: bool = False) -> QAction:
        action = QAction(text, self)
        action.setToolTip(f"{tip} ({shortcut})" if shortcut else tip)
        if shortcut:
            action.setShortcut(shortcut)
        action.setCheckable(checkable)
        action.triggered.connect(lambda: slot())
        self.addAction(action)
        return action
    
    def _setup_ui(self) -> None:
        self._heading_combo = QComboBox()
        self._heading_combo.addItems(HEADINGS)
        self._heading_combo.setToolTip("Paragraph style\nTip: type # and a space for a heading")
        self._heading_combo.activated.connect(lambda index: self.command.emit("set_heading", index))
        self.addWidget(self._heading_combo)
        
        self._font_combo = QComboBox()
        self._font_combo.setMinimumWidth(150)
        self._font_combo.setMaxVisibleItems(20)
        self._font_combo.setEditable(True)
        self._font_combo.setInsertPolicy(QComboBox.InsertPolicy.NoInsert)
        installed = QFontDatabase.families()
        common = [name for name in PREFERRED_FONTS if name in installed]
        self._font_combo.addItems(common + [name for name in installed if name not in common])
        self._font_combo.setCurrentText("Arial")
        self._font_combo.textActivated.connect(lambda name: self.command.emit("set_font_family", name))
        self.addWidget(self._font_combo)
        
        self._size_combo = QComboBox()
        self._size_combo.setMinimumWidth(60)
        self._size_combo.setEditable(True)
        self._size_combo.setInsertPolicy(QComboBox.InsertPolicy.NoInsert)
        self._size_combo.addItems(
            ["8", "9", "10", "11", "12", "14", "16", "18", "20", "24", "28", "32", "36", "48", "72"]
        )
        self._size_combo.setCurrentText("11")
        self._size_combo.textActivated.connect(self._on_size_changed)
        self.addWidget(self._size_combo)
        self.addSeparator()
        
        for key, text, method, shortcut in (
            ("bold", "Bold", "toggle_bold", "Ctrl+B"),
            ("italic", "Italic", "toggle_italic", "Ctrl+I"),
            ("underline", "Underline", "toggle_underline", "Ctrl+U"),
            ("strikethrough", "Strikethrough", "toggle_strikethrough", ""),
        ):
            self._toggles[key] = self._add(
                text, text, lambda m=method: self.command.emit(m, None), shortcut, checkable=True
            )
        self.addSeparator()
        
        self._text_color_button = ColorButton(QColor(0, 0, 0))
        self._text_color_button.setToolTip("Text Color")
        self._text_color_button.color_changed.connect(lambda color: self.command.emit("set_text_color", color))
        self.addWidget(self._text_color_button)
        self._highlight_button = ColorButton(QColor(255, 255, 0))
        self._highlight_button.setToolTip("Highlight Color")
        self._highlight_button.color_changed.connect(lambda color: self.command.emit("set_highlight_color", color))
        self.addWidget(self._highlight_button)
        self.addSeparator()
        
        flags = Qt.AlignmentFlag
        self._alignments = {}
        for text, flag in (
            ("Align Left", flags.AlignLeft), ("Center", flags.AlignHCenter),
            ("Align Right", flags.AlignRight), ("Justify", flags.AlignJustify),
        ):
            self._alignments[flag] = self._add(
                text, text, lambda f=flag: self.command.emit("set_alignment", f), checkable=True
            )
        self.addSeparator()
        
        self._add("Bullet List", "Bullet list; or type - and a space",
                  lambda: self.command.emit("toggle_bullet_list", None), "Ctrl+Shift+8")
        self._add("Numbered List", "Numbered list; or type 1. and a space",
                  lambda: self.command.emit("toggle_numbered_list", None), "Ctrl+Shift+7")
        self._add("Checklist", "Checklist; or type [] and a space. Click a box to tick it",
                  lambda: self.command.emit("toggle_checklist", None), "Ctrl+Shift+9")
        self._add("Decrease Indent", "Decrease indent", lambda: self.command.emit("decrease_indent", None))
        self._add("Increase Indent", "Increase indent", lambda: self.command.emit("increase_indent", None))
        self.addSeparator()
        
        button = QToolButton()
        button.setText("Insert")
        button.setPopupMode(QToolButton.ToolButtonPopupMode.InstantPopup)
        menu = QMenu(button)
        menu.addAction("Image...", lambda: self.insert_requested.emit("image"))
        menu.addAction("Table...", lambda: self.insert_requested.emit("table"))
        menu.addAction("Link...", lambda: self.insert_requested.emit("link"))
        menu.addSeparator()
        menu.addAction("Equation (LaTeX)...", lambda: self.insert_requested.emit("equation"))
        menu.addAction("Code Block", lambda: self.command.emit("insert_code_block", None))
        menu.addAction("Date and Time", lambda: self.command.emit("insert_date", None))
        menu.addSeparator()
        menu.addAction("Horizontal Line", lambda: self.command.emit("insert_horizontal_rule", None))
        button.setMenu(menu)
        self.addWidget(button)
        self._add("Clear Formatting", "Remove all formatting from the selection",
                  lambda: self.command.emit("clear_formatting", None))
    
    def _on_size_changed(self, text: str) -> None:
        try:
            size = float(text.replace(",", "."))
        except ValueError:
            return
        if 1 <= size <= 200:
            self.command.emit("set_font_size", size)
    
    def update_format_state(
        self,
        font_family: str = "",
        font_size: int = 11,
        bold: bool = False,
        italic: bool = False,
        underline: bool = False,
        strikethrough: bool = False,
        text_color: Optional[QColor] = None,
        highlight_color: Optional[QColor] = None,
        alignment: Qt.AlignmentFlag = Qt.AlignmentFlag.AlignLeft,
        heading: int = 0,
    ) -> None:
        """Show the format at the text cursor."""
        if font_family and not self._font_combo.lineEdit().hasFocus():
            self._font_combo.setCurrentText(font_family)
        if font_size > 0 and not self._size_combo.lineEdit().hasFocus():
            self._size_combo.setCurrentText(str(font_size))
        self._heading_combo.setCurrentIndex(min(heading, 3))
        for key, value in (
            ("bold", bold), ("italic", italic), ("underline", underline), ("strikethrough", strikethrough)
        ):
            self._toggles[key].setChecked(value)
        self._text_color_button.color = text_color or QColor(0, 0, 0)
        if highlight_color is not None:
            self._highlight_button.color = highlight_color
        for flag, action in self._alignments.items():
            action.setChecked(bool(alignment & flag))
