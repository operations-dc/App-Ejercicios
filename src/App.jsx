import { useEffect, useRef, useState } from 'react';
import Home from './screens/Home.jsx';
import DaySheet from './screens/DaySheet.jsx';
import Session from './screens/Session.jsx';
import Done from './screens/Done.jsx';
import Library from './screens/Library.jsx';
import Progress from './screens/Progress.jsx';
import { guardadoFallido, load, save, saveNow, today } from './lib/storage.js';
import { completarParte, crearParte } from './lib/pending-report.js';
import { workoutFor } from './data/plan.js';
import { introForLaunch } from './data/intro.js';
import MissionIntro from './components/MissionIntro.jsx';

// Ventana breve tras cada transición de la intro en la que se descarta un segundo clic.
const TAP_GUARD_MS = 350;

// Navegación numerada EX-006: 01 Base · 02 Manual (ejercicios) · 03 Parte (progreso).
const TABS = [
  { id: 'reto', label: 'Base' },
  { id: 'ejercicios', label: 'Manual' },
  { id: 'progreso', label: 'Parte' },
];

export default function App() {
  const [state, setState] = useState(load);
  const [tab, setTab] = useState('reto');
  const [diaAbierto, setDiaAbierto] = useState(null);
  const [toast, setToast] = useState(null);
  const [sesion, setSesion] = useState(null); // workout en curso
  // Intro previa (solo en memoria, nunca en el almacenamiento): { key, clip, workout }.
  // Alterna A/B en cada lanzamiento de misión mientras la app sigue abierta.
  const [intro, setIntro] = useState(null);
  const lanzamientos = useRef(0);
  // Doble toque: briefing «Iniciar», intro «Saltar/Empezar» y los controles de la sesión
  // comparten posición. Durante TAP_GUARD_MS tras cada transición, el segundo clic se
  // descarta en captura (antes de React) para que no salte la intro ni pause la sesión.
  const bloqueoClic = useRef(0);
  useEffect(() => {
    const stop = (e) => {
      if (performance.now() < bloqueoClic.current) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    window.addEventListener('click', stop, true);
    return () => window.removeEventListener('click', stop, true);
  }, []);
  const protegerToque = () => {
    bloqueoClic.current = performance.now() + TAP_GUARD_MS;
  };

  const [falloGuardado, setFalloGuardado] = useState(false);

  // Parte pendiente (R2): vive en state.parte (validado al cargar) y se guarda en el acto.
  // `stateRef` permite decidir y escribir de forma síncrona en el evento, fuera de updaters.
  const stateRef = useRef(state);
  stateRef.current = state;
  const parte = state.parte;
  // null · 'no-durable' (el parte no llegó a guardarse: cerrar lo pierde) · 'reintentar'
  // (guardado final fallido; el parte pendiente sí sigue guardado en el dispositivo).
  const [avisoParte, setAvisoParte] = useState(null);
  const parteDurable = useRef(!!state.parte); // recuperado del almacenamiento al abrir

  // Guarda y refleja el resultado como estado (re-renderiza el Parte si está abierto).
  // El efecto no devuelve nada: un booleano no es una función de limpieza válida.
  // Parte aún no duradero (falló su guardado inicial): el reintento automático usa el booleano
  // real de saveNow. Si guarda, el parte pasa a duradero y solo se retira el aviso 'no-durable'
  // (ya no es cierto). No se deduce de guardadoFallido(): un rechazo protegido devuelve false
  // sin marcarlo. Un fallo no toca nada; el resto de cambios sigue con save(state).
  useEffect(() => {
    if (state.parte && !parteDurable.current) {
      if (saveNow(state)) {
        parteDurable.current = true;
        setAvisoParte((a) => (a === 'no-durable' ? null : a));
      }
    } else {
      save(state);
    }
    setFalloGuardado(guardadoFallido());
  }, [state]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const abrirDia = (dia) => {
    // Un día se desbloquea al completar el anterior.
    if (dia > 1 && !state.completados[dia - 1] && !state.completados[dia]) {
      setToast(`Complete la misión ${dia - 1} para desbloquear esta`);
      return;
    }
    setDiaAbierto(dia);
  };

  const cambiarAjustes = (cambios) => setState((s) => ({ ...s, ajustes: { ...s.ajustes, ...cambios } }));

  // Al terminar de verdad: el parte se escribe ANTES de mostrar «Misión cumplida».
  const terminarSesion = (workout, duracionSeg) => {
    const actual = stateRef.current;
    const next = { ...actual, parte: crearParte(actual, workout, duracionSeg, today()) };
    const ok = saveNow(next);
    parteDurable.current = ok;
    stateRef.current = next;
    setFalloGuardado(guardadoFallido());
    setAvisoParte(ok ? null : 'no-durable');
    setState(next);
    setSesion(null);
  };

  // «Guardar parte»: append + desbloqueo + borrado del parte en una sola escritura. Solo si
  // queda guardada se cierra el parte; si falla, todo sigue igual (memoria y almacenamiento).
  const guardarSesion = (sensacion) => {
    const next = completarParte(stateRef.current, sensacion);
    if (!next) return; // ya guardado (doble toque/reentrada) o sin parte válido
    const ok = saveNow(next);
    setFalloGuardado(guardadoFallido());
    if (!ok) {
      setAvisoParte(parteDurable.current ? 'reintentar' : 'no-durable');
      return;
    }
    stateRef.current = next;
    parteDurable.current = false;
    setAvisoParte(null);
    setState(next);
    setTab('reto');
  };

  // Con un diálogo de pantalla completa abierto, el fondo queda inerte (sin foco ni clic)
  // y oculto a lectores de pantalla. Al cerrarse todos, el foco vuelve a la sección activa.
  const overlay = !!(diaAbierto || intro || sesion || parte);
  const baseRef = useRef(null);
  const hadOverlay = useRef(false);
  useEffect(() => {
    if (overlay) hadOverlay.current = true;
    else if (hadOverlay.current) {
      hadOverlay.current = false;
      const a = document.activeElement;
      if (!a || a === document.body || !baseRef.current?.contains(a)) {
        const el = baseRef.current?.querySelector('[data-action="open-briefing"]') || baseRef.current?.querySelector('nav [aria-current="page"]');
        el?.focus({ preventScroll: true });
      }
    }
  }, [overlay]);
  const inertProps = overlay ? { inert: '', 'aria-hidden': 'true' } : {};

  return (
    <div className="o28-app">
      <div ref={baseRef} className="flex min-h-0 flex-1 flex-col" {...inertProps}>
        <main className="o28-main">
          {tab === 'reto' && <Home state={state} setState={setState} onOpenDay={abrirDia} />}
          {tab === 'ejercicios' && <Library />}
          {tab === 'progreso' && <Progress state={state} setState={setState} guardadoFallido={falloGuardado} />}
        </main>

        <nav className="o28-nav" aria-label="Navegación principal">
          {TABS.map((t, i) => (
            <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined} data-tab={t.id}>
              <span className="code" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {toast && (
        <div role="status" className="o28-toast">{toast}</div>
      )}

      {diaAbierto && (
        <DaySheet
          dia={diaAbierto}
          ciclo={state.ciclo}
          hecho={!!state.completados[diaAbierto]}
          ajustes={state.ajustes}
          onAjustes={cambiarAjustes}
          onClose={() => setDiaAbierto(null)}
          onStart={(w) => {
            // Primero la intro: la sesión (reloj, voz, pitidos, música) aún no existe.
            // El desbloqueo de audio va en el toque que cierra la intro (Saltar / Empezar).
            const n = lanzamientos.current++;
            protegerToque();
            setDiaAbierto(null);
            setIntro({ key: n, clip: introForLaunch(n), workout: w });
          }}
        />
      )}
      {intro && !sesion && (
        <MissionIntro
          key={intro.key}
          clip={intro.clip}
          workout={intro.workout}
          ajustes={state.ajustes}
          onStart={() => {
            protegerToque();
            setIntro(null);
            setSesion(intro.workout);
          }}
          onBack={() => {
            protegerToque();
            setIntro(null);
            setDiaAbierto(intro.workout.dia);
          }}
        />
      )}
      {sesion && (
        <Session
          workout={sesion}
          ajustes={state.ajustes}
          onAjustes={cambiarAjustes}
          onExit={() => setSesion(null)}
          onFinish={(duracionSeg) => terminarSesion(sesion, duracionSeg)}
        />
      )}
      {parte && !sesion && (
        <Done
          workout={workoutFor(parte.dia, parte.ciclo)}
          duracionSeg={parte.duracionSeg}
          fecha={parte.fecha}
          aviso={avisoParte}
          onSave={guardarSesion}
        />
      )}
    </div>
  );
}
