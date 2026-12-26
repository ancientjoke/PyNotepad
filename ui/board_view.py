"""
Board View

The infinite canvas: panning, zooming, drawing, selecting, moving, resizing,
connecting and dropping files. What is on the board is owned by BoardWidget.
"""

from __future__ import annotations
import math
from typing import Any, Dict, List, Optional, Tuple

from PyQt6.QtCore import QEasingCurve, QEvent, QLineF, QPoint, QPointF, QRect, QRectF, QSizeF, Qt, QTimer, pyqtSignal
from PyQt6.QtGui import QColor, QPainter, QPen, QTransform
from PyQt6.QtWidgets import QFrame, QGraphicsScene, QGraphicsView

from core.ink import PATH_KINDS, InkItem, color_str, constrain_end, erase_items, simplify_points
from core.page_image import PageImage, PageImageCache
from ui import motion
from ui.board_items import (
    BUCKETS,
    Card,
    ConnectorItem,
    InkGraphicsItem,
    PdfCard,
    TextCard,
    united_rect,
)
from ui.minimap import Minimap
from ui.tool_state import SHAPES
from ui.viewer_widget import ERASER_RADIUS, SELECTION_COLOR, eraser_cursor

GRID = 20
GUIDE_COLOR = QColor(255, 64, 160)
LOCKED_COLOR = QColor(230, 150, 30)
BACKGROUNDS = {"dark": QColor(64, 64, 64), "light": QColor(245, 245, 245), "black": QColor(24, 24, 24)}


class BoardScene(QGraphicsScene):
    """Scene plus a render queue that sharpens PDF cards one at a time."""

    def __init__(self, parent=None):
        super().__init__(parent)
        # Far more room than anyone can scroll to, without rounding errors
        self.setSceneRect(-400_000, -400_000, 800_000, 800_000)
        self.setItemIndexMethod(QGraphicsScene.ItemIndexMethod.NoIndex)
        self.exporting = False
        self.focus_view: Optional[QGraphicsView] = None  # a presentation, while one is running
        self._images = PageImageCache(256 * 1024 * 1024)
        self._wanted: Dict[Tuple, Tuple] = {}
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.timeout.connect(self._work)

    def page_image(self, card: PdfCard, bucket: int) -> Optional[PageImage]:
        """The page at the wanted resolution, or the best one available so far."""
        key = (id(card.session), card.page, bucket)
        image = self._images.get(key)
        if image is not None:
            return image
        if self.exporting:
            return self._render(card, bucket)
        self._wanted[key] = (card, bucket)
        if not self._timer.isActive():
            self._timer.start(0)
        larger = [b for b in BUCKETS if b > bucket]
        smaller = [b for b in reversed(BUCKETS) if b < bucket]
        for other in larger + smaller:
            image = self._images.get((id(card.session), card.page, other))
            if image is not None:
                return image
        return None

    def _render(self, card: PdfCard, bucket: int) -> PageImage:
        scale = bucket / max(1.0, card.session.page_sizes[card.page].width())
        image = PageImage(card.session, card.page, scale)
        self._images.put((id(card.session), card.page, bucket), image)
        return image

    def prepare(self, card: PdfCard, pixels: float) -> None:
        """Render a card right away, sharp enough for the given width on screen."""
        if card.session is not None:
            bucket = card.wanted_width(pixels)
            if self._images.get((id(card.session), card.page, bucket)) is None:
                self._render(card, bucket)

    def request(self, card: PdfCard, detail_pixels: int = 0) -> None:
        """Ask for the PDF to be opened, or for a sharp close-up of what is visible."""
        if self.exporting and not detail_pixels:
            card.ensure_session()
            return
        self._wanted[(id(card), "detail" if detail_pixels else "open")] = (card, -detail_pixels)
        if not self._timer.isActive():
            self._timer.start(120 if detail_pixels else 0)

    def _work(self) -> None:
        """One job per event loop turn, so the board stays responsive."""
        if not self._wanted:
            return
        key = next(iter(self._wanted))
        card, amount = self._wanted.pop(key)
        if card.scene() is self:
            if key[1] == "open":
                card.ensure_session()
            elif key[1] == "detail":
                self._render_detail(card, -amount)
            elif card.session is not None and card.page == key[1] and self._images.get(key) is None:
                self._render(card, amount)
                card.update()
        if self._wanted:
            self._timer.start(0)

    def _render_detail(self, card: PdfCard, pixels: int) -> None:
        if card.session is None or not self.views():
            return
        view = self.focus_view or self.views()[0]
        seen = view.mapToScene(view.viewport().rect()).boundingRect()
        size = card.session.page_sizes[card.page]
        whole = QRectF(0, 0, size.width(), size.height())
        seen = QRectF(card.to_page(seen.topLeft()), card.to_page(seen.bottomRight())).intersected(whole)
        key = (card.page, pixels)
        if seen.isEmpty() or (card.detail and card.detail[0] == key and card.detail[1].contains(seen)):
            return
        clip = seen.adjusted(
            -seen.width() * 0.2, -seen.height() * 0.2, seen.width() * 0.2, seen.height() * 0.2
        ).intersected(whole)
        card.detail = (key, clip, PageImage(card.session, card.page, pixels / size.width(), 0, clip))
        card.update()

    def forget_images(self, session) -> None:
        for key in self._images.keys():
            if key[0] == id(session):
                self._images.discard(key)


class GlidingView(QGraphicsView):
    """A view of the board that can travel smoothly from one place to another."""

    def __init__(self, scene: BoardScene):
        super().__init__(scene)
        self._glide = motion.Glide(self)
        self.setFrameShape(QFrame.Shape.NoFrame)
        self.setRenderHints(QPainter.RenderHint.Antialiasing | QPainter.RenderHint.SmoothPixmapTransform)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.setTransformationAnchor(QGraphicsView.ViewportAnchor.NoAnchor)
        self.setResizeAnchor(QGraphicsView.ViewportAnchor.AnchorViewCenter)

    @property
    def zoom(self) -> float:
        return self.transform().m11()

    def visible_rect(self) -> QRectF:
        return self.mapToScene(self.viewport().rect()).boundingRect()

    def look_at(self, center: QPointF, zoom: float) -> None:
        self.setTransform(QTransform.fromScale(zoom, zoom))
        self.centerOn(center)

    def fly_to(self, center: QPointF, zoom: float, duration: int = 340, done=None) -> None:
        """Zoom and pan together, so that the way there is one straight movement."""
        origin, wide, narrow = self.visible_rect().center(), 1 / self.zoom, 1 / zoom

        def step(value: float) -> None:
            width = wide * (narrow / wide) ** value
            progress = (width - wide) / (narrow - wide) if abs(narrow - wide) > wide * 1e-3 else value
            self.look_at(origin + (center - origin) * progress, 1 / width)

        self._glide.start(step, duration, done, QEasingCurve.Type.InOutCubic)

    def zoom_for(self, rect: QRectF, max_zoom: float, margin: float = 1.08) -> float:
        """Zoom level at which a part of the board fills the view."""
        view = self.viewport().size()
        return min(view.width() / (rect.width() * margin), view.height() / (rect.height() * margin), max_zoom)


class BoardView(GlidingView):
    """
    Signals:
        zoom_changed: Zoom level changed
        view_moved: The visible part of the board changed
    """

    zoom_changed = pyqtSignal(float)
    view_moved = pyqtSignal()

    MIN_ZOOM = 0.03
    MAX_ZOOM = 12.0

    def __init__(self, board, scene: BoardScene, services: Dict[str, Any]):
        super().__init__(scene)
        self._board = board
        self._tools = services["tools"]
        self.background = "dark"
        self.grid = "dots"
        self.snap = False

        self._action = ""  # pan, draw, erase, move, resize, band, connect, click
        self._press = QPoint()
        self._press_scene = QPointF()
        self._last_mouse = QPoint()
        self._space_held = False
        self._live: Optional[InkItem] = None
        self._live_card: Optional[PdfCard] = None
        self._band = QRectF()
        self._moving: Dict[Any, QPointF] = {}
        self._before: Dict[str, Optional[dict]] = {}
        self._handle = ""
        self._handle_offset = QPointF()
        self._resizing: Optional[Tuple[Any, QRectF]] = None
        self._connect_from: Any = None
        self._neighbours: List[QRectF] = []  # what moving items can line up with
        self._moving_rect = QRectF()
        self._guides: List[QLineF] = []
        self._zoom_target = 1.0
        self._pan_target = QPoint()
        self.minimap = Minimap(board, self)

        self.setViewportUpdateMode(QGraphicsView.ViewportUpdateMode.SmartViewportUpdate)
        self.setOptimizationFlag(QGraphicsView.OptimizationFlag.DontSavePainterState, True)
        self.setAcceptDrops(True)
        self.viewport().setMouseTracking(True)
        self._tools.tool_changed.connect(self._on_tool_changed)
        self.update_cursor()

    # ------------------------------------------------------------------
    # View
    # ------------------------------------------------------------------

    def _limited(self, zoom: float) -> float:
        return max(self.MIN_ZOOM, min(zoom, self.MAX_ZOOM))

    def look_at(self, center: QPointF, zoom: float) -> None:
        super().look_at(center, zoom)
        self.zoom_changed.emit(zoom)
        self.view_moved.emit()

    def set_zoom(self, zoom: float, anchor: Optional[QPoint] = None) -> None:
        self._glide.stop()
        anchor = anchor or self.viewport().rect().center()
        self._zoom_around(self._limited(zoom), anchor, self.mapToScene(anchor))

    @property
    def zoom_target(self) -> float:
        return self._zoom_target if self._glide.active else self.zoom

    def zoom_to(self, zoom: float, anchor: Optional[QPoint] = None) -> None:
        """Zoom in one smooth movement."""
        start, target = self.zoom, self._limited(zoom)
        self._zoom_target = target
        anchor = anchor or self.viewport().rect().center()
        fixed = self.mapToScene(anchor)
        self._glide.start(lambda value: self._zoom_around(start * (target / start) ** value, anchor, fixed), 170)

    def _zoom_around(self, zoom: float, anchor: QPoint, fixed: QPointF) -> None:
        """Zoom so that a point of the board stays at a position of the view."""
        self.setTransform(QTransform.fromScale(zoom, zoom))
        self._pan(anchor - self.mapFromScene(fixed))
        self.zoom_changed.emit(zoom)

    def _pan(self, delta: QPoint) -> None:
        self.horizontalScrollBar().setValue(self.horizontalScrollBar().value() - delta.x())
        self.verticalScrollBar().setValue(self.verticalScrollBar().value() - delta.y())
        self.view_moved.emit()

    def show_rect(self, rect: QRectF, max_zoom: float = 1.5) -> None:
        """Zoom and pan so that a part of the board fills the view."""
        if not rect.isEmpty():
            self._zoom_target = self._limited(self.zoom_for(rect, max_zoom))
            self.fly_to(rect.center(), self._zoom_target)

    def resizeEvent(self, event) -> None:
        super().resizeEvent(event)
        self.minimap.place()
        self.minimap.refresh()

    def background_color(self) -> QColor:
        return BACKGROUNDS.get(self.background, BACKGROUNDS["dark"])

    def drawBackground(self, painter: QPainter, rect: QRectF) -> None:
        color = self.background_color()
        painter.fillRect(rect, color)
        if self.grid == "none" or self.scene().exporting:
            return
        step = float(GRID)
        while step * self.zoom < 14:
            step *= 4
        dark = color.lightness() < 128
        left, top = math.floor(rect.left() / step) * step, math.floor(rect.top() / step) * step
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, False)
        if self.grid == "lines":
            pen = QPen(QColor(255, 255, 255, 22) if dark else QColor(0, 0, 0, 24), 0)
            painter.setPen(pen)
            x = left
            while x < rect.right():
                painter.drawLine(QPointF(x, rect.top()), QPointF(x, rect.bottom()))
                x += step
        else:
            # One dashed line per row draws all of its dots in a single call
            size = 1.6 / self.zoom
            pen = QPen(QColor(255, 255, 255, 55) if dark else QColor(0, 0, 0, 60), size)
            pen.setCapStyle(Qt.PenCapStyle.FlatCap)
            pen.setDashPattern([1, step / size - 1])
            painter.setPen(pen)
        y = top
        while y < rect.bottom():
            start = rect.left() if self.grid == "lines" else left
            painter.drawLine(QPointF(start, y), QPointF(rect.right(), y))
            y += step
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)

    # ------------------------------------------------------------------
    # Overlays
    # ------------------------------------------------------------------

    def drawForeground(self, painter: QPainter, rect: QRectF) -> None:
        if self.scene().exporting:
            return
        pixel = 1 / self.zoom
        if self._live is not None:
            painter.save()
            if self._live_card is not None:
                factor = self._live_card.units_per_point()
                painter.translate(self._live_card.mapToScene(self._live_card.page_area().topLeft()))
                painter.scale(factor, factor)
            if self._live_card is not None and self._tools.dark_pages:
                self._live.for_dark_paper().paint(painter)
            else:
                self._live.paint(painter, multiply=self._live_card is not None)
            painter.restore()
        selected = self._board.selected_items()
        painter.setBrush(Qt.BrushStyle.NoBrush)
        dashed = QPen(SELECTION_COLOR, 1.4 * pixel)
        for item in selected:
            painter.setPen(QPen(LOCKED_COLOR, 1.4 * pixel, Qt.PenStyle.DashLine) if item.locked else dashed)
            painter.drawRect(item.rect().adjusted(-3 * pixel, -3 * pixel, 3 * pixel, 3 * pixel))
        if len(selected) == 1 and not selected[0].locked:
            painter.setBrush(QColor(255, 255, 255))
            for point in selected[0].handles().values():
                painter.drawRect(QRectF(point - QPointF(4.5, 4.5) * pixel, QSizeF(9, 9) * pixel))
        if self._guides:
            painter.setPen(QPen(GUIDE_COLOR, 1.2 * pixel))
            painter.drawLines(self._guides)
        if self._action == "band":
            painter.setPen(QPen(SELECTION_COLOR, pixel))
            painter.setBrush(QColor(0, 120, 212, 40))
            painter.drawRect(self._band)
        if self._action == "connect" and self._connect_from is not None:
            painter.setPen(QPen(self._tools.stroke("connector"), 2 * pixel, Qt.PenStyle.DashLine))
            painter.drawLine(self._connect_from.rect().center(), self.mapToScene(self._last_mouse))

    # ------------------------------------------------------------------
    # Tools
    # ------------------------------------------------------------------

    def _on_tool_changed(self, tool: str) -> None:
        self._board.finish_text()
        if tool != "select":
            self.scene().clearSelection()
        self.update_cursor()
        self.viewport().update()

    def update_cursor(self, pos: Optional[QPoint] = None) -> None:
        tool, view = self._tools.tool, self.viewport()
        if self._action == "pan":
            view.setCursor(Qt.CursorShape.ClosedHandCursor)
        elif tool == "hand" or self._space_held:
            view.setCursor(Qt.CursorShape.OpenHandCursor)
        elif tool == "eraser":
            view.setCursor(eraser_cursor())
        elif tool == "text":
            view.setCursor(Qt.CursorShape.IBeamCursor)
        elif tool not in ("select", "lens"):
            view.setCursor(Qt.CursorShape.CrossCursor)
        elif pos is not None and self._handle_at(pos):
            diagonal = Qt.CursorShape.SizeFDiagCursor if self._handle_at(pos) in ("tl", "br") \
                else Qt.CursorShape.SizeBDiagCursor
            view.setCursor(diagonal)
        elif pos is not None and self._button_at(pos)[1]:
            view.setCursor(Qt.CursorShape.PointingHandCursor)
        else:
            view.setCursor(Qt.CursorShape.ArrowCursor)

    def item_at(self, pos: QPoint) -> Any:
        """Topmost board item under (or very close to) a viewport position."""
        for item in self.items(QRect(pos.x() - 3, pos.y() - 3, 7, 7), Qt.ItemSelectionMode.IntersectsItemShape):
            if item.parentItem() is not None:
                item = item.parentItem()
            return item
        return None

    def _pdf_at(self, pos: QPoint) -> Optional[PdfCard]:
        """PDF card whose paper is directly under the mouse."""
        item = self.item_at(pos)
        while isinstance(item, InkGraphicsItem):  # ink lying on a card does not hide it
            below = [i for i in self.items(pos) if isinstance(i, PdfCard)]
            item = below[0] if below else None
        if isinstance(item, PdfCard) and item.contains_page_point(self.mapToScene(pos)):
            return item
        return None

    def _handle_at(self, pos: QPoint) -> str:
        selected = self._board.selected_items()
        if len(selected) != 1 or selected[0].locked:
            return ""
        for name, point in selected[0].handles().items():
            if (self.mapFromScene(point) - pos).manhattanLength() <= 11:
                return name
        return ""

    def _button_at(self, pos: QPoint) -> Tuple[Optional[Card], str]:
        item = self.item_at(pos)
        if isinstance(item, Card) and self.zoom * 28 >= 9:
            return item, item.button_at(self.mapToScene(pos))
        return None, ""

    def snapped(self, point: QPointF) -> QPointF:
        if not self.snap:
            return point
        return QPointF(round(point.x() / GRID) * GRID, round(point.y() / GRID) * GRID)

    # Mouse ----------------------------------------------------------------------

    def mousePressEvent(self, event) -> None:
        self._glide.stop()
        pos = event.position().toPoint()
        scene_pos = self.mapToScene(pos)
        self._press = self._last_mouse = pos
        self._press_scene = scene_pos
        tool = self._tools.tool
        left = event.button() == Qt.MouseButton.LeftButton
        if event.button() == Qt.MouseButton.MiddleButton or (left and (tool == "hand" or self._space_held)):
            self._action = "pan"
            self.update_cursor()
            return
        if not left:
            event.ignore()  # the window uses the back and forward buttons
            return
        editing = self._board.editing_card
        if editing is not None:
            if editing.rect().contains(scene_pos):
                super().mousePressEvent(event)
                return
            self._board.finish_text()
        if tool in ("draw", "highlighter") or tool in SHAPES:
            self._start_drawing(pos, scene_pos, tool)
        elif tool == "eraser":
            self._action = "erase"
            self._board.begin_erase()
            self._erase(pos)
        elif tool in ("text", "note"):
            item = self.item_at(pos)
            if isinstance(item, TextCard):
                self._board.edit_text(item)
            else:
                self._board.add_text(self.snapped(scene_pos), is_note=tool == "note")
        elif tool == "connector":
            item = self.item_at(pos)
            if item is not None and not isinstance(item, ConnectorItem):
                self._action, self._connect_from = "connect", item
        else:
            self._press_select(event, pos, scene_pos)

    def _press_select(self, event, pos: QPoint, scene_pos: QPointF) -> None:
        handle = self._handle_at(pos)
        if handle:
            item = self._board.selected_items()[0]
            self._action, self._handle = "resize", handle
            self._handle_offset = item.handles()[handle] - scene_pos
            self._resizing = (item, item.rect())
            self._before = self._board.snapshot([item])
            return
        card, button = self._button_at(pos)
        if button:
            self._board.press_card_button(card, button)
            return
        item = self.item_at(pos)
        toggle = bool(event.modifiers() & (Qt.KeyboardModifier.ShiftModifier | Qt.KeyboardModifier.ControlModifier))
        if item is None:
            if not toggle:
                self.scene().clearSelection()
            self._action = "band"
            self._band = QRectF(scene_pos, scene_pos)
        else:
            together = self._board.group_of(item)
            if toggle:
                chosen = not item.isSelected()
                for member in together:
                    member.setSelected(chosen)
            elif not item.isSelected():
                self.scene().clearSelection()
                for member in together:
                    member.setSelected(True)
            self._action = "click"
        self.viewport().update()

    def mouseMoveEvent(self, event) -> None:
        pos = event.position().toPoint()
        scene_pos = self.mapToScene(pos)
        action = self._action
        if not action:
            if self._board.editing_card is not None:
                super().mouseMoveEvent(event)
            else:
                self.update_cursor(pos)
            return
        if action == "pan":
            self._pan(pos - self._last_mouse)
        elif action == "draw":
            self._extend_drawing(scene_pos, event.modifiers())
        elif action == "erase":
            self._erase(pos)
        elif action == "band":
            self._band = QRectF(self._press_scene, scene_pos).normalized()
            self.viewport().update()
        elif action == "connect":
            self._last_mouse = pos
            self.viewport().update()
        elif action == "click" and (pos - self._press).manhattanLength() >= 4:
            self._start_moving(alone=bool(event.modifiers() & Qt.KeyboardModifier.AltModifier))
        elif action == "resize":
            item, original = self._resizing
            target = self.snapped(scene_pos + self._handle_offset)
            item.drag_handle(self._handle, target, original, bool(event.modifiers() & Qt.KeyboardModifier.ShiftModifier))
            self._board.route_connectors()
            self.viewport().update()
        if self._action == "move":
            self._move_items(scene_pos, free=bool(event.modifiers() & Qt.KeyboardModifier.ControlModifier))
        self._last_mouse = pos

    def mouseReleaseEvent(self, event) -> None:
        action, self._action = self._action, ""
        if not action:
            super().mouseReleaseEvent(event)
            return
        if action == "draw":
            self._finish_drawing()
        elif action == "erase":
            self._board.end_erase()
        elif action == "band":
            chosen = [
                item for item in self._board.items()
                if not item.locked and self._band.contains(item.rect()) and self._band.width() * self.zoom > 3
            ]
            for item in chosen:
                for member in self._board.group_of(item):
                    member.setSelected(True)
        elif action == "move":
            for item in self._moving:
                if isinstance(item, InkGraphicsItem):
                    item.settle()
            self._moving = {}
            self._guides = []
            self._board.record("Move", self._before)
        elif action == "resize":
            self._resizing = None
            self._board.record("Resize", self._before)
        elif action == "connect":
            target = self.item_at(event.position().toPoint())
            source, self._connect_from = self._connect_from, None
            if target is not None and target is not source and not isinstance(target, ConnectorItem):
                self._board.connect_items(source, target)
        self.update_cursor(event.position().toPoint())
        if action != "draw":  # a new stroke repaints just its own area
            self.viewport().update()

    def mouseDoubleClickEvent(self, event) -> None:
        if event.button() != Qt.MouseButton.LeftButton or self._tools.tool not in ("select", "hand", "lens"):
            self.mousePressEvent(event)
            return
        pos = event.position().toPoint()
        editing = self._board.editing_card
        if editing is not None and editing.rect().contains(self.mapToScene(pos)):
            super().mouseDoubleClickEvent(event)
            return
        self._action = ""
        if self._button_at(pos)[1] in ("previous", "next"):
            self.mousePressEvent(event)
            return
        item = self.item_at(pos)
        if item is None:
            self._board.add_text(self.mapToScene(pos), is_note=True)
        else:
            self._board.open_item(item)

    # Drawing ----------------------------------------------------------------------

    def _start_drawing(self, pos: QPoint, scene_pos: QPointF, tool: str) -> None:
        self._action = "draw"
        # Ink that starts on a PDF belongs to that PDF page
        self._live_card = self._pdf_at(pos)
        point = self._live_card.to_page(scene_pos) if self._live_card else scene_pos
        self._press_scene = point
        # The pen looks the same at every zoom level of the board
        width = self._tools.width() / (self._live_card.units_per_point() if self._live_card else 1.0)
        kind = {"draw": "pen", "highlighter": "highlighter"}.get(tool, tool)
        points = [(point.x(), point.y())] * (1 if kind in PATH_KINDS else 2)
        self._live = InkItem(
            kind, points, color=color_str(self._tools.stroke()), fill=color_str(self._tools.fill()), width=width
        )

    def _extend_drawing(self, scene_pos: QPointF, modifiers) -> None:
        item, card = self._live, self._live_card
        if item is None:
            return
        point = card.to_page(scene_pos, clamp=True) if card else scene_pos
        straight = bool(modifiers & Qt.KeyboardModifier.ShiftModifier)
        old = item.bounds()
        if item.kind in PATH_KINDS and not straight:
            self._live = item.replace(points=item.points + [(point.x(), point.y())])
            changed = item.replace(points=self._live.points[-4:]).bounds()
        else:
            end = constrain_end(item.kind, self._press_scene, point) if straight else point
            self._live = item.replace(points=[item.points[0], (end.x(), end.y())])
            changed = old.united(self._live.bounds())
        self._update_area(changed, card)

    def _update_area(self, area: QRectF, card: Optional[PdfCard]) -> None:
        """Repaint part of the board, given in page coordinates if a card is involved."""
        if card is not None:
            factor, origin = card.units_per_point(), card.mapToScene(card.page_area().topLeft())
            area = QRectF(origin + area.topLeft() * factor, area.size() * factor)
        self.viewport().update(self.mapFromScene(area).boundingRect().adjusted(-4, -4, 4, 4))

    def _finish_drawing(self) -> None:
        item, self._live = self._live, None
        card, self._live_card = self._live_card, None
        if item is None:
            return
        self._update_area(item.bounds(), card)
        pixel = 1 / (self.zoom * (card.units_per_point() if card else 1.0))
        rect = item.rect()
        if item.kind in PATH_KINDS:
            item = item.replace(points=simplify_points(item.points, 0.4 * pixel))
        elif max(rect.width(), rect.height()) < 4 * pixel:
            return
        self._board.add_ink(item, card)

    def _erase(self, pos: QPoint) -> None:
        delta = pos - self._last_mouse
        steps = max(1, int(max(abs(delta.x()), abs(delta.y())) / ERASER_RADIUS))
        radius = ERASER_RADIUS / self.zoom
        for step in range(1, steps + 1):
            position = (QPointF(self._last_mouse) + QPointF(delta) * (step / steps)).toPoint()
            scene_pos = self.mapToScene(position)
            card = self._pdf_at(position)
            if card is not None:
                factor = card.units_per_point()
                left = erase_items(
                    card.session.items(card.page), card.to_page(scene_pos), radius / factor, self._tools.partial_eraser
                )
                if left is not None:
                    self._board.erase_on_pdf(card, left)
            area = QRect(0, 0, ERASER_RADIUS * 2, ERASER_RADIUS * 2)
            area.moveCenter(position)
            touched = [i for i in self.items(area, Qt.ItemSelectionMode.IntersectsItemShape)
                       if isinstance(i, (InkGraphicsItem, ConnectorItem))]
            for item in touched:
                self._board.erase_item(item, scene_pos, radius)

    # Moving -------------------------------------------------------------------------

    def _start_moving(self, alone: bool) -> None:
        selected = self._board.selected_items()
        if not selected:
            return
        items = selected if alone else self._board.with_companions(selected)
        items = [item for item in items if not isinstance(item, ConnectorItem) and not item.locked]
        if not items:
            self._action = "pan"  # dragging something that is locked moves the board instead
            self.update_cursor()
            return
        self._action = "move"
        self._moving = {item: item.pos() for item in items}
        self._before = self._board.snapshot(items)
        self._moving_rect = united_rect(items)
        seen, moving = self.visible_rect(), set(items)
        self._neighbours = [
            item.rect() for item in self._board.items()
            if isinstance(item, Card) and item not in moving and item.rect().intersects(seen)
        ][:80]

    def _line_up(self, rect: QRectF) -> QPointF:
        """
        Offset that lines edges or centers up with a neighbour that is close
        to it already. Also remembers the guide lines to show.
        """
        reach = 7 / self.zoom
        best: Dict[str, Tuple[float, float, QRectF]] = {}
        for other in self._neighbours:
            for axis, mine, theirs in (
                ("x", (rect.left(), rect.center().x(), rect.right()),
                 (other.left(), other.center().x(), other.right())),
                ("y", (rect.top(), rect.center().y(), rect.bottom()),
                 (other.top(), other.center().y(), other.bottom())),
            ):
                for a in mine:
                    for b in theirs:
                        if abs(b - a) < min(reach, abs(best[axis][0]) if axis in best else reach):
                            best[axis] = (b - a, b, other)
        offset = QPointF(best["x"][0] if "x" in best else 0, best["y"][0] if "y" in best else 0)
        moved = rect.translated(offset)
        self._guides = []
        if "x" in best:
            both = moved.united(best["x"][2])
            self._guides.append(QLineF(best["x"][1], both.top(), best["x"][1], both.bottom()))
        if "y" in best:
            both = moved.united(best["y"][2])
            self._guides.append(QLineF(both.left(), best["y"][1], both.right(), best["y"][1]))
        return offset

    def _move_items(self, scene_pos: QPointF, free: bool = False) -> None:
        delta = scene_pos - self._press_scene
        self._guides = []
        if self.snap and self._moving:
            anchor = next(iter(self._moving.values()))
            delta = self.snapped(anchor + delta) - anchor
        elif not free:
            delta += self._line_up(self._moving_rect.translated(delta))
        for item, start in self._moving.items():
            item.setPos(start + delta)
        self._board.route_connectors()
        self.viewport().update()

    # Keyboard and wheel ----------------------------------------------------------------

    def wheelEvent(self, event) -> None:
        angle = event.angleDelta().y()
        if event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            if angle:
                # Small steps come from touchpads, which are smooth on their own
                change = self.zoom_to if abs(angle) >= 60 else self.set_zoom
                change(self.zoom_target * 1.0015 ** angle, event.position().toPoint())
            return
        touchpad = not event.pixelDelta().isNull()
        delta = event.pixelDelta() if touchpad else event.angleDelta() / 2
        if event.modifiers() & Qt.KeyboardModifier.ShiftModifier and not delta.x():
            delta = QPoint(delta.y(), 0)
        if touchpad:
            self._glide.stop()
            self._pan(delta)
        else:
            self.pan_smoothly(delta)

    def pan_smoothly(self, delta: QPoint) -> None:
        """Pan in one movement; turning the wheel further just extends it."""
        across, down = self.horizontalScrollBar(), self.verticalScrollBar()
        now = QPoint(across.value(), down.value())
        self._pan_target = (self._pan_target if self._glide.active else now) - delta
        self._zoom_target = self.zoom
        way = self._pan_target - now

        def step(value: float) -> None:
            across.setValue(round(now.x() + way.x() * value))
            down.setValue(round(now.y() + way.y() * value))
            self.view_moved.emit()

        self._glide.start(step, 150)

    def viewportEvent(self, event) -> bool:
        if event.type() == QEvent.Type.NativeGesture:
            if event.gestureType() == Qt.NativeGestureType.ZoomNativeGesture:
                self.set_zoom(self.zoom * (1 + event.value()), event.position().toPoint())
                return True
        return super().viewportEvent(event)

    def keyPressEvent(self, event) -> None:
        key, modifiers = event.key(), event.modifiers()
        if self._board.editing_card is not None:
            if not self._board.text_key(event):
                super().keyPressEvent(event)
            return
        arrows = {
            Qt.Key.Key_Left: QPointF(-1, 0), Qt.Key.Key_Right: QPointF(1, 0),
            Qt.Key.Key_Up: QPointF(0, -1), Qt.Key.Key_Down: QPointF(0, 1),
        }
        if key == Qt.Key.Key_Space and not event.isAutoRepeat():
            self._space_held = True
            self.update_cursor()
        elif key in (Qt.Key.Key_Delete, Qt.Key.Key_Backspace):
            self._board.delete_selection()
        elif key == Qt.Key.Key_Escape:
            self.cancel()
        elif key in arrows:
            if self._board.selected_items():
                step = 10 if modifiers & Qt.KeyboardModifier.ShiftModifier else GRID if self.snap else 1
                self._board.nudge(arrows[key] * step)
            else:
                self.pan_smoothly((arrows[key] * -60).toPoint())
        elif key in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
            selected = self._board.selected_items()
            if len(selected) == 1:
                self._board.open_item(selected[0])
        else:
            event.ignore()

    def focusNextPrevChild(self, forward: bool) -> bool:
        # While typing, Tab indents instead of leaving the board
        return False if self._board.editing_card is not None else super().focusNextPrevChild(forward)

    def keyReleaseEvent(self, event) -> None:
        if event.key() == Qt.Key.Key_Space and not event.isAutoRepeat():
            self._space_held = False
            self.update_cursor()
        super().keyReleaseEvent(event)

    def focusOutEvent(self, event) -> None:
        self._space_held = False
        super().focusOutEvent(event)

    def cancel(self) -> None:
        if self._action == "erase":
            self._board.end_erase()
        elif self._action in ("move", "resize"):
            self._board.restore(self._before)
        self._action = ""
        self._live = self._live_card = self._connect_from = None
        self._moving = {}
        self._guides = []
        self.scene().clearSelection()
        self.viewport().update()

    def contextMenuEvent(self, event) -> None:
        if self._board.editing_card is not None:
            self._board.finish_text()
        item = self.item_at(event.pos())
        if item is not None and not item.isSelected():
            self.scene().clearSelection()
            item.setSelected(True)
        self._board.show_menu(item, self.mapToScene(event.pos()), event.globalPos())

    # Drag and drop ---------------------------------------------------------------------

    def dragEnterEvent(self, event) -> None:
        mime = event.mimeData()
        if mime.hasUrls() or mime.hasImage() or mime.hasText():
            event.setDropAction(Qt.DropAction.CopyAction)
            event.accept()

    def dragMoveEvent(self, event) -> None:
        event.setDropAction(Qt.DropAction.CopyAction)
        event.accept()

    def dropEvent(self, event) -> None:
        event.setDropAction(Qt.DropAction.CopyAction)
        event.accept()
        self._board.insert_mime(event.mimeData(), self.mapToScene(event.position().toPoint()))
        self.setFocus()

    def shutdown(self) -> None:
        self._glide.stop()
        self._tools.tool_changed.disconnect(self._on_tool_changed)

