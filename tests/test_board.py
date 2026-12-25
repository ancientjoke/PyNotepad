import json

import pytest
from conftest import drag, wait, wait_until
from PyQt6.QtCore import QMimeData, QPoint, QPointF, QRectF, Qt, QUrl
from PyQt6.QtGui import QColor, QDropEvent, QGuiApplication, QImage
from PyQt6.QtTest import QTest


@pytest.fixture
def board(window):
    created = window.new_board()
    wait()
    return created


def drop(board, paths, pos=(300, 200)):
    mime = QMimeData()
    mime.setUrls([QUrl.fromLocalFile(str(path)) for path in paths])
    board.view.dropEvent(QDropEvent(
        QPointF(*pos), Qt.DropAction.CopyAction, mime, Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier
    ))
    wait()


def of_kind(board, kind):
    return [item for item in board.items() if item.kind == kind]


def on_screen(board, scene_point):
    point = board.view.mapFromScene(scene_point)
    return point.x(), point.y()


def page_point(card, x, y):
    return card.mapToScene(QPointF(x, y) * card.units_per_point() + card.page_area().topLeft())


def saved(board):
    board._save_now()
    return json.loads(board.file_path.read_text(encoding="utf-8"))


@pytest.fixture
def card(board, make_pdf):
    drop(board, [make_pdf()])
    board._scene.clearSelection()
    board.fit_page()
    wait(150)
    return of_kind(board, "pdf")[0]


def test_dropping_a_folder_adds_everything_in_it(board, make_pdf, tmp_path):
    folder = tmp_path / "course"
    for name in ("a.pdf", "b.pdf"):
        make_pdf(name, folder=folder)
    make_pdf("c.pdf", folder=folder / "week 1")
    (folder / "main.c").write_text("int main(void) { return 0; }")
    (folder / "notes.md").write_text("# Title\n\ntext")
    image = QImage(60, 40, QImage.Format.Format_RGB32)
    image.fill(QColor("red"))
    image.save(str(folder / "photo.png"))
    drop(board, [folder])
    assert sorted(item.kind for item in board.items()) == ["document", "document", "image", "pdf", "pdf", "pdf"]
    rects = [item.rect() for item in board.items()]
    assert not any(a.intersects(b) for i, a in enumerate(rects) for b in rects[i + 1:])
    board.undo()
    assert board.items() == []
    board.redo()
    assert len(board.items()) == 6


def test_edit_a_pdf_and_come_back(window, board, card):
    """The central workflow: open a card, annotate, return, and everything is still there."""
    center = card.rect().center()
    QTest.mouseDClick(board.view.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*on_screen(board, center)))
    viewer = window.get_current_viewer()
    assert viewer is not None and board.hosted_editor is viewer
    assert window.current_widget() is board
    viewer.go_to_page(1)
    window._tools.set_tool("draw")
    drag(viewer.viewport(), (500, 300), (650, 340))
    QTest.keyClick(viewer, Qt.Key.Key_Escape)
    assert board.hosted_editor is None and window.current_board() is board
    assert card.page == 1
    assert len(card.session.items(1)) == 1
    path = board.file_path
    window.close_tab(board)
    window.open_path(path)
    wait(200)
    again = of_kind(window.current_board(), "pdf")[0]
    assert again.page == 1 and len(again.session.items(1)) == 1


def test_changes_in_a_tab_show_up_on_the_board(window, board, card):
    from core.ink import InkItem

    window.open_path(card.path)
    viewer = window.get_current_viewer()
    assert viewer.session is card.session
    window._tabs.show_widget(board)
    wait(200)
    before = board.view.grab().toImage()
    viewer.session.add(0, InkItem("rectangle", [(50, 300), (550, 700)], color="#ffff0000", fill="#ffff0000"))
    wait(200)
    after = board.view.grab().toImage()
    x, y = on_screen(board, page_point(card, 300, 500))
    ratio = after.devicePixelRatio()
    assert after.pixelColor(int(x * ratio), int(y * ratio)).green() < 60
    assert before.pixelColor(int(x * ratio), int(y * ratio)).green() > 200


def test_ink_on_a_card_belongs_to_the_pdf(board, card):
    board._tools.set_tool("draw")
    start, end = page_point(card, 100, 300), page_point(card, 300, 400)
    drag(board.view.viewport(), on_screen(board, start), on_screen(board, end))
    assert of_kind(board, "ink") == []
    points = card.session.items(0)[0].points
    assert abs(points[0][0] - 100) < 4 and abs(points[-1][1] - 400) < 4
    outside = card.rect().topLeft() - QPointF(60, 0)
    drag(board.view.viewport(), on_screen(board, outside), on_screen(board, outside + QPointF(0, 200)))
    assert len(of_kind(board, "ink")) == 1
    board.undo()
    assert of_kind(board, "ink") == [] and len(card.session.items(0)) == 1
    board.undo()  # one timeline for the board and its PDFs
    assert card.session.items(0) == []
    board.redo()
    board.redo()
    assert len(of_kind(board, "ink")) == 1 and len(card.session.items(0)) == 1


def test_erasing_on_card_and_board(board, card):
    board._tools.set_tool("draw")
    left = card.rect().topLeft() - QPointF(100, -200)
    drag(board.view.viewport(), on_screen(board, left), on_screen(board, left + QPointF(60, 0)))
    start = page_point(card, 100, 300)
    drag(board.view.viewport(), on_screen(board, start), on_screen(board, start + QPointF(100, 0)))
    assert len(of_kind(board, "ink")) == 1 and len(card.session.items(0)) == 1
    board._tools.set_tool("eraser")
    row = page_point(card, 100, 300).y()
    drag(board.view.viewport(), on_screen(board, QPointF(left.x() - 5, left.y())),
         on_screen(board, QPointF(left.x() + 70, left.y())), steps=20)
    assert of_kind(board, "ink") == []
    drag(board.view.viewport(), on_screen(board, QPointF(start.x() - 5, row)),
         on_screen(board, QPointF(start.x() + 105, row)), steps=20)
    assert card.session.items(0) == []
    board.undo()
    board.undo()
    assert len(of_kind(board, "ink")) == 1 and len(card.session.items(0)) == 1


def test_typing_a_note(window, board):
    view = board.view
    window._tools.set_tool("select")
    QTest.mouseDClick(view.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(400, 300))
    assert board.editing_card is not None
    # Contains the letters of all tool shortcuts, which must not switch tools now
    QTest.keyClicks(view, "vhdmroalntcez")
    assert window._tools.tool == "select"
    wait()
    assert window._writer_toolbar.isVisible() and not window._annotation_toolbar.isVisible()
    window._format("toggle_bold", None)
    QTest.keyClicks(view, "X")
    QTest.keyClick(view, Qt.Key.Key_Return)
    QTest.keyClicks(view, "[] ")
    QTest.keyClicks(view, "todo")
    QTest.keyClick(view, Qt.Key.Key_Escape)
    note = of_kind(board, "note")[0]
    assert note.plain_text() == "vhdmroalntcezX\ntodo"
    html = saved(board)["items"][0]["html"]
    assert "unchecked" in html and "font-weight" in html
    board.undo()
    assert board.items() == []
    board.redo()
    assert of_kind(board, "note")[0].text_item.toHtml() == html


def test_empty_note_disappears(board):
    board.add_text(QPointF(0, 0), True)
    board.finish_text()
    assert board.items() == [] and not board.can_undo()


def test_moving_takes_along_what_lies_on_top(board, card):
    board.add_text(card.rect().center(), True)
    board.editing_card.text_item.setPlainText("on the pdf")
    board.finish_text()
    note = of_kind(board, "note")[0]
    board._scene.clearSelection()
    offset = note.pos() - card.pos()
    start = card.mapToScene(QPointF(60, 10))
    board._tools.set_tool("select")
    drag(board.view.viewport(), on_screen(board, start), on_screen(board, start + QPointF(80, 40)))
    assert (note.pos() - card.pos() - offset).manhattanLength() < 0.01
    assert card.x() != 0
    drag(board.view.viewport(), on_screen(board, card.mapToScene(QPointF(60, 10))),
         on_screen(board, card.mapToScene(QPointF(160, 10))), modifiers=Qt.KeyboardModifier.AltModifier)
    assert (note.pos() - card.pos() - offset).manhattanLength() > 50


def test_connectors_follow_and_go_with_their_items(board, card):
    board.add_text(card.rect().topRight() + QPointF(200, 0), True)
    board.editing_card.text_item.setPlainText("linked")
    board.finish_text()
    note = of_kind(board, "note")[0]
    board.connect_items(note, card)
    board.connect_items(card, note)  # no second arrow between the same two
    arrow, = of_kind(board, "connector")
    before = arrow.rect()
    board._scene.clearSelection()
    note.setSelected(True)
    board.nudge(QPointF(0, 300))
    assert arrow.rect() != before
    board.delete_selection()
    assert of_kind(board, "connector") == []
    board.undo()
    assert len(of_kind(board, "connector")) == 1 and len(of_kind(board, "note")) == 1


def test_resize_keeps_the_page_shape(board, card):
    board._tools.set_tool("select")
    card.setSelected(True)
    ratio = card.page_area().height() / card.page_area().width()
    corner = card.rect().bottomRight()
    drag(board.view.viewport(), on_screen(board, corner), on_screen(board, corner - QPointF(120, 150)))
    assert card.page_area().height() / card.page_area().width() == pytest.approx(ratio, rel=0.01)
    assert card.rect().width() < 400
    board.undo()
    assert card.rect().width() == pytest.approx(420)


def test_turning_pages_and_spreading(board, card):
    board.press_card_button(card, "next")
    assert card.page == 1
    board.undo()
    assert card.page == 0
    board.spread_pages(card)
    pages = [item for item in of_kind(board, "pdf") if item.fixed_page]
    assert sorted(item.page for item in pages) == [0, 1, 2]
    assert all(item.session is card.session for item in pages)


def test_copy_paste_and_duplicate(board, card):
    card.setSelected(True)
    board.duplicate()
    assert len(of_kind(board, "pdf")) == 2
    board.copy()
    board.insert_mime(QGuiApplication.clipboard().mimeData(), QPointF(2000, 0))
    assert len(of_kind(board, "pdf")) == 3
    assert len({item.uid for item in board.items()}) == 3
    mime = QMimeData()
    mime.setText("pasted words")
    board.insert_mime(mime, QPointF(0, 0))
    assert of_kind(board, "note")[0].plain_text() == "pasted words"


def test_moved_files_are_still_found(window, board, card, tmp_path):
    folder = tmp_path / "archive"
    folder.mkdir()
    window._library.move([card.path], folder)
    assert card.path.parent == folder
    path = board.file_path
    window.close_tab(board)
    window._library.move([card.path], tmp_path / "appdata" / "library")  # while the board is closed
    window.open_path(path)
    wait(200)
    again = of_kind(window.current_board(), "pdf")[0]
    assert again.path.exists() and again.session is not None


def test_missing_and_damaged_entries_do_not_break_a_board(window, board, tmp_path):
    path = board.file_path
    window.close_tab(board)
    path.write_text(json.dumps({"version": 1, "items": [
        {"type": "pdf", "uid": "a", "path": str(tmp_path / "gone.pdf"), "x": 0, "y": 0, "w": 300, "h": 400},
        {"type": "note", "uid": "b"}, {"type": "future thing", "uid": "c"},
        {"type": "note", "uid": "d", "x": 0, "y": 0, "w": 100, "h": 100, "html": "ok"},
    ]}))
    window.open_path(path)
    wait(100)
    reopened = window.current_board()
    assert sorted(item.kind for item in reopened.items()) == ["note", "pdf"]
    assert wait_until(lambda: "not found" in of_kind(reopened, "pdf")[0].error)
    # What cannot be read is kept, not silently thrown away by the next save
    assert {item["uid"] for item in saved(reopened)["items"]} == {"a", "b", "c", "d"}


def test_editing_code_inside_the_board(window, board, tmp_path):
    source = tmp_path / "prog.py"
    source.write_text("print(1)\n")
    drop(board, [source])
    card, = of_kind(board, "document")
    board.open_item(card)
    editor = window.active_editor()
    editor.edit.selectAll()
    editor.edit.insertPlainText("print(2)\n")
    board.show_board()
    assert source.read_text() == "print(2)\n"


def test_export(board, card, tmp_path):
    from core.mupdf import fitz

    board.export_to(tmp_path / "board.png")
    board.export_to(tmp_path / "board.pdf")
    assert QImage(str(tmp_path / "board.png")).width() > 400
    assert len(fitz.open(str(tmp_path / "board.pdf"))) == 1


def test_find(window, board, card):
    board.add_text(QPointF(3000, 3000), True)
    board.editing_card.text_item.setPlainText("far away needle")
    board.finish_text()
    window._find("needle", False)
    assert board.view.visible_rect().contains(QPointF(3050, 3050))
    window._find("alpha beta", False)  # text inside the PDF
    assert board.selected_items() == [card]


def test_view_background_and_position_are_saved(window, board):
    board.set_background("light")
    board.set_grid("lines")
    board.view.set_zoom(0.5)
    board.view.centerOn(1000, -500)
    path = board.file_path
    window.close_tab(board)
    window.open_path(path)
    wait(100)
    view = window.current_board().view
    center = view.visible_rect().center()
    assert (view.background, view.grid, view.zoom) == ("light", "lines", 0.5)
    assert abs(center.x() - 1000) < 5 and abs(center.y() + 500) < 5


def test_frame_around_selection(board, card, monkeypatch):
    from PyQt6.QtWidgets import QInputDialog

    monkeypatch.setattr(QInputDialog, "getText", staticmethod(lambda *a, **k: ("Week 1", True)))
    card.setSelected(True)
    board.add_frame()
    frame, = of_kind(board, "frame")
    assert frame.title == "Week 1" and frame.rect().contains(card.rect())
    assert frame.zValue() < card.zValue()
    assert board.with_companions([frame]) == [frame, card]


def test_deleted_board_file_is_not_written_again(window, board):
    path = board.file_path
    window._library.trash([path], permanently=True)
    wait()
    assert not path.exists() and window.current_board() is None


def test_rect_of_everything(board, card):
    from ui.board_items import united_rect

    assert united_rect(board.items()).contains(QRectF(card.rect()))
