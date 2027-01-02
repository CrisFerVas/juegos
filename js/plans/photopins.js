// Fotos de obra colocadas sobre el plano.
// Cada punto de fotos es un documento del almacén "markups" con type 'photo':
// { points: [[x, y]], photoIds: [...], caption, author, createdAt }  (coordenadas normalizadas 0-1)

import { db, uid, fileBlob, saveFile } from '../core/db.js';
import { esc, avatar, modal, toast, confirmDialog, choosePhotos, userName, fmtDateTime, ICON_PHOTO_PIN, fileSafe } from '../core/ui.js';
import { isVideo } from '../media/video.js';
import { icon } from '../core/icons.js';
import { savePhotos } from '../media/media.js';
import { copyPhotoMarkups } from '../media/photoannotate.js';
import { openMediaWindow } from '../media/mediawindow.js';
import { downloadShown } from '../media/photodownload.js';
import { openPhotoAnnotator } from '../media/photoeditor.js';

import { trashPin, trashPart } from '../project/trashitems.js';

export async function loadPhotoPins(projectId, sheetId, docs = null) {
  return (docs || (await db.byProject('markups', projectId))).filter((m) => m.type === 'photo' && m.sheetId === sheetId && !m.trashedAt);
}

/** HTML de los iconos de cámara (en la capa de pines, tamaño constante en pantalla). */
export function photoPinsHTML(pins, W, H) {
  return pins
    .map((p) => {
      const n = p.photoIds.length;
      return `<button class="photo-pin" data-photo-pin="${esc(p.id)}" style="left:${p.points[0][0] * W}px;top:${p.points[0][1] * H}px"
        title="${esc(p.caption || `${n} foto(s) o vídeo(s)`)}" aria-label="Ver ${n} foto(s) o vídeo(s)">${ICON_PHOTO_PIN}</button>`;
    })
    .join('');
}

/** Pide las fotos (cámara o galería) y guarda el punto directamente. */
export async function addPhotoPin(ctx, sheet, point) {
  const files = await choosePhotos({ title: 'Fotos y vídeos en este punto', video: true });
  if (!files.length) return null;
  const nv = files.filter(isVideo).length, np = files.length - nv;
  const what = [np ? `${np} foto${np > 1 ? 's' : ''}` : '', nv ? `${nv} vídeo${nv > 1 ? 's' : ''}` : ''].filter(Boolean).join(' y ');
  // Sin ventana de descripción (nº 198): las fotos se guardan al momento y se vuelve al plano; la descripción se añade
  // después desde el visor de fotos (⋮)
  const ids = await savePhotos(ctx.project.id, files);
  if (!ids.length) {
    toast('No se guardó ningún archivo (formato no compatible)', 'error');
    return null;
  }
  if (ids.length < files.length) toast(`${files.length - ids.length} archivo(s) no se pudieron leer`, 'error');
  const saved = {
    id: uid(),
    projectId: ctx.project.id,
    sheetId: sheet.id,
    type: 'photo',
    points: [[point.x, point.y]],
    photoIds: ids,
    caption: '',
    author: userName(),
    createdAt: Date.now(),
  };
  await db.put('markups', saved);
  toast(ids.length > 1 ? `${what} añadidos al plano` : nv ? 'Vídeo añadido al plano' : 'Foto añadida al plano');
  return saved;
}

/**
 * Visor de fotos a pantalla completa con deslizamiento entre fotos.
 * `actions`: { canEdit, onChange(), onCreateTask(pin, photoIds) }
 */
export const ICON_EYE = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
export const ICON_MOVE = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/></svg>';
export const ICON_TRASH = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';

/** Menú de una foto del plano (pulsación larga): ver, mover o eliminar. */
export function photoPinMenu(pin, { view, move, remove }) {
  const n = pin.photoIds.length;
  const { el, close } = modal({
    title: pin.caption || (n > 1 ? `${n} fotos` : 'Foto'),
    sheet: true,
    body: `
      <div class="photo-source">
        <button type="button" class="source-btn" data-act="view">${ICON_EYE}<span><strong>Ver ${n > 1 ? 'fotos' : 'foto'}</strong><small>Abrir, anotar o añadir más</small></span></button>
        <button type="button" class="source-btn" data-act="move">${ICON_MOVE}<span><strong>Mover</strong><small>Toca el nuevo punto en el plano</small></span></button>
        <button type="button" class="source-btn source-danger" data-act="remove">${ICON_TRASH}<span><strong>Eliminar</strong><small>${n > 1 ? `Las lleva a la papelera (30 días)` : 'La lleva a la papelera (30 días)'}</small></span></button>
      </div>`,
  });
  const acts = { view, move, remove };
  el.querySelectorAll('[data-act]').forEach((b) =>
    b.addEventListener('click', () => {
      close();
      acts[b.dataset.act]?.();
    })
  );
}

/**
 * Elimina un punto de fotos tras confirmar. Devuelve true si se eliminó.
 * Va a la papelera del proyecto (nº 81); `keepFiles` (visor con deshacer) solo cambia el aviso.
 */
export async function deletePhotoPin(ctx, pin, { keepFiles = false } = {}) {
  const n = pin.photoIds.length;
  if (!(await confirmDialog(n > 1 ? `¿Eliminar este punto y sus ${n} fotos? Irán a la papelera durante 30 días.` : '¿Eliminar esta foto del plano? Irá a la papelera durante 30 días.'))) return false;
  // A la papelera con el mismo id: deshacer en el visor (↶) lo recupera tal cual
  await trashPin(pin);
  toast(`${n > 1 ? 'Fotos en la papelera' : 'Foto en la papelera'}${keepFiles ? ' · puedes deshacerlo con ↶' : ''}`);
  return true;
}

/**
 * Visor de las fotos de un punto. Con `record(antes, después)` (copias del punto, o null si no existe)
 * los borrados se pueden deshacer; lo que se quita va a la papelera del proyecto (nº 81).
 */
export function openPhotoViewer(ctx, pin, { canEdit, onChange, onCreateTask, record = null }) {
  const snap = () => structuredClone(pin);
  const sheet = ctx.sheets?.find((s) => s.id === pin.sheetId);

  const addMore = async () => {
    const files = await choosePhotos({ title: 'Añadir fotos o vídeos a este punto', video: true });
    if (!files.length) return;
    const ids = await savePhotos(ctx.project.id, files);
    if (!ids.length) return toast('No se guardó ningún archivo', 'error');
    const before = snap();
    pin.photoIds.push(...ids);
    await db.put('markups', pin);
    record?.(before, snap());
    toast(ids.length > 1 ? `${ids.length} archivos añadidos` : 'Añadido');
    onChange?.();
    win.show(pin.photoIds.length - 1);
  };
  const makeTask = async () => {
    // La tarea recibe copias de las fotos: así cada una se puede borrar por separado
    const copies = [];
    for (const id of pin.photoIds) {
      const blob = await fileBlob(id);
      if (!blob) continue;
      const copy = await saveFile(ctx.project.id, blob, (await db.get('files', id))?.name || 'foto.jpg');
      await copyPhotoMarkups(ctx.project.id, id, copy); // las anotaciones viajan con la foto
      copies.push(copy);
    }
    win.close();
    onCreateTask?.(pin, copies);
  };
  const removeOne = async (id, isVid) => {
    if (!(await confirmDialog(`¿Eliminar ${isVid ? 'este vídeo' : 'esta foto'}?`))) return;
    const before = snap();
    pin.photoIds = pin.photoIds.filter((x) => x !== id);
    if (!pin.photoIds.length) {
      await db.del('markups', pin.id);
      win.close();
    } else {
      await db.put('markups', pin);
      win.show();
    }
    await trashPart({ ...before, id: pin.id, projectId: pin.projectId, sheetId: pin.sheetId, type: 'photo' }, [id]);
    if (record) {
      record(before, pin.photoIds.length ? snap() : null);
      toast('En la papelera · puedes deshacerlo con ↶');
    } else toast('En la papelera');
    onChange?.();
  };
  const removeAll = async () => {
    const before = snap();
    if (!(await deletePhotoPin(ctx, pin, { keepFiles: !!record }))) return;
    if (record) record(before, null);
    win.close();
    onChange?.();
  };

  const win = openMediaWindow(ctx, {
    ids: () => pin.photoIds,
    describe: (id, i, isVid) => {
      const n = pin.photoIds.length;
      return {
        at: pin.createdAt,
        buttons: [
          // Con anotaciones, se elige entre la foto con ellas dibujadas o la original (nº 199)
          { icon: 'download', label: 'Descargar', attrs: 'id="pv-download"', run: (box) => downloadShown(box, id, `${fileSafe(sheet?.name) || 'plano'}_foto_${String(i + 1).padStart(2, '0')}`) },
          canEdit && !isVid && { icon: 'pencil', label: 'Anotar', main: true, attrs: 'id="pv-annotate"', run: () => openPhotoAnnotator(ctx, id).then(() => win.show()) },
          canEdit && { icon: 'camera', label: 'Añadir', more: 'fotos', attrs: 'id="pv-add-btn"', run: addMore },
        ].filter(Boolean),
        data: `
          <div class="pv-meta">${avatar({ name: pin.author || 'Sin nombre' })}
            <span><b>${esc(pin.author || 'Sin nombre')}</b><small>${[fmtDateTime(pin.createdAt), sheet?.name].filter(Boolean).map(esc).join(' · ')}</small></span>
          </div>
          ${canEdit
            ? `<textarea class="pv-caption" id="pv-caption" rows="2" placeholder="Añade una descripción…" aria-label="Descripción">${esc(pin.caption || '')}</textarea>`
            : pin.caption ? `<p class="pv-caption-ro">${esc(pin.caption)}</p>` : ''}`,
        items: !canEdit ? '' : `
          <button type="button" class="pv-item" data-pv="task">${icon('tasks')}<span>Crear tarea con ${n > 1 ? 'todo' : isVid ? 'el vídeo' : 'la foto'}</span></button>
          <button type="button" class="pv-item" data-pv="delete-one">${icon('trash')}<span>Eliminar ${isVid ? 'este vídeo' : 'esta foto'}</span></button>
          <span class="pv-sep" aria-hidden="true"></span>
          <button type="button" class="pv-item danger" data-pv="delete-all">${icon('trash')}<span>Eliminar punto${n > 1 ? ` (${n})` : ''}</span></button>`,
        bind: (root) => {
          root.querySelector('#pv-caption')?.addEventListener('change', async (e) => {
            pin.caption = e.target.value.trim();
            await db.put('markups', pin);
            onChange?.();
          });
          root.querySelector('[data-pv=task]')?.addEventListener('click', makeTask);
          root.querySelector('[data-pv=delete-one]')?.addEventListener('click', () => removeOne(id, isVid));
          root.querySelector('[data-pv=delete-all]')?.addEventListener('click', removeAll);
        },
      };
    },
  });
}
