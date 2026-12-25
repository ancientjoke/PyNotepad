"""Light and dark appearance for the whole application."""

from __future__ import annotations

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QColor, QGuiApplication, QPalette
from PyQt6.QtWidgets import QApplication, QLabel

THEMES = ("System", "Light", "Dark")


def _dark_palette() -> QPalette:
    roles = QPalette.ColorRole
    palette = QPalette()
    for role, color in (
        (roles.Window, "#2d2d2d"), (roles.WindowText, "#d4d4d4"), (roles.Base, "#252526"),
        (roles.AlternateBase, "#2a2d2e"), (roles.ToolTipBase, "#2d2d2d"), (roles.ToolTipText, "#d4d4d4"),
        (roles.Text, "#d4d4d4"), (roles.Button, "#3c3c3c"), (roles.ButtonText, "#d4d4d4"),
        (roles.BrightText, "#ff6b6b"), (roles.Link, "#4aa3ff"), (roles.Highlight, "#0078d4"),
        (roles.HighlightedText, "#ffffff"), (roles.PlaceholderText, "#8a8a8a"),
        (roles.Light, "#505050"), (roles.Midlight, "#454545"), (roles.Mid, "#303030"),
        (roles.Dark, "#1e1e1e"), (roles.Shadow, "#101010"),
    ):
        palette.setColor(role, QColor(color))
    for role in (roles.Text, roles.ButtonText, roles.WindowText):
        palette.setColor(QPalette.ColorGroup.Disabled, role, QColor("#7a7a7a"))
    return palette


def bold_label(text: str = "", points: int = 0) -> QLabel:
    """Bold through the font, because a style sheet would freeze the text color of the theme."""
    label = QLabel(text)
    font = label.font()
    font.setBold(True)
    if points:
        font.setPointSize(points)
    label.setFont(font)
    return label


def is_dark() -> bool:
    return QGuiApplication.palette().color(QPalette.ColorRole.Window).lightness() < 128


def apply_theme(name: str) -> None:
    """Switch to a theme from THEMES. 'System' follows the operating system."""
    scheme = {"Light": Qt.ColorScheme.Light, "Dark": Qt.ColorScheme.Dark}.get(name, Qt.ColorScheme.Unknown)
    hints = QGuiApplication.styleHints()
    if QApplication.testAttribute(Qt.ApplicationAttribute.AA_SetPalette):
        QApplication.setPalette(QPalette())
    if hasattr(hints, "setColorScheme"):  # Qt 6.8 and newer
        hints.setColorScheme(scheme)
    # Not every platform (or older Qt) can switch by itself
    if name == "Dark" and not is_dark():
        QApplication.setPalette(_dark_palette())
    elif name == "Light" and is_dark():
        QApplication.setPalette(QApplication.style().standardPalette())
