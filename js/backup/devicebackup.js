// Copia de seguridad en el dispositivo: un archivo .zip con datos.json (todo menos los archivos, + preferencias)
// y archivos/<id> (planos, fotos, videos, adjuntos), igual que la estructura de la copia de Google Drive.
//
// Destino: por defecto se descarga (carpeta Descargas del teléfono). Si el navegador permite elegir una carpeta
// (File System Access: showDirectoryPicker, Chrome de escritorio y Chrome para Android reciente), la app guarda
// siempre el mismo archivo ahí, reemplazando la copia anterior. El acceso a la carpeta se recuerda (IndexedDB).
//
// ZIP sin compresión (las fotos, videos y PDF ya van comprimidos): se monta con trozos de Blob, sin cargar todo
// en memoria, y se calcula el CRC32 leyendo cada archivo por partes.

import { db, STORES } from '../core/db.js';
import { exportPrefs, importPrefs } from '../core/prefs.js';
import { logError } from '../core/errors.js';

const FOLDER_KEY = 'backupFolder';
export const FIXED_NAME = 'PlanMark-copia-de-seguridad.zip';
export const canPickFolder = () => typeof window.showDirectoryPicker === 'function';

// ---------- Carpeta elegida ----------
let memFolder; // la elegida en esta sesión (por si no se pudiera guardar)
export const savedFolder = async () => (memFolder !== undefined ? memFolder : db.metaGet(FOLDER_KEY).catch(() => null));
export async function chooseFolder() {
  const dir = await window.showDirectoryPicker({ id: 'obraplan-copias', mode: 'readwrite', startIn: 'documents' });
  memFolder = dir;
  await db.metaSet(FOLDER_KEY, dir).catch(logError('Copia: recordar carpeta')); // se recuerda para las próximas veces
  return dir;
}
export const forgetFolder = () => {
  memFolder = null;
  return db.metaSet(FOLDER_KEY, null).catch(() => {});
};
/** Comprueba (y si hace falta pide, tras un toque) el permiso de escritura en la carpeta. */
async function writable(dir, ask) {
  const opts = { mode: 'readwrite' };
  if ((await dir.queryPermission?.(opts)) === 'granted') return true;
  if (!ask) return false;
  return (await dir.requestPermission?.(opts)) === 'granted';
}

// ---------- Contenido ----------
export async function snapshot({ projectId = null } = {}) {
  const stores = {};
  // Con `projectId`: solo ese proyecto (copia de un proyecto, nº 116), sin las preferencias de la app
  const mine = (s, r) => !projectId || (s === 'projects' ? r.id === projectId : r.projectId === projectId);
  for (const s of STORES) {
    const rows = (await db.all(s)).filter((r) => mine(s, r));
    stores[s] = s === 'files' ? rows.map(({ blob, ...meta }) => ({ ...meta, size: meta.size ?? blob?.size ?? 0, hasBlob: !!blob })) : rows;
  }
  return { format: 'obraplan-drive', version: 1, exportedAt: new Date().toISOString(), stores, prefs: projectId ? null : await exportPrefs().catch(() => null), ...(projectId ? { projectId } : {}) };
}

/** Tamaño aproximado del archivo de copia. */
export async function estimateDeviceBackup() {
  const files = (await db.all('files')).filter((f) => f.blob);
  const snap = await snapshot();
  const data = new Blob([JSON.stringify(snap)]).size;
  return { bytes: data + files.reduce((a, f) => a + (f.blob.size || 0) + 100, 0), files: files.length };
}

// ---------- ZIP (método «store») ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
async function crc32(blob, onChunk) {
  let crc = 0xffffffff;
  const reader = blob.stream().getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    for (let i = 0; i < value.length; i++) crc = CRC_TABLE[(crc ^ value[i]) & 0xff] ^ (crc >>> 8);
    onChunk?.(value.length);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
const enc = new TextEncoder();
function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Monta el .zip. `onProgress(texto, fracción)`. */
export async function buildBackupZip(onProgress = () => {}, { projectId = null } = {}) {
  onProgress('Preparando los datos...', 0);
  const files = (await db.all('files')).filter((f) => f.blob && (!projectId || f.projectId === projectId));
  const data = new Blob([JSON.stringify(await snapshot({ projectId }))], { type: 'application/json' });
  const entries = [{ name: 'datos.json', blob: data }, ...files.map((f) => ({ name: `archivos/${f.id}`, blob: f.blob }))];
  const total = entries.reduce((a, e) => a + e.blob.size, 0) || 1;
  if (total > 3.9 * 1024 ** 3) throw new Error('La copia supera 4 GB: usa Google Drive o el servidor');
  const { time, date } = dosTime(new Date());
  const parts = [];
  const central = [];
  let offset = 0;
  let done = 0;
  for (const [i, e] of entries.entries()) {
    onProgress(`Preparando ${i + 1} de ${entries.length}...`, done / total);
    const crc = await crc32(e.blob, (n) => (done += n));
    const name = enc.encode(e.name);
    const size = e.blob.size;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nombres en UTF-8
    local.setUint16(8, 0, true); // sin compresión
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, e.blob);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(cd.buffer, name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((a, p) => a + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  onProgress('Guardando...', 1);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/** Lee las entradas de un .zip creado por la app: Map nombre → Blob (trozo del archivo, sin copiarlo). */
async function readZip(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('El archivo no es una copia de PlanMark válida');
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    const size = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const localOffset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    const lh = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
    const start = localOffset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out.set(name, file.slice(start, start + size));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Restaura una copia .zip: escribe datos y archivos con sus mismos ids (actualiza lo que ya exista). */
export async function restoreFromZip(file, onProgress = () => {}) {
  onProgress('Leyendo la copia...', undefined);
  const entries = await readZip(file);
  const dataBlob = entries.get('datos.json');
  if (!dataBlob) throw new Error('El archivo no es una copia de PlanMark válida');
  const snap = JSON.parse(await dataBlob.text());
  if (snap?.format !== 'obraplan-drive') throw new Error('El archivo no es una copia de PlanMark válida');
  const metas = snap.stores.files || [];
  let restoredFiles = 0;
  for (const [i, meta] of metas.entries()) {
    const part = entries.get(`archivos/${meta.id}`);
    if (!part) continue;
    onProgress(`Restaurando archivos (${i + 1} de ${metas.length})...`, i / metas.length);
    const { hasBlob, ...rest } = meta;
    // Se copia a memoria propia: el archivo elegido puede dejar de estar disponible después
    await db.put('files', { ...rest, blob: new Blob([await part.arrayBuffer()], { type: meta.type || '' }) });
    restoredFiles++;
  }
  onProgress('Restaurando los datos...', 1);
  for (const s of STORES) {
    if (s === 'files') continue;
    for (const row of snap.stores[s] || []) await db.put(s, row);
  }
  if (snap.prefs) await importPrefs(snap.prefs).catch(logError('Restaurar preferencias (zip)'));
  return { projects: (snap.stores.projects || []).length, projectIds: (snap.stores.projects || []).map((p) => p.id), files: restoredFiles, date: snap.exportedAt };
}

/** Qué proyectos trae una copia .zip, sin restaurar nada (para «Recibir un proyecto», nº 128). */
export async function zipProjects(file) {
  const entries = await readZip(file);
  const dataBlob = entries.get('datos.json');
  if (!dataBlob) throw new Error('El archivo no es una copia de PlanMark válida');
  const snap = JSON.parse(await dataBlob.text());
  if (snap?.format !== 'obraplan-drive') throw new Error('El archivo no es una copia de PlanMark válida');
  const st = snap.stores || {};
  return (st.projects || []).map((p) => ({
    id: p.id, name: p.name, code: p.code || '',
    sheets: (st.sheets || []).filter((s) => s.projectId === p.id && !s.trashedAt).length,
    tasks: (st.tasks || []).filter((t) => t.projectId === p.id && !t.trashedAt).length,
  }));
}

const stamp = () => new Date().toISOString().slice(0, 10);
/**
 * Guarda la copia en el dispositivo. `ask`: se puede pedir permiso (hay un toque del usuario).
 * Devuelve { where, name, bytes }.
 */
export async function saveToDevice({ ask = true, onProgress = () => {} } = {}) {
  const zip = await buildBackupZip(onProgress);
  const dir = canPickFolder() ? await savedFolder() : null;
  if (dir && (await writable(dir, ask))) {
    // Carpeta elegida: siempre el mismo archivo (la copia nueva reemplaza a la anterior)
    const fh = await dir.getFileHandle(FIXED_NAME, { create: true });
    const w = await fh.createWritable();
    await w.write(zip);
    await w.close();
    return { where: dir.name, name: FIXED_NAME, bytes: zip.size };
  }
  // Por defecto: descarga (carpeta Descargas). El navegador no deja borrar copias anteriores desde la web.
  const name = `PlanMark-copia-${stamp()}.zip`;
  const url = URL.createObjectURL(zip);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { where: 'Descargas', name, bytes: zip.size };
}
