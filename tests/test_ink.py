import pytest
from PyQt6.QtCore import QPointF, QRectF, QSizeF

from core.ink import InkItem, constrain_end, erase_items, ink_to_pdf, simplify_points
from core.mupdf import fitz

LINE = [(float(x), 50.0) for x in range(0, 201, 5)]


def test_round_trip_keeps_everything():
    items = [
        InkItem("pen", LINE, color="#ff112233", width=3),
        InkItem("rectangle", [(0, 0), (10, 20)], fill="#80ffff00"),
        InkItem("note", [(5, 5), (100, 80)], fill="#fffff2a8", text="Zażółć\ngęślą", font_size=12, style="collapsed"),
        InkItem("markup", rects=[(1, 2, 30, 10)], text="quoted", style="underline"),
    ]
    for item in items:
        copy = InkItem.from_dict(item.to_dict())
        assert copy.to_dict() == item.to_dict()
        assert InkItem.from_dict(item.to_dict(), new_uid=True).uid != item.uid


@pytest.mark.parametrize("kind", ["rectangle", "ellipse"])
def test_unfilled_shapes_are_only_hit_on_the_border(kind):
    shape = InkItem(kind, [(0, 0), (100, 100)], fill="#00000000")
    assert shape.hit(QPointF(50, 0))
    assert not shape.hit(QPointF(50, 50))
    assert shape.replace(fill="#ff00ff00").hit(QPointF(50, 50))
    assert not shape.hit(QPointF(150, 50))


def test_hit_between_distant_points():
    assert InkItem("pen", [(0, 0), (300, 0)]).hit(QPointF(150, 2))


def test_partial_eraser_splits_a_stroke():
    pieces = InkItem("pen", LINE).erased(QPointF(100, 50), 10)
    assert len(pieces) == 2
    assert pieces[0].points[-1][0] < 90 and pieces[1].points[0][0] > 110
    assert pieces[0].uid != pieces[1].uid


def test_eraser_leaves_untouched_items_alone():
    items = [InkItem("pen", LINE), InkItem("line", [(0, 300), (50, 300)])]
    assert erase_items(items, QPointF(100, 200), 5, partial=False) is None
    assert erase_items(items, QPointF(100, 50), 5, partial=False) == [items[1]]


def test_handles_resize_and_cannot_invert():
    box = InkItem("rectangle", [(10, 10), (110, 60)])
    assert box.with_handle("br", QPointF(210, 160)).rect() == QRectF(10, 10, 200, 150)
    small = box.with_handle("br", QPointF(-500, -500)).rect()
    assert small.width() > 0 and small.height() > 0
    line = InkItem("arrow", [(0, 0), (10, 10)])
    assert line.with_handle("end", QPointF(50, 0)).points == [(0, 0), (50, 0)]


def test_resizing_a_stroke_scales_its_points():
    stroke = InkItem("pen", [(0, 0), (50, 10), (100, 0)])
    assert stroke.with_rect(QRectF(0, 0, 200, 20)).points == [(0, 0), (100, 20), (200, 0)]


def test_notes_grow_with_their_text(app):
    note = InkItem("note", [(0, 0), (80, 20)], text="many words " * 20, font_size=12, fill="#ffffffff")
    assert note.fitted().rect().height() > 100


def test_constrained_drawing():
    assert constrain_end("rectangle", QPointF(0, 0), QPointF(30, -10)) == QPointF(30, -30)
    end = constrain_end("line", QPointF(0, 0), QPointF(100, 7))
    assert abs(end.y()) < 1e-6


def test_simplify_keeps_both_ends():
    points = [(0.0, 0.0), (0.1, 0.0), (0.2, 0.0), (5.0, 0.0), (5.1, 0.0)]
    assert simplify_points(points, 1.0) == [(0.0, 0.0), (5.0, 0.0), (5.1, 0.0)]


def test_vector_pdf_has_page_size(app):
    data = ink_to_pdf(QSizeF(600, 800), [InkItem("line", [(0, 0), (600, 800)])])
    document = fitz.open(stream=data, filetype="pdf")
    page = document[0]
    assert (round(page.rect.width), round(page.rect.height)) == (600, 800)
    assert page.get_drawings()
