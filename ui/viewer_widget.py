"""
Viewer Widget

PDF viewing and annotating: drawing, highlighting, text boxes, sticky notes,
text selection, search, lens, printing and export. Drawings live in a shared
PdfSession, so they also show up on every whiteboard that holds the same PDF.
"""

from __future__ import annotations
import bisect
import json
from collections import deque
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PyQt6.QtCore import QEasingCurve, QEvent, QMimeData, QPoint, QPointF, QRect, QRectF, QSize, QSizeF, Qt, QTimer, QUrl, pyqtSignal
from PyQt6.QtGui import (
    QBrush,
    QColor,
    QCursor,
    QDesktopServices,
    QFont,
    QGuiApplication,
    QPainter,
    QPen,
    QPixmap,
    QPolygonF,
    QTransform,
)
from PyQt6.QtWidgets import (
    QAbstractScrollArea,
    QApplication,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QInputDialog,
    QLineEdit,
    QMenu,
    QMessageBox,
    QPlainTextEdit,
    QProgressDialog,
    QToolButton,
    QWidget,
)

from core.ink import (
    BOX_KINDS,
    INK_MIME,
    LINE_KINDS,
    NOTE_PAD,
    PATH_KINDS,
    TEXT_KINDS,
    InkItem,
    color_str,
    constrain_end,
    erase_items,
    simplify_points,
)
from core.page_image import DARK_PAPER, PageImage, PageImageCache
from core.pdf_session import PdfOpenError, PdfPasswordError, PdfSession
from ui import motion
from ui.clipboard import clipboard_data
from ui.dialogs.settings_dialog import setting
from ui.editor_base import EditorBase
from ui.tool_state import SHAPES

CANVAS_COLOR = QColor(64, 64, 64)
SELECTION_COLOR = QColor(0, 120, 212)
MARGIN = 20
PAGE_GAP = 14
MAX_PAGE_PIXELS = 9_000_000
ERASER_RADIUS = 10


def eraser_cursor(radius: int = ERASER_RADIUS) -> QCursor:
    size = radius * 2 + 3
    pixmap = QPixmap(size, size)
    pixmap.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setPen(QPen(QColor(255, 255, 255), 2.5))
    painter.drawEllipse(QRectF(1.5, 1.5, radius * 2, radius * 2))
    painter.setPen(QPen(QColor(30, 30, 30), 1.2))
    painter.drawEllipse(QRectF(1.5, 1.5, radius * 2, radius * 2))
    painter.end()
    return QCursor(pixmap)


class InlineTextEditor(QPlainTextEdit):
    """Edits a text box or sticky note right on the page."""

    finished = pyqtSignal(str)

    def __init__(self, parent: QWidget, item: InkItem, zoom: float):
        super().__init__(parent)
        self._done = False
        self.setPlainText(item.text)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.setTabChangesFocus(False)
        self.document().setDocumentMargin(max(0.0, NOTE_PAD * zoom - 2) if item.kind == "note" else 2)
        font = QFont("Arial")
        font.setPixelSize(max(6, round(item.font_size * zoom)))
        self.setFont(font)
        background = QColor(item.fill).name() if item.kind == "note" else "#ffffff"
        self.setStyleSheet(
            f"QPlainTextEdit {{ background: {background}; color: {item.text_color().name()};"
            f" border: 1px solid {SELECTION_COLOR.name()}; padding: 0; }}"
        )

    def finish(self) -> None:
        if not self._done:
            self._done = True
            self.finished.emit(self.toPlainText())

    def keyPressEvent(self, event) -> None:
        if event.key() == Qt.Key.Key_Escape or (
            event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter)
            and event.modifiers() & Qt.KeyboardModifier.ControlModifier
        ):
            self.finish()
            return
        super().keyPressEvent(event)

    def focusOutEvent(self, event) -> None:
        super().focusOutEvent(event)
        if event.reason() not in (Qt.FocusReason.PopupFocusReason, Qt.FocusReason.ActiveWindowFocusReason):
            self.finish()


class ViewerWidget(EditorBase, QAbstractScrollArea):
    """
    PDF viewer widget with annotation support.

    Signals:
        page_changed: Current page changed (page, total)
        zoom_changed: Zoom level changed
        excerpt_requested: Put a piece of this PDF on a whiteboard (dict)
        state_changed / status_message: see EditorBase
    """

    excerpt_requested = pyqtSignal(dict)
    page_changed = pyqtSignal(int, int)
    zoom_changed = pyqtSignal(float)
    state_changed = pyqtSignal()
    status_message = pyqtSignal(str)

    can_find = True
    can_zoom = True
    can_print = True

    MIN_ZOOM = 0.1
    MAX_ZOOM = 8.0

    def __init__(self, file_path: Path, services: Dict[str, Any], parent: Optional[QWidget] = None):
        super().__init__(parent)
        self._file_path = Path(file_path)
        self._services = services
        self._tools = services["tools"]
        self._session: Optional[PdfSession] = None

        # View
        self._page = 0
        self._zoom = 1.0
        self._rotation = 0
        self._mode = "single"
        self._tops: List[float] = []
        self._content = QSizeF()
        self._images = PageImageCache(320 * 1024 * 1024)
        self._detail: Optional[Tuple[tuple, QRectF, PageImage]] = None
        self._queue: List[int] = []
        self._overscroll = 0

        # Interaction
        self._action = ""  # pan, draw, erase, move, resize, text, band, lens, click
        self._press = QPoint()
        self._press_page = 0
        self._press_point = QPointF()
        self._last_mouse = QPoint()
        self._space_held = False
        self._live: Optional[InkItem] = None
        self._selected: List[str] = []  # uids on self._selection_page
        self._selection_page = 0
        self._preview: Dict[str, InkItem] = {}
        self._handle = ""
        self._band = QRectF()
        self._text_range: Optional[Tuple[int, int, int]] = None  # page, first, last character
        self._editor: Optional[InlineTextEditor] = None
        self._editing: Optional[Tuple[int, InkItem, bool]] = None
        self._link = None
        self._word_click: Optional[int] = None  # when a word was double-clicked

        # Movement
        self._zoom_glide = motion.Glide(self)
        self._zoom_target = 1.0
        self._scroll_glide = motion.Glide(self)
        self._scroll_target = 0
        self._flash_glide = motion.Glide(self)
        self._flash: Optional[Tuple[int, QRectF, float]] = None
        self._snip: Optional[Tuple[int, QRectF]] = None

        # Lens
        self._lens_pos = QPointF(0.5, 0.5)
        self._lens_image: Optional[Tuple[tuple, PageImage]] = None

        # Find
        self._find_term = ""
        self._hits: Dict[int, List[QRectF]] = {}
        self._hit: Optional[Tuple[int, int]] = None
        self._find_queue: deque = deque()
        self._find_step = 0

        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
        self.setFrameShape(QFrame.Shape.NoFrame)
        self.viewport().setMouseTracking(True)
        self.viewport().setAttribute(Qt.WidgetAttribute.WA_OpaquePaintEvent)
        self.verticalScrollBar().valueChanged.connect(self._on_scrolled)
        self.horizontalScrollBar().valueChanged.connect(lambda _: self._place_editor())

        self._render_timer = QTimer(self)
        self._render_timer.setSingleShot(True)
        self._render_timer.timeout.connect(self._render_next)
        self._find_timer = QTimer(self)
        self._find_timer.timeout.connect(self._scan_for_matches)

        self.page_changed.connect(lambda _page, _total: self.state_changed.emit())
        self.zoom_changed.connect(lambda _zoom: self.state_changed.emit())
        self._selection_bar = self._build_selection_bar()
        self._tools.tool_changed.connect(self._on_tool_changed)
        self._tools.style_changed.connect(self._on_style_changed)
        self._on_tool_changed(self._tools.tool)

    def _build_selection_bar(self) -> QFrame:
        """Small bar shown under selected text."""
        bar = QFrame(self.viewport())
        bar.setObjectName("SelectionBar")
        layout = QHBoxLayout(bar)
        layout.setContentsMargins(4, 2, 4, 2)
        layout.setSpacing(2)
        for text, slot in (
            ("Copy", self.copy),
            ("Highlight", lambda: self.mark_selection("highlight")),
            ("Underline", lambda: self.mark_selection("underline")),
            ("Strikeout", lambda: self.mark_selection("strikeout")),
            ("Note", self.note_from_selection), ("To Board", self.selection_to_board),
        ):
            button = QToolButton()
            button.setText(text)
            button.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            button.setCursor(Qt.CursorShape.ArrowCursor)
            button.clicked.connect(slot)
            layout.addWidget(button)
        bar.setAutoFillBackground(True)
        bar.setFrameShape(QFrame.Shape.StyledPanel)
        bar.hide()
        return bar

    # ------------------------------------------------------------------
    # Document
    # ------------------------------------------------------------------

    @property
    def session(self) -> Optional[PdfSession]:
        return self._session

    @property
    def current_page(self) -> int:
        return self._page

    @property
    def page_count(self) -> int:
        return self._session.page_count if self._session else 0

    @property
    def zoom_level(self) -> float:
        return self._zoom

    @property
    def dark_pages(self) -> bool:
        return self._tools.dark_pages

    @property
    def view_mode(self) -> str:
        return self._mode

    def open_document(self, page: Optional[int] = None) -> bool:
        """Open the PDF, asking for a password if it needs one."""
        password = None
        while self._session is None:
            try:
                self._session = self._services["sessions"].acquire(self._file_path, password)
            except PdfPasswordError as error:
                password, ok = QInputDialog.getText(
                    self, "Password", f"{error}\nPassword:", QLineEdit.EchoMode.Password
                )
                if not ok:
                    return False
            except PdfOpenError as error:
                QMessageBox.critical(self, "Error", str(error))
                return False
        self._session.page_changed.connect(self._on_page_edited)
        self._session.structure_changed.connect(self._on_structure_changed)
        self._session.pending_changed.connect(self._on_pending_changed)
        self._session.path_changed.connect(self._on_path_changed)
        self._session.bookmarks_changed.connect(self._on_bookmarks_changed)
        self._session.undo_stack.indexChanged.connect(self._on_undo_index_changed)

        state = self._services["library"].view_state(self._session.path)
        self._zoom = min(max(state.get("zoom") or 1.0, self.MIN_ZOOM), self.MAX_ZOOM)
        self._rotation = state.get("rotation", 0)
        self._mode = state.get("mode") or setting("Pdf/mode")
        wanted = page if page is not None else state.get("page", 0)
        self._page = max(0, min(wanted, self.page_count - 1))
        self._relayout()
        restore_scroll = page is None and bool(state)
        if restore_scroll:
            self.verticalScrollBar().setValue(int(state["scroll_y"]))
            self.horizontalScrollBar().setValue(int(state["scroll_x"]))
        elif self._mode == "continuous":
            self.verticalScrollBar().setValue(int(self._tops[self._page]) - MARGIN)
        # The final size is known only once the tab is shown
        QTimer.singleShot(0, lambda: self._restore_scroll(state if restore_scroll else None))
        if not state and page is None:
            QTimer.singleShot(0, self._apply_first_zoom)
        self.page_changed.emit(self._page, self.page_count)
        self.zoom_changed.emit(self._zoom)
        return True

    def _apply_first_zoom(self) -> None:
        """Preferred size of a PDF that is opened for the first time."""
        if self._session is not None:
            {"width": self.fit_width, "page": self.fit_page}.get(setting("Pdf/zoom"), lambda: None)()
            self._zoom_glide.finish()

    def _restore_scroll(self, state: Optional[Dict]) -> None:
        if self._session is None:
            return
        if state:
            self.verticalScrollBar().setValue(int(state["scroll_y"]))
            self.horizontalScrollBar().setValue(int(state["scroll_x"]))
        elif self._mode == "continuous":
            self.verticalScrollBar().setValue(int(self._tops[self._page]) - MARGIN)

    def shutdown(self) -> None:
        if self._session is None:
            return
        self._finish_editor()
        for glide in (self._zoom_glide, self._scroll_glide, self._flash_glide):
            glide.stop()
        self._render_timer.stop()
        self._find_timer.stop()
        session, self._session = self._session, None
        session.last_page = self._page
        self._services["library"].save_view_state(session.path, {
            "page": self._page, "zoom": self._zoom, "rotation": self._rotation, "mode": self._mode,
            "scroll_x": self.horizontalScrollBar().value(), "scroll_y": self.verticalScrollBar().value(),
        })
        session.page_changed.disconnect(self._on_page_edited)
        session.structure_changed.disconnect(self._on_structure_changed)
        session.pending_changed.disconnect(self._on_pending_changed)
        session.path_changed.disconnect(self._on_path_changed)
        session.bookmarks_changed.disconnect(self._on_bookmarks_changed)
        session.undo_stack.indexChanged.disconnect(self._on_undo_index_changed)
        self._tools.tool_changed.disconnect(self._on_tool_changed)
        self._tools.style_changed.disconnect(self._on_style_changed)
        self._images.clear()
        self._services["sessions"].release(session)

    def status_text(self) -> str:
        return f"Page {self._page + 1} of {self.page_count}"

    def _on_path_changed(self) -> None:
        if self._session:
            self._file_path = self._session.path
            self.state_changed.emit()

    def _on_pending_changed(self, _pending: bool) -> None:
        self.state_changed.emit()

    def _on_bookmarks_changed(self) -> None:
        self.viewport().update()
        self.state_changed.emit()

    def _on_structure_changed(self) -> None:
        self._zoom_glide.stop()
        self._scroll_glide.stop()
        self._images.clear()
        self._detail = None
        self._lens_image = None
        self._text_range = None
        self._hits.clear()
        self._find_term = ""
        self._clear_selection()
        self._page = min(self._page, self.page_count - 1)
        self._relayout()
        self.page_changed.emit(self._page, self.page_count)

    # ------------------------------------------------------------------
    # Saving, exporting, printing
    # ------------------------------------------------------------------

    def has_unsaved_changes(self) -> bool:
        # Everything is saved automatically; only a failed save leaves something behind
        return bool(self._session and self._session.has_pending and not self._session.save())

    def save(self) -> bool:
        self._finish_editor()
        if self._session.save():
            self.status_message.emit("Annotations saved")
            return True
        QMessageBox.critical(self, "Error", f"Annotations could not be saved:\n{self._session.save_error}")
        return False

    def save_as(self) -> bool:
        return self._export_to("PDF with annotations (*.pdf)", ".pdf")

    def export(self) -> None:
        self._export_to(
            "PDF with annotations (*.pdf);;Current page as image (*.png);;"
            "All pages as images (*.png);;Notes and highlights (*.md);;Text (*.txt)", ""
        )

    def _export_to(self, filters: str, suffix: str) -> bool:
        self._finish_editor()
        path = self._session.path
        name, chosen = QFileDialog.getSaveFileName(
            self, "Export", str(path.with_name(f"{path.stem} annotated.pdf")), filters
        )
        if not name:
            return False
        wanted = suffix or "." + chosen.rsplit("*.", 1)[-1].rstrip(")")
        target = Path(name)
        if target.suffix.lower() != wanted:
            target = target.with_suffix(wanted)
        if target.resolve() == path:
            QMessageBox.warning(
                self, "Export", "Please choose another name.\n\nThe original PDF is kept clean, "
                "so that your annotations stay editable."
            )
            return False
        try:
            if wanted == ".pdf":
                self._session.export_pdf(target)
            elif chosen.startswith("Current page"):
                self._page_picture(self._page).save(str(target))
            elif chosen.startswith("All pages"):
                for page in self._with_progress("Exporting pages...", list(range(self.page_count))):
                    self._page_picture(page).save(str(target.with_name(f"{target.stem}-{page + 1:03d}.png")))
            elif wanted == ".md":
                target.write_text(self.notes_as_markdown(), encoding="utf-8")
            else:
                pages = (self._session.page_text(page) for page in range(self.page_count))
                target.write_text("\n\f\n".join(pages), encoding="utf-8")
        except Exception as error:
            QMessageBox.critical(self, "Export", f"Export failed:\n{error}")
            return False
        self.status_message.emit(f"Exported to {target}")
        return True

    def _page_picture(self, page: int, dpi: int = 200) -> QPixmap:
        return PageImage(self._session, page, dpi / 72, self._rotation).pixmap()

    def _with_progress(self, text: str, values: list):
        progress = QProgressDialog(text, "Cancel", 0, len(values), self)
        progress.setWindowModality(Qt.WindowModality.WindowModal)
        for index, value in enumerate(values):
            progress.setValue(index)
            if progress.wasCanceled():
                break
            yield value
        progress.setValue(len(values))

    def notes_as_markdown(self) -> str:
        """All notes, text boxes and marked text as a Markdown summary."""
        lines = [f"# {self._session.path.stem}", ""]
        for page in self._session.annotated_pages():
            entries = [item for item in self._session.items(page) if item.text]
            if not entries:
                continue
            lines += [f"## Page {page + 1}", ""]
            for item in sorted(entries, key=lambda i: (i.rect().top(), i.rect().left())):
                if item.kind == "markup":
                    lines += ["> " + " ".join(item.text.split()), ""]
                else:
                    lines += ["- " + item.text.strip().replace("\n", "\n  "), ""]
        return "\n".join(lines)

    def print_document(self) -> None:
        from PyQt6.QtPrintSupport import QPrintDialog, QPrinter

        self._finish_editor()
        printer = QPrinter(QPrinter.PrinterMode.HighResolution)
        dialog = QPrintDialog(printer, self)
        dialog.setMinMax(1, self.page_count)
        dialog.setOption(QPrintDialog.PrintDialogOption.PrintPageRange, True)
        if dialog.exec() != QPrintDialog.DialogCode.Accepted:
            return
        first, last = printer.fromPage() or 1, printer.toPage() or self.page_count
        painter = QPainter(printer)
        for index, page in enumerate(self._with_progress("Printing...", list(range(first - 1, last)))):
            if index:
                printer.newPage()
            area = QRectF(painter.viewport())
            picture = PageImage(self._session, page, min(printer.resolution(), 300) / 72, self._rotation).pixmap()
            size = QSizeF(picture.size()).scaled(area.size(), Qt.AspectRatioMode.KeepAspectRatio)
            painter.drawPixmap(
                QRectF((area.width() - size.width()) / 2, 0, size.width(), size.height()),
                picture, QRectF(picture.rect()),
            )
        painter.end()

    # ------------------------------------------------------------------
    # Layout and coordinates
    # ------------------------------------------------------------------

    def _view_size(self, page: int) -> QSizeF:
        size = self._session.page_sizes[page]
        if self._rotation % 180:
            size = QSizeF(size.height(), size.width())
        return size * self._zoom

    def _relayout(self) -> None:
        """Recompute page positions and scroll ranges."""
        if self._session is None:
            return
        view = self.viewport().size()
        if self._mode == "continuous":
            tops, y, width = [], float(MARGIN), 0.0
            for page in range(self.page_count):
                size = self._view_size(page)
                tops.append(y)
                y += size.height() + PAGE_GAP
                width = max(width, size.width())
            self._tops = tops
            self._content = QSizeF(width + 2 * MARGIN, y - PAGE_GAP + MARGIN)
        else:
            size = self._view_size(self._page)
            self._content = QSizeF(size.width() + 2 * MARGIN, size.height() + 2 * MARGIN)
        for bar, content, visible in (
            (self.horizontalScrollBar(), self._content.width(), view.width()),
            (self.verticalScrollBar(), self._content.height(), view.height()),
        ):
            bar.setPageStep(visible)
            bar.setSingleStep(40)
            bar.setRange(0, max(0, int(content - visible)))
        self._place_editor()
        self.viewport().update()

    def _page_rect(self, page: int) -> QRectF:
        """Page rectangle in viewport coordinates."""
        size = self._view_size(page)
        view = self.viewport().size()
        width = max(self._content.width(), view.width())
        x = (width - size.width()) / 2 - self.horizontalScrollBar().value()
        if self._mode == "continuous":
            y = self._tops[page]
        else:
            y = float(MARGIN)
        if self._content.height() < view.height():
            y += (view.height() - self._content.height()) / 2
        return QRectF(round(x), round(y - self.verticalScrollBar().value()), size.width(), size.height())

    def _visible_pages(self) -> List[int]:
        if self._session is None:
            return []
        if self._mode != "continuous":
            return [self._page]
        top = self.verticalScrollBar().value()
        bottom = top + self.viewport().height()
        first = max(0, bisect.bisect_right(self._tops, top) - 1)
        last = bisect.bisect_left(self._tops, bottom)
        return list(range(first, max(last, first + 1)))

    def _transform(self, page: int) -> QTransform:
        """Page points to viewport coordinates."""
        rect = self._page_rect(page)
        offset_x = rect.width() if self._rotation in (90, 180) else 0
        offset_y = rect.height() if self._rotation in (180, 270) else 0
        transform = QTransform()
        transform.translate(rect.x() + offset_x, rect.y() + offset_y)
        transform.rotate(self._rotation)
        transform.scale(self._zoom, self._zoom)
        return transform

    def _to_page(self, page: int, pos, clamp: bool = False) -> QPointF:
        inverse, _ = self._transform(page).inverted()
        point = inverse.map(QPointF(pos))
        if clamp:
            size = self._session.page_sizes[page]
            point = QPointF(min(max(point.x(), 0), size.width()), min(max(point.y(), 0), size.height()))
        return point

    def _page_at(self, pos) -> Optional[int]:
        for page in self._visible_pages():
            if self._page_rect(page).contains(QPointF(pos)):
                return page
        return None

    # ------------------------------------------------------------------
    # Navigation
    # ------------------------------------------------------------------

    def go_to_page(self, page: int, bottom: bool = False) -> None:
        if self._session is None:
            return
        page = max(0, min(page, self.page_count - 1))
        if self._mode == "continuous":
            near = abs(page - self._page) <= 3
            self._scroll_to(int(self._tops[page]) - MARGIN, smooth=near, duration=260)
            if not self._scroll_glide.active:
                self._set_current_page(page)
            return
        if page == self._page:
            return
        self._scroll_glide.stop()
        old_page, picture = self._page, self._picture_for_transition()
        self._finish_editor()
        self._clear_selection()
        self._text_range = None
        self._selection_bar.hide()
        self._page = page
        self._relayout()
        bar = self.verticalScrollBar()
        bar.setValue(bar.maximum() if bottom else 0)
        self.page_changed.emit(page, self.page_count)
        if picture is not None:
            if abs(page - old_page) == 1:
                self.prepare()
                motion.slide(self.viewport(), picture, self.viewport().grab(), page > old_page, CANVAS_COLOR)
            else:
                motion.fade(self.viewport(), picture, 160)

    def _picture_for_transition(self) -> Optional[QPixmap]:
        """What is on screen now, or None when things should just happen."""
        view = self.viewport()
        if not motion.enabled() or not self.isVisible():
            return None
        if motion.running(view):  # flipping through quickly
            motion.end_all(view)
            return None
        return view.grab()

    def page_place(self) -> QRectF:
        """Where the current page is, in viewport coordinates."""
        return self._page_rect(self._page)

    def prepare(self) -> None:
        """Make sure the visible page is rendered, without waiting for the queue."""
        if self._session is not None:
            for page in self._visible_pages()[:2]:
                if not self._is_current(page, self._images.get(page)):
                    self._render_now(page)

    def _scroll_to(self, target: float, smooth: bool = True, duration: int = 150) -> None:
        bar = self.verticalScrollBar()
        start, end = bar.value(), max(0, min(int(target), bar.maximum()))
        self._scroll_target = end
        if not smooth or start == end:
            self._scroll_glide.stop()
            bar.setValue(end)
            return
        self._scroll_glide.start(lambda value: bar.setValue(round(start + (end - start) * value)), duration)

    def _scroll_position(self) -> int:
        """Where the view is, or is about to be."""
        return self._scroll_target if self._scroll_glide.active else self.verticalScrollBar().value()

    def _coming_page(self) -> int:
        """Current page, or the one a movement is heading for."""
        if self._mode == "continuous" and self._scroll_glide.active:
            middle = self._scroll_target + self.viewport().height() / 3
            return max(0, bisect.bisect_right(self._tops, middle) - 1)
        return self._page

    def _set_current_page(self, page: int) -> None:
        if page != self._page:
            self._page = page
            self.page_changed.emit(page, self.page_count)

    def go_to_first_page(self) -> None:
        self.go_to_page(0)

    def go_to_last_page(self) -> None:
        self.go_to_page(self.page_count - 1)

    def go_to_previous_page(self) -> None:
        self.go_to_page(self._coming_page() - 1)

    def go_to_next_page(self) -> None:
        self.go_to_page(self._coming_page() + 1)

    def show_go_to_page_dialog(self) -> None:
        page, ok = QInputDialog.getInt(
            self, "Go to Page", f"Enter page number (1-{self.page_count}):",
            self._page + 1, 1, self.page_count,
        )
        if ok:
            self.go_to_page(page - 1)

    def _on_scrolled(self) -> None:
        if self._session is None:
            return
        if self._mode == "continuous" and self._tops:
            middle = self.verticalScrollBar().value() + self.viewport().height() / 3
            self._set_current_page(max(0, bisect.bisect_right(self._tops, middle) - 1))
        self._place_editor()
        self._place_selection_bar()
        self.viewport().update()

    def _ensure_visible(self, page: int, rect: QRectF) -> None:
        """Scroll so that a rectangle on a page can be seen."""
        far = page not in self._visible_pages()
        if self._mode != "continuous":
            self.go_to_page(page)
        area = self._transform(page).mapRect(rect)
        view = QRectF(self.viewport().rect()).adjusted(40, 60, -40, -60)
        if not view.contains(area):
            target = self.verticalScrollBar().value() + area.center().y() - self.viewport().height() / 2
            self._scroll_to(target, smooth=not far or abs(page - self._page) <= 3, duration=260)
            if area.left() < view.left() or area.right() > view.right():
                self.horizontalScrollBar().setValue(int(
                    self.horizontalScrollBar().value() + area.center().x() - self.viewport().width() / 2))
        self.viewport().update()

    def set_view_mode(self, mode: str) -> None:
        """Set view mode: 'single' or 'continuous'."""
        if mode == self._mode or self._session is None:
            return
        self._zoom_glide.stop()
        self._scroll_glide.stop()
        page = self._page
        self._mode = mode
        self._relayout()
        self.verticalScrollBar().setValue(int(self._tops[page]) - MARGIN if mode == "continuous" else 0)
        self.state_changed.emit()

    def rotate(self, degrees: int) -> None:
        """Rotate the view; the file itself is not changed."""
        self._finish_editor()
        self._zoom_glide.stop()
        self._scroll_glide.stop()
        picture = self._picture_for_transition()
        self._rotation = (self._rotation + degrees) % 360
        self._detail = None
        self._relayout()
        if picture is not None:
            self.prepare()
            motion.fade(self.viewport(), picture, 170)

    # Places and bookmarks -------------------------------------------------

    def place(self) -> Dict[str, Any]:
        return {"page": self._coming_page(), "y": self.verticalScrollBar().value() if self._mode == "single" else None}

    def go_to_place(self, place: Dict[str, Any]) -> None:
        self.go_to_page(place.get("page", 0))
        if place.get("y") is not None and self._mode == "single":
            self.verticalScrollBar().setValue(place["y"])

    def outline(self) -> List[Tuple[int, str, Any]]:
        """Bookmarks first, then the table of contents of the PDF."""
        marks = [(2, title, page) for page, title in sorted(self._session.bookmarks.items())]
        return ([(1, "Bookmarks", None)] if marks else []) + marks + self._session.outline()

    def go_to_outline(self, target: Any) -> None:
        if target is not None:
            self.go_to_page(target)

    def toggle_bookmark(self) -> None:
        """Bookmark the current page, or remove its bookmark."""
        if self._page in self._session.bookmarks:
            self._session.set_bookmark(self._page, None)
            return
        words = " ".join(self._session.page_text(self._page).split())
        name, ok = QInputDialog.getText(
            self, "Bookmark", f"Name for page {self._page + 1}:", text=words[:50] or f"Page {self._page + 1}"
        )
        if ok:
            self._session.set_bookmark(self._page, name.strip() or f"Page {self._page + 1}")

    def go_to_bookmark(self, direction: int) -> None:
        """Next or previous bookmarked page, starting over at the end."""
        pages = sorted(self._session.bookmarks)
        if not pages:
            self.status_message.emit("This PDF has no bookmarks yet")
            return
        if direction > 0:
            self.go_to_page(next((page for page in pages if page > self._page), pages[0]))
        else:
            self.go_to_page(next((page for page in reversed(pages) if page < self._page), pages[-1]))

    def show_region(self, page: int, area: QRectF) -> None:
        """Go to a part of a page and light it up for a moment."""
        self._ensure_visible(page, area)
        self._flash = (page, QRectF(area), 1.0)

        def step(value: float) -> None:
            self._flash = (page, QRectF(area), 1.0 - value) if value < 1 else None
            self.viewport().update()

        self._flash_glide.start(step, 1600, easing=QEasingCurve.Type.InQuad, always=True)

    # ------------------------------------------------------------------
    # Zoom
    # ------------------------------------------------------------------

    def set_zoom(self, zoom: float, anchor: Optional[QPoint] = None) -> None:
        """Set the zoom level, keeping the point under `anchor` in place."""
        self._zoom_glide.stop()
        if self._session is not None:
            anchor, page, point = self._zoom_anchor(anchor)
            self._apply_zoom(self._limited(zoom), anchor, page, point)

    @property
    def zoom_target(self) -> float:
        return self._zoom_target if self._zoom_glide.active else self._zoom

    def zoom_to(self, zoom: float, anchor: Optional[QPoint] = None) -> None:
        """Zoom in one smooth movement."""
        if self._session is None:
            return
        self._scroll_glide.stop()
        target, start = self._limited(zoom), self._zoom
        self._zoom_target = target
        anchor, page, point = self._zoom_anchor(anchor)
        self._zoom_glide.start(
            lambda value: self._apply_zoom(start * (target / start) ** value, anchor, page, point), 170
        )

    def _limited(self, zoom: float) -> float:
        return max(self.MIN_ZOOM, min(zoom, self.MAX_ZOOM))

    def _zoom_anchor(self, anchor: Optional[QPoint]) -> Tuple[QPoint, int, QPointF]:
        """Viewport position to zoom around, and the page point that lies there."""
        anchor = anchor or self.viewport().rect().center()
        page = self._page_at(anchor)
        page = self._page if page is None else page
        return anchor, page, self._to_page(page, anchor)

    def _apply_zoom(self, zoom: float, anchor: QPoint, page: int, point: QPointF) -> None:
        if abs(zoom - self._zoom) < 1e-4:
            return
        self._zoom = zoom
        self._relayout()
        moved = self._transform(page).map(point) - QPointF(anchor)
        self.horizontalScrollBar().setValue(round(self.horizontalScrollBar().value() + moved.x()))
        self.verticalScrollBar().setValue(round(self.verticalScrollBar().value() + moved.y()))
        self._place_editor()
        self._place_selection_bar()
        self.zoom_changed.emit(zoom)

    def fit_width(self) -> None:
        size = self._view_size(self._page) / self._zoom
        bar = self.style().pixelMetric(self.style().PixelMetric.PM_ScrollBarExtent)
        spare = 0 if self.verticalScrollBar().isVisible() else bar
        self.zoom_to((self.viewport().width() - spare - 2 * MARGIN) / size.width())

    def fit_page(self) -> None:
        size = self._view_size(self._page) / self._zoom
        self.zoom_to(min(
            (self.viewport().width() - 2 * MARGIN) / size.width(),
            (self.viewport().height() - 2 * MARGIN) / size.height(),
        ))

    # ------------------------------------------------------------------
    # Rendering
    # ------------------------------------------------------------------

    def _render_scale(self, page: int) -> float:
        """Device pixels per point, limited so huge zoom levels stay affordable."""
        scale = self._zoom * self.devicePixelRatioF()
        size = self._session.page_sizes[page]
        limit = (MAX_PAGE_PIXELS / max(1.0, size.width() * size.height())) ** 0.5
        return min(scale, limit)

    def _is_current(self, page: int, image: Optional[PageImage]) -> bool:
        return (
            image is not None and image.rotation == self._rotation
            and abs(image.scale - self._render_scale(page)) < 1e-4
        )

    def _render_now(self, page: int) -> PageImage:
        image = PageImage(self._session, page, self._render_scale(page), self._rotation)
        self._images.put(page, image)
        return image

    def _render_next(self) -> None:
        """Render one queued page, then give the UI a chance to breathe."""
        if self._session is None:
            return
        if self._zoom_glide.active:  # the scaled picture will do until the zoom has settled
            self._render_timer.start(40)
            return
        visible = self._visible_pages()
        wanted = [page for page in visible if not self._is_current(page, self._images.get(page))]
        if wanted:
            self._render_now(wanted[0])
            self.viewport().update()
        elif self._update_detail():
            self.viewport().update()
        else:
            # Prepare the neighbours, so turning the page is instant
            for page in (visible[-1] + 1, visible[0] - 1):
                if 0 <= page < self.page_count and not self._is_current(page, self._images.get(page)):
                    self._render_now(page)
                    break
            else:
                return
        self._render_timer.start(0)

    def _update_detail(self) -> bool:
        """At high zoom, render the visible part of the page at full resolution."""
        full = self._zoom * self.devicePixelRatioF()
        page = self._page_at(self.viewport().rect().center())
        if page is None or full <= self._render_scale(page) * 1.01:
            self._detail = None
            return False
        inverse, _ = self._transform(page).inverted()
        size = self._session.page_sizes[page]
        whole = QRectF(0, 0, size.width(), size.height())
        seen = inverse.mapRect(QRectF(self.viewport().rect())).intersected(whole)
        key = (page, full, self._rotation)
        if self._detail and self._detail[0] == key and self._detail[1].contains(seen):
            return False
        spare_x, spare_y = seen.width() * 0.2, seen.height() * 0.2
        clip = seen.adjusted(-spare_x, -spare_y, spare_x, spare_y).intersected(whole)
        self._detail = (key, clip, PageImage(self._session, page, full, self._rotation, clip))
        return True

    # ------------------------------------------------------------------
    # Painting
    # ------------------------------------------------------------------

    def paintEvent(self, event) -> None:
        painter = QPainter(self.viewport())
        painter.setRenderHints(QPainter.RenderHint.SmoothPixmapTransform | QPainter.RenderHint.Antialiasing)
        painter.fillRect(event.rect(), CANVAS_COLOR)
        if self._session is None:
            painter.end()
            return
        if self._tools.tool == "lens":
            self._paint_lens(painter)
            painter.end()
            return
        show_ink, dark = self._tools.drawings_visible, self._tools.dark_pages
        skip = tuple(self._preview)
        if self._editing:
            skip += (self._editing[1].uid,)
        stale = False
        for page in self._visible_pages():
            rect = self._page_rect(page)
            if not rect.adjusted(0, 0, 5, 5).intersects(QRectF(event.rect())):
                continue
            painter.fillRect(rect.translated(4, 4), QColor(0, 0, 0, 60))
            image = self._images.get(page)
            if image is not None and image.rotation == self._rotation:
                pixmap = image.pixmap(show_ink, skip, dark)
                painter.drawPixmap(rect, pixmap, QRectF(pixmap.rect()))
            else:
                painter.fillRect(rect, QColor(DARK_PAPER, DARK_PAPER, DARK_PAPER) if dark else QColor(255, 255, 255))
            stale = stale or not self._is_current(page, image)
            transform = self._transform(page)
            detail = self._detail
            if detail and detail[0] == (page, self._zoom * self.devicePixelRatioF(), self._rotation):
                pixmap = detail[2].pixmap(show_ink, skip, dark)
                painter.drawPixmap(transform.mapRect(detail[1]), pixmap, QRectF(pixmap.rect()))
            self._paint_overlays(painter, page, transform)
        if stale:
            if not self._render_timer.isActive():
                # While zooming, show the scaled picture and wait for a pause
                zooming = any(self._images.get(p) is not None for p in self._visible_pages())
                self._render_timer.start(60 if zooming else 0)
        elif not self._render_timer.isActive() and not self._action:
            self._render_timer.start(40)
        painter.end()

    def _paint_overlays(self, painter: QPainter, page: int, transform: QTransform) -> None:
        """Everything above the page: search hits, selections, live drawing."""
        for index, hit in enumerate(self._hits.get(page, ())):
            current = self._hit == (page, index)
            painter.fillRect(transform.mapRect(hit), QColor(255, 140, 0, 130) if current else QColor(255, 220, 0, 90))
        if self._text_range and self._text_range[0] == page:
            for rect in self._selected_text_rects():
                painter.fillRect(transform.mapRect(rect), QColor(0, 120, 212, 90))
        if page in self._session.bookmarks:
            self._paint_ribbon(painter, self._page_rect(page))
        if self._flash and self._flash[0] == page:
            area, strength = transform.mapRect(self._flash[1]).adjusted(-4, -4, 4, 4), self._flash[2]
            painter.setPen(QPen(QColor(255, 140, 0, int(230 * strength)), 2.5))
            painter.setBrush(QColor(255, 170, 0, int(70 * strength)))
            painter.drawRoundedRect(area, 4, 4)
        if self._snip and self._snip[0] == page:
            painter.setPen(QPen(SELECTION_COLOR, 1.6, Qt.PenStyle.DashLine))
            painter.setBrush(QColor(0, 120, 212, 30))
            painter.drawRect(transform.mapRect(self._snip[1]))
        painter.save()
        painter.setTransform(transform, True)
        if self._press_page == page and self._live is not None:
            self._paint_moving(painter, self._live)
        if self._selection_page == page:
            for item in self._preview.values():
                self._paint_moving(painter, item)
        painter.restore()
        if self._selection_page == page:
            self._paint_selection(painter, transform)
            if self._action == "band":
                painter.setPen(QPen(SELECTION_COLOR, 1))
                painter.setBrush(QColor(0, 120, 212, 40))
                painter.drawRect(transform.mapRect(self._band))

    def _paint_moving(self, painter: QPainter, item: InkItem) -> None:
        """A drawing that is not part of the page picture yet."""
        if self._tools.dark_pages:
            item.for_dark_paper().paint(painter)
        else:
            item.paint(painter, multiply=True)

    @staticmethod
    def _paint_ribbon(painter: QPainter, page: QRectF) -> None:
        """Bookmark ribbon in the corner of a page."""
        x, y = page.right() - 34, page.top()
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(QColor(200, 40, 40, 220))
        painter.drawPolygon(QPolygonF([
            QPointF(x, y), QPointF(x + 16, y), QPointF(x + 16, y + 30), QPointF(x + 8, y + 23), QPointF(x, y + 30),
        ]))

    def _paint_selection(self, painter: QPainter, transform: QTransform) -> None:
        items = self.selected_items()
        painter.setBrush(Qt.BrushStyle.NoBrush)
        for item in items:
            painter.setPen(QPen(SELECTION_COLOR, 1.2, Qt.PenStyle.DashLine))
            painter.drawRect(transform.mapRect(item.bounds()))
        if len(items) == 1:
            painter.setPen(QPen(SELECTION_COLOR, 1.2))
            painter.setBrush(QBrush(QColor(255, 255, 255)))
            for point in items[0].handles().values():
                painter.drawRect(QRectF(transform.map(point) - QPointF(4, 4), QSizeF(8, 8)))

    # Lens -----------------------------------------------------------------

    def _lens_layout(self) -> Tuple[QRectF, QRectF]:
        """Thumbnail and zoomed panel rectangles."""
        view = self.viewport().size()
        left = view.width() * 0.20
        size = self._view_size(self._page).scaled(
            QSizeF(max(1.0, left - 20), max(1.0, view.height() - 50)), Qt.AspectRatioMode.KeepAspectRatio
        )
        thumb = QRectF(10 + (left - 20 - size.width()) / 2, (view.height() - size.height()) / 2,
                       size.width(), size.height())
        panel = QRectF(left + 20, 45, view.width() - left - 40, view.height() - 65)
        return thumb, panel

    def _paint_lens(self, painter: QPainter) -> None:
        """Split view: the whole page on the left, a sharp close-up on the right."""
        thumb, panel = self._lens_layout()
        image = self._images.get(self._page)
        if image is None or image.rotation != self._rotation:
            image = self._render_now(self._page)
        painter.fillRect(QRectF(0, 0, panel.left() - 10, self.viewport().height()), QColor(50, 50, 50))
        pixmap = image.pixmap(self._tools.drawings_visible, dark=self._tools.dark_pages)
        painter.drawPixmap(thumb, pixmap, QRectF(pixmap.rect()))
        painter.setPen(QPen(QColor(100, 100, 100), 1))
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawRect(thumb)

        lens = self._tools.lens_zoom
        page_size = self._view_size(self._page) / self._zoom  # rotated page in points
        seen = QSizeF(min(page_size.width(), panel.width() / lens), min(page_size.height(), panel.height() / lens))
        x = min(max(self._lens_pos.x() * page_size.width() - seen.width() / 2, 0), page_size.width() - seen.width())
        y = min(max(self._lens_pos.y() * page_size.height() - seen.height() / 2, 0), page_size.height() - seen.height())
        # Rotated view rectangle back to page coordinates
        size = self._session.page_sizes[self._page]
        back = QTransform()
        back.translate(size.height() if self._rotation == 90 else size.width() if self._rotation == 180 else 0,
                       size.height() if self._rotation == 180 else size.width() if self._rotation == 270 else 0)
        back.rotate(self._rotation)
        clip = back.inverted()[0].mapRect(QRectF(QPointF(x, y), seen))
        scale = lens * self.devicePixelRatioF()
        key = (self._page, self._rotation, scale, round(clip.x(), 1), round(clip.y(), 1), round(clip.width(), 1))
        if self._lens_image is None or self._lens_image[0] != key:
            self._lens_image = (key, PageImage(self._session, self._page, scale, self._rotation, clip))
        pixmap = self._lens_image[1].pixmap(self._tools.drawings_visible, dark=self._tools.dark_pages)
        shown = QRectF(0, 0, seen.width() * lens, seen.height() * lens)
        shown.moveCenter(panel.center())
        painter.drawPixmap(shown, pixmap, QRectF(pixmap.rect()))
        painter.setPen(QPen(QColor(100, 100, 100), 2))
        painter.drawRect(shown)

        ratio = thumb.width() / page_size.width()
        painter.setPen(QPen(QColor(255, 100, 100), 2))
        painter.setBrush(QColor(255, 100, 100, 50))
        painter.drawRect(QRectF(thumb.x() + x * ratio, thumb.y() + y * ratio,
                                seen.width() * ratio, seen.height() * ratio))
        painter.setPen(QColor(200, 200, 200))
        painter.drawText(QPointF(panel.left(), 28), f"Zoom: {lens:.0f}x   Click or drag on the page, scroll to zoom")

    def _move_lens(self, pos: QPoint) -> None:
        thumb, _ = self._lens_layout()
        self._lens_pos = QPointF(
            min(max((pos.x() - thumb.x()) / thumb.width(), 0), 1),
            min(max((pos.y() - thumb.y()) / thumb.height(), 0), 1),
        )
        self.viewport().update()

    # ------------------------------------------------------------------
    # Tools
    # ------------------------------------------------------------------

    def _on_tool_changed(self, tool: str) -> None:
        self._finish_editor()
        if self._session and tool == "highlighter" and self._text_range:
            self.mark_selection("highlight")
        if tool != "select":
            self._clear_selection()
        self._text_range = None
        self._selection_bar.hide()
        self._update_cursor()
        self.viewport().update()

    def _on_style_changed(self, prop: str) -> None:
        """Color or width chosen while something is selected: apply it."""
        items = self.selected_items()
        if not items or self._session is None:
            return
        self.apply_style(prop, self._tools.style())

    def apply_style(self, prop: str, style: Dict) -> None:
        chosen = set(self._selected)

        def restyled(item: InkItem) -> InkItem:
            if item.uid not in chosen:
                return item
            if prop == "stroke" and style["stroke"]:
                color = QColor(style["stroke"])
                if item.kind in ("highlighter", "markup"):
                    color.setAlpha(QColor(item.color).alpha())
                return item.replace(color=color_str(color))
            if prop == "fill" and (item.kind in BOX_KINDS or item.kind == "note"):
                color = QColor(style["fill"])
                if item.kind == "note":
                    color.setAlpha(255)
                return item.replace(fill=color_str(color))
            if prop == "width":
                if item.kind in TEXT_KINDS:
                    return item.replace(font_size=float(style["width"])).fitted()
                if item.kind != "markup":
                    return item.replace(width=float(style["width"]))
            return item

        page = self._selection_page
        self._session.edit(page, [restyled(item) for item in self._session.items(page)], "Change Style")

    def _update_cursor(self, pos: Optional[QPoint] = None) -> None:
        tool = self._tools.tool
        view = self.viewport()
        if self._action == "pan":
            view.setCursor(Qt.CursorShape.ClosedHandCursor)
        elif tool == "hand" or self._space_held:
            view.setCursor(Qt.CursorShape.OpenHandCursor)
        elif tool == "eraser":
            view.setCursor(eraser_cursor())
        elif tool == "text":
            view.setCursor(Qt.CursorShape.IBeamCursor)
        elif tool != "select":
            view.setCursor(Qt.CursorShape.CrossCursor)
        elif pos is None or self._session is None:
            view.setCursor(Qt.CursorShape.ArrowCursor)
        else:
            view.setCursor(self._hover_cursor(pos))

    def _hover_cursor(self, pos: QPoint) -> Qt.CursorShape:
        page = self._page_at(pos)
        if page is None:
            return Qt.CursorShape.ArrowCursor
        if self._handle_at(pos):
            return Qt.CursorShape.SizeFDiagCursor
        point = self._to_page(page, pos)
        item = self._item_at(page, point)
        if item is not None and item.kind != "markup":
            return Qt.CursorShape.SizeAllCursor
        if any(area.contains(point) for area, _, _ in self._links(page)):
            return Qt.CursorShape.PointingHandCursor
        if self._char_at(page, point, strict=True) is not None:
            return Qt.CursorShape.IBeamCursor
        return Qt.CursorShape.ArrowCursor

    def _links(self, page: int):
        cached = getattr(self, "_link_cache", None)
        if cached is None or cached[0] != page:
            self._link_cache = cached = (page, self._session.links(page))
        return cached[1]

    # Mouse ----------------------------------------------------------------

    def mousePressEvent(self, event) -> None:
        if self._session is None:
            return
        self._finish_editor()
        self._zoom_glide.finish()
        self._scroll_glide.stop()
        pos = event.position().toPoint()
        self._press = self._last_mouse = pos
        tool = self._tools.tool
        if event.button() == Qt.MouseButton.MiddleButton or (
            event.button() == Qt.MouseButton.LeftButton and (tool == "hand" or self._space_held)
        ):
            self._action = "pan"
            self._link = self._link_at(pos) if tool == "hand" else None
            self._update_cursor()
            return
        if event.button() != Qt.MouseButton.LeftButton:
            event.ignore()  # the window uses the back and forward buttons
            return
        if tool == "lens":
            thumb, _ = self._lens_layout()
            if thumb.contains(QPointF(pos)):
                self._action = "lens"
                self._move_lens(pos)
            return
        page = self._page_at(pos)
        if page is None:
            self._clear_selection()
            self._set_text_range(None)
            return
        self._press_page = page
        self._press_point = point = self._to_page(page, pos)
        radius = 1.0 / self._zoom
        if tool in ("draw", "highlighter"):
            self._action = "draw"
            self._live = InkItem(
                "pen" if tool == "draw" else "highlighter", [(point.x(), point.y())],
                color=color_str(self._tools.stroke()), width=self._tools.width(),
            )
            self.viewport().update()
        elif tool in SHAPES:
            self._action = "draw"
            self._live = InkItem(
                tool, [(point.x(), point.y())] * 2, color=color_str(self._tools.stroke()),
                fill=color_str(self._tools.fill()), width=self._tools.width(),
            )
        elif tool == "eraser":
            self._action = "erase"
            self._session.begin_live(page)
            self._erase(pos)
        elif tool == "snip":
            self._action = "snip"
            self._snip = (page, QRectF(point, point))
        elif tool in TEXT_KINDS:
            existing = self._item_at(page, point)
            if existing is not None and existing.kind in TEXT_KINDS:
                self._edit_text(page, existing)
            else:
                self._new_text(page, point, tool)
        elif tool == "select":
            self._press_select(event, page, point, 5 * radius)

    def _press_select(self, event, page: int, point: QPointF, _radius: float) -> None:
        pos = event.position().toPoint()
        handle = self._handle_at(pos)
        if handle:
            self._action, self._handle = "resize", handle
            self._start_preview()
            return
        limit = QApplication.doubleClickInterval() * 1.5
        repeat = self._word_click is not None and event.timestamp() - self._word_click < limit
        self._word_click = None
        item = self._item_at(page, point)
        shift = bool(event.modifiers() & (Qt.KeyboardModifier.ShiftModifier | Qt.KeyboardModifier.ControlModifier))
        if item is not None and item.kind != "markup":
            self._set_text_range(None)
            if page != self._selection_page:
                self._clear_selection()
            self._selection_page = page
            if shift:
                self._selected = [u for u in self._selected if u != item.uid] if item.uid in self._selected \
                    else self._selected + [item.uid]
            elif item.uid not in self._selected:
                self._selected = [item.uid]
            self._action = "click"
            self.viewport().update()
            self.state_changed.emit()
            return
        self._link = self._link_at(pos)
        char = self._char_at(page, point, strict=True)
        if repeat and char is not None:
            self._select_line(page, char)  # third click
            return
        if not shift:
            self._clear_selection()
        self._set_text_range(None)
        self._selection_page = page
        if item is not None:  # text markup: a click selects it, a drag selects text
            self._selected = [item.uid]
            self.state_changed.emit()
        if char is not None:
            self._action = "text"
            self._text_anchor = char
        elif item is None:
            self._action = "band"
            self._band = QRectF(point, point)
        self.viewport().update()

    def mouseMoveEvent(self, event) -> None:
        if self._session is None:
            return
        pos = event.position().toPoint()
        action = self._action
        if not action:
            if self._tools.tool == "select":
                self._update_cursor(pos)
            return
        if action == "pan":
            delta = pos - self._last_mouse
            self.horizontalScrollBar().setValue(self.horizontalScrollBar().value() - delta.x())
            self.verticalScrollBar().setValue(self.verticalScrollBar().value() - delta.y())
        elif action == "lens":
            self._move_lens(pos)
        elif action == "draw":
            self._extend_live(pos, event.modifiers())
        elif action == "erase":
            self._erase(pos)
        elif action == "click" and (pos - self._press).manhattanLength() >= 4:
            self._action = "move"
            self._start_preview()
        elif action == "text":
            self._drag_text_selection(pos)
        elif action == "band":
            self._band = QRectF(self._press_point, self._to_page(self._press_page, pos)).normalized()
            self.viewport().update()
        elif action == "snip":
            corner = self._to_page(self._press_page, pos, clamp=True)
            self._snip = (self._press_page, QRectF(self._press_point, corner).normalized())
            self.viewport().update()
        if self._action in ("move", "resize"):
            self._drag_preview(pos, event.modifiers())
        self._last_mouse = pos

    def mouseReleaseEvent(self, event) -> None:
        if self._session is None or not self._action:
            return
        pos = event.position().toPoint()
        action, self._action = self._action, ""
        moved = (pos - self._press).manhattanLength() >= 4
        if action == "draw":
            self._finish_live()
        elif action == "erase":
            self._session.end_live("Erase")
        elif action in ("move", "resize"):
            preview, self._preview = self._preview, {}
            page = self._selection_page
            items = [preview.get(item.uid, item) for item in self._session.items(page)]
            self._session.edit(page, items, "Move" if action == "move" else "Resize")
        elif action == "band":
            self._selected = [
                item.uid for item in self._session.items(self._press_page)
                if self._band.contains(item.rect()) and self._band.width() > 2
            ]
            self.state_changed.emit()
        elif action == "text" and self._text_range:
            self._place_selection_bar(show=True)
        elif action == "snip":
            self._offer_snip(event.globalPosition().toPoint())
        if self._link and not moved:
            self._follow_link(self._link)
        self._link = None
        self._update_cursor(pos)
        self.viewport().update()

    def mouseDoubleClickEvent(self, event) -> None:
        if self._session is None or event.button() != Qt.MouseButton.LeftButton or self._tools.tool != "select":
            self.mousePressEvent(event)
            return
        page = self._page_at(event.position())
        if page is None:
            return
        point = self._to_page(page, event.position())
        item = self._item_at(page, point)
        if item is not None and item.kind in TEXT_KINDS:
            self._action = ""
            self._edit_text(page, item)
            return
        char = self._char_at(page, point, strict=True)
        if char is not None:
            self._select_word(page, char)
            self._word_click = event.timestamp()

    def _extend_live(self, pos: QPoint, modifiers) -> None:
        if self._live is None:
            return
        item, page = self._live, self._press_page
        point = self._to_page(page, pos, clamp=True)
        before = item.bounds()
        straight = bool(modifiers & Qt.KeyboardModifier.ShiftModifier)
        if item.kind in PATH_KINDS:
            if straight:
                end = constrain_end("line", self._press_point, point)
                self._live = item.replace(points=[item.points[0], (end.x(), end.y())])
            else:
                self._live = item.replace(points=item.points + [(point.x(), point.y())])
                # Only the area around the last few points changes
                tail = item.replace(points=self._live.points[-4:])
                before = tail.bounds()
        else:
            end = constrain_end(item.kind, self._press_point, point) if straight else point
            self._live = item.replace(points=[item.points[0], (end.x(), end.y())])
        after = before if item.kind in PATH_KINDS and not straight else self._live.bounds()
        self.viewport().update(self._screen_rect(page, before.united(after)))

    def _screen_rect(self, page: int, rect: QRectF) -> QRect:
        return self._transform(page).mapRect(rect).toAlignedRect().adjusted(-3, -3, 3, 3)

    def _finish_live(self) -> None:
        item, self._live = self._live, None
        if item is None:
            return
        rect = item.rect()
        if item.kind in PATH_KINDS:
            item = item.replace(points=simplify_points(item.points, 0.4 / self._zoom))
        elif max(rect.width(), rect.height()) * self._zoom < 4:
            return  # a click, not a drag
        self._session.add(self._press_page, item)

    def _erase(self, pos: QPoint) -> None:
        # Also between mouse events, so that fast strokes do not skip anything
        delta = pos - self._last_mouse
        steps = max(1, int(max(abs(delta.x()), abs(delta.y())) / ERASER_RADIUS))
        for step in range(1, steps + 1):
            position = QPointF(self._last_mouse) + QPointF(delta) * (step / steps)
            page = self._page_at(position)
            if page is None:
                continue
            result = erase_items(
                self._session.items(page), self._to_page(page, position),
                ERASER_RADIUS / self._zoom, self._tools.partial_eraser,
            )
            if result is not None:
                self._session.set_live(page, result)

    # Selected drawings ------------------------------------------------------

    def _item_at(self, page: int, point: QPointF) -> Optional[InkItem]:
        if not self._tools.drawings_visible:
            return None
        for item in reversed(self._session.items(page)):
            if item.hit(point, 4 / self._zoom):
                return item
        return None

    def _handle_at(self, pos: QPoint) -> str:
        items = self.selected_items()
        if len(items) != 1:
            return ""
        transform = self._transform(self._selection_page)
        for name, point in items[0].handles().items():
            if (transform.map(point) - QPointF(pos)).manhattanLength() <= 10:
                return name
        return ""

    def selected_items(self) -> List[InkItem]:
        if self._session is None or not self._selected:
            return []
        chosen = set(self._selected)
        return [
            self._preview.get(item.uid, item)
            for item in self._session.items(self._selection_page) if item.uid in chosen
        ]

    def _clear_selection(self) -> None:
        if self._selected:
            self._selected = []
            self.viewport().update()
            self.state_changed.emit()

    def select_items(self, page: int, uids: List[str]) -> None:
        """Select drawings and bring them into view."""
        self._tools.set_tool("select")
        self._selection_page, self._selected = page, list(uids)
        items = self.selected_items()
        if items:
            self._ensure_visible(page, items[0].bounds())
            self._selection_page, self._selected = page, list(uids)
        self.viewport().update()
        self.state_changed.emit()

    def _start_preview(self) -> None:
        self._originals = {item.uid: item for item in self.selected_items()}
        self._preview = dict(self._originals)

    def _drag_preview(self, pos: QPoint, modifiers) -> None:
        point = self._to_page(self._selection_page, pos)
        delta = point - self._press_point
        if self._action == "move":
            self._preview = {u: i.translated(delta.x(), delta.y()) for u, i in self._originals.items()}
        else:
            for uid, item in self._originals.items():
                target = item.handles()[self._handle] + delta
                if modifiers & Qt.KeyboardModifier.ShiftModifier and item.kind in LINE_KINDS:
                    other = item.handles()["start" if self._handle == "end" else "end"]
                    target = constrain_end("line", other, target)
                self._preview[uid] = item.with_handle(self._handle, target)
        self.viewport().update()

    def delete_selection(self) -> None:
        if not self._selected:
            return
        chosen, page = set(self._selected), self._selection_page
        self._clear_selection()
        self._session.edit(page, [i for i in self._session.items(page) if i.uid not in chosen], "Delete")

    def _nudge(self, dx: float, dy: float) -> None:
        chosen, page = set(self._selected), self._selection_page
        self._session.edit(page, [
            item.translated(dx, dy) if item.uid in chosen and item.kind != "markup" else item
            for item in self._session.items(page)
        ], "Move")

    def _reorder(self, to_front: bool) -> None:
        chosen, page = set(self._selected), self._selection_page
        items = self._session.items(page)
        inside = [i for i in items if i.uid in chosen]
        others = [i for i in items if i.uid not in chosen]
        self._session.edit(page, others + inside if to_front else inside + others, "Change Order")

    def clear_page(self) -> None:
        """Remove all drawings on the current page (can be undone)."""
        if self._session.items(self._page):
            self._clear_selection()
            self._session.edit(self._page, [], "Clear Page")

    # Text boxes and notes ----------------------------------------------------

    def _new_text(self, page: int, point: QPointF, kind: str, text: str = "") -> None:
        size = self._session.page_sizes[page]
        width, height = (150.0, 80.0) if kind == "note" else (220.0, 24.0)
        width, height = min(width, size.width()), min(height, size.height())
        x = min(point.x(), size.width() - width)
        y = min(point.y(), size.height() - height)
        style = self._tools.style(kind)
        item = InkItem(
            kind, [(x, y), (x + width, y + height)],
            color=style["stroke"] or "#ff1e1e1e", fill=style["fill"], width=1,
            font_size=float(style["width"]), text=text,
        ).fitted()
        self._edit_text(page, item, is_new=True)

    def _edit_text(self, page: int, item: InkItem, is_new: bool = False) -> None:
        self._finish_editor()
        if item.collapsed:
            item = item.replace(style="")
        self._clear_selection()
        self._editing = (page, item, is_new)
        editor = InlineTextEditor(self.viewport(), item, self._zoom)
        editor.finished.connect(self._on_text_finished)
        self._editor = editor
        self._place_editor()
        editor.show()
        editor.setFocus()
        if not is_new:
            editor.selectAll()
        self.viewport().update()

    def _place_editor(self) -> None:
        if self._editor is None or self._editing is None or self._session is None:
            return
        page, item, _ = self._editing
        rect = self._transform(page).mapRect(item.rect())
        height = max(rect.height() + 6, item.font_size * self._zoom * 1.6)
        self._editor.setGeometry(int(rect.x()) - 2, int(rect.y()) - 2, int(rect.width()) + 4, int(height))

    def _finish_editor(self) -> None:
        if self._editor is not None:
            self._editor.finish()

    def _on_text_finished(self, text: str) -> None:
        editor, self._editor = self._editor, None
        (page, item, is_new), self._editing = self._editing, None
        if editor is not None:
            editor.hide()
            editor.deleteLater()
        items = self._session.items(page)
        if is_new and text.strip():
            self._session.edit(page, items + [item.replace(text=text).fitted()], "Add Text")
        elif not is_new and not text.strip():
            self._session.edit(page, [i for i in items if i.uid != item.uid], "Delete Text")
        elif not is_new:
            changed = item.replace(text=text).fitted()
            if any(i.uid == item.uid and i.to_dict() != changed.to_dict() for i in items):
                self._session.edit(page, [changed if i.uid == item.uid else i for i in items], "Edit Text")
        self.setFocus()
        self.viewport().update()

    # Text selection ------------------------------------------------------------

    def _char_at(self, page: int, point: QPointF, strict: bool) -> Optional[int]:
        """Index of the character nearest to a point; if strict, only one directly under it."""
        index = self._session.char_near(page, point.x(), point.y())
        if index is None or not strict:
            return index
        char = self._session.chars(page)[index]
        inside = char.x0 <= point.x() <= char.x1 and char.y0 <= point.y() <= char.y1
        return index if inside else None

    def _set_text_range(self, value: Optional[Tuple[int, int, int]]) -> None:
        if value != self._text_range:
            self._text_range = value
            self.viewport().update()
            self.state_changed.emit()
        if value is None:
            self._selection_bar.hide()

    def _drag_text_selection(self, pos: QPoint) -> None:
        char = self._char_at(self._press_page, self._to_page(self._press_page, pos), strict=False)
        if char is not None and (self._text_range or (pos - self._press).manhattanLength() >= 4):
            self._selected = []
            first, last = sorted((self._text_anchor, char))
            self._set_text_range((self._press_page, first, last))

    def _select_word(self, page: int, index: int) -> None:
        chars = self._session.chars(page)
        line = chars[index].line

        def belongs(i: int) -> bool:
            return 0 <= i < len(chars) and chars[i].line == line and (chars[i].text.isalnum() or chars[i].text in "_'-")

        first = last = index
        while belongs(first - 1) and belongs(index):
            first -= 1
        while belongs(last + 1) and belongs(index):
            last += 1
        self._set_text_range((page, first, last))
        self._place_selection_bar(show=True)

    def _select_line(self, page: int, index: int) -> None:
        chars = self._session.chars(page)
        same = [i for i, char in enumerate(chars) if char.line == chars[index].line]
        self._set_text_range((page, same[0], same[-1]))
        self._place_selection_bar(show=True)

    def selected_text(self) -> str:
        if not self._text_range:
            return ""
        page, first, last = self._text_range
        chars = self._session.chars(page)[first:last + 1]
        parts: List[str] = []
        for previous, char in zip([None] + chars[:-1], chars):
            if previous is not None and previous.line != char.line:
                parts.append("\n")
            parts.append(char.text)
        return "".join(parts)

    def _selected_text_rects(self) -> List[QRectF]:
        """One rectangle per selected line."""
        page, first, last = self._text_range
        lines: Dict[int, QRectF] = {}
        for char in self._session.chars(page)[first:last + 1]:
            rect = QRectF(char.x0, char.y0, char.x1 - char.x0, char.y1 - char.y0)
            lines[char.line] = lines[char.line].united(rect) if char.line in lines else rect
        return list(lines.values())

    def _place_selection_bar(self, show: bool = False) -> None:
        if not self._text_range or not (show or self._selection_bar.isVisible()):
            return
        rects = self._selected_text_rects()
        if not rects:
            return
        area = self._transform(self._text_range[0]).mapRect(rects[-1])
        self._selection_bar.adjustSize()
        view, bar = self.viewport().rect(), self._selection_bar.size()
        x = min(max(4, int(area.right()) - bar.width() // 2), max(4, view.width() - bar.width() - 4))
        y = int(area.bottom()) + 8
        if y + bar.height() > view.height():
            y = max(4, int(area.top()) - bar.height() - 8)
        self._selection_bar.move(x, y)
        self._selection_bar.show()
        self._selection_bar.raise_()

    def mark_selection(self, style: str) -> None:
        """Highlight, underline or strike out the selected text."""
        if not self._text_range:
            return
        page = self._text_range[0]
        color = self._tools.stroke("highlighter") if style == "highlight" else self._tools.stroke("draw")
        rects = [(r.x(), r.y(), r.width(), r.height()) for r in self._selected_text_rects()]
        item = InkItem("markup", color=color_str(color), style=style, rects=rects, text=self.selected_text())
        self._set_text_range(None)
        self._session.add(page, item, style.title())

    def note_from_selection(self) -> None:
        """Start a sticky note next to the selected text and highlight it."""
        if not self._text_range:
            return
        page = self._text_range[0]
        last = self._selected_text_rects()[-1]
        self.mark_selection("highlight")
        self._new_text(page, QPointF(last.right() + 10, last.top()), "note")

    # Pieces for whiteboards ----------------------------------------------------

    def _excerpt(self, page: int, area: QRectF, **content) -> Dict[str, Any]:
        """A piece of this PDF together with where it comes from."""
        source = {
            "path": str(self._session.path), "doc": self._session.document_id, "page": page,
            "rect": [round(v, 1) for v in (area.x(), area.y(), area.width(), area.height())],
        }
        return {"source": source, **content}

    def selection_to_board(self) -> None:
        """Put the selected text on a whiteboard and mark it here."""
        if not self._text_range:
            return
        page, text = self._text_range[0], self.selected_text()
        area = QRectF()
        for rect in self._selected_text_rects():
            area = area.united(rect)
        self.mark_selection("highlight")
        self.excerpt_requested.emit(self._excerpt(page, area, text=text))

    def region_picture(self, page: int, area: QRectF, dpi: int = 220) -> QPixmap:
        return PageImage(self._session, page, dpi / 72, self._rotation, area).pixmap()

    def _offer_snip(self, position: QPoint) -> None:
        """What to do with the area that was just framed."""
        page, area = self._snip
        if min(area.width(), area.height()) * self._zoom < 6:
            self._snip = None
            return
        menu = QMenu(self)
        menu.addAction("Send to Whiteboard", lambda: self.excerpt_requested.emit(
            self._excerpt(page, area, image=self.region_picture(page, area).toImage())))
        menu.addAction("Copy as Picture", lambda: self._copy_region(page, area))
        text = self._session.region_text(page, area)
        menu.addAction("Copy Text", lambda: QGuiApplication.clipboard().setText(text)).setEnabled(bool(text))
        menu.addAction("Save as Picture...", lambda: self._save_region(page, area))
        menu.exec(position)
        self._snip = None
        self.viewport().update()

    def _copy_region(self, page: int, area: QRectF) -> None:
        QGuiApplication.clipboard().setPixmap(self.region_picture(page, area))
        self.status_message.emit("Picture copied")

    def _save_region(self, page: int, area: QRectF) -> None:
        start = self._session.path.with_name(f"{self._session.path.stem} p{page + 1}.png")
        name, _ = QFileDialog.getSaveFileName(self, "Save Picture", str(start), "Pictures (*.png)")
        if name:
            self.region_picture(page, area).save(str(Path(name).with_suffix(".png")))
            self.status_message.emit(f"Saved {name}")

    def _link_at(self, pos) -> Optional[tuple]:
        page = self._page_at(pos)
        if page is None:
            return None
        point = self._to_page(page, pos)
        return next((link for link in self._links(page) if link[0].contains(point)), None)

    def _follow_link(self, link: tuple) -> None:
        _, target, uri = link
        if target is not None:
            self.go_to_page(target)
        elif uri.lower().startswith(("http://", "https://", "mailto:")):
            QDesktopServices.openUrl(QUrl(uri))

    # ------------------------------------------------------------------
    # Editing commands
    # ------------------------------------------------------------------

    def can_undo(self) -> bool:
        return bool(self._session and self._session.undo_stack.canUndo())

    def can_redo(self) -> bool:
        return bool(self._session and self._session.undo_stack.canRedo())

    def undo(self) -> None:
        self._finish_editor()
        self._run_history(self._session.undo_stack.undo)

    def redo(self) -> None:
        self._finish_editor()
        self._run_history(self._session.undo_stack.redo)

    def _run_history(self, step) -> None:
        """Undo or redo, then show the page where something changed."""
        touched: List[int] = []

        def remember(page: int) -> None:
            touched.append(page)

        self._session.page_changed.connect(remember)
        step()
        self._session.page_changed.disconnect(remember)
        if touched and touched[0] not in self._visible_pages():
            self.go_to_page(touched[0])

    def _on_undo_index_changed(self, _index: int) -> None:
        self.state_changed.emit()

    def _on_page_edited(self, page: int) -> None:
        if page == self._selection_page and self._selected:
            existing = {item.uid for item in self._session.items(page)}
            self._selected = [uid for uid in self._selected if uid in existing]
        self.viewport().update()

    def copy(self) -> None:
        if self._editor is not None:
            self._editor.copy()
            return
        if self._text_range:
            QGuiApplication.clipboard().setText(self.selected_text())
            self.status_message.emit("Text copied")
            return
        items = self.selected_items()
        if items:
            mime = QMimeData()
            mime.setData(INK_MIME, json.dumps([item.to_dict() for item in items]).encode())
            text = "\n".join(item.text for item in items if item.text)
            if text:
                mime.setText(text)
            QGuiApplication.clipboard().setMimeData(mime)
            self.status_message.emit(f"{len(items)} item(s) copied")

    def cut(self) -> None:
        if self._editor is not None:
            self._editor.cut()
        elif self._selected:
            self.copy()
            self.delete_selection()

    def paste(self) -> None:
        if self._editor is not None:
            self._editor.paste()
            return
        mime = clipboard_data()
        page = self._page
        if mime.hasFormat(INK_MIME):
            items = [InkItem.from_dict(d, new_uid=True) for d in json.loads(bytes(mime.data(INK_MIME)))]
            if not items:
                return
            bounds = QRectF()
            for item in items:
                bounds = bounds.united(item.rect())
            # At the mouse if it is over a page, otherwise slightly offset
            cursor = self.viewport().mapFromGlobal(QCursor.pos())
            under = self._page_at(cursor) if self.viewport().rect().contains(cursor) else None
            size = self._session.page_sizes[page if under is None else under]
            if under is not None:
                page = under
                target = self._to_page(page, cursor) - QPointF(bounds.width() / 2, bounds.height() / 2)
            else:
                target = bounds.topLeft() + QPointF(12, 12)
            x = max(0.0, min(target.x(), size.width() - bounds.width()))
            y = max(0.0, min(target.y(), size.height() - bounds.height()))
            items = [item.translated(x - bounds.x(), y - bounds.y()) for item in items]
            self._session.edit(page, self._session.items(page) + items, "Paste")
            self.select_items(page, [item.uid for item in items])
        elif mime.hasText():
            inverse_center = self._to_page(page, self.viewport().rect().center(), clamp=True)
            self._new_text(page, inverse_center, "note", mime.text())

    def select_all(self) -> None:
        """All text on the page; with nothing to select, all drawings."""
        if self._editor is not None:
            self._editor.selectAll()
            return
        chars = self._session.chars(self._page)
        self._tools.set_tool("select")
        if chars:
            self._set_text_range((self._page, 0, len(chars) - 1))
            self._place_selection_bar(show=True)
        else:
            self._selection_page = self._page
            self._selected = [item.uid for item in self._session.items(self._page)]
            self.viewport().update()

    # ------------------------------------------------------------------
    # Pages of the file
    # ------------------------------------------------------------------

    def insert_page(self, style: str = "blank") -> None:
        """Insert an empty page after the current one."""
        if self._confirm_file_change("Insert an empty page after this one?"):
            index = self._page + 1
            self._change_file(lambda: self._session.insert_page(index, style))
            self.go_to_page(index)

    def delete_page(self) -> None:
        if self._confirm_file_change(f"Delete page {self._page + 1}? This cannot be undone."):
            self._change_file(lambda: self._session.delete_page(self._page))

    def _confirm_file_change(self, question: str) -> bool:
        reply = QMessageBox.question(
            self, "Change PDF", f"{question}\n\nThis changes the file '{self._session.path.name}' itself."
        )
        return reply == QMessageBox.StandardButton.Yes

    def _change_file(self, change) -> None:
        self._finish_editor()
        try:
            change()
        except Exception as error:
            QMessageBox.critical(self, "Change PDF", f"The PDF could not be changed:\n{error}")

    # ------------------------------------------------------------------
    # Finding
    # ------------------------------------------------------------------

    def find(self, text: str, backward: bool = False) -> None:
        step = -1 if backward else 1
        if text != self._find_term:
            self.clear_find()
            self._find_term = text
            if not text:
                return
            order = range(self.page_count)
            self._find_queue = deque([*order[self._page:], *order[:self._page]])
            self._find_step = step
            self._find_timer.start(0)
        else:
            self._go_to_hit(step)

    def clear_find(self) -> None:
        self._find_timer.stop()
        self._find_queue.clear()
        self._find_term = ""
        self._hits.clear()
        self._hit = None
        self.viewport().update()

    def _scan_for_matches(self) -> None:
        for _ in range(4):
            if not self._find_queue:
                break
            page = self._find_queue.popleft()
            hits = self._session.find_on_page(page, self._find_term)
            if hits:
                self._hits[page] = hits
                if self._find_step:
                    step, self._find_step = self._find_step, 0
                    self._go_to_hit(step)
        if not self._find_queue:
            self._find_timer.stop()
            self._report_hits()
            self.viewport().update()

    def _go_to_hit(self, step: int) -> None:
        flat = [(page, index) for page in sorted(self._hits) for index in range(len(self._hits[page]))]
        if not flat:
            if self._find_queue:
                self._find_step = step
            else:
                self._report_hits()
            return
        if self._hit in flat:
            self._hit = flat[(flat.index(self._hit) + step) % len(flat)]
        else:
            self._hit = next((hit for hit in flat if hit[0] >= self._page), flat[0])
        page, index = self._hit
        self._ensure_visible(page, self._hits[page][index])
        self._report_hits()

    def _report_hits(self) -> None:
        total = sum(len(hits) for hits in self._hits.values())
        if not total:
            self.status_message.emit(f"'{self._find_term}' was not found")
            return
        flat = [(page, index) for page in sorted(self._hits) for index in range(len(self._hits[page]))]
        position = flat.index(self._hit) + 1 if self._hit in flat else 1
        more = "+" if self._find_queue else ""
        self.status_message.emit(f"Match {position} of {total}{more}")

    # ------------------------------------------------------------------
    # Other events
    # ------------------------------------------------------------------

    def wheelEvent(self, event) -> None:
        if self._session is None:
            return
        delta = event.pixelDelta() if not event.pixelDelta().isNull() else event.angleDelta() / 2
        angle = event.angleDelta().y()
        if self._tools.tool == "lens" and angle:
            self._tools.lens_zoom = max(1.0, min(12.0, self._tools.lens_zoom + (1 if angle > 0 else -1)))
            self.viewport().update()
            return
        if event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            if angle:
                # Small steps come from touchpads, which are smooth on their own
                change = self.zoom_to if abs(angle) >= 60 else self.set_zoom
                change(self.zoom_target * 1.0015 ** angle, event.position().toPoint())
            return
        self._zoom_glide.finish()
        dx, dy = delta.x(), delta.y()
        if event.modifiers() & Qt.KeyboardModifier.ShiftModifier and not dx:
            dx, dy = dy, 0
        if dx:
            self.horizontalScrollBar().setValue(self.horizontalScrollBar().value() - dx)
        if not dy:
            return
        bar = self.verticalScrollBar()
        before = self._scroll_position()
        target = max(0, min(before - dy, bar.maximum()))
        if self._mode == "continuous" or target != before:
            self._overscroll = 0
            self._scroll_to(target, smooth=event.pixelDelta().isNull())
            return
        # Single page: scrolling past the edge turns the page
        self._overscroll = self._overscroll + dy if self._overscroll * dy > 0 else dy
        needed = 50 if bar.maximum() == 0 else 110
        if abs(self._overscroll) >= needed:
            step = -1 if self._overscroll > 0 else 1
            self._overscroll = 0
            if 0 <= self._page + step < self.page_count:
                self.go_to_page(self._page + step, bottom=step < 0)

    def viewportEvent(self, event) -> bool:
        if event.type() == QEvent.Type.NativeGesture and self._session is not None:
            if event.gestureType() == Qt.NativeGestureType.ZoomNativeGesture:
                self.set_zoom(self._zoom * (1 + event.value()), event.position().toPoint())
                return True
        return super().viewportEvent(event)

    def keyPressEvent(self, event) -> None:
        key = event.key()
        arrows = {
            Qt.Key.Key_Left: (-1, 0), Qt.Key.Key_Right: (1, 0),
            Qt.Key.Key_Up: (0, -1), Qt.Key.Key_Down: (0, 1),
        }
        if key == Qt.Key.Key_Space and not event.isAutoRepeat():
            self._space_held = True
            self._update_cursor()
        elif key in (Qt.Key.Key_Delete, Qt.Key.Key_Backspace):
            self.delete_selection()
        elif key == Qt.Key.Key_Escape:
            if not self.cancel():
                super().keyPressEvent(event)
        elif key in arrows and self._selected:
            step = 10 if event.modifiers() & Qt.KeyboardModifier.ShiftModifier else 1
            self._nudge(arrows[key][0] * step, arrows[key][1] * step)
        elif key == Qt.Key.Key_Left:
            self.go_to_previous_page()
        elif key == Qt.Key.Key_Right:
            self.go_to_next_page()
        elif key == Qt.Key.Key_Up:
            self._scroll_to(self._scroll_position() - 60, duration=110)
        elif key == Qt.Key.Key_Down:
            self._scroll_to(self._scroll_position() + 60, duration=110)
        elif key in (Qt.Key.Key_Return, Qt.Key.Key_Enter) and len(self._selected) == 1:
            item = self.selected_items()[0]
            if item.kind in TEXT_KINDS:
                self._edit_text(self._selection_page, item)
        else:
            super().keyPressEvent(event)

    def keyReleaseEvent(self, event) -> None:
        if event.key() == Qt.Key.Key_Space and not event.isAutoRepeat():
            self._space_held = False
            self._update_cursor()
        super().keyReleaseEvent(event)

    def cancel(self) -> bool:
        """Cancel the current action or selection. False if there was none."""
        active = bool(self._action or self._selected or self._text_range or self._hits)
        if self._action == "erase":
            self._session.end_live("Erase")
        self._action = ""
        self._live = self._snip = None
        self._preview = {}
        self._set_text_range(None)
        self._clear_selection()
        self.clear_find()
        return active

    def focusOutEvent(self, event) -> None:
        self._space_held = False
        self._update_cursor()
        super().focusOutEvent(event)

    def resizeEvent(self, event) -> None:
        super().resizeEvent(event)
        self._relayout()

    def contextMenuEvent(self, event) -> None:
        if self._session is None:
            return
        page = self._page_at(event.pos())
        menu = QMenu(self)
        if self._text_range:
            menu.addAction("Copy", self.copy)
            menu.addAction("Highlight", lambda: self.mark_selection("highlight"))
            menu.addAction("Underline", lambda: self.mark_selection("underline"))
            menu.addAction("Strikeout", lambda: self.mark_selection("strikeout"))
            menu.addAction("Add Note", self.note_from_selection)
            menu.addAction("Send to Whiteboard", self.selection_to_board)
            menu.addSeparator()
        elif page is not None:
            point = self._to_page(page, event.pos())
            item = self._item_at(page, point)
            if item is not None:
                if item.uid not in self._selected or page != self._selection_page:
                    self._selection_page, self._selected = page, [item.uid]
                    self.viewport().update()
                self._fill_item_menu(menu, page, item)
                menu.addSeparator()
            else:
                menu.addAction("Add Note Here", lambda: self._new_text(page, point, "note"))
                menu.addAction("Add Text Here", lambda: self._new_text(page, point, "text"))
        mime = clipboard_data()
        paste = menu.addAction("Paste", self.paste)
        paste.setEnabled(mime.hasFormat(INK_MIME) or mime.hasText())
        menu.addAction("Select All", self.select_all)
        menu.addAction(
            "Remove Bookmark" if self._page in self._session.bookmarks else "Bookmark This Page...", self.toggle_bookmark
        )
        menu.addSeparator()
        insert = menu.addMenu("Insert Page After This")
        for name, style in (("Blank", "blank"), ("Lined", "lined"), ("Grid", "grid"), ("Dots", "dots")):
            insert.addAction(name, lambda s=style: self.insert_page(s))
        menu.addAction("Delete This Page...", self.delete_page).setEnabled(self.page_count > 1)
        menu.exec(event.globalPos())

    def _fill_item_menu(self, menu: QMenu, page: int, item: InkItem) -> None:
        if item.kind in TEXT_KINDS:
            menu.addAction("Edit Text", lambda: self._edit_text(page, item))
        if item.kind == "note":
            label = "Expand Note" if item.collapsed else "Collapse to Icon"
            style = "" if item.collapsed else "collapsed"
            menu.addAction(label, lambda: self._session.edit(page, [
                i.replace(style=style) if i.uid == item.uid else i for i in self._session.items(page)
            ], label))
        if item.text:
            menu.addAction("Copy Text", lambda: QGuiApplication.clipboard().setText(item.text))
        menu.addAction("Copy", self.copy)
        menu.addAction("Cut", self.cut)
        menu.addAction("Delete", self.delete_selection)
        menu.addAction("Bring to Front", lambda: self._reorder(True))
        menu.addAction("Send to Back", lambda: self._reorder(False))

    def sizeHint(self) -> QSize:
        return QSize(800, 900)
