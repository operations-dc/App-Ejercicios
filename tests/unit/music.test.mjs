// Motor REAL de producción; contexto/fetch sintéticos controlables, no audio audible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Music, ShuffleBag, TRACKS } from '../../src/lib/music.js';
import { FakeAudioContext, tick } from '../helpers/audio-mock.mjs';

const steps = [{ kind: 'prep' }, { kind: 'work', exId: 'same' }, { kind: 'rest' },
  { kind: 'work', exId: 'other' }, { kind: 'rest' }, { kind: 'work', exId: 'same' }];
const response = () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
function setup(t, fetcher = async () => response()) {
  const ctx = new FakeAudioContext();
  ctx.state = 'running';
  const requests = [];
  const music = new Music({ context: () => ctx, random: () => 0.2, fetcher: (url, opts) => {
    requests.push({ url, opts });
    return fetcher(url, opts);
  } });
  const session = {};
  const select = (index = 0, level = 'work', suave = false, token = session) =>
    music.setStep({ session: token, steps, index, level, suave });
  t.after(() => music.flush());
  select();
  return { ctx, music, requests, select };
}
const loops = (ctx) => ctx.starts.filter((s) => s.node.loop);

test('bolsas completas de tres, sin adyacentes incluso al cruzar el límite', () => {
  for (const value of [0, 0.2, 0.5, 0.999]) {
    const bag = new ShuffleBag(() => value);
    const choices = Array.from({ length: 60 }, () => bag.next());
    for (let i = 0; i < choices.length; i += 3) assert.deepEqual([...choices.slice(i, i + 3)].sort(), [...TRACKS].sort());
    choices.slice(1).forEach((choice, i) => assert.notEqual(choice, choices[i]));
  }
});

test('selección por índice: rest carry, ronda distinta y navegación manual coherente', (t) => {
  const { music, select } = setup(t);
  const intro = music.selected;
  select(1);
  const first = music.selected;
  assert.notEqual(first, intro);
  select(2, 'rest');
  assert.equal(music.selected, first);
  select(3);
  const second = music.selected;
  assert.notEqual(second, first);
  select(5); // mismo exId que 1, otra ronda
  assert.notEqual(music.selected, second);
  select(2, 'rest'); // lleva la de trabajo 1, no la de 5
  assert.equal(music.selected, first);
  select(3);
  assert.equal(music.selected, second);
  for (let i = 0; i < 20; i++) select(3);
  assert.equal(music.selected, second);
});

test('archivo local, decode, bucle completo, inicio 0 y start idempotente', async (t) => {
  const { ctx, music, requests, select } = setup(t);
  music.start();
  music.start();
  select();
  await tick();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `/music/${music.selected}.mp3`);
  assert.equal(requests[0].opts.redirect, 'error');
  assert.equal(loops(ctx).length, 1);
  const source = music.active.source;
  assert.equal(source.buffer.duration, 72);
  assert.equal(source.loopStart, 0);
  assert.equal(source.loopEnd, 72);
  assert.equal(source.offset, 0);
  assert.equal(ctx.nodes.filter((n) => n.kind === 'osc').length, 0);
  assert.equal(music.stats().interval, false);
});

test('fundido de 350ms, máximo dos fuentes; navegación rápida libera salientes', async (t) => {
  const { ctx, music, select } = setup(t);
  music.start();
  await tick();
  const first = music.active;
  ctx.currentTime = 1;
  select(1);
  await tick();
  assert.equal(music.stats().sources, 2);
  assert.deepEqual(first.gain.gain.calls.at(-1), ['lin', 0, 1.35]);
  assert.equal(first.source.stopAt, 1.35);
  assert.deepEqual(music.active.gain.gain.calls.at(-1), ['lin', 1, 1.35]);
  const second = music.active;
  ctx.currentTime = 1.1;
  select(3);
  await tick();
  assert.equal(first.released, true);
  assert.equal(music.stats().sources, 2);
  assert.ok(second.gain.gain.calls.at(-2)[1] < 1, 'el fade entrante no salta al volumen pleno al retirarse');
  const last = music.active;
  music.stop();
  assert.equal(second.released, true);
  assert.ok(music.stats().pendingTimeouts > 0);
  music.flush();
  assert.equal(last.released, true);
  assert.equal(music.stats().sources, 0);
  assert.equal(music.stats().pendingTimeouts, 0);
  assert.ok(ctx.nodes.every((n) => n.outputs.length === 0));
  music.flush();
});

test('fase y movilidad suaves; duck persiste en decode, cambios y reinicio', async (t) => {
  const { ctx, music, select } = setup(t);
  select(1, 'work');
  music.duck(true);
  music.start();
  await tick();
  assert.equal(music.master.gain.value, 0.28 * 0.3);
  const master = music.master;
  select(3, 'work');
  await tick();
  assert.equal(music.master, master);
  assert.equal(music.targetGain(), 0.28 * 0.3);
  music.duck(false);
  const work = music.targetGain();
  for (const phase of ['warm', 'rest', 'calm']) {
    music.setLevel(phase);
    assert.ok(music.targetGain() < work);
  }
  select(3, 'work', true);
  assert.equal(music.targetGain(), 0.1);
  music.duck(true);
  music.stop();
  music.start();
  await tick();
  assert.equal(music.master.gain.value, 0.1 * 0.3);
  assert.ok(ctx.nodes.filter((n) => n.kind === 'osc').length === 0);
});

test('pausa/reanudación y replay StrictMode: pista estable, caché y cero colas viejas', async (t) => {
  const { ctx, music, requests, select } = setup(t);
  music.start();
  await tick();
  const chosen = music.selected;
  const first = music.active;
  music.stop();
  select();
  music.start();
  await tick();
  assert.equal(music.selected, chosen);
  assert.equal(requests.length, 1);
  assert.equal(first.released, true);
  assert.equal(music.stats().sources, 1);
  assert.equal(music.stats().pendingTimeouts, 0);
  assert.equal(loops(ctx).length, 2);
});

for (const state of ['suspended', 'interrupted', 'closed']) {
  test(`${state}: no carga/arranca; interrupción libera música/cues y exige start reconciliado`, async (t) => {
    const { ctx, music, requests } = setup(t);
    ctx.state = state;
    music.start();
    music.roll();
    assert.equal(requests.length, 0);
    assert.equal(ctx.starts.length, 0);
    ctx.state = 'running';
    music.start();
    await tick();
    music.roll();
    const old = music.active;
    ctx.setState(state);
    assert.equal(old.released, true);
    assert.equal(music.stats().cues, 0);
    assert.equal(music.stats().sources, 0);
    assert.equal(music.stats().pendingTimeouts, 0);
    const starts = ctx.starts.length;
    music.roll();
    ctx.currentTime = 60;
    ctx.setState('running');
    await tick();
    assert.equal(ctx.starts.length, starts, 'sin recuperación automática ni catch-up');
    music.start(); // equivalente al efecto reconciliado, no a resume() propio
    await tick();
    assert.equal(ctx.starts.length, starts + 1);
    assert.equal(loops(ctx).at(-1).when, 60);
  });
}

test('sin AudioContext no hay fetch ni fuentes', () => {
  const music = new Music({ context: () => undefined, fetcher: () => assert.fail('fetch') });
  music.setStep({ session: {}, steps, index: 0, level: 'warm' });
  music.start();
  assert.equal(music.stats().playing, false);
});

for (const reason of ['pause', 'off', 'propia', 'exit', 'session']) {
  test(`fetch tardío tras ${reason}: abortado, ni decode ni resurrección`, async (t) => {
    const pending = deferred();
    const { ctx, music, requests, select } = setup(t, () => pending.promise);
    let decodes = 0;
    ctx.decodeAudioData = async () => { decodes++; return { duration: 72 }; };
    music.start();
    if (reason === 'session') select(0, 'warm', false, {});
    else if (reason === 'exit') music.flush();
    else music.stop(); // contrato compartido por pausa/off/propia
    assert.equal(requests[0].opts.signal.aborted, true);
    pending.resolve(response()); // mock ignora abort deliberadamente
    await tick();
    assert.equal(decodes, 0);
    assert.equal(ctx.starts.length, 0);
    assert.equal(music.stats().loading, false);
  });
}

test('decode tardío pierde contra nuevo paso; no borra petición ni fuente vigentes', async (t) => {
  const oldDecode = deferred();
  const { ctx, music, select } = setup(t);
  let count = 0;
  ctx.decodeAudioData = () => ++count === 1 ? oldDecode.promise : Promise.resolve({ duration: 108 });
  music.start();
  await tick();
  select(1);
  await tick();
  const selected = music.selected;
  const current = music.active;
  oldDecode.resolve({ duration: 72 });
  await tick();
  assert.equal(music.active, current);
  assert.equal(music.active.track, selected);
  assert.equal(loops(ctx).length, 1);
});

test('decode tras stop y contexto suspendido sin statechange nunca arranca', async (t) => {
  for (const action of ['stop', 'silent-suspend']) {
    const decode = deferred();
    const { ctx, music } = setup(t);
    ctx.decodeAudioData = () => decode.promise;
    music.start();
    await tick();
    if (action === 'stop') music.stop();
    else ctx.state = 'suspended';
    decode.resolve({ duration: 72 });
    await tick();
    assert.equal(ctx.starts.length, 0);
    assert.equal(music.stats().loading, false);
  }
});

test('finally de decode obsoleto no borra una carga nueva tras pausa/continuar', async (t) => {
  const first = deferred();
  const second = deferred();
  const { ctx, music } = setup(t);
  let count = 0;
  ctx.decodeAudioData = () => ++count === 1 ? first.promise : second.promise;
  music.start();
  await tick();
  music.stop();
  music.start();
  await tick();
  first.resolve({ duration: 72 });
  await tick();
  assert.equal(music.stats().loading, true);
  assert.equal(ctx.starts.length, 0);
  second.resolve({ duration: 72 });
  await tick();
  assert.equal(music.stats().loading, false);
  assert.equal(loops(ctx).length, 1);
});

test('volver a pista activa mientras se carga otra no duplica la fuente', async (t) => {
  const pending = deferred();
  let count = 0;
  const { ctx, music, select } = setup(t, () => ++count === 1 ? Promise.resolve(response()) : pending.promise);
  music.start();
  await tick();
  const first = music.active;
  select(1);
  select(0);
  pending.resolve(response());
  await tick();
  assert.equal(music.active, first);
  assert.equal(loops(ctx).length, 1);
  assert.equal(music.stats().sources, 1);
});

test('cambio de paso corta cues futuros incluso cuando el descanso conserva pista', async (t) => {
  const { ctx, music, select } = setup(t);
  select(1);
  music.start();
  await tick();
  music.roll();
  const cue = [...music.cues][0].source;
  const backing = music.active;
  select(2, 'rest');
  assert.equal(cue.disconnected, 1);
  assert.equal(music.stats().cues, 0);
  assert.equal(music.active, backing);
  music.roll();
  const secondCue = [...music.cues][0].source;
  music.stop(); // off/propia/pausa comparten esta ruta
  assert.equal(secondCue.disconnected, 1);
  const starts = ctx.starts.length;
  music.roll();
  assert.equal(ctx.starts.length, starts);
});

test('fade de salida termina y desconecta sin flush externo; stop repetido es idempotente', async (t) => {
  const { ctx, music } = setup(t);
  music.start();
  await tick();
  const voice = music.active;
  const master = music.master;
  music.stop();
  const pending = music.stats().pendingTimeouts;
  music.stop();
  assert.equal(music.stats().pendingTimeouts, pending);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(voice.released, true);
  assert.equal(master.disconnected, 1);
  assert.equal(music.stats().sources, 0);
  assert.equal(music.stats().pendingTimeouts, 0);
  assert.equal(ctx.listeners.get('statechange').size, 0);
});

test('interrupción durante fade de salida no conserva nodos ni timers congelados', async (t) => {
  const { ctx, music } = setup(t);
  music.start();
  await tick();
  music.stop();
  ctx.setState('interrupted');
  assert.equal(music.stats().sources, 0);
  assert.equal(music.stats().pendingTimeouts, 0);
  assert.ok(ctx.nodes.every((n) => n.outputs.length === 0));
});

for (const failure of ['404', 'fetch', 'decode', 'empty']) {
  test(`fallo ${failure}: silencio sin sintetizador ni solicitudes alternativas; reintento explícito`, async (t) => {
    let fail = true;
    const { ctx, music, requests } = setup(t, async () => {
      if (fail && failure === 'fetch') throw new Error('offline');
      return fail && failure === '404' ? { ok: false, status: 404 } : response();
    });
    ctx.decodeAudioData = async () => {
      if (fail && failure === 'decode') throw new Error('invalid MP3');
      return { duration: fail && failure === 'empty' ? 0 : 72 };
    };
    music.start();
    await tick();
    assert.equal(music.stats().error, music.selected);
    assert.equal(ctx.starts.length, 0);
    music.start();
    await tick();
    assert.equal(requests.length, 1, 'no bucle de reintentos');
    fail = false;
    music.stop();
    music.start();
    await tick();
    assert.equal(loops(ctx).length, 1);
    assert.equal(requests.length, 2);
    assert.equal(music.stats().error, null);
  });
}
