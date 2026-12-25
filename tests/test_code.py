import os

import pytest
from conftest import wait
from PyQt6.QtCore import Qt
from PyQt6.QtGui import QTextCursor
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QMessageBox

from ui.code_widget import CodeEdit


@pytest.fixture
def edit(app):
    widget = CodeEdit("python", ".py")
    widget.resize(600, 400)
    return widget


def select_lines(edit, first, last):
    cursor = QTextCursor(edit.document().findBlockByNumber(first))
    block = edit.document().findBlockByNumber(last)
    cursor.setPosition(block.position() + len(block.text()), QTextCursor.MoveMode.KeepAnchor)
    edit.setTextCursor(cursor)


def color_at(edit, line, column):
    layout = edit.document().findBlockByNumber(line).layout()
    for span in layout.formats():
        if span.start <= column < span.start + span.length:
            return span.format.foreground().color().name()
    return None


def test_python_typing(edit):
    QTest.keyClicks(edit, "def f(a")
    QTest.keyClicks(edit, "):")  # the automatic bracket is typed over
    QTest.keyClick(edit, Qt.Key.Key_Return)
    QTest.keyClicks(edit, "return a")
    QTest.keyClick(edit, Qt.Key.Key_Return)
    QTest.keyClicks(edit, "x")
    assert edit.toPlainText() == "def f(a):\n    return a\nx"


def test_c_braces():
    edit = CodeEdit("c", ".c")
    QTest.keyClicks(edit, "int main(void) {")
    QTest.keyClick(edit, Qt.Key.Key_Return)
    QTest.keyClicks(edit, "return 0;")
    assert edit.toPlainText() == "int main(void) {\n    return 0;\n}"


def test_backspace_removes_a_whole_level_and_bracket_pairs(edit):
    edit.setPlainText("        x")
    cursor = edit.textCursor()
    cursor.setPosition(8)
    edit.setTextCursor(cursor)
    QTest.keyClick(edit, Qt.Key.Key_Backspace)
    assert edit.toPlainText() == "    x"
    edit.clear()
    QTest.keyClicks(edit, "(")
    QTest.keyClick(edit, Qt.Key.Key_Backspace)
    assert edit.toPlainText() == ""


def test_apostrophe_inside_a_word_is_not_doubled(edit):
    QTest.keyClicks(edit, "don't")
    assert edit.toPlainText() == "don't"


def test_comment_indent_and_line_commands(edit):
    edit.setPlainText("a\n  b\n\nc")
    select_lines(edit, 0, 3)
    edit.toggle_comment()
    assert edit.toPlainText() == "# a\n#   b\n\n# c"
    edit.toggle_comment()
    assert edit.toPlainText() == "a\n  b\n\nc"
    edit.shift_lines(1)
    assert edit.toPlainText() == "    a\n      b\n\n    c"
    edit.shift_lines(-1)
    assert edit.toPlainText() == "a\n  b\n\nc"
    select_lines(edit, 0, 0)
    edit.move_lines(1)
    assert edit.toPlainText() == "  b\na\n\nc"
    edit.move_lines(-1)
    assert edit.toPlainText() == "a\n  b\n\nc"
    edit.duplicate_lines()
    assert edit.toPlainText().startswith("a\na\n")
    edit.delete_lines()
    assert edit.toPlainText() == "a\n  b\n\nc"
    select_lines(edit, 3, 3)
    edit.delete_lines()
    assert "c" not in edit.toPlainText()


def test_highlighting_of_multiline_strings_and_comments(edit):
    edit.setPlainText('x = """one\ndef two\n""" + str(5)  # note\nreturn')
    colors = {name: value[0] for name, value in edit.colors.items() if isinstance(value, tuple)}
    assert color_at(edit, 1, 1) == colors["string"]
    assert color_at(edit, 2, 6) == colors["builtin"]
    assert color_at(edit, 2, 16) == colors["comment"]
    assert color_at(edit, 3, 0) == colors["keyword"]
    c = CodeEdit("c", ".c")
    c.setPlainText('/* one\nint two */ int x = 0x1F; // end\nchar *s = "/* no */"; int y;')
    assert color_at(c, 1, 0) == colors["comment"]
    assert color_at(c, 1, 11) == colors["type"]
    assert color_at(c, 1, 21) == colors["number"]
    assert color_at(c, 2, 24) == colors["type"]


def test_bracket_matching(edit):
    edit.setPlainText("f(a[1], (2))")
    cursor = edit.textCursor()
    cursor.setPosition(1)
    edit.setTextCursor(cursor)
    assert edit._matching_brackets() == [1, 11]


def test_completion(edit):
    edit.show()
    edit.setPlainText("calculate_total = 1\n")
    edit.moveCursor(QTextCursor.MoveOperation.End)
    QTest.keyClicks(edit, "calc")
    assert edit._completer.currentCompletion() == "calculate_total"
    edit._insert_completion("calculate_total")
    assert edit.toPlainText().endswith("\ncalculate_total")
    edit.hide()


@pytest.mark.parametrize("data", [
    "a = 'zażółć'\r\nb\r\n".encode(), b"\xef\xbb\xbfbom\n", "caf\xe9\n".encode("cp1252"), b"no newline at end",
])
def test_saving_keeps_encoding_and_line_ends(window, tmp_path, data):
    path = tmp_path / "file.py"
    path.write_bytes(data)
    window.open_path(path)
    editor = window.active_editor()
    editor.edit.document().setModified(True)
    assert editor.save()
    assert path.read_bytes() == data


def test_indentation_style_is_detected(window, tmp_path):
    (tmp_path / "two.py").write_text("if a:\n  b\n  c\n")
    (tmp_path / "tab.c").write_text("int main()\n{\n\treturn 0;\n}\n")
    window.open_path(tmp_path / "two.py")
    assert (window.active_editor().edit.indent_width, window.active_editor().edit.use_tabs) == (2, False)
    window.open_path(tmp_path / "tab.c")
    assert window.active_editor().edit.use_tabs


def test_reload_when_changed_by_another_program(window, tmp_path, monkeypatch):
    path = tmp_path / "file.txt"
    path.write_text("old")
    window.open_path(path)
    wait()
    path.write_text("new")
    os.utime(path, (1, 1))
    monkeypatch.setattr(QMessageBox, "question", staticmethod(lambda *a, **k: QMessageBox.StandardButton.Yes))
    editor = window.active_editor()
    editor.check_external_change()
    assert editor.edit.toPlainText() == "new" and not editor.has_unsaved_changes()


def test_find_and_replace(window, tmp_path):
    path = tmp_path / "file.txt"
    path.write_text("One one ONE")
    window.open_path(path)
    editor = window.active_editor()
    assert editor.find("one") and editor.edit.textCursor().selectionStart() == 0
    assert editor.find("one") and editor.edit.textCursor().selectionStart() == 4
    assert editor.replace_all("one", "two", match_case=True) == 1
    assert editor.edit.toPlainText() == "One two ONE"
    window._on_replace()
    window._replace_dialog._find.setText("ONE")
    window._replace_dialog._replace.setText("1")
    window._replace_dialog._replace_all()
    assert editor.edit.toPlainText() == "1 two 1"
    window._replace_dialog.close()


def test_large_file_stays_responsive(window, tmp_path):
    import time

    path = tmp_path / "big.py"
    path.write_text("def function(argument):\n    return argument + 1\n\n" * 7000)
    start = time.monotonic()
    window.open_path(path)
    edit = window.active_editor().edit
    opened = time.monotonic() - start
    edit.moveCursor(QTextCursor.MoveOperation.End)
    start = time.monotonic()
    QTest.keyClicks(edit, "function_name_x")
    typed = time.monotonic() - start
    assert opened < 6 and typed / 15 < 0.15, (opened, typed)


def test_colors_follow_the_theme(window, tmp_path):
    from ui.code_widget import DARK, LIGHT

    path = tmp_path / "a.py"
    path.write_text("return 1\n")
    window.open_path(path)
    first = window.active_editor().edit
    window._set_theme("Dark")
    window.new_code(".py")
    second = window.active_editor().edit
    wait()
    for edit in (first, second):
        assert edit.colors is DARK
        picture = edit.grab().toImage()
        assert picture.pixelColor(picture.width() - 30, picture.height() - 10).lightness() < 60
    assert color_at(first, 0, 0) == DARK["keyword"][0]
    window._set_theme("System")
    wait()
    assert first.colors is LIGHT and color_at(first, 0, 0) == LIGHT["keyword"][0]
