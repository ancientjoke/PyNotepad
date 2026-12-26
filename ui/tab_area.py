"""
Tab Area

The document tabs, in one or two views side by side (or stacked). Commands go
to the view that was used last.
"""

from __future__ import annotations
from typing import List, Optional

from PyQt6 import sip
from PyQt6.QtCore import QPoint, Qt, pyqtSignal
from PyQt6.QtWidgets import QApplication, QSplitter, QTabWidget, QWidget

from ui import motion


class _Tabs(QTabWidget):
    def __init__(self, area: TabArea):
        super().__init__()
        self.setTabsClosable(True)
        self.setMovable(True)
        self.setDocumentMode(True)
        self.setElideMode(Qt.TextElideMode.ElideMiddle)
        self.setUsesScrollButtons(True)
        bar = self.tabBar()
        bar.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
        bar.customContextMenuRequested.connect(lambda pos: self._show_menu(area, pos))
        self._area = area
        bar.installEventFilter(self)
        self.tabCloseRequested.connect(lambda index: area.close_requested.emit(self.widget(index)))
        self._shown: Optional[QWidget] = None
        self.currentChanged.connect(self._on_current_changed)

    def _on_current_changed(self, _index: int) -> None:
        """Let the previous document dissolve into the new one."""
        old, new = self._shown, self.currentWidget()
        self._shown = new
        alive = old is not None and not sip.isdeleted(old) and self.indexOf(old) >= 0
        if alive and new is not None and old is not new and motion.enabled() and self.isVisible():
            motion.fade(new, old.grab())
        self._area.activate(self)

    def _show_menu(self, area: TabArea, pos: QPoint) -> None:
        index = self.tabBar().tabAt(pos)
        if index >= 0:
            area.menu_requested.emit(self.widget(index), self.tabBar().mapToGlobal(pos))

    def eventFilter(self, watched, event) -> bool:
        if watched is self.tabBar():
            if event.type() == event.Type.MouseButtonRelease and event.button() == Qt.MouseButton.MiddleButton:
                index = self.tabBar().tabAt(event.position().toPoint())
                if index >= 0:
                    self._area.close_requested.emit(self.widget(index))
                    return True
            if event.type() == event.Type.MouseButtonPress:
                self._area.activate(self)
        return super().eventFilter(watched, event)


class TabArea(QSplitter):
    """
    Signals:
        current_changed: Another document became the active one
        close_requested: A tab should be closed (widget)
        menu_requested: Context menu of a tab (widget, position)
    """

    current_changed = pyqtSignal()
    close_requested = pyqtSignal(object)
    menu_requested = pyqtSignal(object, QPoint)

    def __init__(self, parent: Optional[QWidget] = None):
        super().__init__(Qt.Orientation.Horizontal, parent)
        self.setChildrenCollapsible(False)
        self._views = [_Tabs(self), _Tabs(self)]
        self._active = self._views[0]
        for view in self._views:
            self.addWidget(view)
        self._views[1].hide()
        QApplication.instance().focusChanged.connect(self._on_focus_changed)

    # Contents --------------------------------------------------------------

    def widgets(self) -> List[QWidget]:
        return [view.widget(i) for view in self._views for i in range(view.count())]

    def current(self) -> Optional[QWidget]:
        return self._active.currentWidget()

    def add(self, widget: QWidget, title: str, view: Optional[int] = None) -> None:
        target = self._views[view] if view is not None else self._active
        target.addTab(widget, title)
        target.show()
        self.show_widget(widget)

    def remove(self, widget: QWidget) -> None:
        view = self._view_of(widget)
        if view is not None:
            view.removeTab(view.indexOf(widget))
            self._tidy()

    def show_widget(self, widget: QWidget) -> None:
        view = self._view_of(widget)
        if view is not None:
            view.setCurrentWidget(widget)
            self.activate(view)
            widget.setFocus()

    def set_title(self, widget: QWidget, title: str, tooltip: str) -> None:
        view = self._view_of(widget)
        if view is not None:
            index = view.indexOf(widget)
            if view.tabText(index) != title:
                view.setTabText(index, title)
            view.setTabToolTip(index, tooltip)

    def _view_of(self, widget: QWidget) -> Optional[_Tabs]:
        return next((view for view in self._views if view.indexOf(widget) >= 0), None)

    def view_index(self, widget: QWidget) -> int:
        view = self._view_of(widget)
        return self._views.index(view) if view is not None else 0

    # Views --------------------------------------------------------------------

    @property
    def is_split(self) -> bool:
        return all(view.count() for view in self._views)

    def move_to_other_view(self, widget: QWidget) -> None:
        """Show two documents at the same time, like in Notepad++."""
        source = self._view_of(widget)
        if source is None or (source.count() == 1 and not self.is_split):
            return
        target = self._views[1 - self._views.index(source)]
        title, tip = source.tabText(source.indexOf(widget)), source.tabToolTip(source.indexOf(widget))
        first_split = not self.is_split
        target.addTab(widget, title)
        target.setTabToolTip(target.indexOf(widget), tip)
        target.show()
        if first_split:
            self.setSizes([1000, 1000])
        self.show_widget(widget)
        self._tidy()

    def _tidy(self) -> None:
        """Hide an empty second view."""
        first, second = self._views
        if first.count() == 0 and second.count() > 0:
            while second.count():
                widget, title, tip = second.widget(0), second.tabText(0), second.tabToolTip(0)
                first.addTab(widget, title)
                first.setTabToolTip(first.indexOf(widget), tip)
        second.setVisible(second.count() > 0)
        if self._active.count() == 0:
            self._active = first
        self.current_changed.emit()

    def activate(self, view: _Tabs) -> None:
        self._active = view
        self.current_changed.emit()

    def _on_focus_changed(self, _old, new) -> None:
        for view in self._views:
            if new is not None and view is not self._active and view.isAncestorOf(new):
                self.activate(view)

    def step(self, direction: int) -> None:
        """Next or previous tab."""
        view = self._active
        if view.count() > 1:
            view.setCurrentIndex((view.currentIndex() + direction) % view.count())
            view.currentWidget().setFocus()

    def shutdown(self) -> None:
        QApplication.instance().focusChanged.disconnect(self._on_focus_changed)


