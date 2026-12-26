"""
Writer Widget

A rich text document editor with formatting, checklists, pictures, tables,
links, code blocks and LaTeX equations. Saves to .npp, HTML, Markdown or text.
"""

from __future__ import annotations
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PyQt6.QtCore import QMarginsF, Qt, QTimer, QUrl, pyqtSignal
from PyQt6.QtGui import (
    QColor,
    QDesktopServices,
    QFont,
    QImage,
    QPageLayout,
    QPageSize,
    QPalette,
    QTextDocument,
)
from PyQt6.QtPrintSupport import QPrinter
from PyQt6.QtWidgets import (
    QDialog,
    QFileDialog,
    QInputDialog,
    QMessageBox,
    QScrollArea,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from core.filetypes import IMAGE, IMAGE_FILTER, NOTE_SUFFIX, kind_of
from core.pdf_session import write_atomic
from ui.code_widget import find_in_editor, replace_all_in_editor, replace_in_editor
from ui.editor_base import DraftMixin, EditorBase
from ui.latex import LatexUnavailable, render_latex
from ui.rich_text import RichTextCommands, embed_images

PAGE_WIDTH = 816  # 8.5 inches at 96 DPI
PAGE_HEIGHT = 1056
PAGE_PADDING = 72
AUTOSAVE_MS = 2500


def read_document(path: Path, document: QTextDocument) -> str:
    """Load a document file into a QTextDocument. Returns its title."""
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    suffix = Path(path).suffix.lower()
    title = Path(path).stem
    if suffix == ".npp":
        data = json.loads(text)
        document.setHtml(data.get("content", ""))
        title = data.get("title", title)
    elif suffix in (".html", ".htm"):
        document.setHtml(text)
    elif suffix in (".md", ".markdown"):
        document.setMarkdown(text)
    else:
        document.setPlainText(text)
    return title


class PageEdit(QTextEdit):
    """The sheet of paper: grows with its text, understands pasted pictures."""

    def __init__(self):
        super().__init__()
        self.commands = RichTextCommands(self)

    def insertFromMimeData(self, source) -> None:
        if source.hasImage() and not source.hasHtml():
            self.commands.insert_picture(QImage(source.imageData()))
            return
        pictures = [u.toLocalFile() for u in source.urls() if u.isLocalFile()]
        images = [image for image in map(QImage, pictures) if not image.isNull()]
        if images:
            for image in images:
                self.commands.insert_picture(image)
            return
        super().insertFromMimeData(source)

    def canInsertFromMimeData(self, source) -> bool:
        if source.hasUrls() and any(url.isLocalFile() for url in source.urls()):
            # Pictures go into the text, other files are opened by the main window
            return all(kind_of(url.toLocalFile()) == IMAGE for url in source.urls())
        return source.hasImage() or super().canInsertFromMimeData(source)

    def keyPressEvent(self, event) -> None:
        key, modifiers = event.key(), event.modifiers()
        in_list = self.textCursor().currentList() is not None
        if key == Qt.Key.Key_Space and not modifiers and self.commands.autoformat():
            return
        if key in (Qt.Key.Key_Return, Qt.Key.Key_Enter) and not modifiers and self.commands.handle_enter():
            self.ensureCursorVisible()
            return
        if key == Qt.Key.Key_Backtab or (key == Qt.Key.Key_Tab and in_list):
            self.commands.change_indent(1 if key == Qt.Key.Key_Tab else -1)
            return
        super().keyPressEvent(event)

    def mouseReleaseEvent(self, event) -> None:
        link = self.anchorAt(event.position().toPoint())
        if link and event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            if link.lower().startswith(("http://", "https://", "mailto:")):
                QDesktopServices.openUrl(QUrl(link))
                return
        super().mouseReleaseEvent(event)

    def wheelEvent(self, event) -> None:
        event.ignore()  # the page itself never scrolls, the area around it does


class WriterWidget(DraftMixin, EditorBase, QWidget):
    """
    Rich text document editor widget.

    Signals:
        cursor_position_changed: The cursor moved (for toolbar updates)
        state_changed / status_message: see EditorBase
    """

    cursor_position_changed = pyqtSignal()
    state_changed = pyqtSignal()
    status_message = pyqtSignal(str)

    can_find = True
    can_print = True
    can_replace = True
    draft_kind = "note"

    def __init__(
        self,
        file_path: Optional[Path] = None,
        services: Optional[Dict[str, Any]] = None,
        parent: Optional[QWidget] = None,
    ):
        super().__init__(parent)
        self._file_path = Path(file_path) if file_path else None
        self._services = services or {}
        self._document_title = "Untitled Document"
        self._setup_ui()

        # .npp documents are saved while you write, new ones as drafts
        self._autosave_timer = QTimer(self)
        self._autosave_timer.setSingleShot(True)
        self._autosave_timer.timeout.connect(self._autosave)
        document = self._editor.document()
        document.contentsChanged.connect(lambda: self._autosave_timer.start(AUTOSAVE_MS))
        document.modificationChanged.connect(lambda _: self.state_changed.emit())
        document.undoAvailable.connect(lambda _: self.state_changed.emit())
        document.redoAvailable.connect(lambda _: self.state_changed.emit())
        document.documentLayout().documentSizeChanged.connect(self._fit_page)
        self._editor.cursorPositionChanged.connect(self._on_cursor_moved)
        self._count_timer = QTimer(self)
        self._count_timer.setSingleShot(True)
        self._count_timer.timeout.connect(self._count_words)
        document.contentsChanged.connect(lambda: self._count_timer.start(300))
        self._words = 0
        self._setup_drafts(document)
        document.setModified(False)

    def _setup_ui(self) -> None:
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        self._scroll_area = QScrollArea()
        self._scroll_area.setWidgetResizable(True)
        self._scroll_area.setStyleSheet("QScrollArea { background-color: #e0e0e0; border: none; }")
        container = QWidget()
        container.setObjectName("PageContainer")
        container.setStyleSheet("#PageContainer { background-color: #e0e0e0; }")
        page_layout = QVBoxLayout(container)
        page_layout.setContentsMargins(40, 40, 40, 40)
        page_layout.setAlignment(Qt.AlignmentFlag.AlignHCenter)

        self._editor = PageEdit()
        self._editor.setFixedWidth(PAGE_WIDTH)
        self._editor.setMinimumHeight(PAGE_HEIGHT)
        self._editor.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self._editor.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        # Paper is white in every theme, so the text color must not follow the theme
        self._editor.setStyleSheet(
            f"QTextEdit {{ background-color: white; color: #1e1e1e; border: 1px solid #cccccc;"
            f" padding: {PAGE_PADDING}px; }}"
        )
        palette = self._editor.palette()
        palette.setColor(QPalette.ColorRole.Text, QColor("#1e1e1e"))
        self._editor.setPalette(palette)
        self._editor.document().setDefaultFont(QFont("Arial", 11))
        self._editor.setFont(QFont("Arial", 11))
        self._editor.setTabStopDistance(40)
        page_layout.addWidget(self._editor)
        page_layout.addStretch()
        self._scroll_area.setWidget(container)
        layout.addWidget(self._scroll_area)
        self.setFocusProxy(self._editor)

    def _fit_page(self, *_args) -> None:
        height = int(self._editor.document().size().height()) + 2 * PAGE_PADDING + 4
        self._editor.setFixedHeight(max(PAGE_HEIGHT, height))

    def _on_cursor_moved(self) -> None:
        self.cursor_position_changed.emit()
        QTimer.singleShot(0, self._show_cursor)

    def _show_cursor(self) -> None:
        container = self._scroll_area.widget()
        if container is None or not self._editor.hasFocus():
            return
        rect = self._editor.cursorRect()
        point = self._editor.viewport().mapTo(container, rect.center())
        self._scroll_area.ensureVisible(point.x(), point.y(), 20, 60)

    def _count_words(self) -> None:
        self._words = len(self._editor.toPlainText().split())
        self.state_changed.emit()

    # ------------------------------------------------------------------
    # Files
    # ------------------------------------------------------------------

    def open_document(self) -> bool:
        try:
            self._document_title = read_document(self._file_path, self._editor.document())
        except (OSError, ValueError) as error:
            QMessageBox.critical(self, "Error Loading Document", f"Failed to load document:\n{error}")
            return False
        # Loading replaces the document defaults
        self._editor.document().setDefaultFont(QFont("Arial", 11))
        self._editor.document().setModified(False)
        self._autosave_timer.stop()
        self._fit_page()
        self._count_words()
        return True

    def has_unsaved_changes(self) -> bool:
        return self._editor.document().isModified()

    @property
    def autosaves(self) -> bool:
        """
        Only our own format is written without being asked. Markdown or HTML
        written by hand loses details when it is saved from a rich text editor,
        so that has to be the user's decision.
        """
        return self._file_path is not None and self._file_path.suffix.lower() == NOTE_SUFFIX

    def _autosave(self) -> None:
        if self.autosaves and self.has_unsaved_changes():
            self._write()

    def save(self) -> bool:
        if self._file_path is None:
            return self.save_as()
        if self._write():
            self.status_message.emit(f"Saved {self._file_path.name}")
            return True
        return False

    def _content(self, suffix: str) -> str:
        document = self._editor.document()
        if suffix in (".html", ".htm"):
            return embed_images(document, document.toHtml())
        if suffix in (".md", ".markdown"):
            return document.toMarkdown()
        if suffix == ".txt":
            return document.toPlainText()
        return json.dumps({
            "title": self._document_title, "content": embed_images(document, document.toHtml()), "version": "1.0",
        }, indent=2, ensure_ascii=False)

    def _write(self) -> bool:
        try:
            self._services["history"].keep(self._file_path)
            write_atomic(self._file_path, self._content(self._file_path.suffix.lower()).encode("utf-8"))
        except OSError as error:
            QMessageBox.critical(self, "Error Saving Document", f"Failed to save document:\n{error}")
            return False
        self._editor.document().setModified(False)
        self.discard_draft()
        self.state_changed.emit()
        return True

    def save_as(self) -> bool:
        folder = self._file_path.parent if self._file_path else self._services["library"].subfolder("Notes")
        name, chosen = QFileDialog.getSaveFileName(
            self, "Save Document As", str(folder / self._suggested_name()),
            "Notepad+++ Document (*.npp);;Markdown (*.md);;HTML Document (*.html);;Plain Text (*.txt)",
        )
        if not name:
            return False
        path = Path(name)
        if path.suffix.lower() not in (".npp", ".md", ".html", ".htm", ".txt"):
            path = path.with_name(path.name + "." + chosen.rsplit("*.", 1)[-1].rstrip(")"))
        self._file_path = path
        self._document_title = path.stem
        if not self.save():
            return False
        self._services["library"].changed.emit()
        return True

    def _suggested_name(self) -> str:
        """The first line makes a better file name than 'Untitled Document'."""
        if self._file_path is not None:
            return self._file_path.stem
        first = self._editor.toPlainText().strip().split("\n")[0][:60]
        cleaned = "".join(char for char in first if char not in '<>:"/\\|?*').strip(". ")
        return cleaned or self._document_title

    def set_file_path(self, path: Path) -> None:
        self._document_title = Path(path).stem
        super().set_file_path(path)

    def draft_data(self) -> Dict[str, Any]:
        return {"content": embed_images(self._editor.document(), self._editor.toHtml())}

    def load_draft(self, data: Dict[str, Any]) -> None:
        self._editor.setHtml(data.get("content", ""))
        self._editor.document().setModified(True)

    def title(self) -> str:
        return self._file_path.name if self._file_path else self._document_title

    def status_text(self) -> str:
        cursor = self._editor.textCursor()
        text = f"{self._words} words"
        if cursor.hasSelection():
            text += f", {len(cursor.selectedText().split())} selected"
        return text

    def _pdf_printer(self) -> QPrinter:
        printer = QPrinter(QPrinter.PrinterMode.HighResolution)
        printer.setPageLayout(QPageLayout(
            QPageSize(QPageSize.PageSizeId.A4), QPageLayout.Orientation.Portrait, QMarginsF(54, 54, 54, 54)
        ))
        return printer

    def export(self) -> None:
        folder = self._file_path.parent if self._file_path else Path.home()
        name, chosen = QFileDialog.getSaveFileName(
            self, "Export", str(folder / (self._suggested_name() + ".pdf")),
            "PDF Files (*.pdf);;Markdown (*.md);;HTML Document (*.html);;Plain Text (*.txt)",
        )
        if name:
            suffix = "." + chosen.rsplit("*.", 1)[-1].rstrip(")")
            target = Path(name)
            self.export_to(target if target.suffix.lower() == suffix else target.with_suffix(suffix))

    def export_to(self, target: Path) -> bool:
        try:
            if target.suffix.lower() == ".pdf":
                printer = self._pdf_printer()
                printer.setOutputFormat(QPrinter.OutputFormat.PdfFormat)
                printer.setOutputFileName(str(target))
                self._editor.document().print(printer)
                if not target.exists():
                    raise OSError("The PDF could not be written.")
            else:
                write_atomic(target, self._content(target.suffix.lower()).encode("utf-8"))
        except OSError as error:
            QMessageBox.critical(self, "Export Error", f"Export failed:\n{error}")
            return False
        self.status_message.emit(f"Exported to {target}")
        return True

    def print_document(self) -> None:
        from PyQt6.QtPrintSupport import QPrintDialog

        printer = self._pdf_printer()
        if QPrintDialog(printer, self).exec() == QDialog.DialogCode.Accepted:
            self._editor.document().print(printer)

    # ------------------------------------------------------------------
    # Places and headings
    # ------------------------------------------------------------------

    def place(self) -> Dict[str, Any]:
        return {"position": self._editor.textCursor().position()}

    def go_to_place(self, place: Dict[str, Any]) -> None:
        cursor = self._editor.textCursor()
        cursor.setPosition(min(place.get("position", 0), self._editor.document().characterCount() - 1))
        self._editor.setTextCursor(cursor)
        self._editor.setFocus()
        QTimer.singleShot(0, self._show_match)

    def outline(self) -> List[Tuple[int, str, Any]]:
        """Headings with their position in the text."""
        entries: List[Tuple[int, str, Any]] = []
        block = self._editor.document().begin()
        while block.isValid():
            level = block.blockFormat().headingLevel()
            if level and block.text().strip():
                entries.append((level, block.text().strip(), block.position()))
            block = block.next()
        return entries

    def go_to_outline(self, target: Any) -> None:
        self.go_to_place({"position": target})

    # ------------------------------------------------------------------
    # Formatting
    # ------------------------------------------------------------------

    def format_target(self) -> RichTextCommands:
        return self._editor.commands

    def insert_image(self) -> None:
        names, _ = QFileDialog.getOpenFileNames(self, "Insert Image", "", IMAGE_FILTER)
        for name in names:
            image = QImage(name)
            if image.isNull():
                QMessageBox.warning(self, "Error", f"{Path(name).name} is not a picture that can be read.")
            else:
                self._editor.commands.insert_picture(image)

    def insert_latex_equation(self, latex: str) -> None:
        try:
            image = render_latex(latex, dpi=200)
        except (LatexUnavailable, ValueError) as error:
            QMessageBox.warning(self, "LaTeX", f"{error}")
            return
        # Rendered at twice the size, so it stays sharp in print and on high-DPI screens
        self._editor.commands.insert_picture(image, max(20, image.width() // 2))

    # ------------------------------------------------------------------
    # Editing
    # ------------------------------------------------------------------

    @property
    def editor(self) -> QTextEdit:
        return self._editor

    def can_undo(self) -> bool:
        return self._editor.document().isUndoAvailable()

    def can_redo(self) -> bool:
        return self._editor.document().isRedoAvailable()

    def undo(self) -> None:
        self._editor.undo()

    def redo(self) -> None:
        self._editor.redo()

    def cut(self) -> None:
        self._editor.cut()

    def copy(self) -> None:
        self._editor.copy()

    def paste(self) -> None:
        self._editor.paste()

    def select_all(self) -> None:
        self._editor.selectAll()

    def find(self, text: str, backward: bool = False, match_case: bool = False) -> bool:
        found = find_in_editor(self._editor, text, backward, match_case)
        content = self._editor.toPlainText()
        total = content.count(text) if match_case else content.lower().count(text.lower())
        self.status_message.emit(f"{total} match(es)" if found else f"'{text}' was not found")
        QTimer.singleShot(0, self._show_match)
        return found

    def _show_match(self) -> None:
        container = self._scroll_area.widget()
        point = self._editor.viewport().mapTo(container, self._editor.cursorRect().center())
        self._scroll_area.ensureVisible(point.x(), point.y(), 20, 120)

    def replace(self, find: str, replacement: str, match_case: bool = False) -> None:
        replace_in_editor(self._editor, find, replacement, match_case)
        self.find(find, match_case=match_case)

    def replace_all(self, find: str, replacement: str, match_case: bool = False) -> int:
        return replace_all_in_editor(self._editor, find, replacement, match_case)

    def insert_link(self) -> None:
        insert_link_dialog(self, self._editor.commands)


def insert_link_dialog(parent: QWidget, commands: RichTextCommands) -> None:
    selected = commands.host.textCursor().selectedText()
    url, ok = QInputDialog.getText(parent, "Insert Link", "Address:", text="https://")
    if ok and url.strip() not in ("", "https://"):
        url = url.strip()
        if "://" not in url and not url.startswith("mailto:"):
            url = "https://" + url
        commands.insert_link(url, selected)
