"""
Annotation Toolbar

Toolbar for annotation and drawing tools, used by the PDF viewer and the
whiteboard. It shows and changes the shared ToolState.
"""

from __future__ import annotations
from typing import Dict, Optional

from PyQt6.QtCore import QSize, Qt, pyqtSignal
from PyQt6.QtGui import QAction, QColor, QIcon, QPainter, QPen, QPixmap
from PyQt6.QtWidgets import QLabel, QMenu, QSpinBox, QToolBar, QToolButton, QWidget

from ui.color_button import ColorButton
from ui.tool_state import SHAPES, ToolState

# Tools with a fill color; for all others the fill button is switched off
FILLED_TOOLS = ("rectangle", "ellipse", "note", "select")


def pen_icon(color: QColor, marker: bool) -> QIcon:
    """A short stroke in the color of the pen."""
    pixmap = QPixmap(36, 36)
    pixmap.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    cap = Qt.PenCapStyle.FlatCap if marker else Qt.PenCapStyle.RoundCap
    for width, shade in ((17 if marker else 9, QColor(150, 150, 150, 170)), (14 if marker else 6, color)):
        painter.setPen(QPen(shade, width, Qt.PenStyle.SolidLine, cap))
        painter.drawLine(8, 27, 28, 9)
    painter.end()
    return QIcon(pixmap)


class AnnotationToolBar(QToolBar):
    """
    Annotation toolbar with drawing and annotation tools.
    
    Signals:
        clear_all_requested: Emitted when clear all is clicked
        drawings_visibility_toggled: Emitted when drawings are shown or hidden
        view_refresh_requested: Something changed that needs a repaint
    """
    
    clear_all_requested = pyqtSignal()
    drawings_visibility_toggled = pyqtSignal(bool)
    view_refresh_requested = pyqtSignal()
    
    def __init__(self, tools: ToolState, parent: Optional[QWidget] = None):
        super().__init__("Annotation Toolbar", parent)
        self.setObjectName("AnnotationToolBar")
        self.setFloatable(False)
        self._tools = tools
        self._actions: Dict[str, QAction] = {}
        self._setup_tools()
        self._setup_properties()
        tools.tool_changed.connect(self._show_tool)
        tools.style_changed.connect(lambda _: self._show_style())
        self._show_tool(tools.tool)
    
    def _add_tool(self, name: str, text: str, tip: str) -> None:
        action = QAction(text, self)
        action.setCheckable(True)
        action.setToolTip(tip)
        action.triggered.connect(lambda: self._select(name))
        self._actions[name] = action
        self.addAction(action)
    
    def _add_menu_button(self, text: str, tip: str, tool: str) -> QToolButton:
        button = QToolButton()
        button.setText(text)
        button.setCheckable(True)
        button.setPopupMode(QToolButton.ToolButtonPopupMode.MenuButtonPopup)
        button.setToolTip(tip)
        button.setMenu(QMenu(button))
        button.clicked.connect(lambda: self._select(tool or self._shape))
        self.addWidget(button)
        return button
    
    def _setup_tools(self) -> None:
        self._add_tool("select", "Select", "Select, move and edit; select text in PDFs (V)")
        self._add_tool("hand", "Hand", "Move the view (H, or hold Space)")
        self.addSeparator()
        self._add_tool("draw", "Draw", "Freehand drawing (D)\nShift: straight line")
        self._add_tool("highlighter", "Highlighter", "Text marker (M)\nMarks selected text directly")
        
        self._pen_buttons = []
        for index in range(len(self._tools.pens)):
            button = QToolButton()
            button.setAutoRaise(True)
            button.setIconSize(QSize(18, 18))
            button.clicked.connect(lambda _=False, i=index: self._tools.use_pen(i))
            button.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
            button.customContextMenuRequested.connect(lambda pos, i=index: self._pen_menu(i, pos))
            self.addWidget(button)
            self._pen_buttons.append(button)
        self._show_pens()
        self._tools.pens_changed.connect(self._show_pens)
        
        self._shape = "rectangle"
        self._shape_button = self._add_menu_button(
            "Shape", "Shapes: rectangle (R), ellipse (O), line (L), arrow (A)\nShift: square, circle or fixed angles", ""
        )
        for name in SHAPES:
            self._shape_button.menu().addAction(name.capitalize(), lambda n=name: self._select(n))
        self._add_tool("text", "Text", "Write text (T)")
        self._add_tool("note", "Note", "Add a sticky note (N)")
        self._add_tool("snip", "Snip", "Cut out a part of the page: copy it or send it to a whiteboard (S)")
        self._add_tool("connector", "Connect", "Connect two items on a whiteboard with an arrow (C)")
        self.addSeparator()
        
        self._eraser_button = self._add_menu_button("Eraser", "Erase drawings (E)", "eraser")
        self._erase_whole = self._eraser_button.menu().addAction("Erase Whole Drawings", lambda: self._set_partial(False))
        self._erase_part = self._eraser_button.menu().addAction("Erase Only What Is Touched", lambda: self._set_partial(True))
        for action in (self._erase_whole, self._erase_part):
            action.setCheckable(True)
        self._erase_whole.setChecked(True)
        
        self._lens_button = self._add_menu_button("Lens", "Magnifier lens tool - shows split view with zoom (Z)", "lens")
        for zoom in (2, 3, 4, 5, 8):
            self._lens_button.menu().addAction(f"{zoom}x Zoom", lambda z=zoom: self._set_lens(z))
    
    def _setup_properties(self) -> None:
        self.addSeparator()
        self.addWidget(QLabel("Stroke:"))
        self._stroke_button = ColorButton(QColor(255, 0, 0))
        self._stroke_button.setToolTip("Color of the current tool, or of the selection")
        self._stroke_button.color_changed.connect(self._tools.set_stroke)
        self.addWidget(self._stroke_button)
        
        self.addWidget(QLabel("Fill:"))
        self._fill_button = ColorButton(QColor(255, 255, 0, 128), allow_none=True)
        self._fill_button.setToolTip("Fill color of shapes and notes")
        self._fill_button.color_changed.connect(self._tools.set_fill)
        self.addWidget(self._fill_button)
        
        self._width_label = QLabel("Width:")
        self.addWidget(self._width_label)
        self._width_spin = QSpinBox()
        self._width_spin.setRange(1, 96)
        self._width_spin.setKeyboardTracking(False)
        self._width_spin.setToolTip("Stroke width, or font size for text")
        self._width_spin.valueChanged.connect(self._tools.set_width)
        self.addWidget(self._width_spin)
        self.addSeparator()
        
        clear = QAction("Clear All", self)
        clear.setToolTip("Clear all drawings on the current page or whiteboard")
        clear.triggered.connect(self.clear_all_requested)
        self.addAction(clear)
        self.addSeparator()
        
        self._show_drawings = QAction("Show Drawings", self)
        self._show_drawings.setCheckable(True)
        self._show_drawings.setChecked(True)
        self._show_drawings.setToolTip("Show or hide all drawings")
        self._show_drawings.toggled.connect(self._on_visibility)
        self.addAction(self._show_drawings)
        self.addSeparator()
        
        self._lens_enabled = QAction("Lens Enabled", self)
        self._lens_enabled.setCheckable(True)
        self._lens_enabled.setChecked(True)
        self._lens_enabled.setToolTip("Enable or disable lens tool")
        self._lens_enabled.toggled.connect(self._on_lens_enabled)
        self.addAction(self._lens_enabled)
    
    def _show_pens(self) -> None:
        for index, (button, pen) in enumerate(zip(self._pen_buttons, self._tools.pens)):
            button.setIcon(pen_icon(QColor(pen["stroke"]), pen["tool"] == "highlighter"))
            kind = "Highlighter" if pen["tool"] == "highlighter" else "Pen"
            button.setToolTip(f"{kind} {index + 1}, width {pen['width']} ({index + 1})\nRight-click to replace it")
    
    def _pen_menu(self, index: int, pos) -> None:
        menu = QMenu(self)
        action = menu.addAction("Keep the Current Pen Here", lambda: self._tools.store_pen(index))
        action.setEnabled(self._tools.tool in ("draw", "highlighter"))
        menu.exec(self._pen_buttons[index].mapToGlobal(pos))
    
    def _select(self, tool: str) -> None:
        self._tools.set_tool(tool)
        self._show_tool(tool)  # also when clicking the active tool would uncheck it
    
    def _set_partial(self, partial: bool) -> None:
        self._tools.partial_eraser = partial
        self._erase_whole.setChecked(not partial)
        self._erase_part.setChecked(partial)
        self._select("eraser")
    
    def _set_lens(self, zoom: int) -> None:
        self._tools.lens_zoom = float(zoom)
        self._lens_button.setText(f"Lens {zoom}x")
        self._select("lens")
        self.view_refresh_requested.emit()
    
    def _on_visibility(self, visible: bool) -> None:
        self._tools.drawings_visible = visible
        self.drawings_visibility_toggled.emit(visible)
    
    def _on_lens_enabled(self, enabled: bool) -> None:
        self._lens_button.setEnabled(enabled)
        if not enabled and self._tools.tool == "lens":
            self._tools.set_tool("select")
    
    def _show_tool(self, tool: str) -> None:
        for name, action in self._actions.items():
            action.setChecked(name == tool)
        if tool in SHAPES:
            self._shape = tool
            self._shape_button.setText(tool.capitalize())
        self._shape_button.setChecked(tool in SHAPES)
        self._eraser_button.setChecked(tool == "eraser")
        self._lens_button.setChecked(tool == "lens")
        self._show_style()
    
    def _show_style(self) -> None:
        tool = self._tools.tool
        self._stroke_button.color = self._tools.stroke()
        self._fill_button.color = self._tools.fill()
        self._fill_button.setEnabled(tool in FILLED_TOOLS)
        self._width_label.setText("Size:" if tool in ("text", "note") else "Width:")
        self._width_spin.blockSignals(True)
        self._width_spin.setValue(self._tools.width())
        self._width_spin.blockSignals(False)
    
    def set_board_mode(self, is_board: bool) -> None:
        """Offer only the tools that work on what is currently open."""
        self._actions["connector"].setVisible(is_board)
        self._actions["snip"].setVisible(not is_board)
        self._lens_button.setEnabled(not is_board and self._lens_enabled.isChecked())
        self._lens_enabled.setEnabled(not is_board)
