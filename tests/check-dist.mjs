#!/usr/bin/env node
// Comprueba un build ya generado (dist/) sin modificarlo. Sin dependencias.
// Uso:  node tests/check-dist.mjs [--base /App-Ejercicios/] [--dist ruta]
// Salida: 0 correcto · 1 fallo · 2 no ejecutado (falta dist/).
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const DIST = resolve(opt('--dist', join(ROOT, 'dist')));
const BASE = opt('--base', null);

const fallos = [];
const ok = [];
const check = (cond, msg) => (cond ? ok.push(msg) : fallos.push(msg));

if (!existsSync(join(DIST, 'index.html')) || !existsSync(join(DIST, 'sw.js'))) {
  console.log(`NOT_RUN: falta ${DIST}/index.html o sw.js. Ejecuta antes: npm run build (o BASE_PATH=/App-Ejercicios/ npm run build).`);
  process.exit(2);
}

const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const sw = readFileSync(join(DIST, 'sw.js'), 'utf8');
const scriptSrc = html.match(/<script[^>]+src="([^"]*assets\/[^"]+)"/)?.[1] ?? '';
const baseDetectada = scriptSrc.replace(/assets\/.*$/, '');
check(baseDetectada.startsWith('/'), `base detectada en index.html: "${baseDetectada}"`);
if (BASE) check(baseDetectada === BASE, `base esperada ${BASE} (detectada ${baseDetectada})`);
check(!/(src|href)="https?:\/\//.test(html), 'index.html sin recursos externos');

// Una URL está precacheada si aparece como url:"…" en el manifiesto inyectado.
const precache = new Set([...sw.matchAll(/["']?url["']?\s*:\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]));
check(precache.size > 0, `manifiesto de precache con ${precache.size} entradas`);
check(!sw.includes('self.__WB_MANIFEST'), 'self.__WB_MANIFEST sustituido en sw.js');

const requeridos = [
  'index.html',
  'media/flexion.mp4',
  'media/zancada-atras.mp4',
  'media/marcha.mp4',
  'media/sentadilla.mp4',
  'media/posters/flexion.webp',
  'media/posters/zancada_atras.webp',
  'media/posters/marcha.webp',
  'media/posters/sentadilla.webp',
  'media/plancha.mp4',
  'media/buenos_dias.mp4',
  'media/puente_gluteo.mp4',
  'media/posters/plancha.webp',
  'media/posters/buenos_dias.webp',
  'media/posters/puente_gluteo.webp',
  'intro/intro-a.mp4',
  'intro/intro-b.mp4',
  'intro/intro-a.webp',
  'intro/intro-b.webp',
  'img/instructor.webp',
  'music/tactical.mp3',
  'music/epic.mp3',
  'music/metal.mp3',
];
for (const rel of requeridos) {
  const f = join(DIST, rel);
  check(existsSync(f) && statSync(f).size > 0, `existe ${rel}`);
  check(precache.has(rel), `precache incluye ${rel}`);
  const pub = join(ROOT, 'public', rel);
  if (existsSync(pub) && existsSync(f)) check(readFileSync(pub).equals(readFileSync(f)), `${rel} idéntico a public/`);
}

const assets = existsSync(join(DIST, 'assets')) ? readdirSync(join(DIST, 'assets')) : [];
const fuentes = assets.filter((a) => a.endsWith('.woff2'));
check(fuentes.length >= 5, `fuentes woff2 locales: ${fuentes.length} (esperadas ≥ 5)`);
for (const f of fuentes) check(precache.has(`assets/${f}`), `precache incluye assets/${f}`);
const js = assets.filter((a) => a.endsWith('.js'));
check(js.length >= 1 && js.every((a) => precache.has(`assets/${a}`)), 'todos los JS del bundle precacheados');
const mp4Extra = existsSync(join(DIST, 'media')) ? readdirSync(join(DIST, 'media')).filter((f) => f.endsWith('.mp4')).sort() : [];
const mp4Esperados = ['buenos_dias.mp4', 'flexion.mp4', 'marcha.mp4', 'plancha.mp4', 'puente_gluteo.mp4', 'sentadilla.mp4', 'zancada-atras.mp4'];
check(JSON.stringify(mp4Extra) === JSON.stringify(mp4Esperados), `exactamente 7 MP4 en dist/media (${mp4Extra.join(', ')})`);
const introFiles = existsSync(join(DIST, 'intro')) ? readdirSync(join(DIST, 'intro')).sort() : [];
check(JSON.stringify(introFiles) === JSON.stringify(['intro-a.mp4', 'intro-a.webp', 'intro-b.mp4', 'intro-b.webp']), `dist/intro: exactamente 2 MP4 + 2 pósteres (${introFiles.join(', ')})`);

// Manifiesto aprobado de los medios nuevos: bytes y SHA-256 exactos (MP4 y póster).
const approvedMedia = {
  'media/plancha.mp4': [257005, '112c0cd768de8b8bff228ae65a01ef19f3511950419f03dd3cd3ec0abd0b26d4'],
  'media/posters/plancha.webp': [null, '1b662ca92bc39a1f0aa2f1f067648f15d0fcb08e93f9e5ac1151b752c9ca716a'],
  'media/buenos_dias.mp4': [396623, '0ed1887472322feead0454ccbd5258fe90e23c5de35fce0b997d0e5d1a445fca'],
  'media/posters/buenos_dias.webp': [null, '676de31eb549fb4701a812e00381cdda6994c95dceffb0905595295c2c1605c0'],
  'media/puente_gluteo.mp4': [262850, '75aefe1025be7fc0155ff280f244da157aac5349d33a829c157a102b9057355f'],
  'media/posters/puente_gluteo.webp': [null, 'e99f787ac564a508b6d9e8194733ec7cd61767d04e0a3cda94d0c03de65091e3'],
  'intro/intro-a.mp4': [687048, '8a52ad35caebb98f3ccd4a13795bf02d6f2645934785c77e7eda38d8a3be8e0e'],
  'intro/intro-a.webp': [null, 'ad03cd8fdf4513a398724f7f013676d15d3ec6fa028416199159a6fabbeeee82'],
  'intro/intro-b.mp4': [665396, '2135f6bdf3b89212f67d0c28a830140d61e188a440a85f5ffe65ef7c750faca9'],
  'intro/intro-b.webp': [null, 'b66b157fe45a813a33a8dfe3a21d476bd0dea2a53f261b9b0958545652db37cc'],
};
for (const [rel, [bytes, hash]] of Object.entries(approvedMedia)) {
  const path = join(DIST, rel);
  if (!existsSync(path)) continue; // la ausencia ya se señala en requeridos
  const data = readFileSync(path);
  if (bytes !== null) check(data.length === bytes, `${rel}: ${bytes} bytes aprobados`);
  check(data.length < 3 * 1024 * 1024, `${rel}: dentro del límite de precache`);
  check(createHash('sha256').update(data).digest('hex') === hash, `${rel}: SHA-256 aprobado`);
}

const approvedMusic = {
  'tactical.mp3': [1439969, '48ead8dccb86687ea2fe14b819c0f73abc417b92e3e5c2892316d4007e0af84e'],
  'epic.mp3': [2161415, '2c94784acea487cf5da9def5c78e132c2a59b959035ec954552f0f272e7b441e'],
  'metal.mp3': [530923, 'a5d3605652778486ce8a771337781d2b298bfbc7494df4cf0cfbf9d60167c034'],
};
const musicFiles = existsSync(join(DIST, 'music')) ? readdirSync(join(DIST, 'music')).filter((f) => f.endsWith('.mp3')).sort() : [];
check(JSON.stringify(musicFiles) === JSON.stringify(Object.keys(approvedMusic).sort()), 'exactamente las tres pistas MP3 aprobadas');
for (const [file, [bytes, hash]] of Object.entries(approvedMusic)) {
  const path = join(DIST, 'music', file);
  if (!existsSync(path)) continue; // la ausencia ya se señala en requeridos
  const data = readFileSync(path);
  check(data.length === bytes && data.length < 3 * 1024 * 1024, `${file}: tamaño aprobado y dentro del límite de precache`);
  check(createHash('sha256').update(data).digest('hex') === hash, `${file}: SHA-256 aprobado`);
}

for (const m of ok) console.log(`ok   ${m}`);
for (const m of fallos) console.log(`FAIL ${m}`);
console.log(fallos.length ? `FAIL: ${fallos.length} comprobaciones` : `OK: ${ok.length} comprobaciones (${DIST})`);
process.exit(fallos.length ? 1 : 0);
