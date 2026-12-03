// Demostraciones en vídeo locales (MP4 sin audio) y su póster (fotograma del mismo vídeo).
// Mapa cerrado: SOLO estos siete ids exactos. Los cuatro originales (flexión, zancada atrás,
// marcha, sentadilla; velocidad ya integrada en el MP4) más plancha, buenos días y puente de
// glúteo con nuevos instructores. Cada vídeo muestra exactamente su ejercicio; el resto de
// ejercicios usa la guía animada SVG existente (nunca el vídeo de otro ejercicio).
const BASE = import.meta.env.BASE_URL;

export const DEMO_VIDEOS = Object.freeze({
  flexion: `${BASE}media/flexion.mp4`,
  zancada_atras: `${BASE}media/zancada-atras.mp4`,
  marcha: `${BASE}media/marcha.mp4`,
  sentadilla: `${BASE}media/sentadilla.mp4`,
  plancha: `${BASE}media/plancha.mp4`,
  buenos_dias: `${BASE}media/buenos_dias.mp4`,
  puente_gluteo: `${BASE}media/puente_gluteo.mp4`,
});

export const DEMO_POSTERS = Object.freeze({
  flexion: `${BASE}media/posters/flexion.webp`,
  zancada_atras: `${BASE}media/posters/zancada_atras.webp`,
  marcha: `${BASE}media/posters/marcha.webp`,
  sentadilla: `${BASE}media/posters/sentadilla.webp`,
  plancha: `${BASE}media/posters/plancha.webp`,
  buenos_dias: `${BASE}media/posters/buenos_dias.webp`,
  puente_gluteo: `${BASE}media/posters/puente_gluteo.webp`,
});

export const hasVideo = (id) => Object.prototype.hasOwnProperty.call(DEMO_VIDEOS, id);
export const posterFor = (id) => (Object.prototype.hasOwnProperty.call(DEMO_POSTERS, id) ? DEMO_POSTERS[id] : null);
export const VIDEO_COUNT = Object.keys(DEMO_VIDEOS).length;
// Instructor original (imagen central de la Base): no se sustituye.
export const INSTRUCTOR_IMG = `${BASE}img/instructor.webp`;
// Intro previa a la misión (ver src/data/intro.js): URL local dentro de la base.
export const introUrl = (rel) => `${BASE}${rel}`;
