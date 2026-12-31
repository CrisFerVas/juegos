// Cuentas y sincronización con el servidor de PlanMark.
// Si la app se sirve sin servidor (hosting estático, archivo local), todo funciona en modo local.

import { db, configureDB, enableTracking, setRemoteFileFetcher, removeProjectLocal, forgetFileUrl } from './db.js';
import { setUserOverride } from './ui.js';

const SESSION_KEY = 'obraplan.session';
const WIFI_ONLY_KEY = 'obraplan.syncWifiOnly';
const SYNC_INTERVAL = 15000;
const BATCH = 150;
const BATCH_BYTES = 8 * 1024 * 1024; // el servidor admite 25 MB por envío: con anotaciones grandes, 150 podían pasarse
const RESUMABLE_FROM = 2 * 1024 * 1024; // archivos > 2 MB se suben por bloques reanudables (y esperan Wi-Fi si está activo)
const CHUNK_BYTES = 4 * 1024 * 1024; // de un bloque cortado se conserva lo que llegó; más pequeños gastarían el límite de peticiones
let fullUntil = 0; // el servidor no tiene sitio para más archivos hasta entonces (nº 267)
const REFUSED = [400, 403, 404, 409, 413]; // respuestas definitivas a una subida: repetirla no sirve

/** ¿Esperar al Wi-Fi para subir fotos/planos grandes (> 2 MB) en modo equipo? */
export function syncWifiOnly() {
  try {
    return localStorage.getItem(WIFI_ONLY_KEY) === '1';
  } catch {
    return false;
  }
}
export function setSyncWifiOnly(on) {
  try {
    if (on) localStorage.setItem(WIFI_ONLY_KEY, '1');
    else localStorage.removeItem(WIFI_ONLY_KEY);
  } catch {
    /* sin almacenamiento */
  }
  if (!on) syncNow();
}

export const session = {
  mode: 'local', // 'local' | 'server'
  user: null,
  token: null,
  owned: [], // proyectos de los que es propietario (nº 252)
  roles: {}, // projectId -> 'admin' | 'miembro' | 'seguidor'
  status: 'idle', // 'idle' | 'syncing' | 'ok' | 'offline' | 'error'
  pending: 0,
  lastSync: null,
};

const listeners = new Set();
export function onSync(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (type, detail) => listeners.forEach((fn) => fn(type, detail));

function readSaved() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}
function persist() {
  try {
    if (session.token) localStorage.setItem(SESSION_KEY, JSON.stringify({ token: session.token, user: session.user, roles: session.roles, owned: session.owned }));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* almacenamiento no disponible */
  }
}

// ---------- API ----------
export async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const res = await fetch(`api${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      ...headers,
    },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    cache: 'no-store',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null); // null: respuesta sin JSON
    const err = new Error(data?.error || `Error ${res.status}`);
    err.status = res.status;
    err.data = data;
    err.need = data?.need; // 'code': falta el segundo paso (nº 267)
    throw err;
  }
  return res.headers.get('content-type')?.includes('json') ? res.json() : res.blob();
}

// Si en este dispositivo ya se comprobó que no hay servidor (p. ej. GitHub Pages), se espera menos: con mala
// cobertura la petición se quedaba colgada y retrasaba el arranque 4 s (nº 122).
const NO_SERVER_KEY = 'obraplan.noServer';
async function detectServer() {
  let knownLocal = false;
  try {
    knownLocal = localStorage.getItem(NO_SERVER_KEY) === '1';
  } catch {
    /* sin almacenamiento */
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), knownLocal ? 1500 : 4000);
    const res = await fetch('api/health', { cache: 'no-store', signal: ctrl.signal });
    const found = res.ok && (await res.json().catch(() => null))?.app === 'obraplan';
    clearTimeout(timer);
    try {
      if (found) localStorage.removeItem(NO_SERVER_KEY);
      else localStorage.setItem(NO_SERVER_KEY, '1'); // el servidor contestó y no es el de la app
    } catch {
      /* sin almacenamiento */
    }
    return found;
  } catch {
    return false;
  }
}

/**
 * Decide el modo de trabajo al arrancar.
 * Devuelve 'local', 'server' (con sesión), 'login' (hay servidor pero falta iniciar sesión) o 'verify' (falta confirmar el email).
 */
/** Identificador del usuario para la autoría de las tareas ('local' sin servidor: un solo usuario). */
export const currentUserId = () => (session.mode === 'server' && session.user ? session.user.id : 'local');
/** Email del usuario con sesión ('' sin servidor). Sirve para reconocer «mis» tareas por el email del responsable. */
export const currentUserEmail = () => (session.mode === 'server' && session.user?.email ? String(session.user.email).toLowerCase() : '');

/** ¿Puede este usuario modificar la tarea? Solo quien la creó (las antiguas sin autor o de modo local, cualquiera con permiso). */
export function isTaskOwner(task) {
  if (!task?.createdById || task.createdById === 'local') return true;
  return task.createdById === currentUserId();
}

export async function initSession() {
  const saved = readSaved();
  if (saved?.token && saved.user) {
    // Con sesión guardada se trabaja en modo servidor aunque no haya conexión ahora mismo.
    Object.assign(session, { mode: 'server', token: saved.token, user: saved.user, roles: saved.roles || {}, owned: saved.owned || [] });
    if (session.user.verified === false) return 'verify';
    startSync();
    return 'server';
  }
  if (await detectServer()) {
    session.mode = 'server';
    return 'login';
  }
  return 'local';
}

/** Proyectos del usuario según el servidor: [{ id, role, owner? }]. */
function setProjects(list) {
  // Le cambiaron el rol en un proyecto que ya tenía: la pantalla abierta se repinta con los permisos nuevos (nº 252)
  const changed = list.some((p) => session.roles[p.id] && (session.roles[p.id] !== p.role || session.owned.includes(p.id) !== !!p.owner));
  if (changed) setTimeout(() => emit('roles'), 0);
  session.roles = Object.fromEntries(list.map((p) => [p.id, p.role]));
  session.owned = list.filter((p) => p.owner).map((p) => p.id);
}
function acceptSession(data) {
  session.token = data.token;
  session.user = data.user;
  setProjects(data.projects || []);
  persist();
}

/** `code`: el de la aplicación de códigos o uno de recuperación, si la cuenta tiene verificación en dos pasos (nº 267). */
export async function login(email, password, code) {
  acceptSession(await api('/login', { method: 'POST', body: { email, password, code } }));
}
export async function register(name, email, password, invite) {
  acceptSession(await api('/register', { method: 'POST', body: { name, email, password, ...(invite ? { invite } : {}) } }));
}
/** Nueva contraseña con un código de recuperación o de restablecimiento. Inicia sesión al terminar. */
export async function recover(email, code, password, second) {
  const data = await api('/recover', { method: 'POST', body: { email, code, password, second } });
  acceptSession(data);
  return data;
}
/** Actualiza los datos de la cuenta guardados en este dispositivo (tras cambiar nombre o email). */
export function updateAccount(user, projects) {
  session.user = { ...session.user, ...user };
  if (projects) setProjects(projects);
  persist();
  setUserOverride(session.user.name);
}
/** Confirma el email con el código recibido por correo. */
export async function verifyEmail(code) {
  const r = await api('/me/verify', { method: 'POST', body: { code } });
  updateAccount(r.user, r.projects);
}
export const resendVerify = () => api('/me/verify/send', { method: 'POST' });
export const sendRecoverCode = (email) => api('/recover/send', { method: 'POST', body: { email } });
/** Datos de una invitación a partir de su enlace (proyecto, rol, email, quién invita, si ya tiene cuenta). */
export const inviteInfo = (token) => api(`/invite/${encodeURIComponent(token)}`);
/** Invitaciones pendientes para el usuario con sesión. */
export const myInvites = async () => (await api('/me/invitations')).invitations;
export const declineInvite = (token) => api(`/invite/${encodeURIComponent(token)}/decline`, { method: 'POST' });
/** Acepta una invitación con la sesión actual; devuelve el proyecto ({ id, role }). */
export async function acceptInvite(token) {
  const r = await api(`/invite/${encodeURIComponent(token)}/accept`, { method: 'POST' });
  setProjects(r.projects);
  persist();
  return r;
}
/** Cierra la sesión solo en este dispositivo, sin llamar al servidor (p. ej. tras borrar la cuenta). */
export function forgetSession() {
  session.token = null;
  persist();
  location.hash = '#/';
  location.reload();
}
/** Cierra la sesión y vuelve a la pantalla de acceso. `next`: dirección a la que ir después (una invitación, para entrar con otra cuenta). */
export async function logout(next = '#/') {
  try {
    await api('/logout', { method: 'POST' });
  } catch {
    /* sin conexión: la sesión se descarta igualmente en este dispositivo */
  }
  session.token = null;
  persist();
  location.hash = next;
  location.reload();
}

// ---------- Roles ----------
/** Rol en un proyecto. Un proyecto recién creado y aún no sincronizado es del usuario (admin). */
export const roleOf = (projectId) => (session.mode === 'server' ? session.roles[projectId] || 'admin' : 'admin');
export const canEdit = (projectId) => roleOf(projectId) !== 'seguidor';
export const isAdmin = (projectId) => roleOf(projectId) === 'admin';
/** ¿Es el propietario? Solo él puede eliminar el proyecto (uno recién creado y aún sin subir es suyo). */
export const isOwner = (projectId) => session.mode !== 'server' || !session.roles[projectId] || session.owned.includes(projectId);
export const ROLE_LABELS = { admin: 'Administrador', miembro: 'Miembro', seguidor: 'Seguidor (solo lectura)' };

// ---------- Sincronización ----------
let running = false;
let again = false;
let timer = null;
let debounce = null;
// Si el servidor falla o está saturado, la sincronización periódica espera cada vez más (15 s, 30 s, 1 min… hasta 5 min, con un
// poco de azar para que no vuelvan todos a la vez, nº 209). Al conseguirlo vuelve a cada 15 s. Los cambios del usuario y volver a
// la app siguen sincronizando al momento.
let failures = 0;
let retryAt = 0;

function backOff() {
  failures++;
  retryAt = Date.now() + Math.min(300000, SYNC_INTERVAL * 2 ** Math.min(failures, 5)) * (0.75 + Math.random() * 0.5);
}

function setStatus(status) {
  session.status = status;
  emit('status', session);
}

function scheduleSync(delay = 800) {
  clearTimeout(debounce);
  debounce = setTimeout(syncNow, delay);
}

function startSync() {
  configureDB(`obraplan-u-${session.user.id}`);
  setUserOverride(session.user.name);
  enableTracking(() => {
    db.outboxCount().then((n) => {
      session.pending = n;
      emit('status', session);
    });
    scheduleSync();
  });
  setRemoteFileFetcher((id) => api(`/files/${encodeURIComponent(id)}`));
  timer = setInterval(() => Date.now() >= retryAt && syncNow(), SYNC_INTERVAL);
  window.addEventListener('online', () => syncNow());
  navigator.connection?.addEventListener?.('change', () => syncNow());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && syncNow());
  syncNow();
}

/** Sube un archivo: directo si es pequeño o, si es grande, por bloques que siguen donde se quedaron tras un corte (nº 281). */
async function uploadFile(file) {
  const total = file.blob.size;
  const url = `/files/${encodeURIComponent(file.id)}`;
  const headers = { 'X-Project-Id': file.projectId, 'Content-Type': 'application/octet-stream' };
  const whole = () => api(url, { method: 'PUT', raw: file.blob, headers });
  if (total <= RESUMABLE_FROM) return whole();
  headers['X-Upload-Total'] = String(total);
  let at;
  try {
    at = await api(`${url}/part`, { headers });
  } catch (err) {
    if (err.status === 404) return whole(); // servidor anterior, sin subida por bloques
    throw err;
  }
  // Solo está subido cuando el servidor dice que lo tiene entero
  for (let moved = 0; !at.complete;) {
    const offset = at.offset;
    try {
      at = await api(`${url}/part`, { method: 'PATCH', raw: file.blob.slice(offset, offset + CHUNK_BYTES), headers: { ...headers, 'X-Upload-Offset': String(offset) } });
    } catch (err) {
      if (err.status !== 409 || !Number.isSafeInteger(err.data?.offset)) throw err;
      // El servidor tiene otra cantidad: se sigue desde la suya. Si se repite, se deja para luego (un 409 se daría por rechazado)
      if (++moved > 3) throw Object.assign(new Error(err.message), { status: 503 });
      at = { offset: err.data.offset };
    }
  }
  return at;
}

export async function syncNow() {
  if (session.mode !== 'server' || !session.token) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  setStatus('syncing');
  try {
    // Los proyectos, primero: el servidor rechaza lo que llega de uno que aún no conoce. Al restaurar una copia se guardan antes los
    // archivos, y todos los planos y fotos se perdían (nº 255)
    // Esperando al Wi-Fi, los archivos van al final: si no, 150 fotos pendientes ocuparían cada envío y las tareas no saldrían (nº 281)
    const deferLarge = syncWifiOnly() && navigator.connection?.type === 'cellular';
    const order = (e) => (e.op === 'put' && e.store === 'projects' ? 0 : deferLarge && e.op === 'put' && e.store === 'files' ? 2 : 1);
    // Con el servidor sin espacio (nº 267) se envía todo lo demás; los archivos esperan aquí y se reintentan a la media hora
    const isFull = Date.now() < fullUntil;
    const queue = (await db.outboxAll()).filter((e) => !isFull || e.store !== 'files' || e.op === 'del').sort((a, b) => order(a) - order(b) || a.at - b.at).slice(0, BATCH);
    const entries = [];
    let bytes = 0;
    const changes = [];
    const uploads = [];
    for (const e of queue) {
      if (bytes > BATCH_BYTES) break;
      entries.push(e);
      if (e.op === 'del') {
        changes.push({ store: e.store, id: e.id, projectId: e.projectId, op: 'del' });
        continue;
      }
      const obj = await db.get(e.store, e.id);
      if (!obj) continue;
      const { blob, ...data } = obj;
      if (e.store === 'files' && blob) uploads.push({ entry: e, file: obj });
      bytes += JSON.stringify(data).length;
      changes.push({ store: e.store, id: e.id, projectId: e.projectId, op: 'put', rev: obj._rev, data, ...(e.restore ? { restore: true } : {}) });
    }

    const cursors = (await db.metaGet('cursors')) || {};
    const res = await api('/sync', { method: 'POST', body: { changes, cursors } });

    // Los archivos se suben después de los datos (el proyecto ya existe en el servidor).
    // Un archivo sólo sale de la bandeja cuando su contenido se ha subido.
    const uploaded = new Set();
    let busy = false;
    let deferred = false;
    for (const { entry, file } of uploads) {
      if (deferLarge && file.blob.size > RESUMABLE_FROM) {
        deferred = true;
        continue; // espera al Wi-Fi
      }
      try {
        await uploadFile(file);
        uploaded.add(entry.key);
      } catch (err) {
        if (!err.status) throw err; // sin conexión: se reintentará
        // Un fallo pasajero (servidor ocupado o reiniciándose) no puede dar el archivo por subido: los demás no lo tendrían nunca (nº 255)
        if (REFUSED.includes(err.status)) uploaded.add(entry.key);
        else if (err.status === 401) throw err;
        else if (err.status === 507) {
          fullUntil = Date.now() + 30 * 60000;
          emit('server-full', err.message);
          break;
        }
        else busy = true;
      }
    }
    for (const e of entries) {
      if (e.store === 'files' && e.op === 'put' && uploads.some((u) => u.entry.key === e.key) && !uploaded.has(e.key)) continue;
      await db.outboxAck(e);
    }
    const stillPending = new Set((await db.outboxAll()).map((e) => e.key));

    let remote = 0;
    for (const c of res.changes) {
      const key = `${c.store}:${c.id}`;
      if (stillPending.has(key)) continue; // hay una edición local más reciente
      if (c.deleted) {
        if (c.store === 'files') forgetFileUrl(c.id);
        const had = await db.get(c.store, c.id);
        if (had) {
          await db.removeRemote(c.store, c.id);
          remote++;
        }
        continue;
      }
      const local = await db.get(c.store, c.id);
      const { blob, ...localData } = local || {};
      if (local && JSON.stringify(localData) === JSON.stringify(c.data)) continue; // eco de lo enviado
      await db.applyRemoteIfIdle(c.store, c.store === 'files' ? { ...c.data, blob } : c.data);
      remote++;
    }

    for (const pid of res.removed) {
      await removeProjectLocal(pid);
      emit('project-removed', pid);
      remote++;
    }
    setProjects(res.projects);
    persist();
    await db.metaSet('cursors', res.cursors);

    if (res.rejected.length) emit('rejected', res.rejected);
    if (remote) emit('remote-change', remote);
    session.lastSync = Date.now();
    session.pending = await db.outboxCount();
    if (session.pending > 0 && !busy && !deferred && (entries.length === BATCH || bytes > BATCH_BYTES)) again = true;
    if (res.more) again = true; // el servidor envía los cambios por páginas: quedan más (nº 209)
    if (busy) backOff();
    else {
      failures = 0;
      retryAt = 0;
    }
    setStatus(busy || (Date.now() < fullUntil && session.pending > 0) ? 'error' : 'ok');
  } catch (err) {
    session.pending = await db.outboxCount().catch(() => session.pending);
    if (err.status === 401) {
      session.token = null;
      persist();
      clearInterval(timer);
      emit('auth-expired');
    }
    if (err.status && err.status !== 401) backOff();
    setStatus(err.status ? 'error' : 'offline');
  } finally {
    running = false;
    if (again) {
      again = false;
      setTimeout(syncNow, 50);
    }
  }
}
