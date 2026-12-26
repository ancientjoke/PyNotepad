"""
Ink model

One small, zoom-independent drawing model shared by the PDF viewer, the
whiteboard and the PDF exporter. Coordinates are page points (PDF) or scene
units (board), never screen pixels, so drawings stay put when zooming.

Items are treated as immutable once they are part of a document: every change
produces a new item. That keeps undo cheap (lists of references) and lets each
item cache its painter path.
"""

from __future__ import annotations
import math
import uuid
from typing import Dict, Iterable, List, Optional, Tuple

from PyQt6.QtCore import QBuffer, QIODevice, QMarginsF, QPointF, QRectF, QSizeF, Qt
from PyQt6.QtGui import (
    QAbstractTextDocumentLayout,
    QBrush,
    QColor,
    QFont,
    QPageSize,
    QPainter,
    QPainterPath,
    QPalette,
    QPdfWriter,
    QPen,
    QTextDocument,
)

Pt = Tuple[float, float]

PATH_KINDS = ("pen", "highlighter")
BOX_KINDS = ("rectangle", "ellipse")
LINE_KINDS = ("line", "arrow")
TEXT_KINDS = ("text", "note")
INK_MIME = "application/x-notepadppp-ink"

NOTE_PAD = 8.0
COLLAPSED_SIZE = 20.0


def color_str(color: QColor) -> str:
    return color.name(QColor.NameFormat.HexArgb)


def contrast_color(background: QColor) -> QColor:
    """Readable text colour for a given background."""
    luminance = 0.299 * background.red() + 0.587 * background.green() + 0.114 * background.blue()
    return QColor("#1e1e1e") if luminance > 140 else QColor("#f0f0f0")


def _segment_distance(p: Pt, a: Pt, b: Pt) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    length_sq = dx * dx + dy * dy
    if length_sq == 0:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length_sq))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


class InkItem:
    """A single drawing: stroke, shape, text box, sticky note or text markup."""

    __slots__ = (
        "uid", "kind", "points", "color", "fill", "width", "text",
        "font_size", "style", "rects", "_path", "_bounds", "_doc",
    )

    def __init__(
        self,
        kind: str,
        points: Iterable[Pt] = (),
        color: str = "#ffff0000",
        fill: str = "#00000000",
        width: float = 2.0,
        text: str = "",
        font_size: float = 14.0,
        style: str = "",
        rects: Iterable[Tuple[float, float, float, float]] = (),
        uid: Optional[str] = None,
    ):
        self.uid = uid or uuid.uuid4().hex
        self.kind = kind
        self.points: List[Pt] = [(float(x), float(y)) for x, y in points]
        self.color = color
        self.fill = fill
        self.width = float(width)
        self.text = text
        self.font_size = float(font_size)
        self.style = style
        self.rects = [tuple(float(v) for v in r) for r in rects]
        self._path: Optional[QPainterPath] = None
        self._bounds: Optional[QRectF] = None
        self._doc: Optional[QTextDocument] = None

    # ------------------------------------------------------------------
    # Serialization
    # ------------------------------------------------------------------

    def to_dict(self) -> Dict:
        data: Dict = {"uid": self.uid, "kind": self.kind, "color": self.color, "width": self.width}
        if self.points:
            data["points"] = [[round(x, 2), round(y, 2)] for x, y in self.points]
        if self.kind in BOX_KINDS or self.kind == "note":
            data["fill"] = self.fill
        if self.kind in TEXT_KINDS:
            data["font_size"] = self.font_size
        if self.text:
            data["text"] = self.text
        if self.style:
            data["style"] = self.style
        if self.rects:
            data["rects"] = [[round(v, 2) for v in r] for r in self.rects]
        return data

    @classmethod
    def from_dict(cls, data: Dict, new_uid: bool = False) -> InkItem:
        return cls(
            kind=data["kind"],
            points=data.get("points", ()),
            color=data.get("color", "#ffff0000"),
            fill=data.get("fill", "#00000000"),
            width=data.get("width", 2.0),
            text=data.get("text", ""),
            font_size=data.get("font_size", 14.0),
            style=data.get("style", ""),
            rects=data.get("rects", ()),
            uid=None if new_uid else data.get("uid"),
        )

    def replace(self, **changes) -> InkItem:
        """Copy with changes; keeps the uid so it is still the same drawing."""
        values = {
            "points": self.points, "color": self.color, "fill": self.fill,
            "width": self.width, "text": self.text, "font_size": self.font_size,
            "style": self.style, "rects": self.rects, "uid": self.uid,
        }
        values.update(changes)
        return InkItem(self.kind, **values)

    # ------------------------------------------------------------------
    # Geometry
    # ------------------------------------------------------------------

    @property
    def collapsed(self) -> bool:
        return self.kind == "note" and self.style == "collapsed"

    def rect(self) -> QRectF:
        """Geometric rectangle, without the pen width."""
        if self.rects:
            rect = QRectF()
            for x, y, w, h in self.rects:
                rect = rect.united(QRectF(x, y, w, h))
            return rect
        if not self.points:
            return QRectF()
        if self.collapsed:
            return QRectF(self.points[0][0], self.points[0][1], COLLAPSED_SIZE, COLLAPSED_SIZE)
        xs = [p[0] for p in self.points]
        ys = [p[1] for p in self.points]
        return QRectF(min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))

    def bounds(self) -> QRectF:
        """Rectangle that covers everything the item paints."""
        if self._bounds is None:
            margin = self.width / 2 + 1
            if self.kind == "arrow":
                margin += self._arrow_length()
            elif self.kind in TEXT_KINDS or self.kind == "markup":
                margin = 2
            self._bounds = self.rect().adjusted(-margin, -margin, margin, margin)
        return self._bounds

    def _arrow_length(self) -> float:
        (x1, y1), (x2, y2) = self.points[0], self.points[-1]
        return min(max(12.0, self.width * 4), max(4.0, math.hypot(x2 - x1, y2 - y1) * 0.6))

    def path(self) -> QPainterPath:
        """Cached painter path for strokes, lines and shapes."""
        if self._path is not None:
            return self._path
        path = QPainterPath()
        pts = self.points
        if self.kind in PATH_KINDS and pts:
            path.moveTo(*pts[0])
            if len(pts) == 1:
                path.lineTo(pts[0][0] + 0.01, pts[0][1])
            elif len(pts) == 2:
                path.lineTo(*pts[1])
            else:
                # Quadratic curves through segment midpoints give smooth handwriting
                for i in range(1, len(pts) - 1):
                    cx, cy = pts[i]
                    path.quadTo(cx, cy, (cx + pts[i + 1][0]) / 2, (cy + pts[i + 1][1]) / 2)
                path.lineTo(*pts[-1])
        elif self.kind == "rectangle":
            path.addRect(self.rect())
        elif self.kind == "ellipse":
            path.addEllipse(self.rect())
        elif self.kind in LINE_KINDS and len(pts) >= 2:
            (x1, y1), (x2, y2) = pts[0], pts[-1]
            path.moveTo(x1, y1)
            path.lineTo(x2, y2)
            if self.kind == "arrow":
                angle = math.atan2(y2 - y1, x2 - x1)
                length = self._arrow_length()
                for side in (-math.pi / 6, math.pi / 6):
                    path.moveTo(x2, y2)
                    path.lineTo(x2 - length * math.cos(angle + side), y2 - length * math.sin(angle + side))
        self._path = path
        return path

    def pen(self) -> QPen:
        cap = Qt.PenCapStyle.FlatCap if self.kind == "highlighter" else Qt.PenCapStyle.RoundCap
        return QPen(QColor(self.color), self.width, Qt.PenStyle.SolidLine, cap, Qt.PenJoinStyle.RoundJoin)

    def hit(self, pos: QPointF, radius: float = 4.0) -> bool:
        """True if pos touches the visible part of the item."""
        if not self.bounds().adjusted(-radius, -radius, radius, radius).contains(pos):
            return False
        p = (pos.x(), pos.y())
        reach = radius + self.width / 2
        if self.kind in PATH_KINDS or self.kind in LINE_KINDS:
            pts = self.points
            if len(pts) == 1:
                return math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) <= reach
            return any(_segment_distance(p, pts[i - 1], pts[i]) <= reach for i in range(1, len(pts)))
        if self.kind == "markup":
            return any(QRectF(*r).adjusted(-radius, -radius, radius, radius).contains(pos) for r in self.rects)
        rect = self.rect()
        if self.kind in TEXT_KINDS:
            return rect.adjusted(-radius, -radius, radius, radius).contains(pos)
        filled = QColor(self.fill).alpha() > 0
        if self.kind == "rectangle":
            outer = rect.adjusted(-reach, -reach, reach, reach).contains(pos)
            inner = rect.adjusted(reach, reach, -reach, -reach)
            return outer and (filled or not (inner.isValid() and inner.contains(pos)))
        # Ellipse: compare the normalised radius with 1
        rx, ry = max(rect.width() / 2, 0.1), max(rect.height() / 2, 0.1)
        dx, dy = pos.x() - rect.center().x(), pos.y() - rect.center().y()
        outer = (dx / (rx + reach)) ** 2 + (dy / (ry + reach)) ** 2 <= 1
        if filled or rx <= reach or ry <= reach:
            return outer
        return outer and (dx / (rx - reach)) ** 2 + (dy / (ry - reach)) ** 2 >= 1

    def translated(self, dx: float, dy: float) -> InkItem:
        return self.replace(
            points=[(x + dx, y + dy) for x, y in self.points],
            rects=[(x + dx, y + dy, w, h) for x, y, w, h in self.rects],
        )

    def handles(self) -> Dict[str, QPointF]:
        """Resize handles: endpoints for lines, corners for everything else."""
        if self.kind in LINE_KINDS and len(self.points) >= 2:
            return {"start": QPointF(*self.points[0]), "end": QPointF(*self.points[-1])}
        if self.kind == "markup" or self.collapsed:
            return {}
        r = self.rect()
        return {"tl": r.topLeft(), "tr": r.topRight(), "bl": r.bottomLeft(), "br": r.bottomRight()}

    def with_handle(self, name: str, pos: QPointF) -> InkItem:
        """Return the item after dragging one handle to pos."""
        if name == "start":
            return self.replace(points=[(pos.x(), pos.y()), self.points[-1]])
        if name == "end":
            return self.replace(points=[self.points[0], (pos.x(), pos.y())])
        old = self.rect()
        left, top, right, bottom = old.left(), old.top(), old.right(), old.bottom()
        minimum = 24.0 if self.kind in TEXT_KINDS else 4.0
        if name in ("tl", "bl"):
            left = min(pos.x(), right - minimum)
        else:
            right = max(pos.x(), left + minimum)
        if name in ("tl", "tr"):
            top = min(pos.y(), bottom - minimum)
        else:
            bottom = max(pos.y(), top + minimum)
        return self.with_rect(QRectF(left, top, right - left, bottom - top))

    def with_rect(self, new: QRectF) -> InkItem:
        if self.kind in TEXT_KINDS or self.kind in BOX_KINDS:
            item = self.replace(points=[(new.left(), new.top()), (new.right(), new.bottom())])
            return item.fitted() if self.kind in TEXT_KINDS else item
        old = self.rect()
        sx = new.width() / old.width() if old.width() > 0.01 else 1.0
        sy = new.height() / old.height() if old.height() > 0.01 else 1.0
        return self.replace(points=[
            (new.left() + (x - old.left()) * sx, new.top() + (y - old.top()) * sy)
            for x, y in self.points
        ])

    # ------------------------------------------------------------------
    # Text
    # ------------------------------------------------------------------

    def text_color(self) -> QColor:
        return contrast_color(QColor(self.fill)) if self.kind == "note" else QColor(self.color)

    def _text_document(self) -> QTextDocument:
        if self._doc is None:
            doc = QTextDocument()
            doc.setDocumentMargin(0)
            doc.setUseDesignMetrics(True)
            font = QFont("Arial")
            font.setPixelSize(max(1, round(self.font_size)))
            font.setHintingPreference(QFont.HintingPreference.PreferNoHinting)
            doc.setDefaultFont(font)
            doc.setPlainText(self.text)
            pad = NOTE_PAD * 2 if self.kind == "note" else 0
            doc.setTextWidth(max(10.0, self.rect().width() - pad))
            self._doc = doc
        return self._doc

    def fitted(self) -> InkItem:
        """Grow (or for plain text, set) the height so all text is visible."""
        if self.kind not in TEXT_KINDS or self.collapsed or len(self.points) < 2:
            return self
        rect = self.rect()
        needed = self._text_document().size().height()
        if self.kind == "note":
            height = max(rect.height(), needed + NOTE_PAD * 2)
        else:
            height = max(needed, self.font_size)
        if abs(height - rect.height()) < 0.5:
            return self
        return self.replace(points=[(rect.left(), rect.top()), (rect.right(), rect.top() + height)])

    # ------------------------------------------------------------------
    # Painting
    # ------------------------------------------------------------------

    def paint(self, painter: QPainter, multiply: bool = False) -> None:
        """
        Paint the item. `multiply` makes highlighters behave like real markers
        on white paper; it needs a raster target, so exports pass False.
        """
        painter.save()
        if self.kind == "highlighter" or self.kind == "markup":
            if multiply:
                painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_Multiply)
        if self.kind == "markup":
            self._paint_markup(painter)
        elif self.kind in TEXT_KINDS:
            self._paint_text(painter)
        else:
            painter.setPen(self.pen())
            painter.setBrush(QBrush(QColor(self.fill)) if self.kind in BOX_KINDS else Qt.BrushStyle.NoBrush)
            painter.drawPath(self.path())
        painter.restore()

    def _paint_markup(self, painter: QPainter) -> None:
        color = QColor(self.color)
        for x, y, w, h in self.rects:
            if self.style in ("underline", "strikeout"):
                line_y = y + h * (0.92 if self.style == "underline" else 0.55)
                painter.setPen(QPen(color, max(1.0, h * 0.07)))
                painter.drawLine(QPointF(x, line_y), QPointF(x + w, line_y))
            else:
                painter.fillRect(QRectF(x, y, w, h), color)

    def _paint_text(self, painter: QPainter) -> None:
        rect = self.rect()
        if self.kind == "note":
            fill = QColor(self.fill)
            painter.setPen(QPen(fill.darker(130), 1))
            painter.setBrush(fill)
            painter.drawRoundedRect(rect, 3, 3)
            if self.collapsed:
                painter.setPen(QPen(self.text_color(), 1.4))
                for fraction in (0.3, 0.5, 0.7):
                    y = rect.top() + rect.height() * fraction
                    painter.drawLine(QPointF(rect.left() + 5, y), QPointF(rect.right() - 5, y))
                return
            painter.translate(rect.left() + NOTE_PAD, rect.top() + NOTE_PAD)
        else:
            painter.translate(rect.topLeft())
        context = QAbstractTextDocumentLayout.PaintContext()
        context.palette.setColor(QPalette.ColorRole.Text, self.text_color())
        self._text_document().documentLayout().draw(painter, context)

    def for_dark_paper(self) -> InkItem:
        """How the item will look on a dark page (see page_image.darkened)."""
        def turned(name: str) -> str:
            color = QColor(name)
            shift = 255 - max(color.red(), color.green(), color.blue()) - min(color.red(), color.green(), color.blue())
            return color_str(QColor(color.red() + shift, color.green() + shift, color.blue() + shift, color.alpha()))

        return self.replace(color=turned(self.color), fill=turned(self.fill))

    # ------------------------------------------------------------------
    # Erasing
    # ------------------------------------------------------------------

    def erased(self, pos: QPointF, radius: float) -> Optional[List[InkItem]]:
        """
        Rub out the part of a freehand stroke under the eraser.

        Returns None when nothing was touched, otherwise the remaining pieces
        (possibly an empty list).
        """
        if self.kind not in PATH_KINDS:
            return [] if self.hit(pos, radius) else None
        if not self.hit(pos, radius):
            return None
        reach = radius + self.width / 2
        px, py = pos.x(), pos.y()
        # Subdivide long segments, so that cuts are accurate on sparse strokes
        step = max(1.0, reach / 3)
        dense: List[Pt] = [self.points[0]]
        for a, b in zip(self.points, self.points[1:]):
            count = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / step))
            dense.extend(
                (a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count)
                for i in range(1, count + 1)
            )
        pieces: List[List[Pt]] = [[]]
        for point in dense:
            if math.hypot(point[0] - px, point[1] - py) > reach:
                pieces[-1].append(point)
            elif pieces[-1]:
                pieces.append([])
        return [self.replace(points=piece, uid=None) for piece in pieces if len(piece) >= 2]


def simplify_points(points: List[Pt], tolerance: float) -> List[Pt]:
    """Drop points closer than tolerance to the previous one (keeps both ends)."""
    if len(points) < 3:
        return list(points)
    result = [points[0]]
    for point in points[1:-1]:
        if math.hypot(point[0] - result[-1][0], point[1] - result[-1][1]) >= tolerance:
            result.append(point)
    result.append(points[-1])
    return result


def constrain_end(kind: str, start: QPointF, end: QPointF) -> QPointF:
    """Shift-drag: squares and circles for boxes, 45 degree steps for lines."""
    dx, dy = end.x() - start.x(), end.y() - start.y()
    if kind in BOX_KINDS:
        side = max(abs(dx), abs(dy))
        return QPointF(start.x() + math.copysign(side, dx), start.y() + math.copysign(side, dy))
    angle = round(math.atan2(dy, dx) / (math.pi / 4)) * (math.pi / 4)
    length = math.hypot(dx, dy)
    return QPointF(start.x() + length * math.cos(angle), start.y() + length * math.sin(angle))


def erase_items(items: List[InkItem], pos: QPointF, radius: float, partial: bool) -> Optional[List[InkItem]]:
    """Apply the eraser to a list of items. Returns None if nothing changed."""
    result: List[InkItem] = []
    changed = False
    for item in items:
        if partial:
            pieces = item.erased(pos, radius)
            if pieces is None:
                result.append(item)
            else:
                changed = True
                result.extend(pieces)
        elif item.hit(pos, radius):
            changed = True
        else:
            result.append(item)
    return result if changed else None


def ink_to_pdf(size: QSizeF, items: Iterable[InkItem]) -> bytes:
    """Render items as a one page vector PDF of the given size in points."""
    buffer = QBuffer()
    buffer.open(QIODevice.OpenModeFlag.WriteOnly)
    writer = QPdfWriter(buffer)
    writer.setResolution(720)
    writer.setPageSize(QPageSize(size, QPageSize.Unit.Point, "page", QPageSize.SizeMatchPolicy.ExactMatch))
    writer.setPageMargins(QMarginsF(0, 0, 0, 0))
    painter = QPainter(writer)
    painter.scale(10, 10)
    for item in items:
        if item.kind == "highlighter" or (item.kind == "markup" and not item.style.startswith(("under", "strike"))):
            # No multiply blending in Qt's PDF engine: use transparency instead
            color = QColor(item.color)
            color.setAlpha(min(color.alpha(), 110))
            item = item.replace(color=color_str(color))
        item.paint(painter)
    painter.end()
    return bytes(buffer.data())
