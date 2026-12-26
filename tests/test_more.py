"""Single instance, backup, settings, dark pages, locking and grouping."""

import json
import sqlite3
import zipfile

import pytest
from conftest import drag, wait, wait_until
from PyQt6.QtCore import QPointF, QSettings, Qt
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QFileDialog, QMessageBox

from core.ink import InkItem


# Single instance ---------------------------------------------------------------


def test_second_start_hands_its_files_over(app, tmp_path):
    import subprocess
    import sys
    from pathlib import Path

    from services.single_instance import SingleInstance

    first = SingleInstance(tmp_path)
    assert not first.hand_over([])
    received = []
    first.received.connect(received.append)
    code = (
        "import sys; from pathlib import Path; from PyQt6.QtCore import QCoreApplication; app = QCoreApplication([]);"
        "from services.single_instance import SingleInstance;"
        f"print(SingleInstance(Path({str(tmp_path)!r})).hand_over(['/x/ąę.pdf', 'b.py']))"
    )
    second = subprocess.Popen(
        [sys.executable, "-c", code], cwd=Path(__file__).parent.parent, stdout=subprocess.PIPE, text=True
    )
    assert wait_until(lambda: received, 10)
    assert received == [["/x/ąę.pdf", "b.py"]]
    assert second.communicate(timeout=10)[0].strip() == "True"
    first.close()
    third = SingleInstance(tmp_path)
    assert not third.hand_over([])  # the first one is gone, so this takes over
    third.close()


def test_files_from_outside_are_opened(window, make_pdf):
    window.showMinimized()
    window.open_from_outside([str(make_pdf())])
    assert window.get_current_viewer() is not None and not window.isMinimized()


# Backup ------------------------------------------------------------------------------


def test_backup_and_restore_on_another_computer(window, services, make_pdf, tmp_path):
    from services.backup_service import BackupService, apply_pending_restore

    library = window._library
    pdf = make_pdf(folder=library.root / "Math")
    library.set_tag([pdf], "exam", True)
    window.open_path(pdf)
    window.get_current_viewer().session.add(0, InkItem("pen", [(1, 1), (50, 50)]))
    services["sessions"].save_all()
    board = window.new_board()
    board.add_paths([pdf])
    board.save()
    target = tmp_path / "backup.zip"
    steps = []
    assert services["backup"].create(target, lambda done, total: steps.append(done) or True) >= 2
    assert steps and not list(tmp_path.glob("*.part"))

    elsewhere = tmp_path / "new computer"
    (elsewhere / "library").mkdir(parents=True)
    (elsewhere / "library" / "already here.txt").write_text("keep")
    created = BackupService(elsewhere).schedule_restore(target)
    message = apply_pending_restore(elsewhere)
    assert created.replace("T", " ") in message
    assert (elsewhere / "library" / "Math" / pdf.name).exists()
    kept, = elsewhere.glob("before-restore-*")
    assert (kept / "library" / "already here.txt").read_text() == "keep"
    rows = sqlite3.connect(elsewhere / "notepadplusplus.db").execute(
        "SELECT file_path FROM documents WHERE file_name = ?", (pdf.name,)
    ).fetchall()
    assert rows == [(str(elsewhere / "library" / "Math" / pdf.name),)]
    assert sqlite3.connect(elsewhere / "notepadplusplus.db").execute("SELECT count(*) FROM annotations").fetchone() == (1,)
    assert apply_pending_restore(elsewhere) == ""  # only once


def test_restored_library_really_works(services, make_pdf, tmp_path, monkeypatch):
    import database.schema
    import main
    from services.backup_service import BackupService, apply_pending_restore

    library = services["library"]
    pdf = make_pdf(folder=library.root)
    session = services["sessions"].acquire(pdf)
    session.add(0, InkItem("pen", [(1, 1), (50, 50)]))
    services["sessions"].release(session)
    services["backup"].create(tmp_path / "b.zip")
    pdf.unlink()  # the original must not be needed
    elsewhere = tmp_path / "other"
    elsewhere.mkdir()
    BackupService(elsewhere).schedule_restore(tmp_path / "b.zip")
    apply_pending_restore(elsewhere)
    monkeypatch.setattr(database.schema, "_engine", None)
    engine = main.initialize_database(elsewhere)
    restored = main.initialize_services(elsewhere, tmp_path / "cache", engine)
    again = restored["sessions"].acquire(elsewhere / "library" / pdf.name)
    assert len(again.items(0)) == 1
    restored["sessions"].release(again)
    restored["session"].close()
    engine.dispose()


def test_strange_files_are_not_restored(tmp_path):
    from services.backup_service import PENDING, BackupService, apply_pending_restore

    service = BackupService(tmp_path)
    with zipfile.ZipFile(tmp_path / "x.zip", "w") as archive:
        archive.writestr("hello.txt", "")
    with pytest.raises(ValueError):
        service.schedule_restore(tmp_path / "x.zip")
    with zipfile.ZipFile(tmp_path / "evil.zip", "w") as archive:
        archive.writestr("notepad-backup.json", json.dumps({"data_dir": "x", "created": "2026"}))
        archive.writestr("library/../../evil.txt", "")
    with pytest.raises(ValueError, match="unexpected"):
        service.schedule_restore(tmp_path / "evil.zip")
    (tmp_path / "library").mkdir()
    (tmp_path / PENDING).write_text(json.dumps({"backup": str(tmp_path / "gone.zip")}))
    assert "Nothing was changed" in apply_pending_restore(tmp_path)
    assert (tmp_path / "library").exists()


def test_backup_command_saves_open_work_first(window, tmp_path, monkeypatch):
    path = window._library.root / "a.txt"
    path.write_text("old")
    window.open_path(path)
    window.active_editor().edit.insertPlainText("new ")
    target = tmp_path / "all.zip"
    monkeypatch.setattr(QFileDialog, "getSaveFileName", staticmethod(lambda *a, **k: (str(target), "")))
    monkeypatch.setattr(QMessageBox, "information", staticmethod(lambda *a, **k: None))
    window._on_backup()
    assert zipfile.ZipFile(target).read("library/a.txt") == b"new old"


# Settings ---------------------------------------------------------------------------------


def test_settings_are_applied_at_once(window, make_pdf, tmp_path):
    from ui.dialogs.settings_dialog import DEFAULTS, SettingsDialog, setting

    dialog = SettingsDialog(window)
    assert dialog.values() == {**DEFAULTS, "View/motion": dialog.values()["View/motion"]}
    path = tmp_path / "a.py"
    path.write_text("x = 1\n")
    window.open_path(path)
    code = window.active_editor()
    dialog.show_values({
        **DEFAULTS, "View/motion": False, "Theme": "Dark", "Code/font_size": 20, "Code/word_wrap": True,
        "Pdf/mode": "continuous", "Pdf/zoom": "width", "Pdf/dark": True, "Board/background": "light",
    })
    window.apply_settings(dialog.values())
    assert code.edit.font().pointSizeF() == 20 and window._action_wrap.isChecked()
    assert window._action_dark_pages.isChecked() and window._tools.dark_pages
    window.open_path(make_pdf())
    viewer = window.get_current_viewer()
    wait(120)
    assert viewer.view_mode == "continuous"
    assert viewer.page_place().width() > viewer.viewport().width() * 0.85
    assert window.new_board().view.background == "light"
    assert setting("Code/font_size") == 20 and setting("Pdf/dark") is True
    dialog.show_values(DEFAULTS)
    window.apply_settings(dialog.values())
    assert not window._tools.dark_pages
    QSettings().clear()


# Dark pages -----------------------------------------------------------------------------------


def test_dark_pages_keep_colors(services, make_pdf):
    from core.page_image import DARK_PAPER, PageImage

    session = services["sessions"].acquire(make_pdf())
    session.add(0, InkItem("rectangle", [(100, 300), (200, 400)], color="#ffff0000", fill="#ffff0000"))
    page = PageImage(session, 0, 1.0)
    dark = page.pixmap(dark=True).toImage()
    paper, red = dark.pixelColor(400, 600), dark.pixelColor(150, 350)
    assert paper.red() == paper.green() == paper.blue() == DARK_PAPER
    assert red.red() > 200 and red.green() < 50
    title = [dark.pixelColor(x, y).lightness() for x in range(72, 200) for y in range(80, 102)]
    assert max(title) > 200  # black letters are light now
    assert page.pixmap().toImage().pixelColor(400, 600).name() == "#ffffff"
    session.add(0, InkItem("rectangle", [(300, 300), (400, 400)], color="#ff00ff00", fill="#ff00ff00"))
    assert page.pixmap(dark=True).toImage().pixelColor(350, 350).green() > 200
    services["sessions"].release(session)


def test_dark_ink_preview_matches_the_result():
    from PyQt6.QtGui import QColor

    item = InkItem("rectangle", [(0, 0), (1, 1)], color="#ff000000", fill="#80ff0000").for_dark_paper()
    assert item.color == "#ffffffff" and QColor(item.fill).name() == "#ff0000"


def test_dark_pages_command(window, make_pdf):
    window.open_path(make_pdf())
    viewer = window.get_current_viewer()
    wait(150)
    window._action_dark_pages.trigger()
    wait(100)
    place = viewer.page_place()
    picture = viewer.viewport().grab().toImage()
    ratio = picture.devicePixelRatio()
    assert picture.pixelColor(int((place.x() + 300) * ratio), int((place.y() + 500) * ratio)).lightness() < 50
    window._action_dark_pages.trigger()
    assert not window._tools.dark_pages


# Locking and grouping -----------------------------------------------------------------------------


@pytest.fixture
def notes(window):
    board = window.new_board()
    cards = []
    for index in range(3):
        board.add_text(QPointF(index * 260, 0), True)
        cards.append(board.editing_card)
        cards[-1].text_item.setPlainText(f"note {index}")
        board.finish_text()
    board._scene.clearSelection()
    board.view.look_at(QPointF(350, 100), 1.0)
    return board, cards


def click_point(board, card):
    point = board.view.mapFromScene(card.rect().center())
    return point.x(), point.y()


def test_locked_items_stay(notes):
    board, (first, second, _) = notes
    first.setSelected(True)
    board.toggle_lock()
    x, y = click_point(board, first)
    before = board.view.visible_rect().center()
    drag(board.view.viewport(), (x, y), (x + 60, y + 40))
    assert first.x() == 0 and board.view.visible_rect().center() != before  # the board moved instead
    first.setSelected(True)
    board.delete_selection()
    assert first in board.items()
    board.view.look_at(QPointF(350, 100), 1.0)
    board._scene.clearSelection()
    left, right = board.view.mapFromScene(QPointF(-30, -30)), board.view.mapFromScene(QPointF(740, 200))
    drag(board.view.viewport(), (left.x(), left.y()), (right.x(), right.y()))
    assert first not in board.selected_items() and second in board.selected_items()
    stored = json.loads(board.file_path.read_text(encoding="utf-8")) if board._save_now() else {}
    assert [item.get("locked", False) for item in stored["items"]].count(True) == 1
    board.undo()
    assert not first.locked


def test_groups_move_together_and_survive_copying(notes):
    board, (first, second, third) = notes
    first.setSelected(True)
    second.setSelected(True)
    board.group_selection()
    board._scene.clearSelection()
    x, y = click_point(board, first)
    drag(board.view.viewport(), (x, y), (x, y + 150))
    assert first.y() == second.y() != 0 and third.y() == 0
    assert set(board.selected_items()) == {first, second}
    board.duplicate()
    copies = board.selected_items()
    assert len({item.group for item in copies}) == 1 and copies[0].group not in ("", first.group)
    board.ungroup_selection()
    assert all(not item.group for item in copies)
    board._scene.clearSelection()
    first.setSelected(True)
    board.group_selection()  # one item alone is no group
    assert first.group == second.group != ""


# Start page ----------------------------------------------------------------------------------------


def test_start_page_offers_recent_files(window, make_pdf):
    window.open_path(make_pdf())
    window._on_close_all()
    wait()
    assert window._center.currentIndex() == 0 and window._start_recent.count() == 1
    window._start_recent.itemClicked.emit(window._start_recent.item(0))
    assert window.get_current_viewer() is not None


def test_restart_can_be_refused(window, tmp_path, monkeypatch):
    path = tmp_path / "a.py"
    path.write_text("x")
    window.open_path(path)
    QTest.keyClick(window.active_editor().edit, Qt.Key.Key_A)
    monkeypatch.setattr(QMessageBox, "question", staticmethod(lambda *a, **k: QMessageBox.StandardButton.Cancel))
    window.restart()
    assert not window.restart_requested and window.isVisible()
