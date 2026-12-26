"""
Presentation

Full-screen show of a whiteboard, flying from frame to frame, or of a PDF with
all its annotations.
"""

from __future__ import annotations
from typing import List, Optional

from PyQt6.QtCore import QRectF, QSizeF, Qt, QTimer, pyqtSignal
from PyQt6.QtGui import QBrush, QColor, QCursor, QPainter, QPixmap
from PyQt6.QtWidgets import QLabel, QWidget

from core.page_image import PageImage
from ui import motion
from ui.board_view import GlidingView

NEXT = (Qt.Key.Key_Right, Qt.Key.Key_Down, Qt.Key.Key_Space, Qt.Key.Key_PageDown, Qt.Key.Key_Return, Qt.Key.Key_Enter)
PREVIOUS = (Qt.Key.Key_Left, Qt.Key.Key_Up, Qt.Key.Key_Backspace, Qt.Key.Key_PageUp)


def laser_cursor() -> QCursor:
    pixmap = QPixmap(25, 25)
    pixmap.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setPen(Qt.PenStyle.NoPen)
    for radius, alpha in ((12, 50), (8, 110), (4.5, 255)):
        painter.setBrush(QColor(255, 30, 30, alpha))
        painter.drawEllipse(QRectF(12.5 - radius, 12.5 - radius, radius * 2, radius * 2))
    painter.end()
    return QCursor(pixmap)


class _Stage:
    """Keys, mouse and page counter shared by both kinds of presentation."""

    def _init_stage(self, count: int, start: int) -> None:
        self._count = count
        self.index = start
        self._laser = False
        self.setWindowFlag(Qt.WindowType.Window)
        self.setWindowTitle("Presentation")
        self.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose)
        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
        self._counter = QLabel(self)
        self._counter.setStyleSheet(
            "background: rgba(0, 0, 0, 120); color: white; padding: 4px 10px; border-radius: 4px;"
        )
        self._counter_timer = QTimer(self)
        self._counter_timer.setSingleShot(True)
        self._counter_timer.timeout.connect(self._counter.hide)
        self._surface().setCursor(Qt.CursorShape.BlankCursor)

    def _surface(self) -> QWidget:
        return self

    def _show_stop(self, previous: int) -> None:
        raise NotImplementedError

    def go_to(self, index: int) -> None:
        index = max(0, min(index, self._count - 1))
        if index != self.index:
            previous, self.index = self.index, index
            self._show_stop(previous)
        self._show_counter()

    def _show_counter(self) -> None:
        self._counter.setText(f"{self.index + 1} / {self._count}")
        self._counter.adjustSize()
        self._counter.move(self.width() - self._counter.width() - 20, self.height() - self._counter.height() - 20)
        self._counter.show()
        self._counter.raise_()
        self._counter_timer.start(1500)

    def keyPressEvent(self, event) -> None:
        key = event.key()
        if key in NEXT:
            self.go_to(self.index + 1)
        elif key in PREVIOUS:
            self.go_to(self.index - 1)
        elif key == Qt.Key.Key_Home:
            self.go_to(0)
        elif key == Qt.Key.Key_End:
            self.go_to(self._count - 1)
        elif key == Qt.Key.Key_L:
            self._laser = not self._laser
            self._surface().setCursor(laser_cursor() if self._laser else Qt.CursorShape.BlankCursor)
        elif key in (Qt.Key.Key_Escape, Qt.Key.Key_Q):
            self.close()

    def mousePressEvent(self, event) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self.go_to(self.index + 1)
        elif event.button() == Qt.MouseButton.RightButton:
            self.go_to(self.index - 1)

    def wheelEvent(self, event) -> None:
        if abs(event.angleDelta().y()) >= 60:
            self.go_to(self.index + (1 if event.angleDelta().y() < 0 else -1))


class BoardPresentation(_Stage, GlidingView):
    """Flies from frame to frame, or from card to card if there are no frames."""

    finished = pyqtSignal(int)

    def __init__(self, board):
        super().__init__(board.view.scene())
        self._board = board
        self._stops: List[QRectF] = board.presentation_stops()
        self._init_stage(len(self._stops), 0)
        self.setBackgroundBrush(QBrush(board.view.background_color()))
        self.setInteractive(False)
        # Two views asking for different close-ups of the same card would never come to rest
        board.view.setUpdatesEnabled(False)
        board.view.scene().clearSelection()
        board.view.scene().focus_view = self

    def _surface(self) -> QWidget:
        return self.viewport()

    def resizeEvent(self, event) -> None:
        super().resizeEvent(event)
        self._glide.stop()
        self._look()

    def _look(self) -> None:
        stop = self._stops[self.index]
        self.look_at(stop.center(), self.zoom_for(stop, 6.0, 1.04))

    def _show_stop(self, previous: int) -> None:
        stop = self._stops[self.index]
        self.fly_to(stop.center(), self.zoom_for(stop, 6.0, 1.04), 650)

    def closeEvent(self, event) -> None:
        self._glide.stop()
        self._board.view.scene().focus_view = None
        self._board.view.setUpdatesEnabled(True)
        self.finished.emit(self.index)
        super().closeEvent(event)


class PdfPresentation(_Stage, QWidget):
    """One page at a time, as large as the screen allows."""

    finished = pyqtSignal(int)

    def __init__(self, viewer):
        super().__init__()
        self._session = viewer.session
        self._dark = viewer.dark_pages
        self._images = {}
        self._init_stage(viewer.page_count, viewer.current_page)

    def _picture(self, page: int) -> Optional[QPixmap]:
        """The page at screen size. The next one is prepared in advance."""
        size = self._session.page_sizes[page]
        scale = min(self.width() / size.width(), self.height() / size.height()) * self.devicePixelRatioF()
        image = self._images.get(page)
        if image is None or abs(image.scale - scale) > 1e-4:
            self._images = {p: i for p, i in self._images.items() if abs(p - page) <= 2}
            image = self._images[page] = PageImage(self._session, page, scale)
        return image.pixmap(dark=self._dark)

    def _show_stop(self, previous: int) -> None:
        picture = None
        if motion.enabled() and not motion.running(self):
            self._counter.hide()
            before = QPixmap(self.size() * self.devicePixelRatioF())
            before.setDevicePixelRatio(self.devicePixelRatioF())
            self._paint_page(before, previous)
            picture = before
        motion.end_all(self)
        self.update()
        if picture is not None:
            motion.fade(self, picture, 260)
        QTimer.singleShot(300, self._prepare_next)

    def _prepare_next(self) -> None:
        if self.isVisible() and self.index + 1 < self._count:
            self._picture(self.index + 1)

    def _paint_page(self, device, page: int) -> None:
        painter = QPainter(device)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        painter.fillRect(self.rect(), QColor(0, 0, 0))
        picture = self._picture(page)
        size = QSizeF(picture.size()) / self.devicePixelRatioF()
        place = QRectF((self.width() - size.width()) / 2, (self.height() - size.height()) / 2, size.width(), size.height())
        painter.drawPixmap(place, picture, QRectF(picture.rect()))
        painter.end()

    def paintEvent(self, _event) -> None:
        self._paint_page(self, self.index)

    def closeEvent(self, event) -> None:
        self.finished.emit(self.index)
        super().closeEvent(event)
