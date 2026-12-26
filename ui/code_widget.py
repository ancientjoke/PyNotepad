"""
Code Widget

A small programmer's editor in the style of Notepad++: syntax colors for
Python and C/C++, line numbers, bracket matching, auto-indent, block comments,
line commands, word completion and find/replace.
"""

from __future__ import annotations
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PyQt6.QtCore import QRect, QRegularExpression, QSettings, QSize, QStringListModel, Qt, pyqtSignal
from PyQt6.QtGui import (
    QColor,
    QFont,
    QFontMetricsF,
    QPainter,
    QSyntaxHighlighter,
    QTextCharFormat,
    QTextCursor,
    QTextDocument,
    QTextFormat,
    QTextOption,
)
from PyQt6.QtWidgets import (
    QCompleter,
    QFileDialog,
    QInputDialog,
    QMessageBox,
    QPlainTextEdit,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from core.pdf_session import write_atomic
from ui.editor_base import DraftMixin, EditorBase
from ui.theme import is_dark

LANGUAGES = {
    ".py": "python", ".pyw": "python",
    ".c": "c", ".h": "c", ".cpp": "c", ".hpp": "c", ".cc": "c", ".hh": "c", ".cxx": "c",
}
LANGUAGE_NAMES = {"python": "Python", "c": "C / C++", "": "Plain Text"}
COMMENT_PREFIX = {"python": "#", "c": "//", ".sh": "#", ".ps1": "#", ".yaml": "#", ".yml": "#", ".toml": "#",
                  ".ini": ";", ".sql": "--", ".js": "//", ".bat": "REM", ".tex": "%"}

PYTHON_KEYWORDS = (
    "False None True and as assert async await break case class continue def del elif else except finally for "
    "from global if import in is lambda match nonlocal not or pass raise return try while with yield"
).split()
PYTHON_BUILTINS = (
    "abs all any bool bytes callable chr dict dir divmod enumerate eval exec filter float format frozenset getattr "
    "hasattr hash help hex id input int isinstance issubclass iter len list map max min next object open ord pow "
    "print property range repr reversed round self set setattr slice sorted staticmethod str sum super tuple type "
    "vars zip Exception ValueError TypeError KeyError IndexError RuntimeError OSError"
).split()
C_KEYWORDS = (
    "auto break case catch class const constexpr continue default delete do else enum explicit extern for friend "
    "goto if inline namespace new noexcept nullptr operator private protected public register restrict return "
    "sizeof static struct switch template this throw try typedef typename union using virtual volatile while "
    "true false NULL"
).split()
C_TYPES = (
    "bool char double float int long short signed unsigned void size_t ssize_t ptrdiff_t int8_t int16_t int32_t "
    "int64_t uint8_t uint16_t uint32_t uint64_t FILE string vector map set wchar_t"
).split()

# Notepad++ default colors, and a matching set for dark palettes
LIGHT = {
    "keyword": ("#0000ff", True), "builtin": ("#880088", False), "type": ("#8000ff", False),
    "string": ("#808080", False), "comment": ("#008000", False), "number": ("#ff8000", False),
    "definition": ("#ff00ff", True), "decorator": ("#ff8000", False), "preprocessor": ("#804000", False),
    "background": "#ffffff", "text": "#000000", "line": "#e8e8ff", "margin": "#e4e4e4", "margin_text": "#808080",
    "bracket": "#ffcccc", "word": "#d8f0d0", "match": "#ffe680",
}
DARK = {
    "keyword": ("#569cd6", True), "builtin": ("#dcdcaa", False), "type": ("#4ec9b0", False),
    "string": ("#ce9178", False), "comment": ("#6a9955", False), "number": ("#b5cea8", False),
    "definition": ("#dcdcaa", True), "decorator": ("#c586c0", False), "preprocessor": ("#c586c0", False),
    "background": "#1e1e1e", "text": "#d4d4d4", "line": "#2a2d2e", "margin": "#252526", "margin_text": "#858585",
    "bracket": "#5a3a3a", "word": "#33452f", "match": "#6b5a1f",
}

OUTLINE = {
    "python": re.compile(r"(?P<indent>\s*)(?:async\s+)?(?P<kind>def|class)\s+(?P<name>\w+)"),
    # Definitions start in the first column and do not end with a semicolon
    "c": re.compile(
        r"(?:(?P<type>(?:typedef\s+)?(?:struct|enum|union|class)\s+\w+)[^;()]*$)"
        r"|(?:[A-Za-z_][\w\s*&:<>,]*?[\s*&:](?P<name>~?\w+)\s*\([^;]*$)"
    ),
}

STATE_NONE, STATE_SINGLE, STATE_DOUBLE, STATE_COMMENT = 0, 1, 2, 3
_NUMBER = r"(?P<number>\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?)[uUlLfFjJ]*\b)"
PYTHON_TOKENS = re.compile("|".join((
    r"(?P<comment>#.*)",
    r"(?P<triple>[rRbBfFuU]{0,2}(?:'''|\"\"\"))",
    r"(?P<string>[rRbBfFuU]{0,2}(?:'(?:\\.|[^'\\])*(?:'|$)|\"(?:\\.|[^\"\\])*(?:\"|$)))",
    r"(?P<decorator>^\s*@[\w.]+)",
    r"(?P<definition>(?<=\bdef )\s*\w+|(?<=\bclass )\s*\w+)",
    rf"(?P<keyword>\b(?:{'|'.join(PYTHON_KEYWORDS)})\b)",
    rf"(?P<builtin>(?<!\.)\b(?:{'|'.join(PYTHON_BUILTINS)})\b)",
    _NUMBER,
)))
C_TOKENS = re.compile("|".join((
    r"(?P<comment>//.*)",
    r"(?P<open>/\*)",
    r"(?P<preprocessor>^\s*#\s*\w+(?:\s*<[^>]*>)?)",
    r"(?P<string>\"(?:\\.|[^\"\\])*(?:\"|$)|'(?:\\.|[^'\\])*(?:'|$))",
    rf"(?P<keyword>\b(?:{'|'.join(C_KEYWORDS)})\b)",
    rf"(?P<type>\b(?:{'|'.join(C_TYPES)})\b)",
    _NUMBER,
)))


class CodeHighlighter(QSyntaxHighlighter):
    def __init__(self, document: QTextDocument, language: str, colors: Dict):
        super().__init__(document)
        self.language = language
        self.set_colors(colors)

    def set_colors(self, colors: Dict) -> None:
        self._formats = {}
        for name, value in colors.items():
            if isinstance(value, tuple):
                fmt = QTextCharFormat()
                fmt.setForeground(QColor(value[0]))
                if value[1]:
                    fmt.setFontWeight(QFont.Weight.Bold)
                self._formats[name] = fmt
        self._formats["triple"] = self._formats["string"]

    def highlightBlock(self, text: str) -> None:
        self.setCurrentBlockState(STATE_NONE)
        if not self.language:
            return
        tokens = PYTHON_TOKENS if self.language == "python" else C_TOKENS
        position = 0
        state = max(STATE_NONE, self.previousBlockState())
        while position <= len(text):
            if state != STATE_NONE:
                end_mark = {STATE_SINGLE: "'''", STATE_DOUBLE: '"""', STATE_COMMENT: "*/"}[state]
                end = text.find(end_mark, position)
                stop = len(text) if end < 0 else end + len(end_mark)
                kind = "comment" if state == STATE_COMMENT else "string"
                self.setFormat(position, stop - position, self._formats[kind])
                if end < 0:
                    self.setCurrentBlockState(state)
                    return
                position, state = stop, STATE_NONE
            match = tokens.search(text, position)
            if match is None:
                return
            kind = match.lastgroup
            if kind == "open":
                self.setFormat(match.start(), 2, self._formats["comment"])
                state = STATE_COMMENT
            elif kind == "triple":
                self.setFormat(match.start(), match.end() - match.start(), self._formats["string"])
                state = STATE_SINGLE if match.group().endswith("'''") else STATE_DOUBLE
            else:
                self.setFormat(match.start(), match.end() - match.start(), self._formats[kind])
            position = max(match.end(), position + (match.end() == match.start()))


class _LineNumbers(QWidget):
    def __init__(self, editor: CodeEdit):
        super().__init__(editor)
        self._editor = editor

    def sizeHint(self) -> QSize:
        return QSize(self._editor.margin_width(), 0)

    def paintEvent(self, event) -> None:
        self._editor.paint_margin(event)

    def mousePressEvent(self, event) -> None:
        """Clicking a line number selects the line."""
        cursor = self._editor.cursorForPosition(event.position().toPoint())
        cursor.movePosition(QTextCursor.MoveOperation.StartOfBlock)
        cursor.movePosition(QTextCursor.MoveOperation.NextBlock, QTextCursor.MoveMode.KeepAnchor)
        self._editor.setTextCursor(cursor)
        self._editor.setFocus()


class CodeEdit(QPlainTextEdit):
    """The text area itself."""

    PAIRS = {"(": ")", "[": "]", "{": "}", '"': '"', "'": "'"}

    def __init__(self, language: str, suffix: str):
        super().__init__()
        self.language = language
        self.comment = COMMENT_PREFIX.get(language) or COMMENT_PREFIX.get(suffix, "")
        settings = QSettings()
        self.indent_width = int(settings.value("Code/indent_width", 4))
        self.use_tabs = settings.value("Code/use_tabs", "false") in (True, "true")
        self.search_selections: List[QTextEdit.ExtraSelection] = []

        font = QFont("Consolas")
        font.setStyleHint(QFont.StyleHint.Monospace)
        font.setFixedPitch(True)
        font.setPointSizeF(float(settings.value("Code/font_size", 11)))
        self.setFont(font)
        self.setLineWrapMode(QPlainTextEdit.LineWrapMode.NoWrap)
        self.setCursorWidth(2)
        self.colors = DARK if is_dark() else LIGHT
        self._highlighter = CodeHighlighter(self.document(), language, self.colors)
        self._apply_colors()

        self._margin = _LineNumbers(self)
        self.blockCountChanged.connect(lambda _: self._update_margin_width())
        self.updateRequest.connect(self._scroll_margin)
        self.cursorPositionChanged.connect(self._mark_cursor)
        self._words = QStringListModel(self)
        self._completer = QCompleter(self._words, self)
        self._completer.setWidget(self)
        self._completer.setCompletionMode(QCompleter.CompletionMode.PopupCompletion)
        self._completer.activated.connect(self._insert_completion)
        self._update_margin_width()
        self.update_tab_width()
        self._mark_cursor()

    def _apply_colors(self) -> None:
        c = self.colors
        self.setStyleSheet(
            f"QPlainTextEdit {{ background: {c['background']}; color: {c['text']}; border: none;"
            f" selection-background-color: #0078d4; selection-color: white; }}"
        )

    def set_language(self, language: str) -> None:
        self.language = language
        self.comment = COMMENT_PREFIX.get(language, self.comment)
        self._highlighter.language = language
        self._highlighter.rehighlight()

    def update_theme(self) -> None:
        """Use the colors that fit the current theme."""
        colors = DARK if is_dark() else LIGHT
        if colors is not self.colors:
            self.colors = colors
            self._highlighter.set_colors(colors)
            self._apply_colors()
            self._highlighter.rehighlight()
            self._mark_cursor()

    def canInsertFromMimeData(self, source) -> bool:
        # Dropped files should be opened, not pasted as a path
        return not source.hasUrls() and super().canInsertFromMimeData(source)

    # Margin ---------------------------------------------------------------

    def margin_width(self) -> int:
        digits = max(3, len(str(self.blockCount())))
        return 14 + self.fontMetrics().horizontalAdvance("9") * digits

    def _update_margin_width(self) -> None:
        self.setViewportMargins(self.margin_width(), 0, 0, 0)

    def _scroll_margin(self, rect: QRect, dy: int) -> None:
        if dy:
            self._margin.scroll(0, dy)
        else:
            self._margin.update(0, rect.y(), self._margin.width(), rect.height())

    def resizeEvent(self, event) -> None:
        super().resizeEvent(event)
        self._place_margin()

    def _place_margin(self) -> None:
        area = self.contentsRect()
        self._margin.setGeometry(area.left(), area.top(), self.margin_width(), area.height())

    def paint_margin(self, event) -> None:
        painter = QPainter(self._margin)
        painter.fillRect(event.rect(), QColor(self.colors["margin"]))
        painter.setFont(self.font())
        block = self.firstVisibleBlock()
        top = self.blockBoundingGeometry(block).translated(self.contentOffset()).top()
        current = self.textCursor().blockNumber()
        while block.isValid() and top <= event.rect().bottom():
            height = self.blockBoundingRect(block).height()
            if block.isVisible() and top + height >= event.rect().top():
                active = block.blockNumber() == current
                painter.setPen(QColor(self.colors["text" if active else "margin_text"]))
                painter.drawText(
                    0, int(top), self._margin.width() - 7, self.fontMetrics().height(),
                    Qt.AlignmentFlag.AlignRight, str(block.blockNumber() + 1),
                )
            block = block.next()
            top += height

    def update_tab_width(self) -> None:
        self.setTabStopDistance(QFontMetricsF(self.font()).horizontalAdvance(" ") * self.indent_width)

    def set_font_size(self, size: float) -> None:
        font = self.font()
        font.setPointSizeF(max(5.0, min(size, 48.0)))
        self.setFont(font)
        self._update_margin_width()
        self.update_tab_width()
        self._place_margin()

    def set_show_whitespace(self, visible: bool) -> None:
        option = QTextOption(self.document().defaultTextOption())
        flags = option.flags()
        flag = QTextOption.Flag.ShowTabsAndSpaces
        option.setFlags(flags | flag if visible else flags & ~flag)
        self.document().setDefaultTextOption(option)

    # Marks -------------------------------------------------------------------

    def _mark_cursor(self) -> None:
        """Highlight the current line, matching brackets and equal words."""
        marks: List[QTextEdit.ExtraSelection] = []
        cursor = self.textCursor()
        line = QTextEdit.ExtraSelection()
        line.format.setBackground(QColor(self.colors["line"]))
        line.format.setProperty(QTextFormat.Property.FullWidthSelection, True)
        line.cursor = QTextCursor(cursor)
        line.cursor.clearSelection()
        marks.append(line)
        for position in self._matching_brackets():
            marks.append(self._mark(position, 1, "bracket"))
        word = cursor.selectedText()
        if len(word) > 1 and re.fullmatch(r"\w+", word) and self.document().characterCount() < 300_000:
            pattern = QRegularExpression(rf"\b{word}\b")
            found = self.document().find(pattern, 0)
            while not found.isNull() and len(marks) < 500:
                marks.append(self._mark(found.selectionStart(), len(word), "word"))
                found = self.document().find(pattern, found)
        self.setExtraSelections(marks + self.search_selections)
        self._margin.update()

    def _mark(self, position: int, length: int, color: str) -> QTextEdit.ExtraSelection:
        mark = QTextEdit.ExtraSelection()
        mark.format.setBackground(QColor(self.colors[color]))
        mark.cursor = QTextCursor(self.document())
        mark.cursor.setPosition(position)
        mark.cursor.setPosition(position + length, QTextCursor.MoveMode.KeepAnchor)
        return mark

    def _matching_brackets(self) -> List[int]:
        document, position = self.document(), self.textCursor().position()
        for start in (position - 1, position):
            if start < 0:
                continue
            char = document.characterAt(start)
            if char and char in "([{":
                step, partner = 1, {"(": ")", "[": "]", "{": "}"}[char]
            elif char and char in ")]}":
                step, partner = -1, {")": "(", "]": "[", "}": "{"}[char]
            else:
                continue
            depth, index = 0, start
            for _ in range(20_000):
                current = document.characterAt(index)
                if current == char:
                    depth += 1
                elif current == partner:
                    depth -= 1
                    if depth == 0:
                        return [start, index]
                index += step
                if index < 0 or index >= document.characterCount():
                    break
            return []
        return []

    # Typing ----------------------------------------------------------------------

    def _indent_text(self) -> str:
        return "\t" if self.use_tabs else " " * self.indent_width

    def keyPressEvent(self, event) -> None:
        key, modifiers, text = event.key(), event.modifiers(), event.text()
        popup = self._completer.popup()
        if popup.isVisible() and key in (
            Qt.Key.Key_Return, Qt.Key.Key_Enter, Qt.Key.Key_Tab, Qt.Key.Key_Escape
        ):
            event.ignore()  # the completion popup takes these keys
            return
        control = bool(modifiers & (Qt.KeyboardModifier.ControlModifier | Qt.KeyboardModifier.MetaModifier))
        cursor = self.textCursor()
        if control and key == Qt.Key.Key_Space:
            self._complete(force=True)
        elif key in (Qt.Key.Key_Return, Qt.Key.Key_Enter) and not control:
            self._new_line(cursor)
        elif key == Qt.Key.Key_Tab and not control:
            if cursor.hasSelection():
                self.shift_lines(1)
            else:
                column = cursor.positionInBlock()
                spaces = self.indent_width - column % self.indent_width
                cursor.insertText("\t" if self.use_tabs else " " * spaces)
        elif key == Qt.Key.Key_Backtab:
            self.shift_lines(-1)
        elif key == Qt.Key.Key_Home and not control:
            self._smart_home(bool(modifiers & Qt.KeyboardModifier.ShiftModifier))
        elif key == Qt.Key.Key_Backspace and not modifiers and not cursor.hasSelection() and self._smart_backspace(cursor):
            pass
        elif text and text in "()[]{}\"'" and not control:
            self._type_bracket(cursor, text)
        else:
            super().keyPressEvent(event)
            if text and (text.isalnum() or text == "_") and not control:
                self._complete()
                return
        if popup.isVisible() and not (text and (text.isalnum() or text == "_")):
            popup.hide()

    def _new_line(self, cursor: QTextCursor) -> None:
        """Keep the indentation; go one level deeper after ':' or '{'."""
        before = cursor.block().text()[:cursor.positionInBlock()]
        after = cursor.block().text()[cursor.positionInBlock():]
        indent = re.match(r"\s*", before).group()
        code = before.split("#")[0].rstrip() if self.language == "python" else before.rstrip()
        deeper = code.endswith(("{", "(", "[")) or (self.language == "python" and code.endswith(":"))
        cursor.beginEditBlock()
        cursor.insertText("\n" + indent + (self._indent_text() if deeper else ""))
        if deeper and after.lstrip()[:1] in ("}", ")", "]") and after.strip():
            position = cursor.position()
            cursor.insertText("\n" + indent)
            cursor.setPosition(position)
        elif self.language == "python" and re.match(r"(return|break|continue|pass|raise)\b", code.strip()):
            unit = self._indent_text()
            if indent.endswith(unit):
                for _ in unit:
                    cursor.deletePreviousChar()
        cursor.endEditBlock()
        self.setTextCursor(cursor)
        self.ensureCursorVisible()

    def _smart_home(self, select: bool) -> None:
        cursor = self.textCursor()
        text = cursor.block().text()
        first = len(text) - len(text.lstrip())
        target = 0 if cursor.positionInBlock() == first else first
        mode = QTextCursor.MoveMode.KeepAnchor if select else QTextCursor.MoveMode.MoveAnchor
        cursor.setPosition(cursor.block().position() + target, mode)
        self.setTextCursor(cursor)

    def _smart_backspace(self, cursor: QTextCursor) -> bool:
        before = cursor.block().text()[:cursor.positionInBlock()]
        position = cursor.position()
        pair = (self.document().characterAt(position - 1), self.document().characterAt(position))
        if pair[0] and self.PAIRS.get(pair[0]) == pair[1]:
            cursor.beginEditBlock()
            cursor.deleteChar()
            cursor.deletePreviousChar()
            cursor.endEditBlock()
            return True
        if before and not before.strip(" ") and not self.use_tabs:
            for _ in range((len(before) - 1) % self.indent_width + 1):
                cursor.deletePreviousChar()
            return True
        return False

    def _type_bracket(self, cursor: QTextCursor, char: str) -> None:
        following = self.document().characterAt(cursor.position())
        previous = self.document().characterAt(cursor.position() - 1) if cursor.position() else ""
        if char in self.PAIRS and cursor.hasSelection():
            selected = cursor.selectedText().replace("\u2029", "\n")
            cursor.insertText(char + selected + self.PAIRS[char])
            return
        if char in ")]}\"'" and following == char:
            cursor.movePosition(QTextCursor.MoveOperation.Right)  # type over the automatic one
            self.setTextCursor(cursor)
            return
        at_gap = not following or following.isspace() or following == "\u2029" or following in ")]},;:"
        quote_in_word = char in "\"'" and (previous.isalnum() or previous == char)
        if char in self.PAIRS and at_gap and not quote_in_word:
            cursor.insertText(char + self.PAIRS[char])
            cursor.movePosition(QTextCursor.MoveOperation.Left)
            self.setTextCursor(cursor)
            return
        if char == "}" and not cursor.block().text()[:cursor.positionInBlock()].strip():
            self._smart_backspace(cursor)
        cursor.insertText(char)

    # Completion --------------------------------------------------------------------

    def _word_before_cursor(self) -> str:
        text = self.textCursor().block().text()[:self.textCursor().positionInBlock()]
        match = re.search(r"[A-Za-z_]\w*$", text)
        return match.group() if match else ""

    def _complete(self, force: bool = False) -> None:
        prefix = self._word_before_cursor()
        popup = self._completer.popup()
        if len(prefix) < (1 if force else 3) or self.document().characterCount() > 500_000:
            popup.hide()
            return
        if not popup.isVisible():
            words = set(re.findall(r"[A-Za-z_]\w{2,}", self.toPlainText())) - {prefix}
            if self.language == "python":
                words.update(PYTHON_KEYWORDS, PYTHON_BUILTINS)
            elif self.language == "c":
                words.update(C_KEYWORDS, C_TYPES)
            self._words.setStringList(sorted(words, key=str.lower))
        self._completer.setCompletionPrefix(prefix)
        count = self._completer.completionCount()
        if count == 0 or (count == 1 and self._completer.currentCompletion() == prefix):
            popup.hide()
            return
        popup.setCurrentIndex(self._completer.completionModel().index(0, 0))
        rect = self.cursorRect()
        rect.translate(self.margin_width(), 4)
        rect.setWidth(popup.sizeHintForColumn(0) + 40)
        self._completer.complete(rect)

    def _insert_completion(self, word: str) -> None:
        cursor = self.textCursor()
        cursor.movePosition(
            QTextCursor.MoveOperation.Left, QTextCursor.MoveMode.KeepAnchor, len(self._word_before_cursor())
        )
        cursor.insertText(word)
        self.setTextCursor(cursor)

    # Line commands ---------------------------------------------------------------------

    def _selected_blocks(self) -> Tuple[int, int]:
        """First and last line of the selection."""
        cursor = self.textCursor()
        first = self.document().findBlock(cursor.selectionStart())
        last = self.document().findBlock(cursor.selectionEnd())
        if cursor.hasSelection() and last.position() == cursor.selectionEnd() and last != first:
            last = last.previous()  # nothing of the last line is actually selected
        return first.blockNumber(), last.blockNumber()

    def _replace_lines(self, first: int, last: int, lines: List[str], select: Optional[Tuple[int, int]] = None) -> None:
        cursor = QTextCursor(self.document().findBlockByNumber(first))
        end = self.document().findBlockByNumber(last)
        cursor.setPosition(end.position() + len(end.text()), QTextCursor.MoveMode.KeepAnchor)
        cursor.insertText("\n".join(lines))
        if select is not None:
            start_block = self.document().findBlockByNumber(select[0])
            end_block = self.document().findBlockByNumber(select[1])
            cursor.setPosition(start_block.position())
            cursor.setPosition(end_block.position() + len(end_block.text()), QTextCursor.MoveMode.KeepAnchor)
            self.setTextCursor(cursor)

    def _lines(self, first: int, last: int) -> List[str]:
        return [self.document().findBlockByNumber(i).text() for i in range(first, last + 1)]

    def shift_lines(self, direction: int) -> None:
        first, last = self._selected_blocks()
        unit = self._indent_text()
        result = []
        for line in self._lines(first, last):
            if direction > 0:
                result.append(unit + line if line.strip() else line)
            elif line.startswith("\t"):
                result.append(line[1:])
            else:
                result.append(line[min(self.indent_width, len(line) - len(line.lstrip(" "))):])
        keep = self.textCursor()
        if first == last and not keep.hasSelection():
            column = max(0, keep.positionInBlock() + len(result[0]) - len(keep.block().text()))
            self._replace_lines(first, last, result)
            keep.setPosition(self.document().findBlockByNumber(first).position() + column)
            self.setTextCursor(keep)
        else:
            self._replace_lines(first, last, result, (first, last))

    def toggle_comment(self) -> None:
        if not self.comment:
            return
        first, last = self._selected_blocks()
        lines = self._lines(first, last)
        filled = [line for line in lines if line.strip()]
        if not filled:
            return
        if all(line.lstrip().startswith(self.comment) for line in filled):
            pattern = re.compile(r"^(\s*)" + re.escape(self.comment) + " ?")
            result = [pattern.sub(r"\1", line, count=1) for line in lines]
        else:
            column = min(len(line) - len(line.lstrip()) for line in filled)
            result = [line[:column] + self.comment + " " + line[column:] if line.strip() else line for line in lines]
        self._replace_lines(first, last, result, (first, last) if first != last else None)

    def duplicate_lines(self) -> None:
        first, last = self._selected_blocks()
        lines = self._lines(first, last)
        self._replace_lines(first, last, lines + lines, (last + 1, last + len(lines)) if first != last else None)

    def move_lines(self, direction: int) -> None:
        first, last = self._selected_blocks()
        if (direction < 0 and first == 0) or (direction > 0 and last >= self.blockCount() - 1):
            return
        lines = self._lines(first, last)
        if direction < 0:
            self._replace_lines(first - 1, last, lines + self._lines(first - 1, first - 1), (first - 1, last - 1))
        else:
            self._replace_lines(first, last + 1, self._lines(last + 1, last + 1) + lines, (first + 1, last + 1))

    def delete_lines(self) -> None:
        first, last = self._selected_blocks()
        cursor = QTextCursor(self.document().findBlockByNumber(first))
        cursor.movePosition(
            QTextCursor.MoveOperation.NextBlock, QTextCursor.MoveMode.KeepAnchor, last - first + 1
        )
        if last == self.blockCount() - 1:
            cursor.movePosition(QTextCursor.MoveOperation.End, QTextCursor.MoveMode.KeepAnchor)
        cursor.removeSelectedText()

    def change_case(self, upper: bool) -> None:
        cursor = self.textCursor()
        if cursor.hasSelection():
            start, text = cursor.selectionStart(), cursor.selectedText()
            cursor.insertText(text.upper() if upper else text.lower())
            cursor.setPosition(start)
            cursor.setPosition(start + len(text), QTextCursor.MoveMode.KeepAnchor)
            self.setTextCursor(cursor)

    def trim_trailing_spaces(self) -> None:
        cursor = QTextCursor(self.document())
        cursor.beginEditBlock()
        block = self.document().begin()
        while block.isValid():
            text = block.text()
            extra = len(text) - len(text.rstrip())
            if extra:
                cursor.setPosition(block.position() + len(text) - extra)
                cursor.setPosition(block.position() + len(text), QTextCursor.MoveMode.KeepAnchor)
                cursor.removeSelectedText()
            block = block.next()
        cursor.endEditBlock()

    def go_to_line(self, line: int, column: int = 1) -> None:
        block = self.document().findBlockByNumber(max(0, min(line - 1, self.blockCount() - 1)))
        cursor = QTextCursor(block)
        cursor.movePosition(
            QTextCursor.MoveOperation.Right, QTextCursor.MoveMode.MoveAnchor, min(column - 1, len(block.text()))
        )
        self.setTextCursor(cursor)
        self.centerCursor()
        self.setFocus()

    def wheelEvent(self, event) -> None:
        if event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            if event.angleDelta().y():
                self.parent().set_zoom(self.parent().zoom_level * (1.1 if event.angleDelta().y() > 0 else 1 / 1.1))
            return
        super().wheelEvent(event)


class CodeWidget(DraftMixin, EditorBase, QWidget):
    """A code or plain text file in a tab."""

    state_changed = pyqtSignal()
    status_message = pyqtSignal(str)

    can_find = True
    can_zoom = True
    can_print = True
    can_replace = True
    draft_kind = "code"

    def __init__(self, file_path: Optional[Path], services: Dict[str, Any], parent: Optional[QWidget] = None,
                 suffix: str = ".txt"):
        super().__init__(parent)
        self._file_path = Path(file_path) if file_path else None
        self._services = services
        self._suffix = self._file_path.suffix.lower() if self._file_path else suffix
        self._encoding = "utf-8"
        self._newline = "\n"
        self._disk_time = 0.0
        self.edit = CodeEdit(LANGUAGES.get(self._suffix, ""), self._suffix)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.addWidget(self.edit)
        self.setFocusProxy(self.edit)
        self.edit.document().modificationChanged.connect(lambda _: self.state_changed.emit())
        self.edit.cursorPositionChanged.connect(self.state_changed)
        self.edit.undoAvailable.connect(lambda _: self.state_changed.emit())
        self.edit.redoAvailable.connect(lambda _: self.state_changed.emit())
        self._setup_drafts(self.edit.document())

    # Files -------------------------------------------------------------------

    def open_document(self) -> bool:
        try:
            data = self._file_path.read_bytes()
            self._disk_time = self._file_path.stat().st_mtime
        except OSError as error:
            QMessageBox.critical(self, "Error", f"The file could not be opened:\n{error}")
            return False
        for encoding in ("utf-8-sig" if data.startswith(b"\xef\xbb\xbf") else "utf-8", "cp1252", "latin-1"):
            try:
                text = data.decode(encoding)
                self._encoding = encoding
                break
            except UnicodeDecodeError:
                continue
        self._newline = "\r\n" if "\r\n" in text else "\n"
        text = text.replace("\r\n", "\n").replace("\r", "\n")
        self.edit.setPlainText(text)
        self._detect_indent(text)
        self.edit.document().setModified(False)
        return True

    def _detect_indent(self, text: str) -> None:
        """Follow the indentation style the file already uses."""
        lines = text.split("\n")[:2000]
        tabs = sum(line.startswith("\t") for line in lines)
        widths = [len(m.group()) for m in (re.match(r" +(?=\S)", line) for line in lines) if m]
        if tabs > len(widths):
            self.edit.use_tabs = True
        elif widths:
            self.edit.use_tabs = False
            smallest = min((w for w in widths if w >= 2), default=0)
            if smallest in (2, 4, 8):
                self.edit.indent_width = smallest
        self.edit.update_tab_width()

    def title(self) -> str:
        return self._file_path.name if self._file_path else f"Untitled{self._suffix}"

    def has_unsaved_changes(self) -> bool:
        return self.edit.document().isModified()

    def save(self) -> bool:
        if self._file_path is None:
            return self.save_as()
        text = self.edit.toPlainText()
        try:
            data = text.replace("\n", self._newline).encode(self._encoding)
        except UnicodeEncodeError:
            self._encoding = "utf-8"  # the old encoding cannot hold the new characters
            data = text.replace("\n", self._newline).encode("utf-8")
        try:
            self._services["history"].keep(self._file_path)
            write_atomic(self._file_path, data)
            self._disk_time = self._file_path.stat().st_mtime
        except OSError as error:
            QMessageBox.critical(self, "Error", f"The file could not be saved:\n{error}")
            return False
        self.edit.document().setModified(False)
        self.discard_draft()
        self.status_message.emit(f"Saved {self._file_path.name}")
        self.state_changed.emit()
        return True

    def save_as(self) -> bool:
        start = self._file_path or Path(QSettings().value("Code/last_folder", str(Path.home()))) / self.title()
        name, _ = QFileDialog.getSaveFileName(
            self, "Save As", str(start),
            "Python (*.py *.pyw);;C and C++ (*.c *.h *.cpp *.hpp);;Text (*.txt);;All Files (*)"
            if self._suffix in (".py", ".pyw") else
            "C and C++ (*.c *.h *.cpp *.hpp);;Python (*.py *.pyw);;Text (*.txt);;All Files (*)"
            if self._suffix in LANGUAGES else "All Files (*)",
        )
        if not name:
            return False
        path = Path(name)
        self._file_path = path if path.suffix else path.with_suffix(self._suffix)
        self._suffix = self._file_path.suffix.lower()
        QSettings().setValue("Code/last_folder", str(path.parent))
        self.edit.set_language(LANGUAGES.get(self._suffix, ""))
        if not self.save():
            return False
        self._services["library"].changed.emit()
        return True

    def export(self) -> None:
        self.save_as()

    def print_document(self) -> None:
        from PyQt6.QtPrintSupport import QPrintDialog, QPrinter

        printer = QPrinter(QPrinter.PrinterMode.HighResolution)
        if QPrintDialog(printer, self).exec() == QPrintDialog.DialogCode.Accepted:
            self.edit.print(printer)

    def check_external_change(self) -> None:
        """Offer to reload when another program changed the file."""
        if self._file_path is None or not self._file_path.exists():
            return
        modified = self._file_path.stat().st_mtime
        if modified == self._disk_time:
            return
        self._disk_time = modified
        if self.edit.document().isModified():
            question = "It was changed by another program. Reload it and lose your unsaved changes?"
        else:
            question = "It was changed by another program. Reload it?"
        reply = QMessageBox.question(self, self._file_path.name, question)
        if reply == QMessageBox.StandardButton.Yes:
            line = self.edit.textCursor().blockNumber() + 1
            self.open_document()
            self.edit.go_to_line(line)
        else:
            self.edit.document().setModified(True)

    def draft_data(self) -> Dict[str, Any]:
        return {"text": self.edit.toPlainText(), "suffix": self._suffix}

    def load_draft(self, data: Dict[str, Any]) -> None:
        self.edit.setPlainText(data.get("text", ""))
        self.edit.document().setModified(True)

    @property
    def suffix(self) -> str:
        return self._suffix

    # Status --------------------------------------------------------------------------

    def status_text(self) -> str:
        cursor = self.edit.textCursor()
        parts = [
            LANGUAGE_NAMES[self.edit.language],
            f"Lines: {self.edit.blockCount()}",
            f"Ln: {cursor.blockNumber() + 1}  Col: {cursor.positionInBlock() + 1}",
        ]
        if cursor.hasSelection():
            parts.append(f"Sel: {len(cursor.selectedText())}")
        indent = "Tabs" if self.edit.use_tabs else f"Spaces: {self.edit.indent_width}"
        parts += [indent, "Windows (CR LF)" if self._newline == "\r\n" else "Unix (LF)", self._encoding.upper()]
        return "    ".join(parts)

    # Editing --------------------------------------------------------------------------

    def can_undo(self) -> bool:
        return self.edit.document().isUndoAvailable()

    def can_redo(self) -> bool:
        return self.edit.document().isRedoAvailable()

    def undo(self) -> None:
        self.edit.undo()

    def redo(self) -> None:
        self.edit.redo()

    def cut(self) -> None:
        self.edit.cut()

    def copy(self) -> None:
        self.edit.copy()

    def paste(self) -> None:
        self.edit.paste()

    def select_all(self) -> None:
        self.edit.selectAll()

    def set_indent(self, width: int, use_tabs: bool) -> None:
        self.edit.indent_width, self.edit.use_tabs = width, use_tabs
        self.edit.update_tab_width()
        self.state_changed.emit()

    def show_go_to_page_dialog(self) -> None:
        line, ok = QInputDialog.getInt(
            self, "Go to Line", f"Line (1-{self.edit.blockCount()}):",
            self.edit.textCursor().blockNumber() + 1, 1, self.edit.blockCount(),
        )
        if ok:
            self.edit.go_to_line(line)

    # Places and functions ------------------------------------------------------------------

    def place(self) -> Dict[str, Any]:
        return {"line": self.edit.textCursor().blockNumber() + 1}

    def go_to_place(self, place: Dict[str, Any]) -> None:
        self.edit.go_to_line(place.get("line", 1))

    def outline(self) -> List[Tuple[int, str, Any]]:
        """Classes and functions with their line."""
        entries: List[Tuple[int, str, Any]] = []
        if self.edit.language not in OUTLINE:
            return entries
        for number, line in enumerate(self.edit.toPlainText().split("\n"), 1):
            match = OUTLINE[self.edit.language].match(line)
            if match is None:
                continue
            groups = match.groupdict()
            if self.edit.language == "python":
                indent = len(groups["indent"].expandtabs(self.edit.indent_width))
                level = indent // max(1, self.edit.indent_width) + 1
                entries.append((level, f"{groups['kind']} {groups['name']}", number))
            elif groups["name"] and groups["name"] not in C_KEYWORDS:
                entries.append((1, f"{groups['name']}()", number))
            elif groups["type"]:
                entries.append((1, groups["type"], number))
        return entries

    def go_to_outline(self, target: Any) -> None:
        self.edit.go_to_line(target)

    # Finding -----------------------------------------------------------------------------

    def find(self, text: str, backward: bool = False, match_case: bool = False) -> bool:
        found = find_in_editor(self.edit, text, backward, match_case)
        self._mark_matches(text, match_case)
        total = len(self.edit.search_selections)
        if found:
            position = self.edit.textCursor().selectionStart()
            index = sum(s.cursor.selectionStart() <= position for s in self.edit.search_selections)
            self.status_message.emit(f"Match {index} of {total}")
        else:
            self.status_message.emit(f"'{text}' was not found")
        return found

    def _mark_matches(self, text: str, match_case: bool) -> None:
        marks: List[QTextEdit.ExtraSelection] = []
        if text:
            content = self.edit.toPlainText()
            flags = 0 if match_case else re.IGNORECASE
            for match in re.finditer(re.escape(text), content, flags):
                marks.append(self.edit._mark(match.start(), len(text), "match"))
                if len(marks) >= 1000:
                    break
        self.edit.search_selections = marks
        self.edit._mark_cursor()

    def clear_find(self) -> None:
        self._mark_matches("", False)

    def replace(self, find: str, replacement: str, match_case: bool = False) -> None:
        replace_in_editor(self.edit, find, replacement, match_case)
        self.find(find, match_case=match_case)

    def replace_all(self, find: str, replacement: str, match_case: bool = False) -> int:
        return replace_all_in_editor(self.edit, find, replacement, match_case)

    # Zoom ------------------------------------------------------------------------------------

    @property
    def zoom_level(self) -> float:
        return self.edit.font().pointSizeF() / 11.0

    def set_zoom(self, zoom: float) -> None:
        self.edit.set_font_size(11.0 * zoom)
        QSettings().setValue("Code/font_size", self.edit.font().pointSizeF())
        self.state_changed.emit()


# Shared with the document writer ------------------------------------------------------------


def find_in_editor(edit, text: str, backward: bool = False, match_case: bool = False) -> bool:
    """Select the next match in a text editor, wrapping around at the end."""
    if not text:
        return False
    flags = QTextDocument.FindFlag(0)
    if backward:
        flags |= QTextDocument.FindFlag.FindBackward
    if match_case:
        flags |= QTextDocument.FindFlag.FindCaseSensitively
    if edit.find(text, flags):
        return True
    before = edit.textCursor()
    cursor = QTextCursor(edit.document())
    if backward:
        cursor.movePosition(QTextCursor.MoveOperation.End)
    edit.setTextCursor(cursor)
    if edit.find(text, flags):
        return True
    edit.setTextCursor(before)
    return False


def _same(a: str, b: str, match_case: bool) -> bool:
    return a == b if match_case else a.lower() == b.lower()


def replace_in_editor(edit, find: str, replacement: str, match_case: bool = False) -> None:
    """Replace the current match, if one is selected."""
    cursor = edit.textCursor()
    if cursor.hasSelection() and _same(cursor.selectedText(), find, match_case):
        cursor.insertText(replacement)


def replace_all_in_editor(edit, find: str, replacement: str, match_case: bool = False) -> int:
    """Replace every match as one undo step. Returns the number of replacements."""
    if not find:
        return 0
    flags = QTextDocument.FindFlag.FindCaseSensitively if match_case else QTextDocument.FindFlag(0)
    outer = QTextCursor(edit.document())
    outer.beginEditBlock()
    count = 0
    found = edit.document().find(find, 0, flags)
    while not found.isNull():
        found.insertText(replacement)
        count += 1
        found = edit.document().find(find, found, flags)
    outer.endEditBlock()
    return count
