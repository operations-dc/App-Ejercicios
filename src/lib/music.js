// Banda sonora local CC0. Un único AudioContext compartido con voz/pitidos.
// La selección pertenece al paso, no al ciclo de vida de React ni a la carga del MP3.
import { getCtx } from './audio.js';

export const TRACKS = ['tactical', 'epic', 'metal'];
const BASE = import.meta.env?.BASE_URL || '/';
const FADE = 0.35;
const LEVELS = { work: 0.60, warm: 0.28, rest: 0.18, calm: 0.15 };
// El redoble conserva el sobre publicado, independiente del refuerzo de las pistas.
const CUE_LEVELS = { work: 0.28, warm: 0.13, rest: 0.085, calm: 0.07 };

export class ShuffleBag {
  constructor(random = Math.random) {
    this.random = random;
    this.bag = [];
    this.last = null;
  }

  next() {
    if (!this.bag.length) {
      this.bag = [...TRACKS];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      // También entre bolsas: intercambiar, no descartar una pista.
      if (this.bag[0] === this.last) [this.bag[0], this.bag[1]] = [this.bag[1], this.bag[0]];
    }
    this.last = this.bag.shift();
    return this.last;
  }
}

export class Music {
  constructor({ context = getCtx, fetcher = (...args) => fetch(...args), random = Math.random } = {}) {
    this.context = context;
    this.fetcher = fetcher;
    this.random = random;
    this.buffers = new Map();
    this.pending = new Map();
    this.retiring = new Set();
    this.cues = new Set();
    this.generation = 0;
    this.playing = false;
    this.ducked = false;
    this.level = 'warm';
    this.selected = null;
    this.active = null;
    this.loading = null;
    this.error = null;
  }

  // Rellenar por orden hace que Anterior/Siguiente restaure la misma pista y que un
  // descanso lleve la de SU trabajo anterior, incluso si se llega navegando hacia atrás.
  // El índice (no exId) distingue las rondas. No se guarda nada en localStorage.
  setStep({ session, steps, index, level, suave = false }) {
    if (this.session !== session) {
      this.stop(0);
      this.flush();
      this.session = session;
      this.choices = [];
      this.bag = new ShuffleBag(this.random);
      this.selected = null;
      this.index = null;
      this.ducked = false;
    }
    if (this.index !== index) this.clearCues();
    this.index = index;
    for (let i = this.choices.length; i <= index; i++) {
      const previous = this.choices[i - 1];
      this.choices.push(steps[i].kind === 'work' || !previous ? this.bag.next() : previous);
    }
    const next = this.choices[index];
    this.suave = suave;
    this.setLevel(level);
    if (next === this.selected) return;
    this.selected = next;
    this.error = null;
    this.invalidate();
    if (this.playing && this.active?.track !== next) this.loadSelected();
  }

  setLevel(level) {
    this.level = level;
    this.updateGain();
  }

  targetGain() {
    const base = LEVELS[this.level] ?? LEVELS.calm;
    return Math.min(base, this.suave ? 0.22 : base) * (this.ducked ? 0.3 : 1);
  }

  targetCueGain() {
    const base = CUE_LEVELS[this.level] ?? CUE_LEVELS.calm;
    return Math.min(base, this.suave ? 0.1 : base) * (this.ducked ? 0.3 : 1);
  }

  updateGain() {
    if (!this.master || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    for (const [bus, target] of [[this.master, this.targetGain()], [this.cueMaster, this.targetCueGain()]]) {
      bus.gain.cancelScheduledValues(t);
      bus.gain.setTargetAtTime(target, t, this.ducked ? 0.05 : 0.12);
    }
  }

  duck(on) {
    // Recordar incluso durante decode/pista nueva: la voz no recupera volumen al cambiar.
    this.ducked = on;
    this.updateGain();
  }

  start({ bpm = 124 } = {}) {
    const ctx = this.context();
    // Nunca resume aquí; solo la reconciliación de Session tras un gesto/visibilidad.
    if (!ctx || ctx.state !== 'running' || !this.selected) {
      this.flush();
      return;
    }
    if (this.playing && this.ctx === ctx) {
      if (!this.loading && this.active?.track !== this.selected && !this.error) this.loadSelected();
      return;
    }
    this.flush();
    this.ctx = ctx;
    this.stepDur = 60 / bpm / 4;
    this.master = ctx.createGain();
    this.master.gain.value = this.targetGain();
    this.master.connect(ctx.destination);
    this.cueMaster = ctx.createGain();
    this.cueMaster.gain.value = this.targetCueGain();
    this.cueMaster.connect(ctx.destination);
    this.playing = true;
    this.stateChange = () => {
      if (ctx.state !== 'running') this.flush();
    };
    ctx.addEventListener('statechange', this.stateChange);
    this.loadSelected();
  }

  invalidate() {
    ++this.generation;
    this.loading?.controller.abort();
    this.loading = null;
  }

  async loadSelected() {
    const ctx = this.ctx;
    if (!this.playing || ctx.state !== 'running') {
      this.flush();
      return;
    }
    const track = this.selected;
    this.invalidate();
    this.error = null;
    const generation = this.generation;
    const controller = new AbortController();
    const request = { controller, track };
    this.loading = request;
    const valid = () => this.playing && this.ctx === ctx && ctx.state === 'running' &&
      this.generation === generation && this.selected === track && !controller.signal.aborted;
    try {
      let buffer = this.buffers.get(track);
      if (!buffer) {
        // Solo rutas cerradas de esta app; redirect:error evita seguir una redirección externa.
        const response = await this.fetcher(`${BASE}music/${track}.mp3`, { signal: controller.signal, redirect: 'error' });
        if (!valid()) return;
        if (!response.ok) throw new Error(`music HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        if (!valid()) return;
        buffer = await ctx.decodeAudioData(bytes);
        if (!valid()) return; // decode no es cancelable; jamás resucita una sesión vieja
        if (!Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('music buffer vacío');
        this.buffers.set(track, buffer);
      }
      if (!valid()) return;
      this.loading = null;
      this.transition(track, buffer);
    } catch {
      if (!valid()) return;
      this.loading = null;
      this.error = track;
      // Fallar en silencio, sin sintetizador ni solicitudes alternativas/remotas.
      if (this.active) this.retire(this.active, FADE);
      this.active = null;
    } finally {
      if (this.loading === request) this.loading = null;
    }
  }

  transition(track, buffer) {
    if (!this.playing || this.ctx.state !== 'running') return;
    // Navegación rápida: como máximo una saliente + una entrante, no cadenas de fades.
    for (const voice of [...this.retiring]) this.release(voice);
    const old = this.active;
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = buffer.duration;
    source.connect(gain).connect(this.master);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE);
    const voice = { source, gain, track, started: ctx.currentTime, released: false };
    source.onended = () => this.release(voice);
    this.active = voice;
    // Siempre desde el inicio aprobado; nada de seeks aleatorios durante el ejercicio.
    try {
      source.start(ctx.currentTime, 0);
    } catch (error) {
      this.release(voice);
      this.active = old;
      throw error;
    }
    if (old) this.retire(old, FADE);
  }

  defer(fn, seconds) {
    const id = setTimeout(() => {
      this.pending.delete(id);
      fn();
    }, seconds * 1000 + 50);
    this.pending.set(id, fn);
    return id;
  }

  release(voice) {
    if (voice.released) return;
    voice.released = true;
    if (voice.timer !== undefined) {
      clearTimeout(voice.timer);
      this.pending.delete(voice.timer);
    }
    voice.source.onended = null;
    try { voice.source.stop(); } catch { /* ya terminado */ }
    voice.source.disconnect();
    voice.gain.disconnect();
    this.retiring.delete(voice);
    if (this.active === voice) this.active = null;
  }

  retire(voice, fade) {
    if (voice.released) return;
    if (this.active === voice) this.active = null;
    if (!fade || this.ctx.state !== 'running') return this.release(voice);
    this.retiring.add(voice);
    const now = this.ctx.currentTime;
    // Nuestro sobre es lineal y conocido (no AudioParam.value, que no refleja rampas).
    const value = Math.min(1, Math.max(0, (now - voice.started) / FADE));
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(value, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + fade);
    voice.source.stop(now + fade);
    voice.timer = this.defer(() => this.release(voice), fade);
  }

  stop(fade = FADE) {
    if (!this.playing && !this.master && !this.cueMaster && fade > 0) return;
    this.invalidate();
    this.playing = false;
    this.clearCues();
    // Los cues se cortan ya; solo las pistas conservan su fade de salida.
    this.cueMaster?.disconnect();
    this.cueMaster = null;
    if (!this.ctx) return;
    for (const voice of [...this.retiring]) this.release(voice);
    if (this.active) this.retire(this.active, Math.max(0, Math.min(FADE, fade)));
    const master = this.master;
    this.master = null;
    const ctx = this.ctx;
    const listener = this.stateChange;
    const disconnect = () => {
      master?.disconnect();
      ctx.removeEventListener('statechange', listener);
      if (this.stateChange === listener) this.stateChange = null;
    };
    if (master) {
      // Conservar la guarda también durante el fade de salida: si el reloj se congela,
      // desconectar ya, no dejar una cola que pueda sonar al reanudar.
      if (this.retiring.size) this.defer(disconnect, FADE);
      else disconnect();
    } else if (!this.retiring.size) disconnect();
  }

  // pagehide, cambio de sesión y reanudación rápida: sin nodos ni timers residuales.
  flush() {
    this.stop(0);
    for (const [id, fn] of [...this.pending]) {
      clearTimeout(id);
      this.pending.delete(id);
      fn();
    }
  }

  clearCues() {
    for (const cue of [...this.cues]) cue.cleanup();
  }

  // Un buffer corto de percusión, no otra banda musical. Se corta entero, incluidos
  // sus golpes futuros, al pausar/interrumpir (guarda R1).
  roll() {
    if (!this.playing || this.ctx.state !== 'running' || !this.cueMaster) return;
    this.clearCues();
    const ctx = this.ctx;
    const duration = this.stepDur * 15 + 0.12;
    const buffer = ctx.createBuffer(1, Math.ceil(duration * ctx.sampleRate), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let hit = 0; hit < 16; hit++) {
      const start = Math.round(hit * this.stepDur * ctx.sampleRate);
      const length = Math.floor(0.1 * ctx.sampleRate);
      const volume = 0.04 + 0.1 * hit / 15;
      for (let j = 0; j < length && start + j < data.length; j++) {
        const t = j / ctx.sampleRate;
        data[start + j] += volume * Math.exp(-t * 55) *
          ((Math.random() * 2 - 1) * 0.7 + Math.sin(2 * Math.PI * 190 * t) * 0.3);
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.cueMaster);
    const cue = { source, cleanup: () => {
      source.onended = null;
      try { source.stop(); } catch { /* ya terminado */ }
      source.disconnect();
      this.cues.delete(cue);
    } };
    this.cues.add(cue);
    source.onended = cue.cleanup;
    source.start(ctx.currentTime + 0.02);
    source.stop(ctx.currentTime + 0.02 + duration);
    this.rolls = (this.rolls || 0) + 1;
  }

  stats() {
    return {
      playing: this.playing,
      interval: false,
      pendingTimeouts: this.pending.size,
      sources: (this.active ? 1 : 0) + this.retiring.size,
      cues: this.cues.size,
      loading: !!this.loading,
      track: this.selected,
      activeTrack: this.active?.track ?? null,
      level: this.level,
      gain: this.targetGain(),
      error: this.error,
    };
  }
}

export const music = new Music();
