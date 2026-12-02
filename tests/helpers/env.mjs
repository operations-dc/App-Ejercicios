// Utilidades de test sin dependencias. Solo tocan globales del proceso de test.

export function setGlobal(name, value) {
  // Node define algunos de estos globales (navigator, localStorage) como accessors.
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

// Importa una instancia nueva del módulo (varios guardan estado). Sus imports internos
// sí se comparten dentro del proceso; `node --test` ejecuta cada archivo en uno distinto.
let n = 0;
export const fresh = (pathFromRoot) => import(new URL(`../../${pathFromRoot}?t=${++n}`, import.meta.url).href);

// localStorage falso: registra cada escritura y permite simular fallos.
export class FakeStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
    this.writes = [];
    this.failRead = () => false;
    this.failWrite = () => false;
    this.transform = (_key, value) => value; // simula una copia que no coincide al releerla
  }

  getItem(key) {
    if (this.failRead(key)) throw new Error('lectura simulada');
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    if (this.failWrite(key)) throw new Error('escritura simulada');
    this.writes.push(key);
    this.map.set(key, this.transform(key, String(value)));
  }

  removeItem(key) {
    this.writes.push(key);
    this.map.delete(key);
  }

  dump() {
    return Object.fromEntries(this.map);
  }
}

export async function freshStorage(initial) {
  const ls = new FakeStorage(initial);
  setGlobal('localStorage', ls);
  return { ls, store: await fresh('src/lib/storage.js') };
}

// Ejecuta fn con `new Date()` fijo en un instante LOCAL; el resto de Date no cambia.
export function atLocalTime(parts, fn) {
  const RealDate = Date;
  const fixed = new RealDate(...parts).getTime();
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(fixed);
    }

    static now() {
      return fixed;
    }
  }
  globalThis.Date = FixedDate;
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

// Sustituye setTimeout/setInterval para dispararlos a mano. Restaurar siempre con restore().
export function manualTimers() {
  const original = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };
  const timeouts = new Map();
  const intervals = new Map();
  let id = 0;
  globalThis.setTimeout = (fn, ms) => (timeouts.set(++id, { fn, ms }), id);
  globalThis.clearTimeout = (key) => timeouts.delete(key);
  globalThis.setInterval = (fn, ms) => (intervals.set(++id, { fn, ms }), id);
  globalThis.clearInterval = (key) => intervals.delete(key);
  return {
    timeouts,
    intervals,
    fireTimeouts() {
      for (const [key, { fn }] of [...timeouts]) {
        timeouts.delete(key);
        fn();
      }
    },
    tick() {
      for (const { fn } of [...intervals.values()]) fn();
    },
    restore() {
      Object.assign(globalThis, original);
    },
  };
}
