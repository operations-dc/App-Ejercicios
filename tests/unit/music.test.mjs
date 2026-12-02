// Secuenciador (src/lib/music.js) sobre un AudioContext sintético.
// music.js importa '../lib/audio.js' sin query: se comparte UN contexto en este archivo;
// cada caso usa una instancia nueva de Music (importación con query) y estado explícito.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext, installAudioEnv } from '../helpers/audio-mock.mjs';

let audio;
let ctx;
let n = 0;
const freshMusic = async () => (await import(`../../src/lib/music.js?case=${++n}`)).music;
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
let intervals = [];

before(async () => {
  installAudioEnv();
  audio = await import('../../src/lib/audio.js');
  // Intervalos manuales: schedule() se invoca a mano, sin tiempo real.
  globalThis.setInterval = (fn, ms) => (intervals.push({ fn, ms, cleared: false }), intervals.length);
  globalThis.clearInterval = (id) => {
    if (intervals[id - 1]) intervals[id - 1].cleared = true;
  };
});
after(() => {
  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;
});

const reset = (state, t = 0) => {
  intervals = [];
  ctx.state = state;
  ctx.currentTime = t;
  ctx.starts = [];
};

test('sin contexto de audio, start() no hace nada', async () => {
  const music = await freshMusic();
  music.start({ dia: 1 });
  assert.deepEqual(music.stats(), { playing: false, interval: false, pendingTimeouts: 0 });
  await audio.unlockAudio();
  ctx = FakeAudioContext.instances[0];
  assert.ok(ctx);
});

test('start/stop/flush: un solo intervalo, fundido diferido y desconexión verificable', async () => {
  reset('running', 1);
  const music = await freshMusic();
  music.start({ dia: 1, bpm: 124 });
  music.start({ dia: 1, bpm: 124 }); // repetido: sin segundo intervalo
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].ms, 25);
  assert.deepEqual(music.stats(), { playing: true, interval: true, pendingTimeouts: 0 });
  assert.ok(Math.abs(music.stepDur - 60 / 124 / 4) < 1e-12);
  assert.deepEqual(music.master.gain.calls[0], ['target', 0.55, 1, 0.4]);
  const { master, comp } = music;
  music.stop();
  assert.equal(intervals[0].cleared, true);
  assert.deepEqual(music.stats(), { playing: false, interval: false, pendingTimeouts: 1 });
  music.stop(); // idempotente
  assert.equal(music.stats().pendingTimeouts, 1);
  music.flush();
  assert.equal(music.stats().pendingTimeouts, 0);
  assert.ok(master.disconnected >= 1 && comp.disconnected >= 1);
  music.flush();
});

test('contexto cerrado: start() no arranca', async () => {
  reset('closed');
  const music = await freshMusic();
  music.start({ dia: 1 });
  assert.equal(music.stats().playing, false);
});

test('reloj congelado y salto al presente: no se recuperan pasos atrasados y se conserva el compás', async () => {
  reset('suspended', 5);
  const music = await freshMusic();
  const rec = [];
  const orig = music.playStep;
  music.playStep = function (step, t) {
    rec.push([step, t]);
    return orig.call(this, step, t);
  };
  music.start({ dia: 1, bpm: 124 });
  assert.equal(music.stats().playing, true, 'con el contexto suspendido sí arranca');
  for (let i = 0; i < 20; i++) music.schedule();
  const congelados = rec.length;
  assert.ok(congelados <= 2, `con el reloj parado solo se programa la ventana inicial (${congelados})`);

  ctx.currentTime = 65; // 60 s después (reanudación)
  music.schedule();
  const nuevos = rec.slice(congelados);
  assert.ok(nuevos.length >= 1 && nuevos.length <= 3, `pasos tras el salto: ${nuevos.length}`);
  for (const [, t] of nuevos) assert.ok(t >= 65 - 0.05, `ningún paso atrasado (t=${t})`);
  const t0 = rec[0][1];
  for (const [step, t] of rec) assert.equal(Math.round((t - t0) / music.stepDur) % 64, step, 'paso alineado con la rejilla');
  music.stop();
  music.flush();
});

test('roll(): nada si no suena; si suena, 16 golpes de caja en crescendo a semicorcheas', async () => {
  reset('running', 2);
  const music = await freshMusic();
  music.roll();
  assert.equal(music.rolls, undefined);
  music.start({ dia: 1, bpm: 124 });
  const golpes = [];
  music.snare = (t, vol, dry) => golpes.push({ t, vol, dry });
  music.roll();
  assert.equal(music.rolls, 1);
  assert.equal(golpes.length, 16);
  const t0 = Math.max(2 + 0.02, music.next);
  golpes.forEach((g, i) => {
    assert.ok(Math.abs(g.t - (t0 + i * music.stepDur)) < 1e-9, `golpe ${i}`);
    assert.ok(Math.abs(g.vol - (0.05 + (0.2 * i) / 15)) < 1e-9, `volumen ${i}`);
    assert.equal(g.dry, false);
  });
  music.stop();
  music.flush();
});

test('duck(): baja al 30 % mientras habla la voz y vuelve; sin música no hace nada', async () => {
  reset('running', 3);
  const music = await freshMusic();
  music.duck(true); // sin música
  music.start({ dia: 1 });
  const calls = music.master.gain.calls;
  music.duck(true);
  const [k1, v1, t1, tau1] = calls.at(-1);
  assert.deepEqual([k1, t1, tau1], ['target', 3, 0.05]);
  assert.ok(Math.abs(v1 - 0.55 * 0.3) < 1e-12);
  music.duck(false);
  assert.deepEqual(calls.at(-1), ['target', 0.55, 3, 0.3]);
  music.stop();
  music.flush();
});

test('preset por día (ciclo de 4) y tempo suave 112 / normal 124', async () => {
  reset('running', 0);
  const nombres = [];
  for (const dia of [1, 2, 5, 4]) {
    const music = await freshMusic();
    music.start({ dia, bpm: dia === 4 ? 112 : 124 });
    nombres.push(music.preset.name);
    if (dia === 4) assert.ok(Math.abs(music.stepDur - 60 / 112 / 4) < 1e-12);
    music.stop();
    music.flush();
  }
  assert.deepEqual(nombres, ['La menor', 'Mi menor', 'La menor', 'Fa# menor']);
});
