// Catálogo, nombres de voz en inglés, guías SVG y mapa de vídeos (leído como texto:
// src/data/media.js usa import.meta.env y no se importa en Node).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { EXERCISES, PATRONES } from '../../src/data/exercises.js';
import { SPEECH_EN, LINES, speechName } from '../../src/data/speech-en.js';
import { frameAt, stillFrame } from '../../src/anim/figure.js';

const ROOT = new URL('../../', import.meta.url);
const IDS = Object.keys(EXERCISES);
// 4 originales (instructor original, velocidad integrada) + 3 nuevos instructores.
const VIDEO_IDS = ['flexion', 'zancada_atras', 'marcha', 'sentadilla', 'plancha', 'buenos_dias', 'puente_gluteo'];
const VIDEO_FILES = {
  flexion: 'media/flexion.mp4',
  zancada_atras: 'media/zancada-atras.mp4',
  marcha: 'media/marcha.mp4',
  sentadilla: 'media/sentadilla.mp4',
  plancha: 'media/plancha.mp4',
  buenos_dias: 'media/buenos_dias.mp4',
  puente_gluteo: 'media/puente_gluteo.mp4',
};

test('38 ejercicios con datos mínimos y patrón conocido', () => {
  assert.equal(IDS.length, 38);
  for (const [id, e] of Object.entries(EXERCISES)) {
    assert.ok(typeof e.nombre === 'string' && e.nombre.length > 0, id);
    assert.ok(PATRONES[e.patron], `${id}: patrón ${e.patron}`);
    assert.ok(Array.isArray(e.tips) && e.tips.length >= 2, `${id}: tips`);
    assert.ok(e.anim && Array.isArray(e.anim.poses) && e.anim.poses.length >= 2, `${id}: animación`);
  }
  const lados = IDS.filter((id) => EXERCISES[id].lados).sort();
  assert.deepEqual(lados, ['cuadriceps', 'plancha_lateral', 'puente_una_pierna', 'sentadilla_bulgara']);
});

test('cada ejercicio tiene nombre de voz en inglés y nunca cae al español', () => {
  assert.deepEqual(Object.keys(SPEECH_EN).sort(), [...IDS].sort());
  for (const id of IDS) {
    const en = speechName(id);
    // Algunos nombres coinciden en ambos idiomas (Superman, Burpee…): se exige la tabla
    // inglesa y ASCII sin tildes, no que difiera del nombre español.
    assert.equal(en, SPEECH_EN[id], id);
    assert.match(en, /^[A-Za-z' -]+$/, `${id}: solo ASCII inglés`);
  }
  assert.equal(speechName('id_inexistente'), 'Next exercise');
  assert.equal(LINES.prep('marcha'), 'Get ready. First up: March in place.');
  assert.equal(LINES.rest('flexion'), 'Rest. Breathe. Next: Push-up.');
  assert.equal(LINES.work('sentadilla', 30), 'Squat. 30 seconds. Go!');
  assert.equal(LINES.side(), 'Switch sides. Now!');
  assert.equal(LINES.done(), 'Mission complete, soldier. Outstanding work.');
});

test('las 38 guías SVG producen coordenadas finitas (también las 7 con vídeo)', () => {
  for (const id of IDS) {
    const anim = EXERCISES[id].anim;
    const frames = [stillFrame(anim, 0), stillFrame(anim, 99), ...[0, 137, 451, 999, 2503].map((ms) => frameAt(anim, ms))];
    for (const f of frames) {
      assert.equal(f.viewBox.length, 4, id);
      assert.ok(f.viewBox.every(Number.isFinite), `${id}: viewBox`);
      assert.ok(f.viewBox[2] > 0 && f.viewBox[3] > 0, `${id}: viewBox positivo`);
      for (const [k, p] of Object.entries(f.j)) assert.ok(p.every(Number.isFinite), `${id}.${k}`);
    }
  }
});

test('mapa de vídeos: exactamente 7 MP4 y 7 pósteres, presentes en public/', () => {
  const src = readFileSync(new URL('src/data/media.js', ROOT), 'utf8');
  const bloque = (nombre) => {
    const m = src.match(new RegExp(`${nombre} = Object\\.freeze\\(\\{([\\s\\S]*?)\\}\\)`));
    assert.ok(m, `bloque ${nombre}`);
    return Object.fromEntries([...m[1].matchAll(/(\w+): `\$\{BASE\}([^`]+)`/g)].map((x) => [x[1], x[2]]));
  };
  const videos = bloque('DEMO_VIDEOS');
  const posters = bloque('DEMO_POSTERS');
  assert.deepEqual(Object.keys(videos).sort(), [...VIDEO_IDS].sort());
  assert.deepEqual(Object.keys(posters).sort(), [...VIDEO_IDS].sort());
  for (const id of VIDEO_IDS) {
    assert.ok(EXERCISES[id], id);
    // Cada id apunta a SU archivo exacto (nunca el vídeo de otro ejercicio).
    assert.equal(videos[id], VIDEO_FILES[id], `${id}: MP4 exacto`);
    assert.equal(posters[id], `media/posters/${id}.webp`, `${id}: póster exacto`);
    const mp4 = readFileSync(new URL(`public/${videos[id]}`, ROOT));
    assert.ok(mp4.length > 1024 && mp4.length <= 3 * 1024 * 1024, `${id}: tamaño MP4 dentro del límite de precache`);
    assert.equal(mp4.subarray(4, 8).toString('latin1'), 'ftyp', `${id}: cabecera MP4`);
    const webp = readFileSync(new URL(`public/${posters[id]}`, ROOT));
    assert.equal(webp.subarray(0, 4).toString('latin1'), 'RIFF', `${id}: póster RIFF`);
    assert.equal(webp.subarray(8, 12).toString('latin1'), 'WEBP', `${id}: póster WEBP`);
  }
  // No hay otros MP4 sueltos en public/media (sin jumping jacks ni flexión inclinada).
  const mp4s = readdirSync(new URL('public/media/', ROOT)).filter((f) => f.endsWith('.mp4')).sort();
  assert.deepEqual(mp4s, ['buenos_dias.mp4', 'flexion.mp4', 'marcha.mp4', 'plancha.mp4', 'puente_gluteo.mp4', 'sentadilla.mp4', 'zancada-atras.mp4']);
  for (const sinVideo of ['jumping_jacks', 'flexion_inclinada']) {
    assert.ok(EXERCISES[sinVideo] && !(sinVideo in videos) && !(sinVideo in posters), `${sinVideo}: sigue con guía SVG`);
  }
  assert.ok(statSync(new URL('public/img/instructor.webp', ROOT)).size > 0);
  // La velocidad 1,25× ya está en los MP4: el código no debe acelerar otra vez.
  for (const f of ['src/components/ExerciseDemo.jsx', 'src/screens/Session.jsx', 'src/screens/Library.jsx', 'src/components/MissionIntro.jsx']) {
    assert.doesNotMatch(readFileSync(new URL(f, ROOT), 'utf8'), /playbackRate/, f);
  }
});
