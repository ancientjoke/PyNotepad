"""
Updater

The .exe contains Python and all libraries, but it does not run the program
code that is built into it directly. The code lives in versioned folders in the
user's data directory, so new code can be installed without building the .exe
again, and an older version is always there to go back to.

launcher.py uses this module to pick the version to run; the program uses it
for Help > Update. Because the copy inside the .exe is the one that runs, keep
it small, independent of the rest of the code and compatible with older callers.
"""

from __future__ import annotations
import ast
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from typing import Dict, Iterable, List, NamedTuple, Optional

RESTART_CODE = 77  # exit code that asks the launcher to start again
KEEP_VERSIONS = 4
MARKERS = ("main.py", "version.py", "updater.py", "ui/main_window.py")
NOT_PROGRAM_CODE = {"tests", "build", "dist", "venv", "env", "node_modules"}
NOT_NEEDED = {"build_exe.py", "launcher.py", "convert_to_ico.py"}

running: Optional[Updater] = None  # set by the launcher; None when started from source
notice = ""  # something the launcher wants the user to know


class UpdateError(Exception):
    """The new code cannot be installed. The message is meant for the user."""


class Release(NamedTuple):
    id: str  # fingerprint of the code
    version: str
    folder: Path


def app_data_dir() -> Path:
    """Where the program keeps everything that belongs to the user."""
    if sys.platform == "win32":
        base = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming"))
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share"))
    return base / "NotepadPlusPlusPlus"


# Reading program code -------------------------------------------------------


def find_root(folder: Path) -> Path:
    """The folder with the program code, which may be a level or two down in a download."""
    level = [Path(folder)]
    for _ in range(4):
        for candidate in level:
            if all((candidate / marker).is_file() for marker in MARKERS):
                return candidate
        level = [
            child for parent in level if parent.is_dir() for child in sorted(parent.iterdir())
            if child.is_dir() and not child.name.startswith(".") and child.name not in NOT_PROGRAM_CODE
        ][:200]
    raise UpdateError(
        "No Notepad+++ code that can be installed was found there.\n\n"
        "Choose the folder that contains main.py, or a zip file of it (version 2.2 or newer)."
    )


def program_files(root: Path) -> List[Path]:
    """Relative paths of everything that belongs to the program."""
    files = [p for p in root.glob("*.py") if p.name not in NOT_NEEDED] + list(root.glob("*.png"))
    for package in root.iterdir():
        if package.is_dir() and package.name not in NOT_PROGRAM_CODE and (package / "__init__.py").is_file():
            files += [p for p in package.rglob("*") if p.is_file() and "__pycache__" not in p.parts]
    return sorted(path.relative_to(root) for path in files)


def fingerprint(root: Path) -> str:
    """Changes whenever any line of the program changes."""
    digest = hashlib.sha256()
    for path in program_files(root):
        # Git may convert line ends; that alone does not make a new version
        content = (root / path).read_bytes().replace(b"\r\n", b"\n")
        digest.update(path.as_posix().encode() + b"\0" + hashlib.sha256(content).digest())
    return digest.hexdigest()[:16]


def read_version(root: Path) -> str:
    match = re.search(r"__version__\s*=\s*[\"']([^\"']+)", (root / "version.py").read_text(encoding="utf-8"))
    return match.group(1) if match else "?"


def newest_change(root: Path) -> float:
    return max((root / path).stat().st_mtime for path in program_files(root))


def required_modules(source: str) -> Iterable[str]:
    """Modules a file cannot do without. Imports that may fail are left out."""
    optional = set()
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.Try) and any(
            name in ast.dump(handler.type) for handler in node.handlers if handler.type is not None
            for name in ("ImportError", "ModuleNotFoundError")
        ):
            optional.update(id(inner) for inner in ast.walk(node))
    for node in ast.walk(tree):
        if id(node) in optional:
            continue
        if isinstance(node, ast.Import):
            yield from (alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            yield node.module


def _available(module: str) -> bool:
    try:
        return module in sys.modules or importlib.util.find_spec(module) is not None
    except (ImportError, ValueError, AttributeError):
        return False


def check(root: Path) -> None:
    """Make sure that the code is complete and can run with the libraries at hand."""
    files = [path for path in program_files(root) if path.suffix == ".py"]
    own = {path.parts[0].removesuffix(".py") for path in files}
    missing = set()
    for path in files:
        try:
            source = (root / path).read_text(encoding="utf-8")
            compile(source, str(path), "exec")
        except (SyntaxError, UnicodeDecodeError) as error:
            line = getattr(error, "lineno", None)
            raise UpdateError(f"There is a mistake in {path}" + (f", line {line}" if line else "") + f":\n{error}")
        missing.update(name for name in required_modules(source) if name.split(".")[0] not in own and not _available(name))
    if missing:
        raise UpdateError(
            "The new code needs something that is not part of this program file: "
            f"{', '.join(sorted(missing))}.\n\nBuild a new one with build_exe.bat to get it."
        )


# Installing and choosing ------------------------------------------------------


class Updater:
    """Installed versions and which one to run."""

    def __init__(self, base: Path, builtin: Optional[Path] = None):
        self._base = Path(base)
        self._builtin = builtin
        self._state_file = self._base / "state.json"
        self._base.mkdir(parents=True, exist_ok=True)
        try:
            self._state: Dict = json.loads(self._state_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self._state = {}

    def _save(self) -> None:
        temporary = self._state_file.with_suffix(".tmp")
        temporary.write_text(json.dumps(self._state, indent=2), encoding="utf-8")
        os.replace(temporary, self._state_file)

    def _release(self, release_id: Optional[str]) -> Optional[Release]:
        folder = self._base / release_id if release_id else None
        if folder is None or not (folder / "main.py").is_file():
            return None
        return Release(release_id, read_version(folder), folder)

    @property
    def current(self) -> Optional[Release]:
        return self._release(self._state.get("current"))

    @property
    def previous(self) -> Optional[Release]:
        """The version to go back to; one that failed to start does not count."""
        release_id = self._state.get("previous")
        return None if release_id in self._state.get("failed", ()) else self._release(release_id)

    # Installing

    def install(self, source: Path) -> Release:
        """Install code from a folder or zip file. It runs from the next start on."""
        source = Path(source)
        if source.is_dir():
            return self._install_folder(find_root(source))
        if not zipfile.is_zipfile(source):
            raise UpdateError(f"{source.name} is not a zip file.")
        with tempfile.TemporaryDirectory() as temporary, zipfile.ZipFile(source) as archive:
            target = Path(temporary).resolve()
            for entry in archive.infolist():
                if not (target / entry.filename).resolve().is_relative_to(target):
                    raise UpdateError(f"{source.name} contains a file outside of its own folder.")
            archive.extractall(target)
            return self._install_folder(find_root(target))

    def _install_folder(self, root: Path, checked: bool = False) -> Release:
        if not checked:
            check(root)
        release = Release(fingerprint(root), read_version(root), self._base / fingerprint(root))
        if release.id == self._state.get("current") and self.current is not None:
            return release
        # Copy next to the target first: a power cut must not leave half a version
        temporary = self._base / f".new-{release.id}"
        shutil.rmtree(temporary, ignore_errors=True)
        for path in program_files(root):
            (temporary / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / path, temporary / path)
        shutil.rmtree(release.folder, ignore_errors=True)
        os.replace(temporary, release.folder)
        self._switch_to(release.id)
        return release

    def _switch_to(self, release_id: str) -> None:
        if self.current is not None and self._state["current"] != release_id:
            self._state["previous"] = self._state["current"]
        self._state.update(current=release_id, installed_at=time.time())
        self._state["failed"] = [entry for entry in self._state.get("failed", ()) if entry != release_id][-10:]
        self._state.pop("starting", None)
        keep = {self._state["current"], self._state.get("previous")}
        self._save()
        others = [p for p in self._base.iterdir() if p.is_dir() and p.name not in keep]
        for old in sorted(others, key=lambda p: p.stat().st_mtime, reverse=True)[max(0, KEEP_VERSIONS - len(keep)):]:
            shutil.rmtree(old, ignore_errors=True)

    def go_back(self) -> Release:
        """Return to the version that was used before this one."""
        previous = self.previous
        if previous is None:
            raise UpdateError("There is no earlier version to go back to.")
        self._switch_to(previous.id)
        return previous

    # Watching a source folder

    @property
    def watched(self) -> Optional[Path]:
        folder = self._state.get("watched")
        return Path(folder) if folder else None

    def watch(self, folder: Optional[Path]) -> None:
        """Look for new code in this folder on every start."""
        self._state["watched"] = str(folder) if folder else None
        self._state.pop("skipped", None)
        self._save()

    def pending(self) -> Optional[Release]:
        """Code in the watched folder that is newer than what is running."""
        if self.watched is None:
            return None
        try:
            root = find_root(self.watched)
            if newest_change(root) <= self._state.get("installed_at", 0):
                return None
            release = Release(fingerprint(root), read_version(root), root)
        except (UpdateError, OSError, ValueError):
            return None
        return None if release.id in (self._state.get("current"), self._state.get("skipped")) else release

    def skip(self, release: Release) -> None:
        self._state["skipped"] = release.id
        self._save()

    # Starting

    def choose(self) -> Release:
        """The version to start now. Falls back when the last one did not survive its start."""
        global notice
        if self._builtin is not None:
            # A freshly built program file brings newer code than what was installed before
            built = json.loads((self._builtin / "build.json").read_text(encoding="utf-8"))
            if self.current is None or (
                built["time"] > self._state.get("built_in", 0) and built["time"] > self._state.get("installed_at", 0)
            ):
                self._install_folder(self._builtin, checked=True)
            self._state["built_in"] = built["time"]
        failed = self._state.get("starting")
        if failed and failed == self._state.get("current"):
            bad = self.current
            if self.previous is not None:
                self.go_back()
                self._state["failed"] = [*self._state["failed"], failed]
                notice = f"Version {bad.version if bad else ''} did not start, so the version before it is running again."
        if self.current is None:
            raise UpdateError("No program code is installed.")
        self._state["starting"] = self._state["current"]
        self._save()
        return self.current

    def confirm(self) -> None:
        """The program has started and works."""
        if self._state.pop("starting", None) is not None:
            self._save()


def restart(arguments: Iterable[str] = ()) -> None:
    """Start the program once more, after this one has finished its work."""
    environment = dict(os.environ)
    if getattr(sys, "frozen", False):
        command = [sys.executable]
        environment["PYINSTALLER_RESET_ENVIRONMENT"] = "1"  # a new program, not a helper of this one
    else:
        command = [sys.executable, str(Path(sys.argv[0]).resolve())]
    subprocess.Popen([*command, *arguments], env=environment, close_fds=True)
