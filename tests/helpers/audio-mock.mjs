// Web Audio, speechSynthesis y wakeLock sintéticos. Prueban LÓGICA, no sonido.

class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.calls = [];
  }
  setValueAtTime(v, t) { this.calls.push(['set', v, t]); this.value = v; }
  exponentialRampToValueAtTime(v, t) { this.calls.push(['exp', v, t]); }
  linearRampToValueAtTime(v, t) { this.calls.push(['lin', v, t]); }
  setTargetAtTime(v, t, k) { this.calls.push(['target', v, t, k]); }
  cancelScheduledValues(t) { this.calls.push(['cancel', t]); }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outputs = [];
    this.disconnected = 0;
    ctx.nodes.push(this);
  }
  connect(n) { this.outputs.push(n); return n; }
  disconnect() { this.disconnected++; this.outputs = []; }
}

class FakeSource extends FakeNode {
  constructor(ctx, kind) {
    super(ctx, kind);
    this.frequency = new FakeParam(440);
    this.detune = new FakeParam(0);
    this.type = 'sine';
  }
  start(when, offset) {
    this.offset = offset;
    this.ctx.starts.push({ node: this, kind: this.kind, when: when ?? null, at: this.ctx.currentTime, state: this.ctx.state });
  }
  stop(when) { this.stopAt = when; }
}

// resumeMode: 'ok' | 'reject' | 'throw' | 'pending' | 'noop'
export class FakeAudioContext {
  constructor() {
    FakeAudioContext.instances.push(this);
    this.state = FakeAudioContext.initialState;
    this.currentTime = 0;
    this.sampleRate = 100; // pequeño: createBuffer rellena sampleRate muestras
    this.resumeMode = FakeAudioContext.resumeMode;
    this.resumeCalls = 0;
    this.nodes = [];
    this.starts = [];
    this.listeners = new Map();
    this.destination = { kind: 'destination' };
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  setState(s) {
    this.state = s;
    for (const fn of this.listeners.get('statechange') || []) fn();
  }
  resume() {
    this.resumeCalls++;
    switch (this.resumeMode) {
      case 'throw': throw new Error('resume síncrono fallido');
      case 'reject': return Promise.reject(new Error('resume rechazado'));
      case 'pending': return new Promise(() => {});
      case 'noop': return Promise.resolve();
      default:
        this.state = 'running'; // sin statechange: tryResume debe notificar igualmente
        return Promise.resolve();
    }
  }
  createOscillator() { return new FakeSource(this, 'osc'); }
  createBufferSource() { return new FakeSource(this, 'buffer'); }
  createGain() { const n = new FakeNode(this, 'gain'); n.gain = new FakeParam(1); return n; }
  createBiquadFilter() { const n = new FakeNode(this, 'filter'); n.frequency = new FakeParam(350); return n; }
  createDynamicsCompressor() {
    const n = new FakeNode(this, 'comp');
    n.threshold = new FakeParam(-24);
    n.ratio = new FakeParam(12);
    return n;
  }
  createBuffer(_ch, len, rate = this.sampleRate) {
    const d = new Float32Array(len);
    return { duration: len / rate, getChannelData: () => d };
  }
  decodeAudioData(bytes) {
    return Promise.resolve({ duration: 72, bytes });
  }
}
FakeAudioContext.instances = [];
FakeAudioContext.initialState = 'suspended';
FakeAudioContext.resumeMode = 'ok';

export class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.lang = '';
    this.voice = null;
    this.rate = 1;
  }
}

export function fakeSpeech(voices = []) {
  const s = {
    voices,
    spoken: [],
    cancels: 0,
    listeners: {},
    speakThrows: false,
    getVoices: () => s.voices,
    speak(u) {
      if (s.speakThrows) throw new Error('speak sintético fallido');
      s.spoken.push(u);
    },
    cancel() { s.cancels++; },
    addEventListener(t, fn) { s.listeners[t] = fn; },
  };
  return s;
}

// Instala window/navigator/SpeechSynthesisUtterance mínimos. Devuelve los mocks.
export function installAudioEnv({ voices = [], audio = true, webkitOnly = false, wakeLock = null, audioSession = false } = {}) {
  FakeAudioContext.instances = [];
  FakeAudioContext.initialState = 'suspended';
  FakeAudioContext.resumeMode = 'ok';
  const speech = fakeSpeech(voices);
  const win = { speechSynthesis: speech };
  if (audio) win[webkitOnly ? 'webkitAudioContext' : 'AudioContext'] = FakeAudioContext;
  const nav = { vibrate: () => true };
  if (wakeLock) nav.wakeLock = wakeLock;
  if (audioSession) nav.audioSession = { type: 'auto' };
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  return { speech, win, nav };
}

// wakeLock controlable: cada request queda pendiente hasta resolveNext().
export function fakeWakeLock() {
  const pending = [];
  const locks = [];
  return {
    pending,
    locks,
    request() {
      return new Promise((resolve) => {
        pending.push(() => {
          const l = {
            released: false,
            listeners: {},
            release() { l.released = true; l.listeners.release?.(); return Promise.resolve(); },
            addEventListener(t, fn) { l.listeners[t] = fn; },
          };
          locks.push(l);
          resolve(l);
        });
      });
    },
    resolveNext() { pending.shift()?.(); },
  };
}

let n = 0;
export const freshAudioModule = () => import(`../../src/lib/audio.js?case=${++n}`);
export const tick = () => new Promise((r) => setImmediate(r));
