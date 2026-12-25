"""
Rich Text Commands

Formatting shared by the document writer and the text on whiteboards. Works on
anything with textCursor(), setTextCursor() and document(): QTextEdit and
QGraphicsTextItem alike.
"""

from __future__ import annotations
import base64
import re
from datetime import datetime
from typing import Any, Dict

from PyQt6.QtCore import QBuffer, QIODevice, Qt, QUrl
from PyQt6.QtGui import (
    QColor,
    QFont,
    QImage,
    QTextBlockFormat,
    QTextCharFormat,
    QTextCursor,
    QTextDocument,
    QTextFrameFormat,
    QTextImageFormat,
    QTextListFormat,
    QTextTableFormat,
)

# Heading sizes relative to the normal text of the document
HEADING_SCALE = {0: 1.0, 1: 1.9, 2: 1.5, 3: 1.25}
Marker = QTextBlockFormat.MarkerType


def image_to_data_uri(image: QImage) -> str:
    """Pictures travel inside the document, so files stay in one piece."""
    buffer = QBuffer()
    buffer.open(QIODevice.OpenModeFlag.WriteOnly)
    photo = not image.hasAlphaChannel() and image.width() * image.height() > 250_000
    image.save(buffer, "JPG" if photo else "PNG", 88 if photo else -1)
    encoded = base64.b64encode(bytes(buffer.data())).decode()
    return f"data:image/{'jpeg' if photo else 'png'};base64,{encoded}"


class RichTextCommands:
    """Formatting commands for one text editor."""

    def __init__(self, host):
        self._host = host

    @property
    def host(self):
        return self._host

    # Characters -----------------------------------------------------------

    def _merge(self, fmt: QTextCharFormat) -> None:
        cursor = self._host.textCursor()
        cursor.mergeCharFormat(fmt)
        self._host.setTextCursor(cursor)

    def _char_format(self) -> QTextCharFormat:
        return self._host.textCursor().charFormat()

    def set_font_family(self, family: str) -> None:
        fmt = QTextCharFormat()
        fmt.setFontFamilies([family])
        self._merge(fmt)

    def set_font_size(self, size: float) -> None:
        fmt = QTextCharFormat()
        fmt.setFontPointSize(size)
        self._merge(fmt)

    def toggle_bold(self) -> None:
        fmt = QTextCharFormat()
        bold = self._char_format().fontWeight() >= QFont.Weight.Bold
        fmt.setFontWeight(QFont.Weight.Normal if bold else QFont.Weight.Bold)
        self._merge(fmt)

    def toggle_italic(self) -> None:
        fmt = QTextCharFormat()
        fmt.setFontItalic(not self._char_format().fontItalic())
        self._merge(fmt)

    def toggle_underline(self) -> None:
        fmt = QTextCharFormat()
        fmt.setFontUnderline(not self._char_format().fontUnderline())
        self._merge(fmt)

    def toggle_strikethrough(self) -> None:
        fmt = QTextCharFormat()
        fmt.setFontStrikeOut(not self._char_format().fontStrikeOut())
        self._merge(fmt)

    def set_text_color(self, color: QColor) -> None:
        fmt = QTextCharFormat()
        fmt.setForeground(color)
        self._merge(fmt)

    def set_highlight_color(self, color: QColor) -> None:
        fmt = QTextCharFormat()
        fmt.setBackground(color)
        self._merge(fmt)

    def clear_formatting(self) -> None:
        cursor = self._host.textCursor()
        cursor.setCharFormat(QTextCharFormat())
        plain = QTextBlockFormat()
        cursor.setBlockFormat(plain)
        self._host.setTextCursor(cursor)

    # Paragraphs -------------------------------------------------------------

    def set_alignment(self, alignment: Qt.AlignmentFlag) -> None:
        fmt = QTextBlockFormat()
        fmt.setAlignment(alignment)
        self._host.textCursor().mergeBlockFormat(fmt)

    def set_heading(self, level: int) -> None:
        """Heading 1 to 3, or 0 for normal text."""
        cursor = self._host.textCursor()
        cursor.beginEditBlock()
        block_format = QTextBlockFormat()
        block_format.setHeadingLevel(level)
        cursor.mergeBlockFormat(block_format)
        fmt = QTextCharFormat()
        base = self._host.document().defaultFont().pointSizeF()
        fmt.setFontPointSize(round(base * HEADING_SCALE[level], 1))
        fmt.setFontWeight(QFont.Weight.Bold if level else QFont.Weight.Normal)
        whole = QTextCursor(cursor)
        if not cursor.hasSelection():
            whole.select(QTextCursor.SelectionType.BlockUnderCursor)
        whole.mergeCharFormat(fmt)
        whole.mergeBlockCharFormat(fmt)
        cursor.mergeCharFormat(fmt)
        cursor.endEditBlock()
        self._host.setTextCursor(cursor)

    def _toggle_list(self, style: QTextListFormat.Style, marker: Marker = Marker.NoMarker) -> None:
        cursor = self._host.textCursor()
        current = cursor.currentList()
        active = (
            current is not None and current.format().style() == style
            and (cursor.blockFormat().marker() != Marker.NoMarker) == (marker != Marker.NoMarker)
        )
        cursor.beginEditBlock()
        block_format = QTextBlockFormat()
        if active:
            self._leave_list(cursor)
        else:
            list_format = QTextListFormat()
            list_format.setStyle(style)
            list_format.setIndent(max(1, current.format().indent() if current else 1))
            cursor.createList(list_format)
            block_format.setMarker(marker)
            cursor.mergeBlockFormat(block_format)
        cursor.endEditBlock()

    @staticmethod
    def _leave_list(cursor: QTextCursor) -> None:
        document = cursor.document()
        block = document.findBlock(cursor.selectionStart())
        end = document.findBlock(cursor.selectionEnd())
        while block.isValid():
            if block.textList() is not None:
                block.textList().remove(block)
            inner = QTextCursor(block)
            fmt = inner.blockFormat()
            fmt.setIndent(0)
            fmt.setMarker(Marker.NoMarker)
            inner.setBlockFormat(fmt)
            if block == end:
                break
            block = block.next()

    def toggle_bullet_list(self) -> None:
        self._toggle_list(QTextListFormat.Style.ListDisc)

    def toggle_numbered_list(self) -> None:
        self._toggle_list(QTextListFormat.Style.ListDecimal)

    def toggle_checklist(self) -> None:
        self._toggle_list(QTextListFormat.Style.ListDisc, Marker.Unchecked)

    def change_indent(self, step: int) -> None:
        """Indent or outdent paragraphs; list items change their list level."""
        cursor = self._host.textCursor()
        current = cursor.currentList()
        cursor.beginEditBlock()
        if current is not None:
            level = current.format().indent() + step
            if level < 1:
                self._leave_list(cursor)
            else:
                list_format = QTextListFormat(current.format())
                list_format.setIndent(level)
                cursor.createList(list_format)
        else:
            fmt = QTextBlockFormat()
            fmt.setIndent(max(0, cursor.blockFormat().indent() + step))
            cursor.mergeBlockFormat(fmt)
        cursor.endEditBlock()

    def increase_indent(self) -> None:
        self.change_indent(1)

    def decrease_indent(self) -> None:
        self.change_indent(-1)

    # Inserting ------------------------------------------------------------------

    def insert_picture(self, image: QImage, max_width: int = 600) -> None:
        fmt = QTextImageFormat()
        fmt.setName(image_to_data_uri(image))
        width = min(image.width(), max_width)
        fmt.setWidth(width)
        fmt.setHeight(image.height() * width / max(1, image.width()))
        self._host.textCursor().insertImage(fmt)

    def insert_table(self, rows: int, columns: int) -> None:
        fmt = QTextTableFormat()
        fmt.setBorder(1)
        fmt.setBorderStyle(QTextFrameFormat.BorderStyle.BorderStyle_Solid)
        fmt.setBorderCollapse(True)
        fmt.setCellPadding(5)
        fmt.setCellSpacing(0)
        self._host.textCursor().insertTable(rows, columns, fmt)

    def insert_horizontal_rule(self) -> None:
        cursor = self._host.textCursor()
        cursor.insertHtml("<hr>")
        cursor.insertBlock(QTextBlockFormat(), QTextCharFormat())
        self._host.setTextCursor(cursor)

    def insert_link(self, url: str, text: str) -> None:
        cursor = self._host.textCursor()
        plain = QTextCharFormat(cursor.charFormat())
        fmt = QTextCharFormat(plain)
        fmt.setAnchor(True)
        fmt.setAnchorHref(url)
        fmt.setForeground(QColor("#1e66f5"))
        fmt.setFontUnderline(True)
        cursor.insertText(text or url, fmt)
        cursor.setCharFormat(plain)
        self._host.setTextCursor(cursor)

    def insert_code_block(self) -> None:
        """Turn the selection (or an empty paragraph) into a code block."""
        cursor = self._host.textCursor()
        text = cursor.selectedText().replace("\u2029", "\n")
        block_format = QTextBlockFormat()
        block_format.setBackground(QColor("#f0f0f0"))
        block_format.setLeftMargin(12)
        block_format.setNonBreakableLines(True)
        fmt = QTextCharFormat()
        fmt.setFontFamilies(["Consolas", "DejaVu Sans Mono", "monospace"])
        fmt.setFontFixedPitch(True)
        cursor.beginEditBlock()
        if cursor.hasSelection():
            cursor.removeSelectedText()
        if cursor.block().text():
            cursor.insertBlock(block_format, fmt)
        else:
            cursor.setBlockFormat(block_format)
        cursor.setCharFormat(fmt)
        cursor.insertText(text, fmt)
        cursor.endEditBlock()
        self._host.setTextCursor(cursor)

    def insert_date(self) -> None:
        self._host.textCursor().insertText(datetime.now().strftime("%Y-%m-%d %H:%M"))

    # Markdown-like typing ----------------------------------------------------------

    def autoformat(self) -> bool:
        """
        Called when space is pressed: '# ' makes a heading, '- ' a bullet list,
        '1. ' a numbered list and '[] ' a checklist. True if it did something.
        """
        cursor = self._host.textCursor()
        if cursor.hasSelection() or cursor.currentList() is not None:
            return False
        prefix = cursor.block().text()[:cursor.positionInBlock()]
        actions = {
            "#": lambda: self.set_heading(1), "##": lambda: self.set_heading(2),
            "###": lambda: self.set_heading(3), "-": self.toggle_bullet_list,
            "*": self.toggle_bullet_list, "1.": self.toggle_numbered_list,
            "[]": self.toggle_checklist, "[ ]": self.toggle_checklist,
        }
        action = actions.get(prefix)
        if action is None:
            return False
        cursor.movePosition(QTextCursor.MoveOperation.StartOfBlock, QTextCursor.MoveMode.KeepAnchor)
        cursor.removeSelectedText()
        self._host.setTextCursor(cursor)
        action()
        return True

    def handle_enter(self) -> bool:
        """Enter on an empty list item leaves the list; after a heading, normal text follows."""
        cursor = self._host.textCursor()
        if cursor.hasSelection():
            return False
        if cursor.currentList() is not None and not cursor.block().text():
            cursor.beginEditBlock()
            self._leave_list(cursor)
            cursor.endEditBlock()
            return True
        if cursor.blockFormat().headingLevel() and cursor.atBlockEnd():
            cursor.insertBlock(QTextBlockFormat(), QTextCharFormat())
            self._host.setTextCursor(cursor)
            self.set_heading(0)
            return True
        if cursor.blockFormat().marker() == Marker.Checked and cursor.atBlockEnd():
            # A new checklist entry starts unchecked
            cursor.insertBlock()
            fmt = cursor.blockFormat()
            fmt.setMarker(Marker.Unchecked)
            cursor.setBlockFormat(fmt)
            self._host.setTextCursor(cursor)
            return True
        return False

    # State ----------------------------------------------------------------------------

    def get_current_format(self) -> Dict[str, Any]:
        """Format at the cursor, for the toolbar."""
        cursor = self._host.textCursor()
        fmt = cursor.charFormat()
        font = fmt.font()
        size = fmt.fontPointSize() or self._host.document().defaultFont().pointSizeF()
        families = fmt.fontFamilies()
        family = families[0] if families else self._host.document().defaultFont().family()
        has_background = fmt.background().style() != Qt.BrushStyle.NoBrush
        has_foreground = fmt.foreground().style() != Qt.BrushStyle.NoBrush
        return {
            "font_family": family,
            "font_size": round(size) if size > 0 else 11,
            "bold": font.weight() >= QFont.Weight.Bold,
            "italic": font.italic(),
            "underline": font.underline(),
            "strikethrough": font.strikeOut(),
            "text_color": fmt.foreground().color() if has_foreground else None,
            "highlight_color": fmt.background().color() if has_background else None,
            "alignment": cursor.blockFormat().alignment(),
            "heading": cursor.blockFormat().headingLevel(),
        }


def embed_images(document: QTextDocument, html: str) -> str:
    """
    Replace pictures that only exist as in-memory resources by data URIs.
    Pasted pictures arrive as such resources and would be lost on saving.
    """
    def replace(match: re.Match) -> str:
        name = match.group(1)
        if name.startswith("data:"):
            return match.group(0)
        resource = document.resource(QTextDocument.ResourceType.ImageResource, QUrl(name))
        if hasattr(resource, "toImage"):
            resource = resource.toImage()
        if isinstance(resource, QImage) and not resource.isNull():
            return f'src="{image_to_data_uri(resource)}"'
        return match.group(0)

    return re.sub(r'src="([^"]+)"', replace, html)
