#!/usr/bin/env python3
"""Sondas de reproducción R1/R2/R3 (docs/v1-cierre.md) sobre un build en 127.0.0.1.

Cada sonda informa un ESTADO de ejecución y, si se completó, un veredicto REPRODUCIDO,
NO REPRODUCIDO o NO CONCLUYENTE con su evidencia. No cambian la app ni arreglan nada:
sirven para decidir si un arreglo está justificado.

  r1  Ráfaga al reanudar: AudioContext suspendido de verdad durante 3 descansos (pitidos 3-2-1,
      pitido de fin de paso y redoble) en la misión 04; se reanuda con «Reactivar audio».
      Mide inicios de nodos con el contexto parado y el pico digital (AnalyserNode antes de
      destination) frente a un control sin interrupción. Criterio: inicios atrasados
      superpuestos Y pico ≥ 2× el control en EXACTAMENTE 3 de 3 intentos válidos (otro número
      de intentos → NO CONCLUYENTE). Es la señal digital de Chrome, NO lo que se oye en un iPhone.
  r2  Parte sin guardar: termina la misión 01 y recarga 3 veces en «Misión cumplida»; el parte
      debe reaparecer igual sin añadir nada y, al guardarlo, quedar exactamente una entrada con
      la fecha de fin, la 02 desbloqueada y sin parte restante (NO REPRODUCIDO = arreglado).
      Una recarga en Chrome no equivale a que iOS cierre la PWA.
  r3  Escritura fallida con datos sanos: setItem falla (QuotaExceededError sintético) solo
      tras terminar la misión. A: «Guardar parte» fallido mantiene el parte visible con aviso,
      sin desbloquear y con bytes intactos; el reintento guarda una entrada. B: peso fallido en
      Parte muestra el aviso existente, «Exportar» descarga lo de memoria y el aviso se limpia
      tras un guardado correcto.

Estados: COMPLETADA · FALLO_APLICACION (errores de página/consola o peticiones externas) ·
FALLO_HARNESS (instrumentación propia ausente, demostrado) · FALLO_SIN_CLASIFICAR (excepción
de origen no establecido, p. ej. una pantalla que no aparece) · NO_EJECUTADA.
Una sonda que falla conserva la evidencia ya reunida y no impide informar las demás.

Uso:   python3 tests/smoke/probes.py [r1|r2|r3|all] [--trials 3]
Salida: 0 todas completadas y concluyentes · 3 alguna NO CONCLUYENTE · 4 FALLO_APLICACION ·
        5 FALLO_SIN_CLASIFICAR / NO_EJECUTADA · 1 FALLO_HARNESS o dist/ modificado ·
        2 NOT_RUN · 6 uso inválido (sin lanzar Chrome)
"""
import sys

sys.dont_write_bytecode = True

import argparse  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
from pathlib import Path  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness as h  # noqa: E402
import probe_logic as pl  # noqa: E402
from probe_logic import INCONC, NO_REPRO, REPRO  # noqa: E402

R1_SCRIPT = r"""
(() => {
  const log = (window.__r1 = { starts: [], peak: 0, analyser: null });
  const rec = (kind) => function (when) {
    try {
      log.starts.push({
        kind,
        type: this.type || null,
        detune: this.detune ? this.detune.value : null,
        loop: !!this.loop,
        duration: this.buffer ? this.buffer.duration : null,
        when: when === undefined ? null : when,
        at: this.context.currentTime,
        state: this.context.state,
      });
    } catch (e) {}
    return kind === 'osc' ? oscStart.apply(this, arguments) : bufStart.apply(this, arguments);
  };
  const oscStart = OscillatorNode.prototype.start;
  const bufStart = AudioBufferSourceNode.prototype.start;
  OscillatorNode.prototype.start = rec('osc');
  AudioBufferSourceNode.prototype.start = rec('noise');
  // Derivación pasiva: lo que llega a destination también entra en un AnalyserNode
  // que no se conecta a ninguna salida (no cambia lo que suena).
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const r = connect.call(this, dest, ...rest);
    try {
      if (dest instanceof AudioDestinationNode && !(this instanceof AnalyserNode)) {
        if (!log.analyser || log.analyser.context !== this.context) {
          log.analyser = this.context.createAnalyser();
          log.analyser.fftSize = 32768;
        }
        connect.call(this, log.analyser);
      }
    } catch (e) {}
    return r;
  };
  let buf = null;
  setInterval(() => {
    const a = log.analyser;
    if (!a) return;
    if (!buf) buf = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(buf);
    let m = 0;
    for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > m) m = v; }
    if (m > log.peak) log.peak = m;
  }, 100);
})();
"""


def wait_idx(page, idx, timeout=20000):
    page.wait_for_selector(f'[data-screen="session"][data-step-idx="{idx}"]', timeout=timeout)


def visible(locator) -> bool:
    """True si al menos un elemento que coincide es visible (no basta con existir en el DOM)."""
    return any(locator.nth(i).is_visible() for i in range(locator.count()))


def check_guard(guard, where: str):
    """Errores de página/consola o peticiones no locales → FALLO_APLICACION (no fallo del harness)."""
    if guard.external or guard.errors:
        raise pl.AppFailure(f"{where}: peticiones externas {guard.external[:3]} · errores {guard.errors[:3]}")


def require_instrumentation(page, need_r1: bool):
    ok = page.evaluate(
        "(r1) => !!(window.__o28 && Array.isArray(window.__o28.ctxs) && Array.isArray(window.__o28.spoken))"
        " && (!r1 || !!(window.__r1 && Array.isArray(window.__r1.starts)))",
        need_r1,
    )
    if not ok:
        raise pl.HarnessFailure("los scripts de instrumentación del harness no están cargados en la página")


def r1_trial(browser, server, suspend: bool) -> dict:
    ctx, guard = browser.new_context(server)
    try:
        ctx.add_init_script(R1_SCRIPT)
        page = guard.attach(ctx.new_page())
        page.on("dialog", lambda d: d.accept())
        page.goto(server.url)
        h.wait_screen(page, "base")
        require_instrumentation(page, need_r1=True)
        h.seed_completed(page, [1, 2, 3])  # datos sintéticos para desbloquear la misión 04
        h.open_and_start(page, 4)
        h.next_step(page)  # idx 1: trabajo (nivel de música «calm»)
        page.wait_for_timeout(2500)  # se apagan los golpes del prep («warm») antes de medir
        if page.evaluate("window.__o28.ctxs.length") < 1:
            raise RuntimeError("no hay AudioContext registrado tras iniciar la misión (origen no establecido)")
        info = page.evaluate(
            "async (suspend) => { const c = window.__o28.ctxs[0]; window.__r1.peak = 0;"
            " const mark = window.__r1.starts.length; if (suspend) await c.suspend();"
            " return { mark, state: c.state, t: c.currentTime }; }",
            suspend,
        )
        # Tres descansos de 10 s con su redoble y pitidos; los trabajos se saltan con «Siguiente».
        for rest_idx in (2, 4, 6):
            h.next_step(page)
            wait_idx(page, rest_idx)
            wait_idx(page, rest_idx + 1)
        after = page.evaluate("() => { const c = window.__o28.ctxs[0]; return { state: c.state, t: c.currentTime }; }")
        frozen_ok = (not suspend) or (after["state"] == "suspended" and abs(after["t"] - info["t"]) < 0.01)
        resumed = None
        if suspend:
            btn = page.locator('[data-action="audio-retry"]')
            try:
                btn.wait_for(state="visible", timeout=5000)
                btn.click()
                page.wait_for_function("() => window.__o28.ctxs[0].state === 'running'", timeout=5000)
                resumed = True
            except Exception:
                resumed = False  # medición inválida → el par queda inválido (NO CONCLUYENTE)
        page.wait_for_timeout(2500)
        data = page.evaluate("(mark) => ({ peak: window.__r1.peak, starts: window.__r1.starts.slice(mark) })", info["mark"])
    finally:
        ctx.close()
    check_guard(guard, f"r1 {'interrumpido' if suspend else 'control'}")
    return pl.r1_summarize(data["starts"], data["peak"], suspend, frozen_ok, resumed)


def probe_r1(out: dict, browser, server, trials: int):
    pl.validate_trials(trials)
    out["intentos_solicitados"] = trials
    out["intentos_requeridos"] = pl.R1_TRIALS_REQUIRED
    out["limite"] = "señal digital de Chrome con perfil temporal; no demuestra lo audible en iPhone"
    out["trials"] = []  # se rellena par a par: si un intento falla, los anteriores se conservan
    for i in range(trials):
        ctrl = r1_trial(browser, server, suspend=False)
        intr = r1_trial(browser, server, suspend=True)
        par = pl.r1_pair(i + 1, ctrl, intr)
        out["trials"].append(par)
        print(f"r1 intento {i + 1}: {json.dumps(pl.redondear(par), ensure_ascii=False)}", flush=True)
    out["verdict"], out["motivo"] = pl.classify_r1(out["trials"])


def finished_mission_page(browser, server):
    ctx, guard = browser.new_context(server)
    page = guard.attach(ctx.new_page())
    page.on("dialog", lambda d: d.accept())
    page.goto(server.url)
    h.wait_screen(page, "base")
    require_instrumentation(page, need_r1=False)
    h.open_and_start(page, 1)
    h.run_to_done(page, expected_steps=37)
    return ctx, guard, page


LOCAL_DATE = "() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }"
R2_RELOADS = 3


def wait_visible(page, selector: str, timeout=5000) -> bool:
    try:
        page.locator(selector).first.wait_for(state="visible", timeout=timeout)
        return True
    except Exception:
        return False


def probe_r2(out: dict, browser, server):
    """NO REPRODUCIDO (arreglado) solo si el parte sobrevive a 3 recargas sin añadir nada y, al
    guardarlo, queda exactamente una entrada con la fecha de fin, la 02 desbloqueada y sin parte."""
    out["limite"] = "recarga en Chrome; el cierre de la PWA por iOS se comprueba en docs/prueba-iphone.md"
    ctx, guard, page = finished_mission_page(browser, server)
    out["evidencia"] = ev = {"recargas": []}
    try:
        fecha_fin = page.evaluate(LOCAL_DATE)
        antes = h.storage(page) or {}
        parte = antes.get("parte")
        ev["historial_antes_de_recargar"] = len(antes.get("historial", []))
        ev["parte_guardado_al_terminar"] = parte is not None
        for _ in range(R2_RELOADS):
            page.reload()
            h.wait_screen(page, "base")
            done_visible = wait_visible(page, '[data-screen="done"]')
            s = h.storage(page) or {}
            ev["recargas"].append({
                "parte_visible": done_visible,
                "parte_igual": s.get("parte") == parte and parte is not None,
                "entradas_mision_1": len([e for e in s.get("historial", []) if e.get("dia") == 1]),
                "mision_1_completada": "1" in s.get("completados", {}),
            })
            if not done_visible:
                break
        r0 = ev["recargas"][0]
        sobrevive = len(ev["recargas"]) == R2_RELOADS and all(
            r["parte_visible"] and r["parte_igual"] and r["entradas_mision_1"] == 0 and not r["mision_1_completada"]
            for r in ev["recargas"]
        )
        if sobrevive:
            page.locator('[data-action="save-report"]').click()
            h.wait_screen(page, "base")
            page.wait_for_function("() => !document.querySelector('[data-screen=\"done\"]')", timeout=5000)
            ev["mision_2_desbloqueada"] = page.locator('[data-dia="2"]').get_attribute("aria-disabled") is None
            page.reload()
            h.wait_screen(page, "base")
            ev["parte_visible_tras_guardar_y_recargar"] = wait_visible(page, '[data-screen="done"]', timeout=1500)
            s = h.storage(page) or {}
            hist = [e for e in s.get("historial", []) if e.get("dia") == 1]
            ev["entradas_mision_1_final"] = len(hist)
            ev["fecha_entrada"] = hist[0].get("fecha") if hist else None
            ev["fecha_fin_navegador"] = fecha_fin
            ev["mision_1_completada_final"] = "1" in s.get("completados", {})
            ev["parte_restante"] = "parte" in s
    finally:
        ctx.close()
    check_guard(guard, "r2")
    if not r0["parte_visible"] and not r0["entradas_mision_1"] and not r0["mision_1_completada"]:
        out["verdict"] = REPRO
    elif (sobrevive and ev["mision_2_desbloqueada"] and not ev["parte_visible_tras_guardar_y_recargar"]
          and ev["entradas_mision_1_final"] == 1 and ev["fecha_entrada"] == fecha_fin == parte.get("fecha")
          and ev["mision_1_completada_final"] and not ev["parte_restante"]):
        out["verdict"] = NO_REPRO
    else:
        out["verdict"], out["motivo"] = INCONC, "el parte no sobrevive a todas las recargas o el guardado no es exacto"


def probe_r3(out: dict, browser, server):
    """Parte A (guardado final): con setItem fallando, «Guardar parte» debe dejar «Misión cumplida»
    visible con un aviso accesible, sin desbloquear la 02 y con los bytes intactos; al volver el
    almacenamiento, reintentar guarda una sola entrada. Parte B (peso dentro de Parte): aviso
    existente visible, bytes intactos, «Exportar» descarga lo que hay en memoria y el aviso
    desaparece tras un guardado correcto. REPRODUCIDO si el guardado fallido cierra el parte y
    desbloquea la 02 sin avisar (o el peso fallido no avisa)."""
    out["limite"] = "fallo de cuota sintético en Chrome; no mide la frecuencia real del fallo en iOS"
    ctx, guard, page = finished_mission_page(browser, server)
    out["evidencia"] = ev = {}
    raw = lambda: page.evaluate(f"localStorage.getItem('{h.KEY}')")  # noqa: E731
    fallar = (
        "() => { window.__fails = window.__fails || 0; window.__setItem = window.__setItem || Storage.prototype.setItem;"
        " Storage.prototype.setItem = function () { window.__fails++;"
        " throw new DOMException('cuota sintética', 'QuotaExceededError'); }; }"
    )
    restaurar = "() => { Storage.prototype.setItem = window.__setItem; }"
    dos_bloqueada = lambda: page.locator('[data-dia="2"]').get_attribute("aria-disabled") == "true"  # noqa: E731
    reintento_ok = alerta_peso = alerta_limpia = export_ok = False
    try:
        raw_antes = raw()
        ev["parte_pendiente_guardado"] = '"parte"' in (raw_antes or "")
        # --- A: guardado final fallido
        page.evaluate(fallar)
        page.locator('[data-action="save-report"]').click()
        page.wait_for_timeout(800)
        ev["parte_sigue_visible"] = done_sigue = visible(page.locator('[data-screen="done"]'))
        ev["aviso_en_parte_de_mision"] = aviso_done = visible(page.locator('[data-screen="done"] [role="alert"][data-aviso="parte"]'))
        ev["mision_2_sigue_bloqueada"] = bloqueada = dos_bloqueada()
        ev["bytes_intactos_tras_fallo"] = raw() == raw_antes
        ev["escrituras_fallidas_A"] = fallos_a = page.evaluate("window.__fails")
        if done_sigue:
            page.evaluate(restaurar)
            page.locator('[data-action="save-report"]').click()
            h.wait_screen(page, "base")
            page.wait_for_function("() => !document.querySelector('[data-screen=\"done\"]')", timeout=5000)
            s = h.storage(page) or {}
            ev["reintento_entradas"] = len(s.get("historial", []))
            ev["reintento_sin_parte"] = "parte" not in s
            ev["reintento_02_desbloqueada"] = not dos_bloqueada()
            reintento_ok = ev["reintento_entradas"] == 1 and ev["reintento_sin_parte"] and ev["reintento_02_desbloqueada"]
        else:
            h.wait_screen(page, "base")  # comportamiento inseguro: el parte se cerró pese al fallo
        # --- B: peso fallido dentro de Parte
        raw_b = raw()
        page.evaluate(fallar)
        fallos_previos = page.evaluate("window.__fails")
        page.locator('[data-tab="progreso"]').click()
        h.wait_screen(page, "service")
        alerta = page.locator('[role="alert"]').filter(has_text="no se están guardando")
        page.locator('input[aria-label="Peso de hoy en kg"]').fill("70,5")
        page.get_by_role("button", name="Registrar", exact=True).click()
        page.locator(".weight .v").filter(has_text="70.5 kg").wait_for(state="visible", timeout=3000)
        # El peso se renderiza antes del useEffect que intenta persistir. Esperar el aviso
        # reactivo, sin tolerar su ausencia: el contrato exige que aparezca tras el fallo.
        try:
            alerta.first.wait_for(state="visible", timeout=3000)
        except Exception:
            pass
        ev["aviso_en_parte_tras_peso"] = alerta_peso = visible(alerta)
        ev["bytes_intactos_tras_peso"] = raw() == raw_b
        ev["escrituras_fallidas_B"] = page.evaluate("window.__fails") - fallos_previos
        with page.expect_download(timeout=5000) as dl:
            page.get_by_role("button", name="Exportar", exact=True).click()
        exportado = json.loads(Path(dl.value.path()).read_text("utf-8"))
        ev["exportacion_con_peso_en_memoria"] = export_ok = any(p.get("kg") == 70.5 for p in exportado.get("pesos", []))
        page.evaluate(restaurar)
        page.locator('input[aria-label="Peso de hoy en kg"]').fill("71")
        page.get_by_role("button", name="Registrar", exact=True).click()
        page.locator(".weight .v").filter(has_text="71 kg").wait_for(state="visible", timeout=3000)
        try:
            alerta.first.wait_for(state="hidden", timeout=3000)
            alerta_limpia = True
        except Exception:
            alerta_limpia = False
        ev["aviso_desaparece_tras_guardar"] = alerta_limpia

        page.reload()
        h.wait_screen(page, "base")
        s = h.storage(page) or {}
        ev["tras_recargar_historial"] = len(s.get("historial", []))
        ev["tras_recargar_pesos"] = [p.get("kg") for p in s.get("pesos", [])]
    finally:
        ctx.close()
    check_guard(guard, "r3")
    precond = fallos_a > 0 and ev["escrituras_fallidas_B"] > 0
    seguro_a = ev["parte_pendiente_guardado"] and done_sigue and aviso_done and bloqueada and ev["bytes_intactos_tras_fallo"] and reintento_ok
    seguro_b = alerta_peso and ev["bytes_intactos_tras_peso"] and export_ok and alerta_limpia
    if not precond:
        out["verdict"], out["motivo"] = INCONC, "precondición no cumplida (sin fallos de escritura sintéticos)"
    elif (not done_sigue and not bloqueada and not aviso_done) or not alerta_peso:
        out["verdict"] = REPRO
    elif seguro_a and seguro_b and ev["tras_recargar_historial"] == 1 and ev["tras_recargar_pesos"] == [71]:
        out["verdict"] = NO_REPRO
    else:
        out["verdict"], out["motivo"] = INCONC, "comportamiento parcial (ver evidencia)"


def run_probe(out: dict, fn, *args):
    """Ejecuta una sonda y clasifica su final sin perder la evidencia ya escrita en `out`."""
    try:
        fn(out, *args)
        out["estado"] = pl.COMPLETADA
        return
    except pl.UsageError:
        raise
    except pl.AppFailure as e:
        out["estado"], out["fallo"] = pl.FALLO_APLICACION, str(e)
    except pl.HarnessFailure as e:
        out["estado"], out["fallo"] = pl.FALLO_HARNESS, str(e)
    except Exception as e:  # noqa: BLE001 - origen no establecido: no se atribuye ni a la app ni al harness
        out["estado"], out["fallo"] = pl.FALLO_SIN_CLASIFICAR, f"{type(e).__name__}: {e}"
    out["verdict"] = None  # una sonda no completada nunca tiene veredicto (ni REPRODUCIDO)
    print(f"{out['probe']}: {out['estado']} · {out['fallo']}", flush=True)


class _Parser(argparse.ArgumentParser):
    def error(self, message):  # argparse saldría con 2, que aquí significa NOT_RUN
        raise pl.UsageError(message)


def run():
    ap = _Parser()
    ap.add_argument("which", nargs="?", default="all", choices=["r1", "r2", "r3", "all"])
    ap.add_argument("--trials", type=int, default=pl.R1_TRIALS_REQUIRED)
    try:
        a = ap.parse_args()
        if a.which in ("r1", "all"):
            pl.validate_trials(a.trials)
    except pl.UsageError as e:
        print(f"USO_INVALIDO: {e}", flush=True)
        return pl.EXIT_USAGE
    sync_playwright = h.load_playwright()
    dist, base = h.require_dist()
    digest = h.tree_digest(dist)
    plan = [(name, fn) for name, fn in (("R1", probe_r1), ("R2", probe_r2), ("R3", probe_r3))
            if a.which in (name.lower(), "all")]
    results = [{"probe": name, "estado": pl.NO_EJECUTADA, "verdict": None} for name, _ in plan]
    try:
        with sync_playwright() as pw, h.LocalServer(dist, base) as server:
            browser = h.Browser(pw, headless=os.environ.get("HEADED") != "1")
            try:
                for out, (name, fn) in zip(results, plan):
                    extra = (a.trials,) if name == "R1" else ()
                    run_probe(out, fn, browser, server, *extra)
            finally:
                browser.close()
    finally:
        for r in results:
            print(f"{r['probe']}: {r['estado']} · {r['verdict']}", flush=True)
        print("PROBE_RESULT " + json.dumps(pl.redondear(results), ensure_ascii=False), flush=True)
    h.check(h.tree_digest(dist) == digest, "dist/ intacto tras las sondas")
    return pl.exit_code(results)


if __name__ == "__main__":
    sys.exit(h.main_wrapper(run))
