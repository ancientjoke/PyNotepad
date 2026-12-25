"""Opens every context menu and runs the export and print paths without showing anything."""

import pytest
from conftest import drag, wait
from PyQt6.QtCore import QMimeData, QPoint, QPointF, Qt, QUrl
from PyQt6.QtGui import QContextMenuEvent, QDropEvent
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QFileDialog, QMenu, QMessageBox

from core.ink import InkItem
from core.mupdf import fitz


@pytest.fixture
def menus(monkeypatch):
    """Captures menus instead of showing them: a list of {text: action}."""
    captured = []

    def collect(menu):
        entries = {}
        for action in menu.actions():
            if action.menu() is not None:
                action.menu().aboutToShow.emit()
                entries.update({f"{action.text()}/{k}": v for k, v in collect(action.menu()).items()})
            elif action.text():
                entries[action.text()] = action
        return entries

    def fake_exec(menu, *_args):
        captured.append(collect(menu))
        captured[-1]["_menu"] = menu  # keep it alive

    monkeypatch.setattr(QMenu, "exec", fake_exec)
    return captured


@pytest.fixture
def viewer(window, make_pdf):
    window.open_path(make_pdf())
    wait(120)
    return window.get_current_viewer()


def right_click(widget, target, pos):
    point = QPoint(*map(int, pos))
    target.contextMenuEvent(QContextMenuEvent(QContextMenuEvent.Reason.Mouse, point, widget.mapToGlobal(point)))


def at(viewer, x, y):
    point = viewer._transform(viewer.current_page).map(QPointF(x, y))
    return point.x(), point.y()


def test_viewer_menus(viewer, menus):
    viewer.session.add(0, InkItem("note", [(300, 300), (420, 380)], fill="#fffff2a8", text="hello"))
    viewer._tools.set_tool("select")
    right_click(viewer.viewport(), viewer, at(viewer, 350, 340))
    menus[-1]["Collapse to Icon"].trigger()
    assert viewer.session.items(0)[0].collapsed
    viewer.grab()
    right_click(viewer.viewport(), viewer, at(viewer, 310, 310))
    menus[-1]["Expand Note"].trigger()
    menus[-1]["Send to Back"].trigger()
    menus[-1]["Copy Text"].trigger()
    menus[-1]["Delete"].trigger()
    assert viewer.session.items(0) == []
    right_click(viewer.viewport(), viewer, at(viewer, 100, 600))
    assert "Insert Page After This/Grid" in menus[-1]
    menus[-1]["Add Note Here"].trigger()
    assert viewer._editor is not None
    viewer._editor.finish()
    drag(viewer.viewport(), at(viewer, 74, 196), at(viewer, 200, 196))
    right_click(viewer.viewport(), viewer, at(viewer, 100, 196))
    menus[-1]["Underline"].trigger()
    assert viewer.session.items(0)[0].style == "underline"
    QTest.mouseDClick(viewer.viewport(), Qt.MouseButton.LeftButton, pos=QPoint(*map(int, at(viewer, 90, 216))))
    viewer.note_from_selection()
    viewer._editor.setPlainText("about this word")
    viewer._editor.finish()
    assert [item.kind for item in viewer.session.items(0)] == ["markup", "markup", "note"]


@pytest.mark.parametrize("chosen,suffix", [
    ("PDF with annotations (*.pdf)", ".pdf"), ("Current page as image (*.png)", ".png"),
    ("All pages as images (*.png)", ".png"), ("Notes and highlights (*.md)", ".md"), ("Text (*.txt)", ".txt"),
])
def test_viewer_export(viewer, tmp_path, monkeypatch, chosen, suffix):
    viewer.session.add(0, InkItem("note", [(300, 300), (420, 380)], fill="#fffff2a8", text="hello"))
    target = tmp_path / "out"
    monkeypatch.setattr(QFileDialog, "getSaveFileName", staticmethod(lambda *a, **k: (str(target), chosen)))
    viewer.export()
    if chosen.startswith("All"):
        assert len(list(tmp_path.glob("out-*.png"))) == 3
        return
    result = target.with_suffix(suffix)
    assert result.stat().st_size > 0
    if suffix in (".md", ".txt"):
        assert ("hello" if suffix == ".md" else "Alpha") in result.read_text()
    elif suffix == ".pdf":
        with fitz.open(str(result)) as document:
            assert "hello" in document[0].get_text()


def test_export_never_overwrites_the_original(viewer, monkeypatch):
    path = viewer.file_path
    before = path.read_bytes()
    monkeypatch.setattr(QFileDialog, "getSaveFileName", staticmethod(lambda *a, **k: (str(path), "PDF (*.pdf)")))
    monkeypatch.setattr(QMessageBox, "warning", staticmethod(lambda *a, **k: None))
    assert not viewer.save_as()
    assert path.read_bytes() == before


def test_printing(viewer, tmp_path, monkeypatch):
    from PyQt6.QtPrintSupport import QPrintDialog, QPrinter

    target = tmp_path / "printed.pdf"

    def accept(dialog):
        dialog.printer().setOutputFormat(QPrinter.OutputFormat.PdfFormat)
        dialog.printer().setOutputFileName(str(target))
        return QPrintDialog.DialogCode.Accepted

    monkeypatch.setattr(QPrintDialog, "exec", accept)
    viewer.print_document()
    assert len(fitz.open(str(target))) == 3


def test_board_menus(window, make_pdf, menus):
    board = window.new_board()
    board.add_paths([make_pdf(), make_pdf("b.pdf")])
    wait(150)
    card = board.items()[0]
    board._scene.clearSelection()
    board.fit_page()
    point = board.view.mapFromScene(card.rect().center())
    right_click(board.view.viewport(), board.view, (point.x(), point.y()))
    assert card.isSelected()
    menus[-1]["Spread All Pages"].trigger()
    assert len(board.items()) == 5
    board.undo()
    board.select_all()
    board.show_menu(card, QPointF(0, 0), QPoint(0, 0))
    for name in ("Align Left", "Align Top", "Arrange in Grid", "Bring to Front", "Duplicate", "Delete"):
        menus[-1][name].trigger()
    board.show_menu(None, QPointF(5000, 5000), QPoint(0, 0))
    menus[-1]["Add Text"].trigger()
    assert board.editing_card is not None
    board.finish_text()
    board._scene.clearSelection()
    card = next(item for item in board.items() if item.kind == "pdf")
    card.setSelected(True)
    board.show_menu(card, QPointF(0, 0), QPoint(0, 0))
    menus[-1]["Open in Own Tab"].trigger()
    assert window.get_current_viewer() is not None


def test_library_menus(window, make_pdf, menus, monkeypatch):
    library, panel = window._library, window._library_panel
    folder = library.create_folder(library.root, "Math")
    first, second = make_pdf("a.pdf", folder=folder), make_pdf("b.pdf", folder=folder)
    library.create_tag("exam")
    panel._expanded.add(("folder", str(folder)))
    wait(120)

    def open_menu(name):
        item = next(i for i in panel._all_items() if i.text(0) == name)
        if not item.isSelected():
            panel._tree.clearSelection()
            item.setSelected(True)
        panel._on_tree_menu(panel._tree.visualItemRect(item).center())
        return menus[-1]

    for name in ("Collections", "Folders", "Tags", "exam", "All Documents"):
        open_menu(name)
    menu = open_menu("Math")
    menu["Tags/exam"].trigger()
    assert library.tagged("exam") == [first, second]
    menu["Add to Favorites"].trigger()
    menu["Duplicate"].trigger()
    assert (library.root / "Math (2)" / "a.pdf").exists()
    wait(120)
    panel._tree.clearSelection()
    for item in panel._all_items():
        if item.data(0, Qt.ItemDataRole.UserRole).get("path") in (str(first), str(second)):
            item.setSelected(True)
    names = [i.text(0) for i in panel._tree.selectedItems()]
    assert names.count("a.pdf") >= 1 and names.count("b.pdf") >= 1
    monkeypatch.setattr(panel, "_ask_name", lambda *a, **k: "both")
    menu = open_menu("a.pdf")
    menu["Merge 2 PDFs..."].trigger()
    assert len(fitz.open(str(folder / "both.pdf"))) == 6
    menu["Move to/Math (2)"].trigger()
    assert (library.root / "Math (2)" / "a (2).pdf").exists()
    window.open_path(folder / "both.pdf")
    wait()
    panel._recent.item(0).setSelected(True)
    panel._on_recent_menu(QPoint(5, 5))
    menus[-1]["Remove from Recent"].trigger()
    assert panel._recent.count() == 0
    window._show_tab_menu(window.current_widget(), QPoint(0, 0))
    menus[-1]["Select in Library"].trigger()
    assert [path.name for path in panel.selected_paths()] == ["both.pdf"]


def test_add_and_layout_menus(window, menus):
    panel = window._library_panel
    menu = QMenu()
    panel._fill_add_menu(menu)
    assert any("Link Folder" in action.text() for action in menu.actions())
    window._fill_layout_menu()
    window._fill_recent_menu()
    assert window.createPopupMenu().actions()


def test_dragging_files_in_the_tree(window, make_pdf):
    library, panel = window._library, window._library_panel
    folder = library.create_folder(library.root, "Target")
    pdf = make_pdf(folder=library.root)
    wait(120)
    tree = panel._tree
    items = {item.text(0): item for item in panel._all_items()}
    mime = tree.mimeData([items["lecture.pdf"]])
    assert mime.urls() == [QUrl.fromLocalFile(str(pdf))]
    outside = QMimeData()
    outside.setUrls([QUrl.fromLocalFile(str(make_pdf("outside.pdf")))])
    position = QPointF(tree.visualItemRect(items["Target"]).center())
    tree.dropEvent(QDropEvent(
        position, Qt.DropAction.CopyAction, outside, Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier
    ))
    wait(120)
    assert (folder / "outside.pdf").exists()
    panel._on_dropped([pdf], {"type": "folder", "path": str(folder)}, False)
    assert (folder / "lecture.pdf").exists() and not pdf.exists()
