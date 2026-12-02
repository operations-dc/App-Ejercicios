#!/usr/bin/env node
// Inventario de solo lectura de las frases habladas (inglés) de los ciclos 1 y 2.
// No genera audio, no llama a proveedores y no escribe archivos: solo imprime por stdout.
// Uso: node scripts/voice-lines.mjs [--json]
//
// Supuesto de «usos»: cada misión se hace una vez, completa, con la voz activada y sin
// navegar con Anterior/Siguiente. El ciclo 3+ repite exactamente el ciclo 2.
import { workoutFor } from '../src/data/plan.js';
import { buildSteps } from '../src/lib/session.js';
import { EXERCISES } from '../src/data/exercises.js';
import { LINES } from '../src/data/speech-en.js';

// Misma lógica de anuncio que src/screens/Session.jsx (prep/rest/work, cambio de lado, cierre).
function linesFor(dia, ciclo) {
  const out = [];
  for (const s of buildSteps(workoutFor(dia, ciclo))) {
    if (s.kind === 'prep') out.push(['prep', LINES.prep(s.exId)]);
    else if (s.kind === 'rest') out.push(['rest', LINES.rest(s.exId)]);
    else {
      out.push(['work', LINES.work(s.exId, s.secs)]);
      if (EXERCISES[s.exId].lados) out.push(['side', LINES.side()]);
    }
  }
  out.push(['done', LINES.done()]);
  return out;
}

const inventario = new Map(); // texto -> { categoria, usos, ciclos:Set }
for (const ciclo of [1, 2]) {
  for (let dia = 1; dia <= 28; dia++) {
    for (const [categoria, texto] of linesFor(dia, ciclo)) {
      const e = inventario.get(texto) || { categoria, usos: 0, ciclos: new Set() };
      e.usos++;
      e.ciclos.add(ciclo);
      inventario.set(texto, e);
    }
  }
}

const filas = [...inventario.entries()]
  .map(([texto, e]) => ({ categoria: e.categoria, texto, caracteres: texto.length, usos: e.usos, ciclos: [...e.ciclos] }))
  .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.texto.localeCompare(b.texto));

const resumen = {
  frasesUnicas: filas.length,
  caracteresUnicos: filas.reduce((s, f) => s + f.caracteres, 0),
  usosTotales: filas.reduce((s, f) => s + f.usos, 0),
  porCategoria: Object.fromEntries(
    ['prep', 'work', 'rest', 'side', 'done'].map((c) => [c, filas.filter((f) => f.categoria === c).length]),
  ),
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ resumen, filas }, null, 2));
} else {
  console.log('categoria\tusos\tcars\tciclos\ttexto');
  for (const f of filas) console.log(`${f.categoria}\t${f.usos}\t${f.caracteres}\t${f.ciclos.join('+')}\t${f.texto}`);
  console.log(`\nResumen: ${JSON.stringify(resumen)}`);
  console.log('Solo inventario: no se ha generado ni sustituido audio.');
}
