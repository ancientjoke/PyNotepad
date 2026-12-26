"""Small map of a whiteboard. Click or drag on it to travel."""

from __future__ import annotations
from typing import Dict, Optional

from PyQt6.QtCore import QPointF, QRectF, Qt, QTimer
from PyQt6.QtGui import QColor, QPainter, QPainterPath, QPen
from PyQt6.QtWidgets import QWidget

COLORS = {
    "pdf": "#e8e8e8", "document": "#c4d4e8", "note": "#ffe08a", "text": "#b0b0b0", "image": "#9ac7a5", "ink": "#ff6b6b",
}
MARGIN = 12


class Minimap(QWidget):
    def __init__(self, board, view):
        super().__init__(view)
        self._board = board
        self._view = view
        self.wanted = True
        self._shapes: Optional[Dict[str, QPainterPath]] = None
        self._content = QRectF()
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setToolTip("Overview: click or drag to move")
        self.resize(190, 130)
        # Collecting thousands of strokes takes a moment, so not after every single one
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.timeout.connect(self._recollect)
        view.view_moved.connect(self.refresh)

    def mark_dirty(self) -> None:
        """Something on the board changed."""
        if self.wanted and not self._timer.isActive():
            self._timer.start(250)

    def _recollect(self) -> None:
        self._collect()
        self.refresh()

    def refresh(self) -> None:
        """Show the map only when there is something outside of the view."""
        if self._shapes is None:
            self._collect()
        useful = self.wanted and not self._content.isEmpty() and not self._view.visible_rect().contains(self._content)
        self.setVisible(useful)
        self.update()

    def place(self) -> None:
        area = self._view.viewport().geometry()
        self.move(area.right() - self.width() - MARGIN, area.bottom() - self.height() - MARGIN)

    def _collect(self) -> None:
        """One path per color: thousands of strokes are then a single draw call."""
        self._shapes, self._content = {}, QRectF()
        for item in self._board.items():
            if item.kind in COLORS:
                rect = item.rect()
                self._content = self._content.united(rect)
                self._shapes.setdefault(item.kind, QPainterPath()).addRect(rect)

    def _mapping(self) -> tuple:
        whole = self._content.united(self._view.visible_rect())
        scale = min((self.width() - 12) / max(1.0, whole.width()), (self.height() - 12) / max(1.0, whole.height()))
        return whole.center(), scale

    def paintEvent(self, _event) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        painter.setPen(QPen(QColor(110, 110, 110), 1))
        painter.setBrush(QColor(38, 38, 38, 225))
        painter.drawRoundedRect(QRectF(self.rect()).adjusted(0.5, 0.5, -0.5, -0.5), 5, 5)
        if self._shapes is None:
            self._collect()
        center, scale = self._mapping()
        painter.translate(QRectF(self.rect()).center())
        painter.scale(scale, scale)
        painter.translate(-center)
        painter.setPen(Qt.PenStyle.NoPen)
        for kind, path in self._shapes.items():
            color = QColor(COLORS[kind])
            color.setAlpha(120 if kind == "ink" else 200)
            painter.fillPath(path, color)
        pen = QPen(QColor(0, 140, 240), 1.6)
        pen.setCosmetic(True)
        painter.setPen(pen)
        painter.setBrush(QColor(0, 120, 212, 45))
        painter.drawRect(self._view.visible_rect())
        painter.end()

    def _travel(self, pos: QPointF, smooth: bool) -> None:
        center, scale = self._mapping()
        target = center + (pos - QRectF(self.rect()).center()) / scale
        if smooth:
            self._view.fly_to(target, self._view.zoom)
        else:
            self._view.look_at(target, self._view.zoom)

    def mousePressEvent(self, event) -> None:
        self._travel(event.position(), smooth=True)

    def mouseMoveEvent(self, event) -> None:
        if event.buttons() & Qt.MouseButton.LeftButton:
            self._travel(event.position(), smooth=False)
