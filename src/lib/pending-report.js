// Parte pendiente (R2): misión terminada cuyo parte aún no se ha guardado.
// Vive como campo opcional `parte` dentro de `reto28.v1` (sin versión ni clave nuevas):
//   { dia, ciclo, fecha, duracionSeg, testigo: { historial, completados } }
// - fecha: día local en que terminó la misión (es la que se registra, aunque se guarde después).
// - testigo: longitud del historial y misiones cumplidas al terminar. Si una versión anterior
//   (que ignora y conserva `parte`) guarda otra misión, reinicia o cambia de nivel, el testigo
//   deja de coincidir y el parte se descarta en vez de resucitar o duplicar una entrada.
// Funciones puras: no leen ni escriben almacenamiento.

const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const esDia = (v) => Number.isInteger(v) && v >= 1 && v <= 28;
const esFecha = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const SENSACIONES = ['facil', 'bien', 'duro'];

const clavesCumplidas = (completados) =>
  Object.keys(completados || {})
    .map(Number)
    .sort((a, b) => a - b);

const testigoDe = (state) => ({ historial: state.historial.length, completados: clavesCumplidas(state.completados) });

// La duración sigue la política existente: finita, aunque sea 0 o negativa si cambió el reloj.
export function crearParte(state, workout, duracionSeg, fecha) {
  return {
    dia: workout.dia,
    ciclo: workout.ciclo,
    fecha,
    duracionSeg: Number.isFinite(duracionSeg) ? duracionSeg : 0,
    testigo: testigoDe(state),
  };
}

// `state` debe estar ya normalizado (historial, completados y ciclo válidos).
export function validarParte(parte, state) {
  if (!esObjeto(parte) || !esObjeto(parte.testigo)) return false;
  const { dia, ciclo, fecha, duracionSeg, testigo } = parte;
  if (!esDia(dia) || ciclo !== state.ciclo || !esFecha(fecha) || !Number.isFinite(duracionSeg)) return false;
  // Misma regla de desbloqueo que la Base: no se puede haber terminado una misión bloqueada.
  if (dia > 1 && !state.completados[dia - 1] && !state.completados[dia]) return false;
  const actual = testigoDe(state);
  return (
    testigo.historial === actual.historial &&
    Array.isArray(testigo.completados) &&
    testigo.completados.length === actual.completados.length &&
    testigo.completados.every((d, i) => d === actual.completados[i])
  );
}

// Estado siguiente al guardar el parte: una entrada nueva con la fecha de fin, la primera
// finalización de la misión se conserva y `parte` desaparece en el mismo objeto (una escritura).
// Devuelve null si no hay un parte válido que guardar.
export function completarParte(state, sensacion) {
  const { parte, ...resto } = state;
  if (!validarParte(parte, state)) return null;
  const registro = {
    fecha: parte.fecha,
    duracionSeg: parte.duracionSeg,
    sensacion: SENSACIONES.includes(sensacion) ? sensacion : null,
  };
  return {
    ...resto,
    completados: { ...state.completados, [parte.dia]: state.completados[parte.dia] || registro },
    historial: [...state.historial, { ...registro, ciclo: parte.ciclo, dia: parte.dia }],
  };
}
