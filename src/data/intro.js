// Intro previa a la misión: dos clips locales (8,1 s, voz en inglés) que se alternan A/B en
// cada lanzamiento de misión dentro de la app abierta. Módulo PURO (sin import.meta ni DOM):
// rutas relativas a la base; el componente les antepone import.meta.env.BASE_URL.
// Nada de esto se guarda: ni en `reto28.v1` ni en ninguna otra clave.

export const INTRO_CLIPS = Object.freeze([
  Object.freeze({
    id: 'intro-a',
    src: 'intro/intro-a.mp4',
    poster: 'intro/intro-a.webp',
    duration: 8.1,
    en: "Ready? Stay focused. One rep at a time. Let's go.",
    es: '¿Listo? Mantén la concentración. Repetición a repetición. ¡Vamos!',
  }),
  Object.freeze({
    id: 'intro-b',
    src: 'intro/intro-b.mp4',
    poster: 'intro/intro-b.webp',
    duration: 8.1,
    en: 'New mission, same discipline. Give me your best today.',
    es: 'Nueva misión, la misma disciplina. Dame lo mejor de ti hoy.',
  }),
]);

// n = número de lanzamientos previos en esta apertura de la app (0, 1, 2…): A, B, A, B…
// Valores no válidos (negativos, decimales, NaN) se tratan como 0: nunca lanza.
export function introForLaunch(n) {
  const i = Number.isInteger(n) && n >= 0 ? n % INTRO_CLIPS.length : 0;
  return INTRO_CLIPS[i];
}

// Sin progreso real de reproducción en este plazo, tanto al cargar como tras arrancar,
// se ofrece «Reproducir intro». No arranca la misión: solo lo hace un toque del usuario.
export const INTRO_LOAD_TIMEOUT_MS = 5000;

// Una posición positiva no demuestra avance: eventos repetidos/obsoletos no cuentan.
export const introHasProgress = (previous, current) => Number.isFinite(previous) && Number.isFinite(current) && current > previous;

// Fases:
//   idle     movimiento reducido: póster + botón, sin reproducción automática
//   loading  se intentó reproducir y aún no hay progreso observado
//   playing  el tiempo del vídeo avanza
//   blocked  el navegador rechazó play() (autoplay bloqueado)
//   stalled  sin progreso tras INTRO_LOAD_TIMEOUT_MS
//   paused   pausa no pedida o página oculta (no se reanuda sola)
//   ended    terminó: el usuario pulsa «Empezar misión» (desbloqueo de audio en iOS)
//   error    vídeo ausente o con error: póster/texto y «Empezar misión»
//   closed   terminal: entrega a la sesión o vuelta al briefing; ignora eventos tardíos
export const initialIntro = (reduceMotion) => ({ phase: reduceMotion ? 'idle' : 'loading' });

const PLAY_FROM = new Set(['idle', 'blocked', 'stalled', 'paused', 'ended', 'loading']);

export function introReducer(state, ev) {
  const p = state.phase;
  if (p === 'closed') return state; // eventos obsoletos tras la entrega: sin efecto
  const to = (phase) => (phase === p ? state : { phase });
  switch (ev?.type) {
    case 'close':
      return to('closed');
    case 'error':
      return to('error');
    case 'play': // gesto del usuario: reproducir / repetir
      return PLAY_FROM.has(p) ? to('loading') : state;
    case 'progress':
      return p === 'loading' ? to('playing') : state;
    case 'blocked':
      return p === 'loading' || p === 'playing' ? to('blocked') : state;
    case 'timeout':
      return p === 'loading' || p === 'playing' ? to('stalled') : state;
    case 'hidden':
      return p === 'loading' || p === 'playing' || p === 'stalled' ? to('paused') : state;
    case 'pause':
      return p === 'loading' || p === 'playing' ? to('paused') : state;
    case 'ended':
      return p === 'playing' || p === 'loading' ? to('ended') : state;
    default:
      return state;
  }
}

// Derivados de presentación (también probados en unidad).
export const introView = (phase) => ({
  showPlay: phase === 'idle' || phase === 'blocked' || phase === 'stalled' || phase === 'paused',
  showReplay: phase === 'ended',
  showSkip: phase !== 'ended' && phase !== 'error' && phase !== 'closed',
  showStart: phase === 'ended' || phase === 'error',
  busy: phase === 'loading',
});
