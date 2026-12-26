"""
PDF Session

A PdfSession is the single live copy of an open PDF: the MuPDF document, its
drawings and its undo history. Every view of the same file (a tab, a card on a
whiteboard, a second card on another board) shares one session, so an edit made
anywhere is visible everywhere at once and is saved automatically.
"""

from __future__ import annotations
import hashlib
import logging
import os
import sys
from collections import OrderedDict
from pathlib import Path
from typing import Callable, Dict, List, NamedTuple, Optional, Tuple

from PyQt6.QtCore import QObject, QRectF, QSizeF, QTimer, pyqtSignal
from PyQt6.QtGui import QImage, QPixmap, QUndoCommand, QUndoStack

from core.ink import InkItem, ink_to_pdf
from core.mupdf import fitz

logger = logging.getLogger(__name__)

# Windows locks open files. Reading them into memory keeps them free, so they can
# be renamed or moved while open; only very large files are opened from disk.
MAX_IN_MEMORY = 64 * 1024 * 1024 if sys.platform == "win32" else 0
AUTOSAVE_MS = 600


class PdfOpenError(Exception):
    """The PDF could not be opened."""


class PdfPasswordError(PdfOpenError):
    """The PDF needs a password, or the given one is wrong."""


class Char(NamedTuple):
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    line: int


class _PageEdit(QUndoCommand):
    """Swaps the item list of one page. Items are immutable, so this is cheap."""

    def __init__(self, session: PdfSession, page: int, before: List[InkItem], after: List[InkItem], text: str):
        super().__init__(text)
        self._session, self._page = session, page
        self._before, self._after = before, after

    def undo(self) -> None:
        self._session._set_items(self._page, self._before)

    def redo(self) -> None:
        self._session._set_items(self._page, self._after)


class PdfSession(QObject):
    """
    One open PDF shared by all of its views.

    Signals:
        page_changed: Drawings on a page changed (page)
        structure_changed: Pages were added or removed
        pending_changed: There are (or are no longer) unsaved drawings (bool)
        path_changed: The file was moved or renamed
        bookmarks_changed: A bookmark was added or removed
    """

    page_changed = pyqtSignal(int)
    structure_changed = pyqtSignal()
    pending_changed = pyqtSignal(bool)
    path_changed = pyqtSignal()
    bookmarks_changed = pyqtSignal()

    def __init__(self, path: Path, library, store, password: Optional[str] = None):
        super().__init__()
        self.path = path
        self._library = library
        self._store = store
        self._password = password
        self.refs = 0
        self.last_page = 0

        file_hash = self._open()
        self.document_id = library.register(path, file_hash, self.page_count, self._doc.metadata or {})
        self._items: Dict[int, List[InkItem]] = store.load(self.document_id)
        self._saved: Dict[int, List[InkItem]] = {p: list(i) for p, i in self._items.items()}
        self.bookmarks: Dict[int, str] = library.bookmarks(self.document_id)
        self._revisions: Dict[int, int] = {}
        self._dirty: set[int] = set()
        self._live: Dict[int, List[InkItem]] = {}
        self.save_error = ""

        self.undo_stack = QUndoStack(self)
        self.undo_stack.setUndoLimit(300)
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.timeout.connect(self.save)

    # ------------------------------------------------------------------
    # Document
    # ------------------------------------------------------------------

    def _open(self) -> str:
        """Open self.path and return its hash."""
        try:
            if self.path.stat().st_size <= MAX_IN_MEMORY:
                data = self.path.read_bytes()
                digest = hashlib.sha256(data).hexdigest()
                self._doc = fitz.open(stream=data, filetype="pdf")
            else:
                hasher = hashlib.sha256()
                with open(self.path, "rb") as handle:
                    for chunk in iter(lambda: handle.read(1 << 20), b""):
                        hasher.update(chunk)
                digest = hasher.hexdigest()
                self._doc = fitz.open(str(self.path))
        except Exception as error:
            raise PdfOpenError(f"{self.path.name} could not be opened: {error}") from error
        if self._doc.needs_pass and not (self._password and self._doc.authenticate(self._password)):
            self._doc.close()
            raise PdfPasswordError(f"{self.path.name} is password protected.")
        self._display_lists: OrderedDict[int, object] = OrderedDict()
        self._chars: OrderedDict[int, List[Char]] = OrderedDict()
        self.page_count = len(self._doc)
        if self.page_count == 0:
            self._doc.close()
            raise PdfOpenError(f"{self.path.name} has no pages.")
        self.page_sizes = [QSizeF(r.width, r.height) for r in (self._doc[i].rect for i in range(self.page_count))]
        return digest

    def close(self) -> None:
        self._timer.stop()
        self.save()
        self._doc.close()

    def set_path(self, path: Path) -> None:
        self.path = path
        self.path_changed.emit()

    # ------------------------------------------------------------------
    # Rendering
    # ------------------------------------------------------------------

    def render_paper(
        self, page: int, scale: float, rotation: int = 0, clip: Optional[QRectF] = None
    ) -> Tuple[QPixmap, int, int]:
        """
        Render a page, or just `clip` (in page points), without the drawings.

        Returns the picture and its offset in rotated device pixels.
        """
        display_list = self._display_lists.get(page)
        if display_list is None:
            display_list = self._doc[page].get_displaylist()
            self._display_lists[page] = display_list
            if len(self._display_lists) > 12:
                self._display_lists.popitem(last=False)
        else:
            self._display_lists.move_to_end(page)
        matrix = fitz.Matrix(scale, scale).prerotate(rotation)
        kwargs = {}
        if clip is not None:
            kwargs["clip"] = fitz.Rect(clip.left(), clip.top(), clip.right(), clip.bottom())
        pixmap = display_list.get_pixmap(matrix=matrix, alpha=False, **kwargs)
        samples = pixmap.samples
        image = QImage(samples, pixmap.width, pixmap.height, pixmap.stride, QImage.Format.Format_RGB888)
        return QPixmap.fromImage(image), pixmap.x, pixmap.y

    # ------------------------------------------------------------------
    # Text, links, outline
    # ------------------------------------------------------------------

    def chars(self, page: int) -> List[Char]:
        """All characters of a page in reading order."""
        if page in self._chars:
            return self._chars[page]
        chars: List[Char] = []
        line_number = 0
        flags = fitz.TEXT_PRESERVE_WHITESPACE | fitz.TEXT_PRESERVE_LIGATURES
        for block in self._doc[page].get_text("rawdict", flags=flags)["blocks"]:
            for line in block.get("lines", ()):
                for span in line["spans"]:
                    for char in span["chars"]:
                        chars.append(Char(*char["bbox"], char["c"], line_number))
                line_number += 1
        self._chars[page] = chars
        if len(self._chars) > 20:
            self._chars.popitem(last=False)
        return chars

    def char_near(self, page: int, x: float, y: float) -> Optional[int]:
        """
        Index of the character closest to a point: first the line, judged by its
        middle because the boxes of tightly set lines overlap, then the place in it.
        """
        chars = self.chars(page)
        lines: Dict[int, List[float]] = {}  # line: left, right, middle
        for char in chars:
            box = lines.get(char.line)
            if box is None:
                lines[char.line] = [char.x0, char.x1, (char.y0 + char.y1) / 2]
            else:
                box[0], box[1] = min(box[0], char.x0), max(box[1], char.x1)
        if not lines:
            return None

        def distance(low: float, high: float) -> float:
            return max(low - x, 0.0, x - high)

        # The small horizontal part only decides between columns side by side
        line = min(lines, key=lambda n: abs(y - lines[n][2]) + 0.02 * distance(lines[n][0], lines[n][1]))
        members = (index for index, char in enumerate(chars) if char.line == line)
        return min(members, key=lambda index: distance(chars[index].x0, chars[index].x1))

    def page_text(self, page: int) -> str:
        return self._doc[page].get_text("text")

    def find_on_page(self, page: int, term: str) -> List[QRectF]:
        return [QRectF(r.x0, r.y0, r.width, r.height) for r in self._doc[page].search_for(term)]

    def links(self, page: int) -> List[Tuple[QRectF, Optional[int], str]]:
        """Links as (area, target page, uri)."""
        result = []
        for link in self._doc[page].get_links():
            area = link["from"]
            target = link.get("page", -1)
            has_target = link.get("kind") == fitz.LINK_GOTO and isinstance(target, int) and target >= 0
            if has_target or link.get("uri"):
                result.append((
                    QRectF(area.x0, area.y0, area.width, area.height),
                    target if has_target else None,
                    link.get("uri", ""),
                ))
        return result

    def outline(self) -> List[Tuple[int, str, int]]:
        """Table of contents as (level, title, page index)."""
        return [(entry[0], entry[1], max(0, entry[2] - 1)) for entry in self._doc.get_toc()]

    def region_text(self, page: int, area: QRectF) -> str:
        """Text inside a rectangle, line by line."""
        lines: Dict[int, str] = {}
        for char in self.chars(page):
            if area.contains((char.x0 + char.x1) / 2, (char.y0 + char.y1) / 2):
                lines[char.line] = lines.get(char.line, "") + char.text
        return "\n".join(line.strip() for line in lines.values()).strip()

    def set_bookmark(self, page: int, title: Optional[str]) -> None:
        """Bookmark a page, or remove its bookmark with None."""
        if title is None:
            self.bookmarks.pop(page, None)
        else:
            self.bookmarks[page] = title
        self._library.set_bookmarks(self.document_id, self.bookmarks)
        self.bookmarks_changed.emit()

    # ------------------------------------------------------------------
    # Drawings
    # ------------------------------------------------------------------

    def items(self, page: int) -> List[InkItem]:
        return self._items.get(page, [])

    def annotated_pages(self) -> List[int]:
        return sorted(page for page, items in self._items.items() if items)

    def revision(self, page: int) -> int:
        """Changes whenever the drawings on the page change (a cache key)."""
        return self._revisions.get(page, 0)

    def edit(self, page: int, items: List[InkItem], text: str) -> None:
        """Replace the drawings of a page as one undoable step."""
        self.undo_stack.push(_PageEdit(self, page, list(self.items(page)), list(items), text))

    def add(self, page: int, item: InkItem, text: str = "Draw") -> None:
        self.edit(page, self.items(page) + [item], text)

    def begin_live(self, page: int) -> None:
        """Start a continuous change (eraser drag) that becomes one undo step."""
        self._live.setdefault(page, list(self.items(page)))

    def set_live(self, page: int, items: List[InkItem]) -> None:
        self.begin_live(page)
        self._set_items(page, items)

    def end_live(self, text: str) -> None:
        live, self._live = self._live, {}
        changed = [(page, before) for page, before in live.items() if before != self.items(page)]
        if len(changed) > 1:
            self.undo_stack.beginMacro(text)
        for page, before in changed:
            self.undo_stack.push(_PageEdit(self, page, before, list(self.items(page)), text))
        if len(changed) > 1:
            self.undo_stack.endMacro()

    def _set_items(self, page: int, items: List[InkItem]) -> None:
        self._items[page] = list(items)
        self._revisions[page] = self._revisions.get(page, 0) + 1
        self._dirty.add(page)
        self.pending_changed.emit(True)
        self._timer.start(AUTOSAVE_MS)
        self.page_changed.emit(page)

    @property
    def has_pending(self) -> bool:
        return bool(self._dirty)

    def save(self) -> bool:
        """Write changed pages to the database."""
        if not self._dirty:
            return True
        pages = {page: list(self.items(page)) for page in self._dirty}
        try:
            self._store.save_pages(self.document_id, pages, self._saved)
        except Exception as error:
            logger.exception("Saving annotations failed")
            self.save_error = str(error)
            return False
        self.save_error = ""
        self._saved.update(pages)
        self._dirty.clear()
        self.pending_changed.emit(False)
        return True

    # ------------------------------------------------------------------
    # Changing the file itself
    # ------------------------------------------------------------------

    def insert_page(self, index: int, style: str = "blank") -> None:
        """Insert an empty page before `index` and save the PDF file."""
        near = self.page_sizes[min(max(index - 1, 0), self.page_count - 1)]
        page = self._doc.new_page(index if index < self.page_count else -1, width=near.width(), height=near.height())
        draw_paper(page, style)
        self._rewrite(lambda old: old if old < index else old + 1)

    def delete_page(self, index: int) -> None:
        """Delete a page and its drawings and save the PDF file."""
        if self.page_count < 2:
            raise ValueError("A PDF needs at least one page.")
        self._doc.delete_page(index)
        self._rewrite(lambda old: None if old == index else old - (old > index))

    def _rewrite(self, remap: Callable[[int], Optional[int]]) -> None:
        data = self._doc.tobytes(garbage=1, deflate=True, encryption=fitz.PDF_ENCRYPT_KEEP)
        self._doc.close()
        try:
            write_atomic(self.path, data)
        finally:
            # If writing failed this reopens the untouched original
            file_hash = self._open()
        self._library.register(self.path, file_hash, self.page_count, self._doc.metadata or {})
        moved = {remap(page): items for page, items in self._items.items() if items}
        self._items = {page: items for page, items in moved.items() if page is not None}
        marks = {remap(page): title for page, title in self.bookmarks.items()}
        self.bookmarks = {page: title for page, title in marks.items() if page is not None}
        self._library.set_bookmarks(self.document_id, self.bookmarks)
        self._saved = {page: list(items) for page, items in self._items.items()}
        self._store.replace_all(self.document_id, self._items)
        self._dirty.clear()
        self.undo_stack.clear()  # Page numbers in older steps no longer match
        for page in range(self.page_count):
            self._revisions[page] = self._revisions.get(page, 0) + 1
        self.last_page = min(self.last_page, self.page_count - 1)
        self.pending_changed.emit(False)
        self.structure_changed.emit()

    def export_pdf(self, target: Path, with_ink: bool = True, pages: Optional[List[int]] = None) -> None:
        """Write a copy with all drawings burned in as vector graphics."""
        copy = fitz.open(stream=self._doc.tobytes(encryption=fitz.PDF_ENCRYPT_KEEP), filetype="pdf")
        try:
            if copy.needs_pass:
                copy.authenticate(self._password or "")
            if with_ink:
                for number in self.annotated_pages():
                    if pages is not None and number not in pages:
                        continue
                    page = copy[number]
                    overlay = fitz.open(stream=ink_to_pdf(self.page_sizes[number], self.items(number)), filetype="pdf")
                    page.show_pdf_page(page.rect * page.derotation_matrix, overlay, 0, rotate=page.rotation)
                    overlay.close()
            if pages is not None:
                copy.select(pages)
            write_atomic(target, copy.tobytes(garbage=3, deflate=True, encryption=fitz.PDF_ENCRYPT_KEEP))
        finally:
            copy.close()


def write_atomic(path: Path, data: bytes) -> None:
    """Write through a temporary file, so a crash never leaves half a file."""
    path = Path(path)
    temporary = path.with_name(f".{path.name}.tmp")
    try:
        temporary.write_bytes(data)
        os.replace(temporary, path)
    except OSError:
        temporary.unlink(missing_ok=True)
        raise


def draw_paper(page, style: str) -> None:
    """Draw lined, grid or dotted paper onto an empty page."""
    if style == "blank":
        return
    width, height, step = page.rect.width, page.rect.height, 24
    shape = page.new_shape()
    if style == "dots":
        y = step
        while y < height:
            x = step
            while x < width:
                shape.draw_circle((x, y), 0.6)
                x += step
            y += step
        shape.finish(color=None, fill=(0.7, 0.75, 0.8))
    else:
        y = step * (3 if style == "lined" else 1)
        while y < height:
            shape.draw_line((0, y), (width, y))
            y += step
        if style == "grid":
            x = step
            while x < width:
                shape.draw_line((x, 0), (x, height))
                x += step
        shape.finish(color=(0.8, 0.85, 0.9), width=0.6)
    shape.commit()


def create_notebook(path: Path, pages: int = 10, style: str = "lined") -> None:
    """Create a PDF with empty paper pages to write on."""
    document = fitz.open()
    for _ in range(pages):
        draw_paper(document.new_page(width=595, height=842), style)
    write_atomic(path, document.tobytes(garbage=3, deflate=True))
    document.close()


def merge_pdfs(sources: List[Path], target: Path) -> None:
    """Join several PDFs into one file."""
    merged = fitz.open()
    try:
        for source in sources:
            with fitz.open(str(source)) as part:
                if part.needs_pass:
                    raise PdfPasswordError(f"{source.name} is password protected.")
                merged.insert_pdf(part)
        write_atomic(target, merged.tobytes(garbage=3, deflate=True))
    finally:
        merged.close()


class PdfSessionManager(QObject):
    """Hands out shared sessions and closes them when nobody uses them."""

    def __init__(self, library, store):
        super().__init__()
        self._library = library
        self._store = store
        self._sessions: Dict[str, PdfSession] = {}
        library.paths_moved.connect(self._on_paths_moved)

    @staticmethod
    def _key(path: Path) -> str:
        return os.path.normcase(str(Path(path).resolve()))

    def acquire(self, path: Path, password: Optional[str] = None) -> PdfSession:
        """Open a PDF, or join the session that already has it open."""
        path = Path(path).resolve()
        session = self._sessions.get(self._key(path))
        if session is None:
            session = PdfSession(path, self._library, self._store, password)
            self._sessions[self._key(path)] = session
        session.refs += 1
        return session

    def release(self, session: PdfSession) -> None:
        session.refs -= 1
        if session.refs <= 0:
            self._sessions.pop(self._key(session.path), None)
            session.close()

    def is_open(self, path: Path) -> bool:
        return self._key(path) in self._sessions

    def save_all(self) -> bool:
        return all([session.save() for session in self._sessions.values()])

    def _on_paths_moved(self, mapping: Dict[str, str]) -> None:
        from services.library_service import remap_path

        for key, session in list(self._sessions.items()):
            new_path = remap_path(session.path, mapping)
            if new_path is not None:
                del self._sessions[key]
                self._sessions[self._key(new_path)] = session
                session.set_path(new_path)
