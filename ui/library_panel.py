"""
Library Panel

Sidebar for managing files: collections (folders in the library), linked
folders from anywhere on the computer, favorites, tags and recent documents.
Files and whole folders can be multi-selected, dragged, moved, copied, renamed,
tagged, trashed or put on a whiteboard.
"""

from __future__ import annotations
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

from PyQt6.QtCore import QEvent, QFileSystemWatcher, QMimeData, QSettings, Qt, QTimer, QUrl, pyqtSignal
from PyQt6.QtGui import QGuiApplication, QKeySequence
from PyQt6.QtWidgets import (
    QAbstractItemView,
    QCheckBox,
    QComboBox,
    QDialog,
    QDialogButtonBox,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QInputDialog,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMenu,
    QMessageBox,
    QSplitter,
    QStyle,
    QToolButton,
    QTreeWidget,
    QTreeWidgetItem,
    QVBoxLayout,
    QWidget,
)

from core.filetypes import OPEN_FILTER, PDF, kind_of
from core.pdf_session import merge_pdfs
from services.library_service import LibraryService, top_level, unique_path, valid_name
from ui.clipboard import clipboard_data
from ui.theme import bold_label

DATA = Qt.ItemDataRole.UserRole
MAX_RESULTS = 300
INVALID_NAME = 'A name cannot be empty or contain any of these characters:\n< > : " / \\ | ? *'


def show_in_file_manager(path: Path) -> None:
    """Open the system file manager at a file or folder."""
    path = Path(path)
    if sys.platform == "win32":
        command = ["explorer", str(path)] if path.is_dir() else f'explorer /select,"{path}"'
    elif sys.platform == "darwin":
        command = ["open", str(path)] if path.is_dir() else ["open", "-R", str(path)]
    else:
        command = ["xdg-open", str(path if path.is_dir() else path.parent)]
    try:
        subprocess.Popen(command)
    except OSError as error:
        QMessageBox.warning(None, "Show in Folder", f"The file manager could not be opened:\n{error}")


class AddToCollectionDialog(QDialog):
    """Dialog for putting documents into a collection."""
    
    def __init__(self, collections: List[str], parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setWindowTitle("Add to Collection")
        self.setMinimumWidth(300)
        
        layout = QVBoxLayout(self)
        layout.addWidget(QLabel("Select collection:"))
        
        self._collection_combo = QComboBox()
        self._collection_combo.addItems(collections)
        layout.addWidget(self._collection_combo)
        
        self._copy_file_check = QCheckBox("Keep the original file where it is")
        self._copy_file_check.setChecked(True)
        layout.addWidget(self._copy_file_check)
        
        button_box = QDialogButtonBox(
            QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel
        )
        button_box.accepted.connect(self.accept)
        button_box.rejected.connect(self.reject)
        layout.addWidget(button_box)
    
    def get_data(self) -> dict:
        return {
            "collection": self._collection_combo.currentText(),
            "copy_file": self._copy_file_check.isChecked(),
        }


class LibraryTree(QTreeWidget):
    """Tree that drags real files, inside the app and out of it."""
    
    files_dropped = pyqtSignal(list, object, bool)  # paths, target item data, copy
    
    def __init__(self, on_key: Callable[[Any], bool]):
        super().__init__()
        self._on_key = on_key
        self.setHeaderHidden(True)
        self.setIndentation(16)
        self.setUniformRowHeights(True)
        self.setSelectionMode(QAbstractItemView.SelectionMode.ExtendedSelection)
        self.setDragDropMode(QAbstractItemView.DragDropMode.DragDrop)
        self.setDefaultDropAction(Qt.DropAction.MoveAction)
        self.setAutoExpandDelay(600)
        self.setExpandsOnDoubleClick(False)
        self.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
    
    def event(self, event) -> bool:
        # Claim the file shortcuts before the main menu takes them for the open document
        if event.type() == QEvent.Type.ShortcutOverride and any(
            event.matches(key) for key in (
                QKeySequence.StandardKey.Copy, QKeySequence.StandardKey.Cut,
                QKeySequence.StandardKey.Paste, QKeySequence.StandardKey.SelectAll,
            )
        ):
            event.accept()
            return True
        return super().event(event)
    
    def keyPressEvent(self, event) -> None:
        if not self._on_key(event):
            super().keyPressEvent(event)
    
    def mimeTypes(self) -> List[str]:
        return ["text/uri-list"]
    
    def mimeData(self, items) -> QMimeData:
        mime = QMimeData()
        paths = [item.data(0, DATA)["path"] for item in items if item.data(0, DATA).get("path")]
        mime.setUrls([QUrl.fromLocalFile(path) for path in dict.fromkeys(paths)])
        return mime
    
    def supportedDropActions(self):
        return Qt.DropAction.MoveAction | Qt.DropAction.CopyAction
    
    def _target(self, event) -> Optional[Dict[str, Any]]:
        item = self.itemAt(event.position().toPoint())
        while item is not None:
            data = item.data(0, DATA)
            if data["type"] in ("folder", "collections_root", "favorites", "tag", "folders_root"):
                return data
            item = item.parent()
        return None
    
    def dragEnterEvent(self, event) -> None:
        if event.mimeData().hasUrls():
            super().dragEnterEvent(event)
            event.accept()
    
    def dragMoveEvent(self, event) -> None:
        super().dragMoveEvent(event)
        if event.mimeData().hasUrls() and self._target(event) is not None:
            event.accept()
        else:
            event.ignore()
    
    def dropEvent(self, event) -> None:
        paths = [Path(url.toLocalFile()) for url in event.mimeData().urls() if url.isLocalFile()]
        target = self._target(event)
        self.setState(QAbstractItemView.State.NoState)
        if paths and target is not None:
            # Files from outside are always copied; nothing disappears from the desktop
            inside = event.source() is self
            control = bool(event.modifiers() & Qt.KeyboardModifier.ControlModifier)
            event.setDropAction(Qt.DropAction.CopyAction)
            event.accept()
            QTimer.singleShot(0, lambda: self.files_dropped.emit(paths, target, control or not inside))


class LibraryPanel(QWidget):
    """
    Library panel for document management.
    
    Signals:
        open_requested: Files should be opened ([path])
        board_requested: Put files or folders on a whiteboard ([path], on a new board)
        create_requested: Create something in a folder (kind, folder path)
        content_search_requested: Search inside all files (text)
    """
    
    open_requested = pyqtSignal(list)
    board_requested = pyqtSignal(list, bool)
    create_requested = pyqtSignal(str, str)
    content_search_requested = pyqtSignal(str)
    
    def __init__(self, services: Dict[str, Any], parent: Optional[QWidget] = None):
        super().__init__(parent)
        self._library: LibraryService = services["library"]
        self._expanded: Set[Tuple[str, str]] = {("collections_root", ""), ("folders_root", ""), ("tags_root", "")}
        saved = QSettings().value("Library/expanded")
        if isinstance(saved, list):
            self._expanded.update(tuple(entry) for entry in saved if len(entry) == 2)
        self._listings: Dict[str, Tuple] = {}
        self._cut: List[Path] = []
        self._filtering = False
        
        self._setup_ui()
        self._watcher = QFileSystemWatcher(self)
        self._watcher.directoryChanged.connect(self._on_folder_changed)
        self._reload_timer = QTimer(self)
        self._reload_timer.setSingleShot(True)
        self._reload_timer.timeout.connect(self.refresh)
        self._filter_timer = QTimer(self)
        self._filter_timer.setSingleShot(True)
        self._filter_timer.timeout.connect(self._apply_filter)
        self._library.changed.connect(lambda: self._reload_timer.start(30))
        self.refresh()
    
    def _setup_ui(self) -> None:
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        
        search_layout = QHBoxLayout()
        search_layout.setContentsMargins(8, 8, 8, 8)
        self._search_edit = QLineEdit()
        self._search_edit.setPlaceholderText("Search library...")
        self._search_edit.setToolTip("Filters by name; #tag filters by tag\nEnter searches inside the files")
        self._search_edit.setClearButtonEnabled(True)
        self._search_edit.textChanged.connect(lambda _: self._filter_timer.start(150))
        self._search_edit.returnPressed.connect(
            lambda: self.content_search_requested.emit(self._search_edit.text().strip())
        )
        search_layout.addWidget(self._search_edit)
        layout.addLayout(search_layout)
        
        splitter = QSplitter(Qt.Orientation.Vertical)
        layout.addWidget(splitter)
        
        add_button = QToolButton()
        add_button.setText("+")
        add_button.setToolTip("Add collections, documents and folders")
        add_button.setPopupMode(QToolButton.ToolButtonPopupMode.InstantPopup)
        add_menu = QMenu(add_button)
        add_menu.aboutToShow.connect(lambda: self._fill_add_menu(add_menu))
        add_button.setMenu(add_menu)
        self._tree = LibraryTree(self._tree_key_press)
        self._tree.itemExpanded.connect(self._on_expanded)
        self._tree.itemCollapsed.connect(self._on_collapsed)
        self._tree.itemDoubleClicked.connect(self._on_double_clicked)
        self._tree.customContextMenuRequested.connect(self._on_tree_menu)
        self._tree.files_dropped.connect(self._on_dropped)
        splitter.addWidget(self._section("Documents", self._tree, add_button))
        
        self._recent = QListWidget()
        self._recent.setSelectionMode(QAbstractItemView.SelectionMode.ExtendedSelection)
        self._recent.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
        self._recent.itemActivated.connect(lambda _: self.open_requested.emit(self._recent_selection()))
        self._recent.customContextMenuRequested.connect(self._on_recent_menu)
        splitter.addWidget(self._section("Recent Documents", self._recent))
        splitter.setSizes([400, 200])
    
    @staticmethod
    def _section(title: str, content: QWidget, button: Optional[QWidget] = None) -> QWidget:
        section = QWidget()
        layout = QVBoxLayout(section)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        header = QFrame()
        header.setFrameShape(QFrame.Shape.StyledPanel)
        header_layout = QHBoxLayout(header)
        header_layout.setContentsMargins(8, 4, 8, 4)
        header_layout.addWidget(bold_label(title))
        header_layout.addStretch()
        if button is not None:
            header_layout.addWidget(button)
        layout.addWidget(header)
        layout.addWidget(content)
        return section
    
    def save_state(self) -> None:
        QSettings().setValue("Library/expanded", [list(entry) for entry in self._expanded])
    
    # ------------------------------------------------------------------
    # Filling the tree
    # ------------------------------------------------------------------
    
    def refresh(self) -> None:
        """Rebuild everything, keeping what is expanded and selected."""
        self.refresh_recent()
        if self._search_edit.text().strip():
            self._apply_filter()
            return
        self._filtering = False
        selected = {str(path) for path in self.selected_paths()}
        scroll = self._tree.verticalScrollBar().value()
        self._tree.setUpdatesEnabled(False)
        self._tree.blockSignals(True)
        self._tree.clear()
        self._listings.clear()
        top = self._tree.invisibleRootItem()
        for name, kind in (
            ("All Documents", "all"), ("Favorites", "favorites"), ("Collections", "collections_root"),
            ("Folders", "folders_root"), ("Tags", "tags_root"),
        ):
            item = self._make_item(name, {"type": kind, "path": ""}, has_children=True)
            top.addChild(item)
            if (kind, "") in self._expanded:
                self._populate(item)
                item.setExpanded(True)
        self._select_paths(selected)
        self._tree.blockSignals(False)
        self._tree.setUpdatesEnabled(True)
        self._tree.verticalScrollBar().setValue(scroll)
        self._watch()
    
    def _make_item(self, name: str, data: Dict[str, Any], has_children: bool = False) -> QTreeWidgetItem:
        item = QTreeWidgetItem([name])
        item.setData(0, DATA, data)
        path = data.get("path")
        if path:
            item.setToolTip(0, path)
        icon = {"folder": QStyle.StandardPixmap.SP_DirIcon, "document": QStyle.StandardPixmap.SP_FileIcon}.get(data["type"])
        if icon is not None:
            item.setIcon(0, self.style().standardIcon(icon))
        flags = Qt.ItemFlag.ItemIsEnabled | Qt.ItemFlag.ItemIsSelectable | Qt.ItemFlag.ItemIsDropEnabled
        if path and data["type"] in ("folder", "document"):
            flags |= Qt.ItemFlag.ItemIsDragEnabled
        item.setFlags(flags)
        if has_children:
            # Children are read when the item is opened, so huge folders cost nothing
            item.setChildIndicatorPolicy(QTreeWidgetItem.ChildIndicatorPolicy.ShowIndicator)
        return item
    
    def _populate(self, item: QTreeWidgetItem) -> None:
        data = item.data(0, DATA)
        if data.get("loaded"):
            return
        item.setData(0, DATA, {**data, "loaded": True})
        kind = data["type"]
        if kind == "all":
            self._add_files(item, self._library.all_files())
        elif kind == "favorites":
            self._add_files(item, self._library.favorites())
        elif kind == "collections_root":
            self._add_folder_contents(item, self._library.root)
        elif kind == "folder":
            self._add_folder_contents(item, Path(data["path"]))
        elif kind == "folders_root":
            for folder in self._library.linked_folders():
                name = folder.name or str(folder)
                self._add_folder(item, folder, name if folder.exists() else f"{name} (not found)", linked=True)
        elif kind == "tags_root":
            for tag in self._library.tags():
                self._add_child(item, tag, {"type": "tag", "path": "", "name": tag}, ("tag", tag))
        elif kind == "tag":
            self._add_files(item, self._library.tagged(data["name"]))
        if item.childCount() == 0:
            item.setChildIndicatorPolicy(QTreeWidgetItem.ChildIndicatorPolicy.DontShowIndicator)
    
    def _add_child(self, parent: QTreeWidgetItem, name: str, data: Dict, key: Tuple[str, str]) -> None:
        child = self._make_item(name, data, has_children=True)
        parent.addChild(child)
        if key in self._expanded:
            self._populate(child)
            child.setExpanded(True)
    
    def _add_folder(self, parent: QTreeWidgetItem, folder: Path, name: str, linked: bool = False) -> None:
        self._add_child(
            parent, name, {"type": "folder", "path": str(folder), "linked": linked}, ("folder", str(folder))
        )
    
    def _add_folder_contents(self, item: QTreeWidgetItem, folder: Path) -> None:
        folders, files = self._library.list_folder(folder)
        self._listings[str(folder)] = (tuple(folders), tuple(files))
        for child in folders:
            self._add_folder(item, child, child.name)
        self._add_files(item, files)
    
    def _add_files(self, item: QTreeWidgetItem, files: List[Path]) -> None:
        item.addChildren([self._make_item(p.name, {"type": "document", "path": str(p)}) for p in files])
    
    @staticmethod
    def _key(item: QTreeWidgetItem) -> Tuple[str, str]:
        data = item.data(0, DATA)
        return data["type"], data.get("name") or data.get("path", "")
    
    def _on_expanded(self, item: QTreeWidgetItem) -> None:
        if self._filtering:
            return
        self._expanded.add(self._key(item))
        self._populate(item)
        self._watch()
    
    def _on_collapsed(self, item: QTreeWidgetItem) -> None:
        if not self._filtering:
            self._expanded.discard(self._key(item))
    
    def _watch(self) -> None:
        """Watch the folders whose contents are visible."""
        wanted = {path for path in self._listings if Path(path).is_dir()}
        current = set(self._watcher.directories())
        if current - wanted:
            self._watcher.removePaths(list(current - wanted))
        if wanted - current:
            self._watcher.addPaths(list(wanted - current))
    
    def _on_folder_changed(self, folder: str) -> None:
        # Autosave touches the folders all the time; only new or missing names matter
        folders, files = self._library.list_folder(Path(folder))
        if self._listings.get(folder) != (tuple(folders), tuple(files)):
            self._library.invalidate()
            if not self._reload_timer.isActive():
                self._reload_timer.start(200)
    
    def _apply_filter(self) -> None:
        """Show matching files as a flat list."""
        words = self._search_edit.text().lower().split()
        if not words:
            if self._filtering:
                self.refresh()
            return
        tags = [word[1:] for word in words if word.startswith("#") and len(word) > 1]
        names = [word for word in words if not word.startswith("#")]
        files = self._library.all_files()
        for tag in tags:
            matching = {p for name in self._library.tags() if tag in name.lower() for p in self._library.tagged(name)}
            files = [path for path in files if path in matching] or sorted(matching)
        hits = [path for path in files if all(word in path.name.lower() for word in names)]
        self._filtering = True
        self._tree.clear()
        root = self._make_item(f"Results ({len(hits)})", {"type": "results", "path": ""}, has_children=True)
        self._tree.addTopLevelItem(root)
        self._add_files(root, hits[:MAX_RESULTS])
        root.setExpanded(True)
    
    def refresh_recent(self) -> None:
        self._recent.clear()
        for path in self._library.recent():
            item = QListWidgetItem(path.name)
            item.setData(DATA, str(path))
            item.setToolTip(str(path))
            self._recent.addItem(item)
    
    # ------------------------------------------------------------------
    # Selection
    # ------------------------------------------------------------------
    
    def _all_items(self, parent: Optional[QTreeWidgetItem] = None):
        parent = parent or self._tree.invisibleRootItem()
        for index in range(parent.childCount()):
            child = parent.child(index)
            yield child
            yield from self._all_items(child)
    
    def _select_paths(self, paths: Set[str]) -> None:
        if paths:
            for item in self._all_items():
                if item.data(0, DATA).get("path") in paths:
                    item.setSelected(True)
                    paths = paths - {item.data(0, DATA)["path"]}
    
    def selected_paths(self) -> List[Path]:
        paths = (item.data(0, DATA).get("path") for item in self._tree.selectedItems())
        return [Path(path) for path in dict.fromkeys(paths) if path]
    
    def _recent_selection(self) -> List[str]:
        return [item.data(DATA) for item in self._recent.selectedItems()]
    
    def reveal(self, path: Path) -> None:
        """Open the folders above a file and select it."""
        self._search_edit.clear()
        for base, kind in [(self._library.root, "collections_root")] + [
            (folder, "folders_root") for folder in self._library.linked_folders()
        ]:
            if base in path.parents:
                self._expanded.add((kind, ""))
                folder = path.parent
                while folder != base:
                    self._expanded.add(("folder", str(folder)))
                    folder = folder.parent
                if kind == "folders_root":
                    self._expanded.add(("folder", str(base)))
                self._tree.clearSelection()
                self.refresh()
                self._select_paths({str(path)})
                if self._tree.selectedItems():
                    self._tree.scrollToItem(self._tree.selectedItems()[0])
                return
    
    # ------------------------------------------------------------------
    # Mouse and keyboard
    # ------------------------------------------------------------------
    
    def _on_double_clicked(self, item: QTreeWidgetItem, _column: int) -> None:
        data = item.data(0, DATA)
        if data["type"] == "document":
            self.open_requested.emit([data["path"]])
        else:
            item.setExpanded(not item.isExpanded())
    
    def _tree_key_press(self, event) -> bool:
        """Keyboard commands for the selected files. False if the tree should handle the key."""
        paths = self.selected_paths()
        key = event.key()
        if key in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
            self._open(paths)
        elif key == Qt.Key.Key_Delete:
            self._delete_selected()
        elif key == Qt.Key.Key_F2 and len(paths) == 1:
            self.rename(paths[0])
        elif event.matches(QKeySequence.StandardKey.Copy):
            self._copy_paths(paths)
        elif event.matches(QKeySequence.StandardKey.Cut):
            self._copy_paths(paths, cut=True)
        elif event.matches(QKeySequence.StandardKey.Paste):
            self._paste_into(self._target_folder())
        else:
            return False
        return True
    
    def _on_dropped(self, paths: List[Path], target: Dict[str, Any], copy: bool) -> None:
        kind = target["type"]
        if kind == "favorites":
            self._library.set_favorite(self._library.expand(paths), True)
        elif kind == "tag":
            self._library.set_tag(self._library.expand(paths), target["name"], True)
        elif kind == "folders_root":
            for path in paths:
                self.link_folder(path if path.is_dir() else path.parent)
        else:
            folder = Path(target["path"]) if target["path"] else self._library.root
            self.transfer(paths, folder, copy)
    
    # ------------------------------------------------------------------
    # Menus
    # ------------------------------------------------------------------
    
    def _target_folder(self) -> Path:
        """Folder that new things go to: the selected one, or the library itself."""
        for item in self._tree.selectedItems():
            data = item.data(0, DATA)
            if data["type"] == "folder":
                return Path(data["path"])
            if data["type"] == "document" and item.parent() is not None:
                if item.parent().data(0, DATA)["type"] in ("folder", "collections_root"):
                    return Path(data["path"]).parent
        return self._library.root
    
    def _fill_add_menu(self, menu: QMenu) -> None:
        menu.clear()
        folder = self._target_folder()
        place = "" if folder == self._library.root else f" in '{folder.name}'"
        self._fill_create_menu(menu, folder, place)
        menu.addSeparator()
        menu.addAction("Link Folder...", self.link_folder_dialog)
        menu.addAction("New Tag...", self._add_tag)
    
    def _fill_create_menu(self, menu: QMenu, folder: Path, place: str = "") -> None:
        menu.addAction(f"New Collection{place}...", lambda: self.create_folder(folder))
        for label, kind in (("New Whiteboard", "board"), ("New Document", "note"), ("New Notebook (PDF)", "notebook")):
            menu.addAction(f"{label}{place}...", lambda k=kind: self.create_requested.emit(k, str(folder)))
        menu.addSeparator()
        menu.addAction(f"Import Files{place}...", lambda: self.import_files(folder))
        menu.addAction(f"Import Folder{place}...", lambda: self.import_folder(folder))
    
    def _on_tree_menu(self, pos) -> None:
        item = self._tree.itemAt(pos)
        menu = QMenu(self)
        data = item.data(0, DATA) if item is not None else {"type": "collections_root", "path": ""}
        paths = self.selected_paths()
        kind = data["type"]
        if kind in ("document", "folder") and paths:
            self._fill_path_menu(menu, paths, data)
        elif kind == "collections_root":
            self._fill_create_menu(menu, self._library.root)
            menu.addSeparator()
            menu.addAction("Paste", lambda: self._paste_into(self._library.root)).setEnabled(self._can_paste())
            menu.addAction("Open Library Folder", lambda: show_in_file_manager(self._library.root))
        elif kind == "folders_root":
            menu.addAction("Link Folder...", self.link_folder_dialog)
        elif kind == "tags_root":
            menu.addAction("New Tag...", self._add_tag)
        elif kind == "tag":
            files = self._library.tagged(data["name"])
            menu.addAction("Open All", lambda: self._open(files)).setEnabled(bool(files))
            menu.addAction("Put on New Whiteboard", lambda: self.board_requested.emit([str(f) for f in files], True))
            menu.addAction("Rename...", lambda: self._rename_tag(data["name"]))
            menu.addAction("Delete Tag...", lambda: self._delete_tag(data["name"]))
        if kind not in ("document",):
            menu.addSeparator()
            menu.addAction("Refresh", self._force_refresh)
        menu.exec(self._tree.viewport().mapToGlobal(pos))
    
    def _force_refresh(self) -> None:
        self._library.invalidate()
        self.refresh()
    
    def _fill_path_menu(self, menu: QMenu, paths: List[Path], data: Dict[str, Any]) -> None:
        """Actions for any mix of selected files and folders."""
        single = paths[0] if len(paths) == 1 else None
        folder = single if single is not None and single.is_dir() else None
        files = self._library.expand(paths)
        suffix = "" if single is not None and folder is None else f" ({len(files)} files)"
        menu.addAction("Open" + suffix, lambda: self._open(paths)).setEnabled(bool(files))
        names = [str(path) for path in paths]
        menu.addAction("Add to Current Whiteboard", lambda: self.board_requested.emit(names, False))
        menu.addAction("Put on New Whiteboard", lambda: self.board_requested.emit(names, True))
        menu.addSeparator()
        if folder is not None:
            self._fill_create_menu(menu.addMenu("New and Import"), folder)
        favorite = bool(files) and all(self._library.is_favorite(path) for path in files[:200])
        menu.addAction(
            "Remove from Favorites" if favorite else "Add to Favorites",
            lambda: self._library.set_favorite(files, not favorite),
        ).setEnabled(bool(files))
        self._fill_tag_menu(menu.addMenu("Tags"), files)
        pdfs = [path for path in files if kind_of(path) == PDF]
        if len(pdfs) > 1:
            menu.addAction(f"Merge {len(pdfs)} PDFs...", lambda: self._merge(pdfs))
        menu.addSeparator()
        menu.addAction("Cut", lambda: self._copy_paths(paths, cut=True))
        menu.addAction("Copy", lambda: self._copy_paths(paths))
        target = folder or paths[0].parent
        menu.addAction("Paste", lambda: self._paste_into(target)).setEnabled(self._can_paste())
        menu.addAction("Duplicate", lambda: self._duplicate(paths))
        self._fill_move_menu(menu.addMenu("Move to"), paths, copy=False)
        self._fill_move_menu(menu.addMenu("Copy to"), paths, copy=True)
        if single is not None:
            menu.addAction("Rename...", lambda: self.rename(single))
        menu.addSeparator()
        menu.addAction("Show in Folder", lambda: show_in_file_manager(paths[0]))
        menu.addAction("Copy Path", lambda: QGuiApplication.clipboard().setText("\n".join(names)))
        menu.addSeparator()
        if data.get("linked"):
            linked = [Path(i.data(0, DATA)["path"]) for i in self._tree.selectedItems() if i.data(0, DATA).get("linked")]
            menu.addAction("Remove from Library", lambda: [self._library.unlink_folder(path) for path in linked])
        menu.addAction("Delete...", self._delete_selected)
    
    def _fill_tag_menu(self, menu: QMenu, files: List[Path]) -> None:
        sample = files[:200]
        for tag in self._library.tags():
            action = menu.addAction(tag)
            action.setCheckable(True)
            action.setChecked(bool(sample) and all(tag in self._library.tags_of(path) for path in sample))
            action.triggered.connect(lambda checked, t=tag: self._library.set_tag(files, t, checked))
        menu.addSeparator()
        menu.addAction("New Tag...", lambda: self._add_tag(files))
        menu.setEnabled(bool(files))
    
    def _fill_move_menu(self, menu: QMenu, paths: List[Path], copy: bool) -> None:
        menu.addAction("Library", lambda: self.transfer(paths, self._library.root, copy))
        for name, folder in list(self.collections().items())[:60]:
            menu.addAction(name, lambda f=folder: self.transfer(paths, f, copy))
        menu.addSeparator()
        menu.addAction("Other Folder...", lambda: self._transfer_dialog(paths, copy))
    
    def _on_recent_menu(self, pos) -> None:
        paths = self._recent_selection()
        menu = QMenu(self)
        if paths:
            menu.addAction("Open", lambda: self.open_requested.emit(paths))
            menu.addAction("Add to Current Whiteboard", lambda: self.board_requested.emit(paths, False))
            menu.addAction("Add to Collection...", lambda: self.add_to_collection([Path(path) for path in paths]))
            menu.addAction("Show in Folder", lambda: show_in_file_manager(Path(paths[0])))
            menu.addSeparator()
            menu.addAction("Remove from Recent", lambda: self._forget_recent([Path(path) for path in paths]))
        menu.addAction("Clear Recent Documents", lambda: self._forget_recent(None))
        menu.exec(self._recent.viewport().mapToGlobal(pos))
    
    def _forget_recent(self, paths: Optional[List[Path]]) -> None:
        self._library.forget_recent(paths)
        self.refresh_recent()
    
    # ------------------------------------------------------------------
    # Actions
    # ------------------------------------------------------------------
    
    def _open(self, paths: List[Path]) -> None:
        files = self._library.expand(paths)
        if len(files) > 15 and QMessageBox.question(
            self, "Open", f"Open {len(files)} files at once?"
        ) != QMessageBox.StandardButton.Yes:
            return
        if files:
            self.open_requested.emit([str(path) for path in files])
    
    def _run(self, title: str, action: Callable) -> Any:
        """Run a file operation and show what went wrong, if anything."""
        try:
            return action()
        except (OSError, ValueError) as error:
            QMessageBox.critical(self, title, str(error))
            return None
        except Exception as error:  # MuPDF raises its own exception types
            QMessageBox.critical(self, title, f"{type(error).__name__}: {error}")
            return None
    
    def _ask_name(self, title: str, label: str, text: str = "") -> str:
        name, ok = QInputDialog.getText(self, title, label, text=text)
        if not ok:
            return ""
        if not valid_name(name):
            QMessageBox.warning(self, title, INVALID_NAME)
            return ""
        return name.strip()
    
    def create_folder(self, parent: Optional[Path] = None) -> None:
        parent = parent or self._library.root
        name = self._ask_name("New Collection", "Name:")
        if name:
            self._expanded.add(("folder", str(parent)))
            self._run("New Collection", lambda: self._library.create_folder(parent, name))
    
    def rename(self, path: Path) -> None:
        name = self._ask_name("Rename", "New name:", path.name)
        if name and name != path.name:
            if path.is_file() and Path(name).suffix.lower() != path.suffix.lower():
                name += path.suffix  # losing the suffix by accident makes a file unusable
            self._run("Rename", lambda: self._library.rename(path, name))
    
    def transfer(self, paths: List[Path], folder: Path, copy: bool) -> None:
        """Move or copy files and folders into a folder."""
        self._expanded.add(("folder", str(folder)))
        errors = self._library.copy(paths, folder)[1] if copy else self._library.move(paths, folder)
        if errors:
            QMessageBox.warning(self, "Copy" if copy else "Move", "\n".join(errors[:12]))
    
    def _transfer_dialog(self, paths: List[Path], copy: bool) -> None:
        name = QFileDialog.getExistingDirectory(self, "Copy to" if copy else "Move to")
        if name:
            self.transfer(paths, Path(name).resolve(), copy)
    
    def _duplicate(self, paths: List[Path]) -> None:
        errors: List[str] = []
        for path in top_level(paths):
            errors += self._library.copy([path], path.parent)[1]
        if errors:
            QMessageBox.warning(self, "Duplicate", "\n".join(errors[:12]))
    
    def _delete_selected(self) -> None:
        tags = [i.data(0, DATA)["name"] for i in self._tree.selectedItems() if i.data(0, DATA)["type"] == "tag"]
        if tags:
            self._delete_tag(tags[0])
            return
        paths = top_level(self.selected_paths())
        linked = set(self._library.linked_folders())
        if any(path in linked for path in paths):
            # Never trash a whole linked folder from here, only stop showing it
            for path in paths:
                if path in linked:
                    self._library.unlink_folder(path)
            return
        self.delete(paths)
    
    def delete(self, paths: List[Path]) -> None:
        if not paths:
            return
        what = f"'{paths[0].name}'" if len(paths) == 1 else f"{len(paths)} items"
        inside = len(self._library.expand(paths))
        if any(path.is_dir() for path in paths):
            what += f" ({inside} documents)"
        if QMessageBox.question(self, "Delete", f"Move {what} to the trash?") != QMessageBox.StandardButton.Yes:
            return
        failed = self._library.trash(paths)
        if failed and QMessageBox.question(
            self, "Delete", f"{len(failed)} item(s) cannot be moved to the trash.\nDelete them permanently?"
        ) == QMessageBox.StandardButton.Yes:
            failed = self._library.trash(failed, permanently=True)
            if failed:
                QMessageBox.warning(self, "Delete", "Could not delete:\n" + "\n".join(p.name for p in failed))
    
    def _copy_paths(self, paths: List[Path], cut: bool = False) -> None:
        if paths:
            mime = QMimeData()
            mime.setUrls([QUrl.fromLocalFile(str(path)) for path in paths])
            QGuiApplication.clipboard().setMimeData(mime)
            self._cut = list(paths) if cut else []
    
    @staticmethod
    def _can_paste() -> bool:
        return clipboard_data().hasUrls()
    
    def _paste_into(self, folder: Path) -> None:
        paths = [Path(u.toLocalFile()) for u in clipboard_data().urls() if u.isLocalFile()]
        if not paths:
            return
        moving = bool(self._cut) and set(paths) == set(self._cut)
        self._cut = []
        self.transfer(paths, folder, copy=not moving)
    
    def import_files(self, folder: Path) -> None:
        names, _ = QFileDialog.getOpenFileNames(self, "Import Files", "", OPEN_FILTER)
        if names:
            self.transfer([Path(name) for name in names], folder, copy=True)
    
    def import_folder(self, folder: Optional[Path] = None) -> None:
        name = QFileDialog.getExistingDirectory(self, "Import Folder")
        if name:
            self.transfer([Path(name)], folder or self._library.root, copy=True)
    
    def link_folder_dialog(self) -> None:
        name = QFileDialog.getExistingDirectory(self, "Link Folder")
        if name:
            self.link_folder(Path(name))
    
    def link_folder(self, folder: Path) -> None:
        self._expanded.update({("folders_root", ""), ("folder", str(folder.resolve()))})
        if not self._library.link_folder(folder):
            self.refresh()
    
    def _merge(self, pdfs: List[Path]) -> None:
        name = self._ask_name("Merge PDFs", "Name of the new PDF:", f"{pdfs[0].parent.name or 'Merged'} merged")
        if name:
            target = unique_path(pdfs[0].with_name(name if name.lower().endswith(".pdf") else f"{name}.pdf"))
            self._run("Merge PDFs", lambda: merge_pdfs(pdfs, target))
            self._library.changed.emit()
    
    def _add_tag(self, files: Optional[List[Path]] = None) -> None:
        name, ok = QInputDialog.getText(self, "New Tag", "Tag name:")
        if ok and name.strip():
            self._library.create_tag(name)
            if files:
                self._library.set_tag(files, name.strip(), True)
    
    def _rename_tag(self, old: str) -> None:
        name, ok = QInputDialog.getText(self, "Rename Tag", "New name:", text=old)
        if ok and name.strip() and name.strip() != old and not self._library.rename_tag(old, name.strip()):
            QMessageBox.warning(self, "Rename Tag", f"The tag '{name}' already exists.")
    
    def _delete_tag(self, name: str) -> None:
        if QMessageBox.question(
            self, "Delete Tag", f"Delete the tag '{name}'?\nThe documents themselves are kept."
        ) == QMessageBox.StandardButton.Yes:
            self._library.delete_tag(name)
    
    # Collections ------------------------------------------------------------
    
    def collections(self) -> Dict[str, Path]:
        """All folders of the library by relative name, including nested ones."""
        result: Dict[str, Path] = {}
        
        def collect(folder: Path) -> None:
            for child in self._library.list_folder(folder)[0]:
                result[child.relative_to(self._library.root).as_posix()] = child
                collect(child)
        
        collect(self._library.root)
        return result
    
    def add_to_collection(self, paths: List[Path]) -> None:
        collections = self.collections()
        if not collections:
            self.create_folder()
            collections = self.collections()
        if not collections:
            return
        dialog = AddToCollectionDialog(list(collections), self)
        if dialog.exec() == QDialog.DialogCode.Accepted:
            data = dialog.get_data()
            self.transfer(paths, collections[data["collection"]], data["copy_file"])
