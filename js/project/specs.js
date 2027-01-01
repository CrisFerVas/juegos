// Especificaciones del proyecto (nº 289): documentos informativos (EDI, especificaciones técnicas, memorias, normas…) guardados en el
// almacén `specs`: { name, folder, fileId, size, createdById… }. Su texto lo lee `spectext.js` y se pregunta con `specsearch.js`.

import { db, uid, saveFile, deleteFile } from '../core/db.js';
import { userName } from '../core/ui.js';
import { canEdit, isAdmin, isTaskOwner, currentUserId } from '../core/sync.js';
import { stamp, unstamp } from './trashitems.js';

/** Carpetas que se ofrecen al subir, además de las que ya haya en el proyecto. */
const SUGGESTED = ['EDI', 'Especificaciones técnicas', 'Memorias', 'Normas', 'Contrato'];
export const specFolders = (specs) => [...new Set([...SUGGESTED, ...specs.map((s) => s.folder).filter(Boolean)])];

/** ¿Puede cambiarlo o eliminarlo? Quien lo subió o un administrador. */
export const canManageSpec = (s) => canEdit(s.projectId) && (isTaskOwner(s) || isAdmin(s.projectId));

export async function addSpec(project, file, folder) {
  const now = Date.now();
  const fileId = await saveFile(project.id, file, file.name);
  return db.put('specs', {
    id: uid(), projectId: project.id, name: file.name.slice(0, 200), folder, fileId, size: file.size,
    createdById: currentUserId(), createdBy: userName(), createdAt: now, updatedAt: now,
  });
}
export const saveSpec = (spec) => db.put('specs', Object.assign(spec, { updatedAt: Date.now() }));

// ---------- Papelera ----------
export const trashSpec = (spec) => db.put('specs', Object.assign(spec, stamp()));
export const restoreSpec = (spec) => db.put('specs', unstamp(spec));
export async function purgeSpec(spec) {
  await deleteFile(spec.fileId); // también olvida su texto
  await db.del('specs', spec.id);
}
