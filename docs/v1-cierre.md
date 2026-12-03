# Cierre v1 · estabilización

## Validación técnica final (2026-12-03)

El candidato R1/R2/R3 superó la revisión independiente y las pruebas locales de aceptación:
- 79/79 pruebas Node en tres ejecuciones (incluidas UTC y America/Bogota), 28/28 pruebas del clasificador Python.
- Los dos builds y sus 42 comprobaciones de distribución por ruta, 3/3 recorridos de entrenamiento/guardado/importación/offline en Chrome.
- R1, R2 y R3: `NO REPRODUCIDO` en el candidato; 10/10 comprobaciones adicionales de fallo/reintento, fecha y guardado único; 9/9 de recuperación de escritura y exportación.
- 22/22 comprobaciones de actualización PWA desde el build anterior; 28/28 de compatibilidad de datos entre ambos bundles en el mismo origen sintético (sin service worker). El intento de downgrade por service worker fue inconcluso; no equivale a validación de ese mecanismo. Se conservaron los recibos de intentos fallidos y repeticiones, sin cambiar las condiciones de aceptación.

Queda pendiente la aceptación física en Safari/iPhone (audio audible, vídeo y PWA instalada). Sin cuentas, sincronización, cambios de carga ni nuevos medios. Las secciones siguientes conservan las notas históricas de implementación y su estado en el momento de cada entrega; los `NOT_RUN` de esas etapas no describen esta validación final.

## Fase final · arreglo R2 (parte pendiente) — handoff histórico `NOT_RUN`

Base: remoto `1a4bb6b` + candidato R1/R3 ya aceptado (sus pruebas y resultados se registran
aparte y no se tocan aquí). **En esta fase el implementador no ha ejecutado nada: toda prueba
nueva o adaptada es `NOT_RUN`** hasta que el controlador la ejecute. Pendiente: QA del
controlador, revisión independiente de Astra y prueba física (docs/prueba-iphone.md, punto 7).

**Contrato implementado**

- Campo opcional `parte` dentro de `reto28.v1` (sin versión, clave ni migración nuevas):
  `{ dia, ciclo, fecha, duracionSeg, testigo: { historial, completados } }`. `fecha` = día local
  al terminar; `duracionSeg` finita (0 o negativa si cambió el reloj, como hoy); `testigo` =
  longitud del historial y misiones cumplidas (ordenadas) al terminar (`src/lib/pending-report.js`).
- Al terminar la sesión, `App.terminarSesion` escribe el parte con `saveNow()` (mismas
  protecciones que el guardado automático) **antes** de mostrar «Misión cumplida». Al reabrir,
  el parte validado reabre el diálogo con `workoutFor(dia, ciclo)`, su fecha y su duración.
  Recargar no añade, no desbloquea ni pierde nada. La sensación no se guarda hasta «Guardar».
  Salir de una sesión sin terminar no crea parte.
- «Guardar parte» (`completarParte`): una entrada con la fecha de fin (aunque se guarde tras
  medianoche), primera finalización conservada y `parte` borrado **en la misma escritura**. Doble
  toque o reentrada no duplican. Si la escritura falla, el parte sigue en memoria y en el
  dispositivo, el diálogo no se cierra, no se desbloquea nada y aparece un aviso `role="alert"`;
  se puede reintentar. Si falló ya la escritura inicial, el aviso dice que cerrar perderá la
  misión. No hay reintentos automáticos (el guardado automático lo intenta como mucho una vez
  más al cambiar el estado).
- `parte` dañado o desfasado (el testigo, el ciclo o la regla de desbloqueo no coinciden, p. ej.
  porque una versión anterior guardó otra misión, reinició o cambió de nivel) **no se restaura**:
  cuenta como dato descartado, así que el original se copia byte a byte (con relectura) antes de
  reemplazarlo, igual que cualquier otro campo dañado. Datos sanos sin `parte` no se reescriben.
- Vuelta atrás: la v1 anterior ignora y conserva `parte`. Si en ella cambian historial/campaña,
  la nueva lo descarta (sin duplicar); si no cambian (p. ej. solo un peso), lo recupera. Un parte
  ya guardado no puede volver: su borrado va en la misma escritura que la entrada.
- Importar descarta `parte` **antes** de validar: una copia nunca reabre un parte; el resto de
  campos se conserva y el rechazo estricto sigue igual. Exportar no se puede pedir con el parte
  abierto. Sin sincronización entre pestañas (R4 sigue fuera de alcance).

**Pruebas (todas `NOT_RUN` en esta fase)**

| Prueba | Qué fija | Esperado |
|---|---|---|
| `tests/unit/r2-fix.test.mjs` | helper puro, carga/validación, desfasado/dañado con copia, `saveNow` y protecciones, escritura única, fallo y reintento, ida y vuelta de versiones, importación, cableado UI | ROJO en el candidato previo (falta `pending-report.js`/`saveNow`), VERDE en este |
| `tests/smoke/smoke.py` §4 | antes de guardar: parte pendiente y ninguna entrada; después: una entrada con la fecha de fin y sin parte | VERDE |
| `probes.py r2` | 3 recargas con el parte intacto; tras guardar, una entrada, fecha de fin, 02 desbloqueada, sin restos | `NO REPRODUCIDO` (candidato previo: `REPRODUCIDO`) |
| `probes.py r3` | A: guardado final fallido mantiene el parte con aviso, sin desbloquear, bytes intactos; reintento correcto. B: peso fallido en Parte → aviso existente, Exportar con lo de memoria, aviso limpio tras guardar | `NO REPRODUCIDO` (candidato previo: `REPRODUCIDO`, el parte se cerraba) |

Aviso veraz tras reintento: si el guardado inicial del parte falla, Done avisa «no duradero»;
el efecto de guardado reintenta con `saveNow` y usa su booleano real (no `guardadoFallido()`,
porque un rechazo protegido devuelve `false` sin marcarlo). Si el reintento guarda, el parte
pasa a duradero y se retira solo ese aviso; si después falla el guardado final, el aviso es
«reintentar» (el parte sigue guardado). Un fallo posterior no rebaja la durabilidad; el parte
solo se borra tras un guardado final correcto. `save()` sigue sin devolver nada.

Límites: una recarga de Chrome no es el cierre de la PWA en iOS.

---

- **Base:** `1a4bb6b` (rama `cesar/v1-goal-20261201`).
- **Estado de esta tanda:** `READY_FOR_CONTROLLER_TESTS`. Solo se han escrito archivos: **no se
  ha ejecutado nada** (ni Node, ni build, ni Chrome). Todo resultado abajo es `NOT_RUN` hasta que
  el controlador lo ejecute y pegue aquí comando, salida y código.
- **`src/`, `public/`, `vite.config.js`, el lockfile y `.github/` no se han tocado.** No hay commits.
- Esto **no** es un candidato aceptado: faltan ejecución (controlador), revisión (Astra) y
  prueba física (docs/prueba-iphone.md).

### Corrección tras la revisión independiente (REQUEST_CHANGES)

Solo se han tocado `tests/smoke/`, `tests/unit/plan.test.mjs` y este documento. **Nada se ha
ejecutado en este candidato: toda evidencia es `NOT_RUN`.** R2 sigue en espera de la decisión
de esquema/fecha.

| Hallazgo | Corrección | Dónde se comprueba |
|---|---|---|
| 1 · dispersión 0,0 tratada como 1 | `None` ≠ 0,0; 0,0 cumple, ausente/no finita no | `probe_logic.r1_pair`/`r1_summarize`; `test_probe_logic.R1Spread` |
| 2 · R1 concluyente con 0/1 intentos; cociente redondeado | `--trials` < 1 → salida 6; concluyente solo con exactamente 3 válidos; umbrales sin redondear | `probe_logic.validate_trials`/`classify_r1`; `R1Trials`, `R1Threshold` |
| 3 · salida 1 mezcla app y harness; evidencia perdida | Estados por sonda, evidencia conservada, sin clasificar ≠ harness | `probes.run_probe`/`check_guard`/`require_instrumentation`, `probe_logic.exit_code`; `ExitCodes` |
| 4 · importación válida sin confirmación comprobada | Tipo y texto del `confirm` exigidos; caso «Cancelar» con datos y pantalla intactos | `smoke.py` §5 (`check_confirm`) |
| Obs. · título de `plan.test.mjs` | Renombrado a independencia de objetos de fase; `src/` sin cambios | `tests/unit/plan.test.mjs` |
| Obs. · `count()` como «visible» | `is_visible` para el parte (R2) y el aviso (R3) | `probes.visible` |

## 1. Archivos de esta tanda

| Archivo | Propósito |
|---|---|
| `tests/fixtures/plan-v1.json` | Tabla escrita a mano: listas de ejercicios, cargas, pasos/segundos/minutos por semana y clase de día (ciclos 1 y 2), y secuencia exacta de los días 1 y 4 del ciclo 1 |
| `tests/unit/plan.test.mjs` | 56 días (ciclos 1 y 2) contra la tabla; expansión independiente del orden; invariantes; ciclo 3 = ciclo 2 |
| `tests/unit/catalog.test.mjs` | 38 ejercicios, nombres en inglés, guías SVG finitas, mapa de 7 MP4/7 pósteres (ruta exacta por id) leído como texto y comprobado en disco, jumping jacks y flexión inclinada sin vídeo, ausencia de `playbackRate` |
| `tests/unit/intro.test.mjs` | Intro A/B: catálogo y subtítulos literales, alternancia, tabla completa de la máquina de estados, bytes/SHA-256 de los 5 MP4 nuevos y sus pósteres, cableado (entrega síncrona, sin almacenamiento, guarda de doble toque) |
| `tests/unit/storage.test.mjs` | Estado vacío, datos antiguos, campos desconocidos, fechas imposibles, JSON dañado conservado byte a byte, varias copias, versión futura, fallos de lectura/escritura, copia que no coincide, importación rechazada sin escribir, ida y vuelta de exportación, racha día/mes/año |
| `tests/unit/audio.test.mjs` | `resume()` correcto/rechazado/lanza/sin efecto/pendiente, `interrupted`, `closed`, bajas de oyentes, voz inglesa (nunca española), ducking, `setAudioSession`, wake lock tardío |
| `tests/unit/music.test.mjs` | start/stop/flush, contexto cerrado, reloj congelado y salto al presente sin recuperar pasos, redoble, ducking, preset y tempo |
| `tests/helpers/fake-storage.mjs`, `tests/helpers/audio-mock.mjs` | Mocks sintéticos (sin datos reales) |
| `tests/check-dist.mjs` | Comprueba un `dist/` ya construido: base, inventario exacto de 7 MP4 + 7 pósteres en `media/`, 2 intros + 2 pósteres en `intro/` (bytes/SHA-256 aprobados), instructor, 3 MP3 aprobados, fuentes y HTML presentes, idénticos a `public/` y en el precache del SW. Salida 0/1/2 |
| `tests/smoke/intro.py` | Prueba enfocada de la intro y los 7 vídeos (ver `docs/mission-coaches-intro.md`). Salida 0/1/2 |
| `tests/smoke/harness.py` | Servidor en `127.0.0.1` con puerto libre, Chrome con perfil temporal, bloqueo de red externa, stub de voz silencioso, `dist/` verificado intacto |
| `tests/smoke/smoke.py` | Smoke del flujo (ver §3). Salida 0/1/2 |
| `tests/smoke/probes.py` | Sondas R1/R2/R3 (ver §4). Salida 0/3/4/5/1/2/6 (ver §4, «Estados y salida») |
| `tests/smoke/probe_logic.py` | Lógica pura de las sondas (clasificador R1, estados, códigos de salida); sin Playwright |
| `tests/smoke/test_probe_logic.py` | Tests `unittest` (solo biblioteca estándar) del clasificador; no lanzan Chrome |
| `scripts/voice-lines.mjs` | Inventario de frases por stdout; sin audio |
| `docs/prueba-iphone.md`, `docs/voz-direccion.md`, este archivo | Prueba física, voz y cierre |
| `package.json` | Solo `scripts`: `test:unit`, `test:dist`, `test:smoke`, `test:probes`, `test:intro`, `voice:lines` |
| `README.md` | Un enlace a este documento |

**Históricos:** `scripts/e2e.cjs` y `scripts/e2e-music.cjs` buscan textos que ya no existen
(«Día 1», «Empezar entrenamiento», pestañas antiguas), dependen de un `playwright` JS que no está
en `package.json` e imprimen errores sin fallar. Quedan como **históricos**; no se borran en este
lote. El smoke nuevo los sustituye cuando el controlador lo haya ejecutado en verde.

## 2. Comandos (para el controlador)

Prerrequisitos: Node ≥ 20 (CI usa 22), `node_modules` del lockfile, Python 3 con Playwright y
Google Chrome con H.264. Variables: `CHROME_PATH` (ejecutable de Chrome; si falta y no hay
navegador de Playwright, `NOT_RUN`), `DIST_DIR` (por defecto `./dist`), `HEADED=1` (opcional).

```bash
# Unit (sin dependencias). Gate G2: 3 veces y en dos zonas horarias.
node --test tests/unit/*.test.mjs
TZ=UTC node --test tests/unit/*.test.mjs
TZ=America/Bogota node --test tests/unit/*.test.mjs

# Build y comprobación del build con las dos rutas (G4). El último build es el de producción.
npm run build && node tests/check-dist.mjs --base /
BASE_PATH=/App-Ejercicios/ npm run build && node tests/check-dist.mjs --base /App-Ejercicios/

# Clasificador de sondas (solo biblioteca estándar; sin Chrome ni build)
python3 -B -m unittest discover -s tests/smoke -p 'test_*.py' -v

# Smoke sobre el build de producción (G5: 3 de 3 con salida 0; 2 = NOT_RUN no aprueba)
CHROME_PATH="/ruta/a/Google Chrome" python3 -B tests/smoke/smoke.py

# Sondas sobre la base intacta (registrar el veredicto en §4)
CHROME_PATH="/ruta/a/Google Chrome" python3 -B tests/smoke/probes.py all --trials 3

# Inventario de voz (solo lectura)
node scripts/voice-lines.mjs
```

`-B` evita `__pycache__` dentro del repo (los scripts también fijan `sys.dont_write_bytecode`).

## 3. Smoke: qué cubre y qué no

1. Base con las 4 explicaciones semanales; misión 02 bloqueada (el toque muestra el aviso y no abre briefing).
2. Manual con 38 ejercicios y filtro «Vídeos» = 7.
3. Iniciar misión 01 (aparece la intro, sin sesión ni temporizador; `harness.open_and_start` pulsa
   «Saltar intro») → **pausa** (contador quieto 1,5 s) → **continuar** (el contador baja).
4. AudioContext suspendido de verdad → aparece «Reactivar audio» → lo reanuda.
5. 37 pasos en orden con «Siguiente»; el último (`pecho`, 30 s) termina con su **tiempo real**.
   Nada se guarda antes de «Guardar parte»; después hay **una** entrada y la 02 se desbloquea.
6. Todas las frases habladas llevan `lang = en-US` (stub silencioso: no se oye nada).
7. Exportar = lo guardado; archivo inválido → aviso (`alert`) y datos intactos. Cada importación
   válida exige **exactamente un** diálogo `confirm` con el texto «Esto reemplazará los datos
   actuales. ¿Continuar?» (`src/screens/Progress.jsx:38`); si falta, el smoke falla.
   **Cancelar** la confirmación deja el almacenamiento idéntico y la pantalla sin pesos
   («Sin registrar», «0 registros»); **aceptar** reemplaza los datos y muestra «70.5 kg»;
   reimportar restaura.
8. **Offline real**: se apaga el servidor y se comprueba que rechaza conexiones; la recarga sale
   del service worker, conserva el progreso, los 7 MP4 de ejercicio y las 2 intros responden `206` a `Range: bytes=0-1023`,
   el vídeo de flexión avanza y la misión 02 arranca.
9. Falla ante cualquier petición no local o error de página/consola (en offline solo se toleran
   errores de carga de recursos, que se listan como nota). `dist/` se comprueba intacto (sha256).

**No es** un entrenamiento en tiempo real, no prueba audio audible, ni WebKit, ni iPhone.
Las métricas de audio son sintéticas (estado del contexto y nodos), no sonido percibido.

## 4. Hallazgos y sondas

| ID | Hallazgo (código de base) | Tratamiento | Sonda | Resultado sobre base |
|---|---|---|---|---|
| R1 | `beep()` (`src/lib/audio.js:97`) y `roll()` (`src/lib/music.js:188`) no comprueban `ctx.state`; con el reloj congelado se apilan en el mismo instante | Reproducir; arreglo solo si `REPRODUCIDO` | `probes.py r1` | **NOT_RUN** |
| R2 | El resultado de la misión vive solo en memoria (`fin`, `src/App.jsx:24`, `:118`) hasta «Guardar parte» | Reproducir. **El arreglo (campo `parte` y fecha de fin) queda en espera de decisión** | `probes.py r2` | **NOT_RUN** |
| R3 | `save()` ignora el `false` de `guardar()` (`src/lib/storage.js:183`); `datosRetenidos()` no registra el fallo; Parte no avisa | Reproducir; arreglo solo si `REPRODUCIDO` | `probes.py r3` | **NOT_RUN** |
| R4 | Varias pestañas se sobrescriben (`src/App.jsx:26`, sin evento `storage`) | En espera (semántica de combinación) | — | NOT_RUN |
| R5 | Tras un hueco largo el temporizador resta todo al paso actual (`src/screens/Session.jsx:173-186`); la duración incluye pausas (`:205`) | Solo documentar | — (punto 4 de la prueba física) | NOT_RUN |
| R6 | `scripts/e2e*.cjs` obsoletos | Sustituidos por `tests/smoke/` (históricos, no borrados) | — | — |
| R7 | El workflow despliega sin tests (`.github/workflows/deploy.yml:26-32`) | En espera (pipeline de producción) | — | — |
| R8 | `src/data/media.js` usa `import.meta.env` | Revisado como texto + disco (`catalog.test.mjs`) y en navegador (smoke) | — | NOT_RUN |
| R9 | Cerrar el editor de peso de Base sin cambios vuelve a registrar el peso con fecha de hoy (`src/screens/Home.jsx:24-33`, `:132`) | Anotar, no cambiar | — | — |
| H1 | «Uso mi música»: `unlockAudio()` (`App.jsx:106`) antes que `setAudioSession('ambient')` (`Session.jsx:113`) | Orden observado; efecto en iOS solo físico | prueba física 5 | NOT_RUN |
| H2 | `onend/onerror` tardío de una frase cancelada puede subir/bajar la música (`audio.js:134-148`) | Solo físico | prueba física 3 | NOT_RUN |
| H3 | La voz de iOS interrumpe Web Audio | Solo físico | prueba física 3-4 | NOT_RUN |

### Criterios de las sondas

- **R1**: misión 04 (datos sintéticos desbloquean 1-3). Tras 2,5 s en el paso 1, se suspende el
  contexto real y se recorren 3 descansos de 10 s (12 pitidos y 3 redobles esperados); se reanuda
  con «Reactivar audio» y se mide 2,5 s más. Control idéntico sin suspensión. Un veredicto
  concluyente exige **exactamente 3** intentos, todos válidos: `--trials` < 1 se rechaza sin lanzar
  Chrome (salida 6), y 1, 2 o ≥ 4 intentos se ejecutan pero dan `NO CONCLUYENTE`. `REPRODUCIDO` si
  en **3 de 3** hay ≥ 9 pitidos iniciados con el contexto parado (dispersión ≤ 0,05 s; **0,0 s
  —reloj congelado— cumple**, la dispersión ausente no), redobles superpuestos ≥ 3 en el mismo
  instante **y** pico ≥ 2× el control. `NO REPRODUCIDO` si en 3 de 3 no hay inicios atrasados y el
  pico < 2×. Cualquier otra cosa, o un intento inválido (contexto no congelado, sin reanudar,
  control sin señal o con < 9 pitidos, pico no medible) → `NO CONCLUYENTE` con su motivo.
  Picos, cociente y dispersión se comparan **sin redondear**; solo la evidencia impresa se redondea
  (4 decimales). Lógica en `tests/smoke/probe_logic.py`, cubierta por `test_probe_logic.py`.
  Mide la señal digital de Chrome antes de `destination`, no lo que se oye.
- **R2**: tras terminar la misión 01 se recarga en «Misión cumplida». `REPRODUCIDO` si no queda
  ni parte **visible** (`is_visible`, no solo presente en el DOM) ni entrada ni misión cumplida.
  Una recarga de Chrome ≠ cierre de PWA en iOS. **El arreglo de R2 sigue en espera** de la
  decisión de esquema/fecha; esta corrección no lo toca.
- **R3**: `setItem` falla solo después de terminar (lectura y datos previos sanos). `REPRODUCIDO`
  si la UI desbloquea la 02, el almacenamiento no cambia y Parte **no** muestra un aviso **visible**
  ni tras la misión ni tras registrar un peso. Tras recargar se informa lo que realmente quedó.

### Estados y salida de `probes.py`

Cada sonda informa un **estado de ejecución** separado de su veredicto; una sonda que falla
conserva la evidencia ya reunida (p. ej. los intentos R1 completados) y no impide ejecutar ni
informar las demás. `PROBE_RESULT` se imprime siempre, con las sondas no ejecutadas marcadas.

| Estado | Significado | Veredicto |
|---|---|---|
| `COMPLETADA` | La sonda terminó | `REPRODUCIDO` / `NO REPRODUCIDO` / `NO CONCLUYENTE` (mediciones o precondiciones inválidas) |
| `FALLO_APLICACION` | Errores de página/consola o peticiones no locales durante la sonda | ninguno |
| `FALLO_HARNESS` | Instrumentación propia (`window.__o28`, `window.__r1`) ausente: demostrado | ninguno |
| `FALLO_SIN_CLASIFICAR` | Excepción de origen no establecido (p. ej. una pantalla que no aparece: puede ser la app o un selector) | ninguno |
| `NO_EJECUTADA` | Seleccionada pero no llegó a ejecutarse | ninguno |

Salida (prevalece la primera que aplique): 1 `FALLO_HARNESS` o `dist/` modificado · 5
`FALLO_SIN_CLASIFICAR`/`NO_EJECUTADA` · 4 `FALLO_APLICACION` · 3 alguna `NO CONCLUYENTE` · 0 todas
concluyentes. Aparte: 2 `NOT_RUN` (prerrequisito ausente) y 6 uso inválido (sin lanzar Chrome).
Ninguna excepción se convierte en `REPRODUCIDO`. En `smoke.py` la salida sigue siendo 0/1/2; una
excepción inesperada se imprime como «sin clasificar», no como fallo del harness.

Los tests unitarios **no** fijan el comportamiento de R1-R3 (ni el actual ni el deseado): solo
las sondas los investigan. Un arreglo futuro debe añadir su prueba roja → verde.

## 5. Gates y estado

| Gate | Condición | Estado |
|---|---|---|
| G1 Base | Unit + smoke en verde con `src` idéntico a `1a4bb6b`; sondas registradas | NOT_RUN |
| G2 Unit | 3 ejecuciones, también `TZ=UTC` y `TZ=America/Bogota`, 0 fallos/skip/todo | NOT_RUN |
| G3 Sensibilidad | Cambios temporales (deshechos después) hacen fallar el test esperado: un segundo del plan (`plan.test.mjs`), la conservación del original (`storage.test.mjs`), el idioma de la voz (`audio.test.mjs`), un MP4 del mapa (`catalog.test.mjs`) | NOT_RUN |
| G4 Build | `npm run build` + `check-dist` con `/` y `/App-Ejercicios/` | NOT_RUN |
| G5 Smoke | 3 de 3 con salida 0, sin peticiones externas ni procesos abiertos | NOT_RUN |
| G6 Arreglos | Fuera de esta tanda: solo tras `REPRODUCIDO`, con prueba roja → verde y commit propio | No aplica |
| G7 Alcance | Solo `tests/`, `docs/`, `scripts/voice-lines.mjs`, `README.md`, `package.json#scripts` | Pendiente de `git status`/diff del controlador |
| G8 Entrega | `git diff --check` limpio, nada publicado | NOT_RUN |

## 6. Límites y riesgos

- Ningún resultado de esta tanda está ejecutado. Si el controlador encuentra un test que falla
  sobre la base, el test es sospechoso **antes** que la app: revisar el valor esperado frente al
  código, sin cambiar `src/` para que pase.
- El smoke tarda al menos ~35 s por el último paso real; las sondas R1 ~4-5 min con 3 intentos.
- El bloqueo de red usa un proxy inexistente y reglas de resolución de Chrome; además se registra
  toda petición de página no local. Las peticiones internas del service worker no las ve
  Playwright, pero el SW solo sirve el precache local.
- Chromium sin códecs propietarios no reproduce los MP4: el smoke da `NOT_RUN` en vez de fallar.
- `tests/check-dist.mjs` reconoce el manifiesto de precache por patrón `url:"…"`; si cambia el
  formato de salida de Workbox, puede dar un falso fallo (revisar `dist/sw.js`).

## 7. Condiciones de entrega al controlador

1. Ejecutar §2 en el worktree limpio y pegar aquí comando, salida resumida, código y versiones
   (Node, Python, Playwright, Chrome).
2. Registrar el veredicto de R1-R3 sobre la base antes de cualquier arreglo.
3. Astra revisa el diff de esta tanda. Si se cambia código después, la aprobación deja de valer.
4. La prueba física y la escucha de la voz las hace una persona; no se dan por hechas aquí.
5. Sin publicación: no hay push, PR ni despliegue en este lote.
