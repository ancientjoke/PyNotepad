"""
Board Widget

A whiteboard tab: an infinite canvas holding PDFs, notes, text, pictures, ink
and other documents. Double-clicking a PDF or document opens its full editor
right inside the board; going back shows the changes. Boards save themselves.
"""

from __future__ import annotations
import json
import math
import uuid
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from PyQt6 import sip
from PyQt6.QtCore import QEvent, QMarginsF, QMimeData, QPoint, QPointF, QRectF, QSettings, QSizeF, Qt, QTimer, pyqtSignal
from PyQt6.QtGui import (
    QColor,
    QCursor,
    QGuiApplication,
    QImage,
    QKeyEvent,
    QKeySequence,
    QPageSize,
    QPainter,
    QPdfWriter,
    QUndoCommand,
    QUndoStack,
)
from PyQt6.QtWidgets import (
    QApplication,
    QFileDialog,
    QHBoxLayout,
    QInputDialog,
    QMenu,
    QMessageBox,
    QStackedWidget,
    QToolButton,
    QVBoxLayout,
    QWidget,
)

from core.filetypes import BOARD, IMAGE, IMAGE_FILTER, OPEN_FILTER, PDF, kind_of, looks_like_text
from core.ink import INK_MIME, InkItem, color_str, contrast_color
from services.board_store import to_json
from ui.board_items import (
    HEADER,
    ConnectorItem,
    DocumentCard,
    FrameCard,
    ImageCard,
    InkGraphicsItem,
    PdfCard,
    TextCard,
    create_item,
    united_rect,
)
from ui import motion
from ui.board_view import BoardScene, BoardView
from ui.clipboard import clipboard_data
from ui.dialogs.settings_dialog import setting
from ui.editor_base import EditorBase
from ui.rich_text import RichTextCommands
from ui.theme import bold_label

BOARD_MIME = "application/x-notepadppp-board"
AUTOSAVE_MS = 800
PDF_WIDTH = 420.0
GAP = 30.0
States = Dict[str, Optional[Dict[str, Any]]]


class _BoardCommand(QUndoCommand):
    """Restores the recorded state of the items a step touched."""

    def __init__(self, board: BoardWidget, before: States, after: States, text: str):
        super().__init__(text)
        self._board, self._before, self._after = board, before, after
        self._done = True  # the change is already on screen when recorded

    def undo(self) -> None:
        self._board.restore(self._before)

    def redo(self) -> None:
        if self._done:
            self._done = False
            return
        self._board.restore(self._after)


class BoardWidget(EditorBase, QWidget):
    """
    Signals:
        open_requested: Something should open in its own tab (path)
        source_requested: Show where an excerpt was taken from (source)
        editor_switched: An editor was opened or closed inside the board
        cursor_position_changed: Text formatting at the cursor may differ
        state_changed / status_message: see EditorBase
    """

    open_requested = pyqtSignal(str)
    source_requested = pyqtSignal(dict)
    editor_switched = pyqtSignal()
    cursor_position_changed = pyqtSignal()
    state_changed = pyqtSignal()
    status_message = pyqtSignal(str)

    can_find = True
    can_zoom = True

    def __init__(self, file_path: Path, services: Dict[str, Any], parent: Optional[QWidget] = None):
        super().__init__(parent)
        self._file_path = Path(file_path)
        self._services = services
        self._tools = services["tools"]
        self._items: Dict[str, Any] = {}
        self._unreadable: List[Dict[str, Any]] = []  # kept as they are when saving
        self._undo_stack = QUndoStack(self)
        self._undo_stack.setUndoLimit(300)
        # Ink on a PDF lives in the undo history of that PDF. This timeline
        # remembers the order, so Ctrl+Z always takes back the latest step.
        self._timeline: List[QUndoStack] = []
        self._timeline_redo: List[QUndoStack] = []
        self._editing: Optional[TextCard] = None
        self._edit_before: States = {}
        self._erase_before: States = {}
        self._erase_sessions: Dict[Any, int] = {}
        self._hosted: Any = None
        self._hosted_card: Any = None
        self._find_state = ("", -1)
        self._dirty = False
        self._loading = False
        self._save_error = ""
        self._deleted = False

        self._scene = BoardScene(self)
        self._view = BoardView(self, self._scene, services)
        self._stack = QStackedWidget()
        self._stack.addWidget(self._view)
        self._editor_page = self._build_editor_page()
        self._stack.addWidget(self._editor_page)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.addWidget(self._stack)
        self.setFocusProxy(self._view)

        self._save_timer = QTimer(self)
        self._save_timer.setSingleShot(True)
        self._save_timer.timeout.connect(self._save_now)
        self._scene.selectionChanged.connect(self._on_selection_changed)
        self._view.zoom_changed.connect(lambda _: self.state_changed.emit())
        self._tools.style_changed.connect(self._on_style_changed)

    def _build_editor_page(self) -> QWidget:
        page = QWidget()
        layout = QVBoxLayout(page)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        bar = QHBoxLayout()
        bar.setContentsMargins(6, 4, 6, 4)
        bar.setSpacing(12)
        back = QToolButton()
        back.setText("\u2190 Back to Board")
        back.setToolTip("Return to the whiteboard; all changes are kept (Esc)")
        back.clicked.connect(self.show_board)
        self._editor_label = bold_label()
        own_tab = QToolButton()
        own_tab.setText("Open in Own Tab")
        own_tab.clicked.connect(self._move_editor_to_tab)
        bar.addWidget(back)
        bar.addWidget(self._editor_label, 1)
        bar.addWidget(own_tab)
        layout.addLayout(bar)
        self._editor_layout = layout
        return page

    # ------------------------------------------------------------------
    # Loading and saving
    # ------------------------------------------------------------------

    def open_document(self) -> bool:
        try:
            data = self._services["boards"].load(self._file_path)
        except (OSError, ValueError) as error:
            QMessageBox.critical(self, "Error", f"The whiteboard could not be opened:\n{error}")
            return False
        self._loading = True
        for state in data.get("items", []):
            if self._create(state) is None:
                self._unreadable.append(state)
        self._loading = False
        self.route_connectors()
        self._view.minimap.wanted = setting("Board/map")
        self._view.minimap.mark_dirty()
        view = data.get("view", {})
        self._view.background = view.get("background") or setting("Board/background")
        self._view.grid = view.get("grid") or setting("Board/grid")
        self._view.snap = view.get("snap", False)
        self._view.set_zoom(view.get("zoom", 1.0))
        center = QPointF(view.get("x", 0.0), view.get("y", 0.0))
        self._view.centerOn(center)
        # The real size is known only after the tab is shown
        QTimer.singleShot(0, lambda: self._view.centerOn(center))
        return True

    def _view_state(self) -> Dict[str, Any]:
        center = self._view.visible_rect().center()
        return {
            "x": round(center.x(), 1), "y": round(center.y(), 1), "zoom": round(self._view.zoom, 4),
            "background": self._view.background, "grid": self._view.grid, "snap": self._view.snap,
        }

    def _schedule_save(self) -> None:
        if not self._loading:
            self._dirty = True
            self._save_timer.start(AUTOSAVE_MS)
            if self._editing is None:
                self._view.minimap.mark_dirty()

    def _save_now(self) -> bool:
        if self._deleted:
            return True
        if self._view._action in ("move", "resize", "draw", "erase"):
            self._save_timer.start(AUTOSAVE_MS)  # never save half a gesture
            return True
        try:
            items = sorted(self._items.values(), key=lambda item: item.zValue())
            self._services["history"].keep(self._file_path)
            entries = [to_json(state) for state in self._unreadable] + [item.to_json() for item in items]
            self._services["boards"].save(self._file_path, self._view_state(), entries)
        except OSError as error:
            self._save_error = str(error)
            self.status_message.emit(f"The whiteboard could not be saved: {error}")
            return False
        self._dirty, self._save_error = False, ""
        self.state_changed.emit()
        return True

    def has_unsaved_changes(self) -> bool:
        if self._hosted is not None and self._hosted.has_unsaved_changes():
            return not self._hosted.save()
        return self._dirty and not self._save_now()

    def save(self) -> bool:
        if self._hosted is not None:
            return self._hosted.save()
        self.finish_text()
        if self._save_now():
            self.status_message.emit("Whiteboard saved")
            return True
        QMessageBox.critical(self, "Error", f"The whiteboard could not be saved:\n{self._save_error}")
        return False

    def save_as(self) -> bool:
        """Save a copy of the board under another name and continue there."""
        if self._hosted is not None:
            return self._hosted.save_as()
        name, _ = QFileDialog.getSaveFileName(
            self, "Save Whiteboard As", str(self._file_path), "Whiteboards (*.nppboard)"
        )
        if not name:
            return False
        self._save_now()
        self._file_path = Path(name).with_suffix(".nppboard")
        self._services["library"].changed.emit()
        return self.save()

    def forget_file(self) -> None:
        """The board file was deleted: do not write it again."""
        self._deleted = True

    def shutdown(self) -> None:
        self.finish_text()
        if self._hosted is not None:
            self.show_board()
        self._save_timer.stop()
        self._save_now()
        self._tools.style_changed.disconnect(self._on_style_changed)
        self._scene.selectionChanged.disconnect(self._on_selection_changed)
        self._view.shutdown()
        for item in self._items.values():
            item.release()

    def title(self) -> str:
        return self._file_path.stem

    def status_text(self) -> str:
        if self._hosted is not None:
            return self._hosted.status_text()
        selected = len(self.selected_items())
        return f"{len(self._items)} items" + (f", {selected} selected" if selected else "")

    # ------------------------------------------------------------------
    # Items and history
    # ------------------------------------------------------------------

    def items(self) -> List[Any]:
        return list(self._items.values())

    def selected_items(self) -> List[Any]:
        return [item for item in self._items.values() if item.isSelected()]

    def _create(self, state: Dict[str, Any]) -> Any:
        try:
            item = create_item(state, self._services)
        except (KeyError, TypeError, ValueError):
            return None  # one damaged entry must not make the whole board unreadable
        if item is not None:
            self._items[item.uid] = item
            self._scene.addItem(item)
        return item

    def _remove(self, item: Any) -> None:
        self._items.pop(item.uid, None)
        self._scene.removeItem(item)
        item.release()

    def snapshot(self, items: Iterable[Any]) -> States:
        return {item.uid: item.state() for item in items}

    def record(self, text: str, before: States) -> None:
        """Make the difference to `before` one undoable step."""
        after = {uid: self._items[uid].state() if uid in self._items else None for uid in before}
        changed = [uid for uid in before if before[uid] != after[uid]]
        if not changed:
            return
        command = _BoardCommand(self, {u: before[u] for u in changed}, {u: after[u] for u in changed}, text)
        self._undo_stack.push(command)
        self._remember(self._undo_stack)
        self._schedule_save()

    def _remember(self, stack: QUndoStack) -> None:
        self._timeline.append(stack)
        self._timeline_redo.clear()
        self.state_changed.emit()

    def restore(self, states: States) -> None:
        for uid, state in states.items():
            item = self._items.get(uid)
            if state is None:
                if item is not None:
                    self._remove(item)
            elif item is not None:
                item.load(state)
            else:
                self._create(state)
        self.route_connectors()
        self._view.viewport().update()
        self._schedule_save()

    def route_connectors(self) -> None:
        for item in self._items.values():
            if isinstance(item, ConnectorItem):
                source, target = self._items.get(item.source), self._items.get(item.target)
                if source is not None and target is not None:
                    item.route(source.rect(), target.rect())

    def _top_z(self) -> float:
        return max((item.zValue() for item in self._items.values()), default=0.0)

    def _add(self, items: List[Any], text: str, select: bool = True, below: bool = False) -> None:
        """Put freshly created items on top of (or below) everything else as one step."""
        others = [item.zValue() for item in self._items.values() if item not in items]
        z = min(others, default=0.0) - len(items) if below else max(others, default=0.0) + 1
        for offset, item in enumerate(items):
            item.setZValue(z + offset)
            self._items[item.uid] = item
            if item.scene() is None:
                self._scene.addItem(item)
        self.route_connectors()
        self.record(text, {item.uid: None for item in items})
        if select:
            self._tools.set_tool("select")
            self._scene.clearSelection()
            for item in items:
                item.setSelected(True)

    def group_of(self, item: Any) -> List[Any]:
        """The item together with everything it is grouped with."""
        return [i for i in self._items.values() if i.group == item.group] if item.group else [item]

    def _movable_selection(self) -> List[Any]:
        return [i for i in self.selected_items() if not isinstance(i, ConnectorItem) and not i.locked]

    def group_selection(self) -> None:
        """Keep the selected items together from now on."""
        items = self.selected_items()
        if len(items) < 2:
            self.status_message.emit("Select at least two items to group them")
            return
        before = self.snapshot(items)
        name = uuid.uuid4().hex[:12]
        for item in items:
            item.group = name
        self.record("Group", before)

    def ungroup_selection(self) -> None:
        items = [item for item in self.selected_items() if item.group]
        before = self.snapshot(items)
        for item in items:
            item.group = ""
        self.record("Ungroup", before)

    def toggle_lock(self) -> None:
        """Lock the selection in place, or unlock it if all of it is locked."""
        items = self.selected_items()
        if not items:
            return
        before = self.snapshot(items)
        locked = not all(item.locked for item in items)
        for item in items:
            item.locked = locked
        self.record("Lock" if locked else "Unlock", before)
        self._view.viewport().update()
        self.status_message.emit("Locked in place" if locked else "Unlocked")

    def with_companions(self, items: List[Any]) -> List[Any]:
        """Add what lies on top of the given cards, so notes on a PDF move with it."""
        result = {item.uid: item for item in items}
        for base in items:
            if not isinstance(base, (PdfCard, ImageCard, DocumentCard, FrameCard)):
                continue
            area = base.rect()
            for other in self._items.values():
                above = isinstance(base, FrameCard) or other.zValue() > base.zValue()
                if above and other is not base and area.contains(other.rect()):
                    result[other.uid] = other
        return list(result.values())

    def _on_selection_changed(self) -> None:
        self._view.viewport().update()
        self.state_changed.emit()

    # Undo -------------------------------------------------------------------

    def can_undo(self) -> bool:
        if self._hosted is not None:
            return self._hosted.can_undo()
        if self._editing is not None:
            return self._editing.text_item.document().isUndoAvailable()
        return any(stack.canUndo() for stack in self._timeline if not sip.isdeleted(stack))

    def can_redo(self) -> bool:
        if self._hosted is not None:
            return self._hosted.can_redo()
        if self._editing is not None:
            return self._editing.text_item.document().isRedoAvailable()
        return any(stack.canRedo() for stack in self._timeline_redo if not sip.isdeleted(stack))

    def undo(self) -> None:
        self._step(self._timeline, self._timeline_redo, "undo")

    def redo(self) -> None:
        self._step(self._timeline_redo, self._timeline, "redo")

    def _step(self, source: List[QUndoStack], target: List[QUndoStack], action: str) -> None:
        if self._hosted is not None:
            getattr(self._hosted, action)()
            return
        if self._editing is not None:
            getattr(self._editing.text_item.document(), action)()
            return
        while source:
            stack = source.pop()
            if sip.isdeleted(stack):
                continue  # that PDF has been removed from the board and closed
            if stack.canUndo() if action == "undo" else stack.canRedo():
                getattr(stack, action)()
                target.append(stack)
                break
        self.state_changed.emit()

    # ------------------------------------------------------------------
    # Ink
    # ------------------------------------------------------------------

    def add_ink(self, ink: InkItem, card: Optional[PdfCard]) -> None:
        if card is not None and card.session is not None:
            card.session.add(card.page, ink)
            self._remember(card.session.undo_stack)
        else:
            self._add([InkGraphicsItem(ink)], "Draw", select=False)

    def begin_erase(self) -> None:
        self._erase_before = {}
        self._erase_sessions = {}

    def erase_on_pdf(self, card: PdfCard, remaining: List[InkItem]) -> None:
        self._erase_sessions.setdefault(card.session, card.session.undo_stack.index())
        card.session.set_live(card.page, remaining)

    def erase_item(self, item: Any, scene_pos: QPointF, radius: float) -> None:
        if item.uid not in self._items or item.locked:
            return
        pieces: List[InkItem] = []
        if isinstance(item, InkGraphicsItem):
            item.settle()
            if not item.ink.hit(scene_pos, radius):
                return
            if self._tools.partial_eraser:
                pieces = item.ink.erased(scene_pos, radius) or []
        self._erase_before.setdefault(item.uid, item.state())
        z = item.zValue()
        self._remove(item)
        for ink in pieces:
            piece = InkGraphicsItem(ink)
            piece.setZValue(z)
            self._items[piece.uid] = piece
            self._scene.addItem(piece)
            self._erase_before[piece.uid] = None

    def end_erase(self) -> None:
        for session, index in self._erase_sessions.items():
            session.end_live("Erase")
            if session.undo_stack.index() != index:
                self._remember(session.undo_stack)
        self.record("Erase", self._erase_before)
        self.begin_erase()

    def clear_ink(self) -> None:
        """Remove everything drawn directly on the board (can be undone)."""
        ink = [item for item in self._items.values() if isinstance(item, InkGraphicsItem)]
        before = self.snapshot(ink)
        for item in ink:
            self._remove(item)
        self.record("Clear Drawings", before)

    def set_drawings_visible(self, visible: bool) -> None:
        for item in self._items.values():
            if isinstance(item, InkGraphicsItem):
                item.setVisible(visible)

    # ------------------------------------------------------------------
    # Text
    # ------------------------------------------------------------------

    @property
    def editing_card(self) -> Optional[TextCard]:
        return self._editing

    def format_target(self) -> Optional[RichTextCommands]:
        """Receiver for the text formatting toolbar, while text is being edited."""
        if self._hosted is not None:
            return getattr(self._hosted, "format_target", lambda: None)()
        return RichTextCommands(self._editing.text_item) if self._editing is not None else None

    def _new_text_card(self, pos: QPointF, is_note: bool) -> TextCard:
        card = TextCard(is_note=is_note)
        style = self._tools.style("note" if is_note else "text")
        if is_note:
            card.set_fill(QColor(style["fill"]))
            card.set_font_size(float(style["width"]))
            card.set_rect(QRectF(pos, QSizeF(200, 140)))
        else:
            color = QColor(style["stroke"]) if style["stroke"] else contrast_color(self._view.background_color())
            card.set_color(color)
            card.set_font_size(float(style["width"]))
            card.set_rect(QRectF(pos, QSizeF(260, 24)))
        return card

    def add_text(self, pos: QPointF, is_note: bool) -> None:
        """Create a note or text box and start typing."""
        card = self._new_text_card(pos, is_note)
        card.setZValue(self._top_z() + 1)
        self._items[card.uid] = card
        self._scene.addItem(card)
        self._begin_text(card, {card.uid: None})

    def edit_text(self, card: TextCard) -> None:
        self.finish_text()
        self._begin_text(card, self.snapshot([card]))

    def _begin_text(self, card: TextCard, before: States) -> None:
        self._tools.set_tool("select")
        self._editing, self._edit_before = card, before
        self._scene.clearSelection()
        card.setSelected(True)
        text = card.text_item
        text.setTextInteractionFlags(Qt.TextInteractionFlag.TextEditorInteraction)
        text.setAcceptedMouseButtons(Qt.MouseButton.LeftButton)
        self._view.setFocus()
        text.setFocus()
        cursor = text.textCursor()
        cursor.movePosition(cursor.MoveOperation.End)
        text.setTextCursor(cursor)
        text.document().contentsChanged.connect(self._schedule_save)
        self.state_changed.emit()

    def finish_text(self) -> None:
        """Stop typing and make the edit undoable. Empty text disappears."""
        card, self._editing = self._editing, None
        if card is None:
            return
        text = card.text_item
        text.document().contentsChanged.disconnect(self._schedule_save)
        cursor = text.textCursor()
        cursor.clearSelection()
        text.setTextCursor(cursor)
        text.setTextInteractionFlags(Qt.TextInteractionFlag.NoTextInteraction)
        text.setAcceptedMouseButtons(Qt.MouseButton.NoButton)
        text.clearFocus()
        # Pictures and tables count as content too
        if not card.plain_text().strip() and "<img" not in text.toHtml():
            self._remove(card)
        self.record("Edit Text", self._edit_before)
        self._edit_before = {}
        self.route_connectors()
        self.state_changed.emit()

    def text_key(self, event) -> bool:
        """Keys with a special meaning while typing. True if handled."""
        QTimer.singleShot(0, self.cursor_position_changed.emit)
        key = event.key()
        commands = self.format_target()
        if key == Qt.Key.Key_Escape:
            self.finish_text()
            return True
        if event.matches(QKeySequence.StandardKey.Paste):
            image = QGuiApplication.clipboard().image()
            if not image.isNull() and not clipboard_data().hasText():
                commands.insert_picture(image, int(self._editing.rect().width()) - 20)
                return True
        if key == Qt.Key.Key_Space and not event.modifiers():
            return commands.autoformat()
        if key in (Qt.Key.Key_Return, Qt.Key.Key_Enter) and not event.modifiers():
            return commands.handle_enter()
        in_list = commands.host.textCursor().currentList() is not None
        if key == Qt.Key.Key_Backtab or (key == Qt.Key.Key_Tab and in_list):
            commands.change_indent(1 if key == Qt.Key.Key_Tab else -1)
            return True
        return False

    # ------------------------------------------------------------------
    # Adding content
    # ------------------------------------------------------------------

    def _center(self) -> QPointF:
        return self._view.visible_rect().center()

    def add_files_dialog(self) -> None:
        names, _ = QFileDialog.getOpenFileNames(self, "Add Files to Whiteboard", "", OPEN_FILTER)
        self.add_paths([Path(name) for name in names])

    def add_folder_dialog(self) -> None:
        name = QFileDialog.getExistingDirectory(self, "Add All Files of a Folder")
        if name:
            self.add_paths([Path(name)])

    def add_image_dialog(self) -> None:
        names, _ = QFileDialog.getOpenFileNames(self, "Add Pictures", "", IMAGE_FILTER)
        self.add_paths([Path(name) for name in names])

    def add_paths(self, paths: List[Path], pos: Optional[QPointF] = None) -> None:
        """Add files and whole folders as cards, arranged in a grid."""
        files = self._services["library"].expand(paths)
        usable = [f for f in files if f.resolve() != self._file_path and (kind_of(f) or looks_like_text(f))]
        if len(files) > len(usable):
            self.status_message.emit(f"{len(files) - len(usable)} file(s) of an unknown type were skipped")
        if not usable:
            return
        if len(usable) > 60 and QMessageBox.question(
            self, "Add Files", f"Add {len(usable)} files to the whiteboard?"
        ) != QMessageBox.StandardButton.Yes:
            return
        QApplication.setOverrideCursor(Qt.CursorShape.WaitCursor)
        try:
            cards = [card for card in (self._card_for(f, load=len(usable) <= 25) for f in usable) if card is not None]
            self._arrange(cards, pos if pos is not None else self._center(), centered=pos is None or len(cards) == 1)
            self._add(cards, "Add Files")
        finally:
            QApplication.restoreOverrideCursor()

    def _card_for(self, path: Path, load: bool = True) -> Any:
        path = path.resolve()
        kind = kind_of(path)
        if kind == IMAGE:
            return self._image_card(QImage(str(path)))
        if kind == PDF:
            card = PdfCard(self._services)
            card.path = path
            card.set_rect(QRectF(0, 0, PDF_WIDTH, HEADER + PDF_WIDTH * 1.414))
            if load:
                self._scene.addItem(card)
                card.ensure_session()
            return card
        card = DocumentCard(self._services)
        card.path = path
        card.document_id = self._services["library"].register(path)
        card.set_rect(QRectF(0, 0, 340, 90 if kind == BOARD else 420))
        return card

    def _image_card(self, image: QImage) -> Optional[ImageCard]:
        if image.isNull():
            return None
        width = min(480.0, float(image.width()))
        card = ImageCard(self._services)
        card.load({
            "asset": self._services["boards"].add_image(image), "x": 0, "y": 0,
            "w": width, "h": width * image.height() / image.width(),
        })
        return card

    @staticmethod
    def _arrange(items: List[Any], pos: QPointF, centered: bool = False, columns: int = 0) -> None:
        """Lay items out in rows, starting at (or centered on) a position."""
        columns = columns or max(1, math.ceil(math.sqrt(len(items))))
        rows = [items[i:i + columns] for i in range(0, len(items), columns)]
        widths = [max(item.rect().width() for item in items[column::columns]) for column in range(min(columns, len(items)))]
        y = pos.y()
        for row in rows:
            x = pos.x()
            for item, width in zip(row, widths):
                rect = item.rect()
                rect.moveTo(x, y)
                item.set_rect(rect)
                x += width + GAP
            y += max(item.rect().height() for item in row) + GAP
        if centered:
            offset = pos - united_rect(items).center()
            for item in items:
                item.set_rect(item.rect().translated(offset))

    def insert_mime(self, mime: QMimeData, pos: QPointF) -> bool:
        """Insert dropped or pasted content."""
        if mime.hasFormat(BOARD_MIME):
            self._paste_items(json.loads(bytes(mime.data(BOARD_MIME))), pos)
        elif mime.hasFormat(INK_MIME):
            self._paste_ink(json.loads(bytes(mime.data(INK_MIME))), pos)
        elif mime.hasUrls() and any(url.isLocalFile() for url in mime.urls()):
            self.add_paths([Path(url.toLocalFile()) for url in mime.urls() if url.isLocalFile()], pos)
        elif mime.hasImage():
            card = self._image_card(QImage(mime.imageData()))
            if card is not None:
                self._arrange([card], pos, centered=True)
                self._add([card], "Insert Picture")
        elif mime.hasText() and mime.text().strip():
            card = self._new_text_card(pos, is_note=True)
            card.text_item.setPlainText(mime.text())
            self._add([card], "Insert Text")
        else:
            return False
        return True

    def insert_equation(self, image: QImage) -> None:
        card = self._image_card(image)
        if card is not None:
            self._arrange([card], self._center(), centered=True)
            self._add([card], "Insert Equation")

    def add_frame(self) -> None:
        """Frame the selection, or an empty area in the middle of the view."""
        selected = self.selected_items()
        area = united_rect(selected).adjusted(-20, -HEADER - 20, 20, 20) if selected else QRectF(0, 0, 640, 420)
        if not selected:
            area.moveCenter(self._center())
        title, ok = QInputDialog.getText(self, "Frame", "Title:", text="Frame")
        if not ok:
            return
        frame = FrameCard()
        frame.title = title
        frame.set_rect(area)
        self._add([frame], "Add Frame", below=True)

    def connect_items(self, source: Any, target: Any) -> None:
        for item in self._items.values():
            if isinstance(item, ConnectorItem) and {item.source, item.target} == {source.uid, target.uid}:
                return
        connector = ConnectorItem()
        connector.source, connector.target = source.uid, target.uid
        connector.color = self._tools.stroke("connector")
        connector.width = float(self._tools.width("connector"))
        # Below the cards, so an arrow never covers what is written on them
        self._add([connector], "Connect", select=False, below=True)

    def spread_pages(self, card: PdfCard) -> None:
        """Lay out all pages of a PDF next to each other, each one editable."""
        if not card.ensure_session():
            return
        count = card.session.page_count
        if count > 80 and QMessageBox.question(
            self, "Spread Pages", f"Place all {count} pages on the whiteboard?"
        ) != QMessageBox.StandardButton.Yes:
            return
        cards = []
        for page in range(count):
            copy = PdfCard(self._services)
            copy.path, copy.fixed_page, copy.page = card.path, True, page
            copy.set_rect(card.rect())
            self._scene.addItem(copy)
            copy.ensure_session()
            cards.append(copy)
        self._arrange(cards, card.rect().topRight() + QPointF(GAP * 2, 0), columns=min(6, math.ceil(math.sqrt(count))))
        self._add(cards, "Spread Pages")
        self._view.show_rect(united_rect(cards + [card]))

    # ------------------------------------------------------------------
    # Commands on the selection
    # ------------------------------------------------------------------

    def delete_selection(self) -> None:
        chosen = {item.uid: item for item in self.selected_items() if not item.locked}
        if not chosen:
            if self.selected_items():
                self.status_message.emit("This is locked. Unlock it first (Ctrl+Shift+L)")
            return
        for item in self._items.values():
            if isinstance(item, ConnectorItem) and (item.source in chosen or item.target in chosen):
                chosen.setdefault(item.uid, item)
        before = self.snapshot(chosen.values())
        for item in chosen.values():
            self._remove(item)
        self.record("Delete", before)

    def nudge(self, delta: QPointF) -> None:
        items = [
            i for i in self.with_companions(self.selected_items()) if not isinstance(i, ConnectorItem) and not i.locked
        ]
        before = self.snapshot(items)
        for item in items:
            item.setPos(item.pos() + delta)
        self.route_connectors()
        self.record("Move", before)

    def reorder(self, to_front: bool) -> None:
        items = sorted(self.selected_items(), key=lambda i: i.zValue())
        before = self.snapshot(items)
        values = [item.zValue() for item in self._items.values()]
        start = max(values) + 1 if to_front else min(values) - len(items)
        for offset, item in enumerate(items):
            item.setZValue(start + offset)
        self.record("Change Order", before)

    def arrange_selection(self) -> None:
        items = self._movable_selection()
        if len(items) < 2:
            return
        before = self.snapshot(items)
        items.sort(key=lambda i: (round(i.rect().top() / 100), i.rect().left()))
        self._arrange(items, united_rect(items).topLeft())
        self.route_connectors()
        self.record("Arrange", before)

    def align_selection(self, edge: str) -> None:
        items = self._movable_selection()
        if len(items) < 2:
            return
        before = self.snapshot(items)
        area = united_rect(items)
        for item in items:
            rect = item.rect()
            if edge == "left":
                rect.moveLeft(area.left())
            else:
                rect.moveTop(area.top())
            item.set_rect(rect)
        self.route_connectors()
        self.record("Align", before)

    def duplicate(self) -> None:
        items = self.selected_items()
        if items:
            states = [item.state() for item in items]
            self._paste_items(states, united_rect(items).center() + QPointF(24, 24))

    def _on_style_changed(self, prop: str) -> None:
        items = [self._editing] if self._editing is not None else self.selected_items()
        if not items or self._hosted is not None:
            return
        style = self._tools.style()
        # An open text edit records itself when it is finished
        before = {} if self._editing is not None else self.snapshot(items)
        for item in items:
            if isinstance(item, InkGraphicsItem):
                item.settle()
                if prop == "stroke" and style["stroke"]:
                    color = QColor(style["stroke"])
                    if item.ink.kind == "highlighter":
                        color.setAlpha(QColor(item.ink.color).alpha())
                    item.set_ink(item.ink.replace(color=color_str(color)))
                elif prop == "fill" and item.ink.kind in ("rectangle", "ellipse"):
                    item.set_ink(item.ink.replace(fill=style["fill"]))
                elif prop == "width":
                    item.set_ink(item.ink.replace(width=float(style["width"])))
            elif isinstance(item, TextCard):
                if prop == "fill" and item.is_note and QColor(style["fill"]).alpha():
                    item.set_fill(QColor(style["fill"]))
                elif prop == "stroke" and style["stroke"]:
                    item.set_color(QColor(style["stroke"]))
            elif isinstance(item, ConnectorItem):
                if prop == "stroke" and style["stroke"]:
                    item.color = QColor(style["stroke"])
                elif prop == "width":
                    item.width = float(style["width"])
        self.route_connectors()
        if before:
            self.record("Change Style", before)
        self._view.viewport().update()

    # Clipboard --------------------------------------------------------------------

    def copy(self) -> None:
        if self._hosted is not None:
            self._hosted.copy()
            return
        if self._editing is not None:
            self._send_key(QKeySequence.StandardKey.Copy)
            return
        items = self.selected_items()
        if not items:
            return
        mime = QMimeData()
        mime.setData(BOARD_MIME, json.dumps([item.state() for item in items]).encode())
        texts = [item.plain_text() for item in items if isinstance(item, TextCard)]
        if texts:
            mime.setText("\n\n".join(texts))
        ink = [item.ink.to_dict() for item in items if isinstance(item, InkGraphicsItem)]
        if ink:
            mime.setData(INK_MIME, json.dumps(ink).encode())
        QGuiApplication.clipboard().setMimeData(mime)
        self.status_message.emit(f"{len(items)} item(s) copied")

    def cut(self) -> None:
        if self._hosted is not None:
            self._hosted.cut()
        elif self._editing is not None:
            self._send_key(QKeySequence.StandardKey.Cut)
        else:
            self.copy()
            self.delete_selection()

    def paste(self) -> None:
        if self._hosted is not None:
            self._hosted.paste()
            return
        if self._editing is not None:
            self._send_key(QKeySequence.StandardKey.Paste)
            return
        viewport = self._view.viewport()
        cursor = viewport.mapFromGlobal(QCursor.pos())
        pos = self._view.mapToScene(cursor) if viewport.rect().contains(cursor) else self._center()
        self.insert_mime(clipboard_data(), pos)

    def _send_key(self, standard: QKeySequence.StandardKey) -> None:
        """Menu commands on text being edited: hand them to the text item."""
        combination = QKeySequence(standard)[0]
        event = QKeyEvent(QEvent.Type.KeyPress, combination.key(), combination.keyboardModifiers())
        self._view.keyPressEvent(event)

    def select_all(self) -> None:
        if self._hosted is not None:
            self._hosted.select_all()
        elif self._editing is not None:
            self._send_key(QKeySequence.StandardKey.SelectAll)
        else:
            self._tools.set_tool("select")
            for item in self._items.values():
                item.setSelected(True)

    def _paste_items(self, states: List[Dict[str, Any]], pos: QPointF) -> None:
        new_ids = {state["uid"]: uuid.uuid4().hex for state in states}
        groups = {state["group"]: uuid.uuid4().hex[:12] for state in states if state.get("group")}
        items = []
        for state in sorted(states, key=lambda s: s.get("z", 0)):
            state = {**state, "uid": new_ids[state["uid"]], "z": 0, "locked": False}
            state["group"] = groups.get(state.get("group"), "")
            if state["type"] == "connector":
                if state["from"] not in new_ids or state["to"] not in new_ids:
                    continue
                state["from"], state["to"] = new_ids[state["from"]], new_ids[state["to"]]
            item = self._create(state)
            if item is not None:
                items.append(item)
        movable = [item for item in items if not isinstance(item, ConnectorItem)]
        if movable:
            offset = pos - united_rect(movable).center()
            for item in movable:
                item.setPos(item.pos() + offset)
                if isinstance(item, InkGraphicsItem):
                    item.settle()
            self._add(items, "Paste")

    def _paste_ink(self, entries: List[Dict[str, Any]], pos: QPointF) -> None:
        """Drawings copied from a PDF page."""
        items: List[Any] = []
        for ink in (InkItem.from_dict(entry, new_uid=True) for entry in entries):
            if ink.kind in ("note", "text"):
                card = self._new_text_card(ink.rect().topLeft(), ink.kind == "note")
                card.text_item.setPlainText(ink.text)
                card.set_rect(ink.rect())
                items.append(card)
            elif ink.kind != "markup":
                items.append(InkGraphicsItem(ink))
        if items:
            offset = pos - united_rect(items).center()
            for item in items:
                item.set_rect(item.rect().translated(offset))
            self._add(items, "Paste")

    # ------------------------------------------------------------------
    # Opening items in place
    # ------------------------------------------------------------------

    def press_card_button(self, card: Any, button: str) -> None:
        if button == "source":
            self.go_to_source(card)
        elif button == "edit":
            self.open_item(card)
        elif card.session is not None:
            before = self.snapshot([card])
            card.set_page(card.page + (1 if button == "next" else -1))
            self.record("Turn Page", before)

    def open_item(self, item: Any) -> None:
        """What a double-click does."""
        if isinstance(item, TextCard):
            self.edit_text(item)
        elif isinstance(item, PdfCard):
            if item.path.exists():
                self.open_editor(item)
            else:
                self._locate(item)
        elif isinstance(item, DocumentCard):
            if not item.path.exists():
                self._locate(item)
            elif kind_of(item.path) == BOARD:
                self.open_requested.emit(str(item.path))
            else:
                self.open_editor(item)
        elif isinstance(item, FrameCard):
            title, ok = QInputDialog.getText(self, "Frame", "Title:", text=item.title)
            if ok:
                before = self.snapshot([item])
                item.title = title
                item.update()
                self.record("Rename Frame", before)
        elif isinstance(item, ImageCard):
            if item.source:
                self.go_to_source(item)
            else:
                self._view.show_rect(item.rect(), max_zoom=4)

    def _locate(self, item: Any) -> None:
        name, _ = QFileDialog.getOpenFileName(self, f"Locate {item.path.name}", "", OPEN_FILTER)
        if name:
            before = self.snapshot([item])
            item.release()
            item.path, item.document_id = Path(name).resolve(), None
            item.refresh() if isinstance(item, DocumentCard) else item.ensure_session()
            self.record("Locate File", before)

    @property
    def hosted_editor(self) -> Any:
        return self._hosted

    def active_editor(self) -> Any:
        return self._hosted if self._hosted is not None else self

    # Excerpts ---------------------------------------------------------------

    def add_excerpt(self, excerpt: Dict[str, Any]) -> None:
        """Add a piece of a PDF, next to that PDF if it is on this board."""
        source = excerpt["source"]
        if excerpt.get("image") is not None:
            card: Any = self._image_card(excerpt["image"])
            if card is None:
                return
            width = max(160.0, min(480.0, source["rect"][2] * 0.9))
            card.set_rect(QRectF(0, 0, width, width * card.rect().height() / card.rect().width()))
        else:
            card = self._new_text_card(QPointF(0, 0), is_note=True)
            card.set_rect(QRectF(0, 0, 260, 40))
            card.text_item.setPlainText(" ".join(excerpt["text"].split()))
        card.set_source(source)
        origin = self._card_showing(source["path"])
        card.set_rect(self._free_place(card.rect(), origin.rect() if origin is not None else None))
        self._add([card], "Add Excerpt", select=False)

    def _card_showing(self, path: str) -> Optional[PdfCard]:
        return next((i for i in self._items.values() if isinstance(i, PdfCard) and str(i.path) == path), None)

    def _free_place(self, rect: QRectF, near: Optional[QRectF]) -> QRectF:
        """First free spot to the right of a card, going down and then on to the next column."""
        if near is None:
            seen = self._view.visible_rect()
            near = QRectF(seen.topLeft() + QPointF(GAP, GAP), QSizeF(1, 1))
        taken = [
            i.rect().adjusted(-8, -8, 8, 26) for i in self._items.values()
            if not isinstance(i, (ConnectorItem, FrameCard, InkGraphicsItem))
        ]
        spot = QRectF(near.right() + GAP, near.top(), rect.width(), rect.height())
        for _ in range(400):
            blocking = next((other for other in taken if other.intersects(spot)), None)
            if blocking is None:
                break
            spot.moveTop(blocking.bottom() + 6)
            if spot.top() > near.top() + 1600:
                spot.moveTo(spot.right() + GAP, near.top())
        return spot

    def go_to_source(self, card: Any) -> None:
        """Open the PDF an excerpt comes from, at the right place."""
        source = dict(card.source)
        source["path"] = str(self._services["library"].resolve(source["path"], source.get("doc")))
        origin = self._card_showing(source["path"])
        if origin is not None:
            self.open_editor(origin, source["page"], QRectF(*source["rect"]))
        else:
            self.source_requested.emit(source)

    # Zooming in and out of editors --------------------------------------------

    def _place_on_stack(self, card: Any) -> QRectF:
        """Where the content of a card is on screen."""
        area = self._view.mapFromScene(card.mapRectToScene(card.content_area())).boundingRect()
        return QRectF(area.translated(self._view.viewport().mapTo(self._stack, QPoint(0, 0))))

    def _editor_place(self, editor: Any) -> QRectF:
        if hasattr(editor, "page_place"):
            place, surface = editor.page_place(), editor.viewport()
        else:
            place, surface = QRectF(editor.rect()), editor
        return place.translated(QPointF(surface.mapTo(self._stack, QPoint(0, 0))))

    def _screen_picture(self) -> Optional[tuple]:
        """What this tab looks like now, and where it is on screen."""
        if not motion.enabled() or not self.isVisible():
            return None
        motion.end_all(self._stack)
        return self._stack.grab(), self._stack.mapToGlobal(QPoint(0, 0))

    def _morph(self, before: Optional[tuple], part: QRectF, place: QRectF, opening: bool) -> None:
        """Zoom from the earlier picture into the current one."""
        if before is None:
            return
        picture, origin = before
        # Toolbars may have come or gone meanwhile, which moves this tab a little
        shift = QPointF(origin - self._stack.mapToGlobal(QPoint(0, 0)))
        old = motion.Picture(picture, part, part.translated(shift))
        new = motion.Picture(self._stack.grab(), place, place)
        board, editor = (old, new) if opening else (new, old)
        motion.morph(self._stack, board, editor, opening, self._view.background_color())

    def open_editor(self, card: Any, page: Optional[int] = None, region: Optional[QRectF] = None) -> None:
        """Open the full editor of a card inside this tab, optionally at a certain place."""
        self.finish_text()
        self._view._glide.finish()
        before, part = self._screen_picture(), self._place_on_stack(card)
        if page is None and isinstance(card, PdfCard):
            page = card.page
        editor = self._services["create_editor"](card.path, page)
        if editor is None:
            return
        self._hosted, self._hosted_card = editor, card
        self._editor_label.setText(f"{self.title()}  \u203a  {card.path.name}")
        self._editor_layout.addWidget(editor, 1)
        editor.state_changed.connect(self.state_changed)
        editor.status_message.connect(self.status_message)
        if hasattr(editor, "cursor_position_changed"):
            editor.cursor_position_changed.connect(self.cursor_position_changed)
        self._stack.setCurrentWidget(self._editor_page)
        self.setFocusProxy(editor)
        editor.setFocus()
        self.state_changed.emit()
        self.editor_switched.emit()
        if hasattr(editor, "prepare"):
            editor.prepare()
        self._morph(before, part, self._editor_place(editor), opening=True)
        if region is not None:
            editor.show_region(page, region)

    def show_board(self) -> None:
        """Close the hosted editor and go back to the canvas, keeping all changes."""
        editor, card = self._hosted, self._hosted_card
        if editor is None:
            return
        if editor.has_unsaved_changes() and not editor.save():
            return
        before, part = self._screen_picture(), self._editor_place(editor)
        self._hosted = self._hosted_card = None
        page = getattr(editor, "current_page", 0)
        editor.state_changed.disconnect(self.state_changed)
        editor.shutdown()
        editor.hide()
        self._editor_layout.removeWidget(editor)
        editor.deleteLater()
        if card.uid in self._items:
            if isinstance(card, PdfCard):
                card.ensure_session()  # a password entered in the editor unlocks the card, too
                if not card.fixed_page and page != card.page:
                    card.set_page(page)
                    self._schedule_save()
            else:
                card.refresh()
        self._stack.setCurrentWidget(self._view)
        self.setFocusProxy(self._view)
        self._view.setFocus()
        self._view.update_cursor()
        self.state_changed.emit()
        self.editor_switched.emit()
        if before is not None and card.uid in self._items:
            if isinstance(card, PdfCard):
                pixels = card.rect().width() * self._view.zoom * self.devicePixelRatioF()
                self._scene.prepare(card, pixels)
            self._morph(before, part, self._place_on_stack(card), opening=False)

    # Places -----------------------------------------------------------------

    def place(self) -> Dict[str, Any]:
        if self._hosted is not None:
            return {"card": self._hosted_card.uid, "inside": self._hosted.place()}
        center = self._view.visible_rect().center()
        return {"center": (center.x(), center.y()), "zoom": self._view.zoom}

    def go_to_place(self, place: Dict[str, Any]) -> None:
        if "card" in place:
            card = self._items.get(place["card"])
            if card is None:
                return
            if self._hosted_card is not card:
                self.show_board()
                self.open_editor(card, place["inside"].get("page"))
            if self._hosted is not None:
                self._hosted.go_to_place(place["inside"])
        else:
            self.show_board()
            if "center" in place:
                self._view.fly_to(QPointF(*place["center"]), place["zoom"])

    def outline(self) -> List[tuple]:
        """Frames with what is inside them, then everything else."""
        def name(item: Any) -> str:
            if isinstance(item, FrameCard):
                return item.title
            if isinstance(item, TextCard):
                return " ".join(item.plain_text().split())[:60]
            return item.path.name if isinstance(item, (PdfCard, DocumentCard)) else ""

        named = [item for item in self.in_reading_order(self.items()) if name(item)]
        entries, done = [], set()
        for frame in (item for item in named if isinstance(item, FrameCard)):
            entries.append((1, name(frame), frame.uid))
            done.add(frame.uid)
            for item in named:
                if item.uid not in done and not isinstance(item, FrameCard) and frame.rect().contains(item.rect()):
                    entries.append((2, name(item), item.uid))
                    done.add(item.uid)
        return entries + [(1, name(item), item.uid) for item in named if item.uid not in done]

    def go_to_outline(self, target: str) -> None:
        item = self._items.get(target)
        if item is not None:
            self._scene.clearSelection()
            item.setSelected(True)
            self._view.show_rect(item.rect(), max_zoom=1.2)

    @staticmethod
    def in_reading_order(items: List[Any]) -> List[Any]:
        """Row by row from the top, like reading a page."""
        rows: List[List[Any]] = []
        for item in sorted(items, key=lambda i: i.rect().top()):
            row = rows[-1] if rows else None
            if row and item.rect().top() < row[0].rect().top() + min(row[0].rect().height(), item.rect().height()) / 2:
                row.append(item)
            else:
                rows.append([item])
        return [item for row in rows for item in sorted(row, key=lambda i: i.rect().left())]

    def presentation_stops(self) -> List[QRectF]:
        """What a presentation shows one after the other: frames, or else all cards."""
        frames = [item for item in self._items.values() if isinstance(item, FrameCard)]
        cards = [i for i in self._items.values() if not isinstance(i, (ConnectorItem, InkGraphicsItem, FrameCard))]
        return [item.rect() for item in self.in_reading_order(frames or cards)]

    def _move_editor_to_tab(self) -> None:
        path = self._hosted_card.path
        self.show_board()
        if self._hosted is None:
            self.open_requested.emit(str(path))

    def keyPressEvent(self, event) -> None:
        if event.key() == Qt.Key.Key_Escape and self._hosted is not None:
            self.show_board()
            return
        super().keyPressEvent(event)

    def set_file_path(self, path: Path) -> None:
        super().set_file_path(path)
        self._save_timer.start(AUTOSAVE_MS)

    def refresh_documents(self) -> None:
        """Update previews of files that were edited elsewhere."""
        for item in self._items.values():
            if isinstance(item, DocumentCard):
                item.refresh_if_changed()

    def on_paths_moved(self) -> None:
        """Files were moved in the library: follow them."""
        for item in self._items.values():
            if isinstance(item, DocumentCard) or (isinstance(item, PdfCard) and item.session is None):
                item.load(item.state())
        self._schedule_save()

    # ------------------------------------------------------------------
    # View commands
    # ------------------------------------------------------------------

    @property
    def zoom_level(self) -> float:
        return self._hosted.zoom_level if self._hosted is not None else self._view.zoom

    def set_zoom(self, zoom: float) -> None:
        if self._hosted is not None:
            self._hosted.set_zoom(zoom)
        else:
            self._view.set_zoom(zoom)

    @property
    def zoom_target(self) -> float:
        return self._hosted.zoom_target if self._hosted is not None else self._view.zoom_target

    def zoom_to(self, zoom: float) -> None:
        (self._hosted if self._hosted is not None else self._view).zoom_to(zoom)

    def fit_page(self) -> None:
        """Show the selection, or everything."""
        if self._hosted is not None:
            self._hosted.fit_page()
            return
        items = self.selected_items() or self.items()
        self._view.show_rect(united_rect(items).adjusted(-20, -20, 20, 20) if items else QRectF())

    def fit_width(self) -> None:
        self._hosted.fit_width() if self._hosted is not None else self.fit_page()

    @property
    def view(self) -> BoardView:
        return self._view

    def set_background(self, name: str) -> None:
        self._view.background = name
        self._view.viewport().update()
        self._schedule_save()

    def set_grid(self, name: str) -> None:
        self._view.grid = name
        self._view.viewport().update()
        self._schedule_save()

    def set_minimap(self, visible: bool) -> None:
        QSettings().setValue("Board/map", visible)
        self._view.minimap.wanted = visible
        self._view.minimap.refresh()
        self._view.minimap.mark_dirty()

    def set_snap(self, enabled: bool) -> None:
        self._view.snap = enabled
        self._schedule_save()

    # Finding ------------------------------------------------------------------------

    def _searchable_text(self, item: Any) -> str:
        if isinstance(item, TextCard):
            return item.plain_text()
        if isinstance(item, PdfCard):
            return item.path.name + "\n" + (item.session.page_text(item.page) if item.session else "")
        if isinstance(item, DocumentCard):
            return item.path.name
        return item.title if isinstance(item, FrameCard) else ""

    def find(self, text: str, backward: bool = False) -> None:
        if self._hosted is not None:
            self._hosted.find(text, backward)
            return
        needle = text.lower()
        hits = [i for i in self._items.values() if needle and needle in self._searchable_text(i).lower()]
        if not hits:
            self.status_message.emit(f"'{text}' was not found on this whiteboard")
            return
        index = self._find_state[1] + (-1 if backward else 1) if self._find_state[0] == text else 0
        index %= len(hits)
        self._find_state = (text, index)
        self._scene.clearSelection()
        hits[index].setSelected(True)
        self._view.show_rect(hits[index].rect(), max_zoom=1.0)
        self.status_message.emit(f"Match {index + 1} of {len(hits)}")

    def clear_find(self) -> None:
        self._find_state = ("", -1)
        if self._hosted is not None:
            self._hosted.clear_find()

    # Export -------------------------------------------------------------------------

    def print_document(self) -> None:
        if self._hosted is not None:
            self._hosted.print_document()
        else:
            self.export()

    def export(self) -> None:
        if self._hosted is not None:
            self._hosted.export()
            return
        self.finish_text()
        if not self._items:
            QMessageBox.information(self, "Export", "The whiteboard is empty.")
            return
        name, chosen = QFileDialog.getSaveFileName(
            self, "Export Whiteboard", str(self._file_path.with_suffix(".pdf")),
            "PDF Document (*.pdf);;Picture (*.png)",
        )
        if name:
            suffix = ".png" if "png" in chosen else ".pdf"
            target = Path(name)
            self.export_to(target if target.suffix.lower() == suffix else target.with_suffix(suffix))

    def export_to(self, target: Path) -> None:
        """Write everything on the board to a PNG or PDF file."""
        area = united_rect(self.items()).adjusted(-40, -40, 40, 40)
        self._scene.exporting = True
        QApplication.setOverrideCursor(Qt.CursorShape.WaitCursor)
        try:
            for item in self._items.values():
                if isinstance(item, PdfCard):
                    item.ensure_session()
            if target.suffix.lower() == ".png":
                scale = min(2.0, 14000 / max(area.width(), area.height()))
                device: Any = QImage((area.size() * scale).toSize(), QImage.Format.Format_RGB32)
            else:
                device = QPdfWriter(str(target))
                device.setResolution(144)
                # PDF pages are limited to 200 inches
                points = area.size() * min(1.0, 14000 / max(area.width(), area.height()))
                device.setPageSize(QPageSize(points, QPageSize.Unit.Point, "", QPageSize.SizeMatchPolicy.ExactMatch))
                device.setPageMargins(QMarginsF(0, 0, 0, 0))
            painter = QPainter(device)
            painter.setRenderHints(QPainter.RenderHint.Antialiasing | QPainter.RenderHint.SmoothPixmapTransform)
            whole = QRectF(0, 0, device.width(), device.height())
            painter.fillRect(whole, self._view.background_color())
            self._scene.render(painter, whole, area)
            painter.end()
            if isinstance(device, QImage) and not device.save(str(target)):
                raise OSError("The picture could not be written.")
            self.status_message.emit(f"Exported to {target}")
        except OSError as error:
            QMessageBox.critical(self, "Export", f"Export failed:\n{error}")
        finally:
            self._scene.exporting = False
            QApplication.restoreOverrideCursor()

    # Context menu ---------------------------------------------------------------------

    def show_menu(self, item: Any, pos: QPointF, global_pos) -> None:
        menu = QMenu(self)
        selected = self.selected_items()
        if item is None:
            menu.addAction("Add Note", lambda: self.add_text(pos, True))
            menu.addAction("Add Text", lambda: self.add_text(pos, False))
            menu.addAction("Add Files...", self.add_files_dialog)
            menu.addAction("Add Folder...", self.add_folder_dialog)
            menu.addAction("Add Frame...", self.add_frame)
            menu.addSeparator()
            menu.addAction("Paste", lambda: self.insert_mime(clipboard_data(), pos))
            menu.addAction("Select All", self.select_all)
            menu.addAction("Zoom to Fit", self.fit_page)
        else:
            if isinstance(item, (PdfCard, DocumentCard)):
                menu.addAction("Edit", lambda: self.open_item(item))
                menu.addAction("Open in Own Tab", lambda: self.open_requested.emit(str(item.path)))
                if isinstance(item, PdfCard) and item.session is not None:
                    menu.addAction("Go to Page...", lambda: self._ask_page(item))
                    if item.session.page_count > 1:
                        menu.addAction("Spread All Pages", lambda: self.spread_pages(item))
                menu.addSeparator()
            elif isinstance(item, (TextCard, FrameCard)):
                menu.addAction("Edit", lambda: self.open_item(item))
            if getattr(item, "source", None):
                menu.addAction("Go to Source", lambda: self.go_to_source(item))
            menu.addAction("Cut", self.cut)
            menu.addAction("Copy", self.copy)
            menu.addAction("Duplicate", self.duplicate)
            menu.addAction("Delete", self.delete_selection)
            menu.addSeparator()
            menu.addAction("Bring to Front", lambda: self.reorder(True))
            menu.addAction("Send to Back", lambda: self.reorder(False))
            menu.addAction("Add Frame Around...", self.add_frame)
            menu.addAction("Unlock" if item.locked else "Lock in Place", self.toggle_lock)
            if any(entry.group for entry in selected):
                menu.addAction("Ungroup", self.ungroup_selection)
            elif len(selected) > 1:
                menu.addAction("Group", self.group_selection)
            if len(selected) > 1:
                menu.addSeparator()
                menu.addAction("Arrange in Grid", self.arrange_selection)
                menu.addAction("Align Left", lambda: self.align_selection("left"))
                menu.addAction("Align Top", lambda: self.align_selection("top"))
            menu.addSeparator()
            menu.addAction("Zoom to Selection", self.fit_page)
        menu.exec(global_pos)

    def _ask_page(self, card: PdfCard) -> None:
        count = card.session.page_count
        page, ok = QInputDialog.getInt(self, "Go to Page", f"Page (1-{count}):", card.page + 1, 1, count)
        if ok:
            before = self.snapshot([card])
            card.set_page(page - 1)
            self.record("Turn Page", before)
