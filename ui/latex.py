"""LaTeX rendering through matplotlib (optional dependency)."""

from __future__ import annotations
import re
from io import BytesIO
from typing import List, Tuple

from PyQt6.QtCore import QPointF, Qt
from PyQt6.QtGui import QColor, QImage, QPainter, QPainterPath, QPen

INSTALL_HINT = "Equations need matplotlib:\npip install matplotlib"
# matplotlib knows most of TeX math, but no matrices; those are assembled here
MATRIX = re.compile(r"\\begin\{([pbvBV]?)matrix\}(.*?)\\end\{\1matrix\}", re.DOTALL)


class LatexUnavailable(Exception):
    """matplotlib is not installed."""


def render_latex(latex: str, font_size: int = 14, dpi: int = 150, color: str = "black") -> QImage:
    """Render an equation to a transparent image. Raises ValueError on bad input."""
    latex = latex.strip().strip("$").strip()
    pieces: List[QImage] = []
    position = 0
    for match in MATRIX.finditer(latex):
        if latex[position:match.start()].strip():
            pieces.append(_render_math(latex[position:match.start()], font_size, dpi, color))
        pieces.append(_render_matrix(match.group(1), match.group(2), font_size, dpi, color))
        position = match.end()
    if latex[position:].strip() or not pieces:
        pieces.append(_render_math(latex[position:], font_size, dpi, color))
    return pieces[0] if len(pieces) == 1 else _join(pieces, round(font_size * dpi / 72 * 0.3))


def _render_math(latex: str, font_size: int, dpi: int, color: str) -> QImage:
    try:
        from matplotlib.backends.backend_agg import FigureCanvasAgg
        from matplotlib.figure import Figure
    except ImportError as error:
        raise LatexUnavailable(INSTALL_HINT) from error

    figure = Figure(figsize=(0.01, 0.01))
    FigureCanvasAgg(figure)
    figure.text(0, 0, f"${latex.strip()}$", fontsize=font_size, color=color)
    buffer = BytesIO()
    try:
        figure.savefig(buffer, format="png", dpi=dpi, bbox_inches="tight", pad_inches=0.03, transparent=True)
    except Exception as error:
        raise ValueError(str(error).strip().splitlines()[-1]) from error
    image = QImage()
    image.loadFromData(buffer.getvalue())
    return image


def _blank(width: int, height: int) -> Tuple[QImage, QPainter]:
    image = QImage(max(1, width), max(1, height), QImage.Format.Format_ARGB32_Premultiplied)
    image.fill(Qt.GlobalColor.transparent)
    painter = QPainter(image)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    return image, painter


def _join(pieces: List[QImage], gap: int) -> QImage:
    """Put pictures next to each other, centered vertically."""
    height = max(piece.height() for piece in pieces)
    image, painter = _blank(sum(p.width() for p in pieces) + gap * (len(pieces) - 1), height)
    x = 0
    for piece in pieces:
        painter.drawImage(x, (height - piece.height()) // 2, piece)
        x += piece.width() + gap
    painter.end()
    return image


def _render_matrix(kind: str, body: str, font_size: int, dpi: int, color: str) -> QImage:
    rows = [
        [_render_math(cell, font_size, dpi, color) if cell.strip() else None for cell in row.split("&")]
        for row in body.split("\\\\") if row.strip()
    ]
    if not rows:
        raise ValueError("The matrix is empty.")
    unit = font_size * dpi / 72
    gap_x, gap_y, side = round(unit * 0.9), round(unit * 0.45), round(unit * 0.55)
    columns = max(len(row) for row in rows)
    widths = [max((row[c].width() for row in rows if c < len(row) and row[c]), default=1) for c in range(columns)]
    heights = [max((cell.height() for cell in row if cell), default=round(unit)) for row in rows]
    width = sum(widths) + gap_x * (columns - 1) + 2 * side
    height = sum(heights) + gap_y * (len(rows) + 1)
    image, painter = _blank(width, height)
    y = gap_y
    for row, row_height in zip(rows, heights):
        x = side
        for cell, column_width in zip(row, widths):
            if cell is not None:
                painter.drawImage(x + (column_width - cell.width()) // 2, y + (row_height - cell.height()) // 2, cell)
            x += column_width + gap_x
        y += row_height + gap_y
    _draw_brackets(painter, kind, width, height, side, QColor(color), max(1.2, unit * 0.06))
    painter.end()
    return image


def _draw_brackets(painter: QPainter, kind: str, w: int, h: int, side: int, color: QColor, line: float) -> None:
    if not kind:
        return
    painter.setPen(QPen(color, line))
    painter.setBrush(Qt.BrushStyle.NoBrush)
    top, bottom, outer, inner = line, h - line, line, side * 0.6
    path = QPainterPath()
    if kind == "p":
        path.moveTo(inner, top)
        path.quadTo(QPointF(-inner * 0.3, h / 2), QPointF(inner, bottom))
    elif kind == "b":
        path.moveTo(inner, top)
        path.lineTo(outer, top)
        path.lineTo(outer, bottom)
        path.lineTo(inner, bottom)
    elif kind == "B":
        middle = h / 2
        path.moveTo(inner, top)
        path.quadTo(QPointF(inner * 0.5, top), QPointF(inner * 0.5, middle * 0.5))
        path.quadTo(QPointF(inner * 0.5, middle), QPointF(outer, middle))
        path.quadTo(QPointF(inner * 0.5, middle), QPointF(inner * 0.5, middle * 1.5))
        path.quadTo(QPointF(inner * 0.5, bottom), QPointF(inner, bottom))
    else:  # v and V: one or two straight lines
        for x in ((inner,) if kind == "v" else (inner, inner * 0.4)):
            path.moveTo(x, top)
            path.lineTo(x, bottom)
    painter.drawPath(path)
    painter.translate(w, 0)
    painter.scale(-1, 1)
    painter.drawPath(path)
