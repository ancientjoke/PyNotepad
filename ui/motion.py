"""
Motion

Short, interruptible movements: gliding views, sliding pages, fading tabs and
the zoom between a whiteboard card and its editor. Everything here can be
switched off with View > Smooth Transitions, and any click, key or wheel turn
ends a transition at once, so motion never makes anyone wait.
"""

from __future__ import annotations
from typing import Callable, NamedTuple, Optional

from PyQt6.QtCore import QAbstractAnimation, QEasingCurve, QEvent, QObject, QRectF, QSettings, Qt, QVariantAnimation
from PyQt6.QtGui import QColor, QPainter, QPixmap, QRegion
from PyQt6.QtWidgets import QApplication, QWidget

SETTING = "View/motion"
_enabled: Optional[bool] = None


def enabled() -> bool:
    global _enabled
    if _enabled is None:
        _enabled = QSettings().value(SETTING, True) in (True, "true", 1)
    return _enabled


def set_enabled(value: bool, remember: bool = True) -> None:
    global _enabled
    _enabled = value
    if remember:
        QSettings().setValue(SETTING, value)


class Glide(QObject):
    """
    Moves a view from where it is to where it should be. Starting again
    replaces the movement in progress. Without motion the end is reached at once.
    """

    def __init__(self, parent: QObject):
        super().__init__(parent)
        self._step: Optional[Callable[[float], None]] = None
        self._done: Optional[Callable[[], None]] = None
        self._animation = QVariantAnimation(self)
        self._animation.setStartValue(0.0)
        self._animation.setEndValue(1.0)
        self._animation.valueChanged.connect(self._tick)
        self._animation.finished.connect(self._finished)

    @property
    def active(self) -> bool:
        return self._animation.state() == QAbstractAnimation.State.Running

    def start(
        self, step: Callable[[float], None], duration: int = 240,
        done: Optional[Callable[[], None]] = None,
        easing: QEasingCurve.Type = QEasingCurve.Type.OutCubic,
        always: bool = False,
    ) -> None:
        """`always` is for movements that carry information, not decoration."""
        self.stop()
        if not enabled() and not always:
            step(1.0)
            if done is not None:
                done()
            return
        self._step, self._done = step, done
        self._animation.setDuration(duration)
        self._animation.setEasingCurve(easing)
        self._animation.start()

    def stop(self) -> None:
        """Stay where the movement is right now."""
        self._step = self._done = None
        self._animation.stop()

    def finish(self) -> None:
        """Jump to the end."""
        if self.active and self._step is not None:
            step, done = self._step, self._done
            self.stop()
            step(1.0)
            if done is not None:
                done()

    def _tick(self, value: float) -> None:
        if self._step is not None:
            self._step(float(value))

    def _finished(self) -> None:
        done, self._step, self._done = self._done, None, None
        if done is not None:
            done()


class _Overlay(QWidget):
    """Covers a widget for the length of a transition and lets all input through."""

    def __init__(self, target: QWidget, paint: Callable[[QPainter, float], None], duration: int):
        super().__init__(target)
        self._paint = paint
        self._value = 0.0
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground)
        self.setObjectName("TransitionOverlay")
        self.setGeometry(target.rect())
        self._glide = Glide(self)
        self.show()
        self.raise_()
        QApplication.instance().installEventFilter(self)
        self._glide.start(self._advance, duration, self.end, QEasingCurve.Type.InOutCubic)

    def _advance(self, value: float) -> None:
        self._value = value
        self.update()

    def paintEvent(self, _event) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        self._paint(painter, self._value)
        painter.end()

    def eventFilter(self, watched, event) -> bool:
        if event.type() in (QEvent.Type.MouseButtonPress, QEvent.Type.Wheel, QEvent.Type.KeyPress) or (
            event.type() == QEvent.Type.Resize and watched is self.parent()
        ):
            self.end()
        return False

    def end(self) -> None:
        self._glide.stop()
        QApplication.instance().removeEventFilter(self)
        self.hide()
        self.deleteLater()


def running(target: QWidget) -> bool:
    """Whether a transition is on screen. Used to skip effects when things happen fast."""
    return any(not child.isHidden() for child in target.findChildren(_Overlay))


def end_all(target: QWidget) -> None:
    for child in target.findChildren(_Overlay):
        if not child.isHidden():
            child.end()


def _usable(target: QWidget) -> bool:
    return enabled() and target.isVisible() and target.width() > 0


def fade(target: QWidget, before: QPixmap, duration: int = 130) -> None:
    """Let the old picture dissolve into what the widget shows now."""
    if not _usable(target) or before.isNull():
        return

    def paint(painter: QPainter, value: float) -> None:
        painter.setOpacity(1 - value)
        painter.drawPixmap(0, 0, before)

    _Overlay(target, paint, duration)


def slide(target: QWidget, before: QPixmap, after: QPixmap, up: bool, background: QColor, duration: int = 190) -> None:
    """Push the old picture out and the new one in, like turning a page."""
    if not _usable(target):
        return

    def paint(painter: QPainter, value: float) -> None:
        height = target.height()
        shift = -value * height if up else value * height
        painter.fillRect(target.rect(), background)
        painter.drawPixmap(0, round(shift), before)
        painter.drawPixmap(0, round(shift + (height if up else -height)), after)

    _Overlay(target, paint, duration)


def _between(a: QRectF, b: QRectF, value: float) -> QRectF:
    def mix(x: float, y: float) -> float:
        return x + (y - x) * value

    return QRectF(mix(a.x(), b.x()), mix(a.y(), b.y()), mix(a.width(), b.width()), mix(a.height(), b.height()))


class Picture(NamedTuple):
    """A screenshot, the part of it that stays the same object, and where that part is on the target."""

    pixmap: QPixmap
    part: QRectF
    place: QRectF


def _ramp(value: float, start: float, end: float) -> float:
    return max(0.0, min(1.0, (value - start) / (end - start)))


def morph(
    target: QWidget, small: Picture, large: Picture, opening: bool, background: QColor, duration: int = 280,
) -> None:
    """
    Zoom between an overview and the full view of one of its parts, such as a
    PDF page. Only that part travels. The rest of the overview dissolves, and
    the controls around the full view appear when it has almost arrived.
    """
    sizes = [side for p in (small, large) for r in (p.part, p.place) for side in (r.width(), r.height())]
    if not _usable(target) or min(sizes) < 2:
        return

    def draw(painter: QPainter, picture: Picture, place: QRectF) -> None:
        painter.save()
        painter.translate(place.topLeft())
        painter.scale(place.width() / picture.part.width(), place.height() / picture.part.height())
        painter.translate(-picture.part.topLeft())
        painter.drawPixmap(0, 0, picture.pixmap)
        painter.restore()

    def paint(painter: QPainter, value: float) -> None:
        value = value if opening else 1 - value
        place = _between(small.place, large.place, value)
        painter.fillRect(target.rect(), background)
        draw(painter, small, place)
        painter.setOpacity(_ramp(value, 0.1, 0.75))
        painter.save()
        painter.setClipRegion(QRegion(target.rect()) - QRegion(place.toRect()))
        painter.fillRect(target.rect(), background)
        painter.setClipRect(place)
        draw(painter, large, place)
        painter.restore()
        painter.setOpacity(_ramp(value, 0.7, 1.0))
        painter.drawPixmap((large.place.topLeft() - large.part.topLeft()).toPoint(), large.pixmap)

    _Overlay(target, paint, duration)
