"""Drive the opendeck desktop app (Qt WebEngine) for end-to-end checks in the real browser engine.

The tests run in the system Chrome; the app embeds an older Chromium (Qt WebEngine), whose editing
commands can behave differently. Playwright cannot attach to Qt WebEngine (it refuses
Browser.setDownloadBehavior), so this talks the page-level Chrome DevTools Protocol directly.

The app runs offscreen on a scratch copy of the given decks, with its own config, history and
browser profile: the owner's decks and running app are never touched.

    python3 tools/appdrive.py smoke ~/path/to/decks/2026-12_some-deck

    from appdrive import App
    with App([deck_dir]) as app:
        p = app.page
        p.open_deck(deck_dir.name)
        x, y = p.centre('.od-canvas-slide [data-block-id="t1"]')
        p.click(x, y, count=2)
        p.press("Control+a")
        p.shot("/tmp/shot.png")

Needs websocket-client (in the dev environment).
"""

from __future__ import annotations

import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

KEYS = {  # key -> (code, windowsVirtualKeyCode, text)
    "Enter": ("Enter", 13, "\r"), "Tab": ("Tab", 9, None), "Escape": ("Escape", 27, None),
    "Backspace": ("Backspace", 8, None), "Delete": ("Delete", 46, None), "Home": ("Home", 36, None),
    "End": ("End", 35, None), "ArrowLeft": ("ArrowLeft", 37, None), "ArrowUp": ("ArrowUp", 38, None),
    "ArrowRight": ("ArrowRight", 39, None), "ArrowDown": ("ArrowDown", 40, None), "F2": ("F2", 113, None),
    "F10": ("F10", 121, None), "ContextMenu": ("ContextMenu", 93, None),
}
MODS = {"Alt": 1, "Control": 2, "Meta": 4, "Shift": 8}


class Page:
    """One page target of the app, over the DevTools websocket."""

    def __init__(self, port: int):
        import websocket

        targets = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json"))
        t = next(t for t in targets if t["type"] == "page")
        self.ws = websocket.create_connection(t["webSocketDebuggerUrl"], suppress_origin=True)
        self.base = t["url"].split("#")[0]
        self._n = 0

    def send(self, method: str, **params):
        self._n += 1
        self.ws.send(json.dumps({"id": self._n, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self._n:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})

    def js(self, expr: str):
        """Evaluate an expression (promises awaited) and return its JSON value."""
        r = self.send("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in r:
            raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", r["exceptionDetails"]))
        return r["result"].get("value")

    def wait(self, expr: str, timeout: float = 15.0) -> None:
        end = time.monotonic() + timeout
        while not self.js(expr):
            if time.monotonic() > end:
                raise TimeoutError(expr)
            time.sleep(0.1)

    def viewport(self, width: int = 1400, height: int = 900) -> None:
        self.send("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=1, mobile=False)

    def open_deck(self, name: str) -> None:
        # the page target exists before the app is loaded in it (about:blank at first)
        self.wait("location.protocol === 'http:' && !!document.querySelector('.od-home, .od-editor')", timeout=30)
        self.js(f"location.hash = {json.dumps('#/deck/' + name)}")
        self.wait(f"document.body.dataset.odEditor === {json.dumps(name)}", timeout=30)

    def centre(self, selector: str) -> tuple[float, float]:
        r = self.js(f"(() => {{ const b = document.querySelector({json.dumps(selector)})?.getBoundingClientRect();"
                    " return b && [b.left + b.width / 2, b.top + b.height / 2]; })()")
        if not r:
            raise LookupError(selector)
        return r[0], r[1]

    # --- input --------------------------------------------------------------------------------
    def press(self, combo: str) -> None:
        """A key with modifiers, as Playwright writes them: "Enter", "Shift+Tab", "Control+a"."""
        *mods, key = combo.split("+")
        m = sum(MODS[x] for x in mods)
        if key in KEYS:
            code, vk, text = KEYS[key]
        else:  # one character
            code, vk, text = (f"Key{key.upper()}" if key.isalpha() else key), ord(key.upper()), key
        if m & (MODS["Control"] | MODS["Alt"] | MODS["Meta"]):
            text = None  # a shortcut types nothing
        down = {"type": "keyDown" if text else "rawKeyDown", "key": key, "code": code,
                "windowsVirtualKeyCode": vk, "modifiers": m}
        if text:
            down["text"] = text
        self.send("Input.dispatchKeyEvent", **down)
        self.send("Input.dispatchKeyEvent", type="keyUp", key=key, code=code, windowsVirtualKeyCode=vk, modifiers=m)

    def type(self, text: str) -> None:
        for ch in text:
            self.send("Input.insertText", text=ch)

    def _mouse(self, kind: str, x: float, y: float, button: str = "left", count: int = 1, buttons: int = 0) -> None:
        self.send("Input.dispatchMouseEvent", type=kind, x=x, y=y, button=button, clickCount=count, buttons=buttons)

    def click(self, x: float, y: float, count: int = 1, button: str = "left") -> None:
        self._mouse("mouseMoved", x, y)
        mask = {"left": 1, "right": 2}[button]
        for c in range(1, count + 1):
            self._mouse("mousePressed", x, y, button, c, mask)
            self._mouse("mouseReleased", x, y, button, c, 0)

    def drag(self, x0: float, y0: float, x1: float, y1: float, steps: int = 8) -> None:
        self._mouse("mouseMoved", x0, y0)
        self._mouse("mousePressed", x0, y0, "left", 1, 1)
        for i in range(1, steps + 1):
            self._mouse("mouseMoved", x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, "left", 0, 1)
        self._mouse("mouseReleased", x1, y1, "left", 1, 0)

    def shot(self, path: str | Path) -> Path:
        data = self.send("Page.captureScreenshot", format="png")["data"]
        Path(path).write_bytes(base64.b64decode(data))
        return Path(path)


class App:
    """The opendeck app on a scratch copy of `decks`, offscreen, with DevTools on a free port."""

    def __init__(self, decks: list[str | Path], work: str | Path | None = None):
        self.work = Path(work) if work else Path(tempfile.mkdtemp(prefix="opendeck-appdrive-"))
        self.decks_root = self.work / "decks"
        self.decks_root.mkdir(parents=True, exist_ok=True)
        for d in map(lambda p: Path(p).expanduser(), decks):
            if not (self.decks_root / d.name).exists():
                shutil.copytree(d, self.decks_root / d.name, ignore=shutil.ignore_patterns("lib", ".lib-*"))
        cfg = self.work / "cfg" / "opendeck"
        cfg.mkdir(parents=True, exist_ok=True)
        (cfg / "config.toml").write_text(
            f'decks_root = "{self.decks_root}"\nexport_root = "{self.work}"\nmirror_root = "{self.work / "mirror"}"\n')
        self.proc: subprocess.Popen | None = None
        self.page: Page

    def __enter__(self) -> App:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        env = dict(os.environ, XDG_CONFIG_HOME=str(self.work / "cfg"), XDG_DATA_HOME=str(self.work / "data"),
                   OPENDECK_DEVTOOLS="1", QTWEBENGINE_REMOTE_DEBUGGING=str(port), QT_QPA_PLATFORM="offscreen",
                   # offscreen has no GL: without these flags the GPU process aborts
                   QTWEBENGINE_CHROMIUM_FLAGS="--disable-gpu --disable-gpu-compositing")
        self.log = open(self.work / "app.log", "w")
        self.proc = subprocess.Popen([sys.executable, "-m", "opendeck"], env=env, stdout=self.log, stderr=subprocess.STDOUT)
        end = time.monotonic() + 30
        while True:
            try:
                targets = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=1))
                if any(t["type"] == "page" and t["url"].startswith("http") for t in targets):
                    break
            except OSError:
                pass
            if self.proc.poll() is not None or time.monotonic() > end:
                self.__exit__()
                raise RuntimeError(f"the app did not start; see {self.work / 'app.log'}")
            time.sleep(0.3)
        self.page = Page(port)
        self.page.viewport()
        return self

    def __exit__(self, *_exc) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.log.close()


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "smoke":
        sys.exit(__doc__)
    deck = Path(sys.argv[2]).expanduser()
    with App([deck]) as app:
        app.page.open_deck(deck.name)
        print("engine:", app.page.js("navigator.userAgent.match(/Chrome\\/[\\d.]+/)[0]"))
        print("screenshot:", app.page.shot(app.work / "smoke.png"))
