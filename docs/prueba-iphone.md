# Prueba física en iPhone (aceptación B)

Esta prueba la hace una persona con el iPhone real y el **build exacto** del candidato.
Las pruebas automáticas (Node, smoke y sondas en Chrome) **no** sustituyen nada de lo de aquí:
no oyen el altavoz, no son Safari/WebKit y no reproducen las interrupciones de iOS.

Antes de empezar hay que acordar **cómo llega ese build al iPhone** (publicarlo requiere una
autorización aparte; esta guía no la da).

## Antes de empezar

1. Anota: modelo de iPhone, versión de iOS, build/commit probado, contexto (Safari o PWA
   instalada) y salida de audio (altavoz, auriculares con cable, Bluetooth).
2. Exporta una copia desde el **mismo contexto** que vas a probar (Parte → Copia de seguridad →
   Exportar) y comprueba en Archivos que el JSON existe. Safari y la PWA instalada pueden tener
   datos **separados**.
3. Usa tu avance normal. **No reinicies, no importes y no borres los datos del sitio**: eso
   elimina el progreso local.
4. Marca cada punto como **pasa**, **falla** o **no probado**, con la hora si falla.

## Checklist

| # | Qué comprobar | Cómo | Resultado | Notas (hora, paso) |
|---|---|---|---|---|
| 1 | Actualización conserva el progreso | Abre la versión nueva en Safari y, por separado, en la PWA. Las misiones cumplidas y el historial siguen ahí. | | |
| 2 | Sonido | Altavoz y auriculares; modo silencio activado y desactivado. Música de la app, pitidos 3-2-1, redoble antes del trabajo y voz (inglés) que se entienda. Anota también cómo se percibe la voz. | | |
| 3 | Fallo original (música que se corta o queda baja) | Al menos 10 min con voz y 10 min sin voz. Si la música se corta o queda baja, anota la hora y el paso. | | |
| 4 | Interrupciones | Llamada, Siri, bloqueo de pantalla, cambio de app, desconectar auriculares. Al volver: ¿en qué paso y con cuánto tiempo estás? (R5) ¿Suena una ráfaga de pitidos/redobles? (R1) ¿Aparece y funciona «Reactivar audio»? | | |
| 5 | Spotify / Apple Music | Cierra Operación 28 del todo. Con tu música sonando, ábrela con «Uso mi música» ya elegido y empieza (H1: ¿se corta tu música?). Después cambia de modo de música durante la sesión. | | |
| 6 | Vídeos | Los 7 en Manual (flexión, zancada atrás, marcha, sentadilla con el instructor original; plancha, buenos días y puente de glúteo con los nuevos) y los que salen en sesión: cada uno muestra SU ejercicio, se mueven, velocidad normal, pausa, vuelta de segundo plano, modo avión. Repite con Reducir movimiento y con Modo de bajo consumo. | | |
| 6b | Intro de misión | Pulsa «Iniciar misión»: ¿se oye la voz en inglés (con la voz activada) y se lee el texto? Deja que termine: no debe empezar sola; pulsa «Empezar misión» y comprueba que suenan voz, pitidos y música. Otra misión: debe salir la otra intro (A/B). Prueba también «Saltar intro», doble toque rápido (no debe pausar la sesión), bloquear la pantalla durante la intro (al volver sigue en pausa), voz desactivada (intro sin sonido), Reducir movimiento (no se reproduce sola), modo silencio y «Uso mi música» con Spotify sonando (¿la corta la intro?). | | |
| 7 | Misión real completa | Haz una misión entera en tiempo real. **Guarda el parte antes de cerrar la app** (en la base 1a4bb6b un cierre en «Misión cumplida» pierde la misión, ver R2). Debe haber **una** entrada, con fecha correcta, y la siguiente misión desbloqueada. | | |
| 8 | Offline | Tras una carga completa: modo avión, cierra la app, vuelve a abrirla. El progreso sigue y una misión empieza. | | |

**Candidato con arreglo R2 (fase final):** el punto 7 cambia. Termina una misión, en «Misión
cumplida» **cierra la PWA del todo** (deslizar en el selector de apps), vuelve a abrirla: debe
reaparecer el mismo parte (misión, minutos y fecha del día en que terminaste). Ciérrala y ábrela
otra vez; después pulsa «Guardar parte». Debe haber **una** entrada con esa fecha y la siguiente
misión desbloqueada; al reabrir ya no aparece el parte. Si es posible, repite terminando antes de
medianoche y guardando después: la fecha debe ser la del final. Ninguna de estas comprobaciones
físicas está hecha (`NOT_RUN`).

## Criterio

- **B se aprueba** cuando pasan todos los puntos aplicables, o la persona responsable acepta
  **por escrito** una limitación concreta.
- **Siempre bloquea**: perder progreso, quedarse sin audio recuperable o no poder terminar una misión.
- Si el fallo original no reaparece, queda como **«no reproducido»**, no como resuelto.
- Un fallo reabre un arreglo concreto; no se corrige nada durante la prueba.

## Qué no cubre

- No hay panel de diagnóstico en la app para esta prueba (propuesta `?qa=1` en espera). El
  parámetro `?qa=1` existente solo expone contadores de la música en la consola.
- Las notas de esta prueba no deben incluir datos personales (peso, fechas reales) si se
  comparten fuera del dispositivo.
