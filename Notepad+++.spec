# -*- mode: python ; coding: utf-8 -*-
# Used by build_exe.py. The program code goes in as plain files, not as part of
# the frozen modules, so that the updater can replace it later.

import json
import os
import shutil
import sys
import time

sys.path.insert(0, SPECPATH)
import updater
from pathlib import Path
from PyInstaller.utils.hooks import collect_submodules

root = Path(SPECPATH)
one_file = os.environ.get('NPP_ONE_FILE', '1') == '1'

# The code, together with the time of the build
app = root / 'build' / 'app'
shutil.rmtree(app, ignore_errors=True)
for path in updater.program_files(root):
    (app / path).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / path, app / path)
(app / 'build.json').write_text(json.dumps({'time': time.time()}))

# Everything the code imports...
own = {path.parts[0].removesuffix('.py') for path in updater.program_files(root)}
modules = {'matplotlib.backends.backend_agg', 'matplotlib.figure', 'pymupdf', 'numpy', 'PyQt6.sip', 'PyQt6.QtSvg'}
for path in updater.program_files(root):
    if path.suffix == '.py':
        modules.update(updater.required_modules((root / path).read_text(encoding='utf-8')))
modules = {name for name in modules if name.split('.')[0] not in own and name != 'updater'}
# ...and the rest of the standard library, so that future versions can use it, too
unused = {
    'antigravity', 'ensurepip', 'idlelib', 'lib2to3', 'pydoc_data', 'test', 'this', 'tkinter', 'turtle',
    'turtledemo', 'venv',
}
modules |= {name for name in sys.stdlib_module_names if name not in unused and not name.startswith('_')}
for package in ('concurrent', 'ctypes', 'email', 'html', 'http', 'importlib', 'json', 'logging', 'sqlite3', 'urllib', 'xml'):
    modules.update(collect_submodules(package))

analysis = Analysis(
    ['launcher.py'],
    pathex=[],
    binaries=[],
    datas=[(str(app), 'app')],
    hiddenimports=sorted(modules),
    hookspath=[],
    hooksconfig={'matplotlib': {'backends': 'Agg'}},
    runtime_hooks=[],
    # Must not be frozen in, or the built-in code would win over an update
    excludes=sorted(own - {'updater'}) + ['tkinter', 'IPython', 'pytest', 'PyQt5', 'PySide6'],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(analysis.pure)

icon = {'win32': 'notepadplusplusplus.ico', 'darwin': 'notepadplusplusplus.icns'}.get(sys.platform)
icon = [icon] if icon and (root / icon).exists() else None
contents = [] if not one_file else [analysis.binaries, analysis.datas]
exe = EXE(
    pyz,
    analysis.scripts,
    *contents,
    exclude_binaries=not one_file,
    name='Notepad+++',
    debug=False,
    strip=False,
    upx=False,
    console=False,
    icon=icon,
)
if not one_file:
    COLLECT(exe, analysis.binaries, analysis.datas, strip=False, upx=False, name='Notepad+++')
