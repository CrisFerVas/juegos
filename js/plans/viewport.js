// Vista del plano en el visor: zoom, desplazamiento y conversión de coordenadas (sacado de viewer.js).
// `state` es el estado del visor ({ scale, tx, ty }, se comparte con el resto del visor); `onApply` se llama tras cada cambio
// (redibujado nítido del PDF, selección, comparación...).

export const MIN_SCALE = 0.05;

/** Tamaño de los iconos del plano según su tamaño en pantalla (nº 52): 40 % con el plano pequeño, 100 % desde 1600 px. */
export const pinScaleFor = (planPx) => Math.min(1, Math.max(0.4, planPx / 1600));

export function createViewport({ state, stage, canvas, W, H, maxScale, onApply }) {
  const apply = () => {
    stage.style.transform = `translate(${state.tx}px, ${state.ty}px) scale(${state.scale})`;
    // Tamaño de pines, fotos, enlaces y adjuntos proporcional al plano en pantalla: pequeños con el plano entero
    // a la vista (no lo tapan aunque haya muchos) y crecen al ampliar hasta su tamaño normal.
    const pinScale = pinScaleFor(Math.max(W, H) * state.scale);
    stage.style.setProperty('--inv', pinScale / state.scale);
    stage.classList.toggle('pins-compact', pinScale < 0.7);
    onApply?.();
  };
  const fitScale = () => {
    const r = canvas.getBoundingClientRect();
    return Math.min(r.width / W, r.height / H) * 0.95;
  };
  const fit = () => {
    const r = canvas.getBoundingClientRect();
    state.scale = fitScale();
    state.tx = (r.width - W * state.scale) / 2;
    state.ty = (r.height - H * state.scale) / 2;
    apply();
  };
  const zoomAt = (factor, cx, cy) => {
    const next = Math.min(maxScale, Math.max(MIN_SCALE, state.scale * factor));
    const k = next / state.scale;
    state.tx = cx - (cx - state.tx) * k;
    state.ty = cy - (cy - state.ty) * k;
    state.scale = next;
    apply();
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
    if (lastSize && width && height) {
      state.tx += (width - lastSize.width) / 2;
      state.ty += (height - lastSize.height) / 2;
      apply();
    }
    lastSize = { width, height };
  }).observe(canvas);
  return { apply, fit, fitScale, zoomAt, zoomCenter, centerOn, toPlan };
}
