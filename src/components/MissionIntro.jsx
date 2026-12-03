import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { ScreenDialog } from './ui.jsx';
import { INTRO_LOAD_TIMEOUT_MS, initialIntro, introHasProgress, introReducer, introView } from '../data/intro.js';
import { introUrl } from '../data/media.js';
import { cancelSpeech, setAudioSession, unlockAudio } from '../lib/audio.js';

const RM_QUERY = '(prefers-reduced-motion: reduce)';
const pad2 = (n) => String(n).padStart(2, '0');

const STATUS = {
  idle: 'Movimiento reducido: la intro no se reproduce sola · toca «Reproducir intro» o salta',
  blocked: 'El navegador no inició la intro · toca «Reproducir intro» o salta',
  stalled: 'La intro dejó de avanzar · reprodúcela o empieza igualmente',
  paused: 'Intro en pausa · toca «Reproducir intro» o salta',
  ended: 'Intro terminada · pulsa «Empezar misión»',
  error: 'Intro no disponible · puedes empezar la misión igualmente',
};

// Pantalla breve previa a la misión (clip local de 8,1 s, voz del instructor en inglés).
// - Se monta ANTES que Session: ni reloj, ni pitidos, ni voz, ni música mientras se ve.
// - Respeta el ajuste Voz: con la voz desactivada el clip va silenciado (subtítulos visibles).
// - Si el navegador bloquea la reproducción, falla, no carga o hay movimiento reducido:
//   botón «Reproducir intro» visible; nunca carga infinita ni arranque automático.
// - Al terminar, la misión solo empieza con un toque («Empezar misión»): ese gesto desbloquea
//   el audio en iOS. «Saltar intro» también empieza al instante desde el gesto.
// - Entrega: vídeo silenciado, pausado y liberado y eventos tardíos invalidados ANTES de
//   unlockAudio() y de montar la sesión. No escribe nada en el almacenamiento.
export default function MissionIntro({ clip, workout, ajustes, onStart, onBack }) {
  const [reduce] = useState(() => !!window.matchMedia?.(RM_QUERY).matches);
  const [state, dispatch] = useReducer(introReducer, reduce, initialIntro);
  const [posterBroken, setPosterBroken] = useState(false);
  const phase = state.phase;
  const view = introView(phase);
  const sound = ajustes?.voz === true; // voz desactivada => intro sin sonido
  const src = introUrl(clip.src);
  const poster = introUrl(clip.poster);

  const ref = useRef(null);
  const startRef = useRef(null);
  const skipRef = useRef(null);
  const gen = useRef(0); // invalida promesas de play() y eventos obsoletos
  const closed = useRef(false); // entrega o vuelta ya hechas: todo lo demás se ignora
  const watch = useRef(null); // un único plazo, tanto al cargar como al reproducir
  const soundRef = useRef(sound);
  soundRef.current = sound;

  const stopWatch = () => {
    if (watch.current) window.clearTimeout(watch.current.timer);
    watch.current = null;
  };

  const suspend = (v, type) => {
    gen.current++;
    stopWatch();
    v?.pause();
    dispatch({ type });
  };

  const armWatch = (w) => {
    window.clearTimeout(w.timer);
    w.timer = window.setTimeout(() => {
      if (closed.current || watch.current !== w || w.gen !== gen.current) return;
      // Ni waiting/stalled ni repetir timeupdate en la misma posición renuevan el plazo.
      // El intento se pausa e invalida: para recuperar hace falta otro gesto.
      suspend(w.video, document.hidden ? 'hidden' : 'timeout');
    }, INTRO_LOAD_TIMEOUT_MS);
  };

  const release = (v) => {
    gen.current++;
    stopWatch();
    if (!v) return;
    try {
      v.muted = true;
      v.pause();
      if (v.hasAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
    } catch {
      /* el elemento ya no está disponible */
    }
  };

  const attempt = (v) => {
    if (!v || closed.current) return;
    if (document.hidden) {
      suspend(v, 'hidden');
      return;
    }
    const my = ++gen.current;
    stopWatch();
    const w = { video: v, gen: my, position: v.currentTime, timer: null };
    watch.current = w;
    armWatch(w);
    // Siempre ANTES de play(), también en el primer layout effect y en cada reintento.
    cancelSpeech();
    setAudioSession(soundRef.current && ajustes?.musica !== 'propia' ? 'playback' : 'ambient');
    v.muted = !soundRef.current;
    let p;
    try {
      p = v.play();
    } catch (e) {
      p = Promise.reject(e);
    }
    Promise.resolve(p).then(
      () => {
        // Una resolución tardía no puede reactivar un intento cancelado. Si ya hay otro
        // intento vigente sobre el mismo elemento, tampoco se le interrumpe.
        if (my !== gen.current && !watch.current) v.pause();
      },
      (err) => {
        if (my !== gen.current || closed.current) return;
        if (err?.name === 'AbortError') return; // interrumpida por otra orden: el plazo vigila
        if (err?.name === 'NotSupportedError') {
          release(v);
          dispatch({ type: 'error' });
        } else {
          suspend(v, 'blocked');
        }
      },
    );
  };

  // Fuente y primer intento dentro del mismo commit que sigue al toque «Iniciar misión».
  // StrictMode: montaje→limpieza→montaje restaura la fuente que la limpieza liberó.
  useLayoutEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    cancelSpeech(); // también si solo se muestra el póster por movimiento reducido
    v.muted = !soundRef.current;
    if (v.getAttribute('src') !== src) {
      v.setAttribute('src', src);
      v.load();
    }
    if (!reduce && !document.hidden) attempt(v);
    else if (!reduce) dispatch({ type: 'hidden' });
    return () => release(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Segundo plano: se pausa y NO se reanuda sola al volver (ni arranca la misión).
  useEffect(() => {
    const onHide = () => {
      if (closed.current) return;
      suspend(ref.current, 'hidden');
    };
    const onVis = () => document.hidden && onHide();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
    };
  }, []);

  // Al terminar o fallar, el foco pasa a «Empezar misión» (el botón «Saltar» desaparece).
  useEffect(() => {
    if (view.showStart) startRef.current?.focus({ preventScroll: true });
  }, [view.showStart]);

  // Si el botón de reproducir que tenía el foco desaparece, el foco no se pierde en <body>.
  useEffect(() => {
    const a = document.activeElement;
    if (view.showSkip && (!a || a === document.body)) skipRef.current?.focus({ preventScroll: true });
  }, [phase, view.showSkip]);

  // Gesto del usuario: reproducir o repetir (play() síncrono dentro del toque).
  const play = () => {
    const v = ref.current;
    if (!v || closed.current || phase === 'error') return;
    if (phase === 'ended' || v.ended) {
      try {
        v.currentTime = 0;
      } catch {
        /* sin metadatos */
      }
    }
    dispatch({ type: 'play' });
    attempt(v);
  };

  // Entrega a la sesión (Saltar o Empezar): una sola vez, todo síncrono dentro del gesto.
  const start = () => {
    if (closed.current) return;
    closed.current = true;
    dispatch({ type: 'close' });
    release(ref.current);
    unlockAudio(); // dentro del toque: iOS lo exige para que suenen voz, pitidos y música
    onStart();
  };

  const back = () => {
    if (closed.current) return;
    closed.current = true;
    dispatch({ type: 'close' });
    release(ref.current);
    onBack();
  };

  const onVideoError = (e) => {
    const v = e.currentTarget;
    if (closed.current || !v.getAttribute('src') || !v.error) return; // vaciado/evento obsoleto
    release(v);
    dispatch({ type: 'error' });
  };

  const onTimeUpdate = (e) => {
    const v = e.currentTarget;
    const w = watch.current;
    if (closed.current || !w || w.video !== v || w.gen !== gen.current || v.paused || document.hidden) return;
    if (!introHasProgress(w.position, v.currentTime)) return;
    w.position = v.currentTime;
    armWatch(w);
    dispatch({ type: 'progress' });
  };

  const onPause = (e) => {
    const v = e.currentTarget;
    if (closed.current || !watch.current || !v.paused || v.ended || document.hidden) return;
    suspend(v, 'pause');
  };

  const onEnded = (e) => {
    if (closed.current || !watch.current || !e.currentTarget.ended || document.hidden) return;
    gen.current++;
    stopWatch();
    dispatch({ type: 'ended' });
  };

  const status = STATUS[phase];
  const failed = phase === 'error';

  return (
    <ScreenDialog
      label={`Intro de la misión ${workout.dia}`}
      onEscape={back}
      data-screen="intro"
      data-intro={clip.id}
      data-phase={phase}
      data-sound={sound ? 'on' : 'off'}
    >
      <div className="topbar">
        <button type="button" className="o28-iconbtn" onClick={back} aria-label="Volver al briefing" data-action="intro-back">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <div className="t">
          <div className="kicker b">Antes de empezar · {Math.round(clip.duration)} s</div>
          <strong>Misión {pad2(workout.dia)} · Intro</strong>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 bg-black">
        <video
          ref={ref}
          playsInline
          muted={!sound}
          preload={reduce ? 'metadata' : 'auto'}
          poster={poster}
          disablePictureInPicture
          hidden={failed}
          className="h-full w-full object-contain"
          aria-label="Mensaje del instructor antes de la misión"
          aria-describedby="intro-captions"
          data-intro-video={clip.id}
          onTimeUpdate={onTimeUpdate}
          onPause={onPause}
          onEnded={onEnded}
          onError={onVideoError}
        />
        {failed &&
          (posterBroken ? (
            <div className="flex h-full w-full items-center justify-center p-4 text-center text-base font-semibold text-sand-100" data-intro-fallback="text">
              Intro no disponible
            </div>
          ) : (
            <img
              src={poster}
              alt="Instructor de la intro (imagen estática)"
              className="h-full w-full object-contain"
              data-intro-fallback="poster"
              onError={() => setPosterBroken(true)}
            />
          ))}
        {status && (
          <p role="status" className="absolute inset-x-0 top-0 bg-black/75 px-2 py-1 text-center text-sm font-semibold text-sand-100" data-intro-status={phase}>
            {status}
          </p>
        )}
        {(view.showPlay || view.showReplay) && (
          <button type="button" onClick={play} className="o28-vidbtn" data-action={view.showReplay ? 'intro-replay' : 'intro-play'}>
            {view.showReplay ? 'Repetir intro' : 'Reproducir intro'}
          </button>
        )}
      </div>

      <div id="intro-captions" className="px-4 pt-3" data-intro-captions>
        <div className="kicker">{sound ? 'Instructor · audio en inglés' : 'Voz desactivada · intro sin sonido'}</div>
        <p lang="en" className="mt-1 text-lg leading-snug font-bold text-sand-100" data-intro-caption>
          “{clip.en}”
        </p>
        <p className="text-base text-sand-300">{clip.es}</p>
      </div>

      <div className="dock">
        {view.showSkip ? (
          <button type="button" ref={skipRef} className="btn btn-ghost" onClick={start} data-action="intro-skip" data-autofocus aria-label={`Saltar intro y empezar la misión ${pad2(workout.dia)}`}>
            <span>Saltar intro</span>
            <span aria-hidden="true">Empezar ya ▸</span>
          </button>
        ) : (
          <button type="button" ref={startRef} className="btn btn-primary" onClick={start} data-action="intro-start">
            <span>Empezar misión {pad2(workout.dia)}</span>
            <span className="chev" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>
          </button>
        )}
      </div>
    </ScreenDialog>
  );
}
