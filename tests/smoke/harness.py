"""Infraestructura común del smoke y las sondas (Python Playwright, sin dependencias JS).

- Sirve un dist/ YA construido en 127.0.0.1 (puerto libre), con la base detectada
  en index.html ("/" o "/App-Ejercicios/"), sin caché HTTP y sin listado de directorios.
- Lanza Chrome con un perfil temporal desechable (contexto no persistente): nunca usa
  perfiles del usuario. CHROME_PATH (opcional) elige el ejecutable; no se descarga nada.
- Bloquea la red externa (proxy muerto + reglas de resolución) y registra cualquier
  petición no local como fallo.
- Silencia la voz del sistema con un stub de speechSynthesis que solo registra frases.
- Datos 100 % sintéticos. No escribe nada en el repo; dist/ se verifica intacto.

Códigos de salida: 0 correcto · 1 fallo · 2 no ejecutado (falta un prerrequisito).
"""
from __future__ import annotations

import functools
import hashlib
import json
import os
import re
import socket
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
EXIT_OK, EXIT_FAIL, EXIT_NOT_RUN = 0, 1, 2
KEY = "reto28.v1"


class NotRun(Exception):
    """Falta un prerrequisito: el resultado es NOT_RUN (2), nunca PASS."""


class CheckFailed(AssertionError):
    pass


def check(cond, msg):
    if not cond:
        raise CheckFailed(msg)
    print(f"ok   {msg}", flush=True)


# ---------------------------------------------------------------- dist / servidor
def dist_dir() -> Path:
    return Path(os.environ.get("DIST_DIR", ROOT / "dist")).resolve()


def detect_base(dist: Path) -> str:
    html = (dist / "index.html").read_text("utf-8")
    m = re.search(r'<script[^>]+src="([^"]*?)assets/', html)
    if not m or not m.group(1).startswith("/"):
        raise NotRun("no se pudo detectar la base del build en dist/index.html")
    return m.group(1)


def tree_digest(path: Path) -> str:
    h = hashlib.sha256()
    for f in sorted(p for p in path.rglob("*") if p.is_file()):
        h.update(str(f.relative_to(path)).encode())
        h.update(f.read_bytes())
    return h.hexdigest()


def newest_mtime(paths) -> float:
    t = 0.0
    for p in paths:
        p = ROOT / p
        if p.is_file():
            t = max(t, p.stat().st_mtime)
        elif p.is_dir():
            for f in p.rglob("*"):
                if f.is_file():
                    t = max(t, f.stat().st_mtime)
    return t


def require_dist() -> tuple[Path, str]:
    dist = dist_dir()
    if not (dist / "index.html").is_file() or not (dist / "sw.js").is_file():
        raise NotRun(f"falta {dist}/index.html o sw.js: ejecuta antes `BASE_PATH=/App-Ejercicios/ npm run build`")
    if newest_mtime(["src", "public", "index.html", "vite.config.js"]) > (dist / "index.html").stat().st_mtime:
        raise NotRun("dist/ es más antiguo que src/ o public/: vuelve a construir antes del smoke")
    return dist, detect_base(dist)


class _Handler(SimpleHTTPRequestHandler):
    base = "/"
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".webmanifest": "application/manifest+json",
        ".webp": "image/webp",
        ".woff2": "font/woff2",
        ".mp4": "video/mp4",
        ".svg": "image/svg+xml",
    }

    def _route(self) -> bool:
        path = urlsplit(self.path).path
        if not path.startswith(self.base):
            self.send_error(404)
            return False
        rest = path[len(self.base):] or "index.html"
        self.path = "/" + rest
        return True

    def do_GET(self):  # noqa: N802
        if self._route():
            super().do_GET()

    def do_HEAD(self):  # noqa: N802
        if self._route():
            super().do_HEAD()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


class LocalServer:
    """Servidor estático en 127.0.0.1 con puerto libre. stop() es definitivo."""

    def __init__(self, dist: Path, base: str):
        handler = type("H", (_Handler,), {"base": base})
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(handler, directory=str(dist)))
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self.url = f"http://127.0.0.1:{self.port}{base}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.stopped = False

    def __enter__(self):
        self.thread.start()
        return self

    def stop(self):
        if not self.stopped:
            self.stopped = True
            self.httpd.shutdown()
            self.httpd.server_close()
            self.thread.join(timeout=5)

    def refuses_connections(self) -> bool:
        try:
            socket.create_connection(("127.0.0.1", self.port), timeout=1).close()
            return False
        except OSError:
            return True

    def __exit__(self, *exc):
        self.stop()


# ---------------------------------------------------------------- navegador
CHROME_ARGS = [
    # Toda petición no local va a un proxy inexistente; loopback queda excluido.
    "--proxy-server=http://127.0.0.1:9",
    "--proxy-bypass-list=127.0.0.1;localhost",
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
    "--disable-background-networking",
    "--disable-component-update",
    "--no-first-run",
    "--no-default-browser-check",
    "--mute-audio",
]

# Stub de voz (silencio total) + registro de AudioContext para inspección.
INIT_SCRIPT = r"""
(() => {
  window.__o28 = { spoken: [], ctxs: [] };
  try {
    const S = window.SpeechSynthesis && SpeechSynthesis.prototype;
    if (S) {
      S.speak = function (u) {
        window.__o28.spoken.push({ text: u.text, lang: u.lang, voice: u.voice ? u.voice.lang : null });
        setTimeout(() => { try { u.onstart && u.onstart(); } catch (e) {} }, 0);
        setTimeout(() => { try { u.onend && u.onend(); } catch (e) {} }, 30);
      };
      S.cancel = function () {};
    }
  } catch (e) {}
  const Native = window.AudioContext;
  if (Native) {
    window.AudioContext = class extends Native {
      constructor(...a) { super(...a); window.__o28.ctxs.push(this); }
    };
  }
})();
"""


def load_playwright():
    try:
        from playwright.sync_api import sync_playwright  # noqa: F401
    except Exception as e:  # pragma: no cover - depende del host
        raise NotRun(f"Python Playwright no disponible ({e}); no se instala nada desde este harness")
    return sync_playwright


def chrome_executable(pw) -> str | None:
    env = os.environ.get("CHROME_PATH")
    if env:
        if not Path(env).is_file():
            raise NotRun(f"CHROME_PATH no existe: {env}")
        return env
    try:
        p = pw.chromium.executable_path
        if p and Path(p).is_file():
            return None  # navegador gestionado por Playwright ya instalado
    except Exception:
        pass
    raise NotRun("no hay Chrome: define CHROME_PATH (Google Chrome con H.264) o instala el navegador de Playwright fuera de este harness")


class Browser:
    """Navegador desechable. Cada new_context() es un perfil temporal limpio."""

    def __init__(self, pw, headless: bool = True):
        exe = chrome_executable(pw)
        try:
            self.browser = pw.chromium.launch(executable_path=exe, headless=headless, args=CHROME_ARGS)
        except Exception as e:
            raise NotRun(f"no se pudo lanzar Chrome: {e}") from e
        self.contexts = []

    def new_context(self, server: LocalServer):
        ctx = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            device_scale_factor=1,
            locale="es-ES",
            reduced_motion="no-preference",
            accept_downloads=True,
            service_workers="allow",
        )
        ctx.add_init_script(INIT_SCRIPT)
        guard = Guard(server)
        ctx.on("request", guard.on_request)
        self.contexts.append(ctx)
        return ctx, guard

    def close(self):
        for c in self.contexts:
            try:
                c.close()
            except Exception:
                pass
        try:
            self.browser.close()
        except Exception:
            pass


class Guard:
    """Errores de página/consola y peticiones externas. assert_clean() los convierte en fallo."""

    TOLERATED_OFFLINE = re.compile(r"Failed to load resource|net::ERR_", re.I)

    def __init__(self, server: LocalServer):
        self.origin = f"http://127.0.0.1:{server.port}"
        self.errors: list[str] = []
        self.external: list[str] = []
        self.notes: list[str] = []
        self.offline = False

    def on_request(self, req):
        url = req.url
        if url.startswith(("data:", "blob:", "about:", "chrome-extension:")):
            return
        if not url.startswith(self.origin):
            self.external.append(url)

    def attach(self, page):
        page.on("pageerror", lambda e: self.errors.append(f"pageerror: {e}"))

        def on_console(m):
            if m.type != "error":
                return
            if self.offline and self.TOLERATED_OFFLINE.search(m.text):
                self.notes.append(f"consola (offline, tolerado): {m.text}")
                return
            self.errors.append(f"console: {m.text}")

        page.on("console", on_console)
        return page

    def assert_clean(self, where: str):
        check(not self.external, f"{where}: sin peticiones externas {self.external[:3]}")
        check(not self.errors, f"{where}: sin errores de página/consola {self.errors[:3]}")


# ---------------------------------------------------------------- utilidades de la app
def wait_screen(page, name: str, timeout=15000):
    page.locator(f'[data-screen="{name}"]').first.wait_for(state="visible", timeout=timeout)


def storage(page):
    raw = page.evaluate(f"localStorage.getItem('{KEY}')")
    return json.loads(raw) if raw else None


def step_idx(page) -> int:
    return int(page.locator('[data-screen="session"]').get_attribute("data-step-idx"))


def timer_secs(page) -> int:
    label = page.locator('[role="timer"]').get_attribute("aria-label")
    return int(re.match(r"(\d+)", label).group(1))


def open_intro(page, dia: int):
    """Abre el briefing de la misión `dia` y pulsa «Iniciar»: aparece la intro, aún sin sesión."""
    page.locator(f'[data-dia="{dia}"]').click()
    wait_screen(page, "briefing")
    page.locator('[data-action="start-mission"]').click()
    wait_screen(page, "intro")
    # La intro precede a la sesión: ni pantalla de sesión ni temporizador todavía.
    if page.locator('[data-screen="session"]').count() or page.locator('[role="timer"]').count():
        raise CheckFailed("la sesión/temporizador existe mientras se muestra la intro")
    settle_tap_guard(page)


# App descarta clics durante TAP_GUARD_MS (350 ms) tras cada transición de la intro para que
# un doble toque no atraviese a la pantalla siguiente. Los flujos que hacen clics deliberados
# esperan un poco más; la prueba de doble toque (intro.py) lo comprueba sin esperar.
TAP_GUARD_WAIT_MS = 450


def settle_tap_guard(page):
    page.wait_for_timeout(TAP_GUARD_WAIT_MS)


def skip_intro(page):
    """«Saltar intro» (gesto del usuario) y espera a la sesión en el paso 0."""
    page.locator('[data-action="intro-skip"]').click()
    wait_screen(page, "session")
    page.wait_for_selector('[data-screen="session"][data-step-idx="0"]')
    page.locator('[data-screen="intro"]').wait_for(state="detached", timeout=5000)
    settle_tap_guard(page)


def open_and_start(page, dia: int):
    """Abre el briefing de la misión `dia` (debe estar desbloqueada), salta la intro e inicia la sesión."""
    open_intro(page, dia)
    skip_intro(page)


def next_step(page):
    i = step_idx(page)
    page.locator('button[aria-label="Siguiente"]').click()
    page.wait_for_function(
        "(i) => Number(document.querySelector('[data-screen=\"session\"]')?.dataset.stepIdx) > i", arg=i, timeout=5000
    )


def run_to_done(page, expected_steps: int, last_timeout_ms=90000) -> dict:
    """Avanza con «Siguiente» hasta el último paso y deja que termine con su tiempo real."""
    seen = []
    while True:
        s = page.locator('[data-screen="session"]')
        seen.append((int(s.get_attribute("data-step-idx")), s.get_attribute("data-step-kind"), s.get_attribute("data-ex")))
        if seen[-1][0] >= expected_steps - 1:
            break
        next_step(page)
    t0 = time.monotonic()
    wait_screen(page, "done", timeout=last_timeout_ms)
    return {"seen": seen, "last_step_wall_s": round(time.monotonic() - t0, 1)}


def seed_completed(page, dias):
    """Datos sintéticos: marca misiones como cumplidas en el perfil temporal y recarga."""
    state = {
        "version": 1,
        "perfil": {"objetivo": "forma", "pesoKg": None},
        "ciclo": 1,
        "completados": {str(d): {"fecha": "2026-01-01", "duracionSeg": 600, "sensacion": "bien"} for d in dias},
        "historial": [{"fecha": "2026-01-01", "duracionSeg": 600, "sensacion": "bien", "ciclo": 1, "dia": d} for d in dias],
        "pesos": [],
        "ajustes": {"musica": "app", "voz": True},
    }
    page.evaluate("([k, v]) => localStorage.setItem(k, v)", [KEY, json.dumps(state)])
    page.reload()
    wait_screen(page, "base")
    return state


def h264_supported(page) -> bool:
    return bool(page.evaluate("document.createElement('video').canPlayType('video/mp4; codecs=\"avc1.42E01E\"')"))


def main_wrapper(fn):
    """Ejecuta fn() y traduce el resultado a 0/1/2 con un mensaje explícito."""
    sys.dont_write_bytecode = True
    try:
        code = fn()
    except NotRun as e:
        print(f"NOT_RUN: {e}", flush=True)
        return EXIT_NOT_RUN
    except CheckFailed as e:
        print(f"FAIL {e}", flush=True)
        return EXIT_FAIL
    except Exception as e:  # origen no establecido (app, selector o harness): nunca se cuenta como PASS
        print(f"FAIL sin clasificar (no se atribuye a la app ni al harness): {type(e).__name__}: {e}", flush=True)
        return EXIT_FAIL
    return code
