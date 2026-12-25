import shutil

import pytest
from PyQt6.QtGui import QColor

from core.ink import InkItem
from core.mupdf import fitz
from core.page_image import PageImage
from core.pdf_session import PdfPasswordError, create_notebook, merge_pdfs


def stroke(x=100.0, y=300.0, **changes):
    return InkItem("pen", [(x, y), (x + 100, y)], color="#ffff0000", width=10, **changes)


def red_at(image, x, y):
    color = QColor(image.pixelColor(int(x), int(y)))
    return color.red() > 200 and color.green() < 60 and color.blue() < 60


@pytest.fixture
def manager(services):
    return services["sessions"]


def test_drawings_survive_closing(manager, make_pdf):
    path = make_pdf()
    session = manager.acquire(path)
    session.add(1, stroke())
    manager.release(session)
    session = manager.acquire(path)
    assert [item.points for item in session.items(1)] == [[(100, 300), (200, 300)]]
    assert session.items(0) == []
    manager.release(session)


def test_all_views_share_one_session(manager, make_pdf):
    path = make_pdf()
    first, second = manager.acquire(path), manager.acquire(path)
    assert first is second
    manager.release(first)
    second.add(0, stroke())  # still open for the other view
    manager.release(second)
    assert not manager.is_open(path)


def test_undo_redo_and_live_erase_is_one_step(manager, make_pdf):
    session = manager.acquire(make_pdf())
    for y in (100, 200, 300):
        session.add(0, stroke(y=y))
    session.begin_live(0)
    session.set_live(0, session.items(0)[1:])
    session.set_live(0, session.items(0)[1:])
    session.end_live("Erase")
    assert len(session.items(0)) == 1
    session.undo_stack.undo()
    assert len(session.items(0)) == 3
    session.undo_stack.undo()
    assert len(session.items(0)) == 2
    session.undo_stack.redo()
    session.undo_stack.redo()
    assert len(session.items(0)) == 1
    manager.release(session)


def test_only_changes_are_written(manager, make_pdf, services):
    path = make_pdf()
    session = manager.acquire(path)
    for y in range(100, 140, 10):
        session.add(0, stroke(y=y))
    session.save()
    changed = session.items(0)
    session.edit(0, [changed[0].replace(color="#ff0000ff")] + changed[2:], "Edit")
    session.save()
    stored = services["annotations"].load(session.document_id)[0]
    assert [i.uid for i in stored] == [i.uid for i in session.items(0)]
    assert stored[0].color == "#ff0000ff"
    manager.release(session)


def test_drawings_follow_moves_inside_and_outside_the_app(manager, make_pdf, services, tmp_path):
    library = services["library"]
    path = make_pdf()
    session = manager.acquire(path)
    session.add(0, stroke())
    folder = tmp_path / "other"
    folder.mkdir()
    assert library.move([path], folder) == []
    assert session.path == folder / path.name  # while open
    manager.release(session)

    renamed = folder / "renamed outside.pdf"
    (folder / path.name).rename(renamed)
    session = manager.acquire(renamed)
    assert len(session.items(0)) == 1
    manager.release(session)


def test_copies_are_independent(manager, make_pdf, services, tmp_path):
    path = make_pdf()
    session = manager.acquire(path)
    session.add(0, stroke())
    session.save()
    copies, errors = services["library"].copy([path], path.parent)
    assert errors == []
    copy = manager.acquire(copies[0])
    assert len(copy.items(0)) == 1
    copy.edit(0, [], "Clear")
    assert len(session.items(0)) == 1
    manager.release(copy)
    manager.release(session)

    outside = tmp_path / "copied by hand.pdf"
    shutil.copy(path, outside)
    fresh = manager.acquire(outside)
    assert fresh.items(0) == []  # the original still exists, so this is a new document
    manager.release(fresh)


def test_a_new_file_does_not_inherit_drawings_of_a_deleted_one(manager, make_pdf, services):
    path = make_pdf()
    session = manager.acquire(path)
    session.add(0, stroke())
    manager.release(session)
    services["library"].trash([path], permanently=True)
    make_pdf(pages=5)
    session = manager.acquire(path)
    assert session.items(0) == []
    manager.release(session)


def test_page_insert_and_delete_shift_drawings(manager, make_pdf):
    path = make_pdf(pages=3)
    session = manager.acquire(path)
    session.add(0, stroke(y=100))
    session.add(2, stroke(y=300))
    session.insert_page(1, "grid")
    assert session.page_count == 4
    assert session.annotated_pages() == [0, 3]
    session.delete_page(0)
    assert session.annotated_pages() == [2]
    manager.release(session)
    session = manager.acquire(path)
    assert (session.page_count, session.annotated_pages()) == (3, [2])
    manager.release(session)


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_export_matches_the_screen(manager, make_pdf, tmp_path, rotation):
    session = manager.acquire(make_pdf(rotation=rotation))
    session.add(0, stroke())
    target = tmp_path / "out.pdf"
    session.export_pdf(target)
    on_screen = PageImage(session, 0, 1.0).pixmap().toImage()
    exported = fitz.open(str(target))
    pixels = exported[0].get_pixmap()
    assert red_at(on_screen, 150, 300)
    assert pixels.pixel(150, 300)[0] > 200 and pixels.pixel(150, 300)[1] < 60
    assert pixels.pixel(150, 330) == (255, 255, 255)
    assert len(exported) == 3
    original = fitz.open(str(session.path))
    assert not original[0].get_drawings()  # the source file stays clean
    manager.release(session)


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_clipped_render_equals_full_render(manager, make_pdf, rotation):
    from PyQt6.QtCore import QRectF

    session = manager.acquire(make_pdf())
    session.add(0, stroke())
    clip = QRectF(50, 250, 200, 100)
    image = PageImage(session, 0, 2.0, rotation, clip).pixmap().toImage()
    size = (400, 200) if rotation % 180 == 0 else (200, 400)
    assert (image.width(), image.height()) == size
    assert red_at(image, image.width() / 2, image.height() / 2)
    manager.release(session)


def test_adding_paints_only_the_new_item_and_undo_repaints(manager, make_pdf):
    session = manager.acquire(make_pdf())
    page = PageImage(session, 0, 1.0)
    session.add(0, stroke(y=300))
    assert red_at(page.pixmap().toImage(), 150, 300)
    session.add(0, stroke(y=400))
    image = page.pixmap().toImage()
    assert red_at(image, 150, 300) and red_at(image, 150, 400)
    session.undo_stack.undo()
    image = page.pixmap().toImage()
    assert red_at(image, 150, 300) and not red_at(image, 150, 400)
    assert not red_at(page.pixmap(show_ink=False).toImage(), 150, 300)
    manager.release(session)


def test_text_selection_with_tight_lines_and_columns(manager, tmp_path):
    document = fitz.open()
    page = document.new_page(width=600, height=800)
    page.insert_text((50, 100), "a long first line of text", fontsize=14)
    page.insert_text((50, 109), "short", fontsize=14)  # overlaps the line above
    page.insert_text((400, 100), "column", fontsize=14)
    document.save(str(tmp_path / "tight.pdf"))
    session = manager.acquire(tmp_path / "tight.pdf")

    def char(x, y):
        return session.chars(0)[session.char_near(0, x, y)].text

    assert char(300, 107) == "t"  # far right of the short line, but on its height
    assert char(52, 107) == "s"
    assert char(395, 96) == "c"
    assert char(0, 0) == "a"
    manager.release(session)


def test_password(manager, make_pdf, tmp_path):
    locked = tmp_path / "locked.pdf"
    fitz.open(str(make_pdf())).save(str(locked), encryption=fitz.PDF_ENCRYPT_AES_256, user_pw="abc", owner_pw="abc")
    with pytest.raises(PdfPasswordError):
        manager.acquire(locked)
    with pytest.raises(PdfPasswordError):
        manager.acquire(locked, "wrong")
    session = manager.acquire(locked, "abc")
    session.add(0, stroke())
    session.export_pdf(tmp_path / "out.pdf")
    assert fitz.open(str(tmp_path / "out.pdf")).needs_pass  # protection is kept
    manager.release(session)


def test_notebook_and_merge(tmp_path, make_pdf):
    book = tmp_path / "book.pdf"
    create_notebook(book, pages=4, style="lined")
    merge_pdfs([book, make_pdf(pages=2)], tmp_path / "merged.pdf")
    assert len(fitz.open(str(tmp_path / "merged.pdf"))) == 6


def test_order_is_kept_after_erasing_reordering_and_adding(manager, make_pdf, services):
    path = make_pdf()
    session = manager.acquire(path)
    for y in range(100, 200, 10):
        session.add(0, stroke(y=y))
    session.save()

    def check():
        session.save()
        stored = services["annotations"].load(session.document_id)[0]
        assert [i.uid for i in stored] == [i.uid for i in session.items(0)]

    items = session.items(0)
    session.edit(0, items[:3] + items[5:], "Erase")
    check()
    items = session.items(0)
    session.edit(0, items[:2] + [stroke(y=500), stroke(y=510), stroke(y=520)] + items[2:], "Insert")
    check()
    session.edit(0, list(reversed(session.items(0))), "Reorder")
    check()
    session.add(0, stroke(y=600))
    check()
    session.undo_stack.undo()
    session.undo_stack.undo()
    check()
    manager.release(session)
