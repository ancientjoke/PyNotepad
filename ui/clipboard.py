"""Clipboard access that copes with an empty or unavailable clipboard."""

from PyQt6.QtCore import QMimeData
from PyQt6.QtGui import QGuiApplication


def clipboard_data() -> QMimeData:
    """Current clipboard contents; Qt itself returns None when there are none."""
    return QGuiApplication.clipboard().mimeData() or QMimeData()
