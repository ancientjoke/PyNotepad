"""All preferences in one place. Everything here is also remembered from the menus."""

from __future__ import annotations
from typing import Any, Dict, Optional

from PyQt6.QtCore import QSettings
from PyQt6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDialog,
    QDialogButtonBox,
    QFileDialog,
    QFormLayout,
    QHBoxLayout,
    QLineEdit,
    QPushButton,
    QSpinBox,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

# key: (tab, label, default, choices or type)
FIELDS = (
    ("Theme", "General", "Theme", "System", {"System": "System", "Light": "Light", "Dark": "Dark"}),
    ("View/motion", "General", "Smooth transitions", True, bool),
    ("Session/restore", "General", "Reopen tabs on start", True, bool),
    ("Pdf/mode", "PDF", "Pages", "single", {"One page at a time": "single", "Continuous": "continuous"}),
    ("Pdf/zoom", "PDF", "Size of newly opened PDFs", "actual",
     {"100%": "actual", "Fit width": "width", "Fit page": "page"}),
    ("Pdf/dark", "PDF", "Dark pages (easier on the eyes at night)", False, bool),
    ("Board/background", "Whiteboard", "Background of new boards", "dark",
     {"Dark": "dark", "Black": "black", "Light": "light"}),
    ("Board/grid", "Whiteboard", "Grid of new boards", "dots", {"Dots": "dots", "Lines": "lines", "None": "none"}),
    ("Board/map", "Whiteboard", "Show the overview map", True, bool),
    ("Code/font_size", "Code", "Font size", 11, (6, 40)),
    ("Code/indent_width", "Code", "Indentation", 4, (1, 8)),
    ("Code/use_tabs", "Code", "Indent with tabs", False, bool),
    ("Code/word_wrap", "Code", "Word wrap", False, bool),
    ("Code/whitespace", "Code", "Show spaces and tabs", False, bool),
    ("Code/python", "Code", "Python interpreter", "", str),
    ("Code/compiler", "Code", "C compiler", "", str),
)
DEFAULTS = {key: default for key, _, _, default, _ in FIELDS}


def setting(key: str) -> Any:
    """Current value of a preference, in the right type."""
    default = DEFAULTS[key]
    value = QSettings().value(key, default)
    if isinstance(default, bool):
        return value in (True, "true", 1)
    if isinstance(default, int):
        return int(float(value))
    return value


class SettingsDialog(QDialog):
    def __init__(self, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setWindowTitle("Settings")
        self.setMinimumWidth(460)
        self._widgets: Dict[str, QWidget] = {}
        layout = QVBoxLayout(self)
        tabs = QTabWidget()
        layout.addWidget(tabs)
        forms: Dict[str, QFormLayout] = {}
        for key, tab, label, _, kind in FIELDS:
            if tab not in forms:
                page = QWidget()
                forms[tab] = QFormLayout(page)
                tabs.addTab(page, tab)
            self._add_field(forms[tab], key, label, kind)
        buttons = QDialogButtonBox(
            QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel
            | QDialogButtonBox.StandardButton.RestoreDefaults
        )
        buttons.accepted.connect(self.accept)
        buttons.rejected.connect(self.reject)
        buttons.button(QDialogButtonBox.StandardButton.RestoreDefaults).clicked.connect(lambda: self.show_values(DEFAULTS))
        layout.addWidget(buttons)
        self.show_values({key: setting(key) for key in DEFAULTS})

    def _add_field(self, form: QFormLayout, key: str, label: str, kind: Any) -> None:
        if kind is bool:
            widget: QWidget = QCheckBox(label)
            form.addRow("", widget)
        elif isinstance(kind, dict):
            widget = QComboBox()
            for text, value in kind.items():
                widget.addItem(text, value)
            form.addRow(f"{label}:", widget)
        elif isinstance(kind, tuple):
            widget = QSpinBox()
            widget.setRange(*kind)
            form.addRow(f"{label}:", widget)
        else:
            widget = QLineEdit()
            widget.setPlaceholderText("Found automatically")
            browse = QPushButton("Browse...")
            browse.clicked.connect(lambda _=False, w=widget, t=label: self._browse(w, t))
            row = QHBoxLayout()
            row.addWidget(widget, 1)
            row.addWidget(browse)
            form.addRow(f"{label}:", row)
        self._widgets[key] = widget

    def _browse(self, widget: QLineEdit, title: str) -> None:
        name, _ = QFileDialog.getOpenFileName(self, f"Choose {title}", widget.text())
        if name:
            widget.setText(name)

    def show_values(self, values: Dict[str, Any]) -> None:
        for key, value in values.items():
            widget = self._widgets[key]
            if isinstance(widget, QCheckBox):
                widget.setChecked(value)
            elif isinstance(widget, QComboBox):
                widget.setCurrentIndex(max(0, widget.findData(value)))
            elif isinstance(widget, QSpinBox):
                widget.setValue(value)
            else:
                widget.setText(value)

    def values(self) -> Dict[str, Any]:
        result: Dict[str, Any] = {}
        for key, widget in self._widgets.items():
            if isinstance(widget, QCheckBox):
                result[key] = widget.isChecked()
            elif isinstance(widget, QComboBox):
                result[key] = widget.currentData()
            elif isinstance(widget, QSpinBox):
                result[key] = widget.value()
            else:
                result[key] = widget.text().strip()
        return result
