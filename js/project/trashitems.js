// Papelera de tareas, fotos del plano, adjuntos y enlaces (nº 81). Como los planos (nº 45), eliminar ya no borra:
// el documento recibe `trashedAt` / `trashedBy` (se sincroniza como un campo más) y desaparece de toda la app salvo de
// la Papelera, donde se puede restaurar o eliminar definitivamente (o se borra solo a los 30 días).

import { db, uid, deleteFile } from '../core/db.js';
import { userName } from '../core/ui.js';
import { canEdit, isAdmin, isTaskOwner } from '../core/sync.js';
import { deletePhotoMarkups } from '../media/photoannotate.js';

export const stamp = () => ({ trashedAt: Date.now(), trashedBy: userName() });
export const unstamp = (doc) => {
  const { trashedAt, trashedBy, ...rest } = doc;
  return rest;
};

// ---------- Tareas ----------
export async function trashTask(task) {
  Object.assign(task, stamp());
  await db.put('tasks', task);
}
export async function restoreTask(task) {
  await db.put('tasks', unstamp(task));
}
/** ¿Puede este usuario borrarla del todo? Quien la creó o un administrador: el servidor rechaza a los demás. */
export const canPurgeTask = (t) => canEdit(t.projectId) && (isTaskOwner(t) || isAdmin(t.projectId));
/** Borrado definitivo: la tarea, sus fotos y las anotaciones de esas fotos. */
export async function purgeTask(ctx, task) {
  for (const id of task.photoIds || []) {
    await deleteFile(id);
    await deletePhotoMarkups(ctx.project.id, id);
  }
  for (const c of task.comments || []) if (c.audioId) await deleteFile(c.audioId); // notas de voz (nº 212)
  await db.del('tasks', task.id);
}

// ---------- Puntos del plano: fotos, adjuntos y enlaces ----------
export async function trashPin(pin) {
  Object.assign(pin, stamp());
  await db.put('markups', pin);
}
export async function restorePin(pin) {
  await db.put('markups', unstamp(pin));
}
/**
 * Lleva a la papelera solo algunas fotos (o archivos) de un punto: se guardan como un punto aparte, en el mismo sitio,
 * para poder restaurarlas. `field` = 'photoIds' (fotos) o 'fileIds' (adjuntos).
 */
export async function trashPart(pin, ids, field = 'photoIds') {
  if (!ids.length) return null;
  const { id, trashedAt, trashedBy, _rev, updatedAt, ...rest } = structuredClone(pin);
  const doc = { ...rest, id: uid(), [field]: ids, createdAt: Date.now(), ...stamp() };
  if (field === 'photoIds') delete doc.fileIds;
  await db.put('markups', doc);
  return doc;
}
/** Borrado definitivo de un punto y de sus archivos. */
export async function purgePin(ctx, pin) {
  // Un archivo que otro punto todavía usa (p. ej. tras deshacer en el visor) no se borra
  const others = (await db.byProject('markups', ctx.project.id)).filter((m) => m.id !== pin.id);
  const used = new Set(others.flatMap((m) => [...(m.photoIds || []), ...(m.fileIds || [])]));
  for (const id of pin.photoIds || []) {
    if (used.has(id)) continue;
    await deleteFile(id);
    await deletePhotoMarkups(ctx.project.id, id);
  }
  for (const id of pin.fileIds || []) if (!used.has(id)) await deleteFile(id);
  await db.del('markups', pin.id);
}

/**
 * Saca de la papelera unas fotos que vuelven a un punto (deshacer en el visor): se quitan de los puntos de la papelera
 * que las contenían (copias creadas al quitarlas); si una copia se queda sin fotos, se borra.
 */
export async function untrashPhotos(projectId, ids, exceptId = null) {
  if (!ids.length) return;
  for (const m of await db.byProject('markups', projectId)) {
    if (!m.trashedAt || m.type !== 'photo' || m.id === exceptId) continue;
    const left = (m.photoIds || []).filter((x) => !ids.includes(x));
    if (left.length === m.photoIds.length) continue;
    if (left.length) await db.put('markups', { ...m, photoIds: left });
    else await db.del('markups', m.id);
  }
}
