// Copia de seguridad en el dispositivo, acumulativa (nº 210): la primera vez se guarda todo y después solo lo que cambió.
//
// - Con una carpeta elegida (File System Access: showDirectoryPicker, Chrome/Edge de PC): la carpeta «PlanMark-copia» dentro de
//   ella es un espejo de la app: datos.json (todo menos los archivos, + preferencias) y archivos/<id> (planos, fotos, videos,
//   adjuntos). Cada copia solo escribe los archivos nuevos, quita los que ya no existen y reescribe datos.json si algo cambió.
// - Sin carpeta (Chrome de Android: el navegador no deja elegirla): descargas en Descargas. La primera es la copia completa
//   (PlanMark-copia-completa-AAAA-MM-DD.zip: datos.json + archivos/) y las siguientes solo traen los cambios
//   (PlanMark-cambios-AAAA-MM-DD-NN.zip: cambios.json + los archivos nuevos). Para restaurar se eligen todos a la vez. Cada
//   CHAIN_MAX copias de cambios (o si ya pesan más que la completa) se empieza una completa nueva.
//
// ZIP sin compresión (las fotos, videos y PDF ya van comprimidos): se monta con trozos de Blob, sin cargar todo en memoria.

import { blobZip } from '../core/zip.js';
import { db, STORES, fileBlob, todayISO } from '../core/db.js';
import { session } from '../core/sync.js';
import { toast } from '../core/ui.js';
import { exportPrefs, importPrefs } from '../core/prefs.js';
import { logError } from '../core/errors.js';
import { diffSnapshot, applyDelta, loadTarget, saveTarget } from './delta.js';
import { unwrapBackups } from './backuppdf.js';

const FOLDER_KEY = 'backupFolder';
export const MIRROR = 'PlanMark-copia';
const CHAIN_MAX = 30;
export const canPickFolder = () => typeof window.showDirectoryPicker === 'function';

// ---------- Carpeta elegida ----------
// Desde el nº 247 ya no se elige en la app (solo Descargas), pero quien la tenía la sigue usando hasta que pulse «Guardar en Descargas»
export const savedFolder = () => db.metaGet(FOLDER_KEY).catch(() => null);
export const forgetFolder = () => db.metaSet(FOLDER_KEY, null).catch(() => {});
/** Comprueba (y si hace falta pide, tras un toque) el permiso de escritura en la carpeta. */
async function writable(dir, ask) {
  const opts = { mode: 'readwrite' };
  if (!dir.queryPermission) return true; // carpetas sin permisos que pedir (p. ej. el almacenamiento privado del navegador)
  if ((await dir.queryPermission(opts)) === 'granted') return true;
  if (!ask) return false;
  return (await dir.requestPermission?.(opts)) === 'granted';
}

// ---------- Contenido ----------
export async function snapshot({ projectId = null, extra = null } = {}) {
  const stores = {};
  // Con `projectId`: solo ese proyecto (copia de un proyecto, nº 116), sin las preferencias de la app
  const mine = (s, r) => !projectId || (s === 'projects' ? r.id === projectId : r.projectId === projectId);
  for (const s of STORES) {
    const rows = (await db.all(s)).filter((r) => mine(s, r));
    stores[s] = s === 'files' ? rows.map(({ blob, ...meta }) => ({ ...meta, size: meta.size ?? blob?.size ?? 0, hasBlob: !!blob })) : rows;
  }
  return { format: 'obraplan-drive', version: 1, exportedAt: new Date().toISOString(), stores, prefs: projectId ? null : await exportPrefs().catch(() => null), ...(projectId ? { projectId } : {}), ...(extra || {}) };
}

/** Con servidor, un teléfono solo descarga los planos y fotos que abre: antes de hacer una copia para guardar o enviar se bajan los que falten (nº 255). */
async function downloadMissing(projectId, onProgress) {
  const missing = (await db.all('files')).filter((f) => !f.blob && (!projectId || f.projectId === projectId)).map((f) => f.id);
  let failed = 0;
  for (const [i, id] of missing.entries()) {
    onProgress(`Descargando ${i + 1} de ${missing.length} archivos del servidor...`, i / missing.length);
    if (!(await fileBlob(id).catch(() => null))) failed++;
  }
  if (failed) toast(`La copia va sin ${failed} archivo(s) que no se pudieron descargar del servidor. Repítela con conexión.`, 'error', { key: 'backup-missing' });
}

// ---------- ZIP (método «store», `blobZip` de core/zip.js) ----------
/** Monta el .zip. `onProgress(texto, fracción)`. */
export async function buildBackupZip(onProgress = () => {}, { projectId = null, snap = null } = {}) {
  onProgress('Preparando los datos...', 0);
  if (!snap && session.mode === 'server') await downloadMissing(projectId, onProgress);
  const files = (await db.all('files')).filter((f) => f.blob && (!projectId || f.projectId === projectId));
  const data = new Blob([JSON.stringify(snap || (await snapshot({ projectId })))], { type: 'application/json' });
  const entries = [{ name: 'datos.json', blob: data }, ...files.map((f) => ({ name: `archivos/${f.id}`, blob: f.blob }))];
  const total = entries.reduce((a, e) => a + e.blob.size, 0) || 1;
  if (total > 3.9 * 1024 ** 3) throw new Error('La copia supera 4 GB: guarda los proyectos por separado con «Compartir proyecto»');
  const zip = await blobZip(entries, (i, n, frac) => onProgress(i < n ? `Preparando ${i + 1} de ${n}...` : 'Guardando...', frac));
  return zip;
}

const userError = (msg) => Object.assign(new Error(msg), { expected: true }); // del usuario (archivo equivocado), no de la app
const INVALID = 'El archivo no es una copia de PlanMark válida';
const isDamaged = (name) => userError(`«${name}» está incompleto: se cortó al descargarlo o al enviarlo. Vuelve a pasarlo`);

/**
 * Lee las entradas de un .zip: Map nombre → Blob (un trozo del archivo, sin copiarlo). También si otra app lo volvió a comprimir
 * (Mis archivos, Windows…, nº 238): método «deflate» y todo dentro de una carpeta.
 */
async function readZip(file) {
  const sig = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (sig[0] !== 0x50 || sig[1] !== 0x4b) throw userError(`«${file.name}» no es una copia de PlanMark`);
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw isDamaged(file.name);
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  if (cdOffset + cdSize > file.size) throw isDamaged(file.name);
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    const method = cd.getUint16(p + 10, true);
    const size = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const localOffset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen)).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const lh = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
    const start = localOffset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const raw = file.slice(start, start + size);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob());
    else throw userError(`«${file.name}» está comprimido de una forma que la app no puede leer: usa el archivo original`);
  }
  // «Mi carpeta/datos.json» → «datos.json»
  const main = [...out.keys()].filter((n) => /(^|\/)(datos|cambios)\.json$/.test(n)).sort((a, b) => a.length - b.length)[0];
  const prefix = main ? main.slice(0, main.lastIndexOf('/') + 1) : '';
  return prefix ? new Map([...out].filter(([n]) => n.startsWith(prefix)).map(([n, b]) => [n.slice(prefix.length), b])) : out;
}

/** Abre los archivos elegidos (.zip, PDF con la copia dentro o sus partes, o un .zip que lleva dentro las copias): lista de Map. */
async function openCopies(list, nested = false) {
  const out = [];
  let zips;
  try {
    zips = await unwrapBackups(list);
  } catch (err) {
    throw unreadable(err);
  }
  for (const file of zips) {
    const entries = await readZip(file).catch((err) => {
      throw unreadable(err);
    });
    const inside = [...entries].filter(([n]) => /\.(zip|pdf)$/i.test(n));
    if (!nested && !entries.has('datos.json') && !entries.has('cambios.json') && inside.length) {
      out.push(...(await openCopies(inside.map(([n, b]) => new File([b], n.split('/').pop())), true)));
    } else out.push(entries);
  }
  return out;
}
/** El sistema no dejó leer el archivo (está en la nube, se movió o se borró): el error del navegador viene en inglés. */
const unreadable = (err) => (/NotReadable|NotFound/.test(err?.name || '') ? userError('El teléfono no dejó leer el archivo. Descárgalo a «Descargas» y elígelo desde ahí') : err);

const parseJson = async (blob) => {
  try {
    return JSON.parse(await blob.text());
  } catch {
    return null;
  }
};

const ANY_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\bid-[a-z0-9]{12,}/g; // los de uid()
/** Identificador nuevo pero siempre el mismo para esta cuenta: restaurar dos veces la misma copia no duplica el proyecto. */
async function ownId(id) {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${session.user.id}:${id}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
/**
 * Con servidor (nº 255): un proyecto de la copia al que esta cuenta no tiene acceso (se eliminó, es de otra persona o viene del modo
 * local) entra como proyecto nuevo y propio. Con sus identificadores de antes el servidor lo rechazaba y lo restaurado volvía a borrarse.
 * Devuelve la copia y de qué archivo original sale cada uno.
 */
async function forThisAccount(snap) {
  const from = new Map();
  if (session.mode !== 'server') return { snap, from };
  const foreign = new Set();
  for (const p of snap.stores.projects || []) if (!session.roles[p.id] && !(await db.get('projects', p.id))) foreign.add(p.id);
  if (!foreign.size) return { snap, from };
  const ids = new Map();
  const isMine = (s, r) => foreign.has(s === 'projects' ? r.id : r.projectId);
  for (const s of STORES) for (const r of snap.stores[s] || []) if (isMine(s, r)) ids.set(r.id, await ownId(r.id));
  for (const f of snap.stores.files || []) if (ids.has(f.id)) from.set(ids.get(f.id), f.id);
  const stores = {};
  for (const s of STORES) {
    stores[s] = (snap.stores[s] || []).map((r) => (isMine(s, r) ? JSON.parse(JSON.stringify(r).replace(ANY_ID, (id) => ids.get(id) || id)) : r));
  }
  return { snap: { ...snap, stores }, from };
}

/**
 * Escribe una copia completa en este dispositivo (actualiza lo que ya exista). `blobOf(id)` da el contenido de cada archivo;
 * `skipExisting`: no volver a pedir los que ya están aquí.
 */
export async function restoreSnapshot(copy, blobOf, onProgress, { skipExisting = false } = {}) {
  const { snap, from } = await forThisAccount(copy);
  const restore = { restore: true };
  const metas = snap.stores.files || [];
  let restoredFiles = 0;
  for (const [i, meta] of metas.entries()) {
    if (skipExisting && (await db.get('files', meta.id))?.blob) continue;
    const part = await blobOf(from.get(meta.id) || meta.id, meta, i, metas.length);
    if (!part) continue;
    onProgress(`Restaurando archivos (${i + 1} de ${metas.length})...`, i / metas.length);
    const { hasBlob, ...rest } = meta;
    // Se copia a memoria propia: el archivo elegido puede dejar de estar disponible después
    await db.put('files', { ...rest, blob: new Blob([await part.arrayBuffer()], { type: meta.type || '' }) }, restore);
    restoredFiles++;
  }
  onProgress('Restaurando los datos...', 1);
  for (const s of STORES) {
    if (s === 'files') continue;
    for (const row of snap.stores[s] || []) await db.put(s, row, restore);
  }
  if (snap.prefs) await importPrefs(snap.prefs).catch(logError('Restaurar preferencias'));
  return { projects: (snap.stores.projects || []).length, projectIds: (snap.stores.projects || []).map((p) => p.id), files: restoredFiles, date: snap.exportedAt };
}

/**
 * Restaura una o varias copias .zip a la vez: la completa más reciente y, encima, sus copias de cambios en orden.
 * Devuelve { projects, files, date, changes, gap } (`gap`: falta alguna copia de cambios intermedia; se restaura hasta ahí).
 */
export async function restoreFromZips(list, onProgress = () => {}) {
  onProgress('Leyendo la copia...', undefined);
  const fulls = [];
  const deltas = [];
  // Copia en un PDF (nº 223) o partida en varios (nº 224): el .zip va adjunto dentro
  for (const entries of await openCopies(list)) {
    if (entries.has('datos.json')) {
      const snap = await parseJson(entries.get('datos.json'));
      if (snap?.format === 'obraplan-drive') fulls.push({ snap, entries });
    } else if (entries.has('cambios.json')) {
      const delta = await parseJson(entries.get('cambios.json'));
      if (delta?.format === 'obraplan-delta') deltas.push({ delta, entries });
    }
  }
  if (!fulls.length) throw userError(deltas.length ? 'Falta la copia completa (PlanMark-copia-completa-….zip): elígela junto con las de cambios' : INVALID);
  fulls.sort((a, b) => String(b.snap.exportedAt).localeCompare(String(a.snap.exportedAt)));
  const base = fulls[0];
  const chain = base.snap.chain?.id;
  const mine = chain ? deltas.filter((d) => d.delta.chain === chain).sort((a, b) => a.delta.seq - b.delta.seq) : [];
  let snap = base.snap;
  const sources = [base.entries];
  let seq = 0;
  let gap = false;
  for (const d of mine) {
    if (d.delta.seq <= seq) continue; // repetida
    if (d.delta.seq !== seq + 1) {
      gap = true;
      break;
    }
    snap = applyDelta(snap, d.delta);
    sources.unshift(d.entries); // la más reciente primero
    seq = d.delta.seq;
  }
  const blobOf = (id) => sources.map((e) => e.get(`archivos/${id}`)).find(Boolean);
  const r = await restoreSnapshot(snap, blobOf, onProgress).catch((err) => {
    throw err?.name === 'QuotaExceededError' ? userError('No hay espacio suficiente en este dispositivo para la copia. Libera espacio y vuelve a intentarlo') : unreadable(err);
  });
  return { ...r, changes: seq, gap };
}

/** Restaura desde la carpeta espejo (la propia «PlanMark-copia» o la carpeta que la contiene). */
export async function restoreFromFolder(dir, onProgress = () => {}) {
  onProgress('Leyendo la copia...', undefined);
  const root = await dir.getDirectoryHandle(MIRROR).catch(() => dir);
  const dataFile = await root.getFileHandle('datos.json').then((h) => h.getFile()).catch(() => null);
  const snap = dataFile && (await parseJson(dataFile));
  if (snap?.format !== 'obraplan-drive') throw Object.assign(new Error('En esa carpeta no hay una copia de PlanMark'), { expected: true });
  const filesDir = await root.getDirectoryHandle('archivos').catch(() => null);
  const blobOf = (id) => filesDir?.getFileHandle(id).then((h) => h.getFile()).catch(() => null);
  return restoreSnapshot(snap, blobOf, onProgress);
}

/** Qué proyectos trae una copia (.zip, el PDF que la lleva dentro o todas sus partes), sin restaurar nada (para «Recibir un proyecto», nº 128). */
export async function zipProjects(files) {
  const entries = (await openCopies(files)).find((e) => e.has('datos.json'));
  const snap = entries && (await parseJson(entries.get('datos.json')));
  if (snap?.format !== 'obraplan-drive') throw userError(INVALID);
  const st = snap.stores || {};
  return (st.projects || []).map((p) => ({
    id: p.id, name: p.name, code: p.code || '',
    sheets: (st.sheets || []).filter((s) => s.projectId === p.id && !s.trashedAt).length,
    tasks: (st.tasks || []).filter((t) => t.projectId === p.id && !t.trashedAt).length,
  }));
}

const stamp = todayISO;
const pad2 = (n) => String(n).padStart(2, '0');
const localFiles = async () => (await db.all('files')).filter((f) => f.blob);

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Copia en la carpeta elegida: espejo con solo lo que cambió. */
async function saveToFolder(dir, onProgress) {
  onProgress('Comprobando qué ha cambiado...', undefined);
  const root = await dir.getDirectoryHandle(MIRROR, { create: true });
  const filesDir = await root.getDirectoryHandle('archivos', { create: true });
  const hasData = await root.getFileHandle('datos.json').then(() => true, () => false);
  const prev = hasData ? await loadTarget('device-folder') : null;
  const snap = await snapshot();
  const { count, print } = diffSnapshot(snap, prev?.print);
  // Lo que ya hay en la carpeta (la verdad es el disco: si alguien borró algo, se vuelve a escribir)
  const existing = new Map();
  for await (const [name, h] of filesDir.entries()) if (h.kind === 'file') existing.set(name, (await h.getFile()).size);
  const files = await localFiles();
  const ids = new Set(files.map((f) => f.id));
  const toWrite = files.filter((f) => existing.get(f.id) !== f.blob.size);
  const toRemove = [...existing.keys()].filter((n) => !ids.has(n));
  if (prev && !count && !toWrite.length && !toRemove.length) return { skipped: true, where: dir.name, name: MIRROR };
  const total = toWrite.reduce((a, f) => a + f.blob.size, 0) || 1;
  let bytes = 0;
  for (const [i, f] of toWrite.entries()) {
    onProgress(`Guardando ${i + 1} de ${toWrite.length}: ${f.name || 'archivo'}`, bytes / total);
    const w = await (await filesDir.getFileHandle(f.id, { create: true })).createWritable();
    await w.write(f.blob);
    await w.close();
    bytes += f.blob.size;
  }
  for (const name of toRemove) await filesDir.removeEntry(name).catch(() => {});
  onProgress('Guardando los datos...', 1);
  const data = new Blob([JSON.stringify(snap)], { type: 'application/json' });
  const w = await (await root.getFileHandle('datos.json', { create: true })).createWritable();
  await w.write(data);
  await w.close();
  await saveTarget('device-folder', { print });
  return { where: dir.name, name: MIRROR, bytes: bytes + data.size, files: toWrite.length, changes: prev ? count : null };
}

/** Copia en Descargas: la completa la primera vez y luego un .zip pequeño solo con los cambios. */
async function saveToDownloads(onProgress, full) {
  const prev = full ? null : await loadTarget('device-chain');
  const files = await localFiles();
  if (!prev?.chain || prev.seq >= CHAIN_MAX || prev.deltaBytes > prev.fullBytes) {
    const chain = crypto.randomUUID();
    const snap = await snapshot({ extra: { chain: { id: chain, seq: 0 } } });
    const zip = await buildBackupZip(onProgress, { snap });
    const name = `PlanMark-copia-completa-${stamp()}.zip`;
    download(zip, name);
    const { print } = diffSnapshot(snap, null);
    await saveTarget('device-chain', { print, chain, seq: 0, fullBytes: zip.size, deltaBytes: 0, blobs: Object.fromEntries(files.map((f) => [f.id, f.blob.size])) });
    return { where: 'Descargas', name, bytes: zip.size, files: files.length, changes: null, full: true };
  }
  onProgress('Comprobando qué ha cambiado...', undefined);
  const snap = await snapshot();
  const { delta, count, print } = diffSnapshot(snap, prev.print);
  const fresh = files.filter((f) => prev.blobs?.[f.id] !== f.blob.size);
  if (!count && !fresh.length) return { skipped: true, where: 'Descargas' };
  const seq = prev.seq + 1;
  const body = new Blob([JSON.stringify({ ...delta, chain: prev.chain, seq })], { type: 'application/json' });
  const zip = await blobZip([{ name: 'cambios.json', blob: body }, ...fresh.map((f) => ({ name: `archivos/${f.id}`, blob: f.blob }))], (i, n, frac) => onProgress('Preparando los cambios...', frac));
  const name = `PlanMark-cambios-${stamp()}-${pad2(seq)}.zip`;
  download(zip, name);
  const blobs = { ...prev.blobs };
  for (const f of fresh) blobs[f.id] = f.blob.size;
  await saveTarget('device-chain', { ...prev, print, seq, deltaBytes: prev.deltaBytes + zip.size, blobs });
  return { where: 'Descargas', name, bytes: zip.size, files: fresh.length, changes: count };
}

/**
 * Guarda la copia en el dispositivo (solo lo que cambió desde la anterior). `ask`: se puede pedir permiso de la carpeta (hay un
 * toque del usuario); `full`: en Descargas, empieza con una copia completa. Devuelve { where, name, bytes, files, changes } o
 * { skipped } si no había cambios, o { needsPermission } si la carpeta necesita un toque para volver a dar permiso.
 */
export async function saveToDevice({ ask = true, full = false, onProgress = () => {} } = {}) {
  const dir = canPickFolder() ? await savedFolder() : null;
  if (dir) {
    if (await writable(dir, ask)) return saveToFolder(dir, onProgress);
    if (!ask) return { needsPermission: true, where: dir.name };
  }
  return saveToDownloads(onProgress, full);
}
