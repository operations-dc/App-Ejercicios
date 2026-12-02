// Almacenamiento, importación y recuperación (src/lib/storage.js) con localStorage sintético.
// Cada caso importa el módulo de nuevo: guarda estado interno (lecturaFallida).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeStorage, installStorage, freshStorageModule, fakeFile } from '../helpers/fake-storage.mjs';

const KEY = 'reto28.v1';
const REC1 = 'reto28.v1.recuperacion';
const REC2 = 'reto28.v1.recuperacion.2';

const sano = (extra = {}) => ({
  version: 1,
  perfil: { objetivo: 'forma', pesoKg: null },
  ciclo: 1,
  completados: { 1: { fecha: '2026-01-05', duracionSeg: 1100, sensacion: 'bien' } },
  historial: [{ fecha: '2026-01-05', duracionSeg: 1100, sensacion: 'bien', ciclo: 1, dia: 1 }],
  pesos: [{ fecha: '2026-01-05', kg: 75.5 }],
  ajustes: { musica: 'app', voz: true },
  ...extra,
});

async function setup(initial = {}) {
  const ls = installStorage(new FakeStorage(initial));
  const mod = await freshStorageModule();
  return { ls, mod };
}

test('estado vacío: valores por defecto y una sola escritura al guardar', async () => {
  const { ls, mod } = await setup();
  const s = mod.load();
  assert.deepEqual(s, { version: 1, perfil: { objetivo: 'forma', pesoKg: null }, ciclo: 1, completados: {}, historial: [], pesos: [], ajustes: { musica: 'app', voz: true } });
  assert.equal(ls.writes.length, 0, 'cargar no escribe');
  mod.save(s);
  mod.save(s);
  assert.deepEqual(ls.writes, [KEY], 'el segundo guardado idéntico no reescribe');
  assert.deepEqual(mod.datosRetenidos(), { copias: [], bloqueado: false });
});

test('datos antiguos válidos sin version: se cargan, conservan campos desconocidos y no se reescriben', async () => {
  const antiguo = sano({ campoFuturo: { x: 1 } });
  delete antiguo.version;
  delete antiguo.ajustes; // faltante: toma el valor por defecto
  const raw = JSON.stringify(antiguo);
  const { ls, mod } = await setup({ [KEY]: raw });
  const s = mod.load();
  assert.deepEqual(s.campoFuturo, { x: 1 });
  assert.deepEqual(s.ajustes, { musica: 'app', voz: true });
  assert.equal(s.version, 1);
  mod.save(s);
  assert.equal(ls.writes.length, 0, 'sin cambios reales no se añade nada');
  assert.equal(ls.getItem(KEY), raw, 'original intacto byte a byte');
  assert.deepEqual(mod.datosRetenidos(), { copias: [], bloqueado: false });
});

test('fechas imposibles y opcionales dañados: se descartan solo esas filas o campos', async () => {
  const d = sano({
    historial: [
      { fecha: '2026-02-30', dia: 2 },
      { fecha: '2026-01-06', dia: 2, duracionSeg: 'x', sensacion: 'genial', ciclo: 1 },
    ],
    pesos: [{ fecha: '2026-13-01', kg: 70 }, { fecha: '2026-01-07', kg: 10 }, { fecha: '2026-01-08', kg: 71 }],
    completados: { 1: { fecha: '2026-01-05' }, '01': { fecha: '2026-01-05' }, 29: { fecha: '2026-01-05' } },
  });
  const raw = JSON.stringify(d);
  const { ls, mod } = await setup({ [KEY]: raw });
  const s = mod.load();
  assert.deepEqual(s.historial, [{ fecha: '2026-01-06', dia: 2, ciclo: 1 }]);
  assert.deepEqual(s.pesos, [{ fecha: '2026-01-08', kg: 71 }]);
  assert.deepEqual(Object.keys(s.completados), ['1']);
  // Al guardar, el original dañado se conserva exacto antes de reemplazar.
  mod.save(s);
  assert.equal(ls.getItem(REC1), raw);
  assert.deepEqual(JSON.parse(ls.getItem(KEY)), s);
});

test('JSON dañado: se conserva idéntico, sin duplicar copias, y luego se reemplaza', async () => {
  const roto = '{"version":1,"completados":{"1":{"fecha":"2026-01-05"}'; // truncado
  const { ls, mod } = await setup({ [KEY]: roto });
  const s = mod.load();
  assert.deepEqual(s.completados, {});
  assert.deepEqual(mod.datosRetenidos(), { copias: [roto], bloqueado: true });
  mod.save(s);
  assert.equal(ls.getItem(REC1), roto, 'copia byte a byte');
  assert.equal(ls.getItem(KEY), JSON.stringify(s));
  assert.deepEqual(mod.datosRetenidos(), { copias: [roto], bloqueado: false });
});

test('varias copias: una copia previa distinta no se toca y la nueva va a la siguiente clave', async () => {
  const previa = 'copia-anterior-sintetica';
  const roto = 'no es json';
  const { ls, mod } = await setup({ [KEY]: roto, [REC1]: previa });
  mod.save(mod.load());
  assert.equal(ls.getItem(REC1), previa);
  assert.equal(ls.getItem(REC2), roto);
  assert.deepEqual(mod.datosRetenidos().copias, [previa, roto]);

  // Si el mismo original ya está copiado, no se duplica.
  const { ls: ls2, mod: mod2 } = await setup({ [KEY]: roto, [REC1]: roto });
  mod2.save(mod2.load());
  assert.equal(ls2.getItem(REC2), null);
  assert.equal(ls2.getItem(REC1), roto);
});

test('versión futura: el guardado automático no la toca; reemplazar la conserva antes', async () => {
  const futura = JSON.stringify({ version: 2, algo: 'nuevo' });
  const { ls, mod } = await setup({ [KEY]: futura });
  const s = mod.load();
  assert.deepEqual(s.completados, {});
  mod.save({ ...s, ciclo: 2 });
  assert.equal(ls.getItem(KEY), futura, 'save no reemplaza datos de una versión posterior');
  assert.equal(ls.writes.length, 0);
  assert.deepEqual(mod.datosRetenidos(), { copias: [futura], bloqueado: true });
  assert.equal(mod.replace(sano()), true);
  assert.equal(ls.getItem(REC1), futura);
  assert.deepEqual(JSON.parse(ls.getItem(KEY)), sano());
});

test('fallo de lectura al arrancar: no se sobrescribe aunque el almacenamiento vuelva', async () => {
  const raw = JSON.stringify(sano());
  const { ls, mod } = await setup({ [KEY]: raw });
  ls.failGet = () => true;
  const s = mod.load();
  assert.deepEqual(s.historial, [], 'arranca vacío en memoria');
  assert.deepEqual(mod.datosRetenidos(), { copias: [], bloqueado: true });
  ls.failGet = () => false;
  mod.save({ ...s, ciclo: 5 });
  assert.equal(ls.getItem(KEY), raw, 'el guardado automático no pisa lo que no pudo leer');
  assert.equal(ls.writes.length, 0);
  assert.equal(mod.datosRetenidos().bloqueado, true);
  // Reemplazo confirmado: conserva el original y desbloquea.
  assert.equal(mod.replace(sano({ ciclo: 2 })), true);
  assert.equal(ls.getItem(REC1), raw);
  assert.equal(JSON.parse(ls.getItem(KEY)).ciclo, 2);
  assert.equal(mod.datosRetenidos().bloqueado, false);
});

test('la copia no coincide al releerla: el original no se reemplaza', async () => {
  const roto = 'dañado-sintetico';
  const { ls, mod } = await setup({ [KEY]: roto });
  ls.mangleSet = (k, v) => (k === REC1 ? `${v}#corrupto` : v);
  assert.equal(mod.replace(sano()), false);
  assert.equal(ls.getItem(KEY), roto);
  const r = mod.datosRetenidos();
  assert.equal(r.bloqueado, true);
  assert.ok(r.copias.includes(roto));
});

test('sin espacio para la copia: replace devuelve false y el original queda intacto', async () => {
  const roto = '[1,2,3]';
  const { ls, mod } = await setup({ [KEY]: roto });
  ls.failSet = (k) => k.startsWith(REC1);
  assert.equal(mod.replace(sano()), false);
  assert.equal(ls.getItem(KEY), roto);
  assert.doesNotThrow(() => mod.save(sano()));
  assert.equal(ls.getItem(KEY), roto);
});

test('fallo de escritura con datos sanos: no lanza, replace informa false y lo previo sigue igual', async () => {
  const raw = JSON.stringify(sano());
  const { ls, mod } = await setup({ [KEY]: raw });
  mod.load();
  ls.failSet = () => true;
  assert.doesNotThrow(() => mod.save(sano({ ciclo: 2 })));
  assert.equal(mod.replace(sano({ ciclo: 3 })), false);
  assert.equal(ls.getItem(KEY), raw);
  // Nota R3: aquí NO se afirma qué devuelve datosRetenidos(); es el hallazgo que
  // reproduce tests/smoke/probes.py r3. Este test no fija el comportamiento actual.
});

test('importJSON: rechaza archivos inválidos sin escribir nada', async () => {
  const { ls, mod } = await setup({ [KEY]: JSON.stringify(sano()) });
  const casos = [
    ['texto', 'No contiene JSON válido.'],
    ['[]', 'No es una copia de seguridad de la app.'],
    ['null', 'No es una copia de seguridad de la app.'],
    [JSON.stringify({ ...sano(), version: 2 }), 'La versión de la copia no es compatible.'],
    [JSON.stringify({ ...sano(), version: undefined }), 'La versión de la copia no es compatible.'],
    [JSON.stringify({ ...sano(), completados: undefined }), 'Datos no válidos en: completados.'],
    [JSON.stringify(sano({ historial: [{ fecha: '2026-02-30', dia: 1 }] })), /historial\[0\]/],
    [JSON.stringify(sano({ completados: { 29: { fecha: '2026-01-01' } } })), /completados\.29/],
    [JSON.stringify(sano({ ciclo: 0 })), /ciclo/],
    [JSON.stringify(sano({ pesos: [{ fecha: '2026-01-01', kg: 10 }] })), /pesos\[0\]/],
    [JSON.stringify(sano({ ajustes: { musica: 'spotify', voz: true } })), /ajustes\.musica/],
    [JSON.stringify(sano({ ajustes: { musica: 'app', voz: 'si' } })), /ajustes\.voz/],
    [JSON.stringify(sano({ perfil: { objetivo: 'toString', pesoKg: null } })), /perfil\.objetivo/],
  ];
  for (const [texto, msg] of casos) {
    await assert.rejects(mod.importJSON(fakeFile(texto)), (e) => (msg instanceof RegExp ? msg.test(e.message) : e.message === msg), texto.slice(0, 60));
  }
  assert.equal(ls.writes.length, 0, 'importar nunca escribe por sí solo');
});

test('importJSON: una copia válida exportada vuelve idéntica, con campos desconocidos', async () => {
  const { ls, mod } = await setup();
  const original = sano({ notas: 'campo desconocido' });
  const exportado = JSON.stringify(original, null, 2); // mismo formato que exportJSON
  const leido = await mod.importJSON(fakeFile(exportado));
  assert.deepEqual(leido, original);
  assert.equal(ls.writes.length, 0);
  assert.equal(mod.replace(leido), true);
  assert.deepEqual(JSON.parse(ls.getItem(KEY)), original);
});

// racha(): Date sustituido por una subclase con "ahora" fijo en hora local (independiente de TZ).
function withNow(y, m, d, h, fn) {
  const Real = Date;
  const fixed = new Real(y, m - 1, d, h, 0, 0).getTime();
  globalThis.Date = class extends Real {
    constructor(...a) {
      if (a.length) super(...a);
      else super(fixed);
    }
    static now() {
      return fixed;
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = Real;
  }
}

test('racha y today al cambiar de día, mes y año (hora local)', async () => {
  const { mod } = await setup();
  const h = (...fechas) => fechas.map((fecha) => ({ fecha, dia: 1 }));
  withNow(2026, 1, 1, 12, () => {
    assert.equal(mod.today(), '2026-01-01');
    assert.equal(mod.racha(h('2025-12-30', '2025-12-31', '2026-01-01')), 3, 'cruce de año');
    assert.equal(mod.racha(h('2025-12-30', '2025-12-31')), 2, 'termina ayer: cuenta');
    assert.equal(mod.racha(h('2025-12-30')), 0, 'hueco de un día: rompe');
  });
  withNow(2026, 3, 1, 0, () => {
    assert.equal(mod.today(), '2026-03-01');
    assert.equal(mod.racha(h('2026-02-27', '2026-02-28', '2026-03-01')), 3, 'cruce de mes (febrero no bisiesto)');
  });
  withNow(2028, 3, 1, 23, () => {
    assert.equal(mod.racha(h('2028-02-28', '2028-02-29', '2028-03-01')), 3, 'año bisiesto');
  });
  withNow(2026, 6, 10, 12, () => {
    assert.equal(mod.racha([]), 0);
    assert.equal(mod.racha(h('2026-06-10', '2026-06-10', '2026-06-09')), 2, 'duplicados del mismo día cuentan una vez');
  });
});
