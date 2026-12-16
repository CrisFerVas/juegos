// Copia de seguridad en la nube: en la base de datos del servidor de PlanMark (nº 209).
//
// - Con cuenta de equipo (modo servidor) usa esa misma sesión. En modo local (GitHub Pages) se conecta a la dirección del
//   servidor con email y contraseña (la API permite llamadas desde otra web: CORS, solo con el token, sin cookies).
// - Acumulativa (nº 210): la primera copia sube todo; después, solo los archivos (planos, fotos, videos…) que el servidor aún no
//   tiene y solo las filas de datos que cambiaron desde la copia anterior (delta.js). El servidor las aplica sobre la copia
//   anterior y guarda cada versión completa: conserva las 10 últimas y la última de cada día del último mes.
// - Automática: backupui.js la lanza sola cuando hay cambios (como mucho cada CLOUD_EVERY); si no cambió nada, no sube nada.
// - Restaurar: datos de la copia elegida + los archivos que falten en este dispositivo (sirve para un teléfono nuevo).

import { db, STORES } from '../core/db.js';
import { session } from '../core/sync.js';
import { importPrefs } from '../core/prefs.js';
import { logError } from '../core/errors.js';
import { snapshot } from './devicebackup.js';
import { diffSnapshot, loadTarget, saveTarget } from './delta.js';

const KEY = 'obraplan.cloudBackup';
const load = () => {
  try {
    return { url: '', token: '', email: '', daily: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { url: '', token: '', email: '', daily: true };
  }
};
const save = (patch) => {
  const s = { ...load(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* sin almacenamiento */
  }
  return s;
};
export const cloudState = load;
export const setCloudState = save;

/** Con cuenta de equipo: el mismo servidor de la app y su sesión. */
const teamMode = () => session.mode === 'server' && !!session.token;
/** ¿Hay un servidor conectado para la copia en la nube? */
export const cloudReady = () => teamMode() || !!(load().url && load().token);
/** ¿Se hace sola (copia automática)? */
export const cloudAuto = () => cloudReady() && load().daily !== false;
/** Texto del destino: «planmark.ejemplo.com · ana@correo.com». */
export function cloudLabel() {
  if (teamMode()) return `${location.host} · ${session.user?.email || ''}`;
  const st = load();
  try {
    return `${new URL(st.url).host} · ${st.email}`;
  } catch {
    return st.email;
  }
}

/** Dirección escrita por el usuario → «https://servidor» (sin «/api» ni barra final). */
function normalizeUrl(input) {
  let u = String(input || '').trim();
  if (!u) throw new Error('Escribe la dirección del servidor');
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  let url;
  try {
    url = new URL(u);
  } catch {
    throw new Error('La dirección del servidor no es válida');
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  // Una web con https (GitHub Pages) no puede llamar a un servidor sin https: el navegador lo bloquea
  if (url.protocol === 'http:' && location.protocol === 'https:' && !local) throw new Error('El servidor debe usar https:// (la app no puede conectarse a una dirección http://)');
  return `${url.origin}${url.pathname.replace(/\/+$/, '').replace(/\/api$/, '')}`;
}

/** Petición a la API del servidor de copias. Errores con `status` (sin conexión: sin status). */
async function call(path, { method = 'GET', body, raw, base, token } = {}) {
  const st = load();
  const team = teamMode();
  const root = base ?? (team ? '' : st.url);
  const auth = token ?? (team ? session.token : st.token);
  let res;
  try {
    res = await fetch(`${root}${root ? '/' : ''}api${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      cache: 'no-store',
    });
  } catch {
    throw new Error(navigator.onLine ? 'No se pudo conectar con el servidor' : 'Sin conexión a internet');
  }
  if (!res.ok) {
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* sin JSON */
    }
    if (res.status === 401 && !team && base === undefined) save({ token: '' }); // la sesión caducó: hay que volver a conectar
    const err = new Error(res.status === 401 && base === undefined ? 'La sesión del servidor caducó: vuelve a conectar la copia en la nube' : data?.error || `El servidor respondió ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return res.headers.get('content-type')?.includes('json') ? res.json() : res.blob();
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Reintenta lo que falla por la red o por un servidor ocupado (3 intentos, esperando 2 s, 4 s…). */
async function retry(fn, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const transient = !err.status || err.status === 503 || err.status === 429 || err.status >= 500;
      if (!transient || i >= tries) throw err;
      await wait(2000 * i);
    }
  }
}

/** Conecta con un servidor (modo local): comprueba que es de PlanMark e inicia sesión o crea la cuenta. */
export async function connectCloud({ url, email, password, name = '', create = false }) {
  const base = normalizeUrl(url);
  let health;
  try {
    health = await call('/health', { base, token: '' });
  } catch (err) {
    throw new Error(err.status ? 'Esa dirección no es un servidor de PlanMark' : err.message);
  }
  if (health?.app !== 'obraplan') throw new Error('Esa dirección no es un servidor de PlanMark');
  if (!health.backups) throw new Error('Ese servidor de PlanMark es de una versión antigua y no guarda copias');
  const r = await call(create ? '/register' : '/login', { method: 'POST', base, token: '', body: create ? { name: name || email.split('@')[0], email, password } : { email, password } });
  save({ url: base, token: r.token, email: r.user?.email || email, daily: true });
  return r.user;
}
export async function disconnectCloud() {
  const st = load();
  if (st.token) await call('/logout', { method: 'POST' }).catch(() => {});
  save({ token: '', lastBackup: 0 });
}

/** Archivos con contenido en este dispositivo: [{ id, size, blob }]. */
async function localFiles() {
  return (await db.all('files')).filter((f) => f.blob).map((f) => ({ id: f.id, size: f.blob.size, blob: f.blob, name: f.name }));
}

/** Identifica el destino (servidor + cuenta): las huellas de la copia anterior son de ese destino. */
const targetKey = () => (teamMode() ? `cloud:team:${session.user?.id || ''}` : `cloud:${load().url}:${load().email}`);

/**
 * Hace una copia. `onProgress(texto, fracción)`.
 * - `full`: manda todos los datos aunque haya una copia anterior.
 * - `maxUpload`: si hay que subir más bytes de archivos que esto (datos móviles), no sube nada y devuelve { waiting, newBytes }.
 * Devuelve { uploaded, bytes, changes, backup } o { skipped: true } si no había nada nuevo.
 */
export async function runCloudBackup(onProgress = () => {}, { full = false, maxUpload = Infinity } = {}) {
  onProgress('Comprobando qué ha cambiado...', undefined);
  const key = targetKey();
  const prev = full ? null : await loadTarget(key);
  const snap = await snapshot();
  const { delta, count, print } = diffSnapshot(snap, prev?.backupId ? prev.print : null);
  const files = await localFiles();
  const byId = new Map(files.map((f) => [f.id, f]));
  const { missing } = await retry(() => call('/backups/check', { method: 'POST', body: { files: files.map(({ id, size }) => ({ id, size })) } }));
  const newBytes = missing.reduce((a, id) => a + (byId.get(id)?.size || 0), 0);
  if (prev?.backupId && !count && !missing.length) {
    save({ lastCheck: Date.now() });
    return { skipped: true, uploaded: 0, bytes: 0, changes: 0 };
  }
  if (newBytes > maxUpload) return { waiting: true, newBytes };
  let done = 0;
  let uploaded = 0;
  const upload = async (ids) => {
    const list = ids.map((id) => byId.get(id)).filter(Boolean);
    const total = list.reduce((a, f) => a + f.size, 0) || 1;
    for (const [i, f] of list.entries()) {
      onProgress(`Subiendo ${i + 1} de ${list.length}: ${f.name || 'archivo'}`, done / total);
      await retry(() => call(`/backups/files/${encodeURIComponent(f.id)}`, { method: 'PUT', raw: f.blob }));
      done += f.size;
      uploaded++;
    }
  };
  await upload(missing);
  onProgress(prev?.backupId ? `Guardando ${count} cambio(s)...` : 'Guardando los datos...', 1);
  const blobOf = (obj) => new Blob([JSON.stringify(obj)], { type: 'application/json' });
  let body = prev?.backupId ? blobOf({ ...delta, base: prev.backupId }) : blobOf(snap);
  const post = () => retry(() => call('/backups', { method: 'POST', raw: body }));
  let r;
  for (let attempt = 0; ; attempt++) {
    try {
      r = await post();
      break;
    } catch (err) {
      if (err.status !== 409 || attempt >= 2) throw err;
      if (err.data?.needFull) body = blobOf(snap); // la copia anterior ya no está en el servidor: se mandan todos los datos
      else if (err.data?.missing?.length) await upload(err.data.missing); // algún archivo cambió mientras se subía la copia
      else throw err;
    }
  }
  await saveTarget(key, { print, backupId: r.backup.id });
  const bytes = done + body.size;
  save({ lastBackup: Date.now(), lastCheck: Date.now(), lastBytes: bytes, lastChanges: prev?.backupId ? count : null });
  return { uploaded, bytes, changes: prev?.backupId ? count : null, backup: r.backup };
}

/** Copias guardadas en el servidor: { backups: [...], used, quota, kept }. */
export const listCloudBackups = () => call('/backups');
export const deleteCloudBackup = (id) => call(`/backups/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** Restaura una copia del servidor: archivos que falten en el dispositivo y todos los datos (actualiza lo que exista). */
export async function restoreCloudBackup(id, onProgress = () => {}) {
  onProgress('Descargando la copia...', undefined);
  const snap = await retry(() => call(`/backups/${encodeURIComponent(id)}`));
  if (snap?.format !== 'obraplan-drive' || !snap.stores) throw new Error('La copia del servidor no tiene un formato válido');
  const metas = (snap.stores.files || []).filter((m) => m.hasBlob);
  let restored = 0;
  for (const [i, meta] of metas.entries()) {
    if ((await db.get('files', meta.id))?.blob) continue; // ya está en este dispositivo
    onProgress(`Descargando archivos (${i + 1} de ${metas.length}): ${meta.name || ''}`, i / metas.length);
    const blob = await retry(() => call(`/backups/files/${encodeURIComponent(meta.id)}`));
    const { hasBlob, ...rest } = meta;
    await db.put('files', { ...rest, blob: new Blob([blob], { type: meta.type || '' }) });
    restored++;
  }
  onProgress('Guardando los datos...', 1);
  for (const s of STORES) {
    if (s === 'files') continue;
    for (const row of snap.stores[s] || []) await db.put(s, row);
  }
  if (snap.prefs) await importPrefs(snap.prefs).catch(logError('Restaurar preferencias (nube)'));
  return { projects: (snap.stores.projects || []).length, files: restored, date: snap.exportedAt };
}
