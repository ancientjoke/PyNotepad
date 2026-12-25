"""Color button with a quick palette, shared by all toolbars."""

from __future__ import annotations
from typing import Optional

from PyQt6.QtCore import QSize, Qt, pyqtSignal
from PyQt6.QtGui import QColor, QIcon, QPainter, QPixmap
from PyQt6.QtWidgets import (
    QColorDialog,
    QGridLayout,
    QMenu,
    QPushButton,
    QToolButton,
    QVBoxLayout,
    QWidget,
    QWidgetAction,
)

PALETTE = [
    "#ff0000", "#ff7a00", "#ffd400", "#2e9e44", "#00a5b5", "#1e66f5", "#7a3ff2", "#e0389a",
    "#000000", "#5c5c5c", "#a0a0a0", "#ffffff", "#ffe08a", "#b8f2c0", "#b5dcff", "#ffc9de",
]


def swatch_icon(color: QColor, size: int = 24) -> QIcon:
    pixmap = QPixmap(size, size)
    pixmap.fill(Qt.GlobalColor.white if color.alpha() < 255 else color)
    painter = QPainter(pixmap)
    if color.alpha() == 0:
        painter.setPen(QColor("#d02020"))
        painter.drawLine(0, size - 1, size - 1, 0)
    elif color.alpha() < 255:
        painter.fillRect(pixmap.rect(), color)
    painter.setPen(Qt.GlobalColor.black)
    painter.drawRect(0, 0, size - 1, size - 1)
    painter.end()
    return QIcon(pixmap)


class ColorButton(QToolButton):
    """Shows the current color; clicking opens a palette of common ones."""

    color_changed = pyqtSignal(QColor)

    def __init__(
        self,
        color: QColor = QColor(255, 0, 0),
        parent: Optional[QWidget] = None,
        allow_none: bool = False,
    ):
        super().__init__(parent)
        self._color = QColor(color)
        self._allow_none = allow_none
        self.setIcon(swatch_icon(self._color))
        self.clicked.connect(self._show_palette)

    @property
    def color(self) -> QColor:
        return self._color

    @color.setter
    def color(self, color: QColor) -> None:
        self._color = QColor(color)
        self.setIcon(swatch_icon(self._color))

    def _show_palette(self) -> None:
        menu = QMenu(self)
        panel = QWidget()
        layout = QVBoxLayout(panel)
        layout.setContentsMargins(8, 8, 8, 8)
        grid = QGridLayout()
        grid.setSpacing(4)
        layout.addLayout(grid)
        for index, name in enumerate(PALETTE):
            color = QColor(name)
            # Keep the transparency of highlighters and translucent fills
            color.setAlpha(self._color.alpha() or 255)
            button = QToolButton()
            button.setIcon(swatch_icon(color, 20))
            button.setIconSize(QSize(20, 20))
            button.setToolTip(name)
            button.clicked.connect(lambda _=False, c=color: self._choose(c, menu))
            grid.addWidget(button, index // 8, index % 8)
        if self._allow_none:
            none_button = QPushButton("No Fill")
            none_button.clicked.connect(lambda: self._choose(QColor(0, 0, 0, 0), menu))
            layout.addWidget(none_button)
        more = QPushButton("More Colors...")
        more.clicked.connect(lambda: self._pick_custom(menu))
        layout.addWidget(more)
        action = QWidgetAction(menu)
        action.setDefaultWidget(panel)
        menu.addAction(action)
        menu.exec(self.mapToGlobal(self.rect().bottomLeft()))

    def _pick_custom(self, menu: QMenu) -> None:
        menu.close()
        color = QColorDialog.getColor(
            self._color, self.window(), "Select Color", QColorDialog.ColorDialogOption.ShowAlphaChannel
        )
        if color.isValid():
            self._choose(color)

    def _choose(self, color: QColor, menu: Optional[QMenu] = None) -> None:
        if menu is not None:
            menu.close()
        self.color = color
        self.color_changed.emit(self._color)
