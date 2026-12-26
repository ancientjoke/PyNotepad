"""
Page Image

A page rendered at one scale, plus its drawings. The slow part (the PDF page
itself) is rendered once; after an edit only the drawings are painted again,
and a newly added stroke is painted on top without touching the rest.
"""

from __future__ import annotations
from collections import OrderedDict
from typing import Hashable, List, Optional, Tuple

from PyQt6.QtCore import QRectF
from PyQt6.QtGui import QImage, QPainter, QPixmap

from core.ink import InkItem
from core.pdf_session import PdfSession

DARK_PAPER = 32  # grey level of dark pages; pure black is too harsh


def darkened(pixmap: QPixmap) -> QPixmap:
    """
    Turn lightness around but keep colors: white paper becomes dark, black text
    light, and a red line stays red.
    """
    import numpy as np

    image = pixmap.toImage().convertToFormat(QImage.Format.Format_RGB32)
    memory = image.bits()
    memory.setsize(image.sizeInBytes())
    pixels = np.frombuffer(memory, np.uint8).reshape(image.height(), image.bytesPerLine() // 4, 4)
    colors = pixels[:, :, :3].astype(np.int16)
    highest = np.maximum(np.maximum(colors[:, :, 0], colors[:, :, 1]), colors[:, :, 2])
    lowest = np.minimum(np.minimum(colors[:, :, 0], colors[:, :, 1]), colors[:, :, 2])
    turned = (colors + (255 - highest - lowest)[:, :, None]).astype(np.uint16)
    pixels[:, :, :3] = DARK_PAPER + turned * (240 - DARK_PAPER) // 255
    result = QPixmap.fromImage(image)
    result.setDevicePixelRatio(pixmap.devicePixelRatio())
    return result


class PageImage:
    def __init__(
        self, session: PdfSession, page: int, scale: float, rotation: int = 0, clip: Optional[QRectF] = None
    ):
        self._session = session
        self.page = page
        self.scale = scale
        self.rotation = rotation
        self.clip = clip
        self._paper, self._x, self._y = session.render_paper(page, scale, rotation, clip)
        self._painted: List[InkItem] = []
        self._composed: Optional[QPixmap] = None
        self._dark: Optional[QPixmap] = None
        self._dark_items: Optional[List[InkItem]] = None

    @property
    def cost(self) -> int:
        size = self._paper.width() * self._paper.height() * 4
        return size * (1 + (self._composed is not None) + (self._dark is not None))

    def pixmap(self, show_ink: bool = True, skip: Tuple[str, ...] = (), dark: bool = False) -> QPixmap:
        """
        The page with its current drawings, except those with a uid in `skip`.
        `dark` turns it into light text on dark paper, without changing hues.
        """
        picture = self._compose(show_ink, skip)
        if not dark:
            self._dark = None
            return picture
        if self._dark is None or self._dark_items != self._painted:
            self._dark = darkened(picture)
            self._dark_items = list(self._painted)
        return self._dark

    def _compose(self, show_ink: bool, skip: Tuple[str, ...]) -> QPixmap:
        items = self._session.items(self.page) if show_ink else []
        if skip:
            items = [item for item in items if item.uid not in skip]
        if not items:
            self._composed, self._painted = None, []
            return self._paper
        done = len(self._painted)
        if self._composed is not None and items[:done] == self._painted:
            fresh = items[done:]
        else:
            self._composed = self._paper.copy()
            fresh = items
        if fresh:
            painter = QPainter(self._composed)
            painter.setRenderHint(QPainter.RenderHint.Antialiasing)
            painter.translate(-self._x, -self._y)
            painter.scale(self.scale, self.scale)
            painter.rotate(self.rotation)
            for item in fresh:
                if self.clip is None or item.bounds().intersects(self.clip):
                    item.paint(painter, multiply=True)
            painter.end()
        self._painted = list(items)
        return self._composed


class PageImageCache:
    """Least-recently-used cache of page images with a memory limit."""

    def __init__(self, max_bytes: int):
        self._max_bytes = max_bytes
        self._images: OrderedDict[Hashable, PageImage] = OrderedDict()

    def get(self, key: Hashable) -> Optional[PageImage]:
        image = self._images.get(key)
        if image is not None:
            self._images.move_to_end(key)
        return image

    def put(self, key: Hashable, image: PageImage) -> None:
        self._images[key] = image
        self._images.move_to_end(key)
        total = sum(entry.cost for entry in self._images.values())
        while total > self._max_bytes and len(self._images) > 1:
            _, dropped = self._images.popitem(last=False)
            total -= dropped.cost

    def keys(self) -> List[Hashable]:
        return list(self._images)

    def discard(self, key: Hashable) -> None:
        self._images.pop(key, None)

    def clear(self) -> None:
        self._images.clear()
