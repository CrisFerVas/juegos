// Todas las fotos y vídeos de un proyecto (nº 279): de dónde sale cada una (punto del plano, tarea, RFI, equipo, tablero, parte o
// adjunto), en qué carpeta y plano está, y los archivos para descargarlas en carpetas.

import { db, dayISO } from '../core/db.js';
import { logError } from '../core/ui.js';
import { normPath, allFolders } from '../plans/folders.js';
import { loadItems, kindOf, KINDS, ROOT } from '../plans/equipitems.js';
import { mediaFile, flattenPhoto, pathSafe } from '../media/photodownload.js';

const isVid = (f) => /^video\//.test(f.type || '') || /\.(mp4|mov|webm|mkv|3gp|m4v)$/i.test(f.name || '');

/**
 * Grupos en el orden de la pantalla Planos: [{ id, folder, sheet, label, photos }]. Cada foto: { id, video, size, at, by, source,
 * title, href, go }; `href` lleva a donde está (el punto en el plano o su ficha) y `go` es el texto de ese botón.
 */
export async function projectPhotos(ctx) {
  const pid = ctx.project.id;
  const [fileList, markups, forms, equips] = await Promise.all([db.byProject('files', pid), db.byProject('markups', pid), db.byProject('forms', pid), loadItems(ctx)]);
  const files = new Map(fileList.map((f) => [f.id, f]));
  const sheets = new Map(ctx.sheets.map((s) => [s.id, s]));
  const notes = new Map(); // foto → cuántas anotaciones tiene
  for (const m of markups) if (String(m.sheetId).startsWith('photo:')) notes.set(m.sheetId.slice(6), (notes.get(m.sheetId.slice(6)) || 0) + 1);
  const base = `#/p/${pid}`;
  const groups = new Map();
  const seen = new Set();
  const add = (ids, { sheet = null, folder = '', group = '', ...rest }) => {
    for (const id of ids || []) {
      const f = files.get(id);
      if (!f || seen.has(id)) continue; // la misma foto en dos sitios (copias antiguas de equipos) sale una vez
      seen.add(id);
      const dir = sheet ? normPath(sheet.folder) : folder;
      const key = `${group}\u0000${dir}\u0000${sheet?.id || ''}`;
      if (!groups.has(key)) groups.set(key, { id: key, folder: dir, sheet, label: group, photos: [] });
      groups.get(key).photos.push({ id, video: isVid(f), size: f.size || f.blob?.size || 0, at: f.createdAt || rest.at || 0, marked: notes.has(id), ...rest });
    }
  };

  const pins = markups.filter((m) => (m.type === 'photo' || m.type === 'attach') && !m.trashedAt && sheets.has(m.sheetId));
  for (const p of pins) {
    const photo = p.type === 'photo';
    // De los adjuntos, solo las imágenes y los vídeos
    const ids = photo ? p.photoIds : (p.fileIds || []).filter((id) => files.has(id) && (isVid(files.get(id)) || /^image\//.test(files.get(id).type || '')));
    add(ids, {
      sheet: sheets.get(p.sheetId), source: photo ? 'camera' : 'copy', title: p.caption || (photo ? 'Foto en el plano' : 'Archivo adjunto'),
      by: p.author || '', href: `${base}/plans/${p.sheetId}?${photo ? `photo=${encodeURIComponent(p.id)}` : ''}`, go: 'Ver en el plano',
    });
  }
  const pinById = new Map(pins.map((p) => [p.id, p]));
  for (const t of [...ctx.tasks].sort((a, b) => a.number - b.number)) {
    const sheet = sheets.get(t.sheetId) || null;
    const placed = sheet && t.x != null;
    // Una tarea creada desde un punto de fotos lleva copias de ellas: no se repiten, salvo que se hayan anotado aparte
    const from = pinById.get(t.photoPinId)?.photoIds || [];
    const copyOf = (id) => from.some((x) => files.get(x)?.size === files.get(id)?.size && files.get(x)?.name === files.get(id)?.name && (notes.get(x) || 0) === (notes.get(id) || 0));
    add((t.photoIds || []).filter((id) => !copyOf(id)), {
      sheet, group: sheet ? '' : 'Tareas sin plano', source: 'tasks', title: `Tarea #${t.number} · ${t.title}`, by: t.createdBy || '',
      href: placed ? `${base}/plans/${sheet.id}?task=${encodeURIComponent(t.id)}` : `${base}/tasks?task=${encodeURIComponent(t.id)}`, go: placed ? 'Ver en el plano' : 'Abrir la tarea',
    });
  }
  for (const r of [...ctx.rfis].sort((a, b) => a.number - b.number)) {
    const sheet = sheets.get(r.sheetId) || null;
    add([...r.photoIds, ...r.answers.flatMap((a) => a.photoIds || [])], {
      sheet, group: sheet ? '' : 'RFI sin plano', source: 'rfi', title: `RFI ${r.number} · ${r.title}`, by: r.createdBy || '',
      href: sheet ? `${base}/plans/${sheet.id}?rfi=${encodeURIComponent(r.id)}` : `${base}/rfis?rfi=${encodeURIComponent(r.id)}`, go: sheet ? 'Ver en el plano' : 'Abrir el RFI',
    });
  }
  for (const it of equips) {
    const K = KINDS[kindOf(it)];
    const place = it.places[0];
    add(it.doc.photoIds, {
      sheet: place?.sheet || null, folder: it.scope === ROOT ? '' : it.scope, group: place ? '' : 'Equipos y tableros sin ubicar', source: K.icon,
      title: `${it.cat} · ${it.display}`, by: it.doc.author || '',
      href: place ? `${base}/plans/${place.sheet.id}?equip=${encodeURIComponent(it.id)}` : `${base}/${K.route}?open=${encodeURIComponent(it.id)}`, go: place ? 'Ver en el plano' : 'Abrir su ficha',
    });
  }
  for (const f of forms.filter((x) => !x.trashedAt).sort((a, b) => (b.number || 0) - (a.number || 0))) {
    add(f.photoIds, { group: 'Partes e inspecciones', source: 'forms', title: `${f.title} nº ${f.number}`, by: f.author || f.createdBy || '', href: `${base}/forms/${f.id}`, go: 'Abrir el parte' });
  }

  // Orden de Planos: carpetas como árbol, los planos en su orden y al final lo que no está en ningún plano
  const order = new Map(allFolders(ctx).map((p, i) => [p, i]));
  const rank = new Map(ctx.sheets.map((s, i) => [s.id, i]));
  const at = (g) => (g.label && !g.folder ? 2e6 : g.folder ? order.get(g.folder) ?? 9e5 : 1e6);
  return [...groups.values()]
    .map((g) => ({ ...g, photos: g.photos.sort((a, b) => b.at - a.at) }))
    .sort((a, b) => at(a) - at(b) || (a.sheet ? rank.get(a.sheet.id) : 1e9) - (b.sheet ? rank.get(b.sheet.id) : 1e9) || a.label.localeCompare(b.label));
}

/** Nombre de archivo de una foto, sin extensión: «2026-12-30 Tarea #12 · Fuga en ducto». */
export const photoName = (p) => pathSafe(`${p.at ? `${dayISO(p.at)} ` : ''}${p.title.replace(/ · /g, ' ')}`).slice(0, 80).trim();

/**
 * Archivos para el .zip: «Carpeta/Subcarpeta/Plano/2026-12-30 Tarea #12 Fuga_01.jpg». Las anotadas van dos veces: la original y
 * «…_anotada.jpg» con los dibujos. `list` = [{ group, photo, sheetName }]. Devuelve { entries, missing }.
 */
export async function photoEntries(ctx, list, onProgress = () => {}) {
  const entries = [];
  const count = new Map();
  const dirs = new Map(); // dos planos con el mismo nombre en una carpeta no se mezclan
  let missing = 0;
  for (const [i, { group, photo, sheetName }] of list.entries()) {
    onProgress(i, list.length);
    const f = await mediaFile(photo.id);
    if (!f) {
      missing++;
      continue;
    }
    const parts = [...(group.folder ? group.folder.split('/').map(pathSafe) : group.sheet ? ['Sin carpeta'] : []), pathSafe(sheetName)];
    let dir = parts.join('/');
    for (let k = 2; dirs.has(dir) && dirs.get(dir) !== group.id; k++) dir = `${parts.join('/')} (${k})`;
    dirs.set(dir, group.id);
    const name = `${dir}/${photoName(photo)}`;
    const n = (count.get(name) || 0) + 1;
    count.set(name, n);
    const file = `${name}_${String(n).padStart(2, '0')}`;
    entries.push({ name: `${file}.${f.ext}`, blob: f.blob });
    if (photo.marked && !photo.video) {
      const flat = await flattenPhoto(ctx, photo.id).catch(logError('Fotos: foto con anotaciones'));
      if (flat) entries.push({ name: `${file}_anotada.jpg`, blob: flat });
    }
  }
  return { entries, missing };
}
