// R3: un guardado local ordinario que falla se informa (indicador reactivo para el aviso
// existente del Parte) y solo se limpia tras un guardado correcto. Los datos buenos ya
// guardados no se sobrescriben y se mantienen las reglas de recuperación.
// Todo sintético: localStorage falso, sin datos reales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshStorage } from '../helpers/env.mjs';

const KEY = 'reto28.v1';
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
const conMision = () =>
  sano({
    completados: { 1: { fecha: '2026-11-30', duracionSeg: 1500, sensacion: 'bien' } },
    historial: [{ fecha: '2026-11-30', ciclo: 1, dia: 1, duracionSeg: 1500, sensacion: 'bien' }],
  });

const indicador = (store) => {
  assert.equal(typeof store.guardadoFallido, 'function', 'storage.js debe exponer guardadoFallido()');
  return store.guardadoFallido();
};

test('fallo ordinario de escritura: se informa, no se tocan los bytes buenos y save() no devuelve nada', async () => {
  const original = JSON.stringify(sano());
  const { ls, store } = await freshStorage({ [KEY]: original });
  const s = store.load();
  assert.equal(indicador(store), false);

  ls.failWrite = (k) => k === KEY;
  assert.equal(store.save(conMision()), undefined, 'save() no debe devolver valor (resultado de useEffect)');
  assert.equal(indicador(store), true, 'primer fallo informado');
  assert.equal(ls.dump()[KEY], original, 'bytes previos intactos');

  store.save({ ...conMision(), pesos: [{ fecha: '2026-11-30', kg: 80 }] });
  assert.equal(indicador(store), true, 'segundo fallo sigue informado');
  assert.equal(ls.dump()[KEY], original);
  assert.deepEqual(Object.keys(ls.dump()), [KEY], 'sin claves nuevas');
  assert.deepEqual(store.datosRetenidos(), { copias: [], bloqueado: false }, 'no es un aviso de datos retenidos');
  assert.deepEqual(s, store.load(), 'el estado guardado sigue siendo el anterior');
});

test('un guardado correcto posterior limpia solo el fallo ordinario y persiste los datos', async () => {
  const { ls, store } = await freshStorage({ [KEY]: JSON.stringify(sano()) });
  store.load();
  ls.failWrite = (k) => k === KEY;
  store.save(conMision());
  assert.equal(indicador(store), true);
  ls.failWrite = () => false;
  store.save(conMision());
  assert.equal(indicador(store), false);
  assert.deepEqual(JSON.parse(ls.dump()[KEY]), conMision());
});

test('reemplazo confirmado (importar) fallido también se informa y uno correcto lo limpia', async () => {
  const { ls, store } = await freshStorage({ [KEY]: JSON.stringify(sano()) });
  store.load();
  ls.failWrite = (k) => k === KEY;
  assert.equal(store.replace(conMision()), false);
  assert.equal(indicador(store), true);
  ls.failWrite = () => false;
  assert.equal(store.replace(conMision()), true);
  assert.equal(indicador(store), false);
});

test('datos de una versión futura: no se reemplazan y el aviso retenido no se limpia con un guardado', async () => {
  const futura = JSON.stringify({ version: 2, otra: 'cosa' });
  const { ls, store } = await freshStorage({ [KEY]: futura });
  store.load();
  store.save(conMision());
  assert.equal(ls.dump()[KEY], futura, 'no se reemplaza automáticamente');
  assert.equal(indicador(store), false, 'no es un fallo ordinario');
  assert.equal(store.datosRetenidos().bloqueado, true, 'sigue el aviso de datos retenidos');
});

test('lectura inicial fallida: el guardado automático no escribe y queda el aviso retenido', async () => {
  const { ls, store } = await freshStorage({ [KEY]: JSON.stringify(conMision()) });
  ls.failRead = (k) => k === KEY;
  store.load();
  ls.failRead = () => false;
  store.save(sano());
  assert.deepEqual(JSON.parse(ls.dump()[KEY]), conMision(), 'datos buenos intactos');
  assert.equal(ls.writes.length, 0);
  assert.equal(store.datosRetenidos().bloqueado, true);
});

test('dato dañado: copia antes de reemplazar con relectura; si la copia falla no se reemplaza', async () => {
  const roto = '{no json';
  const { ls, store } = await freshStorage({ [KEY]: roto });
  store.load();
  ls.failWrite = (k) => k !== KEY; // la copia de recuperación no se puede escribir
  store.save(conMision());
  assert.equal(ls.dump()[KEY], roto, 'sin copia no se reemplaza el original');
  assert.equal(store.datosRetenidos().bloqueado, true);
  ls.failWrite = () => false;
  store.save(conMision());
  assert.equal(ls.dump()[`${KEY}.recuperacion`], roto, 'original conservado byte a byte');
  assert.deepEqual(JSON.parse(ls.dump()[KEY]), conMision());
  assert.equal(indicador(store), false);
});

// La UI (JSX) no se ejecuta en Node: se verifica el cableado en el código fuente.
const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('App propaga el indicador como estado reactivo sin devolver un booleano desde useEffect', () => {
  const app = src('src/App.jsx');
  assert.match(app, /guardadoFallido/, 'App debe leer guardadoFallido()');
  assert.doesNotMatch(app, /useEffect\(\s*\(\)\s*=>\s*save\(/, 'el efecto no debe devolver el resultado de save()');
  assert.match(app, /<Progress[^>]*guardadoFallido=\{/, 'Progress recibe el indicador');
});

test('Parte muestra el aviso existente ante un fallo ordinario además de con datos retenidos', () => {
  const parte = src('src/screens/Progress.jsx');
  assert.match(parte, /function Progress\(\{[^}]*guardadoFallido[^}]*\}\)/, 'Progress acepta el indicador');
  assert.match(parte, /\{\s*\(?\s*bloqueado\s*\|\|\s*guardadoFallido\s*\)?\s*&&\s*\(\s*<p role="alert">/, 'mismo aviso para ambos casos');
});
