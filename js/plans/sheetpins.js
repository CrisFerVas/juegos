// Pines de un plano: tareas, RFI, fotos, enlaces y adjuntos. Los pinta el visor y también el carrusel, en los planos vecinos (nº 243).
import { statusOf, isOverdue } from '../core/db.js';
import { esc } from '../core/ui.js';
import { rfiStatus, isRfiOverdue } from '../project/rfis.js';
import { photoPinsHTML } from './photopins.js';
import { linkPinsHTML } from './linkpins.js';

/**
 * Punto de fotos al que va pegada una tarea (nº 123), o null. Las tareas creadas desde las fotos de un punto se dibujan como una
 * insignia junto al icono de la cámara, para que se vea que la tarea está en esa foto. Las de antes (sin `photoPinId`) se reconocen
 * porque se colocaban a la misma altura que el punto y un poco a su derecha. Si el punto ya no está, la tarea queda donde se guardó.
 */
export function photoOfTask(t, photoPins) {
  if (t.photoPinDetached) return null;
  if (t.photoPinId) return photoPins.find((p) => p.id === t.photoPinId) || null;
  if (!t.photoIds?.length || t.x == null) return null;
  return photoPins.find((p) => Math.abs(p.points[0][1] - t.y) < 1e-6 && t.x - p.points[0][0] > 0 && t.x - p.points[0][0] < 0.25) || null;
}

/** Posición de la tarea en el plano (la del punto de fotos si va pegada a él). */
export function taskPosition(t, photoPins) {
  const ph = photoOfTask(t, photoPins);
  return ph ? { x: ph.points[0][0], y: ph.points[0][1] } : { x: t.x, y: t.y };
}

/** RFI colocados en un plano. */
export const rfisOfSheet = (ctx, sheet) => ctx.rfis.filter((r) => r.sheetId === sheet.id && r.x != null);
const rfiPinsHTML = (rfis, W, H) => rfis.map((r) => `<button class="pin rfi-pin ${isRfiOverdue(r) ? 'pin-overdue' : ''}" data-rfi-pin="${esc(r.id)}"
          style="left:${r.x * W}px;top:${r.y * H}px;--c:${rfiStatus(r.status).color}" title="RFI ${r.number} ${esc(r.title)}">RFI ${r.number}</button>`).join('');

/** HTML de la capa de pines. `photos` = null oculta las fotos (pero no despega sus tareas); `links` = null oculta los enlaces. */
export function pinsHTML({ ctx, sheet, tasks, photoPins, photos = photoPins, links, rfis = rfisOfSheet(ctx, sheet), placingId = null }) {
  const W = sheet.width, H = sheet.height;
  const onPhoto = new Map(); // punto de fotos → nº de tareas ya pegadas (se ponen en fila)
  return [...tasks]
    .sort((a, b) => a.number - b.number)
    .map((t) => {
      const ph = photoOfTask(t, photoPins);
      const k = ph ? onPhoto.get(ph.id) || 0 : 0;
      if (ph) onPhoto.set(ph.id, k + 1);
      const { x, y } = taskPosition(t, photoPins);
      return `<button class="pin ${isOverdue(t) ? 'pin-overdue' : ''} ${t.id === placingId ? 'pin-placing' : ''} ${ph ? 'pin-on-photo' : ''}" data-pin="${t.id}"
          ${ph ? `data-on-photo="${esc(ph.id)}"` : ''} style="left:${x * W}px;top:${y * H}px;--c:${statusOf(t.status).color}${ph ? `;--k:${k}` : ''}"
          title="#${t.number} ${esc(t.title)}${ph ? ' · en la foto' : ''}">${t.number}</button>`;
    })
    .join('') + (photos ? photoPinsHTML(photos, W, H) : '') + (links ? linkPinsHTML(links, ctx, W, H) : '') + rfiPinsHTML(rfis, W, H);
}
