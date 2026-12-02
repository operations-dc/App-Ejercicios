// Capa de datos. Todo vive en localStorage del dispositivo.
// Aislada aquí para poder migrar a un backend (p. ej. Supabase) sin tocar la UI.
import { validarParte } from './pending-report.js';

const KEY = 'reto28.v1';

export const OBJETIVOS = {
  forma: 'Estar en forma',
  peso: 'Perder peso',
  fuerza: 'Ganar fuerza',
};

const empty = () => ({
  version: 1,
  perfil: { objetivo: 'forma', pesoKg: null },
  ciclo: 1,
  completados: {}, // { [dia]: { fecha, duracionSeg, sensacion } } del ciclo actual
  historial: [], // [{ fecha, ciclo, dia, duracionSeg, sensacion }]
  pesos: [], // [{ fecha, kg }]
  ajustes: { musica: 'app', voz: true }, // musica: 'app' | 'propia' | 'off'
});

const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const esClave = (tabla) => (v) => typeof v === 'string' && Object.keys(tabla).includes(v);
const esCiclo = (v) => Number.isSafeInteger(v) && v >= 1;
const esDia = (v) => Number.isInteger(v) && v >= 1 && v <= 28;
const esKg = (v) => Number.isFinite(v) && v >= 20 && v <= 300; // mismos límites que los formularios
const esFecha = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; // descarta p. ej. 30 de febrero
};

// Campos opcionales de un registro. La duración se mide con el reloj del dispositivo:
// puede ser 0 o incluso negativa si el reloj cambió. La sensación puede quedar sin elegir (null).
const OPCIONALES = {
  duracionSeg: Number.isFinite,
  sensacion: (v) => v === null || ['facil', 'bien', 'duro'].includes(v),
};

// Completa los valores que faltan y conserva todo lo válido, incluidos campos desconocidos.
// `errores` enumera lo descartado: la carga lo tolera; la importación lo rechaza.
function normalizar(data) {
  const base = empty();
  const errores = [];

  const grupo = (nombre, reglas) => {
    if (data[nombre] === undefined) return base[nombre];
    if (!esObjeto(data[nombre])) {
      errores.push(nombre);
      return base[nombre];
    }
    const out = { ...base[nombre], ...data[nombre] };
    for (const [campo, ok] of Object.entries(reglas)) {
      if (ok(out[campo])) continue;
      errores.push(`${nombre}.${campo}`);
      out[campo] = base[nombre][campo];
    }
    return out;
  };

  // Sin los campos obligatorios no hay registro; un opcional dañado se quita sin perder el resto.
  const fila = (ruta, valor, obligatorios, opcionales = {}) => {
    if (!esObjeto(valor) || !Object.entries(obligatorios).every(([campo, ok]) => ok(valor[campo]))) {
      errores.push(ruta);
      return [];
    }
    const out = { ...valor };
    for (const [campo, ok] of Object.entries(opcionales)) {
      if (out[campo] === undefined || ok(out[campo])) continue;
      errores.push(`${ruta}.${campo}`);
      delete out[campo];
    }
    return [out];
  };

  const lista = (nombre, obligatorios, opcionales) => {
    if (data[nombre] === undefined) return base[nombre];
    if (!Array.isArray(data[nombre])) {
      errores.push(nombre);
      return base[nombre];
    }
    return data[nombre].flatMap((v, i) => fila(`${nombre}[${i}]`, v, obligatorios, opcionales));
  };

  const completados = {};
  if (esObjeto(data.completados)) {
    for (const [dia, valor] of Object.entries(data.completados)) {
      const ruta = `completados.${dia}`;
      if (!esDia(Number(dia)) || String(Number(dia)) !== dia) errores.push(ruta);
      else for (const registro of fila(ruta, valor, { fecha: esFecha }, OPCIONALES)) completados[dia] = registro;
    }
  } else if (data.completados !== undefined) errores.push('completados');

  let { ciclo = base.ciclo } = data;
  if (!esCiclo(ciclo)) {
    errores.push('ciclo');
    ciclo = base.ciclo;
  }

  const state = {
    ...base,
    ...data,
    version: base.version,
    perfil: grupo('perfil', { objetivo: esClave(OBJETIVOS), pesoKg: (v) => v === null || esKg(v) }),
    ciclo,
    completados,
    historial: lista('historial', { fecha: esFecha, dia: esDia }, { ciclo: esCiclo, ...OPCIONALES }),
    pesos: lista('pesos', { fecha: esFecha, kg: esKg }),
    ajustes: grupo('ajustes', { musica: esClave(MUSICA), voz: (v) => typeof v === 'boolean' }),
  };
  // Parte pendiente (R2), opcional. Dañado o desfasado respecto al historial/campaña: no se
  // restaura y cuenta como dato descartado (el original se copia antes de reemplazarlo).
  if (state.parte !== undefined && !validarParte(state.parte, state)) {
    errores.push('parte');
    delete state.parte;
  }
  return { state, errores };
}

// Interpreta el texto guardado sin escribir nada.
// - danado: hay algo que no se puede conservar en el estado recuperado.
// - futura: lo escribió una versión posterior; no se interpreta ni se reemplaza automáticamente.
function leer(raw) {
  if (raw == null) return { state: empty(), danado: false, futura: false };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { state: empty(), danado: true, futura: false };
  }
  if (!esObjeto(data)) return { state: empty(), danado: true, futura: false };
  if (typeof data.version === 'number' && data.version > 1) return { state: empty(), danado: false, futura: true };
  const { state, errores } = normalizar(data);
  // La clave ya es v1: si solo falta `version`, se trata como dato antiguo válido.
  const versionValida = data.version === undefined || data.version === 1;
  return { state, danado: errores.length > 0 || !versionValida, futura: false };
}

// Si no se pudo leer al arrancar, el estado en memoria no representa lo guardado:
// el guardado automático no debe reemplazarlo aunque el almacenamiento vuelva.
let lecturaFallida = false;

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    lecturaFallida = false;
    return leer(raw).state;
  } catch {
    lecturaFallida = true;
    return empty();
  }
}

const claveRecuperacion = (n) => `${KEY}.recuperacion${n === 1 ? '' : `.${n}`}`;

// Guarda el texto original exacto en la primera clave libre, sin tocar copias anteriores.
// Lanza si no hay espacio; devuelve false si la copia no coincide al releerla.
function conservar(raw) {
  for (let n = 1; ; n++) {
    const clave = claveRecuperacion(n);
    const copia = localStorage.getItem(clave);
    if (copia === raw) return true;
    if (copia != null) continue;
    localStorage.setItem(clave, raw);
    return localStorage.getItem(clave) === raw;
  }
}

// Fallo ordinario del último guardado (p. ej. cuota llena). Distinto de los datos
// retenidos (lectura fallida / versión futura / dañado), que informa datosRetenidos().
// Solo un guardado correcto lo limpia.
let fallido = false;

export const guardadoFallido = () => fallido;

function guardar(state, confirmado) {
  try {
    const json = JSON.stringify(state);
    const raw = localStorage.getItem(KEY);
    const previo = leer(raw);
    if (!confirmado && (lecturaFallida || previo.futura)) return false;
    if (previo.danado || previo.futura || (lecturaFallida && raw != null)) {
      if (!conservar(raw)) return false; // sin copia del original no se reemplaza
    } else if (raw != null && JSON.stringify(previo.state) === json) {
      fallido = false;
      return true; // sin cambios: no se reescriben datos sanos solo para añadir valores por defecto
    }
    localStorage.setItem(KEY, json);
    lecturaFallida = false;
    fallido = false;
    return true;
  } catch {
    fallido = true;
    return false; // almacenamiento no disponible: la app sigue funcionando en memoria
  }
}

// Guardado automático. No devuelve nada: App lo usa dentro de un useEffect y lee guardadoFallido().
export function save(state) {
  guardar(state, false);
}

// Guardado inmediato con las mismas protecciones que el automático (no reemplaza datos de una
// versión futura ni tras una lectura fallida; copia y relee el original dañado antes de
// reemplazarlo). Indica si quedó guardado. Lo usan el parte pendiente y su guardado final.
export function saveNow(state) {
  return guardar(state, false);
}

// Reemplazo confirmado por el usuario (importar). Indica si quedó guardado.
export function replace(state) {
  return guardar(state, true);
}

// Originales conservados y, si sigue sin poder reemplazarse, el que está en la clave principal.
export function datosRetenidos() {
  const copias = [];
  let bloqueado = lecturaFallida;
  try {
    for (let n = 1; ; n++) {
      const copia = localStorage.getItem(claveRecuperacion(n));
      if (copia == null) break;
      copias.push(copia);
    }
    const raw = localStorage.getItem(KEY);
    const { danado, futura } = leer(raw);
    if (danado || futura) {
      bloqueado = true;
      if (!copias.includes(raw)) copias.push(raw);
    }
  } catch {
    bloqueado = true;
  }
  return { copias, bloqueado };
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Días consecutivos con al menos un entrenamiento, terminando hoy o ayer.
export const MUSICA = {
  app: 'Música de la app',
  propia: 'Uso mi música',
  off: 'Sin música',
};

export const MUSICA_CORTO = { app: 'De la app', propia: 'Mi música', off: 'Sin música' };

export function racha(historial) {
  const dias = new Set(historial.map((h) => h.fecha));
  const d = new Date();
  if (!dias.has(fmt(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (dias.has(fmt(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function descargar(texto, type, nombre) {
  const blob = new Blob([texto], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function exportJSON(state) {
  descargar(JSON.stringify(state, null, 2), 'application/json', `reto28-copia-${today()}.json`);
}

// Sin interpretar ni reformatear: el original puede no ser JSON válido.
export function exportOriginal(raw, n) {
  descargar(raw, 'text/plain', `reto28-original-${n}-${today()}.txt`);
}

// Valida el archivo completo sin modificar nada. Los campos que faltan toman su valor
// por defecto (salvo `version` y `completados`, ya obligatorios); lo inválido se rechaza.
export async function importJSON(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('No contiene JSON válido.');
  }
  if (!esObjeto(data)) throw new Error('No es una copia de seguridad de la app.');
  if (data.version !== 1) throw new Error('La versión de la copia no es compatible.');
  if (!esObjeto(data.completados)) throw new Error('Datos no válidos en: completados.');
  // Una copia nunca reabre un parte pendiente: se descarta antes de validar el resto.
  delete data.parte;
  const { state, errores } = normalizar(data);
  if (errores.length) {
    throw new Error(`Datos no válidos en: ${errores.slice(0, 3).join(', ')}${errores.length > 3 ? '…' : ''}.`);
  }
  return state;
}
