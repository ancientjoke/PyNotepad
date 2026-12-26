"""Transitions: they must end in the right place and never get in the way."""

import pytest
from conftest import drag, wait, wait_until
from PyQt6.QtCore import QPoint, QPointF, QRectF, Qt
from PyQt6.QtGui import QColor, QPixmap, QWheelEvent
from PyQt6.QtWidgets import QWidget

from ui import motion


@pytest.fixture(autouse=True)
def moving(isolated):
    motion.set_enabled(True, remember=False)
    yield
    motion.set_enabled(False, remember=False)


@pytest.fixture
def viewer(window, make_pdf):
    window.open_path(make_pdf(pages=8))
    wait(200)
    return window.get_current_viewer()


def wheel(widget, delta, modifiers=Qt.KeyboardModifier.NoModifier, pos=None):
    position = QPointF(pos or widget.viewport().rect().center())
    widget.wheelEvent(QWheelEvent(
        position, position, QPoint(), QPoint(0, delta), Qt.MouseButton.NoButton, modifiers,
        Qt.ScrollPhase.NoScrollPhase, False,
    ))


def test_glide_reports_steps_and_end(app):
    host = QWidget()
    glide, steps, ends = motion.Glide(host), [], []
    glide.start(steps.append, 60, lambda: ends.append(True))
    assert glide.active and not ends
    assert wait_until(lambda: ends)
    assert steps == sorted(steps) and steps[-1] == 1.0 and len(steps) > 2
    glide.start(steps.append, 500, lambda: ends.append(True))
    glide.finish()
    assert len(ends) == 2 and not glide.active
    glide.start(steps.append, 500, lambda: ends.append(True))
    glide.stop()
    wait(30)
    assert len(ends) == 2


def test_switched_off_means_immediately(viewer):
    motion.set_enabled(False, remember=False)
    viewer.zoom_to(2.0)
    assert viewer.zoom_level == 2.0
    viewer.go_to_page(3)
    assert not motion.running(viewer.viewport())


def test_zoom_is_smooth_exact_and_adds_up(viewer):
    viewer.set_zoom(2.0)  # wider than the window, so it can scroll both ways
    anchor = QPoint(500, 300)
    before = viewer._to_page(0, anchor)
    levels = []
    viewer.zoom_changed.connect(levels.append)
    wheel(viewer, 120, Qt.KeyboardModifier.ControlModifier, anchor)
    wheel(viewer, 120, Qt.KeyboardModifier.ControlModifier, anchor)  # while still moving
    expected = 2.0 * 1.0015 ** 240
    assert viewer.zoom_target == pytest.approx(expected)
    assert wait_until(lambda: not viewer._zoom_glide.active)
    assert viewer.zoom_level == pytest.approx(expected, rel=1e-3)
    assert len(levels) > 3 and levels == sorted(levels)
    after = viewer._to_page(0, anchor)
    assert abs(after.x() - before.x()) < 1.5 and abs(after.y() - before.y()) < 1.5


def test_page_turn_is_a_slide_and_input_ends_it(viewer):
    viewer.go_to_page(1)
    assert motion.running(viewer.viewport())
    viewer._tools.set_tool("draw")
    drag(viewer.viewport(), (500, 300), (600, 340))  # nobody has to wait for the slide
    assert not motion.running(viewer.viewport())
    assert len(viewer.session.items(1)) == 1
    viewer.go_to_page(2)
    viewer.go_to_page(3)  # flipping quickly skips the effect
    assert viewer.current_page == 3
    wait(50)
    viewer.go_to_page(4)
    assert wait_until(lambda: not motion.running(viewer.viewport()), 2)


def test_continuous_scrolling(viewer):
    viewer.set_view_mode("continuous")
    wheel(viewer, -120)
    wheel(viewer, -120)
    assert wait_until(lambda: not viewer._scroll_glide.active)
    assert viewer.verticalScrollBar().value() == 120
    viewer.go_to_next_page()
    viewer.go_to_next_page()  # counts from where the first one is heading
    assert wait_until(lambda: not viewer._scroll_glide.active)
    assert viewer.current_page == 2


def test_board_flies_to_the_exact_place(window):
    view = window.new_board().view
    wait(50)
    view.fly_to(QPointF(2000, -900), 0.4)
    assert wait_until(lambda: not view._glide.active)
    center = view.visible_rect().center()
    assert view.zoom == pytest.approx(0.4)
    assert abs(center.x() - 2000) < 4 and abs(center.y() + 900) < 4
    wheel(view, -120)
    wheel(view, -120)
    assert wait_until(lambda: not view._glide.active)
    assert view.visible_rect().center().y() - center.y() == pytest.approx(120 / 0.4, abs=6)


def test_card_becomes_editor_and_back(window, make_pdf):
    board = window.new_board()
    board.add_paths([make_pdf()])
    wait(200)
    card = board.items()[0]
    board.open_editor(card)
    assert motion.running(board._stack)
    editor = board.hosted_editor
    # The picture at the end has to fit what is really there, or it would jump
    assert board._editor_place(editor).topLeft() == QPointF(
        editor.viewport().mapTo(board._stack, QPoint(0, 0))) + editor.page_place().topLeft()
    assert wait_until(lambda: not motion.running(board._stack), 2)
    board.show_board()
    assert board.hosted_editor is None and motion.running(board._stack)
    assert wait_until(lambda: not motion.running(board._stack), 2)
    board.open_editor(card)
    board.show_board()  # changing one's mind in the middle
    assert board.hosted_editor is None


def test_tab_change_fades_and_closing_is_safe(window, make_pdf, tmp_path):
    (tmp_path / "a.txt").write_text("text")
    window.open_path(make_pdf())
    window.open_path(tmp_path / "a.txt")
    assert motion.running(window.current_widget())
    window._on_close_all()  # with a transition still on screen
    wait(200)
    assert window._tabs.widgets() == []


def test_morph_and_fade_ignore_impossible_requests(app):
    widget = QWidget()
    motion.fade(widget, QPixmap())
    nothing = motion.Picture(QPixmap(5, 5), QRectF(), QRectF())
    motion.morph(widget, nothing, nothing, True, QColor("black"))
    assert not motion.running(widget)
