"""One running program per library: later starts hand their files to the first."""

from __future__ import annotations
import hashlib
import json
import sys
from pathlib import Path
from typing import List

from PyQt6.QtCore import QObject, pyqtSignal
from PyQt6.QtNetwork import QLocalServer, QLocalSocket


class SingleInstance(QObject):
    """
    Signals:
        received: Another start was attempted (paths of the files it should open)
    """

    received = pyqtSignal(list)

    def __init__(self, data_dir: Path):
        super().__init__()
        self._name = "notepadppp-" + hashlib.sha1(str(data_dir).encode()).hexdigest()[:16]
        self._server = QLocalServer(self)
        self._server.setSocketOptions(QLocalServer.SocketOption.UserAccessOption)
        self._server.newConnection.connect(self._accept)

    def hand_over(self, paths: List[str]) -> bool:
        """Give the files to a running program. False if there is none; then this one takes the role."""
        socket = QLocalSocket()
        socket.connectToServer(self._name)
        if socket.waitForConnected(500):
            if sys.platform == "win32":
                # Only the program the user just started may let another one come to the front
                import ctypes

                ctypes.windll.user32.AllowSetForegroundWindow(-1)
            socket.write(json.dumps(paths).encode("utf-8") + b"\n")
            socket.waitForBytesWritten(2000)
            # An answer proves that somebody is really there and not just hanging
            answered = socket.waitForReadyRead(5000)
            socket.disconnectFromServer()
            return answered
        QLocalServer.removeServer(self._name)  # left behind by a crash
        self._server.listen(self._name)
        return False

    def _accept(self) -> None:
        while self._server.hasPendingConnections():
            socket = self._server.nextPendingConnection()
            socket.readyRead.connect(lambda s=socket: self._read(s))
            socket.disconnected.connect(socket.deleteLater)
            if socket.canReadLine():
                self._read(socket)

    def _read(self, socket: QLocalSocket) -> None:
        if not socket.canReadLine():
            return
        try:
            paths = json.loads(bytes(socket.readLine()).decode("utf-8"))
        except ValueError:
            return
        socket.write(b"ok\n")
        socket.flush()
        if isinstance(paths, list):
            self.received.emit([path for path in paths if isinstance(path, str)])

    def close(self) -> None:
        self._server.close()
