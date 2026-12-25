"""
Board Store

Reads and writes whiteboard files (.nppboard, plain JSON). Pictures are kept
once in an asset folder, named by content hash, so that saving a board stays
fast no matter how many photos are on it.
"""

from __future__ import annotations
import hashlib
import json
from pathlib import Path
from typing import Any, Dict, Iterable

from PyQt6.QtCore import QBuffer, QIODevice
from PyQt6.QtGui import QImage

from core.pdf_session import write_atomic

BOARD_VERSION = 1


def to_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


class BoardStore:
    def __init__(self, asset_dir: Path):
        self._asset_dir = Path(asset_dir)
        self._asset_dir.mkdir(parents=True, exist_ok=True)

    def load(self, path: Path) -> Dict:
        data = json.loads(Path(path).read_text(encoding="utf-8") or "{}")
        if not isinstance(data, dict) or not isinstance(data.get("items", []), list):
            raise ValueError("This is not a whiteboard file.")
        if data.get("version", BOARD_VERSION) > BOARD_VERSION:
            raise ValueError("This whiteboard was made with a newer version of Notepad+++.")
        return data

    def save(self, path: Path, view: Dict, items: Iterable[str] = ()) -> None:
        """Write a board. Items come as JSON text, so unchanged ones need no new encoding."""
        payload = f'{{"version":{BOARD_VERSION},"view":{to_json(view)},"items":[{",".join(items)}]}}'
        write_atomic(Path(path), payload.encode("utf-8"))

    def add_image(self, image: QImage) -> str:
        """Store a picture and return its asset name."""
        buffer = QBuffer()
        buffer.open(QIODevice.OpenModeFlag.WriteOnly)
        # Photos are far smaller as JPEG; anything with transparency needs PNG
        photo = not image.hasAlphaChannel() and image.width() * image.height() > 1_500_000
        image.save(buffer, "JPG" if photo else "PNG", 90 if photo else -1)
        data = bytes(buffer.data())
        name = hashlib.sha1(data).hexdigest() + (".jpg" if photo else ".png")
        target = self._asset_dir / name
        if not target.exists():
            write_atomic(target, data)
        return name

    def load_image(self, name: str) -> QImage:
        return QImage(str(self._asset_dir / Path(name).name))
