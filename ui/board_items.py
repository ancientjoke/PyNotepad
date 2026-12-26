"""
Board Items

Everything that can sit on a whiteboard: PDFs, sticky notes, text, pictures,
other documents, frames, ink and connectors. Each item can describe itself as
a plain dict and be restored from it; saving, undo and copy/paste all use that.
"""

from __future__ import annotations
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PyQt6.QtCore import QPointF, QRectF, QSizeF, Qt
from PyQt6.QtGui import (
    QAbstractTextDocumentLayout,
    QBrush,
    QColor,
    QFont,
    QPainter,
    QPainterPath,
    QPalette,
    QPen,
    QPixmap,
    QPolygonF,
    QTextDocument,
)
from PyQt6.QtWidgets import QGraphicsItem, QGraphicsPathItem, QGraphicsTextItem, QStyle, QStyleOptionGraphicsItem

from core.filetypes import BOARD, CODE, kind_of
from core.ink import InkItem, contrast_color
from core.page_image import DARK_PAPER, PageImage
from core.pdf_session import PdfOpenError, PdfPasswordError, PdfSession
from services.board_store import to_json

HEADER = 28.0
SOURCE_TAG = 18.0
HEADER_COLOR = QColor(45, 45, 45)
HEADER_TEXT = QColor(220, 220, 220)
MUTED = QColor(150, 150, 150)
MIN_SIZE = 40.0
BUCKETS = (96, 192, 384, 768, 1152, 1600, 2200)


class BoardItem:
    """Mixin with what the board needs from every item."""

    kind = ""
    resizable = True
    keep_aspect = False

    def _init_item(self, uid: Optional[str]) -> None:
        self.uid = uid or uuid.uuid4().hex
        self.locked = False  # stays in place until it is unlocked
        self.group = ""  # items with the same group are selected together
        self.setFlag(QGraphicsItem.GraphicsItemFlag.ItemIsSelectable, True)

    def state(self) -> Dict[str, Any]:
        raise NotImplementedError

    def _marks(self) -> Dict[str, Any]:
        """The part of the state that all kinds of items share."""
        return {**({"locked": True} if self.locked else {}), **({"group": self.group} if self.group else {})}

    def _load_marks(self, state: Dict[str, Any]) -> None:
        self.locked, self.group = state.get("locked", False), state.get("group", "")

    def to_json(self) -> str:
        return to_json(self.state())

    def load(self, state: Dict[str, Any]) -> None:
        raise NotImplementedError

    def rect(self) -> QRectF:
        """Bounds in scene coordinates, without shadows."""
        raise NotImplementedError

    def set_rect(self, rect: QRectF) -> None:
        raise NotImplementedError

    def handles(self) -> Dict[str, QPointF]:
        if not self.resizable:
            return {}
        r = self.rect()
        return {"tl": r.topLeft(), "tr": r.topRight(), "bl": r.bottomLeft(), "br": r.bottomRight()}

    def drag_handle(self, name: str, pos: QPointF, original: QRectF, free: bool = False) -> None:
        """Resize by moving one corner; `free` lifts a fixed aspect ratio."""
        left, top, right, bottom = original.left(), original.top(), original.right(), original.bottom()
        if name in ("tl", "bl"):
            left = min(pos.x(), right - MIN_SIZE)
        else:
            right = max(pos.x(), left + MIN_SIZE)
        if name in ("tl", "tr"):
            top = min(pos.y(), bottom - MIN_SIZE)
        else:
            bottom = max(pos.y(), top + MIN_SIZE)
        if self.keep_aspect and not free:
            ratio = original.height() / max(1.0, original.width())
            height = max((right - left) * ratio, bottom - top)
            width = height / ratio
            if name in ("tl", "bl"):
                left = right - width
            else:
                right = left + width
            if name in ("tl", "tr"):
                top = bottom - height
            else:
                bottom = top + height
        self.set_rect(QRectF(left, top, right - left, bottom - top))

    def release(self) -> None:
        """Called when the item leaves the board."""


class Card(BoardItem, QGraphicsItem):
    """Base for rectangular items painted in Python."""

    header = 0.0

    def __init__(self, uid: Optional[str] = None):
        super().__init__()
        self._size = QSizeF(200, 140)
        self.source: Optional[Dict[str, Any]] = None  # where an excerpt was taken from
        self._init_item(uid)

    def rect(self) -> QRectF:
        return QRectF(self.pos(), self._size)

    def content_area(self) -> QRectF:
        """What is below the title bar, in item coordinates."""
        return QRectF(0, HEADER, self._size.width(), max(1.0, self._size.height() - HEADER))

    def set_rect(self, rect: QRectF) -> None:
        self.prepareGeometryChange()
        self.setPos(rect.topLeft())
        self._size = QSizeF(rect.size())
        self.update()

    def boundingRect(self) -> QRectF:
        below = SOURCE_TAG if self.source else 0
        return QRectF(-2, -2, max(self._size.width(), 170 if self.source else 0) + 9, self._size.height() + 9 + below)

    def shape(self) -> QPainterPath:
        path = QPainterPath()
        path.addRect(QRectF(QPointF(0, 0), self._size))
        if self.source:
            path.addRect(self._source_area())
        return path

    def _source_area(self) -> QRectF:
        """The small link under an excerpt."""
        return QRectF(0, self._size.height() + 3, max(60.0, min(self._size.width(), 260.0)), SOURCE_TAG - 3)

    def button_at(self, scene_pos: QPointF) -> str:
        """Name of the button at a position, if there is one."""
        return "source" if self.source and self._source_area().contains(self.mapFromScene(scene_pos)) else ""

    def set_source(self, source: Optional[Dict[str, Any]]) -> None:
        self.prepareGeometryChange()
        self.source = source
        self.update()

    def _paint_source(self, painter: QPainter) -> None:
        if not self.source or self._pixels(painter, SOURCE_TAG) < 9:
            return
        area = self._source_area()
        font = QFont()
        font.setPixelSize(11)
        font.setUnderline(True)
        painter.setFont(font)
        painter.setPen(QColor(74, 163, 255))
        text = f"{Path(self.source['path']).name}, p. {self.source['page'] + 1}"
        elided = painter.fontMetrics().elidedText(text, Qt.TextElideMode.ElideMiddle, int(area.width()))
        painter.drawText(area, Qt.AlignmentFlag.AlignVCenter | Qt.AlignmentFlag.AlignLeft, elided)

    def _base_state(self) -> Dict[str, Any]:
        state = {
            "type": self.kind, "uid": self.uid, "z": self.zValue(),
            "x": round(self.x(), 2), "y": round(self.y(), 2),
            "w": round(self._size.width(), 2), "h": round(self._size.height(), 2),
        }
        if self.source:
            state["source"] = self.source
        return {**state, **self._marks()}

    def _load_base(self, state: Dict[str, Any]) -> None:
        self.prepareGeometryChange()
        self.setPos(state["x"], state["y"])
        self._size = QSizeF(state["w"], state["h"])
        self.source = state.get("source")
        self._load_marks(state)
        self.setZValue(state.get("z", 0))

    def _paint_shadow(self, painter: QPainter) -> None:
        painter.fillRect(QRectF(4, 4, self._size.width(), self._size.height()), QColor(0, 0, 0, 60))

    def _pixels(self, painter: QPainter, width: float) -> float:
        """How many device pixels `width` scene units cover right now."""
        lod = QStyleOptionGraphicsItem.levelOfDetailFromTransform(painter.worldTransform())
        return width * lod * painter.device().devicePixelRatioF()

    def _paint_header(self, painter: QPainter, text: str, right_space: float = 0) -> None:
        painter.fillRect(QRectF(0, 0, self._size.width(), HEADER), HEADER_COLOR)
        if self._pixels(painter, HEADER) < 9:
            return
        font = QFont()
        font.setPixelSize(13)
        painter.setFont(font)
        painter.setPen(HEADER_TEXT)
        area = QRectF(10, 0, max(0.0, self._size.width() - right_space - 16), HEADER)
        elided = painter.fontMetrics().elidedText(text, Qt.TextElideMode.ElideMiddle, int(area.width()))
        painter.drawText(area, Qt.AlignmentFlag.AlignVCenter | Qt.AlignmentFlag.AlignLeft, elided)

    def _paint_message(self, painter: QPainter, area: QRectF, text: str) -> None:
        painter.fillRect(area, QColor(250, 250, 250))
        font = QFont()
        font.setPixelSize(13)
        painter.setFont(font)
        painter.setPen(QColor(90, 90, 90))
        painter.drawText(
            area.adjusted(12, 12, -12, -12), Qt.AlignmentFlag.AlignCenter | Qt.TextFlag.TextWordWrap, text
        )


class PdfCard(Card):
    """A live PDF page. Edits made in any view of the same PDF appear here."""

    kind = "pdf"
    keep_aspect = True

    def __init__(self, services: Dict[str, Any], uid: Optional[str] = None):
        super().__init__(uid)
        self._services = services
        self.path = Path()
        self.document_id: Optional[int] = None
        self.page = 0
        self.fixed_page = False  # one of several cards made by "Spread Pages"
        self.session: Optional[PdfSession] = None
        self.error = ""
        self.needs_password = False
        self.detail: Optional[Tuple[tuple, QRectF, PageImage]] = None

    # State ------------------------------------------------------------------

    def state(self) -> Dict[str, Any]:
        return {
            **self._base_state(), "path": str(self.path), "doc": self.document_id,
            "page": self.page, "fixed": self.fixed_page,
        }

    def load(self, state: Dict[str, Any]) -> None:
        path = self._services["library"].resolve(state["path"], state.get("doc"))
        if path != self.path:
            self.release()
            self.path = path
        self.document_id = state.get("doc")
        self.page = state.get("page", 0)
        self.fixed_page = state.get("fixed", False)
        self._load_base(state)
        self.update()

    def ensure_session(self) -> bool:
        """Open the PDF if that has not happened yet."""
        if self.session is not None:
            return True
        try:
            self.session = self._services["sessions"].acquire(self.path)
        except PdfPasswordError:
            self.needs_password = True
            self.error = "This PDF is password protected.\nDouble-click to open it."
        except PdfOpenError as error:
            missing = not self.path.exists()
            self.error = f"{self.path.name} was not found.\nDouble-click to locate it." if missing else str(error)
        self.update()
        if self.session is None:
            return False
        self.error, self.needs_password = "", False
        self.document_id = self.session.document_id
        self.session.page_changed.connect(self._on_page_changed)
        self.session.structure_changed.connect(self._on_structure_changed)
        self.session.path_changed.connect(self._on_path_changed)
        self.page = min(self.page, self.session.page_count - 1)
        self._fit_height()
        return True

    def release(self) -> None:
        if self.session is not None:
            self.session.page_changed.disconnect(self._on_page_changed)
            self.session.structure_changed.disconnect(self._on_structure_changed)
            self.session.path_changed.disconnect(self._on_path_changed)
            session, self.session = self.session, None
            self._services["sessions"].release(session)
        self.detail = None
        self.error = ""

    def _on_page_changed(self, page: int) -> None:
        if page == self.page:
            self.update()

    def _on_structure_changed(self) -> None:
        self.detail = None
        if self.scene() is not None:
            self.scene().forget_images(self.session)
        self.set_page(self.page)

    def _on_path_changed(self) -> None:
        self.path = self.session.path
        self.update()

    # Geometry -----------------------------------------------------------------

    def _fit_height(self) -> None:
        """Match the card height to the page shape."""
        if self.session is None:
            return
        size = self.session.page_sizes[self.page]
        height = HEADER + self._size.width() * size.height() / max(1.0, size.width())
        if abs(height - self._size.height()) > 0.5:
            self.prepareGeometryChange()
            self._size.setHeight(height)

    def set_rect(self, rect: QRectF) -> None:
        super().set_rect(rect)
        self._fit_height()

    def set_page(self, page: int) -> None:
        if self.session is not None:
            page = max(0, min(page, self.session.page_count - 1))
        self.page = max(0, page)
        self.detail = None
        self._fit_height()
        self.update()

    def content_area(self) -> QRectF:
        return self.page_area()

    def page_area(self) -> QRectF:
        """The paper, in item coordinates."""
        return QRectF(0, HEADER, self._size.width(), max(1.0, self._size.height() - HEADER))

    def units_per_point(self) -> float:
        return self._size.width() / max(1.0, self.session.page_sizes[self.page].width()) if self.session else 1.0

    def to_page(self, scene_pos: QPointF, clamp: bool = False) -> QPointF:
        local = (self.mapFromScene(scene_pos) - QPointF(0, HEADER)) / self.units_per_point()
        if clamp and self.session:
            size = self.session.page_sizes[self.page]
            local = QPointF(min(max(local.x(), 0), size.width()), min(max(local.y(), 0), size.height()))
        return local

    def contains_page_point(self, scene_pos: QPointF) -> bool:
        return self.session is not None and self.page_area().contains(self.mapFromScene(scene_pos))

    def _buttons(self) -> Dict[str, QRectF]:
        width = self._size.width()
        buttons = {"edit": QRectF(width - 52, 3, 46, HEADER - 6)}
        if self.session and self.session.page_count > 1 and not self.fixed_page and width > 190:
            buttons["next"] = QRectF(width - 78, 3, 22, HEADER - 6)
            buttons["previous"] = QRectF(width - 156, 3, 22, HEADER - 6)
        return buttons

    def button_at(self, scene_pos: QPointF) -> str:
        local = self.mapFromScene(scene_pos)
        return next((name for name, area in self._buttons().items() if area.contains(local)), "")

    # Painting --------------------------------------------------------------------

    def wanted_width(self, painter_pixels: float) -> int:
        """Smallest prepared resolution that is sharp at this zoom."""
        return next((bucket for bucket in BUCKETS if bucket >= painter_pixels * 0.95), BUCKETS[-1])

    def paint(self, painter: QPainter, option, widget=None) -> None:
        self._paint_shadow(painter)
        scene = self.scene()
        # Nothing to press on paper or in front of an audience
        buttons = {} if scene.exporting or scene.focus_view is not None else self._buttons()
        space = self._size.width() - min((area.left() for area in buttons.values()), default=self._size.width())
        name = self.path.name
        if self.fixed_page:
            name = f"{self.path.stem}  p. {self.page + 1}"
        self._paint_header(painter, name, space)
        if buttons and self._pixels(painter, HEADER) >= 9:
            self._paint_buttons(painter, buttons)
        area = self.page_area()
        if self.error:
            self._paint_message(painter, area, self.error)
            return
        dark = self._services["tools"].dark_pages and not scene.exporting
        painter.fillRect(area, QColor(DARK_PAPER, DARK_PAPER, DARK_PAPER) if dark else QColor(255, 255, 255))
        if self.session is None:
            scene.request(self)
            return
        pixels = self._pixels(painter, self._size.width())
        image = scene.page_image(self, self.wanted_width(pixels))
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        if image is not None:
            pixmap = image.pixmap(dark=dark)
            painter.drawPixmap(area, pixmap, QRectF(pixmap.rect()))
        if pixels > BUCKETS[-1] * 1.1:
            if self.detail and self.detail[0] == (self.page, round(pixels)):
                clip, pixmap = self.detail[1], self.detail[2].pixmap(dark=dark)
                factor = self.units_per_point()
                painter.drawPixmap(
                    QRectF(clip.x() * factor, HEADER + clip.y() * factor, clip.width() * factor, clip.height() * factor),
                    pixmap, QRectF(pixmap.rect()),
                )
            scene.request(self, detail_pixels=round(pixels))

    def _paint_buttons(self, painter: QPainter, buttons: Dict[str, QRectF]) -> None:
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(QColor(0, 120, 212))
        painter.drawRoundedRect(buttons["edit"], 4, 4)
        painter.setPen(QColor(255, 255, 255))
        painter.drawText(buttons["edit"], Qt.AlignmentFlag.AlignCenter, "Edit")
        if "next" not in buttons:
            return
        painter.setPen(HEADER_TEXT)
        between = QRectF(buttons["previous"].right(), 0, buttons["next"].left() - buttons["previous"].right(), HEADER)
        painter.drawText(between, Qt.AlignmentFlag.AlignCenter, f"{self.page + 1}/{self.session.page_count}")
        painter.setPen(Qt.PenStyle.NoPen)
        for name, direction, active in (
            ("previous", -1, self.page > 0), ("next", 1, self.page < self.session.page_count - 1)
        ):
            painter.setBrush(HEADER_TEXT if active else QColor(90, 90, 90))
            center = buttons[name].center()
            painter.drawPolygon(QPolygonF([
                center + QPointF(4 * direction, 0), center + QPointF(-4 * direction, -5),
                center + QPointF(-4 * direction, 5),
            ]))


class _NoteText(QGraphicsTextItem):
    """Text without the dashed frame Qt draws around it while typing."""

    def paint(self, painter: QPainter, option, widget=None) -> None:
        option.state &= ~(QStyle.StateFlag.State_HasFocus | QStyle.StateFlag.State_Selected)
        super().paint(painter, option, widget)


class TextCard(Card):
    """Rich text: a sticky note with a background, or free text without one."""

    def __init__(self, uid: Optional[str] = None, is_note: bool = True):
        super().__init__(uid)
        self.kind = "note" if is_note else "text"
        self.is_note = is_note
        self.fill = QColor("#fff2a8")
        self.color = QColor("#1e1e1e")
        self.text_item = _NoteText(self)
        self.text_item.setTextInteractionFlags(Qt.TextInteractionFlag.NoTextInteraction)
        self.text_item.setAcceptedMouseButtons(Qt.MouseButton.NoButton)
        self.set_font_size(14)
        self.text_item.document().documentLayout().documentSizeChanged.connect(self._grow)
        self._layout_text()

    @property
    def is_editing(self) -> bool:
        return self.text_item.textInteractionFlags() != Qt.TextInteractionFlag.NoTextInteraction

    def set_font_size(self, size: float) -> None:
        font = QFont("Arial")
        font.setPointSizeF(size)
        self.text_item.setFont(font)

    def state(self) -> Dict[str, Any]:
        state = {
            **self._base_state(), "color": self.color.name(),
            "size": self.text_item.font().pointSizeF(), "html": self.text_item.toHtml(),
        }
        if self.is_note:
            state["fill"] = self.fill.name()
        return state

    def load(self, state: Dict[str, Any]) -> None:
        self._load_base(state)
        self.fill = QColor(state.get("fill", "#fff2a8"))
        self.set_color(QColor(state.get("color", "#1e1e1e")))
        self.set_font_size(state.get("size", 14))
        if self.text_item.toHtml() != state.get("html", ""):
            self.text_item.setHtml(state.get("html", ""))
        self._layout_text()

    def set_color(self, color: QColor) -> None:
        self.color = color
        self.text_item.setDefaultTextColor(color)
        self.update()

    def set_fill(self, color: QColor) -> None:
        color.setAlpha(255)
        self.fill = color
        self.set_color(contrast_color(color))

    def set_rect(self, rect: QRectF) -> None:
        super().set_rect(rect)
        self._layout_text()

    def _layout_text(self) -> None:
        pad = 6 if self.is_note else 0
        self.text_item.setPos(pad, pad)
        self.text_item.setTextWidth(max(20.0, self._size.width() - 2 * pad))
        self._grow()

    def _grow(self, *_args) -> None:
        """Text never overflows: the card grows with it."""
        needed = self.text_item.boundingRect().height() + (12 if self.is_note else 0)
        height = max(self._size.height(), needed) if self.is_note else max(24.0, needed)
        if abs(height - self._size.height()) > 0.5:
            self.prepareGeometryChange()
            self._size.setHeight(height)

    def plain_text(self) -> str:
        return self.text_item.toPlainText()

    def paint(self, painter: QPainter, option, widget=None) -> None:
        if self.is_note:
            self._paint_shadow(painter)
            painter.setPen(QPen(self.fill.darker(115), 1))
            painter.setBrush(self.fill)
            painter.drawRect(QRectF(QPointF(0, 0), self._size))
        self._paint_source(painter)


class ImageCard(Card):
    """A picture."""

    kind = "image"
    keep_aspect = True

    def __init__(self, services: Dict[str, Any], uid: Optional[str] = None):
        super().__init__(uid)
        self._services = services
        self.asset = ""
        self._pixmap = QPixmap()
        self._scaled: Optional[QPixmap] = None

    def state(self) -> Dict[str, Any]:
        return {**self._base_state(), "asset": self.asset}

    def load(self, state: Dict[str, Any]) -> None:
        self._load_base(state)
        if state["asset"] != self.asset:
            self.asset = state["asset"]
            self._pixmap = QPixmap.fromImage(self._services["boards"].load_image(self.asset))
            self._scaled = None
        self.update()

    def paint(self, painter: QPainter, option, widget=None) -> None:
        area = QRectF(QPointF(0, 0), self._size)
        if self._pixmap.isNull():
            self._paint_message(painter, area, "This picture is missing.")
            return
        # A pre-scaled copy avoids shimmering and is much faster for photos
        wanted = min(self._pixmap.width(), max(1, int(self._pixels(painter, self._size.width()))))
        if wanted >= self._pixmap.width() * 0.75:
            source = self._pixmap
        else:
            if self._scaled is None or not wanted <= self._scaled.width() <= wanted * 2.2:
                self._scaled = self._pixmap.scaledToWidth(
                    max(1, int(wanted * 1.4)), Qt.TransformationMode.SmoothTransformation
                )
            source = self._scaled
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        painter.drawPixmap(area, source, QRectF(source.rect()))
        self._paint_source(painter)


class DocumentCard(Card):
    """Preview of a note, code file or another whiteboard; opens on double-click."""

    kind = "document"
    PREVIEW_BYTES = 60_000

    def __init__(self, services: Dict[str, Any], uid: Optional[str] = None):
        super().__init__(uid)
        self._services = services
        self.path = Path()
        self.document_id: Optional[int] = None
        self._preview: Optional[QTextDocument] = None
        self._modified = -1.0

    def state(self) -> Dict[str, Any]:
        return {**self._base_state(), "path": str(self.path), "doc": self.document_id}

    def load(self, state: Dict[str, Any]) -> None:
        self._load_base(state)
        self.document_id = state.get("doc")
        self.path = self._services["library"].resolve(state["path"], self.document_id)
        self.refresh()

    def refresh(self) -> None:
        """Reload the preview."""
        self._preview = None
        self.update()

    def refresh_if_changed(self) -> None:
        if self._preview is not None and self._modified != self._file_time():
            self.refresh()

    def _file_time(self) -> float:
        try:
            return self.path.stat().st_mtime
        except OSError:
            return 0.0

    def _build_preview(self) -> None:
        document = QTextDocument()
        document.setDocumentMargin(10)
        font = QFont("Arial")
        font.setPixelSize(13)
        self._modified = self._file_time()
        kind = kind_of(self.path)
        try:
            if kind == BOARD:
                items = self._services["boards"].load(self.path).get("items", [])
                document.setPlainText(f"Whiteboard with {len(items)} items")
            else:
                from ui.writer_widget import read_document

                if kind == CODE or not kind:
                    font = QFont("Consolas")
                    font.setStyleHint(QFont.StyleHint.Monospace)
                    font.setPixelSize(12)
                    with open(self.path, encoding="utf-8", errors="replace") as handle:
                        document.setPlainText(handle.read(self.PREVIEW_BYTES))
                else:
                    read_document(self.path, document)
        except Exception as error:
            document.setPlainText(f"{self.path.name} cannot be shown.\n{error}")
        document.setDefaultFont(font)
        document.setTextWidth(self._size.width())
        self._preview = document

    def set_rect(self, rect: QRectF) -> None:
        super().set_rect(rect)
        if self._preview is not None:
            self._preview.setTextWidth(self._size.width())

    def paint(self, painter: QPainter, option, widget=None) -> None:
        self._paint_shadow(painter)
        self._paint_header(painter, self.path.name)
        area = QRectF(0, HEADER, self._size.width(), max(1.0, self._size.height() - HEADER))
        painter.fillRect(area, QColor(255, 255, 255))
        if self._pixels(painter, 13) < 3:
            return
        if self._preview is None:
            self._build_preview()
        painter.save()
        painter.setClipRect(area, Qt.ClipOperation.IntersectClip)
        painter.translate(0, HEADER)
        context = QAbstractTextDocumentLayout.PaintContext()
        context.clip = QRectF(0, 0, area.width(), area.height())
        context.palette.setColor(QPalette.ColorRole.Text, QColor("#1e1e1e"))
        self._preview.documentLayout().draw(painter, context)
        painter.restore()


class FrameCard(Card):
    """A titled area; moving it moves everything inside."""

    kind = "frame"

    def __init__(self, uid: Optional[str] = None):
        super().__init__(uid)
        self.title = "Frame"

    def state(self) -> Dict[str, Any]:
        return {**self._base_state(), "title": self.title}

    def load(self, state: Dict[str, Any]) -> None:
        self._load_base(state)
        self.title = state.get("title", "Frame")
        self.update()

    def shape(self) -> QPainterPath:
        """Only title and border can be grabbed, so the inside stays free."""
        path = QPainterPath()
        path.addRect(QRectF(0, 0, self._size.width(), HEADER))
        outer = QPainterPath()
        outer.addRect(QRectF(QPointF(0, 0), self._size))
        inner = QPainterPath()
        inner.addRect(QRectF(6, HEADER, self._size.width() - 12, self._size.height() - HEADER - 6))
        return path.united(outer.subtracted(inner))

    def paint(self, painter: QPainter, option, widget=None) -> None:
        area = QRectF(QPointF(0, 0), self._size)
        painter.setPen(QPen(QColor(120, 120, 120), 1.5))
        painter.setBrush(QColor(128, 128, 128, 28))
        painter.drawRect(area)
        self._paint_header(painter, self.title)


class InkGraphicsItem(BoardItem, QGraphicsPathItem):
    """A stroke or shape. Painted by Qt itself, so thousands of them stay fast."""

    kind = "ink"

    def __init__(self, ink: Optional[InkItem] = None, uid: Optional[str] = None):
        super().__init__()
        self._init_item(uid)
        self._encoded: Optional[Tuple[tuple, str]] = None
        self.ink = ink
        if ink is not None:
            self.set_ink(ink)

    def set_ink(self, ink: InkItem) -> None:
        self.ink = ink
        self.setPos(0, 0)
        self.setPath(ink.path())
        self.setPen(ink.pen())
        filled = ink.kind in ("rectangle", "ellipse") and QColor(ink.fill).alpha() > 0
        self.setBrush(QBrush(QColor(ink.fill)) if filled else QBrush(Qt.BrushStyle.NoBrush))

    def settle(self) -> None:
        """Turn a moved position into moved points."""
        if not self.pos().isNull():
            self.set_ink(self.ink.translated(self.x(), self.y()))

    def state(self) -> Dict[str, Any]:
        self.settle()
        return {
            "type": self.kind, "uid": self.uid, "z": self.zValue(), "ink": self.ink.to_dict(), **self._marks(),
        }

    def to_json(self) -> str:
        """Strokes rarely change once drawn, so their encoding is kept."""
        self.settle()
        key = (self.ink, self.zValue(), self.locked, self.group)
        if self._encoded is None or self._encoded[0] != key:
            self._encoded = (key, super().to_json())
        return self._encoded[1]

    def load(self, state: Dict[str, Any]) -> None:
        self.set_ink(InkItem.from_dict(state["ink"]))
        self._load_marks(state)
        self.setZValue(state.get("z", 0))

    def rect(self) -> QRectF:
        return self.ink.rect().translated(self.pos())

    def set_rect(self, rect: QRectF) -> None:
        self.set_ink(self.ink.with_rect(rect))

    def handles(self) -> Dict[str, QPointF]:
        return {name: point + self.pos() for name, point in self.ink.handles().items()}

    def drag_handle(self, name: str, pos: QPointF, original: QRectF, free: bool = False) -> None:
        if name in ("start", "end"):
            self.set_ink(self.ink.with_handle(name, pos))
        else:
            super().drag_handle(name, pos, original, free)

    def paint(self, painter: QPainter, option, widget=None) -> None:
        # No dashed selection box around every stroke: the board draws its own
        painter.setPen(self.pen())
        painter.setBrush(self.brush())
        painter.drawPath(self.path())


class ConnectorItem(BoardItem, QGraphicsPathItem):
    """An arrow that stays attached to two items while they move."""

    kind = "connector"
    resizable = False

    def __init__(self, uid: Optional[str] = None):
        super().__init__()
        self._init_item(uid)
        self.source: str = ""
        self.target: str = ""
        self.color = QColor("#4aa3ff")
        self.width = 2.0

    def state(self) -> Dict[str, Any]:
        return {
            "type": self.kind, "uid": self.uid, "z": self.zValue(), "from": self.source, "to": self.target,
            "color": self.color.name(), "width": self.width,
        }

    def load(self, state: Dict[str, Any]) -> None:
        self.source, self.target = state["from"], state["to"]
        self.color = QColor(state.get("color", "#4aa3ff"))
        self.width = state.get("width", 2.0)
        self.setZValue(state.get("z", 0))

    def rect(self) -> QRectF:
        return self.path().boundingRect()

    def set_rect(self, rect: QRectF) -> None:
        pass

    def route(self, source: QRectF, target: QRectF) -> None:
        """Connect the borders of two rectangles, center to center."""
        a, b = source.center(), target.center()
        start, end = border_point(source, b), border_point(target, a)
        arrow = InkItem("arrow", [(start.x(), start.y()), (end.x(), end.y())], width=self.width)
        self.setPath(arrow.path())
        self.setPen(QPen(self.color, self.width, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
        self.setBrush(QBrush(Qt.BrushStyle.NoBrush))

    def paint(self, painter: QPainter, option, widget=None) -> None:
        painter.setPen(self.pen())
        painter.drawPath(self.path())


def border_point(rect: QRectF, towards: QPointF) -> QPointF:
    """Where the line from the center of rect towards a point leaves rect."""
    center = rect.center()
    dx, dy = towards.x() - center.x(), towards.y() - center.y()
    if abs(dx) < 1e-6 and abs(dy) < 1e-6:
        return center
    half_width, half_height = rect.width() / 2 + 3, rect.height() / 2 + 3
    factor = min(
        half_width / abs(dx) if abs(dx) > 1e-6 else float("inf"),
        half_height / abs(dy) if abs(dy) > 1e-6 else float("inf"),
    )
    return center + QPointF(dx, dy) * min(1.0, factor)


def create_item(state: Dict[str, Any], services: Dict[str, Any]) -> Optional[QGraphicsItem]:
    """Build an item from its saved state. Unknown types are skipped."""
    uid = state.get("uid")
    kind = state.get("type")
    item: Any = None
    if kind == "pdf":
        item = PdfCard(services, uid)
    elif kind in ("note", "text"):
        item = TextCard(uid, is_note=kind == "note")
    elif kind == "image":
        item = ImageCard(services, uid)
    elif kind == "document":
        item = DocumentCard(services, uid)
    elif kind == "frame":
        item = FrameCard(uid)
    elif kind == "ink":
        item = InkGraphicsItem(uid=uid)
    elif kind == "connector":
        item = ConnectorItem(uid)
    if item is not None:
        item.load(state)
    return item


def united_rect(items: List[Any]) -> QRectF:
    result = QRectF()
    for item in items:
        result = result.united(item.rect())
    return result
