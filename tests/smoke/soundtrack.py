"""Observa el motor musical real del build; no sustituye fetch, decode ni playback.

Solo instrumentación pasiva, perfil desechable y audio digital de Chrome (no iPhone).
"""
import sys

sys.dont_write_bytecode = True

import harness as h  # noqa: E402

DURATIONS = {"tactical": 71.931451, "epic": 108.0, "metal": 26.482766}
BYTES = {"tactical": 1439969, "epic": 2161415, "metal": 530923}

INIT_SCRIPT = r"""
(() => {
  const log = window.__soundtrack = { starts: [], analyser: null };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, offset) {
    log.starts.push({ node: this, when, offset, state: this.context.state });
    return start.apply(this, arguments);
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const result = connect.call(this, dest, ...rest);
    if (dest instanceof AudioDestinationNode) {
      if (!log.analyser) {
        log.analyser = this.context.createAnalyser();
        log.analyser.fftSize = 2048;
      }
      connect.call(this, log.analyser); // derivación pasiva, nunca conectada a salida
    }
    return result;
  };
})();
"""


def stats(page):
    return page.evaluate("window.__O28_QA__.music()")


def loaded(page, label):
    page.wait_for_function(
        "() => { const s = window.__O28_QA__?.music(); return s && s.playing && !s.loading && s.track === s.activeTrack; }",
        timeout=15000,
    )
    page.wait_for_timeout(450)  # fade acotado y reloj de reproducción avanzando
    result = page.evaluate("""() => {
      const s = window.__O28_QA__.music();
      const starts = window.__soundtrack.starts.filter(x => x.node.loop);
      const last = starts.at(-1);
      const n = last.node;
      return { stats: s, starts: starts.length, duration: n.buffer.duration,
        loopStart: n.loopStart, loopEnd: n.loopEnd, offset: last.offset,
        elapsed: n.context.currentTime - last.when,
        runningStarts: starts.every(x => x.state === 'running') };
    }""")
    track = result["stats"]["track"]
    h.check(abs(result["duration"] - DURATIONS[track]) < 0.12, f"{label}: decode real de {track} ({result['duration']:.3f}s)")
    h.check(result["offset"] == 0 and result["loopStart"] == 0 and result["loopEnd"] == result["duration"],
            f"{label}: bucle completo, sin seek aleatorio")
    h.check(result["elapsed"] > 0.15 and result["runningStarts"], f"{label}: fuente iniciada en running y reloj avanzando")
    h.check(result["stats"]["sources"] == 1, f"{label}: una fuente tras el fade")
    return result


def first_bag(page, label):
    """Prep + los dos primeros trabajos consumen exactamente la primera bolsa."""
    tracks = [loaded(page, f"{label} prep")["stats"]["track"]]
    for i in (1, 2):
        h.next_step(page)
        tracks.append(loaded(page, f"{label} trabajo {i}")["stats"]["track"])
    h.check(set(tracks) == set(DURATIONS), f"{label}: las tres grabaciones reales reproducidas {tracks}")
    page.wait_for_function("""() => {
      const a = window.__soundtrack.analyser;
      if (!a) return false;
      const b = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(b);
      return b.some(v => Math.abs(v) > 0.00001);
    }""", timeout=10000)
    print(f"ok   {label}: señal digital real en la salida (Chrome silenciado)", flush=True)


def preflight(browser, server):
    ctx, guard = browser.new_context(server)
    try:
        ctx.add_init_script(INIT_SCRIPT)
        page = guard.attach(ctx.new_page())
        page.on("dialog", lambda d: d.accept())
        page.goto(server.url + "?qa=1")
        h.wait_screen(page, "base")
        h.open_and_start(page, 1)
        first_bag(page, "online soundtrack")
        # Llegar al primer descanso real sin tocar el plan ni el reloj.
        previous = stats(page)["track"]
        count = page.evaluate("window.__soundtrack.starts.filter(x => x.node.loop).length")
        while page.locator('[data-screen="session"]').get_attribute("data-step-kind") != "rest":
            previous = stats(page)["track"]
            count = page.evaluate("window.__soundtrack.starts.filter(x => x.node.loop).length")
            h.next_step(page)
            if page.locator('[data-screen="session"]').get_attribute("data-step-kind") == "work":
                loaded(page, "online siguiente trabajo")
        rest = loaded(page, "online descanso")
        h.check(rest["stats"]["track"] == previous and rest["starts"] == count, "descanso conserva fuente y pista anterior")
        h.check(rest["stats"]["gain"] == 0.18 and rest["stats"]["gain"] < 0.28, "descanso baja ganancia")
        h.next_step(page)
        work = loaded(page, "online circuito")
        chosen = work["stats"]["track"]
        h.check(chosen != previous and work["stats"]["gain"] == 0.60, "nuevo trabajo cambia una vez y ajusta fase")
        page.locator('button[aria-label="Anterior"]').click()
        back_rest = loaded(page, "online Anterior al descanso")
        h.check(back_rest["stats"]["track"] == previous, "Anterior restaura la pista del descanso, no la futura")
        h.next_step(page)
        h.check(loaded(page, "online Siguiente de nuevo")["stats"]["track"] == chosen, "Siguiente restaura la selección estable")
        page.locator('[data-action="pause"]').click()
        page.wait_for_timeout(450)
        h.check(stats(page)["sources"] == 0 and not stats(page)["loading"], "pausa libera fuentes/cargas")
        page.locator('[data-action="pause"]').click()
        h.check(loaded(page, "online continuar")["stats"]["track"] == chosen, "continuar no vuelve a sortear")
        mode = page.locator('button[aria-label^="Música:"]')
        for name in ("propia", "off"):
            mode.click()
            page.wait_for_timeout(450)
            s = stats(page)
            h.check(not s["playing"] and s["sources"] == 0 and not s["loading"] and s["cues"] == 0,
                    f"modo {name}: sin fuentes, cues ni carga pendiente")
        mode.click()
        h.check(loaded(page, "online app reactivada")["stats"]["track"] == chosen, "cambio de modo no vuelve a sortear")
        page.evaluate("window.__o28.ctxs[0].suspend()")
        page.locator('[data-action="audio-retry"]').wait_for(state="visible", timeout=5000)
        page.locator('[data-action="audio-retry"]').click()
        h.check(loaded(page, "online audio recuperado")["stats"]["track"] == chosen, "reactivar no vuelve a sortear")
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        h.check(loaded(page, "online reconciliación visible")["stats"]["track"] == chosen, "visibilidad reconstruye sin volver a sortear")
        page.locator('button[aria-label="Salir a base"]').click()
        page.wait_for_selector('[data-screen="session"]', state="detached")
        page.wait_for_timeout(450)
        s = stats(page)
        # El audio termina con el fade; el callback JS de desconexión puede despacharse
        # después de 450 ms. No aceptar fuentes/cues/carga vivos en la muestra inicial.
        h.check(not s["playing"] and s["sources"] == s["cues"] == 0 and not s["loading"],
                "salida: silencio y sin cargas al terminar el fade")
        # Espera acotada a la condición real de liberación, no omite el contador.
        page.wait_for_function("() => { const s = window.__O28_QA__.music(); return !s.playing && s.sources === 0 && s.cues === 0 && s.pendingTimeouts === 0 && !s.loading; }", timeout=1000)
        s = stats(page)
        h.check(s["sources"] == s["cues"] == s["pendingTimeouts"] == 0 and not s["loading"], "salida sin recursos musicales residuales")
        guard.assert_clean("soundtrack preflight")
    finally:
        ctx.close()


def offline_files(page):
    # El servidor ya está apagado y esta página acaba de recargarse: ni memoria del motor
    # anterior ni HTTP cache pueden suplir un MP3 ausente en el precache del SW.
    for track in DURATIONS:
        result = page.evaluate("""async (u) => {
          const r = await fetch(u);
          const b = await r.arrayBuffer();
          return { ok: r.ok, bytes: b.byteLength };
        }""", f"music/{track}.mp3")
        h.check(result["ok"] and result["bytes"] == BYTES[track], f"offline precache MP3 completo {track}")
