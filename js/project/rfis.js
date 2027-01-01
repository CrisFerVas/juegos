// RFI · solicitudes de información (nº 286): una pregunta numerada sobre el proyecto, para quién es, para cuándo, su punto en el
// plano y las respuestas. Documento del almacén `rfis`: { number, title, question, status, assigneeId, dueDate, costImpact, timeImpact,
// sheetId, x, y, photoIds, fileIds (documentos), answers: [{ id, kind: 'answer' | 'ask', from, by, at, text, photoIds }], activity, createdById… }.
// «Aprobado» (nº 288): solo se guarda el documento ya aprobado, sin pregunta ni responsable.
// Abierto → Respondido (al guardar una respuesta) → Cerrado (quien preguntó la da por buena) o de vuelta a Abierto si falta aclarar.

import { db, uid, todayISO, deleteFile } from '../core/db.js';
import { userName } from '../core/ui.js';
import { canEdit, isAdmin, isTaskOwner, currentUserId } from '../core/sync.js';
import { deletePhotoMarkups } from '../media/photoannotate.js';
import { stamp, unstamp } from './trashitems.js';

export const RFI_STATUSES = [
  { id: 'open', label: 'Abierto', plural: 'Abiertos', color: '#c2410c' },
  { id: 'answered', label: 'Respondido', plural: 'Respondidos', color: '#2563eb' },
  { id: 'closed', label: 'Cerrado', plural: 'Cerrados', color: '#15803d' },
  { id: 'approved', label: 'Aprobado', plural: 'Aprobados', color: '#0f766e' },
];
export const rfiStatus = (id) => RFI_STATUSES.find((s) => s.id === id) || RFI_STATUSES[0];
/** Impacto en el costo o en el plazo. */
export const IMPACTS = [{ id: '', label: 'Por determinar' }, { id: 'yes', label: 'Sí' }, { id: 'no', label: 'No' }];
export const impactLabel = (id) => (IMPACTS.find((i) => i.id === id) || IMPACTS[0]).label;

/** Sin responder y con la fecha límite pasada. */
export const isRfiOverdue = (r) => r.status === 'open' && !!r.dueDate && r.dueDate < todayISO();
/** ¿Puede cambiarlo, cerrarlo o eliminarlo? Quien lo creó o un administrador; responder, cualquiera que pueda editar. */
export const canManageRfi = (r) => canEdit(r.projectId) && (isTaskOwner(r) || isAdmin(r.projectId));

export async function createRfi(project, data) {
  const now = Date.now();
  const number = (await db.byProject('rfis', project.id)).reduce((m, r) => Math.max(m, r.number || 0), 0) + 1; // repetido sin conexión: lo renumera el servidor
  const by = userName();
  return db.put('rfis', {
    id: uid(), projectId: project.id, number, title: '', question: '', status: 'open', assigneeId: '', dueDate: '', costImpact: '', timeImpact: '',
    sheetId: '', x: null, y: null, photoIds: [], fileIds: [], ...data,
    answers: [], activity: [{ at: now, by, text: data.status === 'approved' ? 'Documento aprobado subido' : 'RFI creado' }], createdById: currentUserId(), createdBy: by, createdAt: now, updatedAt: now,
  });
}

export async function saveRfi(rfi, text) {
  rfi.updatedAt = Date.now();
  if (text) rfi.activity.push({ at: rfi.updatedAt, by: userName(), text });
  return db.put('rfis', rfi);
}

/** Guarda una respuesta: el RFI pasa a «Respondido». `from`: quién la dio (puede haber llegado por correo o en una reunión). */
export function answerRfi(rfi, { text, from, photoIds = [] }) {
  const by = userName(), at = Date.now();
  rfi.answers.push({ id: uid(), kind: 'answer', by, from: from || by, at, text, photoIds });
  Object.assign(rfi, { status: 'answered', answeredAt: at });
  return saveRfi(rfi, `Respuesta de ${from || by}`);
}
/** La respuesta no basta: vuelve a «Abierto» con lo que falta aclarar. */
export function reopenRfi(rfi, text) {
  const by = userName();
  if (text) rfi.answers.push({ id: uid(), kind: 'ask', by, from: by, at: Date.now(), text, photoIds: [] });
  Object.assign(rfi, { status: 'open', answeredAt: null, closedAt: null });
  return saveRfi(rfi, 'Reabierto');
}
export function closeRfi(rfi) {
  Object.assign(rfi, { status: 'closed', closedAt: Date.now() });
  return saveRfi(rfi, 'Cerrado');
}

// ---------- Papelera ----------
export const trashRfi = (rfi) => db.put('rfis', Object.assign(rfi, stamp()));
export const restoreRfi = (rfi) => db.put('rfis', unstamp(rfi));
/** Borrado definitivo, con sus fotos y las anotaciones de esas fotos. */
export async function purgeRfi(ctx, rfi) {
  for (const id of rfi.fileIds || []) await deleteFile(id);
  for (const id of [...rfi.photoIds, ...rfi.answers.flatMap((a) => a.photoIds || [])]) {
    await deleteFile(id);
    await deletePhotoMarkups(ctx.project.id, id);
  }
  await db.del('rfis', rfi.id);
}
