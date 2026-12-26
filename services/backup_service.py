"""
Backup Service

Puts the whole library into one zip file: files, whiteboards, pictures,
annotations, tags and version history. Restoring happens at the next start,
before anything is open, and keeps what was there before in a separate folder.
"""

from __future__ import annotations
import json
import os
import shutil
import sqlite3
import time
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Callable, Optional

DATABASE = "notepadplusplus.db"
FOLDERS = ("library", "board_assets", "history", "drafts")
MANIFEST = "notepad-backup.json"
PENDING = "restore.json"


class BackupService:
    def __init__(self, data_dir: Path):
        self._data_dir = Path(data_dir)

    def create(self, target: Path, progress: Optional[Callable[[int, int], bool]] = None) -> int:
        """Write a backup. Returns the number of files; stops when progress returns False."""
        files = [
            path for name in FOLDERS for path in sorted((self._data_dir / name).rglob("*")) if path.is_file()
        ]
        temporary = target.with_name(target.name + ".part")
        database = self._data_dir / f".backup-{os.getpid()}.db"
        try:
            # SQLite's own copy function, because the database is in use
            source, copy = sqlite3.connect(self._data_dir / DATABASE), sqlite3.connect(database)
            with copy:
                source.backup(copy)
            copy.close()
            source.close()
            with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED, compresslevel=5) as archive:
                archive.writestr(MANIFEST, json.dumps({
                    "data_dir": str(self._data_dir), "created": datetime.now().isoformat(timespec="seconds"),
                    "separator": os.sep,
                }))
                archive.write(database, DATABASE)
                for index, path in enumerate(files):
                    if progress is not None and not progress(index, len(files)):
                        raise InterruptedError("The backup was cancelled.")
                    archive.write(path, path.relative_to(self._data_dir).as_posix())
            os.replace(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)
            database.unlink(missing_ok=True)
        return len(files)

    def schedule_restore(self, source: Path) -> str:
        """Check a backup and restore it on the next start. Returns when it was made."""
        manifest = read_manifest(source)
        (self._data_dir / PENDING).write_text(json.dumps({"backup": str(Path(source).resolve())}), encoding="utf-8")
        return manifest["created"]


def read_manifest(source: Path) -> dict:
    try:
        with zipfile.ZipFile(source) as archive:
            manifest = json.loads(archive.read(MANIFEST))
            allowed = {MANIFEST, DATABASE}
            for name in archive.namelist():
                parts = Path(name).parts
                if name not in allowed and (parts[0] not in FOLDERS or ".." in parts):
                    raise ValueError(f"unexpected file {name}")
            return manifest
    except (OSError, KeyError, ValueError, zipfile.BadZipFile) as error:
        raise ValueError(f"This is not a Notepad+++ backup.\n({error})") from error


def apply_pending_restore(data_dir: Path) -> str:
    """Restore a scheduled backup. Returns a message for the user, or an empty string."""
    request = data_dir / PENDING
    if not request.exists():
        return ""
    source = Path(json.loads(request.read_text(encoding="utf-8"))["backup"])
    request.unlink()  # try once, never on every start again
    fresh = data_dir / ".restoring"
    shutil.rmtree(fresh, ignore_errors=True)
    try:
        manifest = read_manifest(source)
        with zipfile.ZipFile(source) as archive:
            archive.extractall(fresh)
        _move_paths(fresh / DATABASE, manifest, data_dir)
    except (OSError, ValueError, sqlite3.Error) as error:
        shutil.rmtree(fresh, ignore_errors=True)
        return f"The backup could not be restored. Nothing was changed.\n\n{error}"

    before = data_dir / f"before-restore-{time.strftime('%Y%m%d-%H%M%S')}"
    before.mkdir()
    # The -wal and -shm files belong to the old database and must go with it
    for name in (*FOLDERS, DATABASE, f"{DATABASE}-wal", f"{DATABASE}-shm"):
        if (data_dir / name).exists():
            os.replace(data_dir / name, before / name)
        if (fresh / name).exists():
            os.replace(fresh / name, data_dir / name)
    shutil.rmtree(fresh, ignore_errors=True)
    return f"The backup from {manifest['created'].replace('T', ' ')} was restored.\n\nWhat was here before is in:\n{before}"


def _move_paths(database: Path, manifest: dict, data_dir: Path) -> None:
    """The library may have been somewhere else, for example on another computer."""
    old, separator = manifest["data_dir"], manifest.get("separator", os.sep)
    if old == str(data_dir):
        return
    connection = sqlite3.connect(database)
    with connection:
        for row, path in connection.execute("SELECT id, file_path FROM documents").fetchall():
            if path.startswith(old + separator):
                inside = path[len(old) + 1:].split(separator)
                connection.execute(
                    "UPDATE documents SET file_path = ? WHERE id = ?", (str(data_dir.joinpath(*inside)), row)
                )
    connection.close()
