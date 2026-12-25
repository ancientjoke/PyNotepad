"""Which kind of editor each file type opens in."""

from __future__ import annotations
from pathlib import Path

PDF, BOARD, NOTE, CODE, IMAGE = "pdf", "board", "note", "code", "image"

BOARD_SUFFIX = ".nppboard"
NOTE_SUFFIX = ".npp"

_KINDS = {
    PDF: {".pdf"},
    BOARD: {BOARD_SUFFIX},
    NOTE: {NOTE_SUFFIX, ".md", ".markdown", ".html", ".htm"},
    CODE: {
        ".py", ".pyw", ".c", ".h", ".cpp", ".hpp", ".cc", ".hh", ".cxx",
        ".txt", ".json", ".xml", ".yaml", ".yml", ".toml", ".ini", ".cfg",
        ".csv", ".log", ".sh", ".ps1", ".bat", ".js", ".css", ".sql", ".tex",
    },
    IMAGE: {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".svg"},
}
_BY_SUFFIX = {suffix: kind for kind, suffixes in _KINDS.items() for suffix in suffixes}

OPEN_FILTER = (
    "All Supported Files (*.pdf *.npp *.nppboard *.md *.html *.htm *.txt *.py *.pyw *.c *.h *.cpp *.hpp "
    "*.json *.xml *.yaml *.yml *.toml *.ini *.csv *.log *.sh *.ps1 *.bat *.js *.css *.sql *.tex);;"
    "PDF Files (*.pdf);;Notepad+++ Documents (*.npp *.md *.html *.htm);;Whiteboards (*.nppboard);;"
    "Code (*.py *.pyw *.c *.h *.cpp *.hpp);;All Files (*)"
)
IMAGE_FILTER = "Images (*.png *.jpg *.jpeg *.gif *.bmp *.webp *.svg);;All Files (*)"


def kind_of(path: Path | str) -> str:
    """Kind of a file by suffix, or an empty string if it is not supported."""
    return _BY_SUFFIX.get(Path(path).suffix.lower(), "")


def looks_like_text(path: Path | str) -> bool:
    """Heuristic for files with an unknown suffix: no NUL byte at the start."""
    try:
        with open(path, "rb") as handle:
            return b"\0" not in handle.read(4096)
    except OSError:
        return False
