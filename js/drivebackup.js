// Copia de seguridad incremental en Google Drive (modo local, sin servidor propio).
//
// En Drive: carpeta «PlanMark - Copia de seguridad» con
//   datos.json   → todos los datos (proyectos, planos, tareas, anotaciones, partes...) sin los archivos; se reemplaza
//   archivos/    → un archivo de Drive por cada plano, foto, video o adjunto (nombre = id local); solo se suben los nuevos
//                  y se borran los que ya no existen en el teléfono.
// Permiso «drive.file»: la app solo ve los archivos que ha creado ella.
// El inicio de sesión es con Google Identity Services (necesita el ID de cliente de OAuth de Google Cloud).

import { db, STORES } from './db.js';
import { exportPrefs, importPrefs } from './prefs.js';
import { logError } from './errors.js';

/** ID de cliente de OAuth (Google Cloud › Credenciales). Público: no es un secreto. */
export const GOOGLE_CLIENT_ID = '';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'PlanMark - Copia de seguridad';
const FILES_FOLDER = 'archivos';
const DATA_NAME = 'datos.json';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const STATE_KEY = 'obraplan.driveBackup';

// ---------- Estado guardado en el dispositivo ----------
const loadState = () => {
  try {
    return { hour: 21, minute: 0, enabled: true, device: true, uploaded: {}, ...JSON.parse(localStorage.getItem(STATE_KEY) || '{}') };
  } catch {
    return { hour: 21, minute: 0, enabled: true, device: true, uploaded: {} };
  }
};
const saveState = (patch) => {
  const s = { ...loadState(), ...patch };
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    /* sin almacenamiento */
  }
  return s;
};
export const backupState = loadState;
export const setBackupState = saveState;
export const driveConfigured = () => !!GOOGLE_CLIENT_ID;
export const driveReady = () => !!GOOGLE_CLIENT_ID && !!loadState().connected;

// ---------- Inicio de sesión con Google ----------
let gisPromise = null;
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('No se pudo conectar con Google (¿sin conexión?)'));
    };
    document.head.append(s);
  });
  return gisPromise;
}

let token = null; // { value, expires }
/** Pide (o reutiliza) un permiso de acceso. Debe llamarse tras un toque del usuario (abre la ventana de Google). */
export async function connectDrive({ silent = false } = {}) {
  if (!GOOGLE_CLIENT_ID) throw new Error('Falta configurar el ID de cliente de Google');
  if (token && token.expires > Date.now() + 60_000) return token.value;
  await loadGis();
  const st = loadState();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      hint: st.email || undefined,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error === 'access_denied' ? 'Permiso denegado en Google' : `Google: ${r.error}`));
        token = { value: r.access_token, expires: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        saveState({ connected: true });
        resolve(token.value);
      },
      error_callback: (e) => reject(new Error(e?.type === 'popup_closed' ? 'Se cerró la ventana de Google' : 'No se pudo iniciar sesión en Google')),
    });
    client.requestAccessToken({ prompt: st.connected || silent ? '' : 'consent' });
  });
}
export function disconnectDrive() {
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token.value, () => {});
  token = null;
  saveState({ connected: false, email: '', folderId: '', filesFolderId: '', uploaded: {} });
}

async function api(path, { method = 'GET', body, headers = {}, raw = false, upload = false } = {}) {
  const t = await connectDrive();
  const res = await fetch((upload ? UPLOAD : API) + path, { method, body, headers: { Authorization: `Bearer ${t}`, ...headers } });
  if (res.status === 401) token = null;
  if (!res.ok) throw new Error(`Google Drive respondió ${res.status}`);
  if (raw) return res;
  return res.status === 204 ? null : res.json();
}
const q = (s) => encodeURIComponent(s);

async function findOrCreateFolder(name, parent) {
  const query = `name = '${name.replace(/'/g, "\\'")}' and mimeType = '${FOLDER_MIME}' and trashed = false${parent ? ` and '${parent}' in parents` : ''}`;
  const found = await api(`/files?q=${q(query)}&fields=files(id)&spaces=drive`);
  if (found.files?.length) return found.files[0].id;
  const made = await api('/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  });
  return made.id;
}

async function listFolder(folderId) {
  const out = [];
  let page = '';
  do {
    const r = await api(`/files?q=${q(`'${folderId}' in parents and trashed = false`)}&fields=${q('nextPageToken, files(id, name, size, modifiedTime)')}&pageSize=1000${page ? `&pageToken=${page}` : ''}`);
    out.push(...(r.files || []));
    page = r.nextPageToken || '';
  } while (page);
  return out;
}

/** Sube un archivo nuevo (multiparte si es pequeño, reanudable si es grande). */
async function uploadNew(name, parent, blob, type = 'application/octet-stream') {
  const meta = { name, parents: [parent] };
  if (blob.size <= 5 * 1048576) {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    form.append('file', blob.type ? blob : new Blob([blob], { type }));
    return api('/files?uploadType=multipart&fields=id', { method: 'POST', body: form, upload: true });
  }
  const start = await api('/files?uploadType=resumable&fields=id', {
    method: 'POST',
    upload: true,
    raw: true,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': blob.type || type, 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify(meta),
  });
  const location = start.headers.get('Location');
  if (!location) throw new Error('Google Drive no aceptó la subida');
  const res = await fetch(location, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type || type } });
  if (!res.ok) throw new Error(`Google Drive respondió ${res.status}`);
  return res.json();
}

// ---------- Datos locales ----------
/** Todo menos el contenido de los archivos (eso va aparte, uno a uno). */
async function snapshot() {
  const stores = {};
  for (const s of STORES) {
    const rows = await db.all(s);
    stores[s] = s === 'files' ? rows.map(({ blob, ...meta }) => ({ ...meta, size: meta.size ?? blob?.size ?? 0, hasBlob: !!blob })) : rows;
  }
  // También la configuración del usuario (tema, fotos, avisos...): al restaurar en otro teléfono se aplica
  return { format: 'obraplan-drive', version: 1, exportedAt: new Date().toISOString(), stores, prefs: await exportPrefs().catch(() => null) };
}

/**
 * Lo que se subiría ahora (estimación sin conexión): tamaño de datos.json + archivos que aún no están en Drive.
 * Devuelve { dataBytes, newFiles, newBytes, totalFiles, totalBytes }.
 */
export async function estimateBackup() {
  const snap = await snapshot();
  const dataBytes = new Blob([JSON.stringify(snap)]).size;
  const st = loadState();
  const files = snap.stores.files.filter((f) => f.hasBlob);
  const pending = files.filter((f) => !st.uploaded[f.id]);
  return {
    dataBytes,
    newFiles: pending.length,
    newBytes: pending.reduce((a, f) => a + (f.size || 0), 0) + dataBytes,
    totalFiles: files.length,
    totalBytes: files.reduce((a, f) => a + (f.size || 0), 0) + dataBytes,
  };
}

/** Tipo de conexión: 'wifi', 'cellular' (datos móviles) o '' si el navegador no lo dice. */
export function connectionType() {
  const c = navigator.connection;
  if (!c) return '';
  if (c.type === 'wifi' || c.type === 'ethernet') return 'wifi';
  if (c.type === 'cellular') return 'cellular';
  return '';
}

/**
 * Hace la copia incremental. `onProgress(texto, fracción)`.
 * Devuelve { uploaded, deleted, bytes }.
 */
export async function runBackup(onProgress = () => {}) {
  onProgress('Conectando con Google Drive...', undefined);
  await connectDrive();
  let st = loadState();
  const folderId = await findOrCreateFolder(FOLDER_NAME);
  const filesFolderId = await findOrCreateFolder(FILES_FOLDER, folderId);
  st = saveState({ folderId, filesFolderId });

  onProgress('Comparando con la copia anterior...', undefined);
  const remote = await listFolder(filesFolderId);
  const remoteByName = new Map(remote.map((f) => [f.name, f]));
  const localFiles = (await db.all('files')).filter((f) => f.blob);
  const localIds = new Set(localFiles.map((f) => f.id));
  const toUpload = localFiles.filter((f) => !remoteByName.has(f.id));
  const toDelete = remote.filter((f) => !localIds.has(f.name));
  const total = toUpload.reduce((a, f) => a + (f.blob.size || 0), 0) || 1;

  const uploaded = {};
  for (const f of localFiles) if (remoteByName.has(f.id)) uploaded[f.id] = 1;
  let done = 0;
  for (const [i, f] of toUpload.entries()) {
    onProgress(`Subiendo ${i + 1} de ${toUpload.length}: ${f.name || 'archivo'}`, done / total);
    await uploadNew(f.id, filesFolderId, f.blob, f.type);
    uploaded[f.id] = 1;
    done += f.blob.size || 0;
    saveState({ uploaded }); // si se corta, lo ya subido no se repite
  }
  for (const [i, f] of toDelete.entries()) {
    onProgress(`Quitando archivos eliminados (${i + 1} de ${toDelete.length})`, 1);
    await api(`/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
  }

  // datos.json: se reemplaza (la versión anterior la guarda Google Drive en su historial de versiones)
  onProgress('Guardando los datos...', 1);
  const data = new Blob([JSON.stringify(await snapshot())], { type: 'application/json' });
  const existing = (await listFolder(folderId)).find((f) => f.name === DATA_NAME);
  if (existing) await api(`/files/${existing.id}?uploadType=media`, { method: 'PATCH', body: data, upload: true, headers: { 'Content-Type': 'application/json' } });
  else await uploadNew(DATA_NAME, folderId, data, 'application/json');

  const bytes = done + data.size;
  saveState({ uploaded, lastBackup: Date.now(), lastBytes: bytes, lastDay: dayKey() });
  return { uploaded: toUpload.length, deleted: toDelete.length, bytes };
}

/** Restaura desde Drive: trae datos.json y los archivos que falten en el teléfono. Sobrescribe lo que tenga el mismo id. */
export async function restoreBackup(onProgress = () => {}) {
  onProgress('Buscando la copia en Google Drive...', undefined);
  await connectDrive();
  const folderId = await findOrCreateFolder(FOLDER_NAME);
  const dataFile = (await listFolder(folderId)).find((f) => f.name === DATA_NAME);
  if (!dataFile) throw new Error('No hay ninguna copia en Google Drive');
  const snap = await (await api(`/files/${dataFile.id}?alt=media`, { raw: true })).json();
  if (snap?.format !== 'obraplan-drive') throw new Error('La copia de Drive no tiene un formato válido');
  const filesFolderId = await findOrCreateFolder(FILES_FOLDER, folderId);
  const remote = new Map((await listFolder(filesFolderId)).map((f) => [f.name, f]));
  const metas = snap.stores.files || [];
  const uploaded = {};
  for (const [i, meta] of metas.entries()) {
    const r = remote.get(meta.id);
    if (!r) continue;
    uploaded[meta.id] = 1;
    if ((await db.get('files', meta.id))?.blob) continue; // ya está en el teléfono
    onProgress(`Descargando ${i + 1} de ${metas.length}: ${meta.name || 'archivo'}`, i / metas.length);
    const blob = await (await api(`/files/${r.id}?alt=media`, { raw: true })).blob();
    const { hasBlob, ...rest } = meta;
    await db.put('files', { ...rest, blob: blob.type ? blob : new Blob([blob], { type: meta.type || '' }) });
  }
  onProgress('Guardando los datos...', 1);
  for (const s of STORES) {
    if (s === 'files') continue;
    for (const row of snap.stores[s] || []) await db.put(s, row);
  }
  if (snap.prefs) await importPrefs(snap.prefs).catch(logError('Restaurar preferencias (Drive)'));
  saveState({ uploaded, connected: true });
  return { projects: (snap.stores.projects || []).length, files: Object.keys(uploaded).length, date: snap.exportedAt };
}

// ---------- Programación diaria ----------
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
/** ¿Toca preguntar ahora? (pasada la hora de hoy y sin copia hecha ni aplazada hoy). */
export function backupDue(now = new Date()) {
  const st = loadState();
  // Copia diaria activada y algún destino: el dispositivo y/o Google Drive (si está conectado)
  if (!st.enabled || !(st.device || (GOOGLE_CLIENT_ID && st.connected))) return false;
  if (st.lastDay === dayKey(now) || st.skipDay === dayKey(now)) return false;
  if (st.snoozeUntil && Date.now() < st.snoozeUntil) return false;
  return now.getHours() * 60 + now.getMinutes() >= st.hour * 60 + st.minute;
}
