// Descargar fotos y vídeos de obra (nº 279): lo usan las fotos del plano, las de Equipos, el informe y la pantalla Fotos.

import { db, fileBlob } from '../core/db.js';
import { modal, toast, download, logError } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { mountAnnotatedPhoto, flattenAnnotatedPhoto } from './photoannotate.js';

const MEDIA_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

/** Nombre de carpeta o archivo válido en Windows, Android y Mac (se conservan tildes y espacios). */
export const pathSafe = (t) => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '') || 'sin nombre';

/** Contenido de una foto o vídeo y su extensión: { blob, ext }, o null si no está en este dispositivo. */
export async function mediaFile(id) {
  const blob = await fileBlob(id).catch(() => null);
  if (!blob) return null;
  const meta = await db.get('files', id).catch(() => null);
  const fromName = /\.([a-z0-9]{2,5})$/i.exec(meta?.name || '')?.[1];
  return { blob, ext: (MEDIA_EXT[blob.type] || fromName || (/^video\//.test(blob.type) ? 'mp4' : 'jpg')).toLowerCase() };
}

/** Descarga el archivo tal como se guardó. */
export async function downloadOriginal(id, base) {
  const f = await mediaFile(id);
  if (f) download(`${base}.${f.ext}`, f.blob);
  else toast('No se encontró el archivo en este dispositivo', 'error');
}

/** Foto con sus anotaciones dibujadas (JPEG) sin tenerla en pantalla; null si no tiene. */
export async function flattenPhoto(ctx, id) {
  // Se monta fuera de la pantalla con las mismas piezas que el visor y se aplana
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0', width: '400px', height: '300px', pointerEvents: 'none' });
  document.body.appendChild(box);
  try {
    const view = await mountAnnotatedPhoto(box, ctx, id);
    const flat = view ? await flattenAnnotatedPhoto(box) : null;
    view?.destroy();
    return flat;
  } finally {
    box.remove();
  }
}

/** Botón «Descargar» de un visor (nº 199): si la foto montada en `box` tiene anotaciones, se elige con ellas o la original. */
export function downloadShown(box, id, base) {
  if (!(box.querySelector('svg.markups .markups-saved')?.childElementCount > 0)) return downloadOriginal(id, base);
  return chooseVersion(id, base, () => flattenAnnotatedPhoto(box));
}

/** Foto con anotaciones: se pregunta si se quiere con ellas o la original. `flatten` da la foto con los dibujos. */
export function chooseVersion(id, base, flatten) {
  const { el, close } = modal({
    title: 'Descargar foto',
    sheet: true,
    body: `<div class="photo-source">
      <button type="button" class="source-btn" data-dl="marked">${icon('pencil', 26)}<span><strong>Con anotaciones</strong><small>La foto con los dibujos y textos</small></span></button>
      <button type="button" class="source-btn" data-dl="original">${icon('camera', 26)}<span><strong>Original</strong><small>La foto tal como se hizo</small></span></button>
    </div>`,
  });
  el.querySelector('[data-dl=original]').addEventListener('click', () => { close(); downloadOriginal(id, base); });
  el.querySelector('[data-dl=marked]').addEventListener('click', async () => {
    close();
    const blob = await flatten().catch(logError('Fotos: foto con anotaciones'));
    if (blob) download(`${base}_anotada.jpg`, blob);
    else downloadOriginal(id, base);
  });
}
