import json
import os
import shutil
import time
import zipfile
from pathlib import Path

import pytest

import updater
from updater import UpdateError, Updater

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def make_code(tmp_path):
    """A tiny program with the files the updater looks for."""
    def create(name, version="1.0", extra="", inside=""):
        root = tmp_path / name / inside
        (root / "ui").mkdir(parents=True)
        (root / "ui" / "__init__.py").write_text("")
        (root / "ui" / "main_window.py").write_text(f"import json\n{extra}\n")
        (root / "main.py").write_text("import ui\n")
        (root / "updater.py").write_text("")
        (root / "version.py").write_text(f'__version__ = "{version}"\n')
        (root / "build_exe.py").write_text("")
        (root / "tests").mkdir()
        (root / "tests" / "__init__.py").write_text("")
        return tmp_path / name
    return create


@pytest.fixture
def manager(tmp_path):
    return Updater(tmp_path / "versions")


def test_the_real_program_can_be_installed(manager):
    release = manager.install(ROOT)
    files = {path.as_posix() for path in updater.program_files(release.folder)}
    assert {"main.py", "ui/main_window.py", "core/ink.py", "notepadplusplusplus.png"} <= files
    assert not any(name.startswith(("tests/", "build", "launcher")) for name in files)


def test_install_from_folder_and_zip(manager, make_code, tmp_path):
    first = manager.install(make_code("one", "1.0"))
    assert manager.current == first and manager.previous is None
    download = make_code("two", "1.1", inside="PyNotepad-main")
    archive = shutil.make_archive(str(tmp_path / "download"), "zip", download)
    second = manager.install(Path(archive))
    assert (second.version, manager.current.id, manager.previous.id) == ("1.1", second.id, first.id)
    assert Updater(tmp_path / "versions").current == second  # remembered
    assert manager.go_back().id == first.id
    assert manager.go_back().id == second.id  # and forward again


def test_line_ends_do_not_make_a_new_version(make_code):
    a, b = make_code("a"), make_code("b")
    for path in b.rglob("*.py"):
        path.write_bytes(path.read_bytes().replace(b"\n", b"\r\n"))
    assert updater.fingerprint(a) == updater.fingerprint(b)


@pytest.mark.parametrize("extra,expected", [
    ("def broken(:", "mistake in"), ("import not_a_real_library", "not_a_real_library"),
    ("from PyQt6.QtNoSuchThing import X", "PyQt6.QtNoSuchThing"),
])
def test_code_that_cannot_run_is_refused(manager, make_code, extra, expected):
    good = manager.install(make_code("good"))
    with pytest.raises(UpdateError, match=expected):
        manager.install(make_code("bad", "2.0", extra))
    assert manager.current == good


def test_optional_imports_are_fine(manager, make_code):
    manager.install(make_code("a", extra="try:\n    import not_there\nexcept ImportError:\n    pass"))


def test_other_folders_and_files_are_refused(manager, tmp_path):
    (tmp_path / "empty").mkdir()
    with pytest.raises(UpdateError, match="No Notepad"):
        manager.install(tmp_path / "empty")
    (tmp_path / "x.zip").write_text("no zip")
    with pytest.raises(UpdateError, match="not a zip"):
        manager.install(tmp_path / "x.zip")
    with zipfile.ZipFile(tmp_path / "evil.zip", "w") as archive:
        archive.writestr("../../evil.py", "")
    with pytest.raises(UpdateError, match="outside"):
        manager.install(tmp_path / "evil.zip")
    assert not (tmp_path.parent / "evil.py").exists()


def test_failed_start_goes_back_once_and_does_not_loop(manager, make_code, tmp_path):
    good = manager.install(make_code("good", "1.0"))
    assert manager.choose() == good
    manager.confirm()
    bad = manager.install(make_code("bad", "2.0", "raise SystemExit"))
    assert manager.choose() == bad  # crashes before it is confirmed
    again = Updater(tmp_path / "versions")
    assert again.choose() == good and "2.0" in updater.notice
    # The good one fails as well: no way back to the bad one, so the launcher reports an error
    assert again.previous is None
    third = Updater(tmp_path / "versions")
    assert third.choose() == good


def test_newer_program_file_replaces_older_installed_code(make_code, tmp_path):
    builtin = make_code("builtin", "3.0")
    (builtin / "build.json").write_text(json.dumps({"time": time.time() - 100}))
    manager = Updater(tmp_path / "versions", builtin)
    assert manager.choose().version == "3.0"
    manager.confirm()
    manager.install(make_code("update", "3.1"))
    assert Updater(tmp_path / "versions", builtin).choose().version == "3.1"  # same .exe: the update stays
    rebuilt = make_code("rebuilt", "3.2")
    (rebuilt / "build.json").write_text(json.dumps({"time": time.time() + 100}))
    assert Updater(tmp_path / "versions", rebuilt).choose().version == "3.2"


def test_watched_folder(manager, make_code):
    source = make_code("source", "1.0")
    manager.install(source)
    manager.watch(source)
    assert manager.pending() is None
    (source / "ui" / "main_window.py").write_text("import json, os\n")
    future = time.time() + 5
    os.utime(source / "ui" / "main_window.py", (future, future))
    release = manager.pending()
    assert release is not None and release.folder == source
    manager.skip(release)
    assert manager.pending() is None  # asked once is enough
    manager.watch(None)
    assert manager.watched is None


def test_old_versions_are_cleaned_up(manager, make_code, tmp_path):
    for number in range(7):
        manager.install(make_code(f"v{number}", f"1.{number}"))
    folders = [path for path in (tmp_path / "versions").iterdir() if path.is_dir()]
    assert len(folders) == updater.KEEP_VERSIONS and manager.previous.version == "1.5"


def test_update_dialog(app, manager, make_code, monkeypatch):
    from PyQt6.QtWidgets import QFileDialog, QMessageBox

    from ui.dialogs.update_dialog import UpdateDialog

    first, second = make_code("one", "1.0"), make_code("two", "1.1")
    manager.install(first)
    dialog = UpdateDialog(manager)
    shown = []
    monkeypatch.setattr(QMessageBox, "information", staticmethod(lambda *a, **k: shown.append(a[2])))
    assert not dialog.install(first) and shown
    monkeypatch.setattr(QFileDialog, "getExistingDirectory", staticmethod(lambda *a, **k: str(second)))
    dialog._from_folder()
    assert dialog.changed and manager.current.version == "1.1" and manager.watched == second
