"""
Builds Notepad+++ as a program file that runs without Python.

Windows: double-click build_exe.bat. Elsewhere: python3 build_exe.py
Run it again whenever you want: it always builds the newest code.

    --folder    a folder instead of a single file; starts faster
    --clean     set up the build environment from scratch
"""

from __future__ import annotations
import hashlib
import os
import shutil
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENVIRONMENT = ROOT / ".venv-build"
NAME = "Notepad+++"


def environment_python() -> Path:
    return ENVIRONMENT / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")


def prepare_environment() -> None:
    """Own Python environment for building; libraries are only installed when the list changes."""
    requirements = ROOT / "requirements.txt"
    wanted = hashlib.sha256(requirements.read_bytes() + sys.version.encode()).hexdigest()
    stamp = ENVIRONMENT / "installed.txt"
    if environment_python().exists() and stamp.exists() and stamp.read_text() == wanted:
        print("1/3  Build environment is ready")
        return
    print("1/3  Setting up the build environment (only needed the first time)...")
    venv.create(ENVIRONMENT, with_pip=True, clear=True)
    subprocess.run(
        [environment_python(), "-m", "pip", "install", "--disable-pip-version-check", "-q",
         "-r", str(requirements), "pyinstaller>=6.9"],
        check=True,
    )
    stamp.write_text(wanted)


def output(one_file: bool) -> Path:
    program = NAME + (".exe" if sys.platform == "win32" else "")
    return ROOT / "dist" / program if one_file else ROOT / "dist" / NAME / program


def remove_old(one_file: bool) -> None:
    """Windows does not let a running program be replaced; say so instead of failing later."""
    target = output(one_file)
    try:
        if target.parent != ROOT / "dist":
            shutil.rmtree(target.parent, ignore_errors=False) if target.parent.exists() else None
        elif target.is_dir():
            shutil.rmtree(target)
        else:
            target.unlink(missing_ok=True)
    except PermissionError:
        sys.exit(f"\n{NAME} is still running. Close it and start the build again.")


def main() -> None:
    if sys.version_info < (3, 10):
        sys.exit("Python 3.10 or newer is needed. Get it from https://www.python.org/downloads/")
    one_file = "--folder" not in sys.argv
    if "--clean" in sys.argv:
        shutil.rmtree(ENVIRONMENT, ignore_errors=True)
    prepare_environment()
    remove_old(one_file)
    print("2/3  Building, this takes a minute or two...")
    result = subprocess.run(
        [environment_python(), "-m", "PyInstaller", "--noconfirm", "--log-level", "WARN",
         "--distpath", str(ROOT / "dist"), "--workpath", str(ROOT / "build"), str(ROOT / f"{NAME}.spec")],
        cwd=ROOT, env={**os.environ, "NPP_ONE_FILE": "1" if one_file else "0"},
    )
    if result.returncode or not output(one_file).exists():
        sys.exit("\nThe build failed. The messages above say why.")
    print(f"3/3  Done: {output(one_file)}")
    print("\nYou only need to build again when a new version asks for it.")
    print("Otherwise use Help > Update inside the program.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError:
        sys.exit("\nThe libraries could not be installed. Check your internet connection and try again.")
