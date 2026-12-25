from collections import Counter

import pytest
from conftest import discard_changes, wait, wait_until
from PyQt6.QtCore import QMimeData, QPointF, Qt, QUrl
from PyQt6.QtGui import QDropEvent
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QInputDialog, QMessageBox


def test_no_shortcut_is_used_twice(window):
    """Qt ignores a shortcut that two actions share; Ctrl+O and Ctrl+S were dead because of that."""
    from PyQt6.QtGui import QAction

    counts = Counter()
    for action in window.findChildren(QAction):
        for shortcut in action.shortcuts():
            counts[shortcut.toString()] += 1
    assert [keys for keys, count in counts.items() if count > 1 and keys] == []


def test_tabs_open_once_and_reopen(window, make_pdf, tmp_path):
    pdf = make_pdf()
    (tmp_path / "a.txt").write_text("text")
    window.open_path(pdf)
    window.open_path(tmp_path / "a.txt")
    window.open_path(pdf)
    assert len(window._tabs.widgets()) == 2
    window._on_close_tab()
    assert [tab.title() for tab in window._tabs.widgets()] == ["a.txt"]
    window._on_reopen_closed()
    assert window.get_current_viewer().file_path == pdf


def test_toolbars_follow_the_document(window, make_pdf, tmp_path):
    (tmp_path / "a.py").write_text("x = 1\n")
    bars = lambda: tuple(  # noqa: E731
        bar.isVisible() for bar in (window._annotation_toolbar, window._writer_toolbar, window._board_toolbar)
    )
    window.open_path(make_pdf())
    wait()
    assert bars() == (True, False, False) and window._main_toolbar._page_spin.isEnabled()
    window.open_path(tmp_path / "a.py")
    wait()
    assert bars() == (False, False, False) and not window._main_toolbar._page_spin.isEnabled()
    window.new_document()
    wait()
    assert bars() == (False, True, False)
    window.new_board()
    wait()
    assert bars() == (True, False, True)


def test_page_and_zoom_boxes(window, make_pdf):
    window.open_path(make_pdf())
    viewer = window.get_current_viewer()
    bar = window._main_toolbar
    bar._page_spin.setValue(3)
    assert viewer.current_page == 2
    bar._zoom_combo.lineEdit().setText("150")
    QTest.keyClick(bar._zoom_combo.lineEdit(), Qt.Key.Key_Return)
    assert viewer.zoom_level == pytest.approx(1.5)
    bar._on_zoom_chosen("Fit Page")
    assert viewer.zoom_level < 1.2
    # Switching tabs must not move the page of the other document
    window.open_path(make_pdf("short.pdf", pages=1))
    window._tabs.show_widget(viewer)
    assert viewer.current_page == 2


def test_split_view(window, make_pdf, tmp_path):
    (tmp_path / "a.txt").write_text("text")
    window.open_path(make_pdf())
    viewer = window.get_current_viewer()
    window._on_move_to_other_view()  # nothing to split yet
    assert not window._tabs.is_split
    window.open_path(tmp_path / "a.txt")
    window._on_move_to_other_view()
    code = window.active_editor()
    assert window._tabs.is_split and viewer.isVisible() and code.isVisible()
    window._tabs.show_widget(viewer)
    assert window.get_current_viewer() is viewer
    window.close_tab(viewer)
    assert not window._tabs.is_split and window.current_widget() is code


def test_layouts(window, monkeypatch):
    window._apply_preset((True, False, True))
    assert window._terminal_dock.isVisible() and window._library_dock.isVisible()
    window._library_dock.setFloating(True)
    monkeypatch.setattr(QInputDialog, "getText", staticmethod(lambda *a, **k: ("Mine", True)))
    window._save_layout()
    window._reset_layout()
    assert not window._library_dock.isFloating() and not window._terminal_dock.isVisible()
    window._apply_layout(window._saved_layouts()["Mine"])
    assert window._library_dock.isFloating() and window._terminal_dock.isVisible()
    window._set_locked(True)
    assert not window._main_toolbar.isMovable()
    window._set_locked(False)
    window._delete_layout("Mine")
    assert window._saved_layouts() == {}
    window._reset_layout()


def test_hidden_toolbar_stays_hidden(window, make_pdf):
    window._toolbar_actions[window._annotation_toolbar].trigger()
    window.open_path(make_pdf())
    wait()
    assert not window._annotation_toolbar.isVisible()


def test_session_comes_back(window, services, make_pdf, tmp_path):
    from ui.main_window import MainWindow

    pdf = make_pdf()
    (tmp_path / "a.py").write_text("x = 1\n")
    window.open_path(pdf)
    window.open_path(tmp_path / "a.py")
    window._on_move_to_other_view()
    window.new_document()
    QTest.keyClicks(window.get_current_writer().editor, "never saved")
    assert window.close()  # without any question
    services["tools"] = type(services["tools"])()
    second = MainWindow(services)
    second.show()
    second.restore_session()
    wait()
    titles = sorted(tab.title() for tab in second._tabs.widgets())
    assert titles == ["Untitled Document", "a.py", "lecture.pdf"]
    assert second._tabs.is_split
    writer = next(tab for tab in second._tabs.widgets() if tab.title() == "Untitled Document")
    assert writer.editor.toPlainText() == "never saved"
    writer.discard_draft()
    discard_changes(second)
    second.close()


def test_closing_asks_about_unsaved_code(window, tmp_path, monkeypatch):
    path = tmp_path / "a.py"
    path.write_text("x = 1\n")
    window.open_path(path)
    QTest.keyClicks(window.active_editor().edit, "y")
    answers = iter([QMessageBox.StandardButton.Cancel, QMessageBox.StandardButton.Save])
    monkeypatch.setattr(QMessageBox, "question", staticmethod(lambda *a, **k: next(answers)))
    assert not window.close()
    assert window.close()
    assert path.read_text() == "yx = 1\n"


def test_dropping_files_and_folders(window, make_pdf, tmp_path):
    folder = tmp_path / "course"
    make_pdf("x.pdf", folder=folder)
    mime = QMimeData()
    mime.setUrls([QUrl.fromLocalFile(str(make_pdf())), QUrl.fromLocalFile(str(folder))])
    window.dropEvent(QDropEvent(
        QPointF(10, 10), Qt.DropAction.CopyAction, mime, Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier
    ))
    assert wait_until(lambda: len(window._tabs.widgets()) == 1)
    assert window._library.linked_folders() == [folder]


def test_quick_open_ranks_matches():
    from ui.dialogs.quick_open import match_score

    assert match_score("lec", "Lecture.pdf") == 0
    assert match_score("lpdf", "Lecture.pdf") is not None
    assert match_score("xyz", "Lecture.pdf") is None


def test_every_menu_command_exists(window, make_pdf):
    window.open_path(make_pdf())
    wait()
    names = [name for menu in window.menuBar().actions() for name, _ in window._collect_actions(menu.menu(), "")]
    for expected in ("New: Whiteboard", "Quick Open", "Export", "Search in All Files", "Move to Other View"):
        assert expected in names


def test_binary_files_are_refused(window, tmp_path, monkeypatch):
    (tmp_path / "data.bin").write_bytes(b"\0\1\2")
    shown = []
    monkeypatch.setattr(QMessageBox, "warning", staticmethod(lambda *a, **k: shown.append(a[2])))
    assert not window.open_path(tmp_path / "data.bin")
    assert shown
    (tmp_path / "Makefile").write_text("all:\n\techo hi\n")
    assert window.open_path(tmp_path / "Makefile")
