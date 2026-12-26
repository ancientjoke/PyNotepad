import pytest
from conftest import drag, wait, wait_until
from PyQt6.QtCore import QPoint, QPointF, Qt
from PyQt6.QtGui import QGuiApplication
from PyQt6.QtTest import QTest

from core.mupdf import fitz


@pytest.fixture
def viewer(window, make_pdf):
    assert window.open_path(make_pdf())
    wait(150)
    return window.get_current_viewer()


def at(viewer, x, y, page=None):
    """Viewport position of a point on a page."""
    page = viewer.current_page if page is None else page
    point = viewer._transform(page).map(QPointF(x, y))
    return round(point.x()), round(point.y())


def draw(viewer, tool, start, end, **kwargs):
    viewer._tools.set_tool(tool)
    drag(viewer.viewport(), at(viewer, *start), at(viewer, *end), **kwargs)


def close_to(actual, expected, tolerance=1.6):
    return all(abs(a - b) <= tolerance for a, b in zip(actual, expected))


@pytest.mark.parametrize("zoom", [0.5, 1.0, 2.3])
@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_drawings_stay_where_they_were_drawn(viewer, zoom, rotation):
    viewer.rotate(rotation)
    viewer.set_zoom(zoom)
    center = viewer._to_page(0, viewer.viewport().rect().center())
    start, end = (center.x() - 40, center.y() - 30), (center.x() + 40, center.y() + 30)
    draw(viewer, "line", start, end)
    item = viewer.session.items(0)[0]
    tolerance = 1.6 / zoom
    assert close_to(item.points[0], start, tolerance) and close_to(item.points[1], end, tolerance)
    viewer.set_zoom(1.0)
    viewer.rotate(90)
    assert viewer.session.items(0)[0] is item


@pytest.mark.parametrize("tool,kind", [
    ("draw", "pen"), ("highlighter", "highlighter"), ("rectangle", "rectangle"),
    ("ellipse", "ellipse"), ("line", "line"), ("arrow", "arrow"),
])
def test_every_drawing_tool(viewer, tool, kind):
    draw(viewer, tool, (100, 300), (200, 360))
    assert [item.kind for item in viewer.session.items(0)] == [kind]
    QTest.mouseClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*at(viewer, 300, 400)))
    count = len(viewer.session.items(0))
    assert count == (2 if kind in ("pen", "highlighter") else 1)  # a dot is fine, an empty shape is not


def test_shift_draws_straight(viewer):
    draw(viewer, "draw", (100, 300), (200, 305), modifiers=Qt.KeyboardModifier.ShiftModifier)
    points = viewer.session.items(0)[0].points
    assert len(points) == 2 and abs(points[0][1] - points[1][1]) < 0.01


def test_undo_and_menu_state(window, viewer):
    assert not window._action_undo.isEnabled()
    draw(viewer, "draw", (100, 300), (200, 300))
    wait()
    assert window._action_undo.isEnabled()
    window._action_undo.trigger()
    wait()
    assert viewer.session.items(0) == []
    window._action_redo.trigger()
    assert len(viewer.session.items(0)) == 1


def test_eraser_whole_and_partial(viewer):
    draw(viewer, "draw", (100, 300), (300, 300))
    viewer._tools.partial_eraser = True
    draw(viewer, "eraser", (200, 280), (200, 320))
    assert len(viewer.session.items(0)) == 2
    viewer._tools.partial_eraser = False
    draw(viewer, "eraser", (120, 280), (120, 320))
    assert len(viewer.session.items(0)) == 1
    viewer.undo()
    viewer.undo()
    assert len(viewer.session.items(0)) == 1 and viewer.session.items(0)[0].rect().width() > 190


def test_select_move_resize_delete(viewer):
    draw(viewer, "rectangle", (100, 300), (200, 400))
    draw(viewer, "select", (150, 350), (200, 380))
    rect = viewer.session.items(0)[0].rect()
    assert close_to((rect.x(), rect.y()), (150, 330))
    drag(viewer.viewport(), at(viewer, 250, 430), at(viewer, 300, 500))
    rect = viewer.session.items(0)[0].rect()
    assert close_to((rect.width(), rect.height()), (150, 170), 2.5)
    QTest.keyClick(viewer, Qt.Key.Key_Right)
    QTest.keyClick(viewer, Qt.Key.Key_Delete)
    assert viewer.session.items(0) == []
    for _ in range(4):
        viewer.undo()
    assert close_to((viewer.session.items(0)[0].rect().x(),), (100,))


def test_changing_color_applies_to_the_selection(viewer):
    from PyQt6.QtGui import QColor

    draw(viewer, "rectangle", (100, 300), (200, 400))
    viewer._tools.set_tool("select")
    QTest.mouseClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*at(viewer, 150, 350)))
    viewer._tools.set_stroke(QColor("#0000ff"))
    assert viewer.session.items(0)[0].color == "#ff0000ff"


def test_note_is_written_edited_and_removed(viewer):
    viewer._tools.set_tool("note")
    QTest.mouseClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*at(viewer, 300, 400)))
    QTest.keyClicks(viewer._editor, "Remember this")
    QTest.keyClick(viewer._editor, Qt.Key.Key_Escape)
    note = viewer.session.items(0)[0]
    assert (note.kind, note.text) == ("note", "Remember this")
    viewer._tools.set_tool("select")
    QTest.mouseDClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*at(viewer, 320, 420)))
    assert viewer._editor is not None
    viewer._editor.setPlainText("")
    QTest.keyClick(viewer._editor, Qt.Key.Key_Escape)
    assert viewer.session.items(0) == []
    viewer.undo()
    assert viewer.session.items(0)[0].text == "Remember this"


def test_empty_note_leaves_nothing_behind(viewer):
    viewer._tools.set_tool("text")
    QTest.mouseClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*at(viewer, 300, 400)))
    viewer._tools.set_tool("draw")
    assert viewer.session.items(0) == [] and not viewer.can_undo()


def test_text_selection_copy_and_highlight(viewer):
    draw(viewer, "select", (74, 196), (400, 217))
    assert viewer.selected_text() == "Alpha beta gamma delta\nSecond line of words"
    viewer.copy()
    assert QGuiApplication.clipboard().text() == viewer.selected_text()
    viewer.mark_selection("highlight")
    mark = viewer.session.items(0)[0]
    assert mark.kind == "markup" and len(mark.rects) == 2 and mark.text.startswith("Alpha")
    assert "> Alpha beta gamma delta" in viewer.notes_as_markdown()


def test_double_click_selects_a_word(viewer):
    viewer._tools.set_tool("select")
    QTest.mouseDClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*at(viewer, 115, 196)))
    assert viewer.selected_text() == "beta"


def test_triple_click_selects_a_line_but_a_plain_drag_does_not(viewer):
    draw(viewer, "select", (74, 196), (113, 196))
    assert viewer.selected_text() == "Alpha b"
    spot = QPoint(*at(viewer, 115, 196))
    QTest.mouseDClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=spot)
    QTest.mouseClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=spot)
    assert viewer.selected_text() == "Alpha beta gamma delta"


def test_highlighter_key_marks_the_selection(viewer):
    draw(viewer, "select", (74, 196), (200, 196))
    viewer._tools.set_tool("highlighter")
    assert [item.kind for item in viewer.session.items(0)] == ["markup"]


def test_copy_and_paste_drawings(viewer):
    draw(viewer, "rectangle", (100, 300), (200, 400))
    viewer._tools.set_tool("select")
    QTest.mouseClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*at(viewer, 150, 350)))
    viewer.copy()
    viewer.go_to_page(1)
    viewer.paste()
    assert len(viewer.session.items(1)) == 1
    assert viewer.session.items(1)[0].uid != viewer.session.items(0)[0].uid


def test_pages_modes_and_scrolling(viewer):
    viewer.go_to_last_page()
    assert viewer.current_page == 2
    viewer.set_view_mode("continuous")
    assert viewer.current_page == 2
    viewer.go_to_page(1)
    assert viewer.current_page == 1
    viewer.verticalScrollBar().setValue(0)
    assert viewer.current_page == 0
    page = viewer._visible_pages()[-1]
    draw(viewer, "draw", (100, 20 if page else 300), (200, 20 if page else 300))
    assert viewer.session.annotated_pages()
    viewer.set_view_mode("single")
    assert viewer.verticalScrollBar().maximum() > 0


def test_wheel_turns_pages_only_past_the_edge(viewer):
    from PyQt6.QtCore import QPoint as Point
    from PyQt6.QtGui import QWheelEvent

    def wheel(delta):
        position = QPointF(viewer.viewport().rect().center())
        event = QWheelEvent(
            position, position, Point(), Point(0, delta), Qt.MouseButton.NoButton,
            Qt.KeyboardModifier.NoModifier, Qt.ScrollPhase.NoScrollPhase, False,
        )
        viewer.wheelEvent(event)

    wheel(-120)
    assert viewer.current_page == 0 and viewer.verticalScrollBar().value() > 0
    for _ in range(30):
        wheel(-120)
        if viewer.current_page == 1:
            break
    assert viewer.current_page == 1 and viewer.verticalScrollBar().value() == 0
    for _ in range(2):
        wheel(120)
    assert viewer.current_page == 0
    assert viewer.verticalScrollBar().value() == viewer.verticalScrollBar().maximum()


def test_zoom_keeps_the_point_under_the_mouse(viewer):
    viewer.set_zoom(2.0)
    anchor = QPoint(500, 300)
    before = viewer._to_page(0, anchor)
    viewer.set_zoom(3.0, anchor)
    after = viewer._to_page(0, anchor)
    assert close_to((before.x(), before.y()), (after.x(), after.y()), 1.0)


def test_deep_zoom_renders_a_sharp_detail(viewer):
    viewer.set_zoom(8.0)
    assert wait_until(lambda: viewer._detail is not None, 5)
    assert viewer._detail[2].scale == pytest.approx(8.0 * viewer.devicePixelRatioF())


def test_find_goes_through_all_matches(window, viewer):
    window._find("heading", False)
    assert wait_until(lambda: sum(len(h) for h in viewer._hits.values()) == 3)
    assert viewer.current_page == 0
    window._find("heading", False)
    assert viewer.current_page == 1
    window._find("heading", True)
    window._find("heading", True)
    assert viewer.current_page == 2
    window._close_find()
    assert not viewer._hits


def test_view_state_is_remembered(window, viewer):
    path = viewer.file_path
    viewer.set_zoom(1.5)
    viewer.go_to_page(2)
    viewer.rotate(90)
    window.close_tab(viewer)
    window.open_path(path)
    again = window.get_current_viewer()
    assert (again.current_page, again.zoom_level, again._rotation) == (2, 1.5, 90)


def test_failed_save_is_reported_not_swallowed(window, viewer, monkeypatch):
    def broken(*_args):
        raise OSError("disk full")

    monkeypatch.setattr(window._services["annotations"], "save_pages", broken)
    monkeypatch.setattr(viewer.session, "_store", window._services["annotations"])
    draw(viewer, "draw", (100, 300), (200, 300))
    assert viewer.has_unsaved_changes()
    wait()
    assert "could not be saved" in window._save_label.text()
    monkeypatch.undo()
    assert not viewer.has_unsaved_changes()


def test_lens(viewer):
    viewer._tools.set_tool("lens")
    for rotation in range(4):
        viewer.grab()
        thumb, _ = viewer._lens_layout()
        drag(viewer.viewport(), (thumb.center().x(), thumb.center().y()), (thumb.right() - 2, thumb.bottom() - 2))
        viewer.grab()
        viewer.rotate(90)
    assert viewer._lens_pos.x() > 0.9


def test_document_panel(window, viewer):
    window._document_dock.show()
    draw(viewer, "select", (74, 196), (200, 196))
    viewer.mark_selection("highlight")
    panel = window._document_panel
    assert wait_until(lambda: panel._notes.count() == 1 and panel._pages.count() == 3)
    viewer.go_to_page(2)
    panel._go_to_note(panel._notes.item(0))
    assert viewer.current_page == 0 and len(viewer.selected_items()) == 1


def test_insert_page_changes_the_file(viewer, monkeypatch):
    monkeypatch.setattr(viewer, "_confirm_file_change", lambda _q: True)
    draw(viewer, "draw", (100, 300), (200, 300))
    viewer.go_to_page(1)
    viewer.insert_page("lined")
    assert (viewer.page_count, viewer.current_page) == (4, 2)
    assert len(fitz.open(str(viewer.file_path))) == 4
    assert viewer.session.annotated_pages() == [0]
