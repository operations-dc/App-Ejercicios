# Dirección de voz

Estado a la base `1a4bb6b`. Este documento **no** genera, copia ni integra audio.

## 1. Lo que está aprobado y en producción (por defecto)

- **Voz del dispositivo en inglés** vía `speechSynthesis` (`src/lib/audio.js`):
  `SPEECH_LANG = 'en-US'`, `rate = 1.05`, preferencia de voz en-US → en-GB → otra inglesa;
  si no hay voz inglesa se deja `lang = en-US` y el motor elige. **Nunca** se elige una voz española.
- Frases fijas en `src/data/speech-en.js` (`LINES.prep/rest/work/side/done`) y nombres de
  ejercicio en inglés para los 38 ids (`SPEECH_EN`). La interfaz sigue en español.
- Sin TTS externo, sin archivos de audio de voz, sin coste.
- **Propuesta para v1: mantener exactamente esto.** La voz nueva no bloquea v1; sí lo bloquearía
  que la voz actual no se entienda o falle en la prueba física (docs/prueba-iphone.md, punto 2).

Limitación conocida: la API no informa del género de la voz y las voces disponibles varían por
dispositivo e iOS; elegir por nombre no garantiza una voz concreta.

## 2. Muestras que NO están aprobadas

| Muestra | Estado |
|---|---|
| Dos tomas Qwen en español | **Rechazadas**. No se reutilizan. |
| Dos pruebas en español con voz predefinida | **Sin aceptar**. |
| Voz masculina militar en inglés (prueba local) | Dirección **preferida a futuro**; sonó mejor en la prueba local, pero **no está aprobada como biblioteca**. |

Ninguna de estas muestras está en el repositorio ni en el build, y este lote no las añade.

## 3. Sin integración en este lote

No hay cambios en `src/`, `public/`, `pickVoice`, `SPEECH_LANG`, frases, volúmenes ni tempo.

## 4. Opciones futuras

| Opción | Ventajas | Coste / riesgo |
|---|---|---|
| Voz del dispositivo (actual) | Sin coste, offline, ya integrada | Timbre y género variables; calidad según iOS |
| Clips pregrabados | Voz estable y offline | Requiere aprobación de la voz, licencia documentada, límite de tamaño (precache del SW), alternativa a la voz del dispositivo, y volver a probar interrupciones y volumen con música en iPhone |

## 5. Condiciones antes de crear una biblioteca de voz

1. Inventario exacto de frases: `node scripts/voice-lines.mjs` (o `--json`). Calcula las frases
   únicas de los ciclos 1 y 2 (el 3+ repite el 2), incluidos cambio de lado y cierre, con
   caracteres y usos. Es de solo lectura: no genera audio ni llama a proveedores. Las cifras
   salen al ejecutarlo; aquí no se copian porque este lote no lo ha ejecutado.
2. La persona responsable aprueba **5 frases de muestra** (preparación, trabajo, descanso,
   cambio de lado y cierre), escuchadas solas y con la música de la app.
3. Licencia y procedencia documentadas.
4. Autorización expresa para integrar y presupuesto, si lo hay. Sin eso, nada se genera.
