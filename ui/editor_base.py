"""
Editor Base

What the main window can ask of any tab: PDF viewer, whiteboard, document
writer or code editor. Defaults do nothing, so each editor only implements
what makes sense for it.
"""

from __future__ import annotations
import json
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PyQt6.QtCore import QTimer


class EditorBase:
    """
    Mixin for tab widgets. Subclasses are QWidgets that define the signals

        state_changed: Anything shown in toolbars, status bar or tab changed
        status_message: Text to show in the status bar (str)
    """

    can_find = False
    can_zoom = False
    can_print = False
    can_replace = False

    @property
    def file_path(self) -> Optional[Path]:
        return getattr(self, "_file_path", None)

    def set_file_path(self, path: Path) -> None:
        """The file was moved or renamed on disk."""
        self._file_path = Path(path)
        self.state_changed.emit()

    def active_editor(self) -> EditorBase:
        """The editor that commands go to (a whiteboard can host another one)."""
        return self

    def title(self) -> str:
        return self.file_path.name if self.file_path else "Untitled"

    def status_text(self) -> str:
        return ""

    # Saving ---------------------------------------------------------------

    def has_unsaved_changes(self) -> bool:
        """True if closing now would lose work."""
        return False

    def save(self) -> bool:
        return True

    def save_as(self) -> bool:
        return False

    def export(self) -> None:
        pass

    def print_document(self) -> None:
        pass

    def shutdown(self) -> None:
        """Release files and timers. Called once, just before the tab goes away."""

    # Editing --------------------------------------------------------------

    def can_undo(self) -> bool:
        return False

    def can_redo(self) -> bool:
        return False

    def undo(self) -> None:
        pass

    def redo(self) -> None:
        pass

    def cut(self) -> None:
        pass

    def copy(self) -> None:
        pass

    def paste(self) -> None:
        pass

    def select_all(self) -> None:
        pass

    # Places ---------------------------------------------------------------

    def place(self) -> Dict[str, Any]:
        """Where the user is in this document, for going back later."""
        return {}

    def go_to_place(self, place: Dict[str, Any]) -> None:
        pass

    def outline(self) -> List[Tuple[int, str, Any]]:
        """Headings, functions or similar as (level from 1, title, target)."""
        return []

    def go_to_outline(self, target: Any) -> None:
        pass

    # Finding --------------------------------------------------------------

    def find(self, text: str, backward: bool = False) -> None:
        """Jump to the next match; reports the result through status_message."""

    def clear_find(self) -> None:
        pass

    # Zoom -----------------------------------------------------------------

    @property
    def zoom_level(self) -> float:
        return 1.0

    def set_zoom(self, zoom: float) -> None:
        pass

    @property
    def zoom_target(self) -> float:
        """Zoom level a movement in progress is heading for."""
        return self.zoom_level

    def zoom_to(self, zoom: float) -> None:
        """Like set_zoom, but as a smooth movement where the editor can do that."""
        self.set_zoom(zoom)

    def zoom_in(self) -> None:
        self.zoom_to(self.zoom_target * 1.15)

    def zoom_out(self) -> None:
        self.zoom_to(self.zoom_target / 1.15)

    def zoom_reset(self) -> None:
        self.zoom_to(1.0)

    def fit_width(self) -> None:
        pass

    def fit_page(self) -> None:
        pass


class DraftMixin:
    """
    Keeps unsaved text of new, never saved documents in a drafts folder, so a
    crash or power cut does not lose it. Main window reopens drafts on start.
    """

    draft_kind = ""
    DRAFT_DELAY_MS = 1500

    def _setup_drafts(self, document) -> None:
        self._draft_path: Optional[Path] = None
        self._draft_timer = QTimer(self)
        self._draft_timer.setSingleShot(True)
        self._draft_timer.timeout.connect(self.write_draft)
        document.contentsChanged.connect(lambda: self._draft_timer.start(self.DRAFT_DELAY_MS))

    def draft_data(self) -> Dict[str, Any]:
        raise NotImplementedError

    def load_draft(self, data: Dict[str, Any]) -> None:
        raise NotImplementedError

    def adopt_draft(self, path: Path, data: Dict[str, Any]) -> None:
        """Continue a draft from an earlier session."""
        self.load_draft(data)
        self._draft_path = path

    def write_draft(self) -> None:
        if self.file_path is not None or not self.has_unsaved_changes():
            return
        if self._draft_path is None:
            folder = Path(self._services["drafts_dir"])
            folder.mkdir(parents=True, exist_ok=True)
            self._draft_path = folder / f"{uuid.uuid4().hex}.json"
        payload = {"kind": self.draft_kind, **self.draft_data()}
        self._draft_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    def discard_draft(self) -> None:
        """The text was saved or knowingly thrown away."""
        self._draft_timer.stop()
        if self._draft_path is not None:
            self._draft_path.unlink(missing_ok=True)
            self._draft_path = None
