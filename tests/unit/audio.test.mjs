// Estados de Web Audio, voz inglesa y wake lock (src/lib/audio.js) con mocks.
// Estos tests prueban la lógica de estados, NO que algo suene en un dispositivo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext, installAudioEnv, freshAudioModule, fakeWakeLock, tick } from '../helpers/audio-mock.mjs';

test('unlockAudio crea un único contexto, lo reanuda y notifica aunque no haya statechange', async () => {
  const { speech } = installAudioEnv();
  const a = await freshAudioModule();
  assert.equal(a.audioState(), 'none');
  const vistos = [];
  const off = a.onAudioState((s) => vistos.push(s));
  assert.equal(await a.unlockAudio(), 'running');
  assert.equal(FakeAudioContext.instances.length, 1);
  assert.ok(vistos.includes('running'));
  assert.equal(await a.unlockAudio(), 'running');
  assert.equal(FakeAudioContext.instances.length, 1, 'no se crean contextos nuevos');
  assert.equal(FakeAudioContext.instances[0].resumeCalls, 1, 'running: no se vuelve a llamar a resume()');
  assert.equal(speech.spoken.filter((u) => u.text === '').length, 1, 'frase vacía de desbloqueo solo una vez');
  off();
  FakeAudioContext.instances[0].setState('suspended');
  assert.equal(vistos.at(-1), 'running', 'tras la baja ya no se notifica');
});

test('webkitAudioContext como alternativa; sin Web Audio se resuelve "none"', async () => {
  installAudioEnv({ webkitOnly: true });
  const a = await freshAudioModule();
  assert.equal(await a.unlockAudio(), 'running');
  installAudioEnv({ audio: false });
  const b = await freshAudioModule();
  assert.equal(await b.unlockAudio(), 'none');
  assert.doesNotThrow(() => b.beep());
});

for (const modo of ['reject', 'throw', 'noop']) {
  test(`resume() ${modo}: unlockAudio resuelve (nunca rechaza) con el estado vigente`, async () => {
    installAudioEnv();
    FakeAudioContext.resumeMode = modo;
    const a = await freshAudioModule();
    const vistos = [];
    a.onAudioState((s) => vistos.push(s));
    assert.equal(await a.unlockAudio(), 'suspended');
    assert.deepEqual(vistos, ['suspended'], 'se reconcilia el estado tras el intento');
  });
}

test('resume() pendiente (iOS): se resuelve tras el tope con un único temporizador', async () => {
  installAudioEnv();
  FakeAudioContext.resumeMode = 'pending';
  const a = await freshAudioModule();
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const timers = [];
  globalThis.setTimeout = (fn, ms) => (timers.push({ fn, ms }), timers.length);
  globalThis.clearTimeout = () => {};
  try {
    let resuelto = null;
    a.unlockAudio().then((s) => (resuelto = s));
    await tick();
    assert.equal(resuelto, null, 'sigue esperando');
    assert.equal(timers.length, 1);
    assert.ok(timers[0].ms > 0 && timers[0].ms <= 5000, `tope razonable (${timers[0].ms} ms)`);
    timers[0].fn();
    await tick();
    assert.equal(resuelto, 'suspended');
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});

test('estado "interrupted" (Safari): se intenta reanudar; "closed" no', async () => {
  installAudioEnv();
  const a = await freshAudioModule();
  await a.unlockAudio();
  const ctx = FakeAudioContext.instances[0];
  ctx.setState('interrupted');
  assert.equal(a.audioState(), 'interrupted');
  assert.equal(await a.unlockAudio(), 'running');
  assert.equal(ctx.resumeCalls, 2);
  ctx.setState('closed');
  assert.equal(await a.unlockAudio(), 'closed');
  assert.equal(ctx.resumeCalls, 2, 'closed no llama a resume()');
});

test('un oyente que lanza no impide notificar a los demás', async () => {
  installAudioEnv();
  const a = await freshAudioModule();
  const vistos = [];
  a.onAudioState(() => { throw new Error('oyente roto'); });
  a.onAudioState((s) => vistos.push(s));
  await a.unlockAudio();
  FakeAudioContext.instances[0].setState('suspended');
  assert.equal(vistos.at(-1), 'suspended');
});

test('beep: un oscilador con ganancia 0,3 hasta destination; sin contexto no hace nada', async () => {
  installAudioEnv();
  const a = await freshAudioModule();
  a.beep();
  await a.unlockAudio();
  const ctx = FakeAudioContext.instances[0];
  ctx.currentTime = 10;
  a.beep(520, 0.12);
  assert.equal(ctx.starts.length, 1);
  const osc = ctx.starts[0].node;
  assert.equal(osc.frequency.value, 520);
  assert.ok(Math.abs(osc.stopAt - 10.12) < 1e-9, `stop a +dur (${osc.stopAt})`);
  const gain = osc.outputs[0];
  assert.deepEqual(gain.gain.calls[0], ['set', 0.3, 10]);
  assert.equal(gain.outputs[0], ctx.destination);
});

test('elección de voz: en-US (también en_US), luego en-GB, luego otra inglesa; nunca española', async () => {
  const v = (name, lang) => ({ name, lang });
  const casos = [
    [[v('Mónica', 'es-ES'), v('Daniel', 'en-GB'), v('Samantha', 'en_US')], 'Samantha'],
    [[v('Mónica', 'es-ES'), v('Karen', 'en-AU'), v('Daniel', 'en-GB')], 'Daniel'],
    [[v('Paulina', 'es-MX'), v('Karen', 'en-AU')], 'Karen'],
    [[v('Mónica', 'es-ES'), v('Paulina', 'es-MX')], null],
    [[], null],
  ];
  for (const [voices, esperado] of casos) {
    const { speech } = installAudioEnv({ voices });
    const a = await freshAudioModule();
    a.say('Squat. 30 seconds. Go!');
    const u = speech.spoken.at(-1);
    assert.equal(u.lang, 'en-US', 'idioma fijo en-US');
    assert.equal(a.SPEECH_LANG, 'en-US');
    assert.equal(u.voice?.name ?? null, esperado, JSON.stringify(voices));
    assert.equal(u.rate, 1.05);
    assert.equal(speech.cancels, 1, 'cada frase cancela la anterior');
  }
});

test('voiceschanged vuelve a elegir voz cuando llegan tarde las voces', async () => {
  const { speech } = installAudioEnv({ voices: [] });
  const a = await freshAudioModule();
  speech.voices = [{ name: 'Mónica', lang: 'es-ES' }, { name: 'Alex', lang: 'en-US' }];
  speech.listeners.voiceschanged();
  a.say('Rest. Breathe.');
  assert.equal(speech.spoken.at(-1).voice.name, 'Alex');
});

test('say/cancelSpeech: ducking por inicio/fin/error; voz apagada no habla; un fallo no lanza', async () => {
  const { speech } = installAudioEnv();
  const a = await freshAudioModule();
  const duck = [];
  a.onDuck((d) => duck.push(d));
  a.say('x', false);
  assert.equal(speech.spoken.length, 0);
  a.say('Go!');
  const u = speech.spoken.at(-1);
  u.onstart();
  u.onend();
  u.onerror();
  assert.deepEqual(duck, [true, false, false]);
  a.cancelSpeech();
  assert.deepEqual(duck, [true, false, false, false]);
  speech.speakThrows = true;
  assert.doesNotThrow(() => a.say('Go!'));
  assert.equal(duck.at(-1), false);
  a.onDuck(null);
  assert.doesNotThrow(() => a.cancelSpeech());
});

test('setAudioSession aplica el tipo si existe y no lanza si no', async () => {
  const { nav } = installAudioEnv({ audioSession: true });
  const a = await freshAudioModule();
  a.setAudioSession('ambient');
  assert.equal(nav.audioSession.type, 'ambient');
  installAudioEnv();
  const b = await freshAudioModule();
  assert.doesNotThrow(() => b.setAudioSession('playback'));
});

test('wake lock tardío: una petición que llega tras apagar se libera en el acto', async () => {
  const wl = fakeWakeLock();
  installAudioEnv({ wakeLock: wl });
  const a = await freshAudioModule();
  const p1 = a.keepAwake(true);
  await a.keepAwake(false); // salir antes de que llegue el lock
  wl.resolveNext();
  await p1;
  await tick();
  assert.equal(wl.locks.length, 1);
  assert.equal(wl.locks[0].released, true, 'el lock tardío no queda retenido');

  const p2 = a.keepAwake(true);
  wl.resolveNext();
  await p2;
  assert.equal(wl.locks[1].released, false, 'petición vigente: se conserva');
  await a.keepAwake(false);
  assert.equal(wl.locks[1].released, true);
});
