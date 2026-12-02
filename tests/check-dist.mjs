#!/usr/bin/env node
// Comprueba un build ya generado (dist/) sin modificarlo. Sin dependencias.
// Uso:  node tests/check-dist.mjs [--base /App-Ejercicios/] [--dist ruta]
// Salida: 0 correcto · 1 fallo · 2 no ejecutado (falta dist/).
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  'img/instructor.webp',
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
const mp4Extra = existsSync(join(DIST, 'media')) ? readdirSync(join(DIST, 'media')).filter((f) => f.endsWith('.mp4')) : [];
check(mp4Extra.length === 4, `exactamente 4 MP4 en dist/media (${mp4Extra.length})`);

for (const m of ok) console.log(`ok   ${m}`);
for (const m of fallos) console.log(`FAIL ${m}`);
console.log(fallos.length ? `FAIL: ${fallos.length} comprobaciones` : `OK: ${ok.length} comprobaciones (${DIST})`);
process.exit(fallos.length ? 1 : 0);
