// R1: con el AudioContext sin sonar (suspended / interrupted) los pitidos y redobles
// atrasados se descartan; con el contexto en marcha, tiempo y volumen no cambian.
// Prueba LÓGICA sobre un AudioContext sintético (no mide sonido real).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext, installAudioEnv } from '../helpers/audio-mock.mjs';

let audio;
let ctx;
let n = 0;
const freshMusic = async () => (await import(`../../src/lib/music.js?r1case=${++n}`)).music;
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;

before(async () => {
  installAudioEnv();
  // music.js importa './audio.js' sin query: se comparte el mismo contexto.
  audio = await import('../../src/lib/audio.js');
  globalThis.setInterval = () => 1; // schedule() no corre solo
  globalThis.clearInterval = () => {};
  await audio.unlockAudio();
  ctx = FakeAudioContext.instances[0];
});
after(() => {
  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;
});

const reset = (state, t) => {
  ctx.state = state;
  ctx.currentTime = t;
  ctx.starts = [];
};

for (const state of ['suspended', 'interrupted']) {
  test(`beep() con contexto '${state}': no se programa nada (sin pitidos atrasados)`, () => {
    reset(state, 4);
    for (let i = 0; i < 12; i++) audio.beep(880, 0.12);
    assert.equal(ctx.starts.length, 0, `pitidos encolados con el reloj parado: ${ctx.starts.length}`);
  });
}

test('beep() tras reanudar: el siguiente pitido en vivo suena con el mismo tiempo y volumen', () => {
  reset('suspended', 4);
  audio.beep(880, 0.12);
  ctx.currentTime = 64;
  ctx.state = 'running';
  const before = ctx.nodes.length;
  audio.beep(660, 0.2);
  assert.equal(ctx.starts.length, 1);
  const osc = ctx.starts[0].node;
  assert.equal(osc.frequency.value, 660);
  assert.ok(Math.abs(osc.stopAt - 64.2) < 1e-9);
  const gain = ctx.nodes.slice(before).find((nd) => nd.kind === 'gain');
  assert.deepEqual(gain.gain.calls, [
    ['set', 0.3, 64],
    ['exp', 0.001, 64.2],
  ]);
});

for (const state of ['suspended', 'interrupted']) {
  test(`roll() con contexto '${state}': no se acumulan redobles superpuestos`, async () => {
    reset('running', 1);
    const music = await freshMusic();
    music.start({ dia: 1, bpm: 124 });
    const golpes = [];
    music.snare = (t, vol, dry) => golpes.push({ t, vol, dry });
    ctx.state = state;
    music.roll();
    music.roll();
    music.roll();
    assert.equal(golpes.length, 0, `golpes programados con el reloj parado: ${golpes.length}`);
    assert.ok(!music.rolls, `redobles contados sin sonar: ${music.rolls}`);
    music.stop();
    music.flush();
  });
}

test('roll() tras reanudar: un único redoble normal (16 golpes, mismo tiempo y crescendo)', async () => {
  reset('running', 2);
  const music = await freshMusic();
  music.start({ dia: 1, bpm: 124 });
  const golpes = [];
  music.snare = (t, vol, dry) => golpes.push({ t, vol, dry });
  ctx.state = 'suspended';
  music.roll();
  ctx.state = 'running';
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
