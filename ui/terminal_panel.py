"""
Terminal Panel

A PowerShell (or system shell) session inside the main window. Runs code files
and typed commands, passes input to running programs, and jumps to the source
line when an error message is double-clicked.
"""

from __future__ import annotations
import codecs
import re
import time
from pathlib import Path
from typing import List, Optional

from PyQt6.QtCore import QProcess, QProcessEnvironment, Qt, pyqtSignal
from PyQt6.QtGui import QColor, QFont, QTextCharFormat, QTextCursor
from PyQt6.QtWidgets import QHBoxLayout, QLabel, QLineEdit, QPlainTextEdit, QToolButton, QVBoxLayout, QWidget

from services.shell_service import find_shell, kill_tree, quote, shell_environment

MARK = "\x01"
MARKER = re.compile(MARK + r"NPP:(-?\d*):([^\x01]*)" + MARK + r"\r?\n?")
ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07")
# "file.py", line 12   |   file.c:12:5:
LOCATIONS = (
    re.compile(r'File "(?P<file>[^"]+)", line (?P<line>\d+)'),
    re.compile(r"(?P<file>(?:[A-Za-z]:)?[^:*?\"<>|\n]+?\.\w+):(?P<line>\d+)(?::(?P<column>\d+))?"),
)


class CommandLine(QLineEdit):
    """Input line with a history on the arrow keys."""

    interrupt = pyqtSignal()

    def __init__(self):
        super().__init__()
        self._history: List[str] = []
        self._position = 0

    def remember(self, text: str) -> None:
        if text and (not self._history or self._history[-1] != text):
            self._history.append(text)
        self._position = len(self._history)

    def keyPressEvent(self, event) -> None:
        if event.key() in (Qt.Key.Key_Up, Qt.Key.Key_Down) and self._history:
            step = -1 if event.key() == Qt.Key.Key_Up else 1
            self._position = max(0, min(len(self._history), self._position + step))
            self.setText(self._history[self._position] if self._position < len(self._history) else "")
            return
        control = event.modifiers() == Qt.KeyboardModifier.ControlModifier
        if control and event.key() == Qt.Key.Key_C and not self.hasSelectedText():
            self.interrupt.emit()
            return
        super().keyPressEvent(event)


class OutputView(QPlainTextEdit):
    double_clicked = pyqtSignal(str)

    def mouseDoubleClickEvent(self, event) -> None:
        self.double_clicked.emit(self.cursorForPosition(event.position().toPoint()).block().text())
        super().mouseDoubleClickEvent(event)


class TerminalPanel(QWidget):
    """
    Signals:
        location_activated: An error message was double-clicked (path, line, column)
        running_changed: A command started or finished
    """

    location_activated = pyqtSignal(str, int, int)
    running_changed = pyqtSignal(bool)
    run_requested = pyqtSignal()

    def __init__(self, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self._shell = find_shell()
        self._process: Optional[QProcess] = None
        self._folder = Path.home()
        self._running = False
        self._started = 0.0
        self._pending = ""
        self._announce = False
        self._build_ui()

    def _build_ui(self) -> None:
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        bar = QHBoxLayout()
        bar.setContentsMargins(6, 2, 6, 2)
        self._status = QLabel(self._shell.name)
        bar.addWidget(self._status, 1)
        self._run_button = self._button("Run", "Run the current file (F5)", self.run_requested.emit)
        self._stop_button = self._button("Stop", "Stop the running program (Ctrl+C)", self.stop)
        self._stop_button.setEnabled(False)
        for button in (
            self._run_button, self._stop_button,
            self._button("Clear", "Clear the output", self.clear),
            self._button("Restart", "Start a new shell", self.restart),
        ):
            bar.addWidget(button)
        layout.addLayout(bar)

        font = QFont("Consolas")
        font.setStyleHint(QFont.StyleHint.Monospace)
        font.setPointSize(10)
        self._output = OutputView()
        self._output.setReadOnly(True)
        self._output.setMaximumBlockCount(10_000)
        self._output.setFont(font)
        self._output.setStyleSheet("QPlainTextEdit { background: #1e1e1e; color: #d4d4d4; border: none; padding: 4px; }")
        self._output.double_clicked.connect(self._open_location)
        layout.addWidget(self._output, 1)

        line = QHBoxLayout()
        line.setContentsMargins(6, 3, 6, 3)
        self._prompt = QLabel()
        self._prompt.setFont(font)
        self._input = CommandLine()
        self._input.setFont(font)
        self._input.returnPressed.connect(self._submit)
        self._input.interrupt.connect(self.stop)
        line.addWidget(self._prompt)
        line.addWidget(self._input, 1)
        layout.addLayout(line)
        self.setFocusProxy(self._input)
        self._show_state()

    @staticmethod
    def _button(text: str, tip: str, slot) -> QToolButton:
        button = QToolButton()
        button.setText(text)
        button.setToolTip(tip)
        button.clicked.connect(lambda: slot())
        return button

    # ------------------------------------------------------------------
    # Shell process
    # ------------------------------------------------------------------

    @property
    def shell(self):
        return self._shell

    @property
    def running(self) -> bool:
        return self._running

    def _ensure_process(self) -> bool:
        if self._process is not None and self._process.state() != QProcess.ProcessState.NotRunning:
            return True
        process = QProcess(self)
        environment = QProcessEnvironment.systemEnvironment()
        for name, value in shell_environment().items():
            environment.insert(name, value)
        process.setProcessEnvironment(environment)
        process.setProcessChannelMode(QProcess.ProcessChannelMode.MergedChannels)
        process.setWorkingDirectory(str(self._folder if self._folder.is_dir() else Path.home()))
        if hasattr(process, "setUnixProcessParameters") and hasattr(QProcess, "UnixProcessFlag"):
            # An own process group lets Stop end the program and its children
            process.setUnixProcessParameters(QProcess.UnixProcessFlag.CreateNewSession)
        process.readyReadStandardOutput.connect(self._read)
        process.finished.connect(self._on_finished)
        process.start(self._shell.program, self._shell.arguments)
        if not process.waitForStarted(5000):
            self._write(f"{self._shell.program} could not be started: {process.errorString()}\n", "#f48771")
            return False
        self._process = process
        self._decoder = codecs.getincrementaldecoder("utf-8")("replace")
        self._pending = ""
        if self._shell.is_powershell:
            self._send(
                "try { [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); "
                "$OutputEncoding=[Console]::OutputEncoding } catch {}; $ProgressPreference='SilentlyContinue'"
            )
        return True

    def _send(self, line: str) -> None:
        self._process.write((line + "\n").encode("utf-8"))

    def _with_marker(self, command: str, literal: bool) -> str:
        """
        One input line that runs the command, then prints a marker with the exit
        code and folder. It has to be a single line: anything after it would be
        read by the running program as its input.
        """
        if not self._shell.is_powershell:
            wrapped = command if literal else f"eval {quote(command, False)}"
            return f"{wrapped}; printf '\\001NPP:%s:%s\\001\\n' \"$?\" \"$PWD\""
        if not literal or not command.isascii():
            # Pure ASCII on the wire, whatever code page the console uses
            escaped = "".join(
                "\\\\" if char == "\\" else char if " " <= char <= "~" else "".join(
                    f"\\u{unit:04x}" for unit in _utf16(char)
                ) for char in command
            ).replace("'", "''")
            command = f"Invoke-Expression ([regex]::Unescape('{escaped}'))"
        return (
            f"$global:LASTEXITCODE=0; {command}; "
            "[Console]::Out.WriteLine([char]1+'NPP:'+[int]$LASTEXITCODE+':'+$PWD.ProviderPath+[char]1)"
        )

    def execute(self, command: str, folder: Optional[Path] = None, shown: str = "", literal: bool = False) -> None:
        """
        Run a command, in `folder` if given. `shown` replaces it in the output.
        `literal` is for generated commands that need no protection.
        """
        if self._running:
            self.stop()
        self._announce = bool(shown)
        shown = shown or command
        changed = folder is not None and folder != self._folder
        if changed:
            self._folder = folder
        if not self._ensure_process():
            return
        if changed:
            change = f"Set-Location -LiteralPath {quote(str(folder), True)}" if self._shell.is_powershell \
                else f"cd {quote(str(folder), False)}"
            command = f"{change}; {command}"
            literal = literal and str(folder).isascii()
        self._write(f"{self._prompt_text()} {shown}\n", "#9cdcfe")
        self._started = time.monotonic()
        self._set_running(True)
        self._send(self._with_marker(command, literal))

    def open_folder(self, folder: Path) -> None:
        """Change to a folder, starting the shell if necessary."""
        if not self._running:
            change = f"Set-Location -LiteralPath {quote(str(folder), True)}" if self._shell.is_powershell \
                else f"cd {quote(str(folder), False)}"
            self.execute(change)

    def _submit(self) -> None:
        text = self._input.text()
        self._input.clear()
        if self._running:
            self._write(text + "\n", "#ce9178")
            self._send(text)
            return
        self._input.remember(text)
        if text.strip() in ("cls", "clear"):
            self.clear()
        elif text.strip() == "exit":
            self.restart()
        elif text.strip():
            self.execute(text)

    def stop(self) -> None:
        """Stop the running program. The next command starts a fresh shell in the same folder."""
        if self._process is None:
            return
        process, self._process = self._process, None
        process.readyReadStandardOutput.disconnect(self._read)
        process.finished.disconnect(self._on_finished)
        kill_tree(int(process.processId()))
        process.waitForFinished(2000)
        process.deleteLater()
        if self._running:
            self._write("\nStopped\n", "#f48771")
            self._set_running(False)

    def restart(self) -> None:
        self.stop()
        self.clear()

    def shutdown(self) -> None:
        self.stop()

    def clear(self) -> None:
        self._output.clear()

    # ------------------------------------------------------------------
    # Output
    # ------------------------------------------------------------------

    def _read(self) -> None:
        if self._process is None:
            return
        self._pending += self._decoder.decode(bytes(self._process.readAllStandardOutput()))
        while True:
            match = MARKER.search(self._pending)
            if match is None:
                break
            self._write(self._pending[:match.start()])
            self._pending = self._pending[match.end():]
            self._folder = Path(match.group(2))
            self._command_done(int(match.group(1) or 0))
        # Keep a marker that has only partly arrived for the next round
        cut = self._pending.find(MARK)
        ready, self._pending = (self._pending, "") if cut < 0 else (self._pending[:cut], self._pending[cut:])
        self._write(ready)

    def _command_done(self, code: int) -> None:
        if self._announce:
            if not self._at_line_start():
                self._write("\n")
            seconds = time.monotonic() - self._started
            self._write(f"Finished with exit code {code} in {seconds:.2f} s\n", "#6a9955" if code == 0 else "#f48771")
        self._set_running(False)

    def _at_line_start(self) -> bool:
        return not self._output.document().lastBlock().text()

    def _on_finished(self, *_args) -> None:
        if self._process is not None:
            self._write(self._pending)
            self._pending = ""
            self._process.deleteLater()
            self._process = None
        if self._running:
            self._write("The shell has ended\n", "#f48771")
        self._set_running(False)

    def _write(self, text: str, color: str = "") -> None:
        if not text:
            return
        text = ANSI.sub("", text).replace("\r\n", "\n").replace("\r", "\n")
        bar = self._output.verticalScrollBar()
        follow = bar.value() >= bar.maximum() - 4
        cursor = QTextCursor(self._output.document())
        cursor.movePosition(QTextCursor.MoveOperation.End)
        style = QTextCharFormat()
        style.setForeground(QColor(color or "#d4d4d4"))
        cursor.insertText(text, style)
        if follow:
            bar.setValue(bar.maximum())

    def output_text(self) -> str:
        return self._output.toPlainText()

    def _open_location(self, line: str) -> None:
        for pattern in LOCATIONS:
            match = pattern.search(line)
            if match is None:
                continue
            path = Path(match["file"].strip())
            path = path if path.is_absolute() else self._folder / path
            if path.is_file():
                column = match.groupdict().get("column")
                self.location_activated.emit(str(path), int(match["line"]), int(column or 1))
                return

    # State ----------------------------------------------------------------

    def _prompt_text(self) -> str:
        return f"PS {self._folder}>" if self._shell.is_powershell else f"{self._folder}$"

    def _set_running(self, running: bool) -> None:
        self._running = running
        self._show_state()
        self.running_changed.emit(running)

    def _show_state(self) -> None:
        self._stop_button.setEnabled(self._running)
        self._status.setText(f"{self._shell.name} - running..." if self._running else self._shell.name)
        folder = str(self._folder)
        short = folder if len(folder) < 40 else "..." + folder[-36:]
        self._prompt.setText("input:" if self._running else f"PS {short}>" if self._shell.is_powershell else f"{short}$")
        self._prompt.setToolTip(folder)
        self._input.setPlaceholderText(
            "Type input for the program and press Enter" if self._running else "Type a command and press Enter"
        )


def _utf16(char: str) -> List[int]:
    data = char.encode("utf-16-be")
    return [int.from_bytes(data[i:i + 2], "big") for i in range(0, len(data), 2)]
