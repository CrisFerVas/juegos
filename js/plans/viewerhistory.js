// Deshacer / rehacer en el visor de planos (nº 27, sacado de viewer.js).
// Historial común de la pantalla: anotaciones (las lleva markup.js, aquí solo su turno), fotos del plano
// (añadir, mover, borrar, quitar o añadir fotos a un punto) y pines de tareas movidos.
// Un punto de fotos borrado va a la papelera (nº 81); si al recuperarlo ya no existe, se crea con id nuevo y `ref`
// (compartido por todas las entradas de ese punto) se actualiza.
import { db, saveTask, uid } from '../core/db.js';
import { toast, userName } from '../core/ui.js';
import { trashPart, trashPin, untrashPhotos } from '../project/trashitems.js';

const LABEL = { markup: 'anotación', photo: 'foto', task: 'tarea' };

/**
 * `getMarkup()` devuelve la capa de anotaciones; `onChange()` se llama tras deshacer o rehacer (repintar);
 * `onMarkupRecord()` cuando se registra una anotación (p. ej. zona cerrada desde el aviso).
 */
export function createViewerHistory({ view, ctx, sheet, isDrawing, getMarkup, reloadPhotos, onChange, onMarkupRecord }) {
  const undoStack = [];
  const redoStack = [];
  const pinRefs = new Map(); // id de un punto de fotos -> { id } actual (al recuperarlo cambia de id)
  const refOf = (id) => {
    if (!pinRefs.has(id)) pinRefs.set(id, { id });
    return pinRefs.get(id);
  };
  const strip = (d) => {
    if (!d) return null;
    const { id, _rev, ...rest } = structuredClone(d);
    return rest;
  };
  function sync() {
    view.querySelector('#hist-undo').disabled = !undoStack.length;
    view.querySelector('#hist-redo').disabled = !redoStack.length;
    if (isDrawing()) {
      view.querySelector('#markup-undo').disabled = !undoStack.length && !getMarkup().multiPending();
      view.querySelector('#markup-redo').disabled = !redoStack.length;
    }
  }
  function record(entry) {
    undoStack.push(entry);
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    if (entry.src !== 'markup') getMarkup().clearRedo();
    sync();
    if (entry.src === 'markup' && isDrawing()) onMarkupRecord?.();
  }
  function recordPhoto(id, before, after) {
    const ref = refOf(id);
    if (after?.id && after.id !== id) pinRefs.set(after.id, ref);
    record({ src: 'photo', ref, before: strip(before), after: strip(after) });
  }
  /** Deja un punto de fotos como `data` (o lo quita si es null). */
  async function setPhotoPin(ref, data) {
    const existing = await db.get('markups', ref.id);
    if (!data) {
      if (existing && !existing.trashedAt) await trashPin(existing); // a la papelera (nº 81), no se borra
      return;
    }
    if (!existing) {
      // Un documento borrado no se puede recuperar con el mismo id (sincronización): se crea de nuevo
      ref.id = uid();
      pinRefs.set(ref.id, ref);
    }
    await db.put('markups', { ...structuredClone(data), id: ref.id });
  }
  async function applyEntry(entry, dir) {
    if (entry.src === 'markup') return dir === 'undo' ? getMarkup().undo() : getMarkup().redo();
    const target = dir === 'undo' ? entry.before : entry.after;
    if (entry.src === 'photo') {
      const prev = dir === 'undo' ? entry.after : entry.before;
      await setPhotoPin(entry.ref, target);
      // Papelera (nº 81): las fotos que vuelven salen de ella; las que se quitan de un punto que sigue, entran
      const now = target?.photoIds || [], was = prev?.photoIds || [];
      await untrashPhotos(ctx.project.id, now.filter((id) => !was.includes(id)), entry.ref.id);
      if (target && prev) await trashPart({ ...prev, projectId: ctx.project.id, sheetId: prev.sheetId || sheet.id, type: 'photo' }, was.filter((id) => !now.includes(id)));
      await reloadPhotos();
    } else if (entry.src === 'task') {
      const task = await db.get('tasks', entry.taskId);
      if (task) {
        Object.assign(task, target);
        await saveTask(task, dir === 'undo' ? 'Reubicación deshecha' : 'Reubicada en el plano', userName());
        await ctx.reload();
      }
    }
  }
  let busy = false;
  async function step(from, to, dir) {
    const e = from.pop();
    if (!e || busy) return e && from.push(e);
    busy = true;
    try {
      await applyEntry(e, dir);
      to.push(e);
      toast(`${dir === 'undo' ? 'Deshecho' : 'Rehecho'} (${LABEL[e.src]})`);
    } finally {
      busy = false;
    }
    onChange();
    sync();
  }
  return {
    record,
    recordPhoto,
    sync,
    undo: () => step(undoStack, redoStack, 'undo'),
    redo: () => step(redoStack, undoStack, 'redo'),
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
  };
}
