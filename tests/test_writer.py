import json

import pytest
from conftest import wait, wait_until
from PyQt6.QtCore import Qt
from PyQt6.QtGui import QColor, QImage, QTextBlockFormat, QTextCursor
from PyQt6.QtTest import QTest


@pytest.fixture
def writer(window):
    window.new_document()  # this used to crash the whole program
    wait()
    return window.get_current_writer()


def reopen(window, path):
    for tab in window._tabs.widgets():
        if tab.file_path == path:
            window.close_tab(tab)
    window.open_path(path)
    return window.get_current_writer()


def save_to(writer, path):
    writer._file_path = path
    assert writer.save()


def test_formatting_survives_saving(window, writer, tmp_path):
    edit = writer.editor
    QTest.keyClicks(edit, "# Title")
    QTest.keyClick(edit, Qt.Key.Key_Return)
    window._format("toggle_bold", None)
    QTest.keyClicks(edit, "bold")
    window._format("toggle_bold", None)
    QTest.keyClick(edit, Qt.Key.Key_Return)
    QTest.keyClicks(edit, "[] task")
    image = QImage(80, 50, QImage.Format.Format_RGB32)
    image.fill(QColor("red"))
    writer.format_target().insert_picture(image)
    save_to(writer, tmp_path / "doc.npp")
    again = reopen(window, tmp_path / "doc.npp")
    document = again.editor.document()
    assert again.editor.toPlainText().startswith("Title\nbold\ntask")
    assert document.begin().blockFormat().headingLevel() == 1
    assert document.findBlockByNumber(1).begin().fragment().charFormat().fontWeight() > 500
    assert document.findBlockByNumber(2).blockFormat().marker() == QTextBlockFormat.MarkerType.Unchecked
    picture = again.editor.grab().toImage()
    colors = {picture.pixelColor(x, y).name() for x in range(60, 400, 6) for y in range(60, 320, 6)}
    assert "#ff0000" in colors  # pictures used to vanish after saving


def test_enter_leaves_an_empty_list_item(writer):
    edit = writer.editor
    QTest.keyClicks(edit, "- one")
    QTest.keyClick(edit, Qt.Key.Key_Return)
    assert edit.textCursor().currentList() is not None
    QTest.keyClick(edit, Qt.Key.Key_Return)
    assert edit.textCursor().currentList() is None
    QTest.keyClicks(edit, "text")
    assert edit.toPlainText() == "one\ntext"


def test_list_levels(writer):
    edit = writer.editor
    QTest.keyClicks(edit, "- one")
    QTest.keyClick(edit, Qt.Key.Key_Return)
    QTest.keyClick(edit, Qt.Key.Key_Tab)
    assert edit.textCursor().currentList().format().indent() == 2
    QTest.keyClick(edit, Qt.Key.Key_Backtab)
    assert edit.textCursor().currentList().format().indent() == 1


@pytest.mark.parametrize("suffix", [".md", ".html", ".txt"])
def test_other_formats(window, writer, tmp_path, suffix):
    writer.editor.insertPlainText("Zwykły tekst")  # QTest cannot type non-Latin letters
    path = tmp_path / f"doc{suffix}"
    save_to(writer, path)
    assert "Zwykły tekst" in path.read_text(encoding="utf-8")


def test_autosave_writes_the_file(window, writer, tmp_path):
    save_to(writer, tmp_path / "auto.npp")
    QTest.keyClicks(writer.editor, "saved by itself")
    assert writer.has_unsaved_changes()
    assert wait_until(lambda: not writer.has_unsaved_changes(), 5)
    assert "saved by itself" in json.loads((tmp_path / "auto.npp").read_text())["content"]


def test_markdown_is_not_rewritten_without_being_asked(window, tmp_path):
    path = tmp_path / "readme.md"
    path.write_text("Title\n=====\n\n* item\n")
    window.open_path(path)
    writer = window.get_current_writer()
    QTest.keyClicks(writer.editor, "x")
    writer._autosave()
    assert path.read_text().startswith("Title\n=====") and writer.has_unsaved_changes()
    page = tmp_path / "page.html"
    page.write_text("<script>keep()</script>")
    window.open_path(page)
    assert window.active_editor().edit.toPlainText() == "<script>keep()</script>"


def test_unsaved_text_comes_back_after_a_crash(window, writer, services):
    QTest.keyClicks(writer.editor, "important")
    folder = services["drafts_dir"]
    assert wait_until(lambda: list(folder.glob("*.json")) if folder.exists() else False, 5)
    window._restore_drafts()  # what the next start does
    restored = window.get_current_writer()
    assert restored is not writer and "important" in restored.editor.toPlainText()
    restored.discard_draft()
    assert not list(folder.glob("*.json"))


def test_page_grows_and_replace_all_is_one_step(writer):
    edit = writer.editor
    edit.setPlainText("word\n" * 200)
    assert edit.height() > 1056
    assert writer.replace_all("word", "thing") == 200
    writer.undo()
    assert edit.toPlainText().count("word") == 200


def test_text_is_dark_on_white_paper_in_dark_mode(window, writer):
    from ui.theme import is_dark

    window._set_theme("Dark")
    wait()
    QTest.keyClicks(writer.editor, "MMMMMMMM")
    picture = writer.editor.grab().toImage()
    ratio = picture.devicePixelRatio()
    dark = sum(
        picture.pixelColor(x, y).lightness() < 90
        for x in range(int(70 * ratio), int(200 * ratio)) for y in range(int(70 * ratio), int(100 * ratio))
    )
    was_dark = is_dark()
    window._set_theme("System")
    assert was_dark and not is_dark() and dark > 50


def test_export_to_pdf(writer, tmp_path):
    from core.mupdf import fitz

    QTest.keyClicks(writer.editor, "exported words")
    assert writer.export_to(tmp_path / "out.pdf")
    with fitz.open(str(tmp_path / "out.pdf")) as document:
        assert "exported words" in document[0].get_text()


def test_code_block_link_and_date(writer):
    commands = writer.format_target()
    commands.insert_code_block()
    commands.insert_date()
    cursor = writer.editor.textCursor()
    cursor.movePosition(QTextCursor.MoveOperation.End)
    writer.editor.setTextCursor(cursor)
    commands.insert_link("https://example.com", "link")
    assert 'href="https://example.com"' in writer.editor.toHtml()


def test_every_equation_template_renders():
    pytest.importorskip("matplotlib")
    from ui.dialogs.equation_dialog import EquationDialog
    from ui.latex import render_latex

    for name, latex in EquationDialog.TEMPLATES.items():
        assert render_latex(latex).width() > 3, name
    with pytest.raises(ValueError):
        render_latex(r"\frac{a")
