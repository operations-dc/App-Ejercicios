// R2: el parte de una misión terminada pero aún no guardada queda en `reto28.v1` como campo
// opcional `parte` (sin versión, clave ni migración nuevas) ANTES de mostrar «Misión cumplida».
// Al reabrir se recupera; «Guardar parte» añade exactamente una entrada con la fecha de fin y
// borra `parte` en la MISMA escritura. Un `parte` dañado o desfasado (la base cambió con una
// versión anterior) no se restaura y el original se conserva con la política de recuperación.
// Todo sintético: localStorage falso, sin datos reales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fresh, freshStorage, atLocalTime } from '../helpers/env.mjs';

const KEY = 'reto28.v1';
const REC = `${KEY}.recuperacion`;
const sano = (extra = {}) => ({
  version: 1,
  perfil: { objetivo: 'forma', pesoKg: null },
  ciclo: 1,
  completados: {},
  historial: [],
  pesos: [],
  ajustes: { musica: 'app', voz: true },
  ...extra,
});
const conMision1 = (extra = {}) =>
  sano({
    completados: { 1: { fecha: '2026-11-30', duracionSeg: 1500, sensacion: 'bien' } },
    historial: [{ fecha: '2026-11-30', ciclo: 1, dia: 1, duracionSeg: 1500, sensacion: 'bien' }],
    ...extra,
  });
// Parte pendiente coherente con conMision1(): misión 2, testigo = 1 entrada y completados {1}.
const parte2 = (extra = {}) => ({ dia: 2, ciclo: 1, fecha: '2026-12-02', duracionSeg: 1620, testigo: { historial: 1, completados: [1] }, ...extra });

const pr = () => fresh('src/lib/pending-report.js');

// ---------------------------------------------------------------- helper puro

test('crearParte registra misión, ciclo, fecha de fin, duración finita y testigo mínimo', async () => {
  const { crearParte } = await pr();
  const s = conMision1();
  const p = crearParte(s, { dia: 2, ciclo: 1, titulo: 'x' }, 1620, '2026-12-02');
  assert.deepEqual(p, parte2());
  assert.equal(crearParte(s, { dia: 2, ciclo: 1 }, NaN, '2026-12-02').duracionSeg, 0, 'duración no finita → 0');
  assert.equal(crearParte(s, { dia: 2, ciclo: 1 }, -30, '2026-12-02').duracionSeg, -30, 'reloj cambiado: se acepta como hoy (finita)');
});

test('validarParte: válido solo si forma, misión desbloqueable y testigo coinciden con el estado', async () => {
  const { validarParte } = await pr();
  const s = conMision1();
  assert.equal(validarParte(parte2(), s), true);
  assert.equal(validarParte(parte2({ duracionSeg: -5 }), s), true, 'duración negativa finita (reloj) se tolera');
  const malos = [
    null, [], 'x', parte2({ dia: 0 }), parte2({ dia: 29 }), parte2({ dia: '2' }), parte2({ ciclo: 2 }),
    parte2({ fecha: '2026-02-30' }), parte2({ duracionSeg: Infinity }), parte2({ duracionSeg: '1' }),
    parte2({ testigo: null }), parte2({ testigo: { historial: 2, completados: [1] } }),
    parte2({ testigo: { historial: 1, completados: [] } }), parte2({ testigo: { historial: 1, completados: [1, 2] } }),
    parte2({ dia: 3 }), // la 3 no está desbloqueada con {1}
  ];
  for (const p of malos) assert.equal(validarParte(p, s), false, JSON.stringify(p));
  assert.equal(validarParte(parte2(), conMision1({ ciclo: 2 })), false, 'campaña con otro ciclo');
});

test('completarParte: una entrada con la fecha de fin, desbloquea, conserva la primera finalización y quita parte', async () => {
  const { completarParte } = await pr();
  const s = conMision1({ parte: parte2(), extra: { a: 1 } });
  const next = atLocalTime([2026, 11, 3, 0, 5], () => completarParte(s, 'duro')); // guardado tras medianoche
  assert.equal('parte' in next, false);
  assert.deepEqual(next.extra, { a: 1 }, 'campos desconocidos intactos');
  assert.equal(next.historial.length, 2);
  assert.deepEqual(next.historial[1], { fecha: '2026-12-02', duracionSeg: 1620, sensacion: 'duro', ciclo: 1, dia: 2 });
  assert.deepEqual(next.completados[2], { fecha: '2026-12-02', duracionSeg: 1620, sensacion: 'duro' });
  assert.deepEqual(s.historial.length, 1, 'sin mutar el estado de entrada');
  // Repetir una misión ya cumplida: nueva entrada, primera finalización conservada.
  const rep = completarParte(conMision1({ parte: { dia: 1, ciclo: 1, fecha: '2026-12-02', duracionSeg: 60, testigo: { historial: 1, completados: [1] } } }), null);
  assert.equal(rep.historial.length, 2);
  assert.deepEqual(rep.completados[1], conMision1().completados[1]);
  assert.equal(rep.historial[1].sensacion, null);
  assert.equal(completarParte(conMision1(), 'bien'), null, 'sin parte no hay nada que guardar');
  assert.equal(completarParte(conMision1({ parte: parte2({ dia: 9 }) }), 'bien'), null, 'parte inválido no se guarda');
  assert.equal(completarParte(s, 'raro').historial[1].sensacion, null, 'sensación desconocida → sin elegir');
});

// ---------------------------------------------------------------- almacenamiento

test('parte válido: se recupera al cargar y releer no reescribe ni duplica', async () => {
  const raw = JSON.stringify(conMision1({ parte: parte2(), otro: 'x' }));
  const { ls, store } = await freshStorage({ [KEY]: raw });
  for (let i = 0; i < 3; i++) {
    const s = store.load();
    assert.deepEqual(s.parte, parte2());
    assert.equal(s.historial.length, 1);
    store.save(s);
  }
  assert.equal(ls.dump()[KEY], raw, 'bytes intactos');
  assert.equal(ls.writes.length, 0, 'sin escrituras');
  assert.deepEqual(store.datosRetenidos(), { copias: [], bloqueado: false });
});

test('datos antiguos sanos sin parte: no aparece el campo y no se reescriben', async () => {
  const raw = JSON.stringify(conMision1());
  const { ls, store } = await freshStorage({ [KEY]: raw });
  const s = store.load();
  assert.equal('parte' in s, false);
  store.save(s);
  assert.equal(ls.writes.length, 0);
});

test('parte dañado o desfasado: no se restaura, el original se copia byte a byte antes de reemplazar', async () => {
  const casos = {
    danado: conMision1({ parte: { dia: 'dos' } }),
    // Una versión anterior guardó otra misión: el historial creció y el parte ya no vale.
    otraMision: sano({
      completados: { 1: { fecha: '2026-11-30' }, 2: { fecha: '2026-12-02' } },
      historial: [{ fecha: '2026-11-30', dia: 1 }, { fecha: '2026-12-02', dia: 2, ciclo: 1 }],
      parte: parte2(),
    }),
    // Una versión anterior reinició la campaña (mismo historial, completados distintos).
    reinicio: conMision1({ completados: {}, parte: parte2() }),
    nivelNuevo: conMision1({ ciclo: 2, completados: {}, parte: parte2() }),
  };
  for (const [nombre, datos] of Object.entries(casos)) {
    const raw = JSON.stringify(datos);
    const { ls, store } = await freshStorage({ [KEY]: raw });
    const s = store.load();
    assert.equal('parte' in s, false, `${nombre}: no se restaura`);
    assert.equal(store.datosRetenidos().bloqueado, true, `${nombre}: se informa como dato no usable`);
    store.save(s);
    assert.equal(ls.dump()[REC], raw, `${nombre}: original conservado`);
    const guardado = JSON.parse(ls.dump()[KEY]);
    assert.equal('parte' in guardado, false);
    assert.deepEqual(guardado.historial, s.historial, `${nombre}: historial sin duplicados`);
  }
});

test('parte desfasado con la copia de recuperación imposible: no se reemplaza nada', async () => {
  const raw = JSON.stringify(conMision1({ completados: {}, parte: parte2() }));
  const { ls, store } = await freshStorage({ [KEY]: raw });
  const s = store.load();
  ls.failWrite = (k) => k !== KEY;
  store.save(s);
  assert.equal(store.saveNow(s), false);
  assert.equal(ls.dump()[KEY], raw);
});

test('saveNow guarda el parte de inmediato y devuelve el resultado; save() sigue sin devolver nada', async () => {
  const { ls, store } = await freshStorage({ [KEY]: JSON.stringify(conMision1()) });
  const s = store.load();
  const conParte = { ...s, parte: parte2() };
  assert.equal(store.saveNow(conParte), true);
  assert.deepEqual(JSON.parse(ls.dump()[KEY]).parte, parte2());
  assert.equal(store.save(conParte), undefined);
  assert.equal(ls.writes.length, 1, 'el guardado automático posterior no reescribe');
});

test('saveNow respeta las protecciones: versión futura y lectura inicial fallida no se reemplazan', async () => {
  const futura = JSON.stringify({ version: 2 });
  let { ls, store } = await freshStorage({ [KEY]: futura });
  assert.equal(store.saveNow({ ...store.load(), parte: parte2() }), false);
  assert.equal(ls.dump()[KEY], futura);

  const bueno = JSON.stringify(conMision1());
  ({ ls, store } = await freshStorage({ [KEY]: bueno }));
  ls.failRead = (k) => k === KEY;
  const s = store.load();
  ls.failRead = () => false;
  assert.equal(store.saveNow({ ...s, parte: parte2() }), false);
  assert.equal(ls.dump()[KEY], bueno);
  assert.equal(ls.writes.length, 0);
});

test('guardado final: append + desbloqueo + borrado del parte en UNA escritura; repetir no duplica', async () => {
  const { completarParte } = await pr();
  const { ls, store } = await freshStorage({ [KEY]: JSON.stringify(conMision1({ parte: parte2() })) });
  const s = store.load();
  const next = completarParte(s, 'bien');
  assert.equal(store.saveNow(next), true);
  assert.deepEqual(ls.writes, [KEY], 'una sola escritura primaria');
  const guardado = JSON.parse(ls.dump()[KEY]);
  assert.equal(guardado.historial.length, 2);
  assert.equal('parte' in guardado, false);
  assert.ok(guardado.completados[2]);
  // Recargas posteriores: sin parte, nada que volver a añadir.
  const otra = store.load();
  assert.equal(completarParte(otra, 'bien'), null);
  assert.equal(otra.historial.length, 2);
});

test('guardado final fallido: el parte persistido y los bytes siguen intactos; reintentar funciona', async () => {
  const { completarParte } = await pr();
  const raw = JSON.stringify(conMision1({ parte: parte2() }));
  const { ls, store } = await freshStorage({ [KEY]: raw });
  const s = store.load();
  ls.failWrite = (k) => k === KEY;
  assert.equal(store.saveNow(completarParte(s, 'bien')), false);
  assert.equal(store.guardadoFallido(), true);
  assert.equal(ls.dump()[KEY], raw, 'parte pendiente persistido intacto');
  ls.failWrite = () => false;
  assert.equal(store.saveNow(completarParte(s, 'bien')), true);
  assert.equal(store.guardadoFallido(), false);
  assert.equal(JSON.parse(ls.dump()[KEY]).historial.length, 2);
});

test('fallo único del guardado inicial: el reintento guarda el parte; luego falla el final y se recupera', async () => {
  const { completarParte } = await pr();
  const { ls, store } = await freshStorage({ [KEY]: JSON.stringify(conMision1()) });
  const next = { ...store.load(), parte: parte2() };
  let fallos = 1;
  ls.failWrite = (k) => k === KEY && fallos-- > 0; // falla solo la primera escritura
  assert.equal(store.saveNow(next), false, 'guardado inicial del parte falla');
  assert.equal(store.saveNow(next), true, 'reintento automático (mismo estado) guarda');
  const persistido = ls.dump()[KEY];
  assert.deepEqual(JSON.parse(persistido).parte, parte2(), 'parte pendiente persistido');
  assert.equal(JSON.parse(persistido).historial.length, 1, 'sin entrada ni desbloqueo');
  ls.failWrite = (k) => k === KEY;
  assert.equal(store.saveNow(completarParte(next, 'bien')), false, 'guardado final falla');
  assert.equal(ls.dump()[KEY], persistido, 'el parte sigue guardado tal cual');
  ls.failWrite = () => false;
  assert.equal(store.saveNow(completarParte(next, 'bien')), true);
  const fin = JSON.parse(ls.dump()[KEY]);
  assert.equal(fin.historial.length, 2, 'exactamente una entrada');
  assert.equal(fin.historial[1].fecha, '2026-12-02', 'fecha de fin original');
  assert.equal('parte' in fin, false);
});

test('App reconcilia el aviso con el booleano real del reintento del parte', () => {
  const app = readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  assert.match(
    app,
    /if \(state\.parte && !parteDurable\.current\) \{\s*if \(saveNow\(state\)\) \{\s*parteDurable\.current = true;\s*setAvisoParte\(\(a\) => \(a === 'no-durable' \? null : a\)\);/,
    'reintento con saveNow: éxito → duradero y retira solo el aviso no-durable',
  );
  assert.match(app, /\} else \{\s*save\(state\);\s*\}/, 'el resto sigue con save(state)');
  assert.match(app, /setAvisoParte\(parteDurable\.current \? 'reintentar' : 'no-durable'\)/);
});

test('versión anterior → nueva → anterior → nueva: parte sin cambios se recupera; uno ya guardado no vuelve', async () => {
  const { completarParte } = await pr();
  const conParte = JSON.stringify(conMision1({ parte: parte2() }));
  // La versión anterior conserva campos desconocidos tal cual (p. ej. al registrar un peso).
  const anteriorConPeso = JSON.stringify({ ...JSON.parse(conParte), pesos: [{ fecha: '2026-12-02', kg: 80 }] });
  let { store } = await freshStorage({ [KEY]: anteriorConPeso });
  assert.deepEqual(store.load().parte, parte2(), 'peso añadido por la versión anterior no invalida el parte');

  ({ store } = await freshStorage({ [KEY]: conParte }));
  const s = store.load();
  assert.equal(store.saveNow(completarParte(s, 'bien')), true);
  const guardado = localStorage.getItem(KEY);
  ({ store } = await freshStorage({ [KEY]: guardado })); // la versión anterior no lo toca; vuelve la nueva
  const tras = store.load();
  assert.equal('parte' in tras, false);
  assert.equal(tras.historial.length, 2);
});

test('importar descarta el parte antes de validar y conserva campos ajenos; el rechazo estricto sigue', async () => {
  const { store } = await freshStorage({});
  const file = (o) => ({ text: async () => JSON.stringify(o) });
  const datos = await store.importJSON(file(conMision1({ parte: parte2(), otro: { x: 1 } })));
  assert.equal('parte' in datos, false);
  assert.deepEqual(datos.otro, { x: 1 });
  const viejo = await store.importJSON(file(conMision1({ parte: { roto: true } })));
  assert.equal('parte' in viejo, false, 'parte dañado de una copia no provoca rechazo ni se abre');
  await assert.rejects(store.importJSON(file({ ...conMision1(), parte: parte2(), pesos: [{ fecha: 'x', kg: 1 }] })), /pesos/);
});

// ---------------------------------------------------------------- cableado UI (texto fuente)

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('App guarda el parte de forma síncrona al terminar y lo reconstruye desde el estado validado', () => {
  const app = src('src/App.jsx');
  assert.match(app, /onFinish=\{\(duracionSeg\)\s*=>\s*terminarSesion\(/, 'onFinish delega en terminarSesion');
  assert.match(
    app,
    /const terminarSesion = [\s\S]*?const ok = saveNow\(next\);[\s\S]*?setState\(next\);[\s\S]*?\n {2}\};/,
    'terminarSesion escribe con saveNow de forma síncrona antes de actualizar el estado que muestra el parte',
  );
  assert.match(
    app,
    /const guardarSesion = [\s\S]*?completarParte\(stateRef\.current[\s\S]*?const ok = saveNow\(next\);[\s\S]*?if \(!ok\) \{[\s\S]*?return;[\s\S]*?setState\(next\);/,
    'guardado final: una escritura y solo cierra si quedó guardado',
  );
  assert.match(app, /workoutFor\(\s*parte\.dia\s*,\s*parte\.ciclo\s*\)/, 'workoutFor desde el parte');
  assert.match(app, /completarParte\(/);
  assert.doesNotMatch(app, /setFin\(/, 'el parte ya no vive solo en memoria');
  assert.doesNotMatch(app, /setState\(\s*\(s\)\s*=>[^;]*historial:\s*\[\.\.\.s\.historial/, 'sin append dentro de un updater');
});

test('Done muestra la fecha de fin del parte y un aviso accesible si no se pudo guardar', () => {
  const done = src('src/screens/Done.jsx');
  assert.doesNotMatch(done, /today\(\)/, 'la fecha no se recalcula al mostrar');
  assert.match(done, /role="alert"/);
  assert.match(done, /data-aviso="parte"/);
});
