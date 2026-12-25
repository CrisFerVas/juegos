// Vista del plano en el visor: zoom, desplazamiento y conversión de coordenadas (sacado de viewer.js).
// `state` es el estado del visor ({ scale, tx, ty }, se comparte con el resto del visor); `onApply` se llama tras cada cambio
// (redibujado nítido del PDF, selección, comparación...).

import { moving, perfLevel } from '../core/perf.js';

const MIN_ZOOM = 0.85; // al alejar, como mucho un poco menos que el plano entero en pantalla (nº 263)
/**
 * Posición de un eje (nº 263): si el plano cabe, centrado y fijo; si no, se mueve sin dejar un hueco mayor que lo que sobresale, y
 * como mucho media pantalla (así cualquier punto se puede llevar al centro, lejos de las barras).
 */
const hold = (pos, size, view) => {
  if (size <= view) return (view - size) / 2;
  const slack = Math.min(view / 2, size - view);
  return Math.min(slack, Math.max(view - size - slack, pos));
};
// Cuánto puede cambiar la escala a mitad de un gesto sin reajustar los pines, según la potencia del dispositivo (nº 260): son
// ~2-5 px que no se notan en movimiento, y recalcular decenas de pines en cada fotograma era lo que más costaba al ampliar
const PIN_STEP = [0.03, 0.1, 0.2];

/** Tamaño de los iconos del plano según su tamaño en pantalla (nº 52): 40 % con el plano pequeño, 100 % desde 1600 px. */
export const pinScaleFor = (planPx) => Math.min(1, Math.max(0.4, planPx / 1600));

export function createViewport({ state, stage, canvas, W, H, maxScale, onApply }) {
  let pending = 0;
  const apply = (inGesture = false) => {
    cancelAnimationFrame(pending);
    pending = 0;
    const r = canvas.getBoundingClientRect(), whole = fitScale(r); // medir antes de escribir: después obligaría al navegador a recalcularlo todo (nº 260)
    if (r.width && r.height) {
      state.tx = hold(state.tx, W * state.scale, r.width);
      state.ty = hold(state.ty, H * state.scale, r.height);
    }
    if (state.scale !== appliedScale || !laidAt) inGesture === true ? freeze() : layOut();
    appliedScale = state.scale;
    stage.style.transform = `translate(${state.tx}px, ${state.ty}px) scale(${state.scale})`;
    clearTimeout(pinTimer);
    if (inGesture === true && Math.abs(state.scale / drawnScale - 1) < PIN_STEP[perfLevel()]) pinTimer = setTimeout(sizePins, 120);
    else sizePins();
    onApply?.(whole);
  };
  let drawnScale = 0, pinTimer = 0, appliedScale = 0, freezeTimer = 0;
  // Mientras cambia la escala, anotaciones y pines son capas ya dibujadas que la gráfica solo estira; sin esto las volvía a dibujar
  // desde cero en cada fotograma. Al parar se dibujan una vez a su tamaño exacto y quedan nítidas (nº 261 y 262)
  let laidAt = 0;
  const layOut = () => { // las anotaciones, al tamaño que tienen en pantalla: a tamaño de hoja la capa sería enorme
    const scale = (laidAt = state.scale);
    for (const svg of stage.querySelectorAll(':scope > .markups, :scope > .runs')) {
      Object.assign(svg.style, { width: `${W * scale}px`, height: `${H * scale}px`, transformOrigin: '0 0', transform: `scale(${1 / scale})`, willChange: 'transform' });
    }
  };
  const thaw = () => {
    stage.classList.remove('zooming');
    if (laidAt !== state.scale) layOut();
  };
  const freeze = () => {
    const grown = state.scale / laidAt;
    if (!laidAt || grown > 4 || grown < 0.2) layOut(); // si cambia mucho se dibujan otra vez, para que no se vean borrosas
    stage.classList.add('zooming');
    clearTimeout(freezeTimer);
    freezeTimer = setTimeout(thaw, 140);
  };
  const sizePins = () => {
    if (state.scale === drawnScale) return;
    drawnScale = state.scale;
    // Tamaño de pines, fotos, enlaces y adjuntos proporcional al plano en pantalla: pequeños con el plano entero
    // a la vista (no lo tapan aunque haya muchos) y crecen al ampliar hasta su tamaño normal.
    const pinScale = pinScaleFor(Math.max(W, H) * state.scale);
    stage.style.setProperty('--inv', pinScale / state.scale);
    stage.style.setProperty('--px', 1 / state.scale); // 1 px de pantalla en px del plano (trazos de metrados, nº 201)
    stage.classList.toggle('pins-compact', pinScale < 0.7);
  };
  /** Durante los gestos: como mucho una vez por fotograma (con dos dedos llegan dos avisos en cada uno). */
  const applySoon = () => {
    moving();
    pending ||= requestAnimationFrame(() => apply(true));
  };
  const fitScale = (r = canvas.getBoundingClientRect()) => Math.min(r.width / W, r.height / H) * 0.95;
  const fit = () => {
    const r = canvas.getBoundingClientRect();
    state.scale = fitScale();
    state.tx = (r.width - W * state.scale) / 2;
    state.ty = (r.height - H * state.scale) / 2;
    apply();
  };
  const zoomAt = (factor, cx, cy, done = apply) => {
    const next = Math.min(maxScale, Math.max(fitScale() * MIN_ZOOM, state.scale * factor));
    const k = next / state.scale;
    state.tx = cx - (cx - state.tx) * k;
    state.ty = cy - (cy - state.ty) * k;
    state.scale = next;
    done();
  };
  const zoomCenter = (factor) => {
    const r = canvas.getBoundingClientRect();
    zoomAt(factor, r.width / 2, r.height / 2);
  };
  const centerOn = (x, y, scale) => {
    const r = canvas.getBoundingClientRect();
    if (scale) state.scale = scale;
    state.tx = r.width / 2 - x * W * state.scale;
    state.ty = r.height / 2 - y * H * state.scale;
    apply();
  };
  /**
   * Vuelve a ver el plano entero con una animación fotograma a fotograma (nº 190): cada paso es como un pellizco
   * (escala y posición recalculadas + `apply`), así el plano se ve siempre completo y nítido mientras se mueve.
   * El zoom gira alrededor del punto que no se mueve entre el inicio y el final.
   */
  let anim = 0;
  const fitAnimated = (ms = 200) => {
    const r = canvas.getBoundingClientRect();
    const s0 = state.scale, x0 = state.tx, y0 = state.ty;
    const s1 = fitScale(), x1 = (r.width - W * s1) / 2, y1 = (r.height - H * s1) / 2;
    const id = ++anim;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || (Math.abs(s1 / s0 - 1) < 0.01 && Math.hypot(x1 - x0, y1 - y0) < 2)) return fit();
    const zooming = Math.abs(s1 - s0) > 1e-9;
    // Punto del plano que queda quieto en pantalla: t0 + s0·q = t1 + s1·q
    const qx = zooming ? (x0 - x1) / (s1 - s0) : 0, qy = zooming ? (y0 - y1) / (s1 - s0) : 0;
    const t0 = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const step = (now) => {
      if (id !== anim || !canvas.isConnected) return;
      const k = ease(Math.min(1, (now - t0) / ms));
      if (zooming) {
        state.scale = s0 * Math.pow(s1 / s0, k);
        state.tx = x0 + s0 * qx - state.scale * qx;
        state.ty = y0 + s0 * qy - state.scale * qy;
      } else {
        state.tx = x0 + (x1 - x0) * k;
        state.ty = y0 + (y1 - y0) * k;
      }
      if (k >= 1) return fit();
      apply(true);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  // Cualquier gesto nuevo detiene la animación
  canvas.addEventListener('pointerdown', () => { anim++; }, true);
  /** Convierte coordenadas de pantalla en coordenadas normalizadas (0-1) del plano. */
  const toPlan = (clientX, clientY) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left - state.tx) / state.scale / W,
      y: (clientY - r.top - state.ty) / state.scale / H,
    };
  };
  // Mantener el centro visible cuando cambia el tamaño del lienzo (rotación, lista lateral...).
  let lastSize = null;
  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    // Con el plano entero a la vista (p. ej. al girar el teléfono) se ajusta al nuevo tamaño: si no, quedaba muy pequeño o cortado
    if (lastSize && width && height && state.scale <= fitScale(lastSize) * 1.08) fit();
    else if (lastSize && width && height) {
      state.tx += (width - lastSize.width) / 2;
      state.ty += (height - lastSize.height) / 2;
      apply();
    }
    lastSize = { width, height };
  }).observe(canvas);
  return { apply, layOut, applySoon, fit, fitAnimated, fitScale, zoomAt, zoomCenter, centerOn, toPlan };
}
