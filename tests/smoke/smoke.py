#!/usr/bin/env python3
"""Smoke local de Operación 28 sobre un build en 127.0.0.1.

Flujo: Base/Manual (7 vídeos) → iniciar misión 01 (intro previa saltada con «Saltar intro»,
ver harness.open_and_start; la intro completa se prueba en intro.py) → pausar/continuar → recuperar audio →
recorrer los 37 pasos (el último con su tiempo real) → guardar parte → desbloqueo de la 02 →
exportar / importar (inválido y válido) → recarga SIN servidor (SW) → vídeos con Range 206.

No es un entrenamiento completo en tiempo real: «Siguiente» salta 36 pasos.
Uso:   BASE_PATH=/App-Ejercicios/ npm run build && python3 tests/smoke/smoke.py
Vars:  CHROME_PATH (Chrome con H.264), DIST_DIR (por defecto ./dist), HEADED=1
Salida: 0 correcto · 1 fallo · 2 NOT_RUN (prerrequisito ausente; nunca cuenta como PASS)
"""
import sys

sys.dont_write_bytecode = True  # antes de importar harness: no deja __pycache__ en el repo

import copy  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import time  # noqa: E402
from pathlib import Path  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness as h  # noqa: E402
import soundtrack  # noqa: E402

VIDEOS = ["flexion.mp4", "zancada-atras.mp4", "marcha.mp4", "sentadilla.mp4", "plancha.mp4", "buenos_dias.mp4", "puente_gluteo.mp4"]
INTROS = ["intro/intro-a.mp4", "intro/intro-b.mp4"]


def run():
    sync_playwright = h.load_playwright()
    dist, base = h.require_dist()
    digest_before = h.tree_digest(dist)
    print(f"dist: {dist} · base {base} · sha256 {digest_before[:16]}…", flush=True)
    t_start = time.monotonic()

    with sync_playwright() as pw, h.LocalServer(dist, base) as server:
        browser = h.Browser(pw, headless=os.environ.get("HEADED") != "1")
        try:
            soundtrack.preflight(browser, server)
            ctx, guard = browser.new_context(server)
            ctx.add_init_script(soundtrack.INIT_SCRIPT)
            page = guard.attach(ctx.new_page())
            dialogs = []
            confirm_policy = {"accept": True}  # se cambia a False solo para el caso «Cancelar»

            def on_dialog(d):
                dialogs.append((d.type, d.message))
                if d.type == "confirm" and not confirm_policy["accept"]:
                    d.dismiss()
                else:
                    d.accept()

            page.on("dialog", on_dialog)

            # 1 · Base y Manual --------------------------------------------------
            page.goto(server.url + "?qa=1")
            h.wait_screen(page, "base")
            if not h.h264_supported(page):
                raise h.NotRun("este Chrome no reproduce H.264 (MP4): usa Google Chrome vía CHROME_PATH")
            h.check(page.locator("[data-week-summary]").count() == 4, "Base muestra las 4 explicaciones semanales")
            m2 = page.locator('[data-dia="2"]')
            h.check(m2.get_attribute("aria-disabled") == "true", "misión 02 bloqueada al inicio")
            m2.dispatch_event("click")
            page.get_by_role("status").filter(has_text="Complete la misión 1").wait_for(timeout=3000)
            h.check(page.locator('[data-screen="briefing"]').count() == 0, "la 02 bloqueada no abre briefing")

            page.locator('[data-tab="ejercicios"]').click()
            h.check(page.locator("button[data-ex]").count() == 38, "Manual: 38 ejercicios")
            page.locator('[data-filter="videos"]').click()
            h.check(page.locator("button[data-ex]").count() == 7, "Manual: filtro Vídeos = 7")
            page.locator('[data-tab="reto"]').click()
            h.wait_screen(page, "base")

            # 2 · Iniciar, pausar y continuar -------------------------------------
            h.open_and_start(page, 1)
            secs = h.timer_secs(page)
            page.locator('[data-action="pause"]').click()
            page.wait_for_selector('[data-screen="session"][data-paused="true"]')
            congelado = h.timer_secs(page)
            page.wait_for_timeout(1500)  # comprobación negativa: el contador no debe moverse
            h.check(h.timer_secs(page) == congelado and h.step_idx(page) == 0, f"pausa detiene el contador ({secs}→{congelado})")
            page.locator('[data-action="pause"]').click()
            page.wait_for_selector('[data-screen="session"][data-paused="false"]')
            page.wait_for_function(
                "(c) => { const s = document.querySelector('[data-screen=\"session\"]');"
                " const t = parseInt(document.querySelector('[role=\"timer\"]').getAttribute('aria-label'));"
                " return Number(s.dataset.stepIdx) > 0 || t < c; }",
                arg=congelado,
                timeout=5000,
            )
            print("ok   continuar reanuda el contador", flush=True)

            # 3 · Recuperación de audio con un AudioContext suspendido de verdad ----
            st = page.evaluate("window.__o28.ctxs.length ? window.__o28.ctxs[0].state : 'none'")
            h.check(st == "running", f"AudioContext en marcha tras el toque de inicio ({st})")
            page.evaluate("window.__o28.ctxs[0].suspend()")
            retry = page.locator('[data-action="audio-retry"]')
            retry.wait_for(state="visible", timeout=5000)
            retry.click()
            retry.wait_for(state="hidden", timeout=5000)
            h.check(page.evaluate("window.__o28.ctxs[0].state") == "running", "«Reactivar audio» reanuda el contexto")

            # 4 · Recorrer los 37 pasos; el último termina con su tiempo real ------
            hist_antes = (h.storage(page) or {}).get("historial", [])
            total = page.locator('[role="progressbar"]').get_attribute("aria-valuetext")
            h.check(total.endswith("de 37"), f"la sesión tiene 37 pasos ({total})")
            r = h.run_to_done(page, expected_steps=37)
            idxs = [s[0] for s in r["seen"]]
            # El prep (8 s) puede haber avanzado solo durante la pausa/recuperación de audio.
            h.check(idxs[0] <= 1 and idxs == list(range(idxs[0], 37)), f"se visitan en orden los pasos {idxs[0]}..36")
            h.check(r["seen"][-1][1:] == ("work", "pecho"), "último paso: trabajo «pecho»")
            h.check(r["last_step_wall_s"] >= 25, f"el último paso dura su tiempo real ({r['last_step_wall_s']} s)")
            pend = h.storage(page) or {}
            h.check(len(hist_antes) == 0 and len(pend.get("historial", [])) == 0 and pend.get("completados") == {},
                    "ninguna entrada ni misión cumplida antes de «Guardar parte»")
            p = pend.get("parte") or {}
            h.check((p.get("dia"), p.get("ciclo")) == (1, 1) and p.get("testigo") == {"historial": 0, "completados": []},
                    f"parte pendiente guardado al terminar (R2) {p}")
            page.get_by_role("button", name="Bien", exact=True).click()
            page.locator('[data-action="save-report"]').click()
            h.wait_screen(page, "base")
            page.wait_for_function("() => !document.querySelector('[data-screen=\"done\"]')")
            s = h.storage(page)
            h.check(len(s["historial"]) == 1, "una sola entrada en el historial")
            e = s["historial"][0]
            h.check((e["dia"], e["ciclo"], e["sensacion"]) == (1, 1, "bien") and e["duracionSeg"] > 0, f"entrada correcta {e}")
            h.check(list(s["completados"].keys()) == ["1"], "completados = {1}")
            h.check("parte" not in s and e["fecha"] == p.get("fecha"), "sin parte pendiente y fecha = fin de la misión")
            h.check(page.locator('[data-dia="2"]').get_attribute("aria-disabled") is None, "misión 02 desbloqueada")
            page.locator('[data-dia="2"]').click()
            h.wait_screen(page, "briefing")
            page.locator('button[aria-label="Volver a base"]').click()
            h.wait_screen(page, "base")
            spoken = page.evaluate("window.__o28.spoken")
            habladas = [x for x in spoken if x["text"]]
            h.check(habladas and all(x["lang"] == "en-US" for x in habladas), f"{len(habladas)} frases con lang en-US (stub silencioso)")
            guard.assert_clean("flujo online")

            # 5 · Exportar e importar ---------------------------------------------
            page.locator('[data-tab="progreso"]').click()
            h.wait_screen(page, "service")
            with page.expect_download() as dl:
                page.get_by_role("button", name="Exportar", exact=True).click()
            exportado = json.loads(Path(dl.value.path()).read_text("utf-8"))
            h.check(exportado == h.storage(page), "la copia exportada coincide con lo guardado")
            file_input = page.locator('input[aria-label="Archivo de copia de seguridad"]')

            peso_v = page.locator(".weight .v")
            peso_n = page.locator("#h-peso + .code")
            CONFIRM_MSG = "Esto reemplazará los datos actuales. ¿Continuar?"  # src/screens/Progress.jsx:38

            def importar(payload: str, n_dialogs: int):
                file_input.set_input_files(files=[{"name": "copia.json", "mimeType": "application/json", "buffer": payload.encode()}])
                page.wait_for_function("() => true")
                deadline = time.monotonic() + 5
                while len(dialogs) < n_dialogs and time.monotonic() < deadline:
                    page.wait_for_timeout(50)

            def check_confirm(n: int, where: str):
                # Exactamente un diálogo nuevo, de tipo confirm y con el texto esperado (sin alert de fallo de guardado).
                h.check(len(dialogs) == n + 1, f"{where}: aparece exactamente un diálogo ({dialogs[n:]})")
                h.check(dialogs[n] == ("confirm", CONFIRM_MSG), f"{where}: es la confirmación de reemplazo ({dialogs[n]})")

            n = len(dialogs)
            importar('{"version": 1, "completados": "roto"}', n + 1)
            h.check(len(dialogs) == n + 1 and "No se pudo leer" in dialogs[-1][1], "archivo inválido: aviso")
            h.check(dialogs[-1][0] == "alert", "archivo inválido: el aviso es un alert, no una confirmación")
            h.check(h.storage(page) == exportado, "archivo inválido: datos sin cambios")
            modificado = copy.deepcopy(exportado)
            modificado["pesos"] = [{"fecha": "2026-01-02", "kg": 70.5}]
            h.check(exportado.get("pesos") == [] and peso_v.inner_text().strip() == "Sin registrar", "antes de importar: sin pesos en datos ni en pantalla")

            # Cancelar la confirmación: nada cambia, ni en almacenamiento ni en pantalla.
            confirm_policy["accept"] = False
            n = len(dialogs)
            importar(json.dumps(modificado), n + 1)
            check_confirm(n, "importación cancelada")
            page.wait_for_timeout(500)  # comprobación negativa: el estado no debe cambiar tras cancelar
            h.check(h.storage(page) == exportado, "importación cancelada: datos guardados sin cambios")
            h.check(peso_v.inner_text().strip() == "Sin registrar" and peso_n.text_content().strip() == "0 registros",
                    "importación cancelada: la pantalla sigue sin pesos")
            confirm_policy["accept"] = True

            n = len(dialogs)
            importar(json.dumps(modificado), n + 1)
            check_confirm(n, "importación válida")
            page.wait_for_function("(k) => JSON.parse(localStorage.getItem(k)).pesos.length === 1", arg=h.KEY, timeout=5000)
            h.check(h.storage(page) == modificado, "importación válida confirmada reemplaza los datos")
            peso_v.filter(has_text="70.5 kg").wait_for(state="visible", timeout=3000)
            h.check(peso_n.text_content().strip() == "1 registros", "importación válida: la pantalla muestra el peso importado")
            n = len(dialogs)
            importar(json.dumps(exportado), n + 1)
            check_confirm(n, "re-importación")
            page.wait_for_function("(k) => JSON.parse(localStorage.getItem(k)).pesos.length === 0", arg=h.KEY, timeout=5000)
            h.check(h.storage(page) == exportado, "re-importar la copia restaura el estado")
            peso_v.filter(has_text="Sin registrar").wait_for(state="visible", timeout=3000)
            guard.assert_clean("exportar/importar")

            # 6 · Offline real: el servidor se apaga y la app sale del SW ----------
            page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=60000)
            server.stop()
            h.check(server.refuses_connections(), "servidor local apagado (sin red disponible)")
            guard.offline = True
            page.reload()
            h.wait_screen(page, "base")
            h.check(h.storage(page) == exportado, "recarga offline: progreso conservado")
            h.check(page.locator('[data-dia="2"]').get_attribute("aria-disabled") is None, "recarga offline: 02 sigue desbloqueada")
            soundtrack.offline_files(page)
            for v in [f"media/{x}" for x in VIDEOS] + INTROS:
                res = page.evaluate(
                    "async (u) => { const r = await fetch(u, { headers: { Range: 'bytes=0-1023' } });"
                    " const b = await r.arrayBuffer(); return [r.status, r.headers.get('content-range'), b.byteLength]; }",
                    v,
                )
                h.check(res[0] == 206 and res[2] == 1024 and (res[1] or "").startswith("bytes 0-1023/"), f"offline Range {v}: {res}")
            page.locator('[data-tab="ejercicios"]').click()
            page.locator('[data-filter="videos"]').click()
            page.locator('button[data-ex="flexion"]').click()
            page.wait_for_function(
                "() => { const v = document.querySelector('[role=\"dialog\"] video'); return v && v.currentTime > 0.3; }",
                timeout=20000,
            )
            print("ok   offline: el vídeo de flexión avanza", flush=True)
            page.keyboard.press("Escape")
            page.locator('[data-tab="reto"]').click()
            h.open_and_start(page, 2)
            soundtrack.first_bag(page, "offline soundtrack")
            page.locator('button[aria-label="Salir a base"]').click()
            page.locator('[data-screen="session"]').wait_for(state="detached", timeout=5000)
            print("ok   offline: la misión 02 arranca y se puede salir", flush=True)
            guard.assert_clean("offline")
            for note in guard.notes:
                print(f"nota {note}", flush=True)
        finally:
            browser.close()

    h.check(h.tree_digest(dist) == digest_before, "dist/ intacto tras el smoke")
    print(f"OK smoke en {time.monotonic() - t_start:.0f} s (métricas sintéticas en Chrome; no prueba audio audible ni iPhone)")
    return h.EXIT_OK


if __name__ == "__main__":
    sys.exit(h.main_wrapper(run))
