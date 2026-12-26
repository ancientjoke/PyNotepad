"""
Library Service

File management for the library: folders, moving, copying, renaming and
trashing files, plus favorites, tags, recent files and per-document view state.

Annotations are linked to a database record, not to a path, so files keep
their drawings when they are moved or renamed. Files changed outside the app
are recognised again by their content hash.
"""

from __future__ import annotations
import logging
import os
import shutil
from datetime import datetime
from pathlib import Path
from typing import Dict, Iterable, Iterator, List, Optional, Tuple

from PyQt6.QtCore import QFile, QObject, pyqtSignal

from core.filetypes import kind_of
from database.schema import DocumentRecord, TagRecord

logger = logging.getLogger(__name__)

SKIPPED_DIRS = {"__pycache__", "node_modules", "venv", "env", "$RECYCLE.BIN", "System Volume Information"}
MAX_LISTED_FILES = 20000
LINKED_FOLDERS_KEY = "library.linked_folders"


def remap_path(path: Path | str, mapping: Dict[str, str]) -> Optional[Path]:
    """New location of `path` after a move, or None if it was not affected."""
    path = Path(path)
    for old, new in mapping.items():
        if path == Path(old):
            return Path(new)
        try:
            return Path(new) / path.relative_to(old)
        except ValueError:
            continue
    return None


def unique_path(path: Path) -> Path:
    """Return path, or 'name (2).ext' if something is already there."""
    if not path.exists():
        return path
    counter = 2
    while True:
        candidate = path.with_name(f"{path.stem} ({counter}){path.suffix}")
        if not candidate.exists():
            return candidate
        counter += 1


def valid_name(name: str) -> bool:
    """A name that works on every platform."""
    return (
        bool(name.strip())
        and not any(ch in name for ch in '<>:"/\\|?*')
        and name.strip(". ") != ""
        and all(ord(ch) >= 32 for ch in name)
    )


class LibraryService(QObject):
    """
    Signals:
        changed: Files, tags or favorites changed; views should refresh
        paths_moved: Files or folders were moved or renamed ({old: new})
        paths_removed: Files or folders were deleted ([path])
    """

    changed = pyqtSignal()
    paths_moved = pyqtSignal(dict)
    paths_removed = pyqtSignal(list)

    def __init__(self, repositories: Dict, root: Path):
        super().__init__()
        self._documents = repositories["document"]
        self._tags = repositories["tag"]
        self._settings = repositories["settings"]
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self._file_cache: Optional[List[Path]] = None
        self.changed.connect(self.invalidate)

    # ------------------------------------------------------------------
    # Folders
    # ------------------------------------------------------------------

    def subfolder(self, name: str) -> Path:
        """A standard library folder such as 'Boards', created on demand."""
        folder = self.root / name
        folder.mkdir(parents=True, exist_ok=True)
        return folder

    def linked_folders(self) -> List[Path]:
        record = self._settings.get_by_key(LINKED_FOLDERS_KEY).unwrap_or(None)
        return [Path(p) for p in record.value] if record and isinstance(record.value, list) else []

    def _store_linked(self, folders: Iterable[Path]) -> None:
        self._settings.set_value(LINKED_FOLDERS_KEY, [str(f) for f in folders], "list", "library")
        self.changed.emit()

    def link_folder(self, folder: Path) -> bool:
        """Show an external folder in the library without copying anything."""
        folder = Path(folder).resolve()
        folders = self.linked_folders()
        if folder in folders or folder == self.root or self.root in folder.parents:
            return False
        self._store_linked(folders + [folder])
        return True

    def unlink_folder(self, folder: Path) -> None:
        self._store_linked(f for f in self.linked_folders() if f != Path(folder))

    @staticmethod
    def list_folder(folder: Path) -> Tuple[List[Path], List[Path]]:
        """Sub-folders and supported files, both sorted by name."""
        folders, files = [], []
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    if entry.name.startswith(".") or entry.name in SKIPPED_DIRS:
                        continue
                    if entry.is_dir():
                        folders.append(Path(entry.path))
                    elif kind_of(entry.name):
                        files.append(Path(entry.path))
        except OSError as error:
            logger.warning("Cannot read folder %s: %s", folder, error)
        by_name = lambda path: path.name.lower()  # noqa: E731
        return sorted(folders, key=by_name), sorted(files, key=by_name)

    @staticmethod
    def walk_files(folder: Path) -> Iterator[Path]:
        """All supported files below a folder."""
        for current, directories, names in os.walk(folder):
            directories[:] = sorted(
                (d for d in directories if not d.startswith(".") and d not in SKIPPED_DIRS), key=str.lower
            )
            for name in sorted(names, key=str.lower):
                if not name.startswith(".") and kind_of(name):
                    yield Path(current) / name

    def expand(self, paths: Iterable[Path], kinds: Optional[Iterable[str]] = None) -> List[Path]:
        """Replace folders by the files in them; optionally filter by kind."""
        result: List[Path] = []
        for path in map(Path, paths):
            result.extend(self.walk_files(path) if path.is_dir() else [path])
        if kinds is not None:
            kinds = set(kinds)
            result = [path for path in result if kind_of(path) in kinds]
        return list(dict.fromkeys(result))

    def all_files(self) -> List[Path]:
        """Every file in the library and in linked folders (cached)."""
        if self._file_cache is None:
            files: Dict[Path, None] = {}
            for folder in [self.root, *self.linked_folders()]:
                for path in self.walk_files(folder):
                    files[path] = None
                    if len(files) >= MAX_LISTED_FILES:
                        break
            self._file_cache = list(files)
        return self._file_cache

    def invalidate(self) -> None:
        self._file_cache = None

    # ------------------------------------------------------------------
    # File operations
    # ------------------------------------------------------------------

    def create_folder(self, parent: Path, name: str) -> Path:
        folder = Path(parent) / name.strip()
        folder.mkdir(parents=True)
        self.changed.emit()
        return folder

    def rename(self, path: Path, new_name: str) -> Path:
        path = Path(path)
        target = path.with_name(new_name.strip())
        same_file = target.exists() and os.path.samefile(path, target)  # only the letter case changes
        if target.exists() and not same_file:
            raise FileExistsError(f"'{target.name}' already exists.")
        path.rename(target)
        self._moved({str(path): str(target)})
        return target

    def move(self, paths: Iterable[Path], folder: Path) -> List[str]:
        """Move files and folders. Returns error messages."""
        errors, mapping = [], {}
        folder = Path(folder)
        for source in top_level(paths):
            if source.parent == folder or source == folder:
                continue
            if source.is_dir() and source in folder.parents:
                errors.append(f"{source.name}: a folder cannot be moved into itself")
                continue
            try:
                target = unique_path(folder / source.name)
                shutil.move(str(source), str(target))
                mapping[str(source)] = str(target)
            except OSError as error:
                errors.append(f"{source.name}: {error}")
        if mapping:
            self._moved(mapping)
        return errors

    def copy(self, paths: Iterable[Path], folder: Path) -> Tuple[List[Path], List[str]]:
        """Copy files and folders. PDFs keep their annotations."""
        errors, created = [], []
        folder = Path(folder)
        for source in top_level(paths):
            if source.is_dir() and (source == folder or source in folder.parents):
                errors.append(f"{source.name}: a folder cannot be copied into itself")
                continue
            try:
                target = unique_path(folder / source.name)
                if source.is_dir():
                    shutil.copytree(source, target)
                    pairs = [(file, target / file.relative_to(source)) for file in self.walk_files(source)]
                else:
                    shutil.copy2(source, target)
                    pairs = [(source, target)]
                for old, new in pairs:
                    self._copy_annotations(old, new)
                created.append(target)
            except OSError as error:
                errors.append(f"{source.name}: {error}")
        if created:
            self.changed.emit()
        return created, errors

    def trash(self, paths: Iterable[Path], permanently: bool = False) -> List[Path]:
        """Move to the system trash. Returns the paths that could not be removed."""
        failed, removed = [], []
        for path in top_level(paths):
            if permanently:
                try:
                    shutil.rmtree(path) if path.is_dir() else path.unlink()
                    ok = True
                except OSError:
                    ok = False
            else:
                result = QFile.moveToTrash(str(path))
                ok = result[0] if isinstance(result, tuple) else bool(result)
            (removed if ok else failed).append(path)
        if removed:
            for path in removed:
                # Detach the records: a new file with this name must start clean,
                # while a restored file is found again by its content.
                for record in self._records_below(path):
                    self._detach(record)
            self._documents.session.commit()
            self.paths_removed.emit([str(path) for path in removed])
            self.changed.emit()
        return failed

    def _moved(self, mapping: Dict[str, str]) -> None:
        for old, new in mapping.items():
            for record in self._records_below(Path(old)):
                target = remap_path(record.file_path, {old: new})
                if target is None:
                    continue
                stale = self._documents.get_by_file_path(target).unwrap_or(None)
                if stale is not None and stale.id != record.id:
                    self._detach(stale)
                    self._documents.session.flush()
                record.file_path = str(target)
                record.file_name = target.name
        self._documents.session.commit()
        # Linked folders themselves can be renamed too
        linked = self.linked_folders()
        updated = [remap_path(folder, mapping) or folder for folder in linked]
        if updated != linked:
            self._settings.set_value(LINKED_FOLDERS_KEY, [str(f) for f in updated], "list", "library")
        self.paths_moved.emit(mapping)
        self.changed.emit()

    def _records_below(self, path: Path) -> List[DocumentRecord]:
        prefix = str(path)
        return [
            record for record in self._documents.session.query(DocumentRecord).filter(
                DocumentRecord.file_path.startswith(prefix, autoescape=True)
            )
            if record.file_path == prefix or record.file_path.startswith(prefix + os.sep)
        ]

    @staticmethod
    def _detach(record: DocumentRecord) -> None:
        record.file_path = f"{record.file_path}#removed-{record.id}"

    # ------------------------------------------------------------------
    # Document records
    # ------------------------------------------------------------------

    def find_record(self, path: Path) -> Optional[DocumentRecord]:
        return self._documents.get_by_file_path(Path(path)).unwrap_or(None)

    def register(self, path: Path, file_hash: str = "", page_count: int = 0, metadata: Optional[Dict] = None) -> int:
        """Find or create the record for a file and return its id."""
        path = Path(path)
        session = self._documents.session
        record = self.find_record(path)
        if record is None and file_hash:
            # Moved or renamed outside the app: same content, old path is gone
            candidates = session.query(DocumentRecord).filter(DocumentRecord.file_hash == file_hash)
            record = next((c for c in candidates if not Path(c.file_path).exists()), None)
            if record is not None:
                record.file_path, record.file_name = str(path), path.name
        size = path.stat().st_size if path.exists() else 0
        if record is None:
            record = DocumentRecord(
                file_path=str(path), file_name=path.name, file_hash=file_hash,
                file_size_bytes=size, page_count=page_count,
                title=(metadata or {}).get("title") or None,
                author=(metadata or {}).get("author") or None,
            )
            session.add(record)
        elif file_hash and (record.file_hash != file_hash or record.page_count != page_count):
            record.file_hash, record.file_size_bytes, record.page_count = file_hash, size, page_count
        session.commit()
        return record.id

    def resolve(self, path: str, document_id: Optional[int]) -> Path:
        """Current location of a file a whiteboard points to."""
        if Path(path).exists() or not document_id:
            return Path(path)
        record = self._documents.get_by_id(document_id).unwrap_or(None)
        return Path(record.file_path) if record and Path(record.file_path).exists() else Path(path)

    def _copy_annotations(self, source: Path, target: Path) -> None:
        from services.annotation_store import AnnotationStore

        record = self.find_record(source)
        if record is None or kind_of(source) != "pdf":
            return
        store = AnnotationStore(self._documents.session)
        if store.load(record.id):
            store.copy(record.id, self.register(target, record.file_hash, record.page_count))

    # Recent files ------------------------------------------------------

    def mark_opened(self, path: Path) -> None:
        record = self._documents.get_by_id(self.register(path)).unwrap()
        record.date_last_opened = datetime.now()
        record.open_count += 1
        self._documents.session.commit()

    def recent(self, limit: int = 20) -> List[Path]:
        records = self._documents.get_recent(limit=limit * 3).unwrap_or([])
        return [Path(r.file_path) for r in records if Path(r.file_path).exists()][:limit]

    def forget_recent(self, paths: Optional[Iterable[Path]] = None) -> None:
        """Remove files from the recent list (all of them by default)."""
        session = self._documents.session
        query = session.query(DocumentRecord).filter(DocumentRecord.date_last_opened.isnot(None))
        wanted = None if paths is None else {str(p) for p in paths}
        for record in query:
            if wanted is None or record.file_path in wanted:
                record.date_last_opened = None
        session.commit()

    # View state --------------------------------------------------------

    def view_state(self, path: Path) -> Dict:
        record = self.find_record(path)
        if record is None or record.date_last_opened is None:
            return {}
        extra = record.custom_metadata or {}
        return {
            "page": record.last_viewed_page, "zoom": record.last_zoom_level,
            "scroll_x": record.last_scroll_position_x, "scroll_y": record.last_scroll_position_y,
            "rotation": extra.get("rotation", 0), "mode": extra.get("mode"),
        }

    def save_view_state(self, path: Path, state: Dict) -> None:
        record = self.find_record(path)
        if record is None:
            return
        record.last_viewed_page = state["page"]
        record.last_zoom_level = state["zoom"]
        record.last_scroll_position_x = state["scroll_x"]
        record.last_scroll_position_y = state["scroll_y"]
        record.custom_metadata = {
            **(record.custom_metadata or {}), "rotation": state["rotation"], "mode": state["mode"],
        }
        self._documents.session.commit()

    # Bookmarks ----------------------------------------------------------

    def bookmarks(self, document_id: int) -> Dict[int, str]:
        record = self._documents.get_by_id(document_id).unwrap_or(None)
        stored = (record.custom_metadata or {}).get("bookmarks", {}) if record else {}
        return {int(page): title for page, title in stored.items()}

    def set_bookmarks(self, document_id: int, bookmarks: Dict[int, str]) -> None:
        record = self._documents.get_by_id(document_id).unwrap_or(None)
        if record is not None:
            entries = {str(page): title for page, title in sorted(bookmarks.items())}
            record.custom_metadata = {**(record.custom_metadata or {}), "bookmarks": entries}
            self._documents.session.commit()

    # Favorites and tags --------------------------------------------------

    def favorites(self) -> List[Path]:
        records = self._documents.get_favorites().unwrap_or([])
        return [Path(r.file_path) for r in records if Path(r.file_path).exists()]

    def is_favorite(self, path: Path) -> bool:
        record = self.find_record(path)
        return bool(record and record.is_favorite)

    def set_favorite(self, paths: Iterable[Path], favorite: bool) -> None:
        for path in paths:
            self._documents.get_by_id(self.register(path)).unwrap().is_favorite = favorite
        self._documents.session.commit()
        self.changed.emit()

    def tags(self) -> List[str]:
        return [tag.name for tag in self._tags.get_all().unwrap_or([])]

    def create_tag(self, name: str) -> None:
        self._tags.get_or_create(name.strip())
        self.changed.emit()

    def rename_tag(self, old: str, new: str) -> bool:
        """Rename a tag; returns False if the new name is taken."""
        tag = self._tags.get_by_name(old).unwrap_or(None)
        if tag is None or self._tags.get_by_name(new).unwrap_or(None) is not None:
            return False
        tag.name = new
        self._tags.session.commit()
        self.changed.emit()
        return True

    def delete_tag(self, name: str) -> None:
        tag = self._tags.get_by_name(name).unwrap_or(None)
        if tag is not None:
            self._tags.delete(tag.id)
            self.changed.emit()

    def tagged(self, name: str) -> List[Path]:
        query = self._tags.session.query(DocumentRecord).join(DocumentRecord.tags).filter(TagRecord.name == name)
        paths = [Path(record.file_path) for record in query.order_by(DocumentRecord.file_name)]
        return [path for path in paths if path.exists()]

    def tags_of(self, path: Path) -> List[str]:
        record = self.find_record(path)
        return sorted(tag.name for tag in record.tags) if record else []

    def set_tag(self, paths: Iterable[Path], name: str, enabled: bool) -> None:
        tag_id = self._tags.get_or_create(name).unwrap().id
        for path in paths:
            document_id = self.register(path)
            if enabled:
                self._tags.add_to_document(tag_id, document_id)
            else:
                self._tags.remove_from_document(tag_id, document_id)
        self.changed.emit()


def top_level(paths: Iterable[Path]) -> List[Path]:
    """Drop paths that are already covered by a selected parent folder."""
    unique = list(dict.fromkeys(Path(p) for p in paths))
    chosen = set(unique)
    return [path for path in unique if not any(parent in chosen for parent in path.parents)]
