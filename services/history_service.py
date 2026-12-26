"""
History Service

Keeps earlier versions of documents, whiteboards and code files. Before a file
is overwritten, its content is put aside, at most once every few minutes, so
that autosave does not fill the history with nearly identical copies.
"""

from __future__ import annotations
import gzip
import hashlib
import logging
import time
from datetime import datetime
from pathlib import Path
from typing import List, NamedTuple

from core.pdf_session import write_atomic

logger = logging.getLogger(__name__)

INTERVAL_SECONDS = 300
MAX_VERSIONS = 40


class Version(NamedTuple):
    time: datetime
    file: Path


class HistoryService:
    def __init__(self, folder: Path, library):
        self._base = Path(folder)
        self._library = library

    def _folder(self, path: Path) -> Path:
        """Versions belong to the document record, so they survive moving and renaming."""
        return self._base / str(self._library.register(Path(path)))

    def keep(self, path: Path, force: bool = False) -> None:
        """Remember what a file contains right now. Never gets in the way of saving."""
        path = Path(path)
        try:
            if not path.exists() or path.stat().st_size == 0:
                return
            folder = self._folder(path)
            earlier = sorted(folder.glob("*.gz"))
            now = time.time()
            if earlier and not force and now - float(earlier[-1].name.split("-")[0]) / 1000 < INTERVAL_SECONDS:
                return
            data = path.read_bytes()
            digest = hashlib.sha1(data).hexdigest()[:10]
            if earlier and digest in earlier[-1].name:
                return
            folder.mkdir(parents=True, exist_ok=True)
            write_atomic(folder / f"{int(now * 1000):015d}-{digest}.gz", gzip.compress(data, 6))
            for old in earlier[:max(0, len(earlier) + 1 - MAX_VERSIONS)]:
                old.unlink(missing_ok=True)
        except (OSError, ValueError):
            logger.exception("Could not keep a version of %s", path)

    def versions(self, path: Path) -> List[Version]:
        """Earlier versions, newest first."""
        files = sorted(self._folder(path).glob("*.gz"), reverse=True)
        return [Version(datetime.fromtimestamp(int(file.name.split("-")[0]) / 1000), file) for file in files]

    @staticmethod
    def read(version: Version) -> bytes:
        return gzip.decompress(version.file.read_bytes())
