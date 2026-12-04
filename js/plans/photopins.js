// Fotos de obra colocadas sobre el plano.
// Cada punto de fotos es un documento del almacén "markups" con type 'photo':
// { points: [[x, y]], photoIds: [...], caption, author, createdAt }  (coordenadas normalizadas 0-1)

import { db, uid, fileUrl, fileBlob, saveFile, fileIsVideo } from '../core/db.js';
import { esc, modal, toast, confirmDialog, choosePhotos, userName, fmtDateTime, ICON_PHOTO_PIN, listenWhile, download, logError } from '../core/ui.js';
import { isVideo } from '../media/video.js';
import { icon } from '../core/icons.js';
import { savePhotos } from '../media/media.js';
import { mountAnnotatedPhoto, openPhotoAnnotator, copyPhotoMarkups, flattenAnnotatedPhoto } from '../media/photoannotate.js';

const MEDIA_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
// Nombre de descarga solo en ASCII (Chrome descarta los nombres con tildes en algunos casos)
const fileSafe = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
import { trashPin, trashPart } from '../project/trashitems.js';

export async function loadPhotoPins(projectId, sheetId) {
  return (await db.byProject('markups', projectId)).filter((m) => m.type === 'photo' && m.sheetId === sheetId && !m.trashedAt);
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
    toast('No se pudo leer ningún archivo (formato no compatible)', 'error');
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
export async function openPhotoViewer(ctx, pin, { canEdit, onChange, onCreateTask, record = null }) {
  const snap = () => structuredClone(pin);
  let index = 0;
  let current = null; // foto montada (con anotaciones)
  let menuOpen = false; // menú desplegable de opciones (nº 121): empieza plegado; se mantiene al pasar de foto
  const urls = await Promise.all(pin.photoIds.map(fileUrl));
  const { el, close } = modal({ title: pin.caption || 'Fotos', full: true, body: '<div class="pv"></div>' });
  const root = el.querySelector('.pv');
  const titleEl = el.querySelector('.modal-head h2');

  const draw = async () => {
    const n = pin.photoIds.length;
    const isVid = await fileIsVideo(pin.photoIds[index]);
    const kind = isVid ? 'Vídeo' : 'Foto';
    titleEl.textContent = n > 1 ? `${kind} ${index + 1} de ${n}` : kind;
    root.innerHTML = `
      <div class="pv-stage">
        <div class="pv-photo" id="pv-photo"></div>
        <div class="pv-top">
          <button type="button" class="pv-top-btn" id="pv-download" title="Descargar ${kind.toLowerCase()}" aria-label="Descargar ${kind.toLowerCase()}">${icon('download')}<span>Descargar</span></button>
          ${canEdit && !isVid ? `<button type="button" class="pv-top-btn" id="pv-annotate" title="Anotar foto" aria-label="Anotar foto">${icon('pencil')}<span>Anotar</span></button>` : ''}
        </div>
        ${n > 1 ? `
          <button type="button" class="pv-nav prev" aria-label="Foto anterior" ${index === 0 ? 'disabled' : ''}>‹</button>
          <button type="button" class="pv-nav next" aria-label="Foto siguiente" ${index === n - 1 ? 'disabled' : ''}>›</button>
          <div class="pv-dots">${pin.photoIds.map((_, i) => `<span class="${i === index ? 'on' : ''}"></span>`).join('')}</div>` : ''}
      </div>
      <div class="pv-menu${menuOpen ? ' open' : ''}">
        <div class="pv-panel" id="pv-panel" role="menu" aria-label="Opciones de ${kind.toLowerCase()}">
          <div class="pv-meta">
            <span class="pv-meta-ico" aria-hidden="true">${icon('camera', 18)}</span>
            <span><b>${esc(pin.author || 'Sin nombre')}</b><small>${esc(fmtDateTime(pin.createdAt))}${n > 1 ? ` · ${n} archivos` : ''}</small></span>
          </div>
          ${canEdit
            ? `<textarea class="pv-caption" id="pv-caption" rows="2" placeholder="Añade una descripción...">${esc(pin.caption || '')}</textarea>`
            : pin.caption ? `<p class="pv-caption-ro">${esc(pin.caption)}</p>` : ''}
          ${canEdit ? `
          <div class="pv-items">
            <button type="button" class="pv-item" role="menuitem" data-pv="add">${icon('plus')}<span>Añadir fotos o vídeos</span></button>
            <button type="button" class="pv-item" role="menuitem" data-pv="task">${icon('tasks')}<span>Crear tarea con ${n > 1 ? 'todo' : isVid ? 'el vídeo' : 'la foto'}</span></button>
            <button type="button" class="pv-item" role="menuitem" data-pv="delete-one">${icon('trash')}<span>Eliminar ${isVid ? 'este vídeo' : 'esta foto'}</span></button>
            <span class="pv-sep" aria-hidden="true"></span>
            <button type="button" class="pv-item danger" role="menuitem" data-pv="delete-all">${icon('trash')}<span>Eliminar punto${n > 1 ? ` (${n})` : ''}</span></button>
          </div>` : ''}
        </div>
        <div class="pv-menu-row">
        ${canEdit ? `<button type="button" class="pv-add-btn" id="pv-add-btn" title="Añadir fotos o vídeos a este punto" aria-label="Añadir fotos o vídeos a este punto">${icon('camera')}<span>Añadir</span></button>` : ''}
        <button type="button" class="pv-menu-btn" id="pv-menu-btn" aria-expanded="${menuOpen}" aria-controls="pv-panel"
          title="${menuOpen ? 'Cerrar opciones' : 'Opciones e información'}" aria-label="Opciones e información">${icon(menuOpen ? 'chevronDown' : 'more')}</button>
        </div>
      </div>`;
    // Foto con sus anotaciones
    mountAnnotatedPhoto(root.querySelector('#pv-photo'), ctx, pin.photoIds[index], { zoomable: true, onSwipe: (d) => go(d) }).then((v) => {
      if (current) current.destroy();
      current = v;
    });
    const menu = root.querySelector('.pv-menu');
    const menuBtn = root.querySelector('#pv-menu-btn');
    const setMenu = (on) => {
      menuOpen = on;
      menu.classList.toggle('open', on);
      menuBtn.setAttribute('aria-expanded', String(on));
      menuBtn.title = on ? 'Cerrar opciones' : 'Opciones e información';
      menuBtn.innerHTML = icon(on ? 'chevronDown' : 'more');
    };
    menuBtn.addEventListener('click', () => setMenu(!menuOpen));
    // Tocar la foto pliega el menú (sin impedir el zoom ni el deslizamiento)
    root.querySelector('.pv-stage').addEventListener('pointerdown', (e) => {
      if (menuOpen && !e.target.closest('.pv-menu')) setMenu(false);
    });
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());
    menu.addEventListener('wheel', (e) => e.stopPropagation());
    root.querySelector('#pv-annotate')?.addEventListener('click', async () => {
      await openPhotoAnnotator(ctx, pin.photoIds[index]);
      draw();
    });
    // Descargar (nº 199): con anotaciones, elegir entre la foto con ellas dibujadas o la original
    root.querySelector('#pv-download').addEventListener('click', async () => {
      const id = pin.photoIds[index];
      const sheet = ctx.sheets?.find((s) => s.id === pin.sheetId);
      const base = `${fileSafe(sheet?.name) || 'plano'}_foto_${String(index + 1).padStart(2, '0')}`;
      const original = async () => {
        const blob = await fileBlob(id).catch(() => null);
        if (!blob) return toast('No se encontró el archivo en este dispositivo', 'error');
        const meta = await db.get('files', id).catch(() => null);
        const fromName = /\.([a-z0-9]{2,5})$/i.exec(meta?.name || '')?.[1];
        download(`${base}.${(MEDIA_EXT[blob.type] || fromName || (isVid ? 'mp4' : 'jpg')).toLowerCase()}`, blob);
      };
      const box = root.querySelector('#pv-photo');
      if (isVid || !(box.querySelector('svg.markups .markups-saved')?.childElementCount > 0)) return original();
      const { el: dlg, close: closeDlg } = modal({
        title: 'Descargar foto',
        sheet: true,
        body: `<div class="photo-source">
          <button type="button" class="source-btn" data-dl="marked">${icon('pencil', 26)}<span><strong>Con anotaciones</strong><small>La foto con los dibujos y textos</small></span></button>
          <button type="button" class="source-btn" data-dl="original">${icon('camera', 26)}<span><strong>Original</strong><small>La foto tal como se hizo</small></span></button>
        </div>`,
      });
      dlg.querySelector('[data-dl=original]').addEventListener('click', () => { closeDlg(); original(); });
      dlg.querySelector('[data-dl=marked]').addEventListener('click', async () => {
        closeDlg();
        const blob = await flattenAnnotatedPhoto(box).catch(logError('Fotos del plano: foto con anotaciones'));
        if (blob) download(`${base}_anotada.jpg`, blob);
        else original();
      });
    });
    root.querySelector('.prev')?.addEventListener('click', () => go(-1));
    root.querySelector('.next')?.addEventListener('click', () => go(1));
    root.querySelector('#pv-caption')?.addEventListener('change', async (e) => {
      pin.caption = e.target.value.trim();
      await db.put('markups', pin);
      onChange?.();
    });
    const addMore = async () => {
      const files = await choosePhotos({ title: 'Añadir fotos o vídeos a este punto', video: true });
      if (!files.length) return;
      const ids = await savePhotos(ctx.project.id, files);
      if (!ids.length) return toast('No se pudo leer ningún archivo', 'error');
      const before = snap();
      pin.photoIds.push(...ids);
      urls.push(...(await Promise.all(ids.map(fileUrl))));
      await db.put('markups', pin);
      record?.(before, snap());
      index = pin.photoIds.length - 1;
      toast(ids.length > 1 ? `${ids.length} archivos añadidos` : 'Añadido');
      onChange?.();
      draw();
    };
    root.querySelector('[data-pv=add]')?.addEventListener('click', addMore);
    root.querySelector('#pv-add-btn')?.addEventListener('click', addMore);
    root.querySelector('[data-pv=task]')?.addEventListener('click', async () => {
      // La tarea recibe copias de las fotos: así cada una se puede borrar por separado
      const copies = [];
      for (const id of pin.photoIds) {
        const blob = await fileBlob(id);
        if (!blob) continue;
        const copy = await saveFile(ctx.project.id, blob, (await db.get('files', id))?.name || 'foto.jpg');
        await copyPhotoMarkups(ctx.project.id, id, copy); // las anotaciones viajan con la foto
        copies.push(copy);
      }
      close();
      onCreateTask?.(pin, copies);
    });
    root.querySelector('[data-pv=delete-one]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`¿Eliminar ${(await fileIsVideo(pin.photoIds[index])) ? 'este vídeo' : 'esta foto'}?`))) return;
      const before = snap();
      const [id] = pin.photoIds.splice(index, 1);
      urls.splice(index, 1);
      if (!pin.photoIds.length) {
        await db.del('markups', pin.id);
        close();
      } else {
        await db.put('markups', pin);
        index = Math.min(index, pin.photoIds.length - 1);
        draw();
      }
      await trashPart({ ...before, id: pin.id, projectId: pin.projectId, sheetId: pin.sheetId, type: 'photo' }, [id]);
      if (record) {
        record(before, pin.photoIds.length ? snap() : null);
        toast('En la papelera · puedes deshacerlo con ↶');
      } else toast('En la papelera');
      onChange?.();
    });
    root.querySelector('[data-pv=delete-all]')?.addEventListener('click', async () => {
      const before = snap();
      if (!(await deletePhotoPin(ctx, pin, { keepFiles: !!record }))) return;
      if (record) record(before, null);
      close();
      onChange?.();
    });
  };
  const go = (d) => {
    const next = index + d;
    if (next < 0 || next >= pin.photoIds.length) return;
    index = next;
    draw();
  };

  const onKey = (e) => {
    if (e.target.closest?.('input, textarea')) return;
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  };
  listenWhile(el, document, 'keydown', onKey);
  draw();
}
