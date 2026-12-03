#!/usr/bin/env python3
"""Tests del clasificador de sondas (solo biblioteca estándar; no lanzan Chrome ni Playwright).

Uso:  python3 -B -m unittest discover -s tests/smoke -p 'test_*.py' -v
      python3 -B tests/smoke/test_probe_logic.py -v
"""
import sys

sys.dont_write_bytecode = True

import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import probe_logic as pl  # noqa: E402  (no importa harness ni playwright)


def ctrl(peak=0.1, beeps=12):
    return {"suspend": False, "frozen_ok": True, "resumed": None, "peak": peak, "beeps": beeps,
            "beeps_parados": 0, "beeps_parados_spread_s": None, "inicios_parados": 0, "max_redobles_superpuestos": 0}


def intr_repro(peak=0.3, spread=0.0, beeps_parados=12, overlap=3, frozen_ok=True, resumed=True):
    return {"suspend": True, "frozen_ok": frozen_ok, "resumed": resumed, "peak": peak, "beeps": 12,
            "beeps_parados": beeps_parados, "beeps_parados_spread_s": spread, "inicios_parados": 15,
            "max_redobles_superpuestos": overlap}


def intr_clean(peak=0.1):
    return {"suspend": True, "frozen_ok": True, "resumed": True, "peak": peak, "beeps": 12,
            "beeps_parados": 0, "beeps_parados_spread_s": None, "inicios_parados": 0, "max_redobles_superpuestos": 0}


def pares(*intrs, c=None):
    return [pl.r1_pair(i + 1, c or ctrl(), x) for i, x in enumerate(intrs)]


class R1Spread(unittest.TestCase):
    """Hallazgo 1: dispersión 0.0 (reloj congelado) es evidencia, no ausencia de evidencia."""

    def test_spread_cero_es_atraso_superpuesto(self):
        p = pl.r1_pair(1, ctrl(), intr_repro(spread=0.0))
        self.assertTrue(p["valido"])
        self.assertTrue(p["atrasados_superpuestos"])
        self.assertEqual(pl.classify_r1(pares(*[intr_repro(spread=0.0)] * 3))[0], pl.REPRO)

    def test_spread_valido_no_nulo(self):
        self.assertTrue(pl.r1_pair(1, ctrl(), intr_repro(spread=0.02))["atrasados_superpuestos"])
        self.assertTrue(pl.r1_pair(1, ctrl(), intr_repro(spread=0.05))["atrasados_superpuestos"])  # límite incluido

    def test_spread_excesivo(self):
        for s in (0.0500001, 0.2, 1.0):
            self.assertFalse(pl.r1_pair(1, ctrl(), intr_repro(spread=s))["atrasados_superpuestos"], s)
        self.assertEqual(pl.classify_r1(pares(*[intr_repro(spread=1.0)] * 3))[0], pl.INCONC)

    def test_spread_ausente_no_cuenta_como_cero(self):
        p = pl.r1_pair(1, ctrl(), intr_repro(spread=None))
        self.assertFalse(p["atrasados_superpuestos"])
        self.assertEqual(pl.classify_r1(pares(*[intr_repro(spread=None)] * 3))[0], pl.INCONC)
        sin_clave = intr_repro()
        del sin_clave["beeps_parados_spread_s"]
        self.assertFalse(pl.r1_pair(1, ctrl(), sin_clave)["atrasados_superpuestos"])

    def test_spread_no_finito(self):
        self.assertFalse(pl.r1_pair(1, ctrl(), intr_repro(spread=float("nan")))["atrasados_superpuestos"])

    def test_summarize_reloj_congelado_da_cero(self):
        starts = [{"kind": "osc", "type": "sine", "detune": 0, "when": None, "at": 7.25, "state": "suspended"}
                  for _ in range(12)]
        starts += [{"kind": "osc", "type": "triangle", "detune": 0, "when": 7.3, "at": 7.25, "state": "suspended"}
                   for _ in range(3)]
        s = pl.r1_summarize(starts, 0.3, True, True, True)
        self.assertEqual(s["beeps_parados_spread_s"], 0.0)
        self.assertIsNotNone(s["beeps_parados_spread_s"])
        self.assertEqual((s["beeps_parados"], s["max_redobles_superpuestos"]), (12, 3))
        self.assertTrue(pl.r1_pair(1, ctrl(), s)["atrasados_superpuestos"])

    def test_summarize_sin_pitidos_parados_da_none(self):
        s = pl.r1_summarize([{"kind": "osc", "when": None, "at": 1.0, "state": "running"}], 0.1, True, True, True)
        self.assertIsNone(s["beeps_parados_spread_s"])
        self.assertEqual(s["beeps_parados"], 0)

    def test_summarize_redobles_buffer_sin_confundir_banda_sonora(self):
        starts = [{"kind": "noise", "loop": False, "duration": 1.94,
                   "when": 7.3, "at": 7.25, "state": "interrupted"} for _ in range(3)]
        starts += [{"kind": "noise", "loop": True, "duration": 72,
                    "when": 7.3, "at": 7.25, "state": "interrupted"} for _ in range(5)]
        result = pl.r1_summarize(starts, 0.3, True, True, True)
        self.assertEqual(result["max_redobles_superpuestos"], 3)
        self.assertEqual(result["inicios_parados"], 8)

    def test_summarize_conserva_precision(self):
        s = pl.r1_summarize([], 0.123456789, False, True, None)
        self.assertEqual(s["peak"], 0.123456789)


class R1Trials(unittest.TestCase):
    """Hallazgo 2: exactamente 3 intentos válidos para un veredicto concluyente."""

    def test_vacio_no_concluyente(self):
        v, motivo = pl.classify_r1([])
        self.assertEqual(v, pl.INCONC)
        self.assertIn("exactamente 3", motivo)

    def test_insuficientes_no_concluyente(self):
        self.assertEqual(pl.classify_r1(pares(intr_repro()))[0], pl.INCONC)
        self.assertEqual(pl.classify_r1(pares(intr_repro(), intr_repro()))[0], pl.INCONC)
        self.assertEqual(pl.classify_r1(pares(intr_clean(), intr_clean()))[0], pl.INCONC)

    def test_demasiados_no_concluyente(self):
        self.assertEqual(pl.classify_r1(pares(*[intr_repro()] * 4))[0], pl.INCONC)

    def test_tres_reproducidos(self):
        self.assertEqual(pl.classify_r1(pares(*[intr_repro()] * 3))[0], pl.REPRO)

    def test_tres_no_reproducidos(self):
        self.assertEqual(pl.classify_r1(pares(*[intr_clean()] * 3))[0], pl.NO_REPRO)

    def test_mixto_no_concluyente(self):
        self.assertEqual(pl.classify_r1(pares(intr_repro(), intr_repro(), intr_clean()))[0], pl.INCONC)

    def test_intento_invalido_no_concluyente(self):
        for bad in (intr_repro(frozen_ok=False), intr_repro(resumed=False), intr_repro(resumed=None)):
            v, motivo = pl.classify_r1(pares(intr_repro(), intr_repro(), bad))
            self.assertEqual(v, pl.INCONC)
            self.assertIn("inválido", motivo)
        self.assertEqual(pl.classify_r1(pares(*[intr_repro()] * 3, c=ctrl(peak=0.0005)))[0], pl.INCONC)
        self.assertEqual(pl.classify_r1(pares(*[intr_repro()] * 3, c=ctrl(beeps=8)))[0], pl.INCONC)
        self.assertEqual(pl.classify_r1(pares(*[intr_repro()] * 3, c=ctrl(peak=None)))[0], pl.INCONC)

    def test_validate_trials(self):
        for bad in (0, -1, -3, True, "3", 2.5, None):
            with self.assertRaises(pl.UsageError, msg=repr(bad)):
                pl.validate_trials(bad)
        self.assertEqual(pl.validate_trials(3), 3)
        self.assertEqual(pl.validate_trials(1), 1)  # se permite ejecutar, pero classify_r1 no concluye


class R1Threshold(unittest.TestCase):
    """Hallazgo 2: el umbral 2× se compara sin redondear."""

    def test_justo_bajo_dos_no_reproduce(self):
        # 0.4999 / 0.25 = 1.9996 → round(…, 2) daría 2.0; sin redondear no alcanza el umbral.
        p = pl.r1_pair(1, ctrl(peak=0.25), intr_repro(peak=0.4999))
        self.assertLess(p["ratio_pico"], 2.0)
        self.assertEqual(round(p["ratio_pico"], 2), 2.0)
        v = pl.classify_r1(pares(*[intr_repro(peak=0.4999)] * 3, c=ctrl(peak=0.25)))[0]
        self.assertEqual(v, pl.INCONC)

    def test_exactamente_dos_reproduce(self):
        v = pl.classify_r1(pares(*[intr_repro(peak=0.5)] * 3, c=ctrl(peak=0.25)))[0]
        self.assertEqual(v, pl.REPRO)

    def test_justo_bajo_dos_sin_atrasos_no_reproducido(self):
        v = pl.classify_r1(pares(*[intr_clean(peak=0.4999)] * 3, c=ctrl(peak=0.25)))[0]
        self.assertEqual(v, pl.NO_REPRO)

    def test_dos_sin_atrasos_no_concluyente(self):
        v = pl.classify_r1(pares(*[intr_clean(peak=0.5)] * 3, c=ctrl(peak=0.25)))[0]
        self.assertEqual(v, pl.INCONC)

    def test_redondear_solo_para_mostrar(self):
        p = pl.r1_pair(1, ctrl(peak=0.25), intr_repro(peak=0.4999))
        shown = pl.redondear(p, 2)
        self.assertEqual(shown["ratio_pico"], 2.0)
        self.assertLess(p["ratio_pico"], 2.0)  # el original no se modifica


class ExitCodes(unittest.TestCase):
    """Hallazgo 3: estados de ejecución separados del veredicto."""

    def r(self, estado, verdict=None):
        return {"probe": "X", "estado": estado, "verdict": verdict}

    def test_todas_concluyentes(self):
        rs = [self.r(pl.COMPLETADA, pl.REPRO), self.r(pl.COMPLETADA, pl.NO_REPRO)]
        self.assertEqual(pl.exit_code(rs), pl.EXIT_OK)

    def test_no_concluyente(self):
        self.assertEqual(pl.exit_code([self.r(pl.COMPLETADA, pl.REPRO), self.r(pl.COMPLETADA, pl.INCONC)]), pl.EXIT_INCONC)

    def test_fallo_aplicacion_no_es_harness(self):
        rs = [self.r(pl.COMPLETADA, pl.REPRO), self.r(pl.FALLO_APLICACION)]
        self.assertEqual(pl.exit_code(rs), pl.EXIT_APP)
        self.assertNotEqual(pl.EXIT_APP, pl.EXIT_HARNESS)

    def test_sin_clasificar_y_no_ejecutada(self):
        self.assertEqual(pl.exit_code([self.r(pl.FALLO_SIN_CLASIFICAR)]), pl.EXIT_UNCLASSIFIED)
        self.assertEqual(pl.exit_code([self.r(pl.COMPLETADA, pl.REPRO), self.r(pl.NO_EJECUTADA)]), pl.EXIT_UNCLASSIFIED)
        self.assertEqual(pl.exit_code([]), pl.EXIT_UNCLASSIFIED)

    def test_harness_prevalece(self):
        rs = [self.r(pl.FALLO_APLICACION), self.r(pl.FALLO_SIN_CLASIFICAR), self.r(pl.FALLO_HARNESS)]
        self.assertEqual(pl.exit_code(rs), pl.EXIT_HARNESS)

    def test_completada_sin_veredicto_no_es_ok(self):
        self.assertEqual(pl.exit_code([self.r(pl.COMPLETADA, None)]), pl.EXIT_INCONC)

    def test_codigos_distintos(self):
        codes = [pl.EXIT_OK, pl.EXIT_HARNESS, pl.EXIT_NOT_RUN, pl.EXIT_INCONC, pl.EXIT_APP, pl.EXIT_UNCLASSIFIED, pl.EXIT_USAGE]
        self.assertEqual(len(set(codes)), len(codes))


if __name__ == "__main__":
    unittest.main()
