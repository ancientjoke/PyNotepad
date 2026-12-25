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
from PyQt6.QtGui import QPainter, QPixmap

from core.ink import InkItem
from core.pdf_session import PdfSession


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

    @property
    def cost(self) -> int:
        size = self._paper.width() * self._paper.height() * 4
        return size * (2 if self._composed is not None else 1)

    def pixmap(self, show_ink: bool = True, skip: Tuple[str, ...] = ()) -> QPixmap:
        """The page with its current drawings, except those with a uid in `skip`."""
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
