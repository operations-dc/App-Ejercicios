# Intro de misión e instructores · candidato local

Estado de esta entrega: READY_FOR_CONTROLLER_TESTS, no aceptación de producto.
El worker de reparación solo ha leído y editado archivos: no ha ejecutado comandos,
build, tests, navegador, revisión independiente ni prueba física. Toda ejecución de este
candidato queda NOT_RUN por este worker. No se ha publicado, hecho commit ni push.
La revisión independiente anterior pidió cambios; no constituye aceptación de este arreglo.

## Alcance y conservación

La integración mantiene al instructor original en `public/img/instructor.webp`, la identidad
militar y los cuatro vídeos originales. Los nuevos instructores aportan variedad; no es un
rediseño ni una sustitución completa del catálogo. No se añade entrenamiento nuevo.

Esta reparación escribe exclusivamente:

- `src/components/MissionIntro.jsx`: watchdog continuo de avance y orden de audio.
- `src/data/intro.js`: predicado de avance finito y fronteras de recuperación.
- `tests/unit/intro.test.mjs`: tabla corregida y casos de avance/cableado adicionales.
- `tests/smoke/intro.py`: casos de ciclo de vida adicionales; se conservan las aserciones anteriores.
- `docs/mission-coaches-intro.md`: este handoff, antes ausente.

No se editan los MP4, pósteres, instructor original, `audio.js`, `music.js`, pistas o pruebas
musicales, motor temporal, Session, plan, catálogo de ejercicios, almacenamiento, partes
pendientes, SW, configuración, dependencias ni lockfile. La comparación de hashes del
conjunto congelado corresponde al controlador; este worker no la ha ejecutado.

## Inventario cerrado de demos

Las rutas de esta tabla son relativas a `public/`; el código usa la base de Vite.

| Id exacto | MP4 | Póster | Instructor |
|---|---|---|---|
| `flexion` | `media/flexion.mp4` | `media/posters/flexion.webp` | Original |
| `zancada_atras` | `media/zancada-atras.mp4` | `media/posters/zancada_atras.webp` | Original |
| `marcha` | `media/marcha.mp4` | `media/posters/marcha.webp` | Original |
| `sentadilla` | `media/sentadilla.mp4` | `media/posters/sentadilla.webp` | Original |
| `plancha` | `media/plancha.mp4` | `media/posters/plancha.webp` | Nuevo |
| `buenos_dias` | `media/buenos_dias.mp4` | `media/posters/buenos_dias.webp` | Nuevo |
| `puente_gluteo` | `media/puente_gluteo.mp4` | `media/posters/puente_gluteo.webp` | Nuevo |

Son 7 vídeos locales sin audio para 38 ejercicios. Los otros 31 conservan la guía SVG,
incluidos `jumping_jacks` y `flexion_inclinada`: nunca reciben un vídeo de otro ejercicio.
Los tres demos nuevos tienen duración aprobada de 6,041667 s. El mapa está en
`src/data/media.js`; se conserva el tempo ya integrado de los cuatro originales.
Los bytes y SHA-256 aprobados de los medios nuevos están en `tests/unit/intro.test.mjs`
y `tests/check-dist.mjs`; los controles exactos de las pistas musicales siguen intactos.

## Flujo de intro y recuperación

1. «Iniciar misión» monta la intro ANTES de Session: el reloj, voz de entrenamiento,
   pitidos y música de la sesión todavía no arrancan.
2. Alternancia A/B por lanzamiento en la app abierta, solo en memoria; al recargar vuelve
   a A. No se escribe estado de intro en el progreso ni se crea un parte pendiente.
3. Clips locales `intro/intro-a.mp4` y `intro/intro-b.mp4`, ambos de 8,1 s con sus pósteres
   `intro/intro-a.webp` y `intro/intro-b.webp`. Voz en inglés y texto legible en ambos idiomas:
   - A: “Ready? Stay focused. One rep at a time. Let's go.”
   - B: “New mission, same discipline. Give me your best today.”
4. Voz desactivada significa vídeo silenciado, no ausencia de subtítulos. «Sin música»
   apaga la banda sonora, no la voz si esta sigue activada. Antes de CADA `play()` se
   cancela speechSynthesis y se elige `ambient` con música propia o vídeo silenciado;
   con voz activa en los otros modos se elige `playback`. También se cancela voz al
   montar aunque el movimiento reducido deje el vídeo en el póster. No se modifica
   el motor de audio aceptado.
5. El watchdog cubre tanto carga/play pendiente como reproducción iniciada. Dispone de
   un único plazo de 5000 ms, renovado solo cuando `currentTime` avanza a un valor finito
   mayor que el anterior. Posición positiva repetida, `waiting` y `stalled` no lo renuevan.
   Si vence, pausa/invalida el intento y muestra aviso y «Reproducir intro»; nunca inicia
   la misión ni reintenta automáticamente. Se puede recuperar por gesto o saltar.
6. Una pausa visible inesperada ofrece recuperación. Ocultar la página o `pagehide`
   cancela el plazo y pausa, incluso con `play()` pendiente; al volver no se reanuda sola.
   Movimiento reducido inicial no crea intento ni watchdog hasta un gesto explícito.
   Fin, error, salida y desmontaje cancelan el plazo. Replay/reintento renuevan generación
   y posición base; las promesas y callbacks viejos quedan invalidados.
7. Al terminar el clip no se monta la sesión: aparecen «Repetir intro» y «Empezar misión».
   Un error real libera el vídeo y ofrece póster/texto y «Empezar misión». «Saltar intro»
   durante el clip y «Empezar misión» son entradas deliberadas por gesto.
8. Antes de entrar o volver al briefing se silencia, pausa y elimina la fuente del vídeo
   síncronamente. Solo al entrar se llama a `unlockAudio` dentro del gesto. Se conserva
   la guarda de doble toque, aislamiento modal, foco y Escape del flujo original.
9. Un parte pendiente recuperado abre directamente el parte, sin intro, con su mismo
   guardado y fecha de finalización. No cambian duración, plan ni semántica del progreso.

## Offline y rutas

La configuración existente de precache incluye MP4/WEBP y los MP3 locales bajo la base
`/` o `/App-Ejercicios/`. El SW existente sirve MP4 completos (200) y rangos (206) dentro
exclusivamente de su ámbito. No se cambia SW ni caché para esta reparación.

La cobertura prevista en `tests/smoke/intro.py` instala el SW, apaga el servidor local,
recarga sin red, solicita los 7 demos y las 2 intros completos y con Range, verifica sus
pósteres y reproduce una intro de caché antes de entrar a sesión. Esto depende de una
primera carga completa; no se presenta como resultado ejecutado en esta entrega.

## Cobertura entregada, no resultados ejecutados

- Unit: inventario/hash exacto, subtítulos, alternancia, tabla completa, timeout en loading
  Y playing, avance real frente a repetición/retroceso/NaN, replay y eventos tardíos.
  Las comprobaciones de JSX en Node son inspección textual, no ejecución de React.
- Navegador A–J: se mantienen fin natural, no solapamiento/temporizador previo, audio
  desbloqueado por gesto, alternancia/doble toque, cancelar/Escape/ocultar, bloqueo,
  error/fallback, accesibilidad, ajustes, parte pendiente, demos y offline.
- K: startup pendiente y stall post-arranque, sin confundir repetición de posición con
  avance; recuperación por gesto, rechazo/callback anterior después de reintentar.
- L: pausa visible real, replay real tras seek explícito al final y cancelación al
  ocultar/pagehide con un play pendiente. Se inspecciona el número de watchdogs activos;
  el error de carga de A–J también comprueba cancelación del plazo.
- M: se retiene el elemento antes de Saltar/Volver (play real y pendiente sintético).
  Desaparecer del DOM no basta: debe quedar desconectado, pausado, silenciado y sin fuente.
  Se entrega el rechazo pendiente tras la transición y se comprueba la pantalla destino.
- N: instrumentación de `navigator.audioSession` y cancelación de voz, observada justo
  antes del primer `play()` en App, Propia y Sin música, con voz activa o desactivada.
  Cambiar el modo desde el briefing reproduce la frontera señalada en la revisión.

Los fallos de playback, congelación de posición, visibilidad, promesas pendientes y entrega
adelantada del callback de 5000 ms se etiquetan explícitamente como SINTÉTICOS. La sonda
mantiene el plazo nativo y permite disparar su callback sin esperas largas; no adelanta el
reloj de entrenamiento ni reemplaza la reproducción real de los casos que así se indican.
La API de audioSession sustituida comprueba orden y valor solicitado, no mezcla audible.
No se han añadido esperas largas incondicionales ni se han eliminado las aserciones previas.

## Comandos exactos para el controlador

Desde la raíz de este worktree, con dependencias ya disponibles. No instalar nada desde el
worker. Los runners de navegador requieren Python Playwright y Chrome con H.264; si no está
el navegador de Playwright instalado, el controlador debe fijar `CHROME_PATH` al ejecutable
real de Google Chrome. `DIST_DIR` permite elegir otro build; `HEADED=1` muestra el navegador.

```sh
node --test tests/unit/intro.test.mjs
npm run test:unit
TZ=UTC npm run test:unit
TZ=America/Bogota npm run test:unit
python3 -B -m unittest discover -s tests/smoke -p 'test_*.py' -v

BASE_PATH=/ npm run build
node tests/check-dist.mjs --base /
python3 -B tests/smoke/intro.py

BASE_PATH=/App-Ejercicios/ npm run build
node tests/check-dist.mjs --base /App-Ejercicios/
python3 -B tests/smoke/intro.py
python3 -B tests/smoke/smoke.py
python3 -B tests/smoke/probes.py all --trials 3
```

Intro/smoke/dist: salida 0 significa ejecución correcta, 1 fallo, 2 NOT_RUN; 2 nunca es PASS.
Las sondas R1/R2/R3 usan sus estados/códigos propios, descritos en `docs/v1-cierre.md` y en
`tests/smoke/probes.py`; no se deben reducir todos a un único PASS/FAIL sin conservar evidencia.
El smoke conserva además la comprobación del motor musical real del candidato.
El controlador debe repetir sus gates y comparar los hashes de los archivos congelados.

Cautela del runner histórico `jobs/mission-soundtrack-20261203/verify_upgrade.py` (fuera de
este alcance): no usarlo como aceptación de coaches sin adaptar su dist, cuatro badges
obsoletos y paso de intro. El controlador conserva sus aserciones de datos, tempo original,
Range y teardown. Este worker no ha editado ese runner ni lo ha ejecutado.

## Pendiente antes de aceptar o publicar

- Ejecutar los comandos anteriores sobre este artefacto exacto, registrar salidas reales
  y verificar conservación del conjunto congelado; revisión independiente después.
- Prueba física en Safari/iPhone y PWA instalada: NOT_RUN. Usar `docs/prueba-iphone.md`,
  incluido 6b. Comprobar especialmente primer play con Spotify/Apple Music ya sonando y
  «Propia» recién elegido en el briefing, voz apagada, modo silencio/bajo consumo,
  replay, bloqueo/cambio de app, offline y desbloqueo de audio al empezar.
- La instrumentación de Chrome no oye el altavoz, no certifica que Spotify continúe ni
  equivale a Safari/WebKit. Recuperación con buffering de red real e interrupciones de
  iOS exige comprobación física; el stall añadido al navegador es sintético.
- No borrar, migrar ni reiniciar datos reales para validar. Publicar/commit/push requiere
  autorización separada y queda fuera de esta entrega.
