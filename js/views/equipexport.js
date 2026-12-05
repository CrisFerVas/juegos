// Exportar Equipos y Tableros (nº 205): libro de Excel (nº 164, 171, 197) y fotos en carpetas para el .zip (nº 174).

import { db, fileBlob } from '../core/db.js';
import { equipStatuses, catPlural } from '../plans/equipment.js';
import { sheetLabel } from './sheetpicker.js';
import { buildXlsx } from '../core/xlsx.js';
import { ROOT, KINDS, hasStatus, shownStatuses, inFolder, folderTree, catOrder } from '../plans/equipitems.js';

// Nombre de carpeta o archivo válido en Windows, Android y Mac (se conservan tildes y espacios)
const pathSafe = (t) => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '') || 'sin nombre';
export const MEDIA_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

/**
 * Archivos del .zip de fotos (nº 174, 181): «Carpeta/Subcarpeta/<Categoría en plural>/<elemento>/<elemento>_01.jpg». La carpeta
 * es la del elemento (`scope`; sin plano, «Sin carpeta»). Fotos y vídeos, en el orden de la ficha.
 */
export async function equipmentPhotoEntries(items) {
  const entries = [];
  const usedDirs = new Map(); // carpeta del equipo → equipo (dos equipos con el mismo nombre no se mezclan)
  for (const it of items) {
    const scope = it.scope && it.scope !== ROOT ? it.scope : ROOT;
    const folders = [...(scope === ROOT ? ['Sin carpeta'] : scope.split('/').map(pathSafe)), pathSafe(catPlural(it.cat))];
    const name = pathSafe(it.display);
    let dir = [...folders, name].join('/');
    for (let k = 2; usedDirs.has(dir) && usedDirs.get(dir) !== it; k++) dir = [...folders, `${name} (${k})`].join('/');
    usedDirs.set(dir, it);
    let n = 0;
    for (const id of it.doc.photoIds) {
      const blob = await fileBlob(id).catch(() => null);
      if (!blob) continue;
      const meta = await db.get('files', id).catch(() => null);
      const fromName = /\.([a-z0-9]{2,5})$/i.exec(meta?.name || '')?.[1];
      const ext = (MEDIA_EXT[blob.type] || fromName || 'jpg').toLowerCase();
      n++;
      entries.push({ name: `${dir}/${name}_${String(n).padStart(2, '0')}.${ext}`, blob, equip: dir });
    }
  }
  return entries;
}

/** Libro de Excel (nº 164): hoja «Equipos» (una fila por elemento), «Resumen» (categorías × estados) y «Por carpeta». */
export function equipmentWorkbook(ctx, items, { folder = '', kind = 'equip' } = {}) {
  const K = KINDS[kind];
  const when = (t) => (t ? new Date(t) : null);
  // Carpeta y subcarpetas en columnas separadas (nº 171): «Carpeta», «Subcarpeta», «Subcarpeta 2»… tantas como niveles haya
  const partsOf = (f) => (f === ROOT ? ['Sin carpeta'] : f.split('/'));
  const levels = Math.max(1, ...items.map((it) => partsOf(it.scope).length));
  const levelHeaders = Array.from({ length: levels }, (_, i) => (i === 0 ? 'Carpeta' : i === 1 ? 'Subcarpeta' : `Subcarpeta ${i}`));
  const equipos = {
    name: K.title,
    columns: [
      { header: 'Nombre', width: 18 }, { header: 'Categoría', width: 16 }, { header: 'Estado', width: 26, wrap: true }, ...equipStatuses().map((st) => ({ header: st.label, width: Math.max(10, Math.min(22, st.label.length + 3)) })),
      ...levelHeaders.map((header) => ({ header, width: 20 })), { header: 'Descripción', width: 32, wrap: true }, { header: 'Notas', width: 40, wrap: true },
      { header: 'Nº de planos', width: 12 }, { header: 'Planos', width: 48, wrap: true }, { header: 'Fotos y vídeos', width: 14 },
      { header: 'Agregado por', width: 20 }, { header: 'Actualizado', width: 17 }, { header: 'Actualizado por', width: 20 },
    ],
    rows: items.map((it) => [
      it.display, it.cat, shownStatuses(it).map((x) => x.label).join(', '), ...equipStatuses().map((st) => (hasStatus(it, st.id) ? 'Sí' : 'No')), ...levelHeaders.map((_, i) => partsOf(it.scope)[i] || ''), it.doc?.name || '', it.doc?.notes || '',
      it.places.length, it.places.map((p) => sheetLabel(p.sheet)).join('\n'), it.doc?.photoIds?.length || 0,
      it.doc?.author || '', when(it.doc?.updatedAt), it.doc?.editedBy || '',
    ]),
  };
  // Resumen: cuántos elementos de cada categoría hay en cada estado
  const cats = [...new Set(items.map((it) => it.cat))].sort(catOrder);
  const count = (cat, st) => items.filter((it) => it.cat === cat && (!st || hasStatus(it, st))).length;
  const resumen = {
    name: 'Resumen',
    columns: [{ header: 'Categoría', width: 24 }, ...equipStatuses().map((s) => ({ header: s.label, width: 13 })), { header: 'Total', width: 10 }],
    rows: [
      ...cats.map((c) => [c, ...equipStatuses().map((s) => count(c, s.id)), count(c)]),
      ['TOTAL', ...equipStatuses().map((s) => items.filter((it) => hasStatus(it, s.id)).length), items.length],
    ],
  };
  // Resumen por carpeta y subcarpeta (solo en la lista de todo el proyecto y si hay más de una)
  const tree = folderTree(items);
  const sheetsOut = [equipos, resumen];
  if (!folder && tree.length > 1) {
    sheetsOut.push({
      name: 'Por carpeta',
      columns: [...levelHeaders.map((header) => ({ header, width: 22 })), ...equipStatuses().map((s) => ({ header: s.label, width: 13 })), { header: 'Total', width: 10 }],
      rows: tree.map((f) => [...levelHeaders.map((_, i) => (i === f.depth ? f.name : i < f.depth ? partsOf(f.id)[i] : '')), ...equipStatuses().map((s) => inFolder(items, f.id).filter((it) => hasStatus(it, s.id)).length), f.count]),
    });
  }
  return buildXlsx(sheetsOut, { title: `${K.title} · ${ctx.project.name || ''}${folder ? ` · ${folder}` : ''}` });
}
