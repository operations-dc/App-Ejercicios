#!/usr/bin/env python3
"""Prueba de navegador enfocada: intro previa a la misión y los 7 vídeos de ejercicio.

Sobre un build ya construido en 127.0.0.1, con el harness común (Chrome desechable, red
externa bloqueada, voz con stub silencioso, Chrome con --mute-audio). Casos:

  A  reproducción real A → fin natural → sin arranque automático → «Empezar» (gesto) → sesión
     con AudioContext en marcha, reloj desde el inicio del prep y sin vídeo de intro residual;
     antes del toque: sin sesión, temporizador, voz, AudioContext ni música; foco y aislamiento.
  B  alternancia A/B por lanzamiento; doble clic en «Saltar» = una sola sesión, sin pausarla.
  C  «Volver» y Escape cancelan sin escribir nada; página oculta/visible pausa sin reanudar
     sola ni arrancar; reproducir de nuevo por gesto.
  D  autoplay bloqueado (play() rechazado, sintético): botón visible, sin bloqueo ni arranque
     automático tras el plazo; «Saltar» entra.
  E  vídeo ausente (404, sin SW): fallback póster/texto, «Empezar» enfocado, nada automático.
  F  movimiento reducido: no se reproduce solo; subtítulos visibles; reproduce por gesto.
  G  ajuste Voz desactivado: intro silenciada con subtítulos.
  H  parte pendiente: se recupera sin intro y se guarda igual (sin estado de intro guardado).
  I  Manual: exactamente 7 vídeos con su MP4 exacto; jumping jacks y flexión inclinada en SVG.
  J  offline real (servidor apagado, SW): intros, pósteres y 7 demos completos y Range 206;
     la intro se reproduce desde la caché y la misión arranca.
  K  startup pendiente y stall después de arrancar: reloj de watchdog disparado de forma
     sintética, posición congelada explícitamente; eventos repetidos no son progreso.
  L  pausa visible inesperada y replay real por gesto, con generaciones/plazos renovados.
  M  referencia retenida tras Saltar/Volver (real y play pendiente sintético): pausada,
     silenciada, sin fuente; rechazo tardío sin efecto en la pantalla de destino.
  N  cancelación de voz y audioSession ANTES de cada play (instrumentación sintética de
     navigator.audioSession, no prueba de mezcla audible ni de la API nativa de iPhone).

Uso:   BASE_PATH=/App-Ejercicios/ npm run build && python3 -B tests/smoke/intro.py
Vars:  CHROME_PATH (Chrome con H.264), DIST_DIR, HEADED=1
Salida: 0 correcto · 1 fallo · 2 NOT_RUN (prerrequisito ausente; nunca cuenta como PASS)
"""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import os  # noqa: E402
import time  # noqa: E402
from pathlib import Path  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness as h  # noqa: E402

DEMOS = {
    "flexion": "media/flexion.mp4",
    "zancada_atras": "media/zancada-atras.mp4",
    "marcha": "media/marcha.mp4",
    "sentadilla": "media/sentadilla.mp4",
    "plancha": "media/plancha.mp4",
    "buenos_dias": "media/buenos_dias.mp4",
    "puente_gluteo": "media/puente_gluteo.mp4",
}
SIN_VIDEO = ["jumping_jacks", "flexion_inclinada"]
CAPTIONS = {
    "intro-a": "Ready? Stay focused. One rep at a time. Let's go.",
    "intro-b": "New mission, same discipline. Give me your best today.",
}
BYTES = {
    "intro/intro-a.mp4": 687048,
    "intro/intro-b.mp4": 665396,
    "media/plancha.mp4": 257005,
    "media/buenos_dias.mp4": 396623,
    "media/puente_gluteo.mp4": 262850,
}
POSTERS = ["intro/intro-a.webp", "intro/intro-b.webp"] + [f"media/posters/{i}.webp" for i in DEMOS]

BLOCK_SCRIPT = r"""
(() => {
  const play = HTMLMediaElement.prototype.play;
  window.__introBlocked = 0;
  HTMLMediaElement.prototype.play = function () {
    if ((this.getAttribute('src') || '').includes('/intro/')) {
      window.__introBlocked++;
      return Promise.reject(new DOMException('autoplay bloqueado (sintético)', 'NotAllowedError'));
    }
    return play.apply(this, arguments);
  };
})();
"""

VIDEO = "document.querySelector('[data-intro-video]')"

# Se instala DESPUÉS de cargar la página: no depende del orden de add_init_script respecto
# al stub de voz común. Conserva play real salvo mode='pending'. Solo adelanta el callback
# del plazo de 5000 ms, no el reloj de sesión ni el tiempo del vídeo. No simula un PASS:
# las fases, DOM, recursos y recuperación son los del componente real bajo estas entradas.
LIFECYCLE_PROBE = r"""
() => {
  const nativePlay = HTMLMediaElement.prototype.play;
  const nativeSet = window.setTimeout.bind(window);
  const nativeClear = window.clearTimeout.bind(window);
  const p = window.__introProbe = {
    mode: 'native', timers: new Map(), pending: [], calls: [], order: [], scheduled: 0,
  };
  window.setTimeout = function (fn, delay, ...args) {
    if (delay !== 5000 || !document.querySelector('[data-intro-video]')) {
      return nativeSet(fn, delay, ...args);
    }
    const id = nativeSet(() => { p.timers.delete(id); fn(...args); }, delay);
    p.timers.set(id, () => fn(...args));
    p.scheduled++;
    return id;
  };
  window.clearTimeout = function (id) { p.timers.delete(id); nativeClear(id); };
  p.expire = () => {
    if (p.timers.size !== 1) throw new Error(`watchdogs activos: ${p.timers.size}, se esperaba 1`);
    const [id, fn] = [...p.timers][0];
    nativeClear(id);
    p.timers.delete(id);
    fn();
  };
  // API sustituida solo en este perfil sintético; permite observar el orden incluso en
  // Chrome sin navigator.audioSession. El modo inicial reproduce el riesgo playback→Propia.
  let audioType = 'playback';
  Object.defineProperty(navigator, 'audioSession', {
    configurable: true,
    value: {
      get type() { return audioType; },
      set type(value) { audioType = value; p.order.push(`session:${value}`); },
    },
  });
  const speech = window.speechSynthesis;
  if (!speech) throw new Error('falta speechSynthesis para comprobar cancelación');
  const nativeCancel = speech.cancel.bind(speech);
  Object.defineProperty(speech, 'cancel', {
    configurable: true,
    value: () => { p.order.push('cancel'); nativeCancel(); },
  });
  HTMLMediaElement.prototype.play = function (...args) {
    if (!(this.getAttribute('src') || '').includes('/intro/')) return nativePlay.apply(this, args);
    p.order.push('play');
    p.calls.push({ muted: this.muted, type: audioType, order: p.order.slice(-3) });
    if (p.mode === 'pending') {
      return new Promise((resolve, reject) => p.pending.push({ resolve, reject }));
    }
    return nativePlay.apply(this, args);
  };
  p.rejectPending = async () => {
    const pending = p.pending.splice(0);
    for (const q of pending) q.reject(new DOMException('rechazo tardío sintético', 'NotAllowedError'));
    await Promise.resolve();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return pending.length;
  };
  p.freeze = (v) => {
    const position = v.currentTime;
    const pause = v.pause.bind(v);
    pause();
    let paused = false;
    // Stall SINTÉTICO: el reproductor subyacente se detiene, pero la entrada observada es
    // paused=false y currentTime fijo (buffering). No se presenta como buffering de red real.
    Object.defineProperty(v, 'currentTime', { configurable: true, get: () => position });
    Object.defineProperty(v, 'paused', { configurable: true, get: () => paused });
    Object.defineProperty(v, 'ended', { configurable: true, get: () => false });
    v.pause = () => { paused = true; pause(); };
    v.dispatchEvent(new Event('timeupdate'));
  };
  p.unfreeze = (v) => {
    for (const key of ['currentTime', 'paused', 'ended', 'pause']) delete v[key];
  };
}
"""


def intro_attr(page, name):
    return page.locator('[data-screen="intro"]').get_attribute(name)


def wait_phase(page, phases, timeout=10000):
    page.wait_for_function(
        "(ps) => ps.includes(document.querySelector('[data-screen=\"intro\"]')?.dataset.phase)", arg=list(phases), timeout=timeout
    )


def video_state(page):
    return page.evaluate(
        f"() => {{ const v = {VIDEO}; return v && {{ t: v.currentTime, paused: v.paused, muted: v.muted, ended: v.ended,"
        " d: v.duration, src: v.getAttribute('src') || '' }; }"
    )


def no_session(page, where):
    h.check(
        page.locator('[data-screen="session"]').count() == 0 and page.locator('[role="timer"]').count() == 0,
        f"{where}: sin sesión ni temporizador",
    )


def audio_snapshot(page):
    return page.evaluate(
        "() => ({ ctxs: window.__o28.ctxs.length, spoken: window.__o28.spoken.filter(x => x.text).length,"
        " music: window.__O28_QA__ ? window.__O28_QA__.music() : null })"
    )


def check_training_silent(page, before, where, expect_no_ctx=False):
    now = audio_snapshot(page)
    h.check(now["spoken"] == before["spoken"], f"{where}: ninguna locución de entrenamiento durante la intro")
    m = now["music"] or {}
    h.check(not m.get("playing") and m.get("sources", 0) == 0 and not m.get("loading"), f"{where}: música parada durante la intro")
    if expect_no_ctx:
        h.check(now["ctxs"] == 0, f"{where}: sin AudioContext antes del toque de inicio (ni pitidos posibles)")


def no_intro_left(page, where):
    left = page.evaluate("() => [...document.querySelectorAll('video')].filter(v => (v.getAttribute('src') || '').includes('/intro/')).length")
    h.check(left == 0 and page.locator('[data-screen="intro"]').count() == 0, f"{where}: intro liberada (sin vídeo residual)")
    retained = page.evaluate(
        "() => { const v = window.__retainedIntro; return v ? { detached: !v.isConnected,"
        " paused: v.paused, muted: v.muted, src: v.getAttribute('src'), sources: v.querySelectorAll('source').length } : null; }"
    )
    if retained is not None:
        h.check(retained == {"detached": True, "paused": True, "muted": True, "src": None, "sources": 0},
                f"{where}: elemento retenido realmente pausado, silenciado y sin fuente ({retained})")


def exit_session(page):
    page.locator('button[aria-label="Salir a base"]').click()
    page.locator('[data-screen="session"]').wait_for(state="detached", timeout=5000)
    h.wait_screen(page, "base")


def new_page(browser, server, init=None, sw=True):
    if sw:
        ctx, guard = browser.new_context(server)
    else:
        # Mismo perfil desechable que el harness, con el SW bloqueado para que la ruta 404 sea
        # la única fuente del vídeo (sin copia precacheada que lo sirva).
        ctx = browser.browser.new_context(
            viewport={"width": 390, "height": 844}, device_scale_factor=1, locale="es-ES",
            reduced_motion="no-preference", service_workers="block",
        )
        ctx.add_init_script(h.INIT_SCRIPT)
        guard = h.Guard(server)
        ctx.on("request", guard.on_request)
        browser.contexts.append(ctx)
    if init:
        ctx.add_init_script(init)
    page = guard.attach(ctx.new_page())
    page.on("dialog", lambda d: d.accept())
    page.goto(server.url + "?qa=1")
    h.wait_screen(page, "base")
    return ctx, guard, page


def seed(page, state):
    page.evaluate("([k, v]) => localStorage.setItem(k, v)", [h.KEY, json.dumps(state)])
    page.reload()


def base_state(**over):
    s = {
        "version": 1,
        "perfil": {"objetivo": "forma", "pesoKg": None},
        "ciclo": 1,
        "completados": {},
        "historial": [],
        "pesos": [],
        "ajustes": {"musica": "app", "voz": True},
    }
    s.update(over)
    return s


# ---------------------------------------------------------------- casos
def case_a_b_c(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        # A · reproducción real y fin natural ------------------------------------------
        raw_before = page.evaluate(f"localStorage.getItem('{h.KEY}')")
        before = audio_snapshot(page)
        h.open_intro(page, 1)
        h.check(intro_attr(page, "data-intro") == "intro-a", "1.er lanzamiento: intro A")
        h.check(intro_attr(page, "data-sound") == "on", "Voz activada: intro con sonido")
        dlg = page.locator('[data-screen="intro"]')
        h.check(dlg.get_attribute("role") == "dialog" and dlg.get_attribute("aria-modal") == "true", "intro: diálogo modal accesible")
        h.check(page.evaluate("() => !!document.querySelector('.o28-app > div[inert]')"), "intro: fondo inerte")
        h.check(page.evaluate("() => !!document.activeElement.closest('[data-screen=\"intro\"]')"), "intro: foco dentro del diálogo")
        cap = page.locator('[data-intro-caption]')
        h.check(cap.get_attribute("lang") == "en" and CAPTIONS["intro-a"] in cap.inner_text(), "intro A: subtítulo literal en inglés visible")
        wait_phase(page, ["playing"], timeout=10000)
        page.wait_for_function(f"() => {VIDEO}.currentTime > 1", timeout=10000)
        v = video_state(page)
        h.check(not v["muted"] and abs(v["d"] - 8.1) < 0.25, f"intro A: reproducción real con audio ({v['d']:.2f} s)")
        no_session(page, "durante la intro")
        check_training_silent(page, before, "intro A", expect_no_ctx=True)
        h.check(page.evaluate(f"localStorage.getItem('{h.KEY}')") == raw_before, "intro: almacenamiento sin cambios")
        # Tab queda atrapado dentro del diálogo.
        for _ in range(4):
            page.keyboard.press("Tab")
        h.check(page.evaluate("() => !!document.activeElement.closest('[data-screen=\"intro\"]')"), "intro: Tab atrapado en el diálogo")
        wait_phase(page, ["ended"], timeout=15000)
        h.check(page.evaluate("() => document.activeElement?.dataset.action") == "intro-start", "fin: foco en «Empezar misión»")
        h.check(page.locator('[data-action="intro-replay"]').is_visible(), "fin: «Repetir intro» disponible (no forzada)")
        page.wait_for_timeout(1500)  # comprobación negativa: el fin no arranca la misión solo
        no_session(page, "tras el fin natural")
        check_training_silent(page, before, "tras el fin", expect_no_ctx=True)
        page.locator('[data-action="intro-start"]').click()
        h.wait_screen(page, "session")
        page.wait_for_function("() => window.__o28.ctxs.length > 0 && window.__o28.ctxs[0].state === 'running'", timeout=5000)
        print("ok   «Empezar misión» desbloquea el AudioContext dentro del gesto", flush=True)
        no_intro_left(page, "tras Empezar")
        secs = h.timer_secs(page)
        h.check(h.step_idx(page) == 0 and secs >= 6, f"el reloj de la sesión empieza al entrar (prep {secs} s)")
        h.settle_tap_guard(page)
        exit_session(page)

        # B · alternancia y doble clic ----------------------------------------------------
        h.open_intro(page, 1)
        h.check(intro_attr(page, "data-intro") == "intro-b", "2.º lanzamiento: intro B")
        h.check(CAPTIONS["intro-b"] in page.locator('[data-intro-caption]').inner_text(), "intro B: subtítulo literal")
        page.locator('[data-action="intro-skip"]').dblclick()
        h.wait_screen(page, "session")
        page.wait_for_timeout(1000)
        h.check(page.locator('[data-screen="session"]').count() == 1, "doble clic en Saltar: una sola sesión")
        h.check(page.locator('[data-screen="session"]').get_attribute("data-paused") == "false", "doble clic: el 2.º clic no pausa la sesión")
        no_intro_left(page, "tras doble clic")
        h.settle_tap_guard(page)
        exit_session(page)

        # C · cancelar, Escape, oculto/visible ---------------------------------------------
        raw = page.evaluate(f"localStorage.getItem('{h.KEY}')")
        h.open_intro(page, 1)
        h.check(intro_attr(page, "data-intro") == "intro-a", "3.er lanzamiento: intro A otra vez")
        page.locator('[data-action="intro-back"]').click()
        h.wait_screen(page, "briefing")
        no_intro_left(page, "Volver al briefing")
        no_session(page, "Volver")
        h.settle_tap_guard(page)
        page.locator('[data-action="start-mission"]').click()
        h.wait_screen(page, "intro")
        h.check(intro_attr(page, "data-intro") == "intro-b", "4.º lanzamiento: intro B")
        h.settle_tap_guard(page)
        page.keyboard.press("Escape")
        h.wait_screen(page, "briefing")
        no_intro_left(page, "Escape")
        h.check(page.evaluate(f"localStorage.getItem('{h.KEY}')") == raw, "cancelar la intro no escribe nada")
        h.settle_tap_guard(page)
        page.locator('[data-action="start-mission"]').click()
        h.wait_screen(page, "intro")
        h.settle_tap_guard(page)
        wait_phase(page, ["playing"])
        page.evaluate(
            "() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });"
            " Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });"
            " document.dispatchEvent(new Event('visibilitychange')); }"
        )
        wait_phase(page, ["paused"], timeout=3000)
        t_hidden = video_state(page)["t"]
        page.wait_for_timeout(1500)
        v = video_state(page)
        h.check(v["paused"] and abs(v["t"] - t_hidden) < 0.05, "oculta: intro pausada")
        no_session(page, "oculta")
        page.evaluate("() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); }")
        page.wait_for_timeout(1500)
        v = video_state(page)
        h.check(intro_attr(page, "data-phase") == "paused" and v["paused"] and abs(v["t"] - t_hidden) < 0.05, "visible otra vez: no se reanuda sola")
        no_session(page, "al volver visible")
        page.locator('[data-action="intro-play"]').click()
        wait_phase(page, ["playing"], timeout=5000)
        print("ok   «Reproducir intro» reanuda por gesto", flush=True)
        h.skip_intro(page)
        no_intro_left(page, "Saltar tras reanudar")
        exit_session(page)
        guard.assert_clean("intro A/B/C")
    finally:
        ctx.close()


def case_d_blocked(browser, server):
    ctx, guard, page = new_page(browser, server, init=BLOCK_SCRIPT)
    try:
        h.open_intro(page, 1)
        wait_phase(page, ["blocked"], timeout=5000)
        h.check(page.locator('[data-action="intro-play"]').is_visible(), "bloqueado: «Reproducir intro» visible")
        h.check(page.locator('[data-intro-status="blocked"]').is_visible(), "bloqueado: aviso legible")
        page.locator('[data-action="intro-play"]').click()
        page.wait_for_function("() => window.__introBlocked >= 2", timeout=3000)
        wait_phase(page, ["blocked"], timeout=3000)
        page.wait_for_timeout(6000)  # más que el plazo de carga: nada arranca solo
        no_session(page, "bloqueado")
        h.check(intro_attr(page, "data-phase") == "blocked", "bloqueado: sin bucle ni carga infinita")
        h.skip_intro(page)
        page.wait_for_function("() => window.__o28.ctxs.length > 0 && window.__o28.ctxs[0].state === 'running'", timeout=5000)
        print("ok   bloqueado: «Saltar» entra con audio desbloqueado", flush=True)
        exit_session(page)
        guard.assert_clean("intro bloqueada")
    finally:
        ctx.close()


def case_e_error(browser, server):
    for poster_too in (False, True):
        ctx, guard, page = new_page(browser, server, sw=False)
        try:
            page.evaluate(LIFECYCLE_PROBE)
            guard.offline = True  # los 404 provocados emiten «Failed to load resource» en consola: tolerados
            page.route("**/intro/*.mp4", lambda r: r.fulfill(status=404, body=""))
            if poster_too:
                page.route("**/intro/*.webp", lambda r: r.fulfill(status=404, body=""))
            label = "vídeo y póster ausentes" if poster_too else "vídeo ausente"
            h.open_intro(page, 1)
            wait_phase(page, ["error"], timeout=8000)
            h.check(watchdog_count(page) == 0, "error real de carga: watchdog cancelado")
            fb = "text" if poster_too else "poster"
            page.locator(f'[data-intro-fallback="{fb}"]').wait_for(state="visible", timeout=5000)
            h.check(page.locator('[data-intro-status="error"]').is_visible(), f"{label}: aviso legible")
            h.check(page.evaluate("() => document.activeElement?.dataset.action") == "intro-start", f"{label}: foco en «Empezar misión»")
            h.check(page.locator('[data-action="intro-play"]').count() == 0, f"{label}: sin reintento en bucle")
            page.wait_for_timeout(1500)
            no_session(page, label)
            page.locator('[data-action="intro-start"]').click()
            h.wait_screen(page, "session")
            no_intro_left(page, label)
            h.settle_tap_guard(page)
            exit_session(page)
            guard.assert_clean(f"intro {label}")
        finally:
            ctx.close()


def case_f_reduced(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        page.emulate_media(reduced_motion="reduce")
        h.open_intro(page, 1)
        h.check(intro_attr(page, "data-phase") == "idle", "movimiento reducido: sin reproducción automática")
        page.wait_for_timeout(1500)
        v = video_state(page)
        h.check(v["paused"] and v["t"] == 0, "movimiento reducido: el vídeo no avanza solo")
        h.check(page.locator('[data-intro-caption]').is_visible(), "movimiento reducido: subtítulos visibles")
        page.locator('[data-action="intro-play"]').click()
        wait_phase(page, ["playing"], timeout=8000)
        print("ok   movimiento reducido: reproduce por gesto", flush=True)
        h.skip_intro(page)
        exit_session(page)
        guard.assert_clean("intro movimiento reducido")
    finally:
        ctx.close()


def case_g_voice_off(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        seed(page, base_state(ajustes={"musica": "off", "voz": False}))
        h.wait_screen(page, "base")
        h.open_intro(page, 1)
        h.check(intro_attr(page, "data-sound") == "off", "Voz desactivada: intro marcada sin sonido")
        wait_phase(page, ["playing"], timeout=10000)
        h.check(video_state(page)["muted"], "Voz desactivada: el vídeo de la intro va silenciado")
        h.check(CAPTIONS["intro-a"] in page.locator('[data-intro-caption]').inner_text(), "Voz desactivada: subtítulos visibles")
        h.skip_intro(page)
        exit_session(page)
        h.check((h.storage(page) or {}).get("ajustes") == {"musica": "off", "voz": False}, "ajustes intactos")
        guard.assert_clean("intro voz desactivada")
    finally:
        ctx.close()


def case_h_pending(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        parte = {"dia": 1, "ciclo": 1, "fecha": "2026-01-02", "duracionSeg": 600, "testigo": {"historial": 0, "completados": []}}
        seed(page, base_state(parte=parte))
        h.wait_screen(page, "done")
        h.check(page.locator('[data-screen="intro"]').count() == 0 and page.locator('[data-intro-video]').count() == 0,
                "parte pendiente: se recupera sin intro")
        h.check(h.storage(page).get("parte") == parte, "parte pendiente intacto")
        page.get_by_role("button", name="Bien", exact=True).click()
        page.locator('[data-action="save-report"]').click()
        h.wait_screen(page, "base")
        s = h.storage(page)
        h.check(len(s["historial"]) == 1 and "parte" not in s and s["historial"][0]["fecha"] == "2026-01-02", "parte guardado igual que antes")
        keys = page.evaluate("() => Object.keys(localStorage)")
        h.check(all("intro" not in k for k in keys) and "intro" not in json.dumps(s), f"sin estado de intro guardado ({keys})")
        guard.assert_clean("parte pendiente")
    finally:
        ctx.close()


def case_i_library(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        page.locator('[data-tab="ejercicios"]').click()
        h.check(page.locator("button[data-ex]").count() == 38, "Manual: 38 ejercicios")
        page.locator('[data-filter="videos"]').click()
        ids = sorted(page.evaluate("() => [...document.querySelectorAll('button[data-ex]')].map(b => b.dataset.ex)"))
        h.check(ids == sorted(DEMOS), f"Manual: filtro Vídeos = 7 exactos {ids}")
        h.check("7" in page.locator("[data-pilot-label]").inner_text(), "Manual: recuento veraz de vídeos")
        for ex, rel in DEMOS.items():
            page.locator(f'button[data-ex="{ex}"]').click()
            page.wait_for_function(
                "(rel) => { const v = document.querySelector('[role=\"dialog\"] video'); return v && (v.getAttribute('src') || '').endsWith(rel) && v.currentTime > 0.3; }",
                arg=rel, timeout=15000,
            )
            print(f"ok   {ex}: reproduce {rel}", flush=True)
            page.keyboard.press("Escape")
            page.locator('[role="dialog"]').wait_for(state="detached", timeout=5000)
        page.locator('[data-filter="todos"]').click()
        for ex in SIN_VIDEO:
            page.locator(f'button[data-ex="{ex}"]').click()
            dlg = page.locator('[role="dialog"]')
            dlg.wait_for(state="visible", timeout=5000)
            h.check(dlg.locator("video").count() == 0 and dlg.locator("svg.fig").count() > 0 and dlg.locator("[data-demo]").count() == 0,
                    f"{ex}: guía SVG, sin vídeo de otro ejercicio")
            page.keyboard.press("Escape")
            dlg.wait_for(state="detached", timeout=5000)
        page.locator('[data-tab="reto"]').click()
        h.wait_screen(page, "base")
        h.check(page.locator('img[src$="img/instructor.webp"]').count() == 1, "Base: instructor original presente")
        guard.assert_clean("Manual 7 vídeos")
    finally:
        ctx.close()


def watchdog_count(page):
    return page.evaluate("() => window.__introProbe.timers.size")


def case_k_startup_timeout(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        page.evaluate(LIFECYCLE_PROBE)
        page.evaluate("() => { window.__introProbe.mode = 'pending'; }")
        before = audio_snapshot(page)
        h.open_intro(page, 1)
        wait_phase(page, ["loading"])
        h.check(watchdog_count(page) == 1, "startup sintético pendiente: un solo plazo de 5000 ms")
        page.evaluate("() => { window.__obsoleteDeadline = [...window.__introProbe.timers.values()][0]; window.__introProbe.expire(); }")
        wait_phase(page, ["stalled"], timeout=3000)
        h.check(watchdog_count(page) == 0 and video_state(page)["paused"], "startup timeout: intento cancelado y pausado")
        h.check(page.locator('[data-action="intro-play"]').is_visible(), "startup timeout: recuperación visible")
        no_session(page, "startup timeout sintético")
        check_training_silent(page, before, "startup timeout", expect_no_ctx=True)
        # El siguiente gesto usa play real. El rechazo y el callback del intento anterior
        # llegan DESPUÉS: no deben bloquear ni pausar el nuevo intento.
        page.evaluate("() => { window.__introProbe.mode = 'native'; }")
        page.locator('[data-action="intro-play"]').click()
        wait_phase(page, ["playing"], timeout=8000)
        page.wait_for_function(f"() => {VIDEO}.currentTime > 0.3", timeout=5000)
        h.check(page.evaluate("() => window.__introProbe.rejectPending()") == 1, "startup: rechazo viejo entregado tras el reintento")
        page.evaluate("() => window.__obsoleteDeadline()")
        h.check(intro_attr(page, "data-phase") == "playing" and watchdog_count(page) == 1,
                "reintento: generación nueva ignora promesa/plazo obsoletos y vigila la reproducción")
        no_session(page, "recuperación del startup")
        h.skip_intro(page)
        h.check(watchdog_count(page) == 0, "startup: Saltar cancela el plazo")
        exit_session(page)
        guard.assert_clean("startup timeout sintético")
    finally:
        ctx.close()


def case_k_post_start_stall(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        page.evaluate(LIFECYCLE_PROBE)
        h.open_intro(page, 1)
        wait_phase(page, ["playing"])
        page.wait_for_function(f"() => {VIDEO}.currentTime > 0.4", timeout=5000)
        h.check(page.evaluate("() => window.__introProbe.scheduled > 1"), "reproducción real: el avance renueva el watchdog")
        page.evaluate(f"() => window.__introProbe.freeze({VIDEO})")
        wait_phase(page, ["playing"])
        timer = page.evaluate("() => [...window.__introProbe.timers.keys()]")
        h.check(len(timer) == 1, "stall sintético post-arranque: watchdog sigue activo")
        page.evaluate(
            f"() => {{ const v = {VIDEO}; for (let i = 0; i < 10; i++) {{"
            " v.dispatchEvent(new Event('timeupdate')); v.dispatchEvent(new Event('waiting'));"
            " v.dispatchEvent(new Event('stalled')); } }"
        )
        h.check(page.evaluate("() => [...window.__introProbe.timers.keys()]") == timer,
                "misma posición repetida/waiting/stalled no renuevan el plazo")
        page.evaluate("() => window.__introProbe.expire()")
        wait_phase(page, ["stalled"], timeout=3000)
        h.check(watchdog_count(page) == 0 and video_state(page)["paused"], "stall post-arranque: cancelado y pausado")
        h.check(page.locator('[data-intro-status="stalled"]').is_visible() and page.locator('[data-action="intro-play"]').is_visible(),
                "stall post-arranque: aviso y botón de recuperación")
        no_session(page, "stall post-arranque")
        page.evaluate(f"() => {{ window.__introProbe.unfreeze({VIDEO}); {VIDEO}.dispatchEvent(new Event('timeupdate')); }}")
        h.check(intro_attr(page, "data-phase") == "stalled", "stall: evento tardío no reanuda sin gesto")
        t = video_state(page)["t"]
        page.locator('[data-action="intro-play"]').click()
        wait_phase(page, ["playing"], timeout=8000)
        page.wait_for_function(f"(t) => {VIDEO}.currentTime > t + 0.2", arg=t, timeout=5000)
        h.check(watchdog_count(page) == 1, "stall: recuperación real por gesto y un solo plazo nuevo")
        h.skip_intro(page)
        exit_session(page)
        guard.assert_clean("stall post-arranque sintético")
    finally:
        ctx.close()


def case_l_visible_pause(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        page.evaluate(LIFECYCLE_PROBE)
        h.open_intro(page, 1)
        wait_phase(page, ["playing"])
        h.check(not page.evaluate("document.hidden"), "pausa inesperada: página visible")
        page.evaluate(f"() => {VIDEO}.pause()")
        wait_phase(page, ["paused"], timeout=3000)
        t = video_state(page)["t"]
        h.check(watchdog_count(page) == 0 and video_state(page)["paused"], "pausa visible real: watchdog cancelado")
        page.evaluate(f"() => {{ {VIDEO}.dispatchEvent(new Event('timeupdate')); {VIDEO}.dispatchEvent(new Event('ended')); }}")
        h.check(intro_attr(page, "data-phase") == "paused", "pausa visible: eventos obsoletos no reanudan ni terminan")
        no_session(page, "pausa visible")
        page.locator('[data-action="intro-play"]').click()
        wait_phase(page, ["playing"], timeout=8000)
        page.wait_for_function(f"(t) => {VIDEO}.currentTime > t + 0.2", arg=t, timeout=5000)
        h.check(watchdog_count(page) == 1, "pausa visible: gesto reanuda con un único watchdog")
        h.skip_intro(page)
        exit_session(page)
        guard.assert_clean("pausa visible")
    finally:
        ctx.close()


def case_l_replay(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        page.evaluate(LIFECYCLE_PROBE)
        h.open_intro(page, 1)
        wait_phase(page, ["playing"])
        # Seek explícito para llegar al fin sin otra espera completa de 8 s. El caso A
        # anterior conserva su comprobación de reproducción y fin natural completos.
        page.evaluate(f"() => {{ const v = {VIDEO}; v.currentTime = v.duration - 0.3; }}")
        wait_phase(page, ["ended"], timeout=5000)
        h.check(watchdog_count(page) == 0, "fin real tras seek: watchdog cancelado")
        no_session(page, "antes del replay")
        calls = page.evaluate("() => window.__introProbe.calls.length")
        page.locator('[data-action="intro-replay"]').click()
        wait_phase(page, ["playing"], timeout=8000)
        page.wait_for_function(f"() => {VIDEO}.currentTime > 0.2 && {VIDEO}.currentTime < 3", timeout=5000)
        h.check(page.evaluate("() => window.__introProbe.calls.length") == calls + 1 and watchdog_count(page) == 1,
                "replay: vuelve al principio, reproduce de verdad y crea un único watchdog")
        h.check(page.evaluate("() => window.__introProbe.calls.at(-1).order") == ["cancel", "session:playback", "play"],
                "replay: cancela voz y selecciona audio antes de play")
        no_session(page, "durante replay")
        h.skip_intro(page)
        exit_session(page)
        guard.assert_clean("replay real")
    finally:
        ctx.close()


def case_l_hidden_pending(browser, server):
    for event in ("visibilitychange", "pagehide"):
        ctx, guard, page = new_page(browser, server)
        try:
            page.evaluate(LIFECYCLE_PROBE)
            page.emulate_media(reduced_motion="reduce")
            h.open_intro(page, 1)
            h.check(intro_attr(page, "data-phase") == "idle" and watchdog_count(page) == 0,
                    f"{event}: movimiento reducido sin watchdog ni play")
            h.check(page.evaluate("() => window.__introProbe.calls.length") == 0, "movimiento reducido: ningún intento oculto")
            page.evaluate("() => { window.__introProbe.mode = 'pending'; }")
            page.locator('[data-action="intro-play"]').click()
            wait_phase(page, ["loading"])
            h.check(watchdog_count(page) == 1, "gesto con movimiento reducido: intento pendiente acotado")
            page.evaluate(
                "(event) => { if (event === 'visibilitychange') {"
                " Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });"
                " document.dispatchEvent(new Event(event)); } else window.dispatchEvent(new Event(event)); }", event
            )
            wait_phase(page, ["paused"], timeout=3000)
            h.check(watchdog_count(page) == 0 and video_state(page)["paused"], f"{event}: cancela incluso play pendiente")
            h.check(page.evaluate("() => window.__introProbe.rejectPending()") == 1, f"{event}: rechazo viejo entregado")
            page.evaluate("() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }")
            h.check(intro_attr(page, "data-phase") == "paused" and watchdog_count(page) == 0,
                    f"{event}: visible no reintenta ni rearma el watchdog")
            no_session(page, event)
            guard.assert_clean(f"{event} pendiente sintético")
        finally:
            ctx.close()


def case_m_detached_cleanup(browser, server):
    for mode in ("native", "pending"):
        for action, destination in (("intro-skip", "session"), ("intro-back", "briefing")):
            ctx, guard, page = new_page(browser, server)
            try:
                page.evaluate(LIFECYCLE_PROBE)
                page.evaluate("(mode) => { window.__introProbe.mode = mode; }", mode)
                raw = page.evaluate(f"localStorage.getItem('{h.KEY}')")
                h.open_intro(page, 1)
                wait_phase(page, ["playing" if mode == "native" else "loading"])
                h.check(page.evaluate(f"() => {{ window.__retainedIntro = {VIDEO}; return !!window.__retainedIntro; }}"),
                        f"{mode}/{action}: referencia al elemento retenida antes de salir")
                page.locator(f'[data-action="{action}"]').click()
                h.wait_screen(page, destination)
                no_intro_left(page, f"{mode}/{action}")
                h.check(watchdog_count(page) == 0, f"{mode}/{action}: ningún watchdog residual")
                if mode == "pending":
                    h.check(page.evaluate("() => window.__introProbe.rejectPending()") == 1,
                            f"{action}: rechazo play tardío sintético entregado tras la transición")
                    h.wait_screen(page, destination)
                    no_intro_left(page, f"{action} tras rechazo tardío")
                    h.check(watchdog_count(page) == 0 and page.locator('[data-intro-status]').count() == 0,
                            f"{action}: rechazo obsoleto no crea UI ni recursos")
                if destination == "session":
                    h.check(page.locator('[data-screen="session"]').get_attribute("data-paused") == "false" and h.step_idx(page) == 0,
                            f"{mode}/{action}: sesión de destino intacta")
                    h.settle_tap_guard(page)
                    exit_session(page)
                else:
                    no_session(page, f"{mode}/{action}")
                    h.check(page.evaluate(f"localStorage.getItem('{h.KEY}')") == raw, "Volver/rechazo tardío: almacenamiento intacto")
                guard.assert_clean(f"cleanup {mode}/{action}")
            finally:
                ctx.close()


def case_n_audio_order(browser, server):
    for music, voice, expected in (("app", True, "playback"), ("propia", True, "ambient"),
                                   ("off", True, "playback"), ("off", False, "ambient")):
        ctx, guard, page = new_page(browser, server)
        try:
            seed(page, base_state(ajustes={"musica": "app", "voz": voice}))
            h.wait_screen(page, "base")
            page.evaluate(LIFECYCLE_PROBE)
            page.evaluate("() => { window.__introProbe.mode = 'pending'; }")
            page.locator('[data-dia="1"]').click()
            h.wait_screen(page, "briefing")
            label = {"app": "App", "propia": "Propia", "off": "Sin música"}[music]
            page.get_by_role("group", name="Música durante la sesión").get_by_role("button", name=label, exact=True).click()
            page.locator('[data-action="start-mission"]').click()
            h.wait_screen(page, "intro")
            page.wait_for_function("() => window.__introProbe.calls.length === 1")
            first = page.evaluate("() => window.__introProbe.calls[0]")
            h.check(first == {"muted": not voice, "type": expected, "order": ["cancel", f"session:{expected}", "play"]},
                    f"{music}/voz={voice}: orden observado justo en PRIMER play, API de audio instrumentada ({first})")
            no_session(page, f"orden audio {music}/{voice}")
            h.check(watchdog_count(page) == 1, "play pendiente de orden audio: acotado")
            guard.assert_clean(f"orden audio {music}/{voice}")
        finally:
            ctx.close()


def case_j_offline(browser, server):
    ctx, guard, page = new_page(browser, server)
    try:
        _offline_body(page, guard, server)
    finally:
        ctx.close()


def _offline_body(page, guard, server):
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=60000)
    page.reload()  # nueva carga bajo el control del SW ya instalado (precache completo)
    h.wait_screen(page, "base")
    server.stop()
    h.check(server.refuses_connections(), "servidor local apagado (sin red disponible)")
    guard.offline = True
    page.reload()
    h.wait_screen(page, "base")
    for rel in sorted(set(list(BYTES) + list(DEMOS.values()))):
        full = page.evaluate("async (u) => { const r = await fetch(u); const b = await r.arrayBuffer(); return [r.status, b.byteLength]; }", rel)
        h.check(full[0] == 200 and full[1] > 1024 and (rel not in BYTES or full[1] == BYTES[rel]), f"offline completo {rel}: {full}")
        rng = page.evaluate(
            "async (u) => { const r = await fetch(u, { headers: { Range: 'bytes=0-1023' } });"
            " const b = await r.arrayBuffer(); return [r.status, r.headers.get('content-range'), b.byteLength]; }",
            rel,
        )
        h.check(rng[0] == 206 and rng[2] == 1024 and (rng[1] or "").startswith("bytes 0-1023/"), f"offline Range {rel}: {rng}")
    for rel in POSTERS:
        r = page.evaluate("async (u) => { const r = await fetch(u); return [r.status, (await r.arrayBuffer()).byteLength]; }", rel)
        h.check(r[0] == 200 and r[1] > 0, f"offline póster {rel}")
    h.open_intro(page, 1)
    wait_phase(page, ["playing"], timeout=15000)
    page.wait_for_function(f"() => {VIDEO}.currentTime > 1", timeout=10000)
    print("ok   offline: la intro se reproduce desde la caché del SW", flush=True)
    h.skip_intro(page)
    exit_session(page)
    guard.assert_clean("intro offline")
    for note in guard.notes:
        print(f"nota {note}", flush=True)


def run():
    sync_playwright = h.load_playwright()
    dist, base = h.require_dist()
    digest_before = h.tree_digest(dist)
    print(f"dist: {dist} · base {base} · sha256 {digest_before[:16]}…", flush=True)
    t0 = time.monotonic()
    with sync_playwright() as pw:
        browser = h.Browser(pw, headless=os.environ.get("HEADED") != "1")
        try:
            with h.LocalServer(dist, base) as server:
                probe_ctx, _, probe = new_page(browser, server)
                if not h.h264_supported(probe):
                    raise h.NotRun("este Chrome no reproduce H.264 (MP4): usa Google Chrome vía CHROME_PATH")
                probe_ctx.close()
                case_a_b_c(browser, server)
                case_d_blocked(browser, server)
                case_e_error(browser, server)
                case_f_reduced(browser, server)
                case_g_voice_off(browser, server)
                case_h_pending(browser, server)
                case_i_library(browser, server)
                case_k_startup_timeout(browser, server)
                case_k_post_start_stall(browser, server)
                case_l_visible_pause(browser, server)
                case_l_replay(browser, server)
                case_l_hidden_pending(browser, server)
                case_m_detached_cleanup(browser, server)
                case_n_audio_order(browser, server)
            # Servidor nuevo y propio para el caso offline (lo apaga a mitad de la prueba).
            with h.LocalServer(dist, base) as server:
                case_j_offline(browser, server)
        finally:
            browser.close()
    h.check(h.tree_digest(dist) == digest_before, "dist/ intacto tras la prueba de intro")
    print(f"OK intro en {time.monotonic() - t0:.0f} s (Chrome sintético; no prueba audio audible ni iPhone)")
    return h.EXIT_OK


if __name__ == "__main__":
    sys.exit(h.main_wrapper(run))
