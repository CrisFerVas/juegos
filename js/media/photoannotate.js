// Fotos con sus anotaciones: verlas, ampliarlas, copiarlas y sacarlas dibujadas. El editor está en `photoeditor.js` (nº 274).
// Las anotaciones de una foto son documentos "markups" con sheetId = 'photo:<id del archivo>'.

import { db, fileUrl, thumbUrl, uid, fileIsVideo, fileSize } from '../core/db.js';
import { fmtSize } from '../core/ui.js';
import { createMarkupLayer } from '../plans/markup.js';

const photoKey = (fileId) => `photo:${fileId}`;
/** Peso de la foto o el vídeo, arriba a la izquierda de los visores (nº 300). */
async function addWeight(container, fileId) {
  const size = await fileSize(fileId);
  if (!size) return;
  const el = document.createElement('span');
  el.className = 'photo-weight';
  el.textContent = fmtSize(size);
  el.title = 'Lo que pesa este archivo';
  container.appendChild(el);
}
const TAP_TOLERANCE = 6;
export const MAX_ZOOM = 8;

/**
 * Muestra una foto con sus anotaciones, ajustada al contenedor.
 * Con `zoomable`, el usuario puede ampliarla: pellizco con dos dedos, doble toque, Ctrl + rueda del ratón
 * y botones −/100%/+; con zoom, se desplaza arrastrando (o con la rueda). `onSwipe(±1)` recibe los
 * deslizamientos horizontales cuando la foto no está ampliada (para pasar de foto). `weight`: su peso sobre la foto (nº 300).
 * Devuelve { layer, toPhoto(x, y), zoomAt, panBy, resetZoom, destroy() } o null si no está disponible.
 */
export async function mountAnnotatedPhoto(container, ctx, fileId, { zoomable = false, onSwipe = null, weight = zoomable } = {}) {
  const url = await fileUrl(fileId);
  if (!url) {
    container.innerHTML = '<p class="pv-missing">Foto no disponible sin conexión</p>';
    return null;
  }
  // Vídeo (nº 111): reproductor del sistema (pantalla completa, velocidad…); no se anota ni se amplía aquí
  if (await fileIsVideo(fileId)) {
    container.innerHTML = '';
    container.classList.add('photo-frame', 'video-frame');
    const v = document.createElement('video');
    Object.assign(v, { src: url, controls: true, playsInline: true, preload: 'metadata' });
    v.className = 'photo-stage-video';
    container.appendChild(v);
    if (weight) await addWeight(container, fileId);
    const noop = () => {};
    return { video: true, layer: null, toPhoto: () => ({ x: 0, y: 0 }), zoomAt: noop, panBy: noop, resetZoom: noop, zoom: 1, scale: 1, width: 0, height: 0, onZoom: noop, destroy: () => v.pause() };
  }
  const img = new Image();
  img.src = url;
  img.alt = '';
  img.draggable = false;
  img.className = 'photo-stage-img';
  try {
    await img.decode();
  } catch {
    /* se mostrará igualmente al cargar */
  }
  const W = img.naturalWidth || 1600, H = img.naturalHeight || 1200;
  container.innerHTML = '';
  container.classList.add('photo-frame');
  const stage = document.createElement('div');
  stage.className = 'photo-stage';
  Object.assign(stage.style, { width: `${W}px`, height: `${H}px` });
  stage.appendChild(img);
  container.appendChild(stage);

  let view = null;
  const layer = createMarkupLayer({ ctx, sheet: { id: photoKey(fileId), width: W, height: H }, stage, getScale: () => view?.scale ?? 1, store: 'obraplan.photoMarkup' });
  view = zoomStage(container, stage, W, H, { zoomable, onSwipe, onApply: () => layer.refreshSelection() });
  view.layer = layer;
  if (weight) await addWeight(container, fileId);
  await layer.load();
  return view;
}

/**
 * Ajusta `stage` (de W × H) a su contenedor y permite ampliarlo y moverlo: lo usan las fotos y las páginas de los documentos
 * de Especificaciones (nº 289). Mismas opciones y misma respuesta que `mountAnnotatedPhoto`, sin `layer`.
 */
export function zoomStage(container, stage, W, H, { zoomable = false, onSwipe = null, onApply = () => {} } = {}) {
  // Escala total = escala de ajuste × zoom. (lx, ly) = esquina superior izquierda de la foto en el contenedor.
  let base = 1, zoom = 1, lx = 0, ly = 0, cw = 0, ch = 0;
  let scale = 1;
  let onZoom = () => {};
  const clamp = () => {
    const sw = W * scale, sh = H * scale;
    lx = sw <= cw ? (cw - sw) / 2 : Math.min(0, Math.max(cw - sw, lx));
    ly = sh <= ch ? (ch - sh) / 2 : Math.min(0, Math.max(ch - sh, ly));
  };
  const apply = () => {
    clamp();
    stage.style.transform = `translate(${lx}px, ${ly}px) scale(${scale})`;
    onApply();
    onZoom(zoom);
  };
  const fit = () => {
    // Tamaño sin transformaciones: mientras la ventana entra con zoom, el rectángulo en pantalla es más pequeño (nº 178)
    const r = { width: container.clientWidth, height: container.clientHeight };
    if (!r.width || !r.height) return;
    // Mantiene el centro visible al cambiar el tamaño (p. ej. al girar el móvil)
    const cx = cw ? (cw / 2 - lx) / scale : W / 2, cy = ch ? (ch / 2 - ly) / scale : H / 2;
    cw = r.width;
    ch = r.height;
    base = Math.min(cw / W, ch / H);
    scale = base * zoom;
    lx = cw / 2 - cx * scale;
    ly = ch / 2 - cy * scale;
    apply();
  };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(container);
  const api = {
    toPhoto(clientX, clientY) {
      const r = stage.getBoundingClientRect();
      return { x: (clientX - r.left) / r.width, y: (clientY - r.top) / r.height };
    },
    /** Zoom (1 = foto entera) alrededor de un punto de la pantalla; por defecto, el centro. */
    zoomAt(factor, clientX, clientY) {
      const r = container.getBoundingClientRect();
      const cx = clientX == null ? cw / 2 : clientX - r.left, cy = clientY == null ? ch / 2 : clientY - r.top;
      const nz = Math.min(MAX_ZOOM, Math.max(1, zoom * factor));
      const k = nz / zoom;
      zoom = nz;
      scale = base * zoom;
      lx = cx - (cx - lx) * k;
      ly = cy - (cy - ly) * k;
      apply();
    },
    panBy(dx, dy) {
      lx += dx;
      ly += dy;
      apply();
    },
    resetZoom() {
      zoom = 1;
      scale = base;
      apply();
    },
    get zoom() { return zoom; },
    get scale() { return scale; },
    width: W,
    height: H,
    onZoom(fn) { onZoom = fn; fn(zoom); },
    destroy: () => ro.disconnect(),
  };
  if (zoomable) attachZoomGestures(container, api, { onSwipe });
  return api;
}

/**
 * Lista de fotos y vídeos para miniaturas: [{ id, url, video }]. Las fotos llevan la dirección de su miniatura
 * ligera (nº 177); el visor abre la foto entera con `mountAnnotatedPhoto`.
 */
export async function mediaList(ids) {
  return Promise.all(ids.map(async (id) => {
    const video = await fileIsVideo(id);
    return { id, url: video ? await fileUrl(id) : await thumbUrl(id), video };
  }));
}
/** Miniatura de una foto o de un vídeo (primer fotograma con ▶). `attrs` = atributos extra (p. ej. data-photo="2"). */
export function mediaThumb(m, attrs = '', alt = '') {
  if (!m.video) return `<img src="${m.url}" alt="${alt}" decoding="async" ${attrs} />`;
  return `<video class="media-thumb-video" src="${m.url ? `${m.url}#t=0.1` : ''}" muted playsinline preload="metadata" aria-label="${alt || 'Vídeo'}" ${attrs}></video><span class="media-play" aria-hidden="true"></span>`;
}

/** Rueda del ratón: Ctrl + rueda (o pellizco del touchpad) amplía; sin Ctrl, desplaza la foto ampliada. */
export function photoWheel(view) {
  return (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault(); // evita el zoom de toda la página
      const k = e.deltaMode === 1 ? 0.05 : 0.002;
      view.zoomAt(Math.exp(-e.deltaY * k), e.clientX, e.clientY);
    } else if (view.zoom > 1.001) {
      e.preventDefault();
      const k = e.deltaMode === 1 ? 16 : 1;
      view.panBy(-e.deltaX * k, -e.deltaY * k);
    }
  };
}

/** Gestos de zoom y desplazamiento para los visores de fotos (sin dibujo). */
function attachZoomGestures(container, view, { onSwipe }) {
  container.classList.add('zoomable');
  const ctrls = document.createElement('div');
  ctrls.className = 'photo-zoom';
  ctrls.innerHTML = `
    <button type="button" data-z="out" aria-label="Alejar">−</button>
    <button type="button" data-z="fit" class="photo-zoom-val" title="Ver la foto entera">100%</button>
    <button type="button" data-z="in" aria-label="Acercar">＋</button>`;
  container.appendChild(ctrls);
  ctrls.addEventListener('pointerdown', (e) => e.stopPropagation());
  const acts = { in: () => view.zoomAt(1.5), out: () => view.zoomAt(1 / 1.5), fit: () => view.resetZoom() };
  ctrls.querySelectorAll('[data-z]').forEach((b) => onTap(b, () => acts[b.dataset.z]()));
  view.onZoom((z) => {
    ctrls.querySelector('.photo-zoom-val').textContent = `${Math.round(z * 100)}%`;
    ctrls.querySelector('[data-z=out]').disabled = z <= 1.001;
    ctrls.querySelector('[data-z=in]').disabled = z >= MAX_ZOOM;
    container.classList.toggle('zoomed', z > 1.001);
  });

  container.addEventListener('wheel', photoWheel(view), { passive: false });

  const pts = new Map();
  let g = null;
  let lastTap = { t: -Infinity, x: 0, y: 0 };
  const pinchInfo = () => {
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  container.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    container.setPointerCapture?.(e.pointerId);
    if (pts.size === 2) g = { type: 'pinch', ...pinchInfo() };
    else if (pts.size === 1) g = { type: 'drag', sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false, zoomed: view.zoom > 1.001 };
  });
  container.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !g) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.type === 'pinch') {
      if (pts.size < 2) return;
      const n = pinchInfo();
      view.panBy(n.mx - g.mx, n.my - g.my);
      view.zoomAt(n.d / g.d, n.mx, n.my);
      Object.assign(g, n);
    } else if (g.type === 'drag') {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > TAP_TOLERANCE) g.moved = true;
      if (g.zoomed) view.panBy(e.clientX - g.x, e.clientY - g.y);
      g.x = e.clientX;
      g.y = e.clientY;
    }
  });
  const end = (e) => {
    if (!pts.delete(e.pointerId)) return;
    const cur = g;
    if (cur?.type === 'pinch' || cur?.type === 'ignore') {
      g = pts.size ? { type: 'ignore' } : null; // el dedo que queda no desplaza ni pasa de foto
      return;
    }
    g = null;
    if (!cur || e.type === 'pointercancel') return;
    const dx = e.clientX - cur.sx, dy = e.clientY - cur.sy;
    if (cur.moved) {
      // Deslizar para pasar de foto (solo sin zoom)
      if (!cur.zoomed && onSwipe && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) onSwipe(dx < 0 ? 1 : -1);
      return;
    }
    // Doble toque: ampliar en ese punto o volver a la foto entera
    const now = performance.now();
    if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      if (view.zoom > 1.001) view.resetZoom();
      else view.zoomAt(2.5, e.clientX, e.clientY);
      lastTap = { t: -Infinity, x: 0, y: 0 };
    } else lastTap = { t: now, x: e.clientX, y: e.clientY };
  };
  container.addEventListener('pointerup', end);
  container.addEventListener('pointercancel', end);
}

/**
 * Asigna la acción de un botón al levantar el dedo sobre él (además del clic), sin duplicarla.
 * Algunos navegadores móviles descartan el clic del primer toque que sigue a un trazo.
 */
export function onTap(btn, fn) {
  if (!btn) return;
  let downOnIt = false;
  let lastUp = -Infinity; // el clic que sigue a un toque ya atendido se ignora (no los toques siguientes)
  btn.addEventListener('pointerdown', () => (downOnIt = true));
  btn.addEventListener('pointerup', (e) => {
    if (downOnIt && !btn.disabled) {
      lastUp = performance.now();
      fn(e);
    }
    downOnIt = false;
  });
  btn.addEventListener('pointerleave', () => (downOnIt = false));
  btn.addEventListener('click', (e) => {
    if (btn.disabled || performance.now() - lastUp < 700) return;
    fn(e);
  });
}

/** Borra las anotaciones de una foto (al eliminarla). */
export async function deletePhotoMarkups(projectId, fileId) {
  for (const m of await db.byProject('markups', projectId)) if (m.sheetId === photoKey(fileId)) await db.del('markups', m.id);
}

/** Copia las anotaciones de una foto a su copia (p. ej. al crear una tarea con las fotos). */
export async function copyPhotoMarkups(projectId, fromFileId, toFileId) {
  for (const m of await db.byProject('markups', projectId)) {
    if (m.sheetId !== photoKey(fromFileId)) continue;
    const { _rev, ...rest } = m;
    await db.put('markups', { ...rest, id: uid(), sheetId: photoKey(toFileId) });
  }
}

/**
 * Foto montada con `mountAnnotatedPhoto` con sus anotaciones dibujadas encima, como JPEG a la resolución original
 * (para descargarla, nº 178). Devuelve null si la foto no tiene anotaciones.
 */
export async function flattenAnnotatedPhoto(container) {
  const img = container.querySelector('.photo-stage-img');
  const svg = container.querySelector('svg.markups');
  if (!img || !svg || !svg.querySelector('.markups-saved')?.childElementCount) return null;
  const copy = svg.cloneNode(true);
  copy.querySelectorAll('.markups-draft, .markups-sel, .markups-clipwin').forEach((g) => g.remove());
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.style.fontFamily = getComputedStyle(container).fontFamily;
  const MAX_PIXELS = 16_000_000; // tope seguro de lienzo en navegadores móviles (fotos de 48-50 Mpx)
  const rawW = img.naturalWidth, rawH = img.naturalHeight;
  const k = rawW * rawH > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / (rawW * rawH)) : 1;
  const W = Math.max(1, Math.round(rawW * k)), H = Math.max(1, Math.round(rawH * k));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try {
    const over = new Image();
    over.src = url;
    await over.decode();
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, W, H);
    g.drawImage(over, 0, 0, W, H);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
    canvas.width = canvas.height = 0;
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
