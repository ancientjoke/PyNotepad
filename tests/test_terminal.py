import shutil
import sys

import pytest
from conftest import wait_until

from services.shell_service import RunError, Shell, find_shell, quote, run_command
from ui.terminal_panel import TerminalPanel

SHELLS = [find_shell()]
if SHELLS[0].is_powershell and shutil.which("bash") and sys.platform != "win32":
    SHELLS.append(Shell(shutil.which("bash"), [], False))


@pytest.fixture(params=SHELLS, ids=lambda shell: shell.name)
def terminal(request, app, monkeypatch):
    monkeypatch.setattr("ui.terminal_panel.find_shell", lambda: request.param)
    panel = TerminalPanel()
    yield panel
    panel.shutdown()


@pytest.fixture
def folder(tmp_path):
    path = tmp_path / "My Kód (1)"
    path.mkdir()
    return path


def run(terminal, path, arguments=""):
    build = path.parent / "build"
    build.mkdir(exist_ok=True)
    command = run_command(path, build, terminal.shell.is_powershell, arguments)
    terminal.execute(command, folder=path.parent, shown=f"run {path.name}", literal=command.isascii())


def type_line(terminal, text):
    terminal._input.setText(text)
    terminal._submit()


def finished(terminal):
    return wait_until(lambda: not terminal.running, 20)


def test_python_with_input_and_arguments(terminal, folder):
    script = folder / "it's.py"
    script.write_text('import sys\nname = input("Name? ")\nprint("Hi", name, sys.argv[1:])\nsys.exit(3)\n', encoding="utf-8")
    run(terminal, script, '1 "two words"')
    assert wait_until(lambda: "Name? " in terminal.output_text(), 20)  # visible before any newline
    type_line(terminal, "Zoë")
    assert finished(terminal)
    assert "Hi Zoë ['1', 'two words']" in terminal.output_text()
    assert "exit code 3" in terminal.output_text()


@pytest.mark.skipif(not (shutil.which("gcc") or shutil.which("clang")), reason="needs a C compiler")
def test_c_program(terminal, folder):
    source = folder / "calc.c"
    source.write_text(
        '#include <stdio.h>\n#include <math.h>\nint main(void)\n{\n    int n;\n    printf("Number? ");\n'
        '    scanf("%d", &n);\n    printf("%.1f\\n", sqrt(n));\n    return 0;\n}\n'
    )
    run(terminal, source)
    assert wait_until(lambda: "Number? " in terminal.output_text(), 20)
    type_line(terminal, "16")
    assert finished(terminal)
    assert "4.0" in terminal.output_text() and "exit code 0" in terminal.output_text()


@pytest.mark.skipif(not (shutil.which("gcc") or shutil.which("clang")), reason="needs a C compiler")
def test_compile_error_does_not_run_and_can_be_clicked(terminal, folder):
    source = folder / "bad.c"
    source.write_text("int main(void)\n{\n    int x = ;\n}\n")
    run(terminal, source)
    assert finished(terminal)
    assert "exit code 0" not in terminal.output_text()
    places = []
    terminal.location_activated.connect(lambda *place: places.append(place))
    terminal._open_location(next(line for line in terminal.output_text().split("\n") if "bad.c:3" in line))
    assert places == [(str(source), 3, 13)]


def test_commands_keep_folder_and_variables(terminal, folder):
    terminal.open_folder(folder)
    assert finished(terminal)
    assert terminal._folder == folder
    if terminal.shell.is_powershell:
        type_line(terminal, "$x = 'ąę'; $x + '!'")
    else:
        type_line(terminal, "x='ąę'; echo \"$x!\"")
    assert finished(terminal)
    assert "ąę!" in terminal.output_text()
    type_line(terminal, "cd ..")
    assert finished(terminal)
    assert terminal._folder == folder.parent
    type_line(terminal, "if (" if terminal.shell.is_powershell else "echo 'open")
    assert finished(terminal)  # broken syntax must not hang the panel
    type_line(terminal, "echo still-alive")
    assert finished(terminal)
    assert terminal.output_text().count("still-alive") == 2


def test_stop_ends_the_program(terminal, folder):
    script = folder / "loop.py"
    marker = folder / "ticks.txt"
    script.write_text(
        "import time\nwhile True:\n    open(r'%s', 'a').write('x')\n    print('tick')\n    time.sleep(0.05)\n" % marker,
        encoding="utf-8",
    )
    run(terminal, script)
    assert wait_until(lambda: "tick" in terminal.output_text(), 20)
    terminal.stop()
    assert not terminal.running and "Stopped" in terminal.output_text()
    size = marker.stat().st_size
    assert not wait_until(lambda: marker.stat().st_size > size, 0.4)
    type_line(terminal, "echo again")
    assert finished(terminal) and terminal.output_text().rstrip().endswith("again")


def test_quoting():
    assert quote("it's", True) == "'it''s'"
    assert quote("it's", False) == "'it'\\''s'"


def test_unknown_files_are_refused(tmp_path):
    with pytest.raises(RunError):
        run_command(tmp_path / "picture.png", tmp_path, True)


def test_missing_compiler_is_explained(tmp_path, monkeypatch):
    monkeypatch.setattr("services.shell_service.shutil.which", lambda _name: None)
    with pytest.raises(RunError, match="C compiler"):
        run_command(tmp_path / "a.c", tmp_path, True)
