// localStorage sintético para tests de src/lib/storage.js. Sin datos reales.
// Hooks: failGet / failSet (clave → bool) y mangleSet (clave, valor → valor guardado).
export class FakeStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
    this.writes = [];
    this.failGet = () => false;
    this.failSet = () => false;
    this.mangleSet = (_k, v) => v;
  }
  getItem(k) {
    if (this.failGet(k)) throw new DOMException('lectura sintética fallida', 'SecurityError');
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failSet(k)) throw new DOMException('escritura sintética fallida', 'QuotaExceededError');
    this.writes.push(k);
    this.map.set(k, this.mangleSet(k, String(v)));
  }
  removeItem(k) {
    this.map.delete(k);
  }
  snapshot() {
    return Object.fromEntries(this.map);
  }
}

// Instala el almacenamiento en globalThis (Node ≥ 22 define un localStorage propio).
export function installStorage(storage) {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  return storage;
}

// Importación nueva del módulo (estado de módulo `lecturaFallida` aislado por caso).
let n = 0;
export const freshStorageModule = () => import(`../../src/lib/storage.js?case=${++n}`);

// Archivo mínimo compatible con importJSON (solo usa file.text()).
export const fakeFile = (text) => ({ text: async () => text });
