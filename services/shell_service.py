"""
Shell Service

Finds PowerShell, Python and a C compiler, and builds the command lines that
run code files. PowerShell is used wherever it is installed; on macOS and
Linux without it, the normal system shell takes over.
"""

from __future__ import annotations
import hashlib
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, NamedTuple, Optional

from PyQt6.QtCore import QSettings

PYTHON_SUFFIXES = {".py", ".pyw"}
C_SUFFIXES = {".c"}
CPP_SUFFIXES = {".cpp", ".cc", ".cxx"}
RUNNABLE = PYTHON_SUFFIXES | C_SUFFIXES | CPP_SUFFIXES | {".ps1", ".sh", ".bat"}

# Programs buffer their output when it goes to a panel instead of a console, so
# a prompt before scanf() would stay invisible. This small extra file, compiled
# next to the user's code, switches that off.
UNBUFFERED_SOURCE = """#include <stdio.h>
__attribute__((constructor)) static void npp_unbuffered(void) { setvbuf(stdout, NULL, _IONBF, 0); }
"""


class RunError(Exception):
    """The file cannot be run; the message says what is missing."""


class Shell(NamedTuple):
    program: str
    arguments: List[str]
    is_powershell: bool

    @property
    def name(self) -> str:
        return "PowerShell" if self.is_powershell else Path(self.program).name


def find_shell() -> Shell:
    for name in ("pwsh", "powershell"):
        program = shutil.which(name)
        if program:
            arguments = ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "-"]
            return Shell(program, arguments, True)
    return Shell(shutil.which("bash") or "/bin/sh", [], False)


def shell_environment() -> Dict[str, str]:
    """Extra variables that make programs behave well inside the panel."""
    return {
        "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8", "NO_COLOR": "1", "TERM": "dumb",
        "POWERSHELL_UPDATECHECK": "Off", "POWERSHELL_TELEMETRY_OPTOUT": "1",
    }


def quote(text: str, powershell: bool) -> str:
    if powershell:
        return "'" + text.replace("'", "''") + "'"
    return "'" + text.replace("'", "'\\''") + "'"


def find_python() -> str:
    chosen = QSettings().value("Code/python", "")
    if chosen and Path(chosen).exists():
        return chosen
    if not getattr(sys, "frozen", False) and sys.executable:
        console = Path(sys.executable).with_name(Path(sys.executable).name.replace("pythonw", "python"))
        return str(console if console.exists() else sys.executable)
    program = shutil.which("python3") or shutil.which("python") or shutil.which("py")
    if not program:
        raise RunError("Python was not found.\n\nInstall it from python.org, or choose it with Run > Python Interpreter.")
    return program


def find_compiler(cpp: bool) -> str:
    chosen = QSettings().value("Code/compiler", "")
    if chosen and Path(chosen).exists():
        if cpp:
            # gcc and clang come with a C++ twin in the same folder
            path = Path(chosen)
            for c_name, cpp_name in (("clang", "clang++"), ("gcc", "g++")):
                twin = path.with_name(path.name.replace(c_name, cpp_name))
                if c_name in path.name and twin.exists():
                    return str(twin)
        return chosen
    for name in ("g++", "clang++", "c++") if cpp else ("gcc", "clang", "cc"):
        program = shutil.which(name)
        if program:
            return program
    raise RunError(
        "No C compiler was found.\n\nInstall MinGW-w64 (gcc) or LLVM (clang) and make sure it is in PATH, "
        "or choose it with Run > C Compiler."
    )


def run_command(path: Path, build_dir: Path, powershell: bool, arguments: str = "") -> str:
    """Shell command that runs a file; C and C++ are compiled first."""
    def q(value) -> str:
        return quote(str(value), powershell)

    call = "& " if powershell else ""
    extra = f" {arguments.strip()}" if arguments.strip() else ""
    suffix = path.suffix.lower()
    if suffix in PYTHON_SUFFIXES:
        return f"{call}{q(find_python())} -u {q(path)}{extra}"
    if suffix in C_SUFFIXES | CPP_SUFFIXES:
        target = binary_path(path, build_dir)
        helper = build_dir / ("unbuffered.cpp" if suffix in CPP_SUFFIXES else "unbuffered.c")
        helper.write_text(UNBUFFERED_SOURCE, encoding="ascii")
        compiler = find_compiler(suffix in CPP_SUFFIXES)
        build = f"{call}{q(compiler)} -g -Wall {q(path)} {q(helper)} -o {q(target)} -lm"
        if powershell:
            return f"{build}; if ($LASTEXITCODE -eq 0) {{ & {q(target)}{extra} }}"
        return f"{build} && {q(target)}{extra}"
    if suffix == ".ps1":
        if powershell:
            return f"& {q(path)}{extra}"
        raise RunError("PowerShell is not installed, so .ps1 files cannot be run.")
    if suffix == ".sh":
        bash = shutil.which("bash")
        if not bash:
            raise RunError("bash is not installed, so .sh files cannot be run.")
        return f"{call}{q(bash)} {q(path)}{extra}"
    if suffix == ".bat" and sys.platform == "win32":
        return f"{call}{q(path)}{extra}"
    raise RunError(f"Files of type '{suffix or path.name}' cannot be run.")


def binary_path(path: Path, build_dir: Path) -> Path:
    """One build folder per source file, so equal names do not collide."""
    folder = build_dir / hashlib.sha1(str(path).encode()).hexdigest()[:12]
    folder.mkdir(parents=True, exist_ok=True)
    return folder / (path.stem + (".exe" if sys.platform == "win32" else ""))


def open_external(command: str, folder: Path, shell: Optional[Shell] = None) -> None:
    """Run a command in a separate console window that stays open."""
    shell = shell or find_shell()
    if sys.platform == "win32":
        subprocess.Popen(
            [shell.program, "-NoLogo", "-ExecutionPolicy", "Bypass", "-NoExit", "-Command", command],
            cwd=folder, creationflags=subprocess.CREATE_NEW_CONSOLE,
        )
        return
    if shell.is_powershell:
        line = f"{quote(shell.program, False)} -NoLogo -NoExit -Command {quote(command, False)}"
    else:
        line = f"{command}; exec {quote(shell.program, False)}"
    line = f"cd {quote(str(folder), False)} && {line}"
    if sys.platform == "darwin":
        script = line.replace("\\", "\\\\").replace('"', '\\"')
        subprocess.Popen(["osascript", "-e", f'tell application "Terminal" to do script "{script}"',
                          "-e", 'tell application "Terminal" to activate'])
        return
    for name, flag in (("x-terminal-emulator", "-e"), ("gnome-terminal", "--"), ("konsole", "-e"), ("xterm", "-e")):
        program = shutil.which(name)
        if program:
            subprocess.Popen([program, flag, "sh", "-c", line], start_new_session=True)
            return
    raise RunError("No terminal program was found.")


def kill_tree(pid: int) -> None:
    """Stop a shell started by us together with everything it started."""
    if pid <= 0:
        return
    if sys.platform == "win32":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(pid)],
            capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return
    import signal

    # Programs outlive a killed shell, so find the whole family first
    listing = subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True).stdout
    children: Dict[int, List[int]] = {}
    for line in listing.splitlines():
        child, parent = map(int, line.split())
        children.setdefault(parent, []).append(child)
    family = [pid]
    for member in family:
        family.extend(children.get(member, ()))
    for member in family:
        try:
            os.kill(member, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
