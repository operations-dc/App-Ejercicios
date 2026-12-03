// R1: con el AudioContext sin sonar (suspended / interrupted) los pitidos y redobles
// atrasados se descartan; el redoble real usa ahora un buffer corto cancelable.
// Prueba LÓGICA sobre un AudioContext sintético (no mide sonido real).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext, installAudioEnv } from '../helpers/audio-mock.mjs';
import { Music } from '../../src/lib/music.js';

let audio;
let ctx;
const freshMusic = () => {
  const music = new Music({ context: () => ctx, fetcher: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }) });
  music.setStep({ session: {}, steps: [{ kind: 'prep' }], index: 0, level: 'warm' });
  return music;
};

before(async () => {
  installAudioEnv();
  audio = await import('../../src/lib/audio.js');
  await audio.unlockAudio();
  ctx = FakeAudioContext.instances[0];
  ctx.sampleRate = 48000;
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
    music.start({ bpm: 124 });
    ctx.state = state;
    const starts = ctx.starts.length;
    music.roll();
    music.roll();
    music.roll();
    assert.equal(ctx.starts.length, starts, 'ni buffers ni osciladores con el reloj parado');
    assert.ok(!music.rolls, `redobles contados sin sonar: ${music.rolls}`);
    music.stop();
    music.flush();
  });
}

test('roll() tras reanudar: un buffer de 16 golpes acotado y sin redobles pendientes', async () => {
  reset('running', 2);
  const music = await freshMusic();
  music.start({ bpm: 124 });
  ctx.state = 'suspended';
  music.roll();
  ctx.state = 'running';
  music.roll();
  assert.equal(music.rolls, 1);
  assert.equal(music.stats().cues, 1);
  const source = [...music.cues][0].source;
  const start = ctx.starts.find((s) => s.node === source);
  assert.equal(start.when, 2.02);
  const data = source.buffer.getChannelData(0);
  assert.ok(source.buffer.duration < 2);
  let firstPeak = 0;
  let lastPeak = 0;
  for (let hit = 0; hit < 16; hit++) {
    const begin = Math.round(hit * music.stepDur * ctx.sampleRate);
    const samples = data.slice(begin, begin + Math.floor(0.1 * ctx.sampleRate));
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    assert.ok(peak > 0 && peak <= 0.14, `golpe ${hit}: pico digital acotado ${peak}`);
    if (hit === 0) firstPeak = peak;
    if (hit === 15) lastPeak = peak;
  }
  assert.ok(lastPeak > firstPeak);
  ctx.setState('interrupted');
  assert.equal(source.disconnected, 1);
  assert.equal(music.stats().cues, 0);
  const count = ctx.starts.length;
  ctx.setState('running');
  assert.equal(ctx.starts.length, count, 'ningún cue diferido al volver');
  music.stop();
  music.flush();
});
