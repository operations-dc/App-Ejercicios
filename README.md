# Operación 28 · Calistenia en casa

**App:** https://operations-dc.github.io/App-Ejercicios/

App web instalable (PWA) para entrenar todos los días en casa, sin material. Inspirada en la mecánica de los retos de 28 días: una cuadrícula de días que se van desbloqueando, sesiones guiadas con temporizador y seguimiento del progreso.

**Versión de prueba:** interfaz militar con Base, Manual y Parte de servicio; el instructor original sigue como imagen central y en los 4 vídeos originales (flexión, zancada hacia atrás, marcha y sentadilla); tres instructores nuevos aportan variedad en plancha, buenos días y puente de glúteo (7 vídeos locales en total), y una intro breve antes de cada misión. El progreso sigue siendo privado del navegador/dispositivo: **esta versión todavía no tiene login familiar ni sincronización en la nube**. Abrir la URL en otro dispositivo no transfiere los datos.

## Funciones

- **Reto de 28 días** con desbloqueo progresivo (el día N se abre al completar el N-1).
- **Sesión guiada**: calentamiento → circuito → vuelta a la calma, con temporizador, instrucciones de voz en inglés, pitidos 3-2-1 y aviso de cambio de lado. Interfaz en español. La voz y el bloqueo de pantalla dependen del soporte y permisos del navegador.
- **Intro de misión**: al pulsar «Iniciar misión» aparece un clip local de 8 s con el mensaje del instructor en inglés y su texto en pantalla (inglés + traducción). Se alternan dos clips (A/B) en cada lanzamiento mientras la app sigue abierta; al recargar vuelve a empezar por A. No se guarda nada. La sesión (temporizador, voz, pitidos y música) solo empieza al pulsar **Saltar intro** o, al terminar el clip, **Empezar misión**: ese toque desbloquea el audio en iPhone. Con la voz desactivada la intro va sin sonido; con «Reducir movimiento» no se reproduce sola; si el navegador la bloquea, no carga o falla, se muestra «Reproducir intro» o la imagen fija, siempre con la opción de empezar. Si hay un parte pendiente, se recupera directamente sin intro.
- **38 ejercicios** con técnica y versión más fácil. **7 con vídeo** (sin audio) y póster: flexión, zancada hacia atrás, marcha y sentadilla (instructor original) y plancha, buenos días y puente de glúteo (instructores nuevos). Los otros 31 mantienen su guía animada SVG (incluidos jumping jacks y flexión inclinada, sin vídeo). En el Manual hay un filtro Todos / Vídeos (7). Si un vídeo falla se muestra su imagen estática con aviso, nunca otro ejercicio. No es una renovación completa del catálogo ni una certificación profesional de técnica.
- **Música**: tres instrumentales locales CC0 reproducidas con buffers Web Audio en bucle. Bolsa aleatoria sin repetición consecutiva: cada trabajo tiene su pista estable (también al pausar/reactivar o volver con Anterior); los descansos conservan la anterior a menor volumen. Calentamiento, calma y movilidad son más suaves. También hay modo *Uso mi música*, que se mezcla con Spotify/Apple Music sin cortarla. La música baja sola cuando habla la voz. Si falla una pista, el entrenamiento continúa sin sintetizador de respaldo.
- **Progreso**: racha de días seguidos, historial con sensación (fácil/bien/duro), registro y gráfico de peso.
- **Datos locales** (localStorage) con exportación/importación a JSON. El parte de una misión terminada se guarda como pendiente y reaparece al volver a abrir la app; **Guardar parte** registra la misión una sola vez, con su fecha de finalización. Si el almacenamiento falla, la app avisa y permite reintentar sin dar la misión por guardada.
- Funciona sin conexión después de una primera carga completa, incluidos los 7 vídeos de ejercicio, las 2 intros, sus pósteres, las tres pistas MP3 y las fuentes locales. No borres los datos del sitio para actualizarla: eso también elimina el progreso local.

## Plan de entrenamiento

Ciclo semanal, alternando intensidad y grupos musculares para poder entrenar a diario:

| Día | Sesión | Intensidad |
|---|---|---|
| 1 | Cuerpo completo | Media |
| 2 | Cardio y core | Media-alta |
| 3 | Piernas y glúteos | Media |
| 4 | Movilidad activa | Suave |
| 5 | Tren superior y core | Media |
| 6 | Circuito dinámico | Media-alta |
| 7 | Core y estiramientos | Suave |

Progresión: S1 básico 30s/30s ×2 · S2 básico 40s/20s ×2 · S3 medio 30s/30s ×3 · S4 medio 40s/20s ×3. Al terminar, el nivel 2 repite el reto con ejercicios de nivel medio a 45s/15s ×3.

## Desarrollo

```bash
npm ci
npm run dev      # servidor local
npm run build    # genera dist/
```

QA local (tests Node sin dependencias, smoke en Chrome, sondas y prueba en iPhone): ver [docs/v1-cierre.md](docs/v1-cierre.md). Intro e instructores nuevos: [docs/mission-coaches-intro.md](docs/mission-coaches-intro.md).

Estructura:

- `src/data/exercises.js` — catálogo de ejercicios y sus animaciones
- `src/data/plan.js` — plan de 28 días y progresión
- `src/anim/` — motor de animación (cinemática por ángulos) y render SVG
- `src/lib/storage.js` — capa de datos (aislada para migrar a un backend)
- `src/lib/music.js` — selección estable por paso, buffers MP3 locales, bucles, fundidos y duck de voz
- `src/screens/` — pantallas
- `src/components/ExerciseDemo.jsx` — vídeo local con póster, fallback a imagen estática/texto y liberación de recursos
- `src/data/media.js` — mapa cerrado de los 7 vídeos y pósteres
- `src/data/intro.js` — clips de intro A/B, alternancia y máquina de estados (puro, probado en Node)
- `src/components/MissionIntro.jsx` — pantalla de intro previa a la sesión (reproducción, fallbacks y entrega con desbloqueo de audio)
- `src/data/speech-en.js` — instrucciones habladas en inglés
- `src/sw.js` — caché offline y peticiones Range de vídeo
- `scripts/gallery.mjs` — galería de poses para revisar animaciones

## Banda sonora y créditos

Las tres grabaciones completas aprobadas están normalizadas y codificadas en MP3, sin servicios externos. Todas están publicadas bajo [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/):

| Archivo local | Título | Autor | Fuente original |
|---|---|---|---|
| `public/music/tactical.mp3` (71,93 s) | Col Legno | Vehicle | https://opengameart.org/content/col-legno |
| `public/music/epic.mp3` (108 s) | Determined Pursuit | Emma_MA | https://opengameart.org/content/determined-pursuit-epic-orchestra-loop |
| `public/music/metal.mp3` (26,48 s) | Boss Battle #2 [Symphonic Metal] | nene | https://opengameart.org/content/boss-battle-2-symphonic-metal |

La tercera pista es el archivo corto aprobado: su autor confirma que es un bucle aunque el nombre original sugiera una apertura. Se reproduce cada archivo completo desde el inicio, sin saltos aleatorios. Los bucles y fundidos son nativos de Web Audio; la continuidad perceptual de los MP3 y el balance con voz/pitidos requieren validación auditiva en iPhone. Esta modificación es un candidato local, no una publicación.

## Despliegue (GitHub Pages)

1. En GitHub: **Settings → Pages → Source: GitHub Actions**.
2. Haz merge a `main` (o lanza el workflow *Deploy a GitHub Pages* a mano).
3. Abre la URL en Safari del iPhone → Compartir → **Añadir a pantalla de inicio**.

> Aviso: es una herramienta personal, no sustituye el consejo médico. Si tienes alguna lesión o condición, consulta antes con un profesional.

Las pruebas automatizadas en Chrome no sustituyen la validación de audio, instalación y reproducción en Safari/iPhone real. La sonda opcional `?qa=1` expone únicamente contadores de recursos musicales para diagnóstico; no da acceso al progreso ni a datos personales.
