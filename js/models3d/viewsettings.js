// Ajustes del visor 3D sin estado (nº 88): niveles de calidad de imagen, preferencia guardada en el dispositivo,
// nivel recomendado según el hardware y las vistas estándar (3D, planta y alzados).

// ---------- Calidad de imagen (nº 88) ----------
// Básico: para teléfonos sencillos (resolución 1×, materiales simples, baja aún más la resolución mientras se mueve).
// Medio: bordes suavizados y hasta 1,5× de resolución. Alto: resolución completa de la pantalla (hasta 3×), sombras y
// aristas dibujadas. «Automática» elige según la memoria, los núcleos y la tarjeta gráfica del dispositivo.
export const QUALITY = {
  basic: { label: 'Básico', ratio: 1, moveRatio: 0.6, aa: false, cheap: true, desc: 'Para teléfonos sencillos: menos resolución y movimiento fluido.' },
  medium: { label: 'Medio', ratio: 1.5, moveRatio: 1, aa: true, desc: 'Equilibrado: bordes suaves y buena resolución.' },
  high: { label: 'Alto', ratio: 3, moveRatio: null, aa: true, shadows: true, edges: true, desc: 'Máximo detalle: resolución completa, sombras y aristas. Para gama alta y PC.' },
};
const LS_QUALITY = 'obraplan.m3dQuality';
export function qualityPref() {
  try {
    const v = localStorage.getItem(LS_QUALITY);
    return QUALITY[v] ? v : 'auto';
  } catch {
    return 'auto';
  }
}
export function setQualityPref(v) {
  try {
    localStorage.setItem(LS_QUALITY, v);
  } catch {
    /* sin almacenamiento */
  }
}
/** Nivel recomendado para este dispositivo (memoria, núcleos y, si se conoce, la tarjeta gráfica). */
export function autoQuality(gpu = '') {
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  // Gráficas de gama de entrada conocidas (Mali antiguas, Adreno 3xx-5xx y 60x/61x, PowerVR antiguas)
  if (/Mali-(4|T6|T7|G3|G5[12])|Adreno \(TM\) [345]\d\d|Adreno \(TM\) 6[01]\d|PowerVR (SGX|Rogue GE)/i.test(gpu)) return 'basic';
  if (mem <= 3 || cores <= 4) return 'basic';
  if (mem >= 8 && cores >= 8) return 'high';
  return 'medium';
}

export const STD_VIEWS = [
  { id: 'iso', label: 'Vista 3D', dir: [1, 0.8, 1] },
  { id: 'top', label: 'Planta (desde arriba)', dir: [0, 1, 0.0001] },
  { id: 'front', label: 'Alzado frontal', dir: [0, 0, 1] },
  { id: 'back', label: 'Alzado posterior', dir: [0, 0, -1] },
  { id: 'left', label: 'Alzado izquierdo', dir: [-1, 0, 0] },
  { id: 'right', label: 'Alzado derecho', dir: [1, 0, 0] },
];
