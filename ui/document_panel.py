"""
Document Panel

Side panel for the open document: headings, functions, frames or bookmarks,
and for PDFs also page thumbnails and a list of all notes and highlights.
Clicking an entry goes there.
"""

from __future__ import annotations
from typing import Optional

from PyQt6.QtCore import QSize, Qt, QTimer
from PyQt6.QtGui import QIcon, QPainter, QPixmap
from PyQt6.QtWidgets import (
    QLabel,
    QListWidget,
    QListWidgetItem,
    QMenu,
    QTabWidget,
    QTreeWidget,
    QTreeWidgetItem,
    QVBoxLayout,
    QWidget,
)

from core.page_image import PageImage

DATA = Qt.ItemDataRole.UserRole
THUMB = 130
KIND_NAMES = {"note": "Note", "text": "Text", "markup": "Marked"}


class DocumentPanel(QWidget):
    def __init__(self, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self._editor = None
        self._viewer = None  # the editor, if it is a PDF
        self._session = None
        self._shown_outline: Optional[list] = None
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        self._hint = QLabel("Open something to see its pages, headings, functions or notes.")
        self._hint.setWordWrap(True)
        self._hint.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(self._hint)
        self._tabs = QTabWidget()
        self._tabs.setDocumentMode(True)
        layout.addWidget(self._tabs)

        self._pages = QListWidget()
        self._pages.setIconSize(QSize(THUMB, THUMB))
        self._pages.setSpacing(4)
        self._pages.setUniformItemSizes(True)
        self._pages.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self._pages.itemClicked.connect(lambda item: self._go(item.data(DATA)))
        self._pages.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
        self._pages.customContextMenuRequested.connect(self._page_menu)
        self._pages.verticalScrollBar().valueChanged.connect(lambda _: self._timer.start(0))
        self._tabs.addTab(self._pages, "Pages")
        self._outline = QTreeWidget()
        self._outline.setHeaderHidden(True)
        self._outline.itemClicked.connect(self._go_to_outline)
        self._tabs.addTab(self._outline, "Outline")
        self._notes = QListWidget()
        self._notes.setWordWrap(True)
        self._notes.itemClicked.connect(self._go_to_note)
        self._tabs.addTab(self._notes, "Notes")
        self._tabs.currentChanged.connect(lambda _: self._timer.start(0))
        self._tabs.hide()

        # Thumbnails are drawn one by one, and only those that can be seen
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.timeout.connect(self._draw_next)
        self._notes_timer = QTimer(self)
        self._notes_timer.setSingleShot(True)
        self._notes_timer.timeout.connect(self._fill_notes)
        self._outline_timer = QTimer(self)
        self._outline_timer.setSingleShot(True)
        self._outline_timer.timeout.connect(self._fill_outline)

    def set_editor(self, editor) -> None:
        """Follow the active document. Called whenever something about it may have changed."""
        session = getattr(editor, "session", None)
        if editor is self._editor and session is self._session:
            if editor is not None and self.isVisible() and not self._outline_timer.isActive():
                self._outline_timer.start(400)
            return
        self._disconnect()
        self._editor, self._session = editor, session
        self._viewer = editor if session is not None else None
        if session is not None:
            session.page_changed.connect(self._on_page_changed)
            session.structure_changed.connect(self._fill)
        self._tabs.setVisible(editor is not None)
        self._hint.setVisible(editor is None)
        for index in (0, 2):  # pages and notes exist only in PDFs
            self._tabs.setTabVisible(index, session is not None)
        self._fill()

    def _disconnect(self) -> None:
        if self._session is not None:
            try:
                self._session.page_changed.disconnect(self._on_page_changed)
                self._session.structure_changed.disconnect(self._fill)
            except (RuntimeError, TypeError):
                pass  # the PDF has been closed already

    def set_page(self, page: int) -> None:
        if self._session is not None and 0 <= page < self._pages.count() and page != self._pages.currentRow():
            self._pages.setCurrentRow(page)

    def _fill(self) -> None:
        self._pages.clear()
        self._notes.clear()
        self._shown_outline = None
        self._fill_outline()
        if self._session is None:
            return
        blank = QPixmap(THUMB, THUMB)
        blank.fill(Qt.GlobalColor.transparent)
        icon = QIcon(blank)
        for page in range(self._session.page_count):
            item = QListWidgetItem(icon, str(page + 1))
            item.setData(DATA, page)
            self._pages.addItem(item)
        self._fill_notes()
        self.set_page(self._viewer.current_page)
        self._timer.start(0)

    def _fill_outline(self) -> None:
        """Rebuild the outline, but only if it really is a different one."""
        entries = self._editor.outline() if self._editor is not None else []
        if entries == self._shown_outline:
            return
        self._shown_outline = entries
        self._outline.clear()
        parents = [self._outline.invisibleRootItem()]
        for level, title, target in entries:
            item = QTreeWidgetItem([title])
            item.setData(0, DATA, target)
            item.setToolTip(0, f"{title} (page {target + 1})" if self._session and target is not None else title)
            del parents[max(1, level):]
            parents[-1].addChild(item)
            parents.append(item)
        self._outline.expandToDepth(1)
        if not entries:
            empty = QTreeWidgetItem(["Nothing to show yet"])
            empty.setDisabled(True)
            self._outline.addTopLevelItem(empty)

    def _go_to_outline(self, item: QTreeWidgetItem, _column: int) -> None:
        if self._editor is not None and not item.isDisabled():
            self._editor.go_to_outline(item.data(0, DATA))

    def _fill_notes(self) -> None:
        self._notes.clear()
        if self._session is None:
            return
        for page in self._session.annotated_pages():
            for item in self._session.items(page):
                if item.text:
                    kind = item.style.capitalize() if item.kind == "markup" else KIND_NAMES.get(item.kind, "")
                    entry = QListWidgetItem(f"Page {page + 1}  {kind}\n{' '.join(item.text.split())[:200]}")
                    entry.setData(DATA, (page, item.uid))
                    self._notes.addItem(entry)
        self._tabs.setTabText(2, f"Notes ({self._notes.count()})" if self._notes.count() else "Notes")

    def _on_page_changed(self, page: int) -> None:
        item = self._pages.item(page)
        if item is not None:
            item.setData(DATA + 1, None)
            self._timer.start(500)
        self._notes_timer.start(300)

    def showEvent(self, event) -> None:
        super().showEvent(event)
        self._timer.start(0)
        self._outline_timer.start(0)

    def _draw_next(self) -> None:
        if self._session is None or not self._pages.isVisible():
            return
        area = self._pages.viewport().rect()
        first = self._pages.indexAt(area.topLeft())
        row = max(0, first.row())
        while row < self._pages.count():
            item = self._pages.item(row)
            if self._pages.visualItemRect(item).top() > area.bottom():
                return
            if item.data(DATA + 1) is None:
                size = self._session.page_sizes[row]
                ratio = self.devicePixelRatioF()
                scale = THUMB * ratio / max(size.width(), size.height())
                pixmap = PageImage(self._session, row, scale).pixmap()
                square = QPixmap(int(THUMB * ratio), int(THUMB * ratio))
                square.fill(Qt.GlobalColor.transparent)
                painter = QPainter(square)
                painter.drawPixmap(
                    (square.width() - pixmap.width()) // 2, (square.height() - pixmap.height()) // 2, pixmap
                )
                painter.end()
                square.setDevicePixelRatio(ratio)
                item.setIcon(QIcon(square))
                item.setData(DATA + 1, True)
                self._timer.start(0)
                return
            row += 1

    def _go(self, page: int) -> None:
        if self._viewer is not None:
            self._viewer.go_to_page(page)

    def _go_to_note(self, item: QListWidgetItem) -> None:
        page, uid = item.data(DATA)
        if self._viewer is not None:
            self._viewer.select_items(page, [uid])

    def _page_menu(self, pos) -> None:
        item = self._pages.itemAt(pos)
        if item is None or self._viewer is None:
            return
        self._go(item.data(DATA))
        menu = QMenu(self)
        insert = menu.addMenu("Insert Page After This")
        for name in ("Blank", "Lined", "Grid", "Dots"):
            insert.addAction(name, lambda style=name.lower(): self._viewer.insert_page(style))
        menu.addAction("Delete This Page...", self._viewer.delete_page).setEnabled(self._pages.count() > 1)
        menu.exec(self._pages.viewport().mapToGlobal(pos))
