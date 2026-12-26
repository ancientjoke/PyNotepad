"""
Tool State

The drawing tool, colors and widths currently chosen in the toolbar. All
editors read from this one object, so the PDF viewer and the whiteboard always
agree with what the toolbar shows. Each tool remembers its own color and width.
"""

from __future__ import annotations
from typing import Dict

from PyQt6.QtCore import QObject, QSettings, pyqtSignal
from PyQt6.QtGui import QColor

from core.ink import color_str

SHAPES = ("rectangle", "ellipse", "line", "arrow")
STYLE_GROUPS = {tool: "shape" for tool in SHAPES}

DEFAULTS: Dict[str, Dict] = {
    "draw": {"stroke": "#ffff0000", "fill": "#00000000", "width": 2},
    "highlighter": {"stroke": "#80ffeb00", "fill": "#00000000", "width": 16},
    "shape": {"stroke": "#ffff0000", "fill": "#80ffff00", "width": 2},
    # An empty text color means: readable on whatever is behind it
    "text": {"stroke": "", "fill": "#00000000", "width": 16},
    "note": {"stroke": "#ff1e1e1e", "fill": "#fffff2a8", "width": 14},
    "connector": {"stroke": "#ff4aa3ff", "fill": "#00000000", "width": 2},
}


# Ready-made pens on the keys 1 to 5
DEFAULT_PENS = (
    {"tool": "draw", "stroke": "#ffff0000", "width": 2},
    {"tool": "draw", "stroke": "#ff1e66f5", "width": 2},
    {"tool": "draw", "stroke": "#ff1e1e1e", "width": 3},
    {"tool": "highlighter", "stroke": "#80ffeb00", "width": 16},
    {"tool": "highlighter", "stroke": "#8072e07a", "width": 16},
)


class ToolState(QObject):
    """
    Signals:
        tool_changed: Another tool was selected (tool name)
        style_changed: Color, fill or width of the current tool changed (property)
        pens_changed: A ready-made pen was replaced
    """

    pens_changed = pyqtSignal()

    tool_changed = pyqtSignal(str)
    style_changed = pyqtSignal(str)

    def __init__(self):
        super().__init__()
        self.tool = "draw"
        self.lens_zoom = 3.0
        self.drawings_visible = True
        self.partial_eraser = False
        self.dark_pages = QSettings().value("Pdf/dark", False) in (True, "true", 1)
        self._styles = {group: dict(style) for group, style in DEFAULTS.items()}
        self.pens = [dict(pen) for pen in DEFAULT_PENS]
        pens = QSettings().value("Tools/pens")
        if isinstance(pens, list) and len(pens) == len(DEFAULT_PENS):
            self.pens = [{**default, **pen} for default, pen in zip(DEFAULT_PENS, pens) if isinstance(pen, dict)]
        saved = QSettings().value("Tools/styles")
        if isinstance(saved, dict):
            for group, style in saved.items():
                if group in self._styles and isinstance(style, dict):
                    self._styles[group].update({k: v for k, v in style.items() if k in ("stroke", "fill", "width")})

    def save(self) -> None:
        QSettings().setValue("Tools/styles", self._styles)
        QSettings().setValue("Tools/pens", self.pens)

    def use_pen(self, index: int) -> None:
        """Switch to a ready-made pen."""
        pen = self.pens[index]
        # Set the style first: nothing that is selected right now should change color
        self._styles[STYLE_GROUPS.get(pen["tool"], pen["tool"])].update(stroke=pen["stroke"], width=int(pen["width"]))
        if self.tool == pen["tool"]:
            self.tool_changed.emit(self.tool)
        else:
            self.set_tool(pen["tool"])

    def store_pen(self, index: int) -> bool:
        """Keep the current pen or highlighter. False if another tool is selected."""
        if self.tool not in ("draw", "highlighter"):
            return False
        self.pens[index] = {"tool": self.tool, "stroke": self.style()["stroke"], "width": self.width()}
        self.pens_changed.emit()
        return True

    def set_tool(self, tool: str) -> None:
        if tool != self.tool:
            self.tool = tool
            self.tool_changed.emit(tool)

    def style(self, tool: str = "") -> Dict:
        tool = tool or self.tool
        return self._styles.get(STYLE_GROUPS.get(tool, tool), self._styles["draw"])

    def stroke(self, tool: str = "") -> QColor:
        return QColor(self.style(tool)["stroke"] or "#ff1e1e1e")

    def fill(self, tool: str = "") -> QColor:
        return QColor(self.style(tool)["fill"])

    def width(self, tool: str = "") -> int:
        return int(self.style(tool)["width"])

    def set_stroke(self, color: QColor) -> None:
        self.style()["stroke"] = color_str(color)
        self.style_changed.emit("stroke")

    def set_fill(self, color: QColor) -> None:
        self.style()["fill"] = color_str(color)
        self.style_changed.emit("fill")

    def set_width(self, width: int) -> None:
        self.style()["width"] = int(width)
        self.style_changed.emit("width")
