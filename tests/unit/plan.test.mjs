// Plan y carga de los ciclos 1 y 2 (y 3 = 2) contra valores escritos a mano.
// Ejecutar: node --test tests/unit/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workoutFor, semanaLabel } from '../../src/data/plan.js';
import { buildSteps, totalSecs } from '../../src/lib/session.js';
import { EXERCISES } from '../../src/data/exercises.js';

const FX = JSON.parse(readFileSync(new URL('../fixtures/plan-v1.json', import.meta.url), 'utf8'));
const DIAS = Array.from({ length: 28 }, (_, i) => i + 1);
const clase = (tipo) => (tipo === 'core' || tipo === 'movilidad' ? tipo : 'regular');
const claveTabla = (dia, ciclo) => (ciclo >= 2 ? 'c2' : `c1s${Math.ceil(dia / 7)}`);
const compacto = (s) => (s.kind === 'prep' ? [s.kind, s.secs, s.exId, s.fase] : [s.kind, s.secs, s.exId, s.fase, s.ronda]);

// Expansión independiente (no usa session.js) de los ejercicios de trabajo esperados.
function trabajosEsperados(dia, ciclo) {
  const tipo = FX.semana[(dia - 1) % 7];
  const c = ciclo >= 2 ? FX.cargaCiclo2 : FX.cargaCiclo1[Math.ceil(dia / 7) - 1];
  const lista = FX.tipos[tipo][c.nivel === 'medio' ? 'medio' : 'basico'];
  if (tipo === 'movilidad') {
    const t = c.nivel === 'medio' ? 50 : 40;
    return [...lista.map((id) => [id, t]), ['cuadriceps', 40], ['pecho', 40]];
  }
  const circuito = [];
  for (let r = 0; r < c.rondas; r++) for (const id of lista) circuito.push([id, c.trabajo]);
  const calma = tipo === 'core' ? 45 : 30;
  return [...FX.calentamiento.map((id) => [id, 30]), ...circuito, ...FX.vueltaCalma.map((id) => [id, calma])];
}

test('día 1 y día 4 del ciclo 1: secuencia exacta paso a paso', () => {
  assert.deepEqual(buildSteps(workoutFor(1, 1)).map(compacto), FX.dia1Ciclo1);
  assert.deepEqual(buildSteps(workoutFor(4, 1)).map(compacto), FX.dia4Ciclo1);
  assert.equal(totalSecs(buildSteps(workoutFor(1, 1))), 1044);
  assert.equal(totalSecs(buildSteps(workoutFor(4, 1))), 586);
});

for (const ciclo of [1, 2]) {
  test(`ciclo ${ciclo}: los 28 días cumplen la tabla de pasos, segundos y minutos`, () => {
    for (const dia of DIAS) {
      const w = workoutFor(dia, ciclo);
      const steps = buildSteps(w);
      const [pasos, segs, min] = FX.tabla[claveTabla(dia, ciclo)][clase(w.tipo)];
      const id = `día ${dia} ciclo ${ciclo} (${w.tipo})`;
      assert.equal(w.tipo, FX.semana[(dia - 1) % 7], id);
      assert.equal(w.semana, Math.ceil(dia / 7), id);
      assert.equal(steps.length, pasos, `${id}: pasos`);
      assert.equal(totalSecs(steps), segs, `${id}: segundos`);
      assert.equal(w.minutos, min, `${id}: minutos`);
    }
  });

  test(`ciclo ${ciclo}: orden de ejercicios y cargas por día (expansión independiente)`, () => {
    for (const dia of DIAS) {
      const steps = buildSteps(workoutFor(dia, ciclo));
      const trabajos = steps.filter((s) => s.kind === 'work').map((s) => [s.exId, s.secs]);
      assert.deepEqual(trabajos, trabajosEsperados(dia, ciclo), `día ${dia} ciclo ${ciclo}`);
    }
  });

  test(`ciclo ${ciclo}: invariantes estructurales de cada secuencia`, () => {
    for (const dia of DIAS) {
      const w = workoutFor(dia, ciclo);
      const steps = buildSteps(w);
      const id = `día ${dia} ciclo ${ciclo}`;
      assert.equal(steps[0].kind, 'prep', id);
      assert.equal(steps[0].secs, 8, id);
      assert.equal(steps[0].exId, w.fases[0].ejercicios[0], id);
      assert.equal(steps.at(-1).kind, 'work', `${id}: termina en trabajo`);
      assert.equal(steps.filter((s) => s.kind === 'prep').length, 1, id);
      steps.forEach((s, i) => {
        assert.ok(EXERCISES[s.exId], `${id}: ejercicio ${s.exId}`);
        assert.ok(Number.isInteger(s.secs) && s.secs > 0, `${id}: segundos del paso ${i}`);
        if (s.kind === 'rest') {
          // Todo descanso anuncia el ejercicio que viene a continuación.
          assert.equal(steps[i + 1]?.kind, 'work', `${id}: tras el descanso ${i} va trabajo`);
          assert.equal(steps[i + 1].exId, s.exId, `${id}: descanso ${i} anuncia el siguiente`);
        }
        if (s.kind === 'work' && i > 0) {
          const prev = steps[i - 1];
          // Cambio de fase: siempre hay transición de 8 s.
          if (prev.kind === 'work' && prev.fase !== s.fase) assert.fail(`${id}: falta transición antes del paso ${i}`);
        }
      });
      const transiciones = steps.filter((s, i) => s.kind === 'rest' && s.secs === 8 && steps[i - 1]?.fase !== s.fase);
      assert.equal(transiciones.length, w.fases.length - 1, `${id}: transiciones entre fases`);
    }
  });
}

test('carga semanal del ciclo 1 y constante desde el ciclo 2 (tabla del README)', () => {
  for (const c of FX.cargaCiclo1) {
    const circ = workoutFor((c.semana - 1) * 7 + 1, 1).fases.find((f) => f.nombre === 'Circuito');
    assert.deepEqual([circ.trabajo, circ.descanso, circ.rondas], [c.trabajo, c.descanso, c.rondas], `semana ${c.semana}`);
    assert.equal(workoutFor((c.semana - 1) * 7 + 1, 1).nivel, c.nivel);
  }
  for (const sem of [1, 2, 3, 4]) {
    const circ = workoutFor((sem - 1) * 7 + 1, 2).fases.find((f) => f.nombre === 'Circuito');
    assert.deepEqual([circ.trabajo, circ.descanso, circ.rondas], [45, 15, 3]);
  }
  assert.equal(semanaLabel(1, 1), 'Semana 1 · Básico');
  assert.equal(semanaLabel(3, 1), 'Semana 3 · Medio');
  assert.equal(semanaLabel(1, 2), 'Semana 1 · Medio');
});

test('ciclo 3 coincide con el 2 salvo el número de ciclo', () => {
  for (const dia of DIAS) {
    const a = workoutFor(dia, 2);
    const b = workoutFor(dia, 3);
    assert.equal(b.ciclo, 3);
    assert.deepEqual({ ...b, ciclo: 2 }, a, `día ${dia}`);
    assert.deepEqual(buildSteps(b), buildSteps(a), `día ${dia}`);
  }
});

// Solo cubre la independencia de los objetos de fase (campo escalar `rondas`). Los arrays de
// ejercicios de las tablas se comparten entre llamadas (src/data/plan.js:71-83); aislarlos sería un
// requisito de producto aparte, no algo que este test afirme.
test('workoutFor es determinista y cada llamada devuelve objetos de fase independientes', () => {
  const a = workoutFor(1, 1);
  const pasos = buildSteps(a).length;
  a.fases[1].rondas = 99; // mutar una fase de una llamada no debe afectar a la siguiente
  assert.equal(buildSteps(workoutFor(1, 1)).length, pasos);
});
