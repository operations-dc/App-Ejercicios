"""Lógica pura de las sondas (sin Playwright ni navegador): clasificación R1 y códigos de salida.

Se importa desde probes.py y desde test_probe_logic.py (unittest, solo biblioteca estándar).
Las comparaciones con los umbrales usan SIEMPRE los valores sin redondear; redondear() solo se
aplica a la evidencia que se imprime.
"""
from __future__ import annotations

import math

REPRO, NO_REPRO, INCONC = "REPRODUCIDO", "NO REPRODUCIDO", "NO CONCLUYENTE"

# Estado de ejecución de cada sonda (independiente del veredicto).
COMPLETADA = "COMPLETADA"  # la sonda terminó; su veredicto vale (puede ser NO CONCLUYENTE)
FALLO_APLICACION = "FALLO_APLICACION"  # la página registró errores de página/consola o peticiones externas
FALLO_HARNESS = "FALLO_HARNESS"  # instrumentación propia ausente o rota (demostrado, no supuesto)
FALLO_SIN_CLASIFICAR = "FALLO_SIN_CLASIFICAR"  # excepción cuyo origen (app, selector, harness) no se puede establecer
NO_EJECUTADA = "NO_EJECUTADA"  # seleccionada pero no llegó a ejecutarse

# Códigos de salida de probes.py.
EXIT_OK = 0  # todas COMPLETADAS y concluyentes
EXIT_HARNESS = 1  # fallo demostrado del harness (o dist/ modificado)
EXIT_NOT_RUN = 2  # prerrequisito ausente
EXIT_INCONC = 3  # todas COMPLETADAS, alguna NO CONCLUYENTE
EXIT_APP = 4  # alguna sonda con FALLO_APLICACION (y ninguna peor)
EXIT_UNCLASSIFIED = 5  # alguna FALLO_SIN_CLASIFICAR o NO_EJECUTADA
EXIT_USAGE = 6  # argumentos inválidos (p. ej. --trials < 1); no se lanza Chrome

# Criterios R1 (docs/v1-cierre.md §4).
R1_TRIALS_REQUIRED = 3
R1_MIN_BEEPS = 9
R1_MAX_SPREAD_S = 0.05
R1_MIN_OVERLAP = 3
R1_PEAK_RATIO = 2.0
R1_MIN_CTRL_PEAK = 0.001


class AppFailure(Exception):
    """La aplicación registró errores de página/consola o hizo peticiones no locales."""


class HarnessFailure(Exception):
    """La instrumentación del propio harness no está presente o no funciona."""


class UsageError(Exception):
    """Argumentos de línea de órdenes inválidos."""


def _num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def validate_trials(n) -> int:
    if not isinstance(n, int) or isinstance(n, bool) or n < 1:
        raise UsageError(f"--trials debe ser un entero ≥ 1 (recibido {n!r}); "
                         f"un veredicto R1 concluyente requiere exactamente {R1_TRIALS_REQUIRED}")
    return n


def r1_summarize(starts, peak, suspend: bool, frozen_ok: bool, resumed) -> dict:
    """Resume los inicios de nodos de un intento. Valores sin redondear."""
    parados = [s for s in starts if s.get("state") != "running"]
    beeps = [s for s in starts if s.get("kind") == "osc" and s.get("when") is None]
    beeps_parados = [s for s in beeps if s.get("state") != "running"]
    # Motor actual: un buffer no-loop de ~2 s por redoble. Conservar también el detector
    # de cajas triangle del motor anterior para comparar regresiones contra la base.
    redobles = [s for s in parados if s.get("when") is not None and (
        (s.get("kind") == "osc" and s.get("type") == "triangle" and s.get("detune") == 0)
        or (s.get("kind") == "noise" and s.get("loop") is False
            and _num(s.get("duration")) and 1 < s["duration"] < 3))]
    grupos: dict = {}
    for s in redobles:
        k = round(s["when"], 3)  # agrupación por instante (no es un umbral)
        grupos[k] = grupos.get(k, 0) + 1
    ats = [s["at"] for s in beeps_parados if _num(s.get("at"))]
    spread = (max(ats) - min(ats)) if beeps_parados and len(ats) == len(beeps_parados) else None
    return {
        "suspend": suspend,
        "frozen_ok": frozen_ok,
        "resumed": resumed,
        "peak": peak,
        "beeps": len(beeps),
        "beeps_parados": len(beeps_parados),
        "beeps_parados_spread_s": spread,  # None = sin evidencia; 0.0 = reloj congelado
        "inicios_parados": len(parados),
        "max_redobles_superpuestos": max(grupos.values()) if grupos else 0,
    }


def r1_pair(intento: int, ctrl: dict, intr: dict) -> dict:
    """Evalúa un par control/interrumpido. Ningún valor ausente se sustituye por uno favorable."""
    cp, ip = ctrl.get("peak"), intr.get("peak")
    ratio = ip / cp if _num(cp) and _num(ip) and cp > 0 else None
    motivos = []
    if not (_num(cp) and cp > R1_MIN_CTRL_PEAK):
        motivos.append("control sin señal")
    if not (_num(ctrl.get("beeps")) and ctrl["beeps"] >= R1_MIN_BEEPS):
        motivos.append(f"control con menos de {R1_MIN_BEEPS} pitidos")
    if intr.get("frozen_ok") is not True:
        motivos.append("contexto no congelado")
    if intr.get("resumed") is not True:
        motivos.append("sin reanudar")
    if ratio is None:
        motivos.append("pico no medible")
    spread = intr.get("beeps_parados_spread_s")
    bp = intr.get("beeps_parados")
    overlap = intr.get("max_redobles_superpuestos")
    atrasados = (_num(bp) and bp >= R1_MIN_BEEPS
                 and _num(spread) and spread <= R1_MAX_SPREAD_S  # 0.0 cumple; None no
                 and _num(overlap) and overlap >= R1_MIN_OVERLAP)
    sin_atrasos = bp == 0 and _num(overlap) and overlap <= 1
    return {"intento": intento, "valido": not motivos, "motivos_invalido": motivos,
            "ratio_pico": ratio, "atrasados_superpuestos": bool(atrasados),
            "sin_atrasos": bool(sin_atrasos), "control": ctrl, "interrumpido": intr}


def classify_r1(pares, required: int = R1_TRIALS_REQUIRED) -> tuple[str, str]:
    """Devuelve (veredicto, motivo). Concluyente solo con exactamente `required` pares válidos."""
    pares = list(pares)
    if len(pares) != required:
        return INCONC, f"se requieren exactamente {required} intentos completos; hay {len(pares)}"
    invalidos = [p for p in pares if not p.get("valido")]
    if invalidos:
        return INCONC, "intento inválido: " + "; ".join(
            f"{p.get('intento')}: {', '.join(p.get('motivos_invalido') or ['?'])}" for p in invalidos)
    if all(p["atrasados_superpuestos"] and _num(p["ratio_pico"]) and p["ratio_pico"] >= R1_PEAK_RATIO for p in pares):
        return REPRO, f"{required} de {required}: inicios atrasados superpuestos y pico ≥ {R1_PEAK_RATIO}×"
    if all(p["sin_atrasos"] and _num(p["ratio_pico"]) and p["ratio_pico"] < R1_PEAK_RATIO for p in pares):
        return NO_REPRO, f"{required} de {required}: sin inicios atrasados y pico < {R1_PEAK_RATIO}×"
    return INCONC, "intentos mixtos o fuera de ambos criterios"


def redondear(obj, nd: int = 4):
    """Copia para mostrar: redondea floats. Nunca se usa para decidir."""
    if isinstance(obj, float):
        return round(obj, nd)
    if isinstance(obj, dict):
        return {k: redondear(v, nd) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [redondear(v, nd) for v in obj]
    return obj


def exit_code(results) -> int:
    estados = [r.get("estado") for r in results]
    if FALLO_HARNESS in estados:
        return EXIT_HARNESS
    if FALLO_SIN_CLASIFICAR in estados or NO_EJECUTADA in estados or not results:
        return EXIT_UNCLASSIFIED
    if FALLO_APLICACION in estados:
        return EXIT_APP
    if any(r.get("verdict") not in (REPRO, NO_REPRO) for r in results):
        return EXIT_INCONC
    return EXIT_OK
