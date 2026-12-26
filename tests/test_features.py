"""Excerpts, bookmarks, history, presentation, navigation and other helpers."""

import json
from datetime import date

import pytest
from conftest import drag, wait, wait_until
from PyQt6.QtCore import QPoint, QPointF, QRectF, Qt
from PyQt6.QtGui import QColor, QGuiApplication, QMouseEvent
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QInputDialog, QMenu

from core.mupdf import fitz


@pytest.fixture
def viewer(window, make_pdf):
    window.open_path(make_pdf(pages=8))
    wait(150)
    return window.get_current_viewer()


def at(viewer, x, y):
    point = viewer._transform(viewer.current_page).map(QPointF(x, y))
    return point.x(), point.y()


def choose(monkeypatch, text):
    """Picks an entry of the next menu instead of showing it."""
    seen = []

    def pick(menu, *_args):
        seen.append([action.text() for action in menu.actions()])
        next(action for action in menu.actions() if action.text() == text).trigger()

    monkeypatch.setattr(QMenu, "exec", pick)
    return seen


# Excerpts -------------------------------------------------------------------


def test_snip_goes_to_a_new_board_and_leads_back(window, viewer, monkeypatch):
    choose(monkeypatch, "Send to Whiteboard")
    viewer.go_to_page(2)
    viewer._tools.set_tool("snip")
    drag(viewer.viewport(), at(viewer, 60, 180), at(viewer, 300, 230))
    assert window.current_widget() is viewer  # reading goes on undisturbed
    board = next(tab for tab in window._tabs.widgets() if tab is not viewer)
    card, = board.items()
    assert card.kind == "image" and card.source["page"] == 2
    assert card.rect().width() / card.rect().height() == pytest.approx(240 / 50, rel=0.05)
    colors = {card._pixmap.toImage().pixelColor(x, y).lightness() < 100
              for x in range(0, card._pixmap.width(), 3) for y in range(0, card._pixmap.height(), 3)}
    assert colors == {True, False}  # there really is text on white
    viewer.go_to_page(0)
    window._tabs.show_widget(board)
    board.open_item(card)
    assert window.get_current_viewer() is viewer and viewer.current_page == 2
    assert viewer._flash is not None


@pytest.mark.parametrize("rotation", [0, 90])
def test_snip_shows_what_was_framed(window, viewer, monkeypatch, rotation):
    choose(monkeypatch, "Copy as Picture")
    viewer.rotate(rotation)
    viewer._tools.set_tool("snip")
    drag(viewer.viewport(), at(viewer, 70, 80), at(viewer, 330, 110))
    picture = QGuiApplication.clipboard().image()
    wide = picture.width() > picture.height()
    assert wide == (rotation == 0)


def test_snip_copies_text(viewer, monkeypatch):
    choose(monkeypatch, "Copy Text")
    viewer._tools.set_tool("snip")
    drag(viewer.viewport(), at(viewer, 60, 184), at(viewer, 135, 230))
    first, second = QGuiApplication.clipboard().text().split("\n")
    assert first.startswith("Alpha be") and "gamma" not in first and second.startswith("Second")


def test_selected_text_lands_next_to_its_pdf(window, make_pdf):
    board = window.new_board()
    board.add_paths([make_pdf()])
    wait(150)
    pdf = board.items()[0]
    board.open_editor(pdf)
    viewer = window.get_current_viewer()
    viewer._tools.set_tool("select")
    for y in (196, 216):
        drag(viewer.viewport(), at(viewer, 74, y), at(viewer, 400, y))
        viewer.selection_to_board()
    assert board.hosted_editor is viewer
    assert [item.kind for item in viewer.session.items(0)] == ["markup", "markup"]
    notes = [item for item in board.items() if item.kind == "note"]
    assert [note.plain_text() for note in notes] == ["Alpha beta gamma delta", "Second line of words"]
    assert all(note.rect().left() > pdf.rect().right() for note in notes)
    assert not notes[0].rect().intersects(notes[1].rect())
    viewer.go_to_page(2)
    board.show_board()
    board.press_card_button(notes[1], "source")
    assert window.get_current_viewer().current_page == 0
    board.show_board()
    board._save_now()
    stored = json.loads(board.file_path.read_text(encoding="utf-8"))["items"]
    assert sum("source" in entry for entry in stored) == 2
    board.undo()
    board.undo()
    assert [item.kind for item in board.items()] == ["pdf"]


# Bookmarks and outline --------------------------------------------------------


def test_bookmarks(window, viewer, monkeypatch):
    monkeypatch.setattr(QInputDialog, "getText", staticmethod(lambda *a, **k: ("Important", True)))
    for page in (1, 5):
        viewer.go_to_page(page)
        viewer.toggle_bookmark()
    viewer.go_to_page(2)
    viewer.go_to_bookmark(1)
    assert viewer.current_page == 5
    viewer.go_to_bookmark(1)
    assert viewer.current_page == 1
    viewer.go_to_bookmark(-1)
    assert viewer.current_page == 5
    assert viewer.outline()[:3] == [(1, "Bookmarks", None), (2, "Important", 1), (2, "Important", 5)]
    viewer.grab()
    viewer.session.insert_page(0)
    assert sorted(viewer.session.bookmarks) == [2, 6]
    path = viewer.file_path
    window.close_tab(viewer)
    window.open_path(path)
    again = window.get_current_viewer()
    assert sorted(again.session.bookmarks) == [2, 6]
    again.go_to_page(2)
    again.toggle_bookmark()
    assert sorted(again.session.bookmarks) == [6]


def outline_titles(panel):
    root = panel._outline.invisibleRootItem()
    return [root.child(i).text(0) for i in range(root.childCount())]


def test_outline_panel_for_every_kind_of_document(window, tmp_path, make_pdf):
    window._document_dock.show()
    panel = window._document_panel
    code = tmp_path / "a.py"
    code.write_text("class A:\n    def go(self):\n        pass\n\n\nasync def main():\n    pass\n")
    window.open_path(code)
    wait()
    assert outline_titles(panel) == ["class A", "def main"]
    panel._outline.itemClicked.emit(panel._outline.topLevelItem(1), 0)
    assert window.active_editor().edit.textCursor().blockNumber() == 5
    QTest.keyClicks(window.active_editor().edit, "def new_one(): pass # ")
    assert wait_until(lambda: "def new_one" in outline_titles(panel))

    source = tmp_path / "a.c"
    source.write_text(
        "#include <stdio.h>\nstruct point {\n    int x;\n};\nint add(int a, int b);\n"
        "static char *name(void)\n{\n    if (1) { return 0; }\n    while (add(1, 2)) {\n    }\n    return 0;\n}\n"
        "int main(void) {\n    return 0;\n}\n"
    )
    window.open_path(source)
    wait()
    assert outline_titles(panel) == ["struct point", "name()", "main()"]

    window.new_document()
    writer = window.get_current_writer()
    QTest.keyClicks(writer.editor, "# One")
    QTest.keyClick(writer.editor, Qt.Key.Key_Return)
    QTest.keyClicks(writer.editor, "text")
    QTest.keyClick(writer.editor, Qt.Key.Key_Return)
    QTest.keyClicks(writer.editor, "## Two")
    assert [entry[:2] for entry in writer.outline()] == [(1, "One"), (2, "Two")]

    board = window.new_board()
    board.add_paths([make_pdf()])
    wait(100)
    assert outline_titles(panel) == ["lecture.pdf"] or wait_until(lambda: outline_titles(panel) == ["lecture.pdf"])
    writer.discard_draft()


# Back and forward ---------------------------------------------------------------


def test_back_and_forward(window, viewer, tmp_path):
    (tmp_path / "a.txt").write_text("line\n" * 200)
    viewer.go_to_page(1)  # one page on is just reading
    wait()
    assert not window._back
    viewer.go_to_page(6)
    wait()
    window.open_path(tmp_path / "a.txt")
    wait()
    window.active_editor().edit.go_to_line(150)
    wait()
    window.go_back()
    wait()
    assert window.active_editor().edit.textCursor().blockNumber() == 0
    window.go_back()
    wait()
    assert window.get_current_viewer() is viewer and viewer.current_page == 6
    window.go_back()
    wait()
    assert viewer.current_page == 1 and not window._action_back.isEnabled()
    for _ in range(3):
        window.go_forward()
        wait()
    assert window.active_editor().edit.textCursor().blockNumber() == 149
    assert not window._action_forward.isEnabled()
    window.go_back()
    wait()
    viewer_tab = window._find_open(viewer.file_path)
    window._tabs.show_widget(viewer_tab)
    wait()
    assert not window._forward  # a new way replaces the old one


def test_back_leaves_and_reenters_a_card(window, make_pdf):
    board = window.new_board()
    board.add_paths([make_pdf()])
    wait(150)
    board.open_editor(board.items()[0])
    wait()
    window.go_back()
    wait()
    assert board.hosted_editor is None
    window.go_forward()
    wait()
    assert board.hosted_editor is not None


def test_mouse_buttons_for_back(window, viewer):
    viewer.go_to_page(6)
    wait()
    position = QPointF(300, 300)
    event = QMouseEvent(
        QMouseEvent.Type.MouseButtonPress, position, viewer.viewport().mapToGlobal(position),
        Qt.MouseButton.BackButton, Qt.MouseButton.BackButton, Qt.KeyboardModifier.NoModifier,
    )
    QGuiApplication.sendEvent(viewer.viewport(), event)
    wait()
    assert viewer.current_page == 0


# Version history --------------------------------------------------------------------


def test_history_keeps_and_restores(window, tmp_path, services):
    history = services["history"]
    path = tmp_path / "a.py"
    path.write_text("first = 1\n")
    window.open_path(path)
    editor = window.active_editor()
    for text in ("second", "third"):
        editor.edit.selectAll()
        editor.edit.insertPlainText(f"{text} = 1\n")
        editor.save()
    versions = history.versions(path)
    assert [history.read(version) for version in versions] == [b"first = 1\n"]  # not one for every save
    window.restore_version(path, history.read(versions[0]))
    assert window.active_editor().edit.toPlainText() == "first = 1\n" and path.read_text() == "first = 1\n"
    assert history.read(history.versions(path)[0]) == b"third = 1\n"  # nothing is lost by restoring
    moved = services["library"].rename(path, "b.py")
    assert len(history.versions(moved)) == 2


def test_history_of_a_board(window, services, monkeypatch):
    from ui.dialogs.history_dialog import HistoryDialog

    board = window.new_board()
    path = board.file_path
    board.add_text(QPointF(0, 0), True)
    board.editing_card.text_item.setPlainText("keep me")
    board.finish_text()
    board.save()
    services["history"].keep(path, force=True)
    board.select_all()
    board.delete_selection()
    dialog = HistoryDialog(path, services["history"])
    assert "keep me" in dialog._text.toPlainText()
    dialog._accept_version()
    window.restore_version(path, dialog.restored)
    assert [item.plain_text() for item in window.current_board().items()] == ["keep me"]


def test_history_is_limited(services, tmp_path, monkeypatch):
    from services import history_service

    monkeypatch.setattr(history_service, "MAX_VERSIONS", 3)
    path = tmp_path / "a.txt"
    for number in range(6):
        path.write_text(str(number))
        services["history"].keep(path, force=True)
        wait(3)
    kept = [services["history"].read(version) for version in services["history"].versions(path)]
    assert kept == [b"5", b"4", b"3"]


# Presentation -----------------------------------------------------------------------------


def test_presenting_frames_in_reading_order(window, monkeypatch):
    board = window.new_board()
    titles = iter(["second", "third", "first"])
    monkeypatch.setattr(QInputDialog, "getText", staticmethod(lambda *a, **k: (next(titles), True)))
    for place in (QPointF(1500, 20), QPointF(0, 1200), QPointF(0, 0)):
        board._scene.clearSelection()
        board.view.centerOn(place)
        board.add_frame()
    assert [entry[1] for entry in board.outline()] == ["first", "second", "third"]
    window.present()
    stage = window._presentation
    wait()
    assert stage.isVisible() and stage._count == 3 and not board.view.updatesEnabled()
    seen = []
    for _ in range(4):
        seen.append(stage.index)
        center = stage.visible_rect().center()
        assert stage._stops[stage.index].contains(center)
        QTest.keyClick(stage, Qt.Key.Key_Right)
    assert seen == [0, 1, 2, 2]
    QTest.keyClick(stage, Qt.Key.Key_L)
    QTest.keyClick(stage, Qt.Key.Key_Escape)
    wait()
    assert window._presentation is None and board.view.updatesEnabled()


def test_presenting_a_pdf_with_its_drawings(window, viewer):
    from core.ink import InkItem

    viewer.session.add(3, InkItem("rectangle", [(0, 0), (600, 800)], color="#ffff0000", fill="#ffff0000"))
    viewer.go_to_page(2)
    window.present()
    stage = window._presentation
    wait()
    QTest.keyClick(stage, Qt.Key.Key_Space)
    picture = stage.grab().toImage()
    middle = QColor(picture.pixelColor(picture.width() // 2, picture.height() // 2))
    assert middle.red() > 200 and middle.green() < 60
    stage.close()
    wait()
    assert viewer.current_page == 3


def test_presenting_an_empty_board_does_nothing(window):
    window.new_board()
    window.present()
    assert window._presentation is None


# Board helpers -------------------------------------------------------------------------------


def place_note(board, x, y, text="note"):
    board.add_text(QPointF(x, y), True)
    card = board.editing_card
    card.text_item.setPlainText(text)
    board.finish_text()
    return card


def test_cards_line_up_while_moving(window):
    board = window.new_board()
    first, second = place_note(board, 0, 0), place_note(board, 300, 60)
    board.view.look_at(QPointF(250, 100), 1.0)
    board._scene.clearSelection()
    view = board.view

    def grab_point():
        point = view.mapFromScene(second.rect().center())
        return QPoint(point.x(), point.y())

    start = grab_point()
    drag(view.viewport(), (start.x(), start.y()), (start.x() + 20, start.y() - 57))
    assert second.rect().top() == first.rect().top()  # 3 pixels off, so it snaps
    board.undo()
    start = grab_point()
    drag(view.viewport(), (start.x(), start.y()), (start.x() + 20, start.y() - 57),
         modifiers=Qt.KeyboardModifier.NoModifier)
    QTest.mousePress(view.viewport(), Qt.MouseButton.LeftButton, pos=grab_point())
    QTest.mouseMove(view.viewport(), grab_point() + QPoint(8, 0))
    QTest.mouseMove(view.viewport(), grab_point() + QPoint(9, 0))
    assert view._guides
    QTest.mouseRelease(view.viewport(), Qt.MouseButton.LeftButton, pos=grab_point())
    assert not view._guides


def test_minimap_appears_when_needed_and_travels(window):
    board = window.new_board()
    place_note(board, 0, 0)
    view, small = board.view, board.view.minimap
    view.look_at(QPointF(100, 70), 1.0)
    assert not small.isVisibleTo(view)
    place_note(board, 4000, 3000)
    assert wait_until(lambda: small.isVisibleTo(view), 2)
    view.look_at(QPointF(0, 0), 1.0)
    QTest.mouseClick(small, Qt.MouseButton.LeftButton, pos=QPoint(small.width() - 12, small.height() - 14))
    assert view.visible_rect().center().x() > 3000
    small.grab()
    board.set_minimap(False)
    assert not small.isVisibleTo(view)


# Pens and notes ------------------------------------------------------------------------------------


def test_ready_made_pens(window, viewer):
    tools = window._tools
    viewer.setFocus()
    QTest.keyClick(viewer, Qt.Key.Key_4)
    assert tools.tool == "highlighter" and tools.width() == 16
    QTest.keyClick(viewer, Qt.Key.Key_2)
    assert tools.tool == "draw" and tools.stroke().name() == "#1e66f5"
    tools.set_stroke(QColor("#00ff00"))
    tools.set_width(9)
    assert tools.store_pen(0)
    QTest.keyClick(viewer, Qt.Key.Key_2)
    QTest.keyClick(viewer, Qt.Key.Key_1)
    assert tools.stroke().name() == "#00ff00" and tools.width() == 9
    tools.save()
    assert type(tools)().pens[0]["width"] == 9
    tools.set_tool("eraser")
    assert not tools.store_pen(1)


def test_changing_the_pen_leaves_selected_drawings_alone(viewer):
    from core.ink import InkItem

    viewer.session.add(0, InkItem("pen", [(100, 300), (200, 300)], color="#ffff0000"))
    viewer.select_items(0, [viewer.session.items(0)[0].uid])
    viewer._tools.use_pen(1)
    assert viewer.session.items(0)[0].color == "#ffff0000"


def test_daily_note(window):
    window.open_daily_note()
    writer = window.get_current_writer()
    assert writer.file_path.stem == date.today().isoformat()
    assert writer.outline()[0][0] == 1
    window.open_daily_note()
    assert len(window._tabs.widgets()) == 1


def test_region_text_and_rect_helpers(viewer):
    assert viewer.session.region_text(0, QRectF(60, 180, 400, 25)) == "Alpha beta gamma delta"
    assert len(fitz.open(str(viewer.file_path))) == 8
