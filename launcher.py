"""
Launcher

This is what the .exe starts. It picks the installed version of the program
(see updater.py) and runs it. If a new version fails to start, the program
starts again with the one before it.

Extra options: --update <folder or zip>, --go-back
"""

from __future__ import annotations
import importlib
import sys
import traceback
from pathlib import Path

import updater


def show_error(text: str) -> None:
    """Without the program there is no window either, so ask the system for one."""
    print(text, file=sys.stderr)
    if sys.platform == "win32":
        import ctypes

        ctypes.windll.user32.MessageBoxW(None, text, "Notepad+++", 0x10)


def run(release: updater.Release) -> int:
    sys.path.insert(0, str(release.folder))
    return importlib.import_module("main").main()


def main() -> int:
    bundle = Path(getattr(sys, "_MEIPASS", Path(__file__).parent))
    builtin = bundle / "app"
    manager = updater.Updater(updater.app_data_dir() / "versions", builtin if builtin.is_dir() else None)
    updater.running = manager
    sys.dont_write_bytecode = False  # compiled once, every later start is faster
    arguments = sys.argv[1:]
    if arguments[:1] == ["--update"] and len(arguments) > 1:
        release = manager.install(Path(arguments[1]))
        print(f"Installed version {release.version}")
        return 0
    if arguments[:1] == ["--go-back"]:
        print(f"Back to version {manager.go_back().version}")
        return 0

    release = manager.choose()
    try:
        code = run(release)
    except Exception:
        if manager.previous is None:
            raise
        traceback.print_exc()
        updater.restart(arguments)  # notices the failed start and goes back
        return 1
    if code in (0, updater.RESTART_CODE):
        manager.confirm()
    if code == updater.RESTART_CODE:
        updater.restart()
        return 0
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except updater.UpdateError as error:
        show_error(str(error))
        sys.exit(1)
    except Exception:
        show_error(f"Notepad+++ could not be started.\n\n{traceback.format_exc()}")
        sys.exit(1)
