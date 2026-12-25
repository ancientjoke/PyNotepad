"""
Annotation Store

Persists the drawings of a PDF in the application database. Only items that
changed since the last save are written, so autosave stays fast on documents
with thousands of strokes.
"""

from __future__ import annotations
from typing import Dict, Iterable, List

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from core.ink import InkItem
from database.schema import AnnotationRecord

PageItems = Dict[int, List[InkItem]]


class AnnotationStore:
    """Loads and saves InkItems for documents."""

    def __init__(self, session: Session):
        self._session = session

    def load(self, document_id: int) -> PageItems:
        rows = self._session.execute(
            select(AnnotationRecord.page_number, AnnotationRecord.content_data)
            .where(
                AnnotationRecord.document_id == document_id,
                AnnotationRecord.is_deleted.is_(False),
            )
            .order_by(AnnotationRecord.page_number, AnnotationRecord.z_index)
        )
        pages: PageItems = {}
        for page, data in rows:
            if isinstance(data, dict) and "kind" in data:
                pages.setdefault(page, []).append(InkItem.from_dict(data))
        return pages

    def save_pages(self, document_id: int, pages: PageItems, saved: PageItems) -> None:
        """
        Bring the database in line with `pages`.

        `saved` holds what is currently stored for those pages. Items are
        immutable, so an identity comparison is enough to find changes.
        """
        removed: List[str] = []
        rows: List[dict] = []
        for page, items in pages.items():
            before = {item.uid: (index, item) for index, item in enumerate(saved.get(page, []))}
            now = set()
            for index, item in enumerate(items):
                now.add(item.uid)
                if item.uid in before:
                    if before[item.uid] == (index, item):
                        continue
                    removed.append(item.uid)
                rows.append(self._row(document_id, page, index, item))
            removed.extend(uid for uid in before if uid not in now)
        try:
            for start in range(0, len(removed), 500):
                self._session.execute(
                    delete(AnnotationRecord)
                    .where(AnnotationRecord.annotation_uuid.in_(removed[start:start + 500]))
                    .execution_options(synchronize_session=False)
                )
            if rows:
                self._session.execute(insert(AnnotationRecord), rows)
            self._session.commit()
        except Exception:
            self._session.rollback()
            raise

    def replace_all(self, document_id: int, pages: PageItems) -> None:
        """Rewrite every annotation, used after pages were inserted or deleted."""
        try:
            self._session.execute(
                delete(AnnotationRecord)
                .where(AnnotationRecord.document_id == document_id)
                .execution_options(synchronize_session=False)
            )
            rows = [
                self._row(document_id, page, index, item)
                for page, items in pages.items()
                for index, item in enumerate(items)
            ]
            if rows:
                self._session.execute(insert(AnnotationRecord), rows)
            self._session.commit()
        except Exception:
            self._session.rollback()
            raise

    def copy(self, source_id: int, target_id: int) -> None:
        """Give a copied PDF its own copy of the annotations."""
        pages = {
            page: [InkItem.from_dict(item.to_dict(), new_uid=True) for item in items]
            for page, items in self.load(source_id).items()
        }
        self.replace_all(target_id, pages)

    @staticmethod
    def _row(document_id: int, page: int, index: int, item: InkItem) -> dict:
        rect = item.rect()
        return {
            "document_id": document_id,
            "annotation_uuid": item.uid,
            "annotation_type": item.kind,
            "page_number": page,
            "position_x": rect.x(),
            "position_y": rect.y(),
            "width": rect.width(),
            "height": rect.height(),
            "z_index": index,
            "content_data": item.to_dict(),
        }


def all_items(pages: PageItems) -> Iterable[InkItem]:
    for items in pages.values():
        yield from items
