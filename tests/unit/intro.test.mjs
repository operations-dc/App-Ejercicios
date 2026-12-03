// Intro previa a la misión y nuevos instructores: catálogo exacto, alternancia A/B, fronteras
// de la máquina de estados, inventario byte a byte de los medios aprobados y cableado (texto
// fuente: los JSX no se ejecutan en Node). Datos sintéticos; no lee almacenamiento real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { INTRO_CLIPS, INTRO_LOAD_TIMEOUT_MS, initialIntro, introForLaunch, introHasProgress, introReducer, introView } from '../../src/data/intro.js';

const ROOT = new URL('../../', import.meta.url);
const src = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const sha = (p) => {
  const b = readFileSync(new URL(p, ROOT));
  return [b.length, createHash('sha256').update(b).digest('hex')];
};

// Manifiesto aprobado (verificado por el controlador): bytes y SHA-256 exactos.
const MANIFEST = [
  { id: 'plancha', path: 'public/media/plancha.mp4', poster: 'public/media/posters/plancha.webp', sha256: '112c0cd768de8b8bff228ae65a01ef19f3511950419f03dd3cd3ec0abd0b26d4', poster_sha256: '1b662ca92bc39a1f0aa2f1f067648f15d0fcb08e93f9e5ac1151b752c9ca716a', bytes: 257005 },
  { id: 'intro-b', path: 'public/intro/intro-b.mp4', poster: 'public/intro/intro-b.webp', sha256: '2135f6bdf3b89212f67d0c28a830140d61e188a440a85f5ffe65ef7c750faca9', poster_sha256: 'b66b157fe45a813a33a8dfe3a21d476bd0dea2a53f261b9b0958545652db37cc', bytes: 665396 },
  { id: 'intro-a', path: 'public/intro/intro-a.mp4', poster: 'public/intro/intro-a.webp', sha256: '8a52ad35caebb98f3ccd4a13795bf02d6f2645934785c77e7eda38d8a3be8e0e', poster_sha256: 'ad03cd8fdf4513a398724f7f013676d15d3ec6fa028416199159a6fabbeeee82', bytes: 687048 },
  { id: 'buenos_dias', path: 'public/media/buenos_dias.mp4', poster: 'public/media/posters/buenos_dias.webp', sha256: '0ed1887472322feead0454ccbd5258fe90e23c5de35fce0b997d0e5d1a445fca', poster_sha256: '676de31eb549fb4701a812e00381cdda6994c95dceffb0905595295c2c1605c0', bytes: 396623 },
  { id: 'puente_gluteo', path: 'public/media/puente_gluteo.mp4', poster: 'public/media/posters/puente_gluteo.webp', sha256: '75aefe1025be7fc0155ff280f244da157aac5349d33a829c157a102b9057355f', poster_sha256: 'e99f787ac564a508b6d9e8194733ec7cd61767d04e0a3cda94d0c03de65091e3', bytes: 262850 },
];

test('medios aprobados: bytes y SHA-256 exactos de los 5 MP4 y sus 5 pósteres', () => {
  for (const m of MANIFEST) {
    const [bytes, hash] = sha(m.path);
    assert.equal(bytes, m.bytes, `${m.id}: bytes`);
    assert.equal(hash, m.sha256, `${m.id}: SHA-256`);
    assert.ok(bytes < 3 * 1024 * 1024, `${m.id}: dentro del límite de precache`);
    assert.equal(sha(m.poster)[1], m.poster_sha256, `${m.id}: SHA-256 del póster`);
    const webp = readFileSync(new URL(m.poster, ROOT));
    assert.equal(webp.subarray(8, 12).toString('latin1'), 'WEBP', `${m.id}: póster WEBP`);
  }
  // public/intro contiene exactamente los dos clips y sus pósteres.
  assert.deepEqual(readdirSync(new URL('public/intro/', ROOT)).sort(), ['intro-a.mp4', 'intro-a.webp', 'intro-b.mp4', 'intro-b.webp']);
});

test('catálogo de intros: exactamente A y B, locales, 8,1 s y subtítulos literales', () => {
  assert.equal(INTRO_CLIPS.length, 2);
  assert.ok(Object.isFrozen(INTRO_CLIPS) && INTRO_CLIPS.every(Object.isFrozen));
  const [a, b] = INTRO_CLIPS;
  assert.deepEqual(
    { id: a.id, src: a.src, poster: a.poster, duration: a.duration, en: a.en },
    { id: 'intro-a', src: 'intro/intro-a.mp4', poster: 'intro/intro-a.webp', duration: 8.1, en: "Ready? Stay focused. One rep at a time. Let's go." },
  );
  assert.deepEqual(
    { id: b.id, src: b.src, poster: b.poster, duration: b.duration, en: b.en },
    { id: 'intro-b', src: 'intro/intro-b.mp4', poster: 'intro/intro-b.webp', duration: 8.1, en: 'New mission, same discipline. Give me your best today.' },
  );
  for (const c of INTRO_CLIPS) {
    assert.ok(typeof c.es === 'string' && c.es.length > 10, `${c.id}: traducción española`);
    assert.doesNotMatch(c.src + c.poster, /^(https?:)?\/\//, `${c.id}: sin recursos externos`);
    assert.doesNotMatch(c.src + c.poster, /^\//, `${c.id}: relativo a la base (raíz o /App-Ejercicios/)`);
  }
});

test('alternancia A/B predecible por lanzamiento; entradas no válidas → A', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => introForLaunch(n).id), ['intro-a', 'intro-b', 'intro-a', 'intro-b', 'intro-a', 'intro-b']);
  for (const bad of [-1, 1.5, NaN, undefined, null, '1', Infinity]) assert.equal(introForLaunch(bad).id, 'intro-a', String(bad));
});

test('estado inicial: con movimiento reducido no hay reproducción automática', () => {
  assert.deepEqual(initialIntro(false), { phase: 'loading' });
  assert.deepEqual(initialIntro(true), { phase: 'idle' });
  assert.ok(INTRO_LOAD_TIMEOUT_MS > 0 && INTRO_LOAD_TIMEOUT_MS <= 8000, 'plazo acotado: nunca carga infinita');
});

const PHASES = ['idle', 'loading', 'playing', 'blocked', 'stalled', 'paused', 'ended', 'error', 'closed'];
const step = (phase, type) => introReducer({ phase }, { type }).phase;

test('fronteras de la máquina de estados (tabla completa)', () => {
  const expected = {
    play: { idle: 'loading', loading: 'loading', playing: 'playing', blocked: 'loading', stalled: 'loading', paused: 'loading', ended: 'loading', error: 'error', closed: 'closed' },
    progress: { idle: 'idle', loading: 'playing', playing: 'playing', blocked: 'blocked', stalled: 'stalled', paused: 'paused', ended: 'ended', error: 'error', closed: 'closed' },
    blocked: { idle: 'idle', loading: 'blocked', playing: 'blocked', blocked: 'blocked', stalled: 'stalled', paused: 'paused', ended: 'ended', error: 'error', closed: 'closed' },
    timeout: { idle: 'idle', loading: 'stalled', playing: 'stalled', blocked: 'blocked', stalled: 'stalled', paused: 'paused', ended: 'ended', error: 'error', closed: 'closed' },
    hidden: { idle: 'idle', loading: 'paused', playing: 'paused', blocked: 'blocked', stalled: 'paused', paused: 'paused', ended: 'ended', error: 'error', closed: 'closed' },
    pause: { idle: 'idle', loading: 'paused', playing: 'paused', blocked: 'blocked', stalled: 'stalled', paused: 'paused', ended: 'ended', error: 'error', closed: 'closed' },
    ended: { idle: 'idle', loading: 'ended', playing: 'ended', blocked: 'blocked', stalled: 'stalled', paused: 'paused', ended: 'ended', error: 'error', closed: 'closed' },
    error: { idle: 'error', loading: 'error', playing: 'error', blocked: 'error', stalled: 'error', paused: 'error', ended: 'error', error: 'error', closed: 'closed' },
    close: { idle: 'closed', loading: 'closed', playing: 'closed', blocked: 'closed', stalled: 'closed', paused: 'closed', ended: 'closed', error: 'closed', closed: 'closed' },
    desconocido: Object.fromEntries(PHASES.map((p) => [p, p])),
  };
  for (const [type, row] of Object.entries(expected)) {
    for (const p of PHASES) assert.equal(step(p, type), row[p], `${p} --${type}--> ${row[p]}`);
  }
  // Sin cambio => mismo objeto (React no re-renderiza por cada timeupdate).
  const s = { phase: 'playing' };
  assert.equal(introReducer(s, { type: 'progress' }), s);
  assert.equal(introReducer(s, null), s);
});

test('progreso = avance finito, no una posición positiva o un timeupdate repetido', () => {
  for (const [previous, current, expected] of [
    [0, 0, false], [0, 0.01, true], [0.2, 0.2, false], [0.2, 0.3, true],
    [2, 1, false], [8, 0, false], [NaN, 1, false], [0, NaN, false],
    [0, Infinity, false], [Infinity, 2, false], [0, '1', false],
  ]) assert.equal(introHasProgress(previous, current), expected, `${previous} → ${current}`);
});

test('stall tras arrancar y reintento/replay: ningún evento tardío inicia la misión', () => {
  let state = initialIntro(false);
  for (const [type, phase] of [
    ['progress', 'playing'], ['timeout', 'stalled'], ['progress', 'stalled'],
    ['play', 'loading'], ['progress', 'playing'], ['ended', 'ended'],
    ['timeout', 'ended'], ['progress', 'ended'], ['play', 'loading'],
    ['pause', 'paused'], ['progress', 'paused'], ['timeout', 'paused'],
    ['play', 'loading'], ['close', 'closed'], ['blocked', 'closed'], ['progress', 'closed'],
  ]) {
    state = introReducer(state, { type });
    assert.equal(state.phase, phase, type);
  }
});

test('vista: Saltar mientras dura, Empezar al terminar/fallar; nunca ambos ni ninguno', () => {
  for (const p of PHASES.filter((x) => x !== 'closed')) {
    const v = introView(p);
    assert.equal(v.showSkip !== v.showStart, true, `${p}: exactamente un botón de entrada`);
  }
  assert.deepEqual(['idle', 'blocked', 'stalled', 'paused'].map((p) => introView(p).showPlay), [true, true, true, true]);
  assert.equal(introView('playing').showPlay, false);
  assert.equal(introView('ended').showReplay, true);
  assert.equal(introView('error').showPlay || introView('error').showReplay, false, 'error: sin reproducir en bucle');
  assert.equal(introView('loading').busy, true);
});

// ---------------------------------------------------------------- cableado (texto fuente)

test('App: la intro va antes de la sesión, en memoria y sin desbloquear audio al lanzar', () => {
  const app = src('src/App.jsx');
  const onStartBriefing = app.match(/<DaySheet[\s\S]*?onStart=\{\(w\) => \{([\s\S]*?)\}\}\s*\/>/);
  assert.ok(onStartBriefing, 'onStart del briefing');
  assert.doesNotMatch(onStartBriefing[1], /setSesion|unlockAudio/, 'el briefing no monta la sesión ni toca el audio');
  assert.match(onStartBriefing[1], /introForLaunch\(n\)/);
  assert.match(onStartBriefing[1], /lanzamientos\.current\+\+/);
  assert.match(app, /const \[intro, setIntro\] = useState\(null\)/);
  assert.match(app, /const overlay = !!\(diaAbierto \|\| intro \|\| sesion \|\| parte\)/, 'fondo inerte también durante la intro');
  assert.match(app, /onStart=\{\(\) => \{\s*protegerToque\(\);\s*setIntro\(null\);\s*setSesion\(intro\.workout\);\s*\}\}/);
  assert.match(app, /onBack=\{\(\) => \{\s*protegerToque\(\);\s*setIntro\(null\);\s*setDiaAbierto\(intro\.workout\.dia\);\s*\}\}/);
  assert.match(onStartBriefing[1], /protegerToque\(\);/, 'doble toque en «Iniciar» no salta la intro');
  assert.match(app, /window\.addEventListener\('click', stop, true\)/, 'guarda de doble toque en captura');
  assert.match(app, /const TAP_GUARD_MS = (\d+);/);
  const ms = Number(app.match(/const TAP_GUARD_MS = (\d+);/)[1]);
  assert.ok(ms >= 250 && ms <= 500, `guarda breve (${ms} ms): no bloquea toques deliberados`);
  assert.doesNotMatch(app, /setState\([^)]*intro/, 'la intro nunca entra en el estado guardado');
  assert.match(app, /\{parte && !sesion && \(/, 'el parte pendiente se recupera igual, sin intro');
  // Session y el almacenamiento no saben nada de la intro.
  for (const f of ['src/screens/Session.jsx', 'src/lib/storage.js', 'src/lib/pending-report.js', 'src/lib/session.js']) {
    assert.doesNotMatch(src(f), /intro/i, `${f} sin cambios por la intro`);
  }
});

test('MissionIntro: entrega síncrona (cerrar → liberar → unlockAudio → sesión), sin efectos de entrenamiento', () => {
  const c = src('src/components/MissionIntro.jsx');
  assert.match(
    c,
    /const start = \(\) => \{\s*if \(closed\.current\) return;\s*closed\.current = true;\s*dispatch\(\{ type: 'close' \}\);\s*release\(ref\.current\);\s*unlockAudio\(\);[^\n]*\n\s*onStart\(\);\s*\};/,
    'una sola entrega por gesto, en este orden',
  );
  assert.match(c, /const release = \(v\) => \{\s*gen\.current\+\+;[\s\S]*?v\.muted = true;\s*v\.pause\(\);[\s\S]*?v\.removeAttribute\('src'\);\s*v\.load\(\);/, 'silencia, pausa y libera');
  assert.match(c, /const back = \(\) => \{\s*if \(closed\.current\) return;[\s\S]*?release\(ref\.current\);\s*onBack\(\);/, 'volver no desbloquea audio ni monta la sesión');
  assert.doesNotMatch(c.match(/const back = [\s\S]*?\n {2}\};/)[0], /unlockAudio/);
  assert.doesNotMatch(c, /\b(say|beep|vibrate|keepAwake)\(|music\.|localStorage|saveNow|save\(|crearParte/, 'sin voz, pitidos, música ni almacenamiento');
  assert.doesNotMatch(c, /\bloop\b|autoPlay|playbackRate|https?:\/\//, 'sin bucle, autoplay declarativo, aceleración ni recursos externos');
  assert.match(c, /playsInline/);
  assert.match(c, /const sound = ajustes\?\.voz === true/, 'el ajuste Voz decide si la intro suena');
  assert.match(c, /v\.muted = !soundRef\.current/);
  assert.match(c, /onEscape=\{back\}/, 'Escape = volver al briefing');
  assert.match(c, /lang="en"/, 'subtítulo marcado en inglés');
  assert.match(c, /if \(!reduce && !document\.hidden\) attempt\(v\)/, 'sin reproducción automática con movimiento reducido u oculta');
  assert.match(c, /data-action="intro-skip"/);
  assert.match(c, /data-action="intro-start"/);
  // Ningún temporizador ni evento llama a start(): solo los botones.
  const llamadas = [...c.matchAll(/(?<![\w-])start(?![\w-])/g)].length;
  assert.equal(llamadas, 3, 'start: declaración + onClick de Saltar + onClick de Empezar');
});

test('MissionIntro: watchdog por avance y preparación del audio antes de cada play (inspección de fuente)', () => {
  const c = src('src/components/MissionIntro.jsx');
  const attempt = c.match(/const attempt = \(v\) => \{([\s\S]*?)\n {2}\};/)[1];
  const playAt = attempt.indexOf('v.play()');
  const cancelAt = attempt.indexOf('cancelSpeech();');
  const sessionAt = attempt.indexOf('setAudioSession(');
  assert.ok(cancelAt >= 0 && playAt > cancelAt, 'cancela voz antes de play');
  assert.ok(sessionAt >= 0 && playAt > sessionAt, 'elige audio session antes de play');
  assert.match(attempt, /soundRef\.current && ajustes\?\.musica !== 'propia' \? 'playback' : 'ambient'/, 'voz apagada o música propia: ambient');
  assert.match(attempt, /stopWatch\(\);[\s\S]*position: v\.currentTime[\s\S]*armWatch\(w\)/, 'nuevo intento: plazo y posición nuevos');
  assert.match(c, /if \(!introHasProgress\(w\.position, v\.currentTime\)\) return;\s*w\.position = v\.currentTime;\s*armWatch\(w\)/,
    'solo un avance finito renueva el plazo');
  assert.match(c, /watch\.current !== w \|\| w\.gen !== gen\.current/, 'plazo de una generación anterior ignorado');
  assert.match(c, /const suspend = [\s\S]*?gen\.current\+\+;\s*stopWatch\(\);\s*v\?\.pause\(\);/, 'pausas invalidan y cancelan el plazo');
});
