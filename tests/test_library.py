from pathlib import Path

import pytest
from conftest import wait, wait_until
from PyQt6.QtCore import Qt
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QInputDialog, QMessageBox

from services.library_service import remap_path, top_level, unique_path, valid_name


@pytest.fixture
def library(services):
    return services["library"]


@pytest.fixture
def panel(window):
    return window._library_panel


def find(panel, name):
    return next(item for item in panel._all_items() if item.text(0) == name)


def names(item):
    return [item.child(i).text(0) for i in range(item.childCount())]


def test_path_helpers(tmp_path):
    assert remap_path("/a/b/c.pdf", {"/a/b": "/x"}) == Path("/x/c.pdf")
    assert remap_path("/a/bc/c.pdf", {"/a/b": "/x"}) is None
    assert top_level([Path("/a"), Path("/a/b"), Path("/c/d")]) == [Path("/a"), Path("/c/d")]
    (tmp_path / "x.pdf").touch()
    assert unique_path(tmp_path / "x.pdf").name == "x (2).pdf"
    assert valid_name("Week 1") and not valid_name("a/b") and not valid_name("  ") and not valid_name("..")


def test_folder_operations(library, make_pdf):
    math = library.create_folder(library.root, "Math")
    week = library.create_folder(math, "Week 1")
    pdf = make_pdf()
    library.copy([pdf], week)
    assert pdf.exists() and (week / pdf.name).exists()
    physics = library.create_folder(library.root, "Physics")
    assert library.move([week], physics) == []
    assert (physics / "Week 1" / pdf.name).exists() and not week.exists()
    assert library.move([physics], physics / "Week 1") != []  # not into itself
    assert physics.exists()
    renamed = library.rename(physics, "Physik")
    assert renamed.is_dir()
    library.create_folder(library.root, "Taken")
    with pytest.raises(FileExistsError):
        library.rename(renamed, "Taken")


def test_same_names_never_overwrite(library, make_pdf, tmp_path):
    first = make_pdf(pages=1)
    second = make_pdf(pages=2, folder=tmp_path / "other")
    library.copy([first], library.root)
    library.move([second], library.root)
    assert (library.root / "lecture.pdf").exists() and (library.root / "lecture (2).pdf").exists()


def test_favorites_tags_and_recent_follow_a_renamed_folder(library, make_pdf):
    folder = library.create_folder(library.root, "Old")
    pdf = make_pdf(folder=folder)
    library.set_favorite([pdf], True)
    library.set_tag([pdf], "exam", True)
    library.mark_opened(pdf)
    new = library.rename(folder, "New") / pdf.name
    assert library.favorites() == [new] and library.tagged("exam") == [new] and library.recent() == [new]
    assert library.tags_of(new) == ["exam"]
    library.set_tag([new], "exam", False)
    assert library.tagged("exam") == []
    library.create_tag("other")
    assert not library.rename_tag("exam", "other") and library.rename_tag("exam", "test")
    library.delete_tag("test")
    assert library.tags() == ["other"]
    library.forget_recent([new])
    assert library.recent() == []


def test_linked_folder_is_shown_not_copied(library, tmp_path, make_pdf):
    folder = tmp_path / "linked"
    pdf = make_pdf(folder=folder / "deep")
    (folder / "node_modules").mkdir()
    (folder / "node_modules" / "x.py").touch()
    assert library.link_folder(folder) and not library.link_folder(folder)
    assert library.all_files() == [pdf]
    library.unlink_folder(folder)
    assert library.all_files() == [] and pdf.exists()


def test_panel_shows_nested_folders_and_refreshes_itself(panel, library, make_pdf, tmp_path):
    math = library.create_folder(library.root, "Math")
    library.create_folder(math, "Week 1")
    make_pdf(folder=math)
    wait(100)
    item = find(panel, "Math")
    item.setExpanded(True)
    assert names(find(panel, "Math")) == ["Week 1", "lecture.pdf"]
    make_pdf("added outside.pdf", folder=math)
    assert wait_until(lambda: "added outside.pdf" in names(find(panel, "Math")))


def test_panel_search(panel, library, make_pdf):
    make_pdf("Linear Algebra.pdf", folder=library.root)
    tagged = make_pdf("Physics.pdf", folder=library.root)
    library.set_tag([tagged], "exam", True)
    panel._search_edit.setText("alg lin")
    assert wait_until(lambda: panel._filtering)
    assert names(panel._tree.topLevelItem(0)) == ["Linear Algebra.pdf"]
    panel._search_edit.setText("#exam")
    assert wait_until(lambda: names(panel._tree.topLevelItem(0)) == ["Physics.pdf"])
    panel._search_edit.clear()
    assert wait_until(lambda: panel._tree.topLevelItemCount() == 5)


def test_selecting_a_folder_selects_everything_in_it(window, panel, library, make_pdf):
    math = library.create_folder(library.root, "Math")
    for name in ("a.pdf", "b.pdf"):
        make_pdf(name, folder=math)
    make_pdf("c.pdf", folder=math / "deep")
    library.changed.emit()
    wait(100)
    find(panel, "Math").setSelected(True)
    assert panel.selected_paths() == [math]
    QTest.keyClick(panel._tree, Qt.Key.Key_Return)
    wait(200)
    assert sorted(tab.title() for tab in window._tabs.widgets()) == ["a.pdf", "b.pdf", "c.pdf"]
    panel.board_requested.emit([str(math)], True)
    wait(200)
    assert len(window.current_board().items()) == 3


def test_drop_cut_paste_delete(panel, library, make_pdf, monkeypatch):
    math = library.create_folder(library.root, "Math")
    outside = make_pdf()
    panel._on_dropped([outside], {"type": "folder", "path": str(math)}, True)
    assert outside.exists() and (math / "lecture.pdf").exists()
    panel._copy_paths([math / "lecture.pdf"], cut=True)
    panel._paste_into(library.root)
    assert (library.root / "lecture.pdf").exists() and not (math / "lecture.pdf").exists()
    panel._on_dropped([library.root / "lecture.pdf"], {"type": "favorites", "path": ""}, False)
    assert library.favorites() == [library.root / "lecture.pdf"]
    monkeypatch.setattr(QMessageBox, "question", staticmethod(lambda *a, **k: QMessageBox.StandardButton.Yes))
    panel.delete([math, library.root / "lecture.pdf"])
    assert not math.exists() and library.favorites() == []


def test_deleting_closes_the_tab(window, library, make_pdf):
    pdf = make_pdf(folder=library.root)
    window.open_path(pdf)
    library.trash([pdf], permanently=True)
    wait()
    assert window._tabs.widgets() == []


def test_rename_keeps_the_suffix(panel, library, make_pdf, monkeypatch):
    pdf = make_pdf(folder=library.root)
    monkeypatch.setattr(QInputDialog, "getText", staticmethod(lambda *a, **k: ("new name", True)))
    panel.rename(pdf)
    assert (library.root / "new name.pdf").exists()


def test_search_in_files(window, library, make_pdf):
    from core.ink import InkItem

    pdf = make_pdf(folder=library.root)
    (library.root / "main.c").write_text("int gamma_value;\n\nint other;\n")
    window.open_path(pdf)
    window.get_current_viewer().session.add(
        2, InkItem("note", [(0, 0), (100, 50)], text="my gamma note", fill="#ffffffff")
    )
    window.get_current_viewer().session.save()
    window.search_files("gamma")
    dialog = window._search_dialog
    assert wait_until(lambda: "matches in 2 files" in dialog._status.text())
    assert dialog._matches == 5  # one line of code, a note, and the text of three pages
    window._open_search_result(str(library.root / "main.c"), 0, "gamma")
    assert window.active_editor().edit.textCursor().selectedText() == "gamma"
    dialog.close()
