"""Shared fixtures. The tests run without a screen and never touch real user data."""

import os
import sys
import time
from pathlib import Path

import pytest

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PyQt6.QtCore import QEvent, QPoint, QPointF, QSettings, Qt  # noqa: E402
from PyQt6.QtGui import QMouseEvent  # noqa: E402
from PyQt6.QtTest import QTest  # noqa: E402
from PyQt6.QtWidgets import QApplication, QMessageBox  # noqa: E402

from core.mupdf import fitz  # noqa: E402


@pytest.fixture(scope="session")
def app():
    application = QApplication.instance() or QApplication([])
    application.setOrganizationName("NotepadTests")
    application.setApplicationName("NotepadTests")
    application.setStyle("Fusion")
    return application


@pytest.fixture(autouse=True)
def fail_on_slot_errors(monkeypatch):
    """Exceptions inside Qt slots do not reach the test on their own."""
    problems = []
    monkeypatch.setattr(sys, "excepthook", lambda kind, value, trace: problems.append((kind, value, trace)))
    yield
    if problems:
        kind, value, trace = problems[0]
        raise value.with_traceback(trace)


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch, app):
    settings = tmp_path / "settings"
    QSettings.setDefaultFormat(QSettings.Format.IniFormat)
    QSettings.setPath(QSettings.Format.IniFormat, QSettings.Scope.UserScope, str(settings))
    for name in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "APPDATA", "LOCALAPPDATA"):
        # The folders must exist: without them, Qt puts deleted files into the current folder
        folder = tmp_path / f"system-{name.lower()}"
        folder.mkdir()
        monkeypatch.setenv(name, str(folder))
    monkeypatch.setenv("HOME", str(tmp_path))
    from ui import motion

    # test_motion.py switches it on. NPP_MOTION=1 does so for all tests, as a stress test
    # in which some fail because they look at the result before a movement has ended.
    motion.set_enabled(os.environ.get("NPP_MOTION") == "1", remember=False)
    # Any unexpected dialog would block forever: fail instead
    for name in ("question", "warning", "critical", "information"):
        def unexpected(*args, _name=name, **_kwargs):
            raise AssertionError(f"Unexpected {_name} dialog: {args[1:3]}")
        monkeypatch.setattr(QMessageBox, name, staticmethod(unexpected))


@pytest.fixture
def make_pdf(tmp_path):
    def create(name="lecture.pdf", pages=3, rotation=0, folder=None):
        document = fitz.open()
        for number in range(pages):
            page = document.new_page(width=600, height=800)
            page.insert_text((72, 100), f"{name} heading {number + 1}", fontsize=24)
            page.insert_text((72, 200), "Alpha beta gamma delta", fontsize=14)
            page.insert_text((72, 220), "Second line of words", fontsize=14)
            page.set_rotation(rotation)
        path = Path(folder or tmp_path) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        document.save(str(path))
        document.close()
        return path.resolve()
    return create


@pytest.fixture
def services(tmp_path, monkeypatch):
    import database.schema
    import main

    monkeypatch.setattr(database.schema, "_engine", None)
    data = tmp_path / "appdata"
    cache = tmp_path / "cache"
    data.mkdir()
    cache.mkdir()
    engine = main.initialize_database(data)
    result = main.initialize_services(data, cache, engine)
    yield result
    result["session"].close()
    engine.dispose()


@pytest.fixture
def window(services):
    from ui.main_window import MainWindow

    created = MainWindow(services)
    created.resize(1300, 900)
    created.show()
    wait()
    yield created
    if created.isVisible():
        discard_changes(created)
        created.close()
    wait()


def discard_changes(window):
    from ui.code_widget import CodeWidget
    from ui.writer_widget import WriterWidget

    for tab in window._tabs.widgets():
        editor = tab.active_editor()
        if isinstance(editor, CodeWidget):
            editor.edit.document().setModified(False)
        elif isinstance(editor, WriterWidget):
            editor.editor.document().setModified(False)


def wait(milliseconds=60):
    QTest.qWait(milliseconds)


def wait_until(condition, timeout=10.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if condition():
            return True
        QTest.qWait(25)
    return False


def drag(widget, start, end, steps=10, modifiers=Qt.KeyboardModifier.NoModifier):
    a, b = QPoint(*map(int, start)), QPoint(*map(int, end))
    QTest.mousePress(widget, Qt.MouseButton.LeftButton, modifiers, a)
    for step in range(1, steps + 1):
        # QTest.mouseMove cannot hold modifier keys
        position = QPointF(a + (b - a) * (step / steps))
        QApplication.sendEvent(widget, QMouseEvent(
            QEvent.Type.MouseMove, position, QPointF(widget.mapToGlobal(position.toPoint())),
            Qt.MouseButton.NoButton, Qt.MouseButton.LeftButton, modifiers,
        ))
    QTest.mouseRelease(widget, Qt.MouseButton.LeftButton, modifiers, b)
