"""
Main Window

Brings the editors, side panels, toolbars and menus together. Every tab is an
EditorBase; commands go to the active one. Panels are docks, so the layout can
be rearranged freely, saved under a name and reset.
"""

from __future__ import annotations
import json
import sqlite3
from datetime import date
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from PyQt6.QtCore import QRectF, QSettings, Qt, QTimer, pyqtSignal
from PyQt6.QtGui import QAction, QGuiApplication, QKeySequence
from PyQt6.QtWidgets import (
    QApplication,
    QDialog,
    QDockWidget,
    QFileDialog,
    QInputDialog,
    QLabel,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMenu,
    QMessageBox,
    QProgressDialog,
    QPushButton,
    QStackedWidget,
    QStatusBar,
    QTextBrowser,
    QToolBar,
    QVBoxLayout,
    QWidget,
)

import updater
from core.filetypes import BOARD, BOARD_SUFFIX, IMAGE, NOTE, OPEN_FILTER, PDF, kind_of, looks_like_text
from core.pdf_session import create_notebook, write_atomic
from services.library_service import remap_path, unique_path, valid_name
from services.shell_service import RUNNABLE, RunError, open_external, run_command
from ui import motion
from ui.annotation_toolbar import AnnotationToolBar
from ui.board_toolbar import BoardToolBar
from ui.board_widget import BoardWidget
from ui.code_widget import CodeWidget
from ui.dialogs.equation_dialog import EquationDialog
from ui.dialogs.history_dialog import HistoryDialog
from ui.dialogs.quick_open import QuickOpenDialog
from ui.dialogs.replace_dialog import ReplaceDialog
from ui.dialogs.search_dialog import SearchDialog
from ui.dialogs.settings_dialog import SettingsDialog
from ui.dialogs.update_dialog import UpdateDialog
from ui.document_panel import DocumentPanel
from ui.editor_base import DraftMixin
from ui.latex import LatexUnavailable, render_latex
from ui.library_panel import LibraryPanel, show_in_file_manager
from ui.presentation import BoardPresentation, PdfPresentation
from ui.tab_area import TabArea
from ui.terminal_panel import TerminalPanel
from ui.theme import THEMES, apply_theme, bold_label
from ui.toolbar import MainToolBar
from ui.viewer_widget import ViewerWidget
from ui.writer_toolbar import WriterToolBar
from ui.writer_widget import WriterWidget, insert_link_dialog

# Raised when panels or toolbars change, so an old saved layout is not applied
LAYOUT_VERSION = 3
PAPER_STYLES = ("Lined", "Grid", "Dots", "Blank")
CODE_TEMPLATES = {
    ".py": "",
    ".c": "#include <stdio.h>\n\nint main(void)\n{\n    printf(\"Hello, world!\\n\");\n    return 0;\n}\n",
}
SHORTCUT_HINTS = (
    ("Mouse", (
        ("Ctrl + wheel", "Zoom"), ("Shift + wheel", "Scroll sideways"),
        ("Middle button or Space + drag", "Move the view"), ("Double-click a note", "Edit it"),
        ("Double-click a PDF on a whiteboard", "Edit it; Esc goes back"),
        ("Double-click empty whiteboard", "New note"), ("Alt + drag", "Move a card without what lies on it"),
        ("Ctrl + drag", "Move without lining up with other cards"),
        ("Back and forward buttons", "Go to the previous or next place"),
        ("Shift while drawing", "Straight lines, squares and circles"),
        ("Middle-click a tab", "Close it"), ("Double-click an error in the terminal", "Go to that line"),
    )),
    ("Writing", (
        ("# or ## and Space", "Heading"), ("- and Space", "Bullet list"), ("1. and Space", "Numbered list"),
        ("[] and Space", "Checklist"), ("Tab / Shift+Tab in lists", "Change the level"),
        ("Ctrl + click a link", "Open it"),
    )),
)


class MainWindow(QMainWindow):
    """
    Main application window.
    
    Signals:
        document_opened: Emitted when a document is opened (path)
        document_closed: Emitted when a document is closed (path)
    """
    
    document_opened = pyqtSignal(str)
    document_closed = pyqtSignal(str)
    
    def __init__(self, services: Dict[str, Any], parent: Optional[QWidget] = None):
        super().__init__(parent)
        self._services = services
        self._services["create_editor"] = self._create_hosted_editor
        self._library = services["library"]
        self._tools = services["tools"]
        self._settings = QSettings()
        self._closed: List[str] = []
        self._run_arguments: Dict[str, str] = {}
        self._last_board: Optional[BoardWidget] = None
        self._back: List[Dict[str, Any]] = []
        self._forward: List[Dict[str, Any]] = []
        self._place: Optional[Dict[str, Any]] = None
        self._presentation: Optional[QWidget] = None
        self._replace_dialog: Optional[ReplaceDialog] = None
        self._search_dialog: Optional[SearchDialog] = None
        self._shutting_down = False
        self.restart_requested = False
        self._sync_timer = QTimer(self)
        self._sync_timer.setSingleShot(True)
        self._sync_timer.timeout.connect(self._sync_ui)
        
        self.setAcceptDrops(True)
        self.setDockNestingEnabled(True)
        self.setAnimated(motion.enabled())
        self._setup_ui()
        self._create_toolbars()
        self._create_menus()
        self._create_statusbar()
        self._connect_signals()
        self._default_layout = self.saveState(LAYOUT_VERSION)
        self._restore_state()
        self._sync_ui()
    
    # ------------------------------------------------------------------
    # Construction
    # ------------------------------------------------------------------
    
    def _setup_ui(self) -> None:
        self._tabs = TabArea()
        self._center = QStackedWidget()
        self._center.addWidget(self._build_start_page())
        self._center.addWidget(self._tabs)
        self.setCentralWidget(self._center)
        
        self._library_panel = LibraryPanel(self._services)
        self._document_panel = DocumentPanel()
        self._terminal = TerminalPanel()
        areas = Qt.DockWidgetArea
        self._library_dock = self._add_dock("Library", self._library_panel, areas.LeftDockWidgetArea)
        self._document_dock = self._add_dock("Document", self._document_panel, areas.RightDockWidgetArea)
        self._terminal_dock = self._add_dock("Terminal", self._terminal, areas.BottomDockWidgetArea)
        self._library_panel.setMinimumWidth(180)
        self._document_panel.setMinimumWidth(215)
        self._document_dock.hide()
        self._terminal_dock.hide()
        self.resizeDocks([self._library_dock], [250], Qt.Orientation.Horizontal)
        self.resizeDocks([self._terminal_dock], [240], Qt.Orientation.Vertical)
        # The terminal goes under the documents, not under the side panels
        self.setCorner(Qt.Corner.BottomLeftCorner, areas.LeftDockWidgetArea)
        self.setCorner(Qt.Corner.BottomRightCorner, areas.RightDockWidgetArea)
    
    def _add_dock(self, title: str, widget: QWidget, area: Qt.DockWidgetArea) -> QDockWidget:
        dock = QDockWidget(title, self)
        dock.setObjectName(f"{title}Dock")
        dock.setWidget(widget)
        self.addDockWidget(area, dock)
        return dock
    
    def _build_start_page(self) -> QWidget:
        """Shown while nothing is open."""
        page = QWidget()
        outer = QVBoxLayout(page)
        column = QWidget()
        column.setFixedWidth(440)
        outer.addStretch()
        outer.addWidget(column, 0, Qt.AlignmentFlag.AlignHCenter)
        outer.addStretch()
        layout = QVBoxLayout(column)
        title = bold_label("Drop PDFs, documents or folders here", 14)
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        title.setMargin(12)
        layout.addWidget(title)
        for text, slot in (
            ("Open Files...", self._on_open), ("Open Folder...", self._on_open_folder),
            ("New Whiteboard", lambda: self.new_board()), ("New Document", lambda: self.new_document()),
            ("New Python File", lambda: self.new_code(".py")), ("New C File", lambda: self.new_code(".c")),
        ):
            button = QPushButton(text)
            button.clicked.connect(lambda _=False, s=slot: s())
            layout.addWidget(button)
        self._start_label = bold_label("Continue with")
        self._start_label.setMargin(8)
        layout.addWidget(self._start_label)
        self._start_recent = QListWidget()
        self._start_recent.itemActivated.connect(lambda item: self.open_path(item.data(Qt.ItemDataRole.UserRole)))
        self._start_recent.itemClicked.connect(lambda item: self.open_path(item.data(Qt.ItemDataRole.UserRole)))
        layout.addWidget(self._start_recent)
        return page
    
    def _fill_start_page(self) -> None:
        recent = self._library.recent(7)
        self._start_recent.clear()
        for path in recent:
            item = QListWidgetItem(f"{path.name}    {path.parent.name}")
            item.setData(Qt.ItemDataRole.UserRole, str(path))
            item.setToolTip(str(path))
            self._start_recent.addItem(item)
        row = self._start_recent.sizeHintForRow(0) if recent else 0
        self._start_recent.setFixedHeight(row * len(recent) + 8)
        self._start_recent.setVisible(bool(recent))
        self._start_label.setVisible(bool(recent))
    
    def _add_action(
        self, menu: QMenu, text: str, slot: Callable, shortcut: Any = None,
        checkable: bool = False, enabled_for: str = "",
    ) -> QAction:
        """
        Add a menu entry. `enabled_for` names when it is available: any, pdf,
        board, code, text (documents and code), zoom, find or print.
        """
        action = QAction(text, self)
        if shortcut is not None:
            action.setShortcuts(shortcut if isinstance(shortcut, list) else QKeySequence.keyBindings(shortcut)
                                if isinstance(shortcut, QKeySequence.StandardKey) else [QKeySequence(shortcut)])
        action.setCheckable(checkable)
        if checkable:
            action.triggered.connect(lambda checked: slot(checked))
        else:
            action.triggered.connect(lambda: slot())
        menu.addAction(action)
        if enabled_for:
            self._conditional.append((action, enabled_for))
        return action
    
    def _create_menus(self) -> None:
        self._conditional: List[Tuple[QAction, str]] = []
        bar = self.menuBar()
        self._create_file_menu(bar.addMenu("&File"))
        self._create_edit_menu(bar.addMenu("&Edit"))
        self._create_view_menu(bar.addMenu("&View"))
        self._create_document_menu(bar.addMenu("&Document"))
        self._create_tools_menu(bar.addMenu("&Tools"))
        self._create_run_menu(bar.addMenu("&Run"))
        help_menu = bar.addMenu("&Help")
        self._add_action(help_menu, "&Keyboard Shortcuts", self._on_shortcuts, "F1")
        if updater.running is not None:  # only the .exe can be updated from inside
            self._add_action(help_menu, "&Update...", self._on_update)
        self._add_action(help_menu, "&About", self._on_about)
        self._add_action(help_menu, "About &Qt", QApplication.aboutQt)
    
    def _create_file_menu(self, menu: QMenu) -> None:
        keys = QKeySequence.StandardKey
        new_menu = menu.addMenu("&New")
        self._add_action(new_menu, "&Document", self.new_document, "Ctrl+N")
        self._add_action(new_menu, "&Whiteboard", self.new_board, "Ctrl+Shift+N")
        self._add_action(new_menu, "Today's &Note", self.open_daily_note, "Ctrl+Alt+D")
        notebook_menu = new_menu.addMenu("&Notebook (PDF)")
        for style in PAPER_STYLES:
            self._add_action(notebook_menu, f"{style} Paper...", lambda s=style: self.new_notebook(s.lower()))
        new_menu.addSeparator()
        self._add_action(new_menu, "&Python File", lambda: self.new_code(".py"), "Ctrl+Alt+P")
        self._add_action(new_menu, "&C File", lambda: self.new_code(".c"), "Ctrl+Alt+C")
        self._add_action(new_menu, "&Text File", lambda: self.new_code(".txt"))
        menu.addSeparator()
        self._add_action(menu, "&Open...", self._on_open, keys.Open)
        self._add_action(menu, "Open &Folder...", self._on_open_folder, "Ctrl+Shift+O")
        self._add_action(menu, "&Quick Open...", self._on_quick_open, "Ctrl+K")
        self._recent_menu = menu.addMenu("Open &Recent")
        self._recent_menu.aboutToShow.connect(self._fill_recent_menu)
        self._action_reopen = self._add_action(menu, "Reopen Closed &Tab", self._on_reopen_closed, "Ctrl+Shift+T")
        menu.addSeparator()
        self._action_save = self._add_action(menu, "&Save", self._on_save, keys.Save, enabled_for="any")
        self._add_action(menu, "Save &As...", self._on_save_as, "Ctrl+Shift+S", enabled_for="any")
        self._add_action(menu, "Save A&ll", self._on_save_all, "Ctrl+Alt+S", enabled_for="any")
        menu.addSeparator()
        self._add_action(menu, "Add to &Collection...", self._on_add_to_collection, "Ctrl+Shift+C", enabled_for="file")
        self._add_action(menu, "Add to W&hiteboard", self._on_add_to_board, "Ctrl+Shift+B", enabled_for="file")
        self._add_action(menu, "Show in Fol&der", self._on_show_in_folder, enabled_for="file")
        self._add_action(menu, "&Version History...", self._on_history, enabled_for="versioned")
        menu.addSeparator()
        self._add_action(menu, "&Export...", self._on_export, "Ctrl+E", enabled_for="any")
        self._add_action(menu, "&Print...", self._on_print, keys.Print, enabled_for="print")
        menu.addSeparator()
        self._add_action(menu, "&Back Up Everything...", self._on_backup)
        self._add_action(menu, "Restore a Back&up...", self._on_restore_backup)
        self._add_action(menu, "Se&ttings...", self._on_settings, "Ctrl+,")
        menu.addSeparator()
        self._add_action(menu, "&Close", self._on_close_tab, keys.Close, enabled_for="any")
        self._add_action(menu, "Close All", self._on_close_all, enabled_for="any")
        self._add_action(menu, "E&xit", self.close, keys.Quit)
    
    def _create_edit_menu(self, menu: QMenu) -> None:
        keys = QKeySequence.StandardKey
        self._action_undo = self._add_action(menu, "&Undo", lambda: self._call("undo"), keys.Undo)
        self._action_redo = self._add_action(menu, "&Redo", lambda: self._call("redo"), keys.Redo)
        menu.addSeparator()
        self._add_action(menu, "Cu&t", lambda: self._call("cut"), keys.Cut, enabled_for="any")
        self._add_action(menu, "&Copy", lambda: self._call("copy"), keys.Copy, enabled_for="any")
        self._add_action(menu, "&Paste", lambda: self._call("paste"), keys.Paste, enabled_for="any")
        self._add_action(menu, "Select &All", lambda: self._call("select_all"), keys.SelectAll, enabled_for="any")
        self._add_action(menu, "&Duplicate", self._on_duplicate, "Ctrl+D", enabled_for="board code")
        board = menu.addMenu("&Whiteboard Items")
        for text, method, shortcut in (
            ("Group", "group_selection", "Ctrl+Alt+G"), ("Ungroup", "ungroup_selection", "Ctrl+Alt+Shift+G"),
            ("Lock or Unlock", "toggle_lock", "Ctrl+Shift+L"),
        ):
            self._add_action(board, text, lambda m=method: self._call(m), shortcut, enabled_for="board")
        menu.addSeparator()
        self._add_action(menu, "&Find...", self._on_find, keys.Find, enabled_for="find")
        self._add_action(menu, "Find &Next", lambda: self._main_toolbar.find_again(), "F3", enabled_for="find")
        self._add_action(
            menu, "Find Pre&vious", lambda: self._main_toolbar.find_again(True), "Shift+F3", enabled_for="find"
        )
        self._add_action(menu, "R&eplace...", self._on_replace, "Ctrl+H", enabled_for="text")
        self._add_action(menu, "Search in All F&iles...", lambda: self.search_files(), "Ctrl+Shift+F")
        menu.addSeparator()
        
        code = menu.addMenu("C&ode")
        for text, method, shortcut in (
            ("Toggle Comment", lambda e: e.toggle_comment(), "Ctrl+/"),
            ("Indent", lambda e: e.shift_lines(1), "Ctrl+]"),
            ("Unindent", lambda e: e.shift_lines(-1), "Ctrl+["),
            ("Move Lines Up", lambda e: e.move_lines(-1), "Ctrl+Shift+Up"),
            ("Move Lines Down", lambda e: e.move_lines(1), "Ctrl+Shift+Down"),
            ("Delete Lines", lambda e: e.delete_lines(), "Ctrl+Shift+K"),
            ("Upper Case", lambda e: e.change_case(True), "Ctrl+Shift+U"),
            ("Lower Case", lambda e: e.change_case(False), "Ctrl+Alt+U"),
            ("Remove Trailing Spaces", lambda e: e.trim_trailing_spaces(), None),
        ):
            self._add_action(code, text, lambda m=method: self._code_command(m), shortcut, enabled_for="code")
        code.addSeparator()
        indentation = code.addMenu("Indentation")
        for text, width, tabs in (
            ("2 Spaces", 2, False), ("4 Spaces", 4, False), ("8 Spaces", 8, False),
            ("Tabs (4 wide)", 4, True), ("Tabs (8 wide)", 8, True),
        ):
            self._add_action(indentation, text, lambda w=width, t=tabs: self._set_indentation(w, t))
        self._action_wrap = self._add_action(code, "Word Wrap", self._set_word_wrap, "Alt+Z", checkable=True)
        self._action_wrap.setChecked(self._flag("Code/word_wrap", False))
        self._action_whitespace = self._add_action(code, "Show Spaces and Tabs", self._set_whitespace, checkable=True)
        self._action_whitespace.setChecked(self._flag("Code/whitespace", False))
    
    def _create_view_menu(self, menu: QMenu) -> None:
        keys = QKeySequence.StandardKey
        zoom_in = QKeySequence.keyBindings(keys.ZoomIn) + [QKeySequence("Ctrl+=")]
        self._add_action(menu, "Zoom &In", lambda: self._call("zoom_in"), zoom_in, enabled_for="zoom")
        self._add_action(menu, "Zoom &Out", lambda: self._call("zoom_out"), keys.ZoomOut, enabled_for="zoom")
        self._add_action(menu, "&Reset Zoom", lambda: self._call("zoom_reset"), "Ctrl+0", enabled_for="zoom")
        self._add_action(menu, "Fit &Width", lambda: self._call("fit_width"), "Ctrl+Shift+W", enabled_for="pdf board")
        self._add_action(menu, "Fit &Page", lambda: self._call("fit_page"), "Ctrl+Shift+P", enabled_for="pdf board")
        menu.addSeparator()
        self._add_action(menu, "Rotate &Left", lambda: self._viewer_call("rotate", -90), "Ctrl+L", enabled_for="pdf")
        self._add_action(menu, "Rotate &Right", lambda: self._viewer_call("rotate", 90), "Ctrl+R", enabled_for="pdf")
        self._action_single_page = self._add_action(
            menu, "&Single Page View", self._on_single_page, "Ctrl+1", checkable=True, enabled_for="pdf"
        )
        menu.addSeparator()
        
        panels = menu.addMenu("&Panels")
        for dock, shortcut in (
            (self._library_dock, "F9"), (self._document_dock, "F10"), (self._terminal_dock, "Ctrl+`"),
        ):
            action = dock.toggleViewAction()
            action.setShortcut(shortcut)
            panels.addAction(action)
        panels.addSeparator()
        self._toolbar_actions: Dict[QToolBar, QAction] = {}
        for toolbar in (self._main_toolbar, self._annotation_toolbar, self._board_toolbar, self._writer_toolbar):
            action = self._add_action(
                panels, toolbar.windowTitle(), lambda on, t=toolbar: self._set_toolbar_wanted(t, on), checkable=True
            )
            action.setChecked(self._flag(f"Toolbars/{toolbar.objectName()}", True))
            self._toolbar_actions[toolbar] = action
        
        self._layout_menu = menu.addMenu("La&yout")
        self._layout_menu.aboutToShow.connect(self._fill_layout_menu)
        self._add_action(menu, "&Move to Other View", self._on_move_to_other_view, "Ctrl+Alt+M", enabled_for="any")
        self._action_stacked = self._add_action(
            menu, "Stack Views on Top of Each Other", self._on_stack_views, checkable=True
        )
        self._action_stacked.setChecked(self._flag("Layout/stacked", False))
        self._on_stack_views(self._action_stacked.isChecked())
        self._add_action(menu, "Next Tab", lambda: self._tabs.step(1), "Ctrl+Tab", enabled_for="any")
        self._add_action(menu, "Previous Tab", lambda: self._tabs.step(-1), "Ctrl+Shift+Tab", enabled_for="any")
        menu.addSeparator()
        
        theme_menu = menu.addMenu("&Theme")
        self._theme_actions = {}
        for name in THEMES:
            action = self._add_action(theme_menu, name, lambda _on, n=name: self._set_theme(n), checkable=True)
            self._theme_actions[name] = action
        self._set_theme(self._settings.value("Theme", "System"))
        self._action_dark_pages = self._add_action(
            menu, "&Dark Pages", self._set_dark_pages, "Ctrl+Shift+D", checkable=True
        )
        self._action_dark_pages.setChecked(self._tools.dark_pages)
        self._action_smooth = self._add_action(menu, "Smooth &Transitions", self._set_motion, checkable=True)
        self._action_smooth.setChecked(motion.enabled())
        self._add_action(menu, "Pr&esent", self.present, "Shift+F11", enabled_for="pdf board")
        self._action_fullscreen = self._add_action(menu, "&Full Screen", self._on_fullscreen, "F11", checkable=True)
    
    def _create_document_menu(self, menu: QMenu) -> None:
        self._action_back = self._add_action(menu, "&Back", self.go_back, "Alt+Left")
        self._action_forward = self._add_action(menu, "F&orward", self.go_forward, "Alt+Right")
        menu.addSeparator()
        for text, method, shortcut in (
            ("&First Page", "go_to_first_page", QKeySequence.StandardKey.MoveToStartOfDocument),
            ("&Previous Page", "go_to_previous_page", "PgUp"), ("&Next Page", "go_to_next_page", "PgDown"),
            ("&Last Page", "go_to_last_page", QKeySequence.StandardKey.MoveToEndOfDocument),
        ):
            self._add_action(menu, text, lambda m=method: self._viewer_call(m), shortcut, enabled_for="pdf")
        menu.addSeparator()
        self._add_action(menu, "&Go to Page or Line...", self._on_go_to, "Ctrl+G", enabled_for="pdf code")
        self._add_action(menu, "Book&mark This Page...", lambda: self._viewer_call("toggle_bookmark"), "Ctrl+F2",
                         enabled_for="pdf")
        self._add_action(menu, "Next Bookmark", lambda: self._viewer_call("go_to_bookmark", 1), "F2",
                         enabled_for="pdf")
        self._add_action(menu, "Previous Bookmark", lambda: self._viewer_call("go_to_bookmark", -1), "Shift+F2",
                         enabled_for="pdf")
        menu.addSeparator()
        insert = menu.addMenu("&Insert Page")
        for style in ("Blank", "Lined", "Grid", "Dots"):
            self._add_action(insert, style, lambda s=style.lower(): self._viewer_call("insert_page", s), enabled_for="pdf")
        self._add_action(menu, "&Delete Page...", lambda: self._viewer_call("delete_page"), enabled_for="pdf")
        self._add_action(menu, "&Copy Notes as Text", self._on_copy_notes, enabled_for="pdf")
    
    def _create_tools_menu(self, menu: QMenu) -> None:
        self._tool_actions: Dict[str, QAction] = {}
        for text, tool, key in (
            ("&Select", "select", "V"), ("&Hand", "hand", "H"), ("&Draw", "draw", "D"),
            ("High&lighter", "highlighter", "M"), ("&Rectangle", "rectangle", "R"), ("Ell&ipse", "ellipse", "O"),
            ("Li&ne", "line", "L"), ("&Arrow", "arrow", "A"), ("&Text", "text", "T"), ("N&ote", "note", "N"),
            ("&Snip", "snip", "S"), ("&Connect", "connector", "C"), ("&Eraser", "eraser", "E"), ("Lens", "lens", "Z"),
        ):
            action = self._add_action(menu, text, lambda _on, t=tool: self._select_tool(t), key, checkable=True)
            # Plain letters must only work on documents, never in lists or input fields
            action.setShortcutContext(Qt.ShortcutContext.WidgetWithChildrenShortcut)
            self._tabs.addAction(action)
            self._tool_actions[tool] = action
        pens = menu.addMenu("&Pens")
        self._pen_actions = []
        for index in range(len(self._tools.pens)):
            action = self._add_action(pens, f"Pen {index + 1}", lambda i=index: self._tools.use_pen(i), str(index + 1))
            action.setShortcutContext(Qt.ShortcutContext.WidgetWithChildrenShortcut)
            self._tabs.addAction(action)
            self._pen_actions.append(action)
        menu.addSeparator()
        self._add_action(menu, "&Clear All Drawings", self._on_clear_drawings, enabled_for="pdf board")
    
    def _create_run_menu(self, menu: QMenu) -> None:
        self._add_action(menu, "&Run", self.run_file, "F5", enabled_for="code")
        self._add_action(menu, "Run in &Own Window", self.run_external, "Ctrl+F5", enabled_for="code")
        self._add_action(menu, "Run with &Arguments...", self._on_run_arguments, "Shift+F5", enabled_for="code")
        self._action_stop = self._add_action(menu, "&Stop", self._terminal.stop, "Ctrl+Pause")
        self._action_stop.setEnabled(False)
        menu.addSeparator()
        self._add_action(menu, "&Terminal in This Folder", self._on_terminal_here, "Ctrl+Alt+T")
        menu.addSeparator()
        self._add_action(menu, "&Python Interpreter...", lambda: self._choose_program("Code/python", "Python"))
        self._add_action(menu, "&C Compiler...", lambda: self._choose_program("Code/compiler", "C Compiler"))
    
    def _create_toolbars(self) -> None:
        self._main_toolbar = MainToolBar(self)
        self.addToolBar(self._main_toolbar)
        # The drawing tools get their own row, so that nothing hides behind the ">>" button
        self.addToolBarBreak()
        self._annotation_toolbar = AnnotationToolBar(self._tools, self)
        self.addToolBar(self._annotation_toolbar)
        self._writer_toolbar = WriterToolBar(self)
        self.addToolBar(self._writer_toolbar)
        self.addToolBarBreak()
        self._board_toolbar = BoardToolBar(self.current_board, lambda _board: self.present(), self)
        self.addToolBar(self._board_toolbar)
    
    def _create_statusbar(self) -> None:
        self._statusbar = QStatusBar()
        self.setStatusBar(self._statusbar)
        self._status_label = QLabel()
        self._statusbar.addWidget(self._status_label)
        self._save_label = QLabel()
        self._statusbar.addPermanentWidget(self._save_label)
        self._zoom_label = QLabel()
        self._statusbar.addPermanentWidget(self._zoom_label)
    
    def _connect_signals(self) -> None:
        self._tabs.current_changed.connect(self._on_tab_changed)
        self._tabs.close_requested.connect(self.close_tab)
        self._tabs.menu_requested.connect(self._show_tab_menu)
        
        panel = self._library_panel
        panel.open_requested.connect(lambda paths: [self.open_path(path) for path in paths])
        panel.board_requested.connect(self._put_on_board)
        panel.create_requested.connect(self._create_in_folder)
        panel.content_search_requested.connect(self.search_files)
        self._library.paths_moved.connect(self._on_paths_moved)
        self._library.paths_removed.connect(self._on_paths_removed)
        
        bar = self._main_toolbar
        bar.open_clicked.connect(self._on_open)
        bar.save_clicked.connect(self._on_save)
        bar.page_changed.connect(lambda page: self._viewer_call("go_to_page", page))
        bar.zoom_changed.connect(self._on_toolbar_zoom)
        bar.find_requested.connect(self._find)
        bar.find_closed.connect(self._close_find)
        for action, method, arguments in (
            (bar.get_first_action(), "go_to_first_page", ()), (bar.get_prev_action(), "go_to_previous_page", ()),
            (bar.get_next_action(), "go_to_next_page", ()), (bar.get_last_action(), "go_to_last_page", ()),
            (bar.get_rotate_left_action(), "rotate", (-90,)), (bar.get_rotate_right_action(), "rotate", (90,)),
        ):
            action.triggered.connect(lambda _=False, m=method, a=arguments: self._viewer_call(m, *a))
        bar.get_zoom_in_action().triggered.connect(lambda: self._call("zoom_in"))
        bar.get_zoom_out_action().triggered.connect(lambda: self._call("zoom_out"))
        
        self._annotation_toolbar.clear_all_requested.connect(self._on_clear_drawings)
        self._annotation_toolbar.drawings_visibility_toggled.connect(self._on_drawings_visibility)
        self._annotation_toolbar.view_refresh_requested.connect(self._refresh_viewers)
        self._tools.tool_changed.connect(self._show_tool)
        self._show_tool(self._tools.tool)
        self._writer_toolbar.command.connect(self._format)
        self._writer_toolbar.insert_requested.connect(self._insert)
        
        self._terminal.run_requested.connect(self.run_file)
        self._terminal.running_changed.connect(self._action_stop.setEnabled)
        self._terminal.location_activated.connect(self._go_to_source)
        QApplication.instance().applicationStateChanged.connect(self._on_application_state)
    
    def _flag(self, key: str, default: bool) -> bool:
        return self._settings.value(key, default) in (True, "true", 1)
    
    # ------------------------------------------------------------------
    # Active editor
    # ------------------------------------------------------------------
    
    def current_widget(self) -> Any:
        """The current tab, or None."""
        return self._tabs.current()
    
    def active_editor(self) -> Any:
        """What commands go to: the tab, or the editor open inside a whiteboard."""
        widget = self._tabs.current()
        return widget.active_editor() if widget is not None else None
    
    def get_current_viewer(self) -> Optional[ViewerWidget]:
        editor = self.active_editor()
        return editor if isinstance(editor, ViewerWidget) else None
    
    def get_current_writer(self) -> Optional[WriterWidget]:
        editor = self.active_editor()
        return editor if isinstance(editor, WriterWidget) else None
    
    def current_board(self) -> Optional[BoardWidget]:
        """The whiteboard, if one is in front and shows its canvas."""
        editor = self.active_editor()
        return editor if isinstance(editor, BoardWidget) else None
    
    def _call(self, method: str) -> None:
        editor = self.active_editor()
        if editor is not None:
            getattr(editor, method)()
    
    def _viewer_call(self, method: str, *arguments) -> None:
        viewer = self.get_current_viewer()
        if viewer is not None:
            getattr(viewer, method)(*arguments)
    
    def _code_command(self, command: Callable) -> None:
        editor = self.active_editor()
        if isinstance(editor, CodeWidget):
            command(editor.edit)
    
    def _format_target(self) -> Any:
        widget = self._tabs.current()
        return getattr(widget, "format_target", lambda: None)() if widget is not None else None
    
    # ------------------------------------------------------------------
    # Keeping the window in step with the active editor
    # ------------------------------------------------------------------
    
    def _on_tab_changed(self) -> None:
        if self._shutting_down:
            return
        widget = self.current_widget()
        if isinstance(widget, BoardWidget):
            widget.refresh_documents()
        self._sync_ui()
        editor = self.active_editor()
        if isinstance(editor, CodeWidget):
            QTimer.singleShot(0, lambda: self._check_external(editor))
    
    def _check_external(self, editor: CodeWidget) -> None:
        if not self._shutting_down and editor is self.active_editor():
            editor.check_external_change()
    
    def _on_application_state(self, state: Qt.ApplicationState) -> None:
        editor = self.active_editor()
        if state == Qt.ApplicationState.ApplicationActive and isinstance(editor, CodeWidget):
            self._check_external(editor)
    
    def _queue_sync(self) -> None:
        if not self._shutting_down and not self._sync_timer.isActive():
            self._sync_timer.start(0)
    
    def _sync_ui(self) -> None:
        """Update toolbars, menus, tab titles and status bar in one place."""
        widget, editor = self.current_widget(), self.active_editor()
        if isinstance(widget, BoardWidget):
            self._last_board = widget
        self._track_place(widget)
        if self._tabs.widgets():
            self._center.setCurrentIndex(1)
        elif self._center.currentIndex() != 0 or self._start_recent.count() == 0:
            self._fill_start_page()
            self._center.setCurrentIndex(0)
        is_pdf = isinstance(editor, ViewerWidget)
        is_board = isinstance(editor, BoardWidget)
        is_code = isinstance(editor, CodeWidget)
        formatting = self._format_target()
        
        states = {
            "any": editor is not None, "file": editor is not None and editor.file_path is not None,
            "pdf": is_pdf, "board": is_board, "code": is_code,
            "versioned": editor is not None and editor.file_path is not None and not is_pdf,
            "text": editor is not None and editor.can_replace, "zoom": editor is not None and editor.can_zoom,
            "find": editor is not None and editor.can_find, "print": editor is not None and (editor.can_print or is_board),
        }
        for action, conditions in self._conditional:
            action.setEnabled(any(states[condition] for condition in conditions.split()))
        self._action_undo.setEnabled(editor is not None and widget.can_undo())
        self._action_redo.setEnabled(editor is not None and widget.can_redo())
        self._action_reopen.setEnabled(bool(self._closed))
        drawing = (is_pdf or is_board) and formatting is None
        for action in self._tool_actions.values():
            action.setEnabled(drawing)
        self._tool_actions["connector"].setEnabled(is_board and drawing)
        self._tool_actions["lens"].setEnabled(is_pdf)
        self._tool_actions["snip"].setEnabled(is_pdf)
        for action in self._pen_actions:
            action.setEnabled(drawing)
        self._action_back.setEnabled(bool(self._back))
        self._action_forward.setEnabled(bool(self._forward))
        
        self._show_toolbar(self._main_toolbar, True)
        self._show_toolbar(self._annotation_toolbar, formatting is None and not is_code)
        self._show_toolbar(self._writer_toolbar, formatting is not None)
        self._show_toolbar(self._board_toolbar, is_board)
        self._annotation_toolbar.set_board_mode(is_board)
        if formatting is not None:
            self._writer_toolbar.update_format_state(**formatting.get_current_format())
        if is_board:
            self._board_toolbar.sync()
        
        self._main_toolbar.set_pages_enabled(is_pdf)
        self._main_toolbar.set_zoom_enabled(states["zoom"])
        self._main_toolbar.set_find_enabled(states["find"])
        if is_pdf:
            self._main_toolbar.set_pages(editor.current_page, editor.page_count)
            self._action_single_page.setChecked(editor.view_mode == "single")
        if states["zoom"]:
            self._main_toolbar.set_zoom_level(editor.zoom_level)
        self._document_panel.set_editor(editor)
        if is_pdf:
            self._document_panel.set_page(editor.current_page)
        
        for tab in self._tabs.widgets():
            star = " *" if self._needs_saving(tab) else ""
            self._tabs.set_title(tab, tab.title() + star, str(tab.file_path or ""))
        self._status_label.setText(widget.status_text() if widget is not None else "No document")
        self._save_label.setText(self._save_state(widget))
        self._zoom_label.setText(f"{round(editor.zoom_level * 100)}%" if states["zoom"] else "")
    
    @staticmethod
    def _needs_saving(widget: Any) -> bool:
        """Whether the user has to save; PDFs and whiteboards do that on their own."""
        return isinstance(widget, (CodeWidget, WriterWidget)) and widget.has_unsaved_changes()
    
    def _save_state(self, widget: Any) -> str:
        if widget is None:
            return ""
        editor = widget.active_editor()
        if self._needs_saving(editor):
            return "Not saved"
        if isinstance(editor, ViewerWidget) and editor.session is not None and editor.session.save_error:
            return "Annotations could not be saved!"
        return "Saved"
    
    def _show_toolbar(self, toolbar: QToolBar, useful: bool) -> None:
        visible = useful and self._toolbar_actions[toolbar].isChecked()
        if toolbar.isVisibleTo(self) != visible:
            toolbar.setVisible(visible)
    
    def _set_toolbar_wanted(self, toolbar: QToolBar, wanted: bool) -> None:
        self._settings.setValue(f"Toolbars/{toolbar.objectName()}", wanted)
        self._sync_ui()
    
    def _show_tool(self, tool: str) -> None:
        for name, action in self._tool_actions.items():
            action.setChecked(name == tool)
    
    def _select_tool(self, tool: str) -> None:
        self._tools.set_tool(tool)
        self._show_tool(tool)
    
    def _message(self, text: str) -> None:
        self._statusbar.showMessage(text, 5000)
    
    # ------------------------------------------------------------------
    # Opening
    # ------------------------------------------------------------------
    
    def open_document(self, file_path: Path | str) -> bool:
        """Open a document (kept for callers that do not need the options of open_path)."""
        return self.open_path(file_path)
    
    def open_path(self, path: Path | str, page: Optional[int] = None, view: Optional[int] = None) -> bool:
        """Open any supported file in a tab, or show the tab that already has it. Folders go to the library."""
        path = Path(path).resolve()
        if path.is_dir():
            self._library_dock.show()
            self._library_panel.link_folder(path)
            return True
        if not path.exists():
            QMessageBox.warning(self, "File Not Found", f"The file does not exist:\n{path}")
            return False
        existing = self._find_open(path)
        if existing is not None:
            self._tabs.show_widget(existing)
            if page is not None and isinstance(existing.active_editor(), ViewerWidget):
                existing.active_editor().go_to_page(page)
            return True
        if kind_of(path) == IMAGE:
            self._put_on_board([str(path)], False)
            return True
        editor = self._create_editor(path, page)
        if editor is None:
            return False
        self._add_tab(editor, view)
        self._library.mark_opened(path)
        self._library_panel.refresh_recent()
        self.document_opened.emit(str(path))
        return True
    
    def _find_open(self, path: Path) -> Any:
        """Tab showing a file. Text files open inside a whiteboard count too, so nobody edits two copies."""
        for widget in self._tabs.widgets():
            if widget.file_path is not None and widget.file_path == path:
                return widget
            if isinstance(widget, BoardWidget) and widget.hosted_editor is not None:
                hosted = widget.hosted_editor
                if hosted.file_path == path and not isinstance(hosted, ViewerWidget):
                    return widget
        return None
    
    def _create_editor(self, path: Path, page: Optional[int] = None) -> Any:
        kind = kind_of(path)
        if not kind and not looks_like_text(path):
            QMessageBox.warning(self, "Open", f"'{path.name}' is not a type of file that can be opened.")
            return None
        if kind == PDF:
            editor: Any = ViewerWidget(path, self._services)
            opened = editor.open_document(page)
            editor.excerpt_requested.connect(lambda excerpt, e=editor: self._add_excerpt(e, excerpt))
        else:
            editor = {NOTE: WriterWidget, BOARD: BoardWidget}.get(kind, CodeWidget)(path, self._services)
            opened = editor.open_document()
        if not opened:
            editor.deleteLater()
            return None
        if isinstance(editor, CodeWidget):
            self._apply_code_settings(editor)
        return editor
    
    def _create_hosted_editor(self, path: Path, page: Optional[int]) -> Any:
        """Editor for a card on a whiteboard."""
        path = Path(path).resolve()
        existing = self._find_open(path) if kind_of(path) != PDF else None
        if existing is not None:
            self._tabs.show_widget(existing)
            self._message(f"{path.name} is already open in this tab")
            return None
        editor = self._create_editor(path, page)
        if editor is not None:
            self._library.mark_opened(path)
            self._library_panel.refresh_recent()
        return editor
    
    def _add_tab(self, editor: Any, view: Optional[int] = None) -> None:
        editor.state_changed.connect(self._queue_sync)
        editor.status_message.connect(self._message)
        if hasattr(editor, "cursor_position_changed"):
            editor.cursor_position_changed.connect(self._queue_sync)
        if isinstance(editor, BoardWidget):
            editor.open_requested.connect(self.open_path)
            editor.source_requested.connect(self._show_source)
            editor.editor_switched.connect(self._on_editor_switched)
        self._tabs.add(editor, editor.title(), view)
        self._sync_ui()
    
    def _on_open(self) -> None:
        start = self._settings.value("Open/last_folder", "")
        names, _ = QFileDialog.getOpenFileNames(self, "Open", start, OPEN_FILTER)
        if names:
            self._settings.setValue("Open/last_folder", str(Path(names[0]).parent))
        for name in names:
            self.open_path(name)
    
    def _on_open_folder(self) -> None:
        name = QFileDialog.getExistingDirectory(self, "Open Folder", self._settings.value("Open/last_folder", ""))
        if name:
            self._settings.setValue("Open/last_folder", name)
            self.open_path(name)
    
    def _on_quick_open(self) -> None:
        recent = self._library.recent(30)
        files = list(dict.fromkeys(recent + self._library.all_files()))
        actions = []
        for menu_action in self.menuBar().actions():
            actions += self._collect_actions(menu_action.menu(), "")
        dialog = QuickOpenDialog(files, actions, self)
        if dialog.exec() == QDialog.DialogCode.Accepted:
            if dialog.chosen is not None:
                self.open_path(dialog.chosen)
            elif dialog.action is not None:
                dialog.action.trigger()
    
    def _collect_actions(self, menu: Optional[QMenu], prefix: str) -> List[Tuple[str, QAction]]:
        result = []
        for action in menu.actions() if menu is not None else ():
            text = action.text().replace("&", "").rstrip(".")
            if action.menu() is not None:
                result += self._collect_actions(action.menu(), f"{prefix}{text}: ")
            elif text and action.isEnabled():
                result.append((prefix + text, action))
        return result
    
    def _fill_recent_menu(self) -> None:
        self._recent_menu.clear()
        recent = self._library.recent(15)
        for path in recent:
            self._recent_menu.addAction(path.name, lambda p=path: self.open_path(p)).setToolTip(str(path))
        if recent:
            self._recent_menu.addSeparator()
        clear = self._recent_menu.addAction("Clear Recent Documents", self._clear_recent)
        clear.setEnabled(bool(recent))
    
    def _clear_recent(self) -> None:
        self._library.forget_recent()
        self._library_panel.refresh_recent()
    
    def search_files(self, text: str = "") -> None:
        if self._search_dialog is None:
            self._search_dialog = SearchDialog(self._services, self)
            self._search_dialog.result_activated.connect(self._open_search_result)
        self._search_dialog.search(text)
    
    def _open_search_result(self, path: str, place: int, term: str) -> None:
        if not self.open_path(path, page=place if kind_of(path) == PDF else None):
            return
        editor = self.active_editor()
        if isinstance(editor, CodeWidget):
            editor.edit.go_to_line(place + 1)
        self._main_toolbar.focus_search(term)
        editor.find(term)
        editor.setFocus()
    
    # ------------------------------------------------------------------
    # Creating
    # ------------------------------------------------------------------
    
    def new_document(self) -> None:
        writer = WriterWidget(None, self._services)
        self._add_tab(writer)
    
    def open_daily_note(self) -> None:
        """One note per day, created when it is first opened."""
        today = date.today()
        path = self._library.subfolder("Journal") / f"{today.isoformat()}.npp"
        if not path.exists():
            heading = f"<h1>{today.strftime('%A, %d %B %Y')}</h1><p></p>"
            path.write_text(
                json.dumps({"title": path.stem, "content": heading, "version": "1.0"}), encoding="utf-8"
            )
            self._library.changed.emit()
        if self.open_path(path):
            writer = self.get_current_writer()
            if writer is not None:
                writer.go_to_place({"position": writer.editor.document().characterCount()})
    
    def new_code(self, suffix: str = ".py") -> None:
        editor = CodeWidget(None, self._services, suffix=suffix)
        template = CODE_TEMPLATES.get(suffix)
        if template:
            editor.edit.setPlainText(template)
            editor.edit.document().setModified(False)
        self._apply_code_settings(editor)
        self._add_tab(editor)
    
    def new_board(self, path: Optional[Path] = None) -> Optional[BoardWidget]:
        """Create a whiteboard file (whiteboards save themselves, so it exists from the start)."""
        path = unique_path(path or self._library.subfolder("Boards") / f"Whiteboard{BOARD_SUFFIX}")
        try:
            self._services["boards"].save(path, {})
        except OSError as error:
            QMessageBox.critical(self, "New Whiteboard", f"The whiteboard could not be created:\n{error}")
            return None
        self._library.changed.emit()
        self.open_path(path)
        return self.current_board()
    
    def new_notebook(self, style: str = "lined", folder: Optional[Path] = None) -> None:
        name, ok = QInputDialog.getText(self, "New Notebook", "Name:", text="Notebook")
        if not ok or not name.strip():
            return
        if not valid_name(name):
            QMessageBox.warning(self, "New Notebook", "This name contains characters that are not allowed.")
            return
        path = unique_path((folder or self._library.subfolder("Notebooks")) / f"{name.strip()}.pdf")
        try:
            create_notebook(path, style=style)
        except OSError as error:
            QMessageBox.critical(self, "New Notebook", f"The notebook could not be created:\n{error}")
            return
        self._library.changed.emit()
        self.open_path(path)
    
    def _create_in_folder(self, kind: str, folder: str) -> None:
        if kind == "notebook":
            self.new_notebook(folder=Path(folder))
            return
        label = "Whiteboard" if kind == "board" else "Document"
        name, ok = QInputDialog.getText(self, f"New {label}", "Name:", text=label)
        if not ok:
            return
        if not valid_name(name):
            QMessageBox.warning(self, f"New {label}", "This name is empty or contains characters that are not allowed.")
            return
        if kind == "board":
            self.new_board(Path(folder) / f"{name.strip()}{BOARD_SUFFIX}")
            return
        path = unique_path(Path(folder) / f"{name.strip()}.npp")
        path.write_text(json.dumps({"title": path.stem, "content": "", "version": "1.0"}), encoding="utf-8")
        self._library.changed.emit()
        self.open_path(path)
    
    # ------------------------------------------------------------------
    # Whiteboards
    # ------------------------------------------------------------------
    
    def _put_on_board(self, paths: List[str], new_board: bool) -> None:
        """Add files to the whiteboard in front, the last used one, or a new one."""
        board = None if new_board else self._known_board()
        if board is None:
            board = self.new_board()
        if board is None:
            return
        self._tabs.show_widget(board)
        if board.hosted_editor is not None:
            board.show_board()
        board.add_paths([Path(path) for path in paths])
    
    def _known_board(self) -> Optional[BoardWidget]:
        """The whiteboard in front, or the one used last."""
        boards = [widget for widget in self._tabs.widgets() if isinstance(widget, BoardWidget)]
        for candidate in (self.current_widget(), self._last_board):
            if candidate in boards:
                return candidate
        return boards[-1] if boards else None
    
    def _add_excerpt(self, viewer: ViewerWidget, excerpt: Dict[str, Any]) -> None:
        """Put a piece of a PDF on a whiteboard while the PDF stays in front."""
        front = self.current_widget()
        board = self._known_board()
        if board is None:
            board = self.new_board()
            if board is None:
                return
            self._tabs.show_widget(front)
        board.add_excerpt(excerpt)
        self._message(f"Added to '{board.title()}'")
        viewer.setFocus()
    
    def _show_source(self, source: Dict[str, Any]) -> None:
        """Open the PDF that an excerpt was taken from."""
        if self.open_path(source["path"], page=source["page"]):
            viewer = self.get_current_viewer()
            if viewer is not None:
                viewer.show_region(source["page"], QRectF(*source["rect"]))
    
    def _on_editor_switched(self) -> None:
        """Rearrange the toolbars now, so that a transition starts from the final layout."""
        self._sync_timer.stop()
        self._sync_ui()
        self.layout().activate()
    
    # ------------------------------------------------------------------
    # Back and forward
    # ------------------------------------------------------------------
    
    def _where(self, widget: Any) -> Optional[Dict[str, Any]]:
        if widget is None or widget.file_path is None:
            return None
        return {"path": str(widget.file_path), "place": widget.place()}
    
    @staticmethod
    def _is_jump(old: Dict[str, Any], new: Dict[str, Any]) -> bool:
        """Whether going from one place to the other is worth remembering."""
        if old["path"] != new["path"]:
            return True
        a, b = old["place"], new["place"]
        if a.get("card") != b.get("card"):
            return True
        a, b = a.get("inside", a), b.get("inside", b)
        return abs(a.get("page", 0) - b.get("page", 0)) > 1 or abs(a.get("line", 0) - b.get("line", 0)) > 30
    
    def _track_place(self, widget: Any) -> None:
        place = self._where(widget)
        if place is None:
            return
        if self._place is not None and self._is_jump(self._place, place):
            self._back = (self._back + [self._place])[-100:]
            self._forward.clear()
        self._place = place
    
    def go_back(self) -> None:
        self._travel(self._back, self._forward)
    
    def go_forward(self) -> None:
        self._travel(self._forward, self._back)
    
    def _travel(self, source: List[Dict[str, Any]], target: List[Dict[str, Any]]) -> None:
        self._sync_ui()  # notice the latest jump before leaving
        while source:
            place = source.pop()
            if not Path(place["path"]).exists():
                continue
            here, self._place = self._place, None  # travelling itself is not a jump
            back, forward = list(self._back), list(self._forward)
            if self.open_path(place["path"]):
                self.current_widget().go_to_place(place["place"])
            self._back[:], self._forward[:] = back, forward
            if here is not None:
                target.append(here)
            self._place = place
            break
        self._sync_ui()
    
    def mousePressEvent(self, event) -> None:
        if event.button() == Qt.MouseButton.BackButton:
            self.go_back()
        elif event.button() == Qt.MouseButton.ForwardButton:
            self.go_forward()
        else:
            super().mousePressEvent(event)
    
    # ------------------------------------------------------------------
    # Presenting
    # ------------------------------------------------------------------
    
    def present(self) -> None:
        """Show the whiteboard or PDF in front on the whole screen."""
        editor = self.active_editor()
        if isinstance(editor, BoardWidget):
            editor.finish_text()
            if not editor.presentation_stops():
                self._message("There is nothing on this whiteboard to present")
                return
            stage: QWidget = BoardPresentation(editor)
        elif isinstance(editor, ViewerWidget):
            stage = PdfPresentation(editor)
            stage.finished.connect(editor.go_to_page)
        else:
            return
        self._presentation = stage
        stage.destroyed.connect(lambda: setattr(self, "_presentation", None))
        stage.setGeometry(self.screen().geometry())  # the screen this window is on
        stage.showFullScreen()
        stage.setFocus()
    
    def _set_dark_pages(self, dark: bool) -> None:
        self._tools.dark_pages = dark
        self._settings.setValue("Pdf/dark", dark)
        self._action_dark_pages.setChecked(dark)
        self._refresh_viewers()
        for widget in self._tabs.widgets():
            if isinstance(widget, BoardWidget):
                widget.view.viewport().update()
    
    # ------------------------------------------------------------------
    # Settings, backup, updates
    # ------------------------------------------------------------------
    
    def _on_settings(self) -> None:
        dialog = SettingsDialog(self)
        if dialog.exec() == QDialog.DialogCode.Accepted:
            self.apply_settings(dialog.values())
    
    def apply_settings(self, values: Dict[str, Any]) -> None:
        """Remember preferences and show their effect right away."""
        for key, value in values.items():
            self._settings.setValue(key, value)
        self._set_theme(values["Theme"])
        self._set_motion(values["View/motion"])
        self._action_smooth.setChecked(values["View/motion"])
        self._set_dark_pages(values["Pdf/dark"])
        self._action_wrap.setChecked(values["Code/word_wrap"])
        self._action_whitespace.setChecked(values["Code/whitespace"])
        for editor in self._code_editors():
            self._apply_code_settings(editor)
            editor.edit.set_font_size(float(values["Code/font_size"]))
        for widget in self._tabs.widgets():
            if isinstance(widget, BoardWidget):
                widget.set_minimap(values["Board/map"])
        self._sync_ui()
    
    def _on_backup(self) -> None:
        start = Path.home() / f"Notepad+++ backup {date.today().isoformat()}.zip"
        name, _ = QFileDialog.getSaveFileName(self, "Back Up Everything", str(start), "Zip Files (*.zip)")
        if not name:
            return
        for widget in self._tabs.widgets():  # what is still in memory belongs into the backup, too
            if widget.has_unsaved_changes() and widget.file_path is not None:
                widget.save()
        self._services["sessions"].save_all()
        progress = QProgressDialog("Backing up...", "Cancel", 0, 100, self)
        progress.setWindowModality(Qt.WindowModality.WindowModal)
        
        def step(done: int, total: int) -> bool:
            progress.setMaximum(total)
            progress.setValue(done)
            return not progress.wasCanceled()
        
        try:
            count = self._services["backup"].create(Path(name).with_suffix(".zip"), step)
        except InterruptedError:
            self._message("Backup cancelled")
            return
        except (OSError, sqlite3.Error) as error:
            QMessageBox.critical(self, "Back Up", f"The backup could not be written:\n{error}")
            return
        finally:
            progress.close()
        linked = self._library.linked_folders()
        note = "\n\nLinked folders are not included, only the notes you made on their files." if linked else ""
        QMessageBox.information(self, "Back Up", f"{count} files were saved to\n{name}{note}")
    
    def _on_restore_backup(self) -> None:
        name, _ = QFileDialog.getOpenFileName(self, "Restore a Backup", "", "Zip Files (*.zip)")
        if not name:
            return
        question = (
            "Replace your whole library, whiteboards and annotations by this backup?\n\n"
            "The program restarts. What you have now is moved to a separate folder, not deleted."
        )
        if QMessageBox.question(self, "Restore a Backup", question) != QMessageBox.StandardButton.Yes:
            return
        try:
            self._services["backup"].schedule_restore(Path(name))
        except (OSError, ValueError) as error:
            QMessageBox.warning(self, "Restore a Backup", str(error))
            return
        self.restart()
    
    def _on_update(self) -> None:
        dialog = UpdateDialog(updater.running, self)
        dialog.exec()
        if dialog.changed:
            self.restart()
    
    def offer_pending_update(self) -> None:
        """There is newer code in the folder the user wants to be watched."""
        release = updater.running.pending() if updater.running is not None else None
        if release is None:
            return
        buttons = QMessageBox.StandardButton
        reply = QMessageBox.question(
            self, "Update", f"There is new program code (version {release.version}) in\n{release.folder}\n\n"
            "Install it and restart?", buttons.Yes | buttons.No,
        )
        if reply != buttons.Yes:
            updater.running.skip(release)
            return
        try:
            updater.running.install(release.folder)
        except (updater.UpdateError, OSError) as error:
            updater.running.skip(release)
            QMessageBox.warning(self, "Update", str(error))
            return
        self.restart()
    
    def restart(self) -> None:
        """Close and start again. Unsaved work is asked for as usual."""
        self.restart_requested = True
        if not self.close():
            self.restart_requested = False
    
    def open_from_outside(self, paths: List[str]) -> None:
        """The program was started once more: open its files here and come to the front."""
        self.setWindowState(self.windowState() & ~Qt.WindowState.WindowMinimized)
        self.show()
        self.raise_()
        self.activateWindow()
        for path in paths:
            self.open_path(path)
    
    def _set_motion(self, enabled: bool) -> None:
        motion.set_enabled(enabled)
        self.setAnimated(enabled)
    
    def _on_add_to_board(self) -> None:
        editor = self.active_editor()
        if editor is not None and editor.file_path is not None and not isinstance(editor, BoardWidget):
            self._put_on_board([str(editor.file_path)], False)
    
    # ------------------------------------------------------------------
    # Saving and closing
    # ------------------------------------------------------------------
    
    def _on_save(self) -> None:
        widget = self.current_widget()
        if widget is not None:
            widget.save()
            self._sync_ui()
    
    def _on_save_as(self) -> None:
        widget = self.current_widget()
        if widget is not None:
            widget.save_as()
            self._sync_ui()
    
    def _on_save_all(self) -> None:
        for widget in self._tabs.widgets():
            if widget.has_unsaved_changes() and not widget.save():
                break
        self._sync_ui()
    
    def _may_close(self, widget: Any, quitting: bool = False) -> bool:
        """Save or ask about unsaved changes. False means: keep it open."""
        editor = widget.active_editor()
        if not widget.has_unsaved_changes():
            return True
        if isinstance(editor, WriterWidget) and editor.autosaves:
            return editor.save()
        if quitting and isinstance(widget, DraftMixin) and widget.file_path is None:
            widget.write_draft()  # comes back on the next start
            return True
        self._tabs.show_widget(widget)
        buttons = QMessageBox.StandardButton
        reply = QMessageBox.question(
            self, "Unsaved Changes", f"Save changes to {editor.title()}?",
            buttons.Save | buttons.Discard | buttons.Cancel, buttons.Save,
        )
        if reply == buttons.Save:
            return widget.save()
        if reply == buttons.Discard:
            if isinstance(editor, DraftMixin):
                editor.discard_draft()
            if isinstance(editor, (CodeWidget, WriterWidget)):
                (editor.edit if isinstance(editor, CodeWidget) else editor.editor).document().setModified(False)
            return True
        return False
    
    def close_tab(self, widget: Any) -> bool:
        if not self._may_close(widget):
            return False
        path = widget.file_path
        if path is not None:
            self._closed = [entry for entry in self._closed if entry != str(path)] + [str(path)]
        widget.shutdown()
        self._tabs.remove(widget)
        widget.hide()
        widget.deleteLater()
        self._sync_ui()
        if path is not None:
            self.document_closed.emit(str(path))
        return True
    
    def _on_close_tab(self) -> None:
        widget = self.current_widget()
        if widget is not None:
            self.close_tab(widget)
    
    def _on_close_all(self) -> None:
        for widget in self._tabs.widgets():
            if not self.close_tab(widget):
                break
    
    def _on_history(self) -> None:
        """Look at earlier versions of a file and bring one back."""
        editor = self.active_editor()
        if editor is None or editor.file_path is None or not editor.save():
            return
        path, history = editor.file_path, self._services["history"]
        dialog = HistoryDialog(path, history, self)
        if dialog.exec() == QDialog.DialogCode.Accepted and dialog.restored is not None:
            self.restore_version(path, dialog.restored)
    
    def restore_version(self, path: Path, content: bytes) -> None:
        """Replace a file by an earlier version; the current one goes into the history."""
        widget = self._find_open(path)
        if widget is not None:
            if isinstance(widget, BoardWidget) and widget.file_path != path:
                widget.show_board()  # the file is open inside this whiteboard
            else:
                if isinstance(widget, BoardWidget):
                    widget.show_board()
                    widget.save()
                    widget.forget_file()
                self.close_tab(widget)
        self._services["history"].keep(path, force=True)
        write_atomic(path, content)
        self.open_path(path)
        self._message(f"Restored an earlier version of {path.name}")
    
    def _on_reopen_closed(self) -> None:
        while self._closed:
            path = Path(self._closed.pop())
            if path.exists():
                self.open_path(path)
                break
        self._sync_ui()
    
    def _show_tab_menu(self, widget: Any, position) -> None:
        menu = QMenu(self)
        menu.addAction("Close", lambda: self.close_tab(widget))
        others = [tab for tab in self._tabs.widgets() if tab is not widget]
        menu.addAction("Close Others", lambda: all(self.close_tab(tab) for tab in others)).setEnabled(bool(others))
        menu.addSeparator()
        move = menu.addAction("Move to Other View", lambda: self._tabs.move_to_other_view(widget))
        move.setEnabled(bool(others))
        path = widget.file_path
        if path is not None:
            menu.addSeparator()
            menu.addAction("Rename...", lambda: self._library_panel.rename(path))
            menu.addAction("Copy Path", lambda: QGuiApplication.clipboard().setText(str(path)))
            menu.addAction("Show in Folder", lambda: show_in_file_manager(path))
            menu.addAction("Select in Library", lambda: self._library_panel.reveal(path))
            if not isinstance(widget, BoardWidget):
                menu.addAction("Add to Whiteboard", lambda: self._put_on_board([str(path)], False))
        menu.exec(position)
    
    def _on_paths_moved(self, mapping: Dict[str, str]) -> None:
        for widget in self._tabs.widgets():
            for editor in {widget, widget.active_editor()}:
                # PDFs follow their session, which has been told already
                if editor.file_path is not None and not isinstance(editor, ViewerWidget):
                    moved = remap_path(editor.file_path, mapping)
                    if moved is not None:
                        editor.set_file_path(moved)
            if isinstance(widget, BoardWidget):
                widget.on_paths_moved()
        self._queue_sync()
    
    def _on_paths_removed(self, paths: List[str]) -> None:
        """Close tabs of files that were deleted in the library."""
        gone = {path: path for path in paths}
        for widget in self._tabs.widgets():
            if widget.file_path is not None and remap_path(widget.file_path, gone) is not None:
                if isinstance(widget, BoardWidget):
                    widget.forget_file()
                elif isinstance(widget, (CodeWidget, WriterWidget)):
                    (widget.edit if isinstance(widget, CodeWidget) else widget.editor).document().setModified(False)
                self.close_tab(widget)
        self._library_panel.refresh_recent()
    
    # ------------------------------------------------------------------
    # Simple commands
    # ------------------------------------------------------------------
    
    def _on_add_to_collection(self) -> None:
        editor = self.active_editor()
        if editor is not None and editor.file_path is not None:
            self._library_panel.add_to_collection([editor.file_path])
    
    def _on_show_in_folder(self) -> None:
        editor = self.active_editor()
        if editor is not None and editor.file_path is not None:
            show_in_file_manager(editor.file_path)
    
    def _on_export(self) -> None:
        self._call("export")
    
    def _on_print(self) -> None:
        self._call("print_document")
    
    def _on_duplicate(self) -> None:
        editor = self.active_editor()
        if isinstance(editor, BoardWidget):
            editor.duplicate()
        elif isinstance(editor, CodeWidget):
            editor.edit.duplicate_lines()
    
    def _on_find(self) -> None:
        editor = self.active_editor()
        text = ""
        if isinstance(editor, ViewerWidget):
            text = editor.selected_text()
        elif isinstance(editor, CodeWidget):
            text = editor.edit.textCursor().selectedText()
        elif isinstance(editor, WriterWidget):
            text = editor.editor.textCursor().selectedText()
        self._main_toolbar.setVisible(True)
        self._main_toolbar.focus_search(text if "\u2029" not in text and "\n" not in text else "")
    
    def _find(self, text: str, backward: bool) -> None:
        editor = self.active_editor()
        if editor is not None and editor.can_find:
            editor.find(text, backward)
    
    def _close_find(self) -> None:
        editor = self.active_editor()
        if editor is not None:
            editor.clear_find()
            editor.setFocus()
    
    def _on_replace(self) -> None:
        if self._replace_dialog is None:
            self._replace_dialog = ReplaceDialog(self.active_editor, self)
        editor = self.active_editor()
        text_edit = editor.edit if isinstance(editor, CodeWidget) else editor.editor
        self._replace_dialog.show_for(text_edit.textCursor().selectedText())
    
    def _on_toolbar_zoom(self, zoom: float) -> None:
        editor = self.active_editor()
        if editor is None:
            return
        if zoom == -1:
            editor.fit_width()
        elif zoom == -2:
            editor.fit_page()
        else:
            editor.set_zoom(zoom)
        editor.setFocus()
        self._queue_sync()
    
    def _on_single_page(self, checked: bool) -> None:
        self._viewer_call("set_view_mode", "single" if checked else "continuous")
    
    def _on_go_to(self) -> None:
        editor = self.active_editor()
        if isinstance(editor, (ViewerWidget, CodeWidget)):
            editor.show_go_to_page_dialog()
    
    def _on_copy_notes(self) -> None:
        viewer = self.get_current_viewer()
        if viewer is not None:
            QGuiApplication.clipboard().setText(viewer.notes_as_markdown())
            self._message("Notes and highlights copied")
    
    def _on_clear_drawings(self) -> None:
        editor = self.active_editor()
        if isinstance(editor, ViewerWidget):
            question, action = "Clear all drawings on the current page?", editor.clear_page
        elif isinstance(editor, BoardWidget):
            question, action = "Clear everything drawn on this whiteboard? Cards and notes stay.", editor.clear_ink
        else:
            return
        if QMessageBox.question(self, "Clear Drawings", question) == QMessageBox.StandardButton.Yes:
            action()
    
    def _on_drawings_visibility(self, visible: bool) -> None:
        for widget in self._tabs.widgets():
            if isinstance(widget, BoardWidget):
                widget.set_drawings_visible(visible)
        self._refresh_viewers()
        self._message("Drawings visible" if visible else "Drawings hidden")
    
    def _refresh_viewers(self) -> None:
        for widget in self._tabs.widgets():
            editor = widget.active_editor()
            if isinstance(editor, ViewerWidget):
                editor.viewport().update()
    
    # Text formatting ----------------------------------------------------------
    
    def _format(self, command: str, value: Any) -> None:
        target = self._format_target()
        if target is not None:
            method = getattr(target, command)
            method() if value is None else method(value)
            target.host.setFocus()
            self._queue_sync()
    
    def _insert(self, what: str) -> None:
        target = self._format_target()
        if target is None:
            return
        writer = self.get_current_writer()
        if what == "table":
            rows, ok = QInputDialog.getInt(self, "Insert Table", "Number of rows:", 3, 1, 100)
            if ok:
                columns, ok = QInputDialog.getInt(self, "Insert Table", "Number of columns:", 3, 1, 20)
            if ok:
                target.insert_table(rows, columns)
        elif what == "link":
            insert_link_dialog(self, target)
        elif what == "equation":
            dialog = EquationDialog(self)
            if dialog.exec() == QDialog.DialogCode.Accepted and dialog.get_latex():
                try:
                    image = render_latex(dialog.get_latex(), dpi=200)
                except (LatexUnavailable, ValueError) as error:
                    QMessageBox.warning(self, "LaTeX", str(error))
                    return
                # Rendered at twice the size, so it stays sharp in print
                target.insert_picture(image, max(20, image.width() // 2))
        elif what == "image" and writer is not None:
            writer.insert_image()
        elif what == "image":
            self.current_widget().add_image_dialog()
    
    # ------------------------------------------------------------------
    # Code
    # ------------------------------------------------------------------
    
    def _apply_code_settings(self, editor: CodeWidget) -> None:
        modes = editor.edit.LineWrapMode
        editor.edit.setLineWrapMode(modes.WidgetWidth if self._flag("Code/word_wrap", False) else modes.NoWrap)
        editor.edit.set_show_whitespace(self._flag("Code/whitespace", False))
    
    def _code_editors(self) -> List[CodeWidget]:
        editors = [widget.active_editor() for widget in self._tabs.widgets()]
        return [editor for editor in editors if isinstance(editor, CodeWidget)]
    
    def _set_word_wrap(self, enabled: bool) -> None:
        self._settings.setValue("Code/word_wrap", enabled)
        for editor in self._code_editors():
            self._apply_code_settings(editor)
    
    def _set_whitespace(self, visible: bool) -> None:
        self._settings.setValue("Code/whitespace", visible)
        for editor in self._code_editors():
            self._apply_code_settings(editor)
    
    def _set_indentation(self, width: int, use_tabs: bool) -> None:
        """Default for new files, and applied to the current one."""
        self._settings.setValue("Code/indent_width", width)
        self._settings.setValue("Code/use_tabs", use_tabs)
        editor = self.active_editor()
        if isinstance(editor, CodeWidget):
            editor.set_indent(width, use_tabs)
    
    def _runnable(self) -> Optional[Path]:
        """Save the current code file and return its path if it can be run."""
        editor = self.active_editor()
        if not isinstance(editor, CodeWidget):
            self._message("Open a Python or C file to run it")
            return None
        if editor.suffix not in RUNNABLE:
            self._message(f"Files of type '{editor.suffix}' cannot be run")
            return None
        if (editor.file_path is None or editor.has_unsaved_changes()) and not editor.save():
            return None
        self._sync_ui()
        return editor.file_path
    
    def _command_for(self, path: Path, powershell: bool) -> Optional[str]:
        build_dir = Path(self._services["build_dir"])
        build_dir.mkdir(parents=True, exist_ok=True)
        try:
            return run_command(path, build_dir, powershell, self._run_arguments.get(str(path), ""))
        except RunError as error:
            QMessageBox.warning(self, "Run", str(error))
            return None
    
    def run_file(self) -> None:
        """Save and run the current file in the terminal panel."""
        path = self._runnable()
        if path is None:
            return
        command = self._command_for(path, self._terminal.shell.is_powershell)
        if command is None:
            return
        self._terminal_dock.show()
        self._terminal_dock.raise_()
        arguments = self._run_arguments.get(str(path), "")
        self._terminal.execute(
            command, folder=path.parent, shown=f"run {path.name} {arguments}".rstrip(), literal=command.isascii()
        )
        self._terminal.setFocus()  # ready to type input for the program
    
    def run_external(self) -> None:
        """Run in a separate PowerShell window, which behaves exactly like a normal console."""
        path = self._runnable()
        command = self._command_for(path, self._terminal.shell.is_powershell) if path is not None else None
        if command is None:
            return
        try:
            open_external(command, path.parent, self._terminal.shell)
        except (RunError, OSError) as error:
            QMessageBox.warning(self, "Run", str(error))
    
    def _on_run_arguments(self) -> None:
        editor = self.active_editor()
        if not isinstance(editor, CodeWidget) or (editor.file_path is None and not editor.save()):
            return
        key = str(editor.file_path)
        text, ok = QInputDialog.getText(
            self, "Run with Arguments", "Arguments (kept for this file):", text=self._run_arguments.get(key, "")
        )
        if ok:
            self._run_arguments[key] = text
            self.run_file()
    
    def _on_terminal_here(self) -> None:
        editor = self.active_editor()
        folder = editor.file_path.parent if editor is not None and editor.file_path else self._library.root
        self._terminal_dock.show()
        self._terminal.open_folder(folder)
        self._terminal.setFocus()
    
    def _choose_program(self, key: str, title: str) -> None:
        current = self._settings.value(key, "")
        name, _ = QFileDialog.getOpenFileName(self, f"Choose {title}", current)
        if name:
            self._settings.setValue(key, name)
            self._message(f"{title}: {name}")
        elif current and QMessageBox.question(
            self, title, f"Go back to finding the {title} automatically?"
        ) == QMessageBox.StandardButton.Yes:
            self._settings.remove(key)
    
    def _go_to_source(self, path: str, line: int, column: int) -> None:
        if self.open_path(path):
            editor = self.active_editor()
            if isinstance(editor, CodeWidget):
                editor.edit.go_to_line(line, column)
    
    # ------------------------------------------------------------------
    # Layout
    # ------------------------------------------------------------------
    
    def _fill_layout_menu(self) -> None:
        menu = self._layout_menu
        menu.clear()
        for name, visible in (
            ("Default", (True, False, False)), ("Reading", (False, True, False)),
            ("Coding", (True, False, True)), ("Focus", (False, False, False)),
        ):
            menu.addAction(name, lambda v=visible: self._apply_preset(v))
        saved = self._saved_layouts()
        if saved:
            menu.addSeparator()
            for name in saved:
                menu.addAction(name, lambda n=name: self._apply_layout(self._saved_layouts()[n]))
        menu.addSeparator()
        menu.addAction("Save Current Layout As...", self._save_layout)
        if saved:
            delete = menu.addMenu("Delete Layout")
            for name in saved:
                delete.addAction(name, lambda n=name: self._delete_layout(n))
        lock = menu.addAction("Lock Layout", lambda: self._set_locked(not self._flag("Layout/locked", False)))
        lock.setCheckable(True)
        lock.setChecked(self._flag("Layout/locked", False))
        menu.addAction("Reset Layout", self._reset_layout)
    
    def _apply_preset(self, visible: Tuple[bool, bool, bool]) -> None:
        self._apply_layout(self._default_layout)
        for dock, show in zip((self._library_dock, self._document_dock, self._terminal_dock), visible):
            dock.setVisible(show)
    
    def _apply_layout(self, state) -> None:
        self.restoreState(state, LAYOUT_VERSION)
        self._sync_ui()  # which toolbars are useful depends on the open document
    
    def _reset_layout(self) -> None:
        for toolbar, action in self._toolbar_actions.items():
            action.setChecked(True)
            self._settings.setValue(f"Toolbars/{toolbar.objectName()}", True)
        self._apply_preset((True, False, False))
        self.resizeDocks([self._library_dock], [250], Qt.Orientation.Horizontal)
    
    def _saved_layouts(self) -> Dict[str, Any]:
        saved = self._settings.value("Layout/saved")
        return saved if isinstance(saved, dict) else {}
    
    def _save_layout(self) -> None:
        name, ok = QInputDialog.getText(self, "Save Layout", "Name:")
        if ok and name.strip():
            layouts = self._saved_layouts()
            layouts[name.strip()] = self.saveState(LAYOUT_VERSION)
            self._settings.setValue("Layout/saved", layouts)
    
    def _delete_layout(self, name: str) -> None:
        layouts = self._saved_layouts()
        layouts.pop(name, None)
        self._settings.setValue("Layout/saved", layouts)
    
    def _set_locked(self, locked: bool) -> None:
        """A locked layout cannot be changed by accident while dragging."""
        self._settings.setValue("Layout/locked", locked)
        features = QDockWidget.DockWidgetFeature
        for dock in (self._library_dock, self._document_dock, self._terminal_dock):
            dock.setFeatures(
                features.DockWidgetClosable if locked else
                features.DockWidgetClosable | features.DockWidgetMovable | features.DockWidgetFloatable
            )
        for toolbar in self._toolbar_actions:
            toolbar.setMovable(not locked)
    
    def createPopupMenu(self) -> QMenu:
        """Right-click on a toolbar or panel title."""
        menu = QMenu(self)
        for dock in (self._library_dock, self._document_dock, self._terminal_dock):
            menu.addAction(dock.toggleViewAction())
        menu.addSeparator()
        for action in self._toolbar_actions.values():
            menu.addAction(action)
        menu.addSeparator()
        menu.addAction("Reset Layout", self._reset_layout)
        return menu
    
    def _on_move_to_other_view(self) -> None:
        widget = self.current_widget()
        if widget is None:
            return
        if len(self._tabs.widgets()) < 2:
            self._message("Open a second document to show both side by side")
        else:
            self._tabs.move_to_other_view(widget)
    
    def _on_stack_views(self, stacked: bool) -> None:
        self._settings.setValue("Layout/stacked", stacked)
        self._tabs.setOrientation(Qt.Orientation.Vertical if stacked else Qt.Orientation.Horizontal)
    
    def _set_theme(self, name: str) -> None:
        name = name if name in self._theme_actions else "System"
        for theme, action in self._theme_actions.items():
            action.setChecked(theme == name)
        self._settings.setValue("Theme", name)
        apply_theme(name)
    
    def _on_fullscreen(self, checked: bool) -> None:
        state = Qt.WindowState.WindowFullScreen
        self.setWindowState(self.windowState() | state if checked else self.windowState() & ~state)
    
    def _restore_state(self) -> None:
        geometry = self._settings.value("MainWindow/geometry")
        if geometry:
            self.restoreGeometry(geometry)
        state = self._settings.value("MainWindow/state")
        if state:
            self.restoreState(state, LAYOUT_VERSION)
        self._set_locked(self._flag("Layout/locked", False))
    
    def _store_session(self) -> None:
        self._settings.setValue("MainWindow/geometry", self.saveGeometry())
        self._settings.setValue("MainWindow/state", self.saveState(LAYOUT_VERSION))
        self._library_panel.save_state()
        self._tools.save()
        tabs = [[str(w.file_path), self._tabs.view_index(w)] for w in self._tabs.widgets() if w.file_path is not None]
        current = self.current_widget()
        self._settings.setValue("Session/tabs", json.dumps(tabs))
        self._settings.setValue("Session/current", str(current.file_path) if current and current.file_path else "")
    
    def restore_session(self) -> None:
        """Reopen the tabs of the last session, and unsaved drafts in any case."""
        if self._flag("Session/restore", True):
            try:
                tabs = json.loads(self._settings.value("Session/tabs", "[]"))
            except (TypeError, ValueError):
                tabs = []
            current = self._settings.value("Session/current", "")
            for path, view in tabs:
                if Path(path).exists():
                    self.open_path(path, view=view)
            if current and Path(current).exists():
                self.open_path(current)
        self._restore_drafts()
    
    def _restore_drafts(self) -> None:
        folder = Path(self._services["drafts_dir"])
        for path in sorted(folder.glob("*.json")) if folder.is_dir() else ():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if data.get("kind") == "code":
                editor: Any = CodeWidget(None, self._services, suffix=data.get("suffix", ".txt"))
                self._apply_code_settings(editor)
            else:
                editor = WriterWidget(None, self._services)
            editor.adopt_draft(path, data)
            self._add_tab(editor)
    
    # ------------------------------------------------------------------
    # Help
    # ------------------------------------------------------------------
    
    def _on_shortcuts(self) -> None:
        """Lists the shortcuts from the menus themselves, so the list is always right."""
        rows = []
        for title, entries in SHORTCUT_HINTS:
            rows.append(f"<tr><td colspan=2><h3>{title}</h3></td></tr>")
            rows += [f"<tr><td><b>{keys}</b>&nbsp;&nbsp;</td><td>{text}</td></tr>" for keys, text in entries]
        for menu_action in self.menuBar().actions():
            entries = []
            for name, action in self._all_shortcuts(menu_action.menu(), ""):
                keys = " / ".join(k.toString(QKeySequence.SequenceFormat.NativeText) for k in action.shortcuts())
                entries.append(f"<tr><td><b>{keys}</b>&nbsp;&nbsp;</td><td>{name}</td></tr>")
            if entries:
                title = menu_action.text().replace("&", "")
                rows += [f"<tr><td colspan=2><h3>{title}</h3></td></tr>", *entries]
        dialog = QDialog(self)
        dialog.setWindowTitle("Keyboard Shortcuts")
        dialog.resize(560, 640)
        browser = QTextBrowser()
        browser.setHtml(f"<table cellpadding=3>{''.join(rows)}</table>")
        QVBoxLayout(dialog).addWidget(browser)
        dialog.exec()
    
    def _all_shortcuts(self, menu: Optional[QMenu], prefix: str) -> List[Tuple[str, QAction]]:
        result = []
        for action in menu.actions() if menu is not None else ():
            text = action.text().replace("&", "").rstrip(".")
            if action.menu() is not None:
                result += self._all_shortcuts(action.menu(), f"{prefix}{text}: ")
            elif action.shortcuts():
                result.append((prefix + text, action))
        return result
    
    def _on_about(self) -> None:
        QMessageBox.about(
            self,
            "About Notepad+++",
            "<h2>Notepad+++</h2>"
            f"<p>Version {QApplication.applicationVersion()}</p>"
            "<p>PDF annotation, whiteboards, notes and a small code editor.</p>"
            "<p>Built with Python and PyQt6.</p>",
        )
    
    # ------------------------------------------------------------------
    # Window events
    # ------------------------------------------------------------------
    
    def changeEvent(self, event) -> None:
        super().changeEvent(event)
        if event.type() == event.Type.PaletteChange and hasattr(self, "_statusbar"):
            # Also when the operating system switches between light and dark
            QTimer.singleShot(0, self._update_code_theme)
    
    def _update_code_theme(self) -> None:
        if not self._shutting_down:
            for editor in self._code_editors():
                editor.edit.update_theme()
    
    def dragEnterEvent(self, event) -> None:
        if any(url.isLocalFile() for url in event.mimeData().urls()):
            event.setDropAction(Qt.DropAction.CopyAction)
            event.accept()
    
    def dropEvent(self, event) -> None:
        paths = [url.toLocalFile() for url in event.mimeData().urls() if url.isLocalFile()]
        event.setDropAction(Qt.DropAction.CopyAction)
        event.accept()
        QTimer.singleShot(0, lambda: [self.open_path(path) for path in paths])
    
    def closeEvent(self, event) -> None:
        for widget in self._tabs.widgets():
            if not self._may_close(widget, quitting=True):
                event.ignore()
                return
        self._store_session()
        self._shutting_down = True
        self._sync_timer.stop()
        if self._presentation is not None:
            self._presentation.close()
        self._document_panel.set_editor(None)
        for widget in self._tabs.widgets():
            widget.shutdown()
        self._terminal.shutdown()
        self._tabs.shutdown()
        QApplication.instance().applicationStateChanged.disconnect(self._on_application_state)
        event.accept()
