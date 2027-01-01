// Servidor HTTP de PlanMark: sirve la app web y la API de cuentas y sincronización.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { openStore, SYNCED_STORES, ROLES } from './store.js';
import { inviteMail, codeMail, alertMail } from './mail.js';
import { openVault, newSecret, toBase32, totpUri, checkTotp } from './twofactor.js';
import { weakPassword } from './passwords.js';
import { legalPages, assetLinks } from './legal.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_ENTRIES = new Set(['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons', 'vendor', 'tutoriales']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.webm': 'video/webm', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
};
const SESSION_TTL = 30 * 86400000; // sin usarla
const SESSION_MAX = 180 * 86400000; // aunque se use a diario (nº 267): una sesión robada no vale para siempre
const AUDIT_DAYS = 365; // lo que se guarda el registro de seguridad
const MAX_JSON = 25 * 1024 * 1024; // sincronización y comprobación de copias (con sesión)
const MAX_SMALL_JSON = 256 * 1024; // resto de rutas: acceso, cuenta, invitaciones… (nº 237: sin sesión se admitían 25 MB)
const MAX_BACKUP_JSON = 200 * 1024 * 1024; // datos.json de una copia en la nube (sin los archivos)
const SYNC_PAGE = 2000; // documentos como máximo por respuesta de /sync (nº 209): un dispositivo nuevo baja todo en varias
const BACKUPS_KEPT = 10; // copias en la nube más recientes que se guardan por usuario
const BACKUP_DAYS = 30; // además, la última copia de cada día durante este número de días (nº 210)
const BLOB_GRACE = 3600000; // un archivo subido sin copia que lo use se borra pasada una hora
const MAX_FILE = 8 * 1024 * 1024 * 1024; // planos de gran formato y modelos 3D (se guarda en streaming)
const INVITE_DAYS = 7; // validez de una invitación a un proyecto
const INVITES_PER_PROJECT = 300; // invitaciones pendientes como máximo
const CODE_MINUTES = 30; // validez de los códigos que se envían por correo
const CODE_TRIES = 5;
const TEAM_COLORS = ['#0f766e', '#7c3aed', '#db2777', '#0369a1', '#b45309', '#15803d', '#be123c', '#4338ca', '#0e7490', '#a16207']; // como MEMBER_COLORS (ui.js)
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_PART = 16 * 1024 * 1024; // bloque de una subida reanudable (nº 281)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Tipo de un archivo subido (dato del usuario): solo «tipo/subtipo» simple; lo demás como binario genérico. */
const safeType = (t) => (/^[\w.+-]+\/[\w.+-]+$/.test(String(t || '')) ? t : 'application/octet-stream');
/** Borra los «.part» de subidas a medias (el servidor se apagó mientras alguien subía un archivo). */
function removePartials(dir) {
  for (const sub of ['files', 'backups']) {
    const root = path.join(dir, sub);
    if (!fs.existsSync(root)) continue;
    for (const e of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.part')) fs.rmSync(path.join(e.parentPath ?? e.path, e.name), { force: true });
    }
  }
}

class HttpError extends Error {
  constructor(status, message, data = null) {
    super(message);
    this.status = status;
    this.data = data; // campos añadidos a la respuesta
  }
}

// ---------- Contraseñas ----------
// scrypt asíncrono (nº 209): la versión síncrona bloqueaba todo el servidor ~15 ms por cada inicio de sesión; con 200 a la vez,
// nadie recibía respuesta durante casi 3 s. Así el cálculo va a los hilos de Node y el servidor sigue atendiendo.
const scryptRaw = promisify(crypto.scrypt);
// Cola de contraseñas (nº 217): cada comprobación ocupa ~25 ms uno de los hilos de Node (4, u 8 con `npm start`), que también leen y escriben los
// archivos (fotos, planos). Con miles de inicios de sesión a la vez (inicio de turno), los hilos se llenaban de contraseñas y
// las fotos de todos se quedaban esperando. Ahora solo `hashSlots` contraseñas se calculan a la vez; el resto espera su turno y,
// si la cola es muy larga, se responde 503 («inténtalo en unos segundos») en lugar de dejar a todos colgados.
function scrypt(gate, ...args) {
  if (gate.busy < gate.slots) return runHash(gate, args);
  if (gate.queue.length >= gate.queueMax) {
    return Promise.reject(new HttpError(503, 'El servidor está muy ocupado. Inténtalo de nuevo en unos segundos.'));
  }
  return new Promise((resolve, reject) => gate.queue.push({ args, resolve, reject }));
}
async function runHash(gate, args) {
  gate.busy++;
  try {
    return await scryptRaw(...args);
  } finally {
    gate.busy--;
    const next = gate.queue.shift();
    if (next) runHash(gate, next.args).then(next.resolve, next.reject);
  }
}
// Coste recomendado por OWASP para scrypt (nº 237): N=2^14, r=8, p=5. Va escrito en cada hash para poder subirlo más adelante; los
// antiguos («scrypt$sal$hash», p=1) siguen valiendo y se renuevan solos la próxima vez que esa persona inicia sesión.
const COST = { N: 16384, r: 8, p: 5 };
const HASH_PREFIX = `scrypt$${COST.N}$${COST.r}$${COST.p}$`;
const FREE_GATE = { slots: Infinity, queueMax: 0, busy: 0, queue: [] };
export async function hashPassword(password, gate = FREE_GATE) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(gate, password, salt, 64, COST);
  return `${HASH_PREFIX}${salt.toString('hex')}$${hash.toString('hex')}`;
}
// Para un email que no existe se comprueba igualmente contra esta clave: así tarda lo mismo y no se puede averiguar qué
// emails tienen cuenta midiendo el tiempo de respuesta.
const DUMMY_HASH = `${HASH_PREFIX}${'0'.repeat(32)}$${'0'.repeat(128)}`;
async function verifyPassword(password, stored, gate) {
  const known = !!stored;
  const parts = (known ? String(stored) : DUMMY_HASH).split('$');
  const [saltHex, hashHex] = parts.slice(-2);
  const cost = parts.length === 6 ? { N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]) } : undefined;
  const expected = Buffer.from(hashHex || '', 'hex');
  if (!expected.length) return false;
  const actual = await scrypt(gate, String(password), Buffer.from(saltHex, 'hex'), expected.length, ...(cost ? [cost] : []));
  return known && crypto.timingSafeEqual(expected, actual);
}
function checkNewPassword(password, own) {
  if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
  if (password.length > 200) throw new HttpError(400, 'La contraseña es demasiado larga');
  if (weakPassword(password, own)) throw new HttpError(400, 'Esa contraseña es muy fácil de adivinar. Prueba con tres o cuatro palabras que no tengan relación.');
}

// ---------- Códigos (recuperación, restablecimiento, invitación) ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I para dictarlos sin errores
/** Código legible del tipo ABCD-EFGH (grupos de 4). */
export function makeCode(groups = 2) {
  const bytes = crypto.randomBytes(groups * 4);
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return chars.match(/.{4}/g).join('-');
}
export const normalizeCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const hashCode = (code) => sha256(normalizeCode(code));
/** Identificador público de una sesión a partir de su hash guardado (nunca se devuelve el token). */
const sessionId = (hash) => hash.slice(0, 16);
/** «ana@obra.pe» → «an***@obra.pe»: en los registros no se guardan emails completos (datos personales, nº 237). */
const maskEmail = (email) => String(email || '').replace(/^(.{0,2})[^@]*/, '$1***').slice(0, 80);
const fmtGB = (n) => `${Math.round(n / 1024 ** 3)} GB`;

/** «Chrome · Android» a partir del User-Agent, para reconocer cada dispositivo. */
export function describeAgent(ua = '') {
  const browser = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\//.test(ua) ? 'Opera'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ') || 'Dispositivo desconocido';
}

// ---------- Autoría de las tareas ----------
// Solo quien creó una tarea puede modificarla o borrarla; los demás solo pueden comentar.
// Tareas antiguas (sin autor, o creadas sin servidor: 'local') las puede modificar cualquiera con permiso de escritura.
/** Almacenes con número correlativo por proyecto: lo fija el servidor. */
const NUMBERED = new Set(['tasks', 'forms', 'rfis']);
const taskOwnedByOther = (task, userId) => !!task?.createdById && task.createdById !== 'local' && task.createdById !== userId;
/** ¿Es `user` el responsable de la tarea? (la persona asignada del equipo tiene su mismo email) */
function isAssignee(q, task, user) {
  if (!task?.assigneeId || !user?.email) return false;
  const row = q.doc.get('members', task.assigneeId);
  if (!row || row.deleted || !row.data) return false;
  try {
    return String(JSON.parse(row.data).email || '').toLowerCase() === String(user.email).toLowerCase();
  } catch {
    return false;
  }
}

// ---------- Fusión de tareas ----------
// Los comentarios y el historial se combinan para no perder lo escrito a la vez por varias personas.
const rows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []); // datos del cliente: pueden venir mal formados
function mergeTask(winner, other) {
  const out = { ...winner };
  const comments = new Map();
  for (const c of [...rows(other.comments), ...rows(winner.comments)]) comments.set(c.id || `${c.at}|${c.text}`, c);
  out.comments = [...comments.values()].sort((a, b) => a.at - b.at);
  const activity = new Map();
  for (const a of [...rows(other.activity), ...rows(winner.activity)]) activity.set(`${a.at}|${a.text}`, a);
  out.activity = [...activity.values()].sort((a, b) => a.at - b.at);
  return out;
}

// ---------- RFI (nº 286) ----------
/** Como `mergeTask`: dos respuestas dadas a la vez sin conexión se conservan las dos. */
function mergeRfi(winner, other) {
  const answers = new Map();
  for (const a of [...rows(other.answers), ...rows(winner.answers)]) answers.set(a.id || `${a.at}|${a.text}`, a);
  return { ...mergeTask(winner, other), comments: undefined, answers: [...answers.values()].sort((a, b) => a.at - b.at) };
}
/** Lo que llega de quien no creó el RFI ni es administrador: solo responder (el resto se queda como estaba). */
function answerOnly(current, data) {
  const known = new Set(rows(current.answers).map((a) => a.id));
  const fresh = rows(data.answers).filter((a) => a.id && !known.has(a.id) && a.kind !== 'ask');
  const out = mergeRfi(current, { answers: fresh, activity: rows(data.activity).filter((a) => /^Respuesta/.test(a.text || '')) });
  if (fresh.length && current.status === 'open') Object.assign(out, { status: 'answered', answeredAt: fresh.at(-1).at });
  return out;
}

// ---------- Fusión de metrados (nº 281) ----------
// Si dos personas pintan avances distintos de un mismo recorrido sin conexión, se combinan los tramos sin perder ninguno.
// `own`: lo guardado lo envió esta misma persona (se cortó la respuesta); sus propios tramos no vuelven si los quitó después.
function mergeRun(winner, other, own = '') {
  if (JSON.stringify(winner.points) !== JSON.stringify(other.points)) return winner;
  const eps = 1e-4;
  const round = (v) => Math.round(v * 1e6) / 1e6;
  const valid = (list) => rows(list)
    .map((d) => ({ a: Math.max(0, Math.min(1, Number(d.a))), b: Math.max(0, Math.min(1, Number(d.b))), at: Number(d.at) || 0, by: String(d.by || '') }))
    .filter((d) => Number.isFinite(d.a) && Number.isFinite(d.b) && d.b - d.a > eps);
  const out = valid(winner.done);
  for (const d of valid(other.done)) {
    if (own && d.by === own) continue;
    let pieces = [[d.a, d.b]];
    for (const k of out) {
      pieces = pieces.flatMap(([x, y]) => (k.b <= x || k.a >= y ? [[x, y]] : [[x, Math.max(x, k.a)], [Math.min(y, k.b), y]]));
    }
    for (const [x, y] of pieces) if (y - x > eps) out.push({ a: round(x), b: round(y), at: d.at, by: d.by });
  }
  out.sort((x, y) => x.a - y.a || x.at - y.at);
  return { ...winner, done: out };
}

// ---------- Copias con solo los cambios (nº 210) ----------
const STORE_RE = /^[a-z][a-z0-9]{0,40}$/;
/** Número de filas cambiadas o borradas que trae una copia «delta». */
export function deltaCount(delta) {
  let n = 0;
  for (const part of [delta.put, delta.del]) for (const [s, list] of Object.entries(part && typeof part === 'object' ? part : {})) if (STORE_RE.test(s) && Array.isArray(list)) n += list.length;
  return n + ('prefs' in delta ? 1 : 0);
}
/** Aplica una copia «delta» ({ put: {almacén: [filas]}, del: {almacén: [ids]}, prefs? }) sobre una copia completa. */
export function applyDelta(snap, delta) {
  const stores = { ...(snap.stores || {}) };
  for (const [s, ids] of Object.entries(delta.del && typeof delta.del === 'object' ? delta.del : {})) {
    if (!STORE_RE.test(s) || !Array.isArray(ids) || !Array.isArray(stores[s])) continue;
    const gone = new Set(ids);
    stores[s] = stores[s].filter((r) => !gone.has(r?.id));
  }
  for (const [s, rows] of Object.entries(delta.put && typeof delta.put === 'object' ? delta.put : {})) {
    if (!STORE_RE.test(s) || !Array.isArray(rows)) continue;
    const byId = new Map((Array.isArray(stores[s]) ? stores[s] : []).map((r) => [r?.id, r]));
    for (const r of rows) if (r && typeof r.id === 'string') byId.set(r.id, r);
    stores[s] = [...byId.values()];
  }
  return { ...snap, format: 'obraplan-drive', exportedAt: delta.exportedAt || new Date().toISOString(), stores, prefs: 'prefs' in delta ? delta.prefs : snap.prefs ?? null };
}

/**
 * Crea el servidor. Opciones (también por variables de entorno en `index.js`):
 * - `trustProxy`: detrás de un proxy (Render, Fly.io, nginx…) la IP real llega en X-Forwarded-For; sin esto todos los usuarios
 *   compartían la IP del proxy y el límite de intentos de acceso (30 cada 10 min) bloqueaba a todos a la vez (nº 209). Es el
 *   número de proxies propios (true = 1): cada uno añade al final la IP que ve, así que se cuenta desde el final. Lo que haya
 *   antes lo escribe el cliente y puede ser falso (nº 237: con la primera IP se saltaba el límite inventando una cada vez).
 * - `corsOrigins`: orígenes que pueden usar la API desde otra web (la app en GitHub Pages, para la copia en la nube); '*' = todos.
 * - `mailer` (server/mail.js) y `appUrl` (dirección pública de la app, para los enlaces de los correos): con ellos se envían las
 *   invitaciones y se exige confirmar el email con un código (nº 251). Sin ellos, el administrador reparte el enlace personal.
 * - `backupQuota`: bytes de archivos de copia por usuario (por defecto 20 GB).
 * - `projectQuota` y `minFree` (nº 267): bytes de archivos por proyecto (0 = sin límite) y espacio libre que se deja siempre en el disco.
 *   Con el disco lleno SQLite no puede guardar nada y se para todo; así, lo único que se detiene son las subidas de archivos.
 */
export function createApp({ dataDir, log = () => {}, ipLimit = 30, trustProxy = false, corsOrigins = '*', backupQuota = 20 * 1024 ** 3, apiLimit = 1200,
  userLimit = 600, hashSlots = 2, hashQueue = 2000, mailer = null, appUrl = '', projectQuota = 0, minFree = 0,
  allowed = null, legal = {}, android = {} }) {
  const gate = { slots: Math.max(1, hashSlots), queueMax: Math.max(0, hashQueue), busy: 0, queue: [] };
  fs.mkdirSync(path.join(dataDir, 'files'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });
  removePartials(dataDir); // subidas que quedaron a medias si el servidor se apagó
  const store = openStore(path.join(dataDir, 'obraplan.db'));
  const { q } = store;
  // Páginas públicas y enlace con la app de Android (nº 269)
  const pages = legalPages(legal);
  const links = assetLinks(android.pkg, android.prints);
  const vault = openVault(dataDir);
  const attempts = new Map(); // límite de intentos de acceso por IP
  const failures = new Map(); // intentos fallidos por cuenta (email) → [instantes]
  const traffic = new Map(); // peticiones a la API en el último minuto por IP (sin sesión) o por sesión (límite general contra abusos)
  const mails = new Map(); // correos enviados en la última hora por destinatario y por quien invita
  const LOCK_WINDOW = 15 * 60000;
  const LOCK_AFTER = 8;
  const origins = corsOrigins === '*' ? '*' : new Set(String(corsOrigins).split(',').map((o) => o.trim()).filter(Boolean));

  // ---------- Utilidades HTTP ----------
  const send = (res, status, body, headers = {}) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(data);
  };

  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > limit) {
          reject(new HttpError(413, 'El contenido es demasiado grande'));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
  async function readJSON(req, limit = MAX_SMALL_JSON) {
    const buf = await readBody(req, limit);
    let body;
    try {
      body = buf.length ? JSON.parse(buf.toString('utf8')) : {};
    } catch {
      throw new HttpError(400, 'JSON no válido');
    }
    if (!body || typeof body !== 'object') throw new HttpError(400, 'JSON no válido');
    return body;
  }

  const hops = Math.max(0, Math.floor(Number(trustProxy)) || 0); // true → 1 proxy
  /** IP del cliente: la que anotó el primero de los `hops` proxies de confianza (contando desde el final de X-Forwarded-For). */
  const clientIp = (req) => {
    const chain = hops ? String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean) : [];
    return chain.at(-Math.min(hops, chain.length)) || req.socket.remoteAddress || 'unknown';
  };

  function throttle(req) {
    const ip = clientIp(req);
    const now = Date.now();
    const list = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60000);
    if (list.length >= ipLimit) throw new HttpError(429, 'Demasiados intentos. Espera unos minutos.');
    list.push(now);
    attempts.set(ip, list);
  }
  /** Bloquea temporalmente una cuenta tras varios intentos fallidos (aunque lleguen desde varias IP). */
  function checkLocked(email) {
    const now = Date.now();
    const list = (failures.get(email) || []).filter((t) => now - t < LOCK_WINDOW);
    failures.set(email, list);
    if (list.length >= LOCK_AFTER) {
      const mins = Math.ceil((list[0] + LOCK_WINDOW - now) / 60000);
      throw new HttpError(429, `Demasiados intentos fallidos con esta cuenta. Prueba de nuevo dentro de ${mins} min.`);
    }
  }
  const failed = (email) => failures.set(email, [...(failures.get(email) || []), Date.now()]);
  /**
   * Comprueba una contraseña contando el intento ANTES de calcularla (nº 237): si se contaba después, muchas peticiones lanzadas
   * a la vez pasaban todas el control de bloqueo. `key`: email al iniciar sesión, o `yo:<id>` al confirmar con la sesión abierta
   * (aparte, para que quien robe una sesión no pueda bloquear el acceso de su dueño).
   */
  async function guardedVerify(key, password, stored, req) {
    checkLocked(key);
    failed(key);
    let ok;
    try {
      ok = await verifyPassword(String(password || ''), stored, gate);
    } catch (err) {
      failures.get(key)?.pop(); // servidor ocupado: no es un fallo de la persona
      throw err;
    }
    if (ok) failures.delete(key);
    else {
      log(`seguridad: contraseña incorrecta (${key.startsWith('yo:') ? key : maskEmail(key)}) desde ${clientIp(req)}`);
      const id = key.startsWith('yo:') ? key.slice(3) : q.userByEmail.get(key)?.id;
      audit('contraseña incorrecta', id, req, id ? '' : maskEmail(key));
    }
    return ok;
  }

  /** Anota un hecho de seguridad (nº 267). Nunca lleva contraseñas, códigos ni emails completos. */
  function audit(event, userId, req, detail = '') {
    q.insertAudit.run(Date.now(), userId || null, event, detail || null, req ? clientIp(req) : null, req ? describeAgent(req.headers['user-agent']) : null);
  }
  /** Avisa por correo a la persona de algo importante en su cuenta. No espera ni falla: es solo un aviso. */
  function notify(user, title, detail) {
    if (!mailer || !user.verified_at) return;
    try {
      mailQuota(`aviso:${user.email}`, 10);
    } catch {
      return;
    }
    const when = `${new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Lima' }).format(new Date())} (hora de Perú)`;
    sendMail(user.email, alertMail({ title, detail, when, url: appUrl }));
  }
  /**
   * Segundo paso (nº 267): código de la aplicación de códigos o uno de recuperación (que se gasta). `except`: hash del código de recuperación ya
   * presentado para cambiar la contraseña, que no puede servir también para esto.
   */
  function secondFactor(user, code, req, except = '') {
    const key = `2fa:${user.id}`;
    checkLocked(key);
    const row = q.userTotp.get(user.id);
    const text = String(code || '').replace(/\s/g, '');
    if (/^\d{6}$/.test(text)) {
      let step = 0;
      try {
        step = checkTotp(vault.open(row.totp, user.id), text, row.totp_step || 0);
      } catch (err) {
        log(`seguridad: no se pudo leer la verificación en dos pasos de ${user.id}: ${err.message}`);
      }
      if (step) {
        q.setTotpStep.run(step, user.id);
        return failures.delete(key);
      }
    } else {
      const hash = hashCode(text);
      if (hash !== except && q.deleteRecovery.run(user.id, hash).changes) {
        audit('código de recuperación usado', user.id, req);
        return failures.delete(key);
      }
    }
    failed(key);
    audit('segundo paso incorrecto', user.id, req);
    // Quien llega aquí ya sabe la contraseña: si falla varias veces, la persona debe saberlo
    if (failures.get(key).length === 3) notify(user, 'Alguien sabe tu contraseña', 'Han escrito bien tu contraseña, pero no el código de verificación. No han entrado.');
    throw new HttpError(401, 'El código no es correcto. Escribe el que ves ahora en tu aplicación de códigos.', { need: 'code' });
  }

  /**
   * Límite general de peticiones por minuto (nº 217). Con sesión se cuenta por sesión (`userLimit`): en una obra cientos de
   * teléfonos salen a internet por la misma IP del operador móvil o de la wifi, y con el límite por IP (1200/min = 300 teléfonos
   * sincronizando) los siguientes recibían 429. Sin sesión (o con un token inventado) sigue contando por IP; además cada IP tiene
   * un techo de 20 veces `apiLimit` para que inventar tokens no sirva para saltarse el límite.
   */
  function count(key, limit, now) {
    const t = traffic.get(key);
    if (!t || now - t.start > 60000) return traffic.set(key, { start: now, n: 1 });
    if (++t.n > limit) throw new HttpError(429, 'Demasiadas peticiones seguidas. Espera un momento.');
  }
  function rateLimit(req) {
    const ip = clientIp(req);
    const now = Date.now();
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ') || header.length < 20) return count(`ip:${ip}`, apiLimit, now);
    count(`ipmax:${ip}`, apiLimit * 20, now);
    count(`s:${sha256(header.slice(7))}`, userLimit, now);
  }
  /** Quita de memoria los contadores antiguos (antes crecían sin límite: una entrada por cada IP o email que se hubiera visto). */
  function pruneCounters() {
    const now = Date.now();
    for (const [ip, list] of attempts) if (!list.some((t) => now - t < 10 * 60000)) attempts.delete(ip);
    for (const [email, list] of failures) if (!list.some((t) => now - t < LOCK_WINDOW)) failures.delete(email);
    for (const [key, list] of mails) if (!list.some((t) => now - t < 3600000)) mails.delete(key);
    for (const [ip, t] of traffic) if (now - t.start > 60000) traffic.delete(ip);
  }

  function authenticate(req) {
    const header = req.headers.authorization || '';
    const raw = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!raw) throw new HttpError(401, 'Inicia sesión para continuar');
    // En la base de datos solo está el hash del token (nº 211); `token` es ese hash de aquí en adelante
    const token = sha256(raw);
    const s = q.session.get(token);
    if (!s || Date.now() - s.last_seen > SESSION_TTL || Date.now() - s.created_at > SESSION_MAX) throw new HttpError(401, 'La sesión ha caducado');
    if (Date.now() - s.last_seen > 60000) q.touchSession.run(Date.now(), token);
    const user = q.userById.get(s.user_id);
    if (!user) throw new HttpError(401, 'Usuario no encontrado');
    return { user, token };
  }

  const readPrefs = (userId) => {
    try {
      return JSON.parse(q.userPrefs.get(userId)?.prefs || 'null');
    } catch {
      return null;
    }
  };
  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.created_at, verified: !needsVerify(u), twoStep: !!u.totp_on });
  /** ¿Falta confirmar el email? Solo se exige si el servidor puede enviar correos (nº 251). */
  const needsVerify = (u) => !!mailer && !u.verified_at;

  // ---------- Correos (nº 251) ----------
  /** Cuenta un correo y corta si se pasa del límite por hora (para que nadie use el servidor para llenar el buzón de otra persona). */
  function mailQuota(key, limit) {
    const now = Date.now();
    const list = (mails.get(key) || []).filter((t) => now - t < 3600000);
    if (list.length >= limit) throw new HttpError(429, 'Se han enviado demasiados correos seguidos. Espera un rato y vuelve a intentarlo.');
    mails.set(key, [...list, now]);
  }
  /** Envía y devuelve si salió (un fallo del correo no estropea lo que se estaba haciendo: se puede reenviar). */
  async function sendMail(to, message) {
    if (!mailer) return false;
    try {
      await mailer.send({ to, ...message });
      return true;
    } catch (err) {
      log(`correo a ${maskEmail(to)}: ${err.message}`);
      return false;
    }
  }
  const emailCodeHash = (userId, code) => sha256(`${userId}:${String(code || '').replace(/\D/g, '')}`);
  /** Código de 6 cifras para confirmar `email`; no se aplica a la cuenta hasta que lo escriba. */
  async function sendVerifyCode(userId, email) {
    mailQuota(`codigo:${email}`, 6);
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    q.setEmailCode.run(userId, email, emailCodeHash(userId, code), Date.now() + CODE_MINUTES * 60000);
    return sendMail(email, codeMail({ code, reason: 'verify', minutes: CODE_MINUTES }));
  }
  const rolesMap = (userId) => new Map(q.rolesOf.all(userId).map((r) => [r.project_id, r.role]));
  const projectsList = (userId) => q.rolesOf.all(userId).map((r) => ({ id: r.project_id, role: r.role, ...(r.owner ? { owner: true } : {}) }));

  function newSession(user, req) {
    const token = crypto.randomBytes(32).toString('hex');
    const agent = String(req.headers['user-agent'] || '').slice(0, 300);
    q.insertSession.run(sha256(token), user.id, Date.now(), Date.now(), agent);
    return { token, user: publicUser({ ...user, created_at: user.created_at ?? Date.now() }), projects: projectsList(user.id) };
  }

  /** Nombre del proyecto (del documento sincronizado), para mostrar en las invitaciones. */
  function projectName(projectId) {
    const d = q.doc.get('projects', projectId);
    try {
      return (!d || d.deleted ? null : JSON.parse(d.data).name) || 'Proyecto';
    } catch {
      return 'Proyecto';
    }
  }

  /** Borra un proyecto entero del servidor (datos, accesos, invitaciones y archivos). */
  function wipeProject(projectId, userId) {
    q.deleteProjectDocs.run(projectId);
    q.deleteProjectMemberships.run(projectId);
    q.deleteProjectInvitations.run(projectId);
    q.upsertDoc.run('projects', projectId, projectId, null, Date.now(), 1, store.nextSeq(), userId);
    removeProjectFiles(projectId);
  }

  // ---------- Invitaciones (nº 251) ----------
  // Una invitación es de UN proyecto, para UN email y con UN rol, los tres fijados por el administrador. Aceptarla no lleva ningún dato
  // de quien acepta: el rol sale siempre de aquí.
  const inviteAlive = (inv) => inv && inv.expires_at > Date.now() && q.adminCount.get(inv.project_id).n > 0;
  function validInvite(token) {
    const inv = /^[A-Za-z0-9_-]{16,80}$/.test(token) ? q.invitationByToken.get(token) : null;
    if (!inviteAlive(inv)) throw new HttpError(404, 'La invitación no existe, se canceló o ha caducado. Pide que te envíen otra.');
    return inv;
  }
  function checkInvitee(inv, email) {
    if (inv.email !== email) throw new HttpError(403, `Esta invitación es para ${maskEmail(inv.email)}. Entra con la cuenta de ese correo.`);
  }
  /** Pone a quien se une en el Equipo del proyecto, para poder asignarle tareas enseguida (nº 252). Si ya había una ficha con su email, vale esa. */
  function addToTeam(projectId, userId) {
    const u = q.userById.get(userId);
    if (q.memberByEmail.get(projectId, u.email)) return;
    const now = Date.now();
    const data = { id: crypto.randomUUID(), projectId, name: u.name, role: '', company: '', email: u.email, phone: '',
      color: TEAM_COLORS[q.memberDocs.get(projectId).n % TEAM_COLORS.length], createdAt: now, selfOf: userId, _rev: now };
    q.upsertDoc.run('members', data.id, projectId, JSON.stringify(data), now, 0, store.nextSeq(), userId);
  }
  /** Da acceso con una invitación. A quien ya está en el proyecto no le cambia el rol. */
  function acceptInvite(inv, userId) {
    if (!q.role.get(inv.project_id, userId)) q.setMembership.run(inv.project_id, userId, inv.role, Date.now());
    addToTeam(inv.project_id, userId);
    q.deleteInvitation.run(inv.project_id, inv.email);
    return { id: inv.project_id, role: q.role.get(inv.project_id, userId).role };
  }
  const inviteInfo = (inv) => ({
    projectName: projectName(inv.project_id), role: inv.role, expiresAt: inv.expires_at, invitedBy: q.userById.get(inv.invited_by)?.name || '',
  });

  function newRecoveryCodes(userId) {
    const codes = Array.from({ length: 8 }, () => makeCode(2));
    store.transaction(() => {
      q.deleteRecoveryOf.run(userId); // los anteriores dejan de valer
      for (const c of codes) q.insertRecovery.run(userId, hashCode(c), Date.now());
    });
    return codes;
  }

  /** Datos personales de una cuenta: los suyos, no los de los demás ni el contenido de los proyectos (eso va en la copia de seguridad). */
  function myData(user) {
    const day = (t) => (t ? new Date(t).toISOString() : null);
    const projects = q.rolesOf.all(user.id);
    const docs = (query, id, key) => query.all(id, key).map((r) => JSON.parse(r.data));
    return {
      generado: day(Date.now()),
      cuenta: { id: user.id, nombre: user.name, email: user.email, creada: day(user.created_at), emailConfirmado: day(user.verified_at), dosPasos: !!user.totp_on },
      preferencias: readPrefs(user.id),
      sesiones: q.sessionsOf.all(user.id).map((s) => ({ dispositivo: describeAgent(s.agent || ''), abierta: day(s.created_at), ultimoUso: day(s.last_seen) })),
      proyectos: projects.map((r) => ({ id: r.project_id, nombre: projectName(r.project_id), rol: r.role, propietario: !!r.owner,
        ficha: docs(q.myCards, r.project_id, user.email).map(({ name, role, company, phone, email }) => ({ nombre: name, cargo: role, empresa: company, telefono: phone, email })),
        tareasCreadas: docs(q.myTasks, r.project_id, user.id).map((d) => ({ numero: d.number, titulo: d.title, creada: day(d.createdAt) })) })),
      invitaciones: q.invitationsForEmail.all(user.email, 0).filter(() => user.verified_at).map((i) => ({ proyecto: projectName(i.project_id), rol: i.role, caduca: day(i.expires_at) })),
      copiasEnLaNube: q.backupsOf.all(user.id).map((b) => ({ fecha: day(b.created_at), dispositivo: b.device, proyectos: b.projects, archivos: b.files })),
      actividad: q.auditOf.all(user.id, 5000).map((a) => ({ fecha: day(a.at), hecho: a.event, detalle: a.detail, ip: a.ip, dispositivo: a.device })),
    };
  }

  /** Proyectos que impiden borrar la cuenta: es su único administrador y hay más personas. */
  function blockingProjects(userId) {
    return q.membershipsOf.all(userId)
      .filter((m) => m.role === 'admin' && q.adminCount.get(m.project_id).n <= 1 && q.memberCount.get(m.project_id).n > 1)
      .map((m) => projectName(m.project_id));
  }

  function requireRole(userId, projectId, roles) {
    const r = q.role.get(projectId, userId);
    if (!r) throw new HttpError(404, 'Proyecto no encontrado');
    if (!roles.includes(r.role)) throw new HttpError(403, 'No tienes permiso para esta acción');
    return r.role;
  }

  const canWrite = (role, store) =>
    role === 'admin' || (role === 'miembro' && store !== 'projects');

  // ---------- Archivos ----------
  /**
   * Guarda la subida directamente en disco (sin cargarla en memoria) y la mueve a su sitio al terminar.
   * Con `pipeline` (nº 209): si el teléfono pierde la señal a media subida, la petición se cancela, se cierra el archivo y se
   * borra el trozo; antes la promesa se quedaba esperando para siempre con el archivo abierto y el «.part» en disco.
   */
  async function saveUpload(req, dest, max = MAX_FILE) {
    await checkDisk(Number(req.headers['content-length']) || 0);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.${crypto.randomBytes(6).toString('hex')}.part`;
    let size = 0;
    const limit = new Transform({
      transform(chunk, _enc, cb) {
        size += chunk.length;
        if (size > max) cb(new HttpError(413, `El archivo supera el tamaño máximo (${Math.round(max / 1024 ** 3)} GB)`));
        else cb(null, chunk);
      },
    });
    try {
      await pipeline(req, limit, fs.createWriteStream(tmp));
      fs.renameSync(tmp, dest);
      return size;
    } catch (err) {
      fs.rmSync(tmp, { force: true });
      if (err.status) {
        req.resume(); // se descarta el resto para poder contestar con el error
        throw err;
      }
      throw new HttpError(400, 'La subida se interrumpió');
    }
  }
  const FULL = 'El servidor se ha quedado sin espacio. Avisa a quien lo gestiona: tus archivos siguen en este dispositivo y se enviarán después.';
  let disk = { at: 0, free: Infinity };
  /** Deja siempre `minFree` libre en el disco. 507: la app conserva el archivo y lo reintenta más tarde. */
  async function checkDisk(incoming) {
    if (!minFree) return;
    if (Date.now() - disk.at > 5000) {
      const s = await fs.promises.statfs(dataDir);
      disk = { at: Date.now(), free: s.bavail * s.bsize };
    }
    if (disk.free - incoming < minFree) {
      log(`disco casi lleno: quedan ${(disk.free / 1024 ** 3).toFixed(1)} GB libres`);
      throw new HttpError(507, FULL);
    }
  }
  const sizeOf = (file) => fs.promises.stat(file).then((s) => s.size, () => 0);
  /** Sitio que le queda a un proyecto para guardar `id` (lo que ocupa ahora ese archivo no cuenta: se sustituye). */
  async function projectRoom(projectId, id) {
    if (!projectQuota) return Infinity;
    const dir = path.join(dataDir, 'files', projectId);
    const names = await fs.promises.readdir(dir).catch(() => []);
    let used = 0;
    for (const n of names) if (n !== id) used += await sizeOf(path.join(dir, n));
    return projectQuota - used;
  }
  /** Envía un archivo del disco; si falla al leerlo, cierra la respuesta sin tumbar el servidor (antes: error sin controlar). */
  function sendFile(res, file, headers) {
    res.writeHead(200, headers);
    pipeline(fs.createReadStream(file), res).catch((err) => {
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') log(`error al enviar ${path.basename(file)}: ${err.message}`);
    });
  }

  const filePath = (projectId, id) => path.join(dataDir, 'files', projectId, id);
  const partsBusy = new Set(); // subidas por bloques escribiéndose ahora
  /** Borra lo que quedó a medias de subidas que no siguieron en una semana. */
  async function pruneParts() {
    const root = path.join(dataDir, 'files');
    for (const dir of await fs.promises.readdir(root).catch(() => [])) {
      for (const n of await fs.promises.readdir(path.join(root, dir)).catch(() => [])) {
        if (!n.endsWith('.resume')) continue;
        const file = path.join(root, dir, n);
        const st = await fs.promises.stat(file).catch(() => null);
        if (st && !partsBusy.has(file) && st.mtimeMs < Date.now() - 7 * 86400000) await fs.promises.rm(file, { force: true });
      }
    }
  }

  // ---------- Copias de seguridad en la nube (nº 209) ----------
  // Cada usuario tiene sus copias (las últimas BACKUPS_KEPT). Los datos (datos.json, lo mismo que la copia .zip y la de Drive)
  // van comprimidos en la base de datos; los archivos (planos, fotos…) en disco, uno por id, compartidos entre sus copias:
  // cada copia nueva solo sube los archivos que el servidor aún no tiene.
  const blobPath = (userId, fileId) => path.join(dataDir, 'backups', userId, fileId);
  let backupBusy = 0; // copias guardándose ahora (se limita para no llenar la memoria si llegan muchas a la vez)
  const MAX_BACKUP_BUSY = 4;
  /** Borra las copias que sobran (las más antiguas) y los archivos que ya no usa ninguna. */
  function pruneBackups(userId, grace = BLOB_GRACE) {
    // Se quedan las BACKUPS_KEPT más recientes y la última de cada día de los últimos BACKUP_DAYS días (la copia automática
    // puede hacerse varias veces al día: así hay historial reciente y también de semanas atrás)
    const list = q.backupsOf.all(userId);
    const days = new Set();
    const since = Date.now() - BACKUP_DAYS * 86400000;
    const drop = list.filter((b, i) => {
      const day = Math.floor(b.created_at / 86400000);
      const firstOfDay = !days.has(day);
      days.add(day);
      return !(i < BACKUPS_KEPT || (firstOfDay && b.created_at >= since));
    });
    store.transaction(() => {
      for (const b of drop) {
        q.deleteRefs.run(b.id);
        q.deleteBackup.run(b.id, userId);
      }
    });
    for (const { file_id: fileId } of q.orphanBlobs.all(userId, Date.now() - grace)) {
      fs.rmSync(blobPath(userId, fileId), { force: true });
      q.deleteBlob.run(userId, fileId);
    }
  }
  function removeUserBackups(userId) {
    q.deleteRefsOf.run(userId);
    q.deleteBackupsOf.run(userId);
    q.deleteBlobsOf.run(userId);
    fs.rmSync(path.join(dataDir, 'backups', userId), { recursive: true, force: true });
  }
  const backupInfo = (b) => ({ id: b.id, createdAt: b.created_at, device: b.device || '', projects: b.projects, files: b.files, filesBytes: b.files_bytes, dataBytes: b.data_bytes, changes: b.changes ?? null });
  const gunzip = promisify(zlib.gunzip);

  async function backupRoutes(req, res, parts, user) {
    const method = req.method;
    // GET /backups → lista de copias y espacio usado
    if (parts.length === 1 && method === 'GET') {
      return send(res, 200, { backups: q.backupsOf.all(user.id).map(backupInfo), used: q.blobBytes.get(user.id).n, quota: backupQuota, kept: BACKUPS_KEPT, days: BACKUP_DAYS });
    }
    // POST /backups/check { files: [{ id, size }] } → cuáles hay que subir
    if (parts[1] === 'check' && parts.length === 2 && method === 'POST') {
      const body = await readJSON(req, MAX_JSON);
      const files = Array.isArray(body.files) ? body.files.slice(0, 200000) : [];
      const missing = files.filter((f) => ID_RE.test(f?.id || '') && q.blob.get(user.id, f.id)?.size !== Number(f.size)).map((f) => f.id);
      return send(res, 200, { missing });
    }
    // PUT/GET /backups/files/:id → contenido de un archivo
    if (parts[1] === 'files' && parts.length === 3 && ID_RE.test(parts[2])) {
      const fileId = parts[2];
      if (method === 'PUT') {
        const used = q.blobBytes.get(user.id).n - (q.blob.get(user.id, fileId)?.size || 0);
        const room = backupQuota - used;
        if (Number(req.headers['content-length'] || 0) > room || room <= 0) {
          req.resume();
          throw new HttpError(507, `No queda espacio para tus copias en el servidor (máximo ${fmtGB(backupQuota)}).`);
        }
        const size = await saveUpload(req, blobPath(user.id, fileId), Math.min(MAX_FILE, room));
        q.upsertBlob.run(user.id, fileId, size, Date.now());
        return send(res, 200, { ok: true, size });
      }
      if (method === 'GET') {
        const fp = blobPath(user.id, fileId);
        if (!q.blob.get(user.id, fileId) || !fs.existsSync(fp)) throw new HttpError(404, 'Ese archivo no está en tus copias');
        return sendFile(res, fp, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store' });
      }
    }
    // POST /backups → guarda una copia nueva. Cuerpo: datos.json completo (format «obraplan-drive») o solo los cambios desde
    // una copia anterior (format «obraplan-delta», nº 210): el servidor los aplica sobre esa copia y guarda el resultado completo,
    // así cada copia se puede restaurar sola y borrar las antiguas no rompe nada.
    if (parts.length === 1 && method === 'POST') {
      if (backupBusy >= MAX_BACKUP_BUSY) throw new HttpError(503, 'El servidor está guardando muchas copias ahora mismo. Se reintentará en un momento.');
      backupBusy++;
      try {
        let buf = await readBody(req, MAX_BACKUP_JSON);
        let snap;
        try {
          snap = JSON.parse(buf.toString('utf8'));
        } catch {
          throw new HttpError(400, 'Los datos de la copia no son válidos');
        }
        let changes = null;
        if (snap?.format === 'obraplan-delta') {
          const prev = typeof snap.base === 'string' && ID_RE.test(snap.base) ? q.backup.get(snap.base, user.id) : null;
          if (!prev) return send(res, 409, { error: 'La copia anterior ya no está en el servidor', needFull: true });
          let baseSnap;
          try {
            baseSnap = JSON.parse((await gunzip(prev.data)).toString('utf8'));
          } catch {
            return send(res, 409, { error: 'La copia anterior no se pudo leer', needFull: true });
          }
          changes = deltaCount(snap);
          snap = applyDelta(baseSnap, snap);
          buf = Buffer.from(JSON.stringify(snap));
          if (buf.length > MAX_BACKUP_JSON) throw new HttpError(413, 'La copia es demasiado grande');
        }
        if (snap?.format !== 'obraplan-drive' || !snap.stores || typeof snap.stores !== 'object') throw new HttpError(400, 'Los datos de la copia no son válidos');
        const metas = (Array.isArray(snap.stores.files) ? snap.stores.files : []).filter((f) => f?.hasBlob && ID_RE.test(f.id || ''));
        // Todos los archivos de la copia tienen que estar ya en el servidor (si no, la copia no se podría restaurar entera)
        const missing = metas.filter((f) => !q.blob.get(user.id, f.id)).map((f) => f.id);
        if (missing.length) return send(res, 409, { error: 'Faltan archivos por subir', missing });
        const gz = await promisify(zlib.gzip)(buf, { level: 6 });
        const id = crypto.randomUUID();
        const now = Date.now();
        const filesBytes = metas.reduce((a, f) => a + (q.blob.get(user.id, f.id)?.size || 0), 0);
        const projects = Array.isArray(snap.stores.projects) ? snap.stores.projects.length : 0;
        store.transaction(() => {
          q.insertBackup.run(id, user.id, now, describeAgent(String(req.headers['user-agent'] || '')), projects, metas.length, filesBytes, buf.length, gz, changes);
          for (const f of metas) q.insertRef.run(id, user.id, f.id);
        });
        pruneBackups(user.id);
        log(`copia en la nube: ${maskEmail(user.email)} · ${projects} proyecto(s), ${metas.length} archivo(s)${changes == null ? '' : ` · ${changes} cambio(s)`}`);
        return send(res, 201, { backup: backupInfo(q.backup.get(id, user.id)) });
      } finally {
        backupBusy--;
      }
    }
    if (parts.length === 2 && ID_RE.test(parts[1])) {
      const b = q.backup.get(parts[1], user.id);
      if (!b) throw new HttpError(404, 'Esa copia no existe');
      // GET /backups/:id → datos.json (comprimido; el navegador lo descomprime solo)
      if (method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store', 'Content-Length': b.data.length });
        return res.end(Buffer.from(b.data));
      }
      if (method === 'DELETE') {
        store.transaction(() => {
          q.deleteRefs.run(b.id);
          q.deleteBackup.run(b.id, user.id);
        });
        pruneBackups(user.id, 0);
        return send(res, 200, { ok: true });
      }
    }
    throw new HttpError(404, 'Ruta no encontrada');
  }
  function removeProjectFiles(projectId) {
    fs.rmSync(path.join(dataDir, 'files', projectId), { recursive: true, force: true });
  }

  // ---------- Sincronización ----------
  function handleSync(user, body) {
    const changes = Array.isArray(body.changes) ? body.changes : [];
    const cursors = body.cursors && typeof body.cursors === 'object' ? body.cursors : {};
    const roles = rolesMap(user.id);
    const rejected = [];
    const echo = new Set(); // documentos cuyo estado del servidor hay que devolver
    const now = Date.now();

    store.transaction(() => {
      for (const ch of changes) {
        if (!ch || !SYNCED_STORES.includes(ch.store) || !ID_RE.test(ch.id || '')) continue;
        const projectId = ch.store === 'projects' ? ch.id : ch.projectId;
        if (!ID_RE.test(projectId || '')) continue;
        const key = `${ch.store}:${ch.id}`;
        let role = roles.get(projectId);

        if (!role) {
          // Un proyecto nuevo lo crea quien lo sube, que pasa a ser administrador.
          // Uno que se eliminó solo puede recuperarlo, desde una copia, quien lo eliminó (el propietario, nº 255).
          const wiped = ch.restore === true && ch.store === 'projects' ? q.doc.get('projects', projectId) : null;
          const recovers = !!wiped?.deleted && wiped.updated_by === user.id && !q.projectMembers.all(projectId).length;
          const isNewProject = ch.store === 'projects' && ch.op === 'put' && (recovers || !q.projectKnown.get(projectId, projectId));
          if (!isNewProject) {
            rejected.push({ store: ch.store, id: ch.id, reason: 'sin acceso' });
            continue;
          }
          q.setMembership.run(projectId, user.id, 'admin', now);
          q.claimOwner.run(projectId);
          roles.set(projectId, 'admin');
          role = 'admin';
        }
        if (!canWrite(role, ch.store)) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'sin permiso' });
          echo.add(key);
          continue;
        }

        if (ch.op === 'del' && ch.store === 'projects' && !q.role.get(projectId, user.id)?.owner) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'solo el propietario puede eliminar el proyecto' });
          cursors[projectId] = 0; // ese dispositivo ya lo quitó: se le vuelve a enviar entero
          continue;
        }

        let existing = q.doc.get(ch.store, ch.id);
        if (existing && existing.project_id !== projectId) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'conflicto de identificador' });
          continue;
        }

        // Documentos de Especificaciones (nº 289): los sube quien edita; solo los cambia o elimina quien los subió o un administrador
        if (ch.store === 'specs' && role !== 'admin' && existing && !existing.deleted && taskOwnedByOther(JSON.parse(existing.data), user.id)) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'solo quien subió el documento o un administrador puede cambiarlo' });
          echo.add(key);
          continue;
        }
        if (ch.op === 'del' && ch.store === 'rfis' && role !== 'admin' && existing && !existing.deleted && taskOwnedByOther(JSON.parse(existing.data), user.id)) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'solo quien creó el RFI o un administrador puede eliminarlo' });
          echo.add(key);
          continue;
        }
        // Una tarea de otra persona no se borra; el administrador sí puede vaciar la papelera (ahí solo la pudo poner su autor, nº 291)
        if (ch.op === 'del' && ch.store === 'tasks' && existing && !existing.deleted && !(role === 'admin' && JSON.parse(existing.data).trashedAt) && taskOwnedByOther(JSON.parse(existing.data), user.id)) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'solo quien creó la tarea puede eliminarla' });
          echo.add(key);
          continue;
        }
        if (ch.op === 'del') {
          if (ch.store === 'projects') {
            wipeProject(projectId, user.id);
            roles.delete(projectId);
          } else if (existing && !existing.deleted) {
            q.upsertDoc.run(ch.store, ch.id, projectId, null, now, 1, store.nextSeq(), user.id);
            if (ch.store === 'files') fs.rmSync(filePath(projectId, ch.id), { force: true });
          }
          continue;
        }

        // op === 'put'
        if (!ch.data || typeof ch.data !== 'object') continue;
        let data = { ...ch.data, id: ch.id };
        if (ch.store !== 'projects') data.projectId = projectId;
        delete data.blob;
        let rev = Number.isSafeInteger(ch.rev) ? ch.rev : now;

        if (existing && existing.deleted) {
          if (ch.restore !== true) {
            echo.add(key); // no se resucitan documentos borrados…
            continue;
          }
          rev = Math.max(rev, existing.rev + 1); // …salvo los que se recuperan de una copia de seguridad (nº 255)
          existing = undefined;
        }
        if (existing) {
          const current = JSON.parse(existing.data);
          if (ch.store === 'tasks' && taskOwnedByOther(current, user.id)) {
            // Tarea de otra persona: solo se aceptan sus comentarios (el resto se queda como estaba). El administrador
            // del proyecto y el responsable de la tarea pueden además cambiar su estado (nº 82).
            // Verificar una tarea (nº 131) es solo de quien la creó o del administrador: el responsable no puede ponerla «Verificada».
            const isAdminRole = role === 'admin';
            const canStatus = isAdminRole || isAssignee(q, current, user);
            const allowed = (a) => /^Comentario/.test(a.text || '') || (canStatus && /^Estado:/.test(a.text || ''));
            const statusChange = canStatus && data.status && data.status !== current.status && (isAdminRole || data.status !== 'verified');
            data = mergeTask(current, { comments: data.comments, activity: rows(data.activity).filter(allowed) });
            if (statusChange) {
              const v = ch.data;
              Object.assign(data, {
                status: v.status, completedAt: v.completedAt ?? null, updatedAt: v.updatedAt || now,
                completedBy: v.completedBy ?? null, verifiedBy: v.verifiedBy ?? null, verifiedAt: v.verifiedAt ?? null,
                reopenStatus: v.reopenStatus ?? current.reopenStatus ?? null,
                rejections: isAdminRole && Array.isArray(v.rejections) ? v.rejections.slice(-50) : current.rejections || [],
              });
            }
            rev = existing.rev;
            echo.add(key);
          } else if (ch.store === 'tasks') {
            data.createdById = current.createdById && current.createdById !== 'local' ? current.createdById : data.createdById;
            if (rev >= existing.rev) data = mergeTask(data, current);
            else {
              data = mergeTask(current, data);
              rev = existing.rev;
            }
            echo.add(key);
          } else if (ch.store === 'rfis') {
            if (role !== 'admin' && taskOwnedByOther(current, user.id)) {
              data = answerOnly(current, data);
              rev = existing.rev;
            } else {
              data.createdById = current.createdById && current.createdById !== 'local' ? current.createdById : data.createdById;
              if (rev >= existing.rev) data = mergeRfi(data, current);
              else {
                data = mergeRfi(current, data);
                rev = existing.rev;
              }
            }
            echo.add(key);
          } else if (ch.store === 'markups' && data.type === 'run' && current.type === 'run' && existing.seq > (Number(cursors[projectId]) || 0)) {
            const own = existing.updated_by === user.id ? user.name : '';
            if (rev >= existing.rev) data = mergeRun(data, current, own);
            else {
              data = mergeRun(current, data, own);
              rev = existing.rev;
            }
            echo.add(key);
          } else if (ch.store === 'specs' && rev >= existing.rev) {
            data.createdById = current.createdById; // la autoría no cambia
          } else if (rev < existing.rev) {
            echo.add(key); // la versión del servidor es más reciente
            continue;
          }
          // El número lo fija el servidor: si se cortó la respuesta con el nuevo, el reintento traía el antiguo y quedaba repetido (nº 255)
          if (NUMBERED.has(ch.store) && Number.isInteger(current.number) && data.number !== current.number) {
            data.number = current.number;
            echo.add(key);
          }
        } else if (ch.store === 'specs') {
          data.createdById = user.id;
        } else if (NUMBERED.has(ch.store)) {
          if (ch.store !== 'forms') data.createdById = user.id; // la autoría la pone el servidor
          // Evita números duplicados cuando varias personas crean tareas, partes o RFI sin conexión.
          if (!Number.isInteger(data.number) || q.numberTaken.get(ch.store, projectId, ch.id, data.number)) {
            data.number = q.maxNumber.get(ch.store, projectId).n + 1;
            echo.add(key);
          }
        }
        q.upsertDoc.run(ch.store, ch.id, projectId, JSON.stringify(data), rev, 0, store.nextSeq(), user.id);
      }
    });

    // Cambios a devolver: lo posterior al cursor de cada proyecto del usuario, como mucho SYNC_PAGE documentos por respuesta
    // (nº 209). Antes un dispositivo nuevo recibía todo de golpe: con proyectos grandes, cientos de MB en memoria del servidor.
    // Si no cabe todo, ese proyecto avanza su cursor hasta lo enviado y la respuesta lleva `more: true` (el cliente repite).
    const out = [];
    const seen = new Set();
    const pushDoc = (d) => {
      const k = `${d.store}:${d.id}`;
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ store: d.store, id: d.id, projectId: d.project_id, rev: d.rev, deleted: !!d.deleted, data: d.deleted ? null : JSON.parse(d.data) });
    };
    const seqNow = store.currentSeq();
    const newCursors = {};
    let more = false;
    for (const [projectId] of roles) {
      const since = Number(cursors[projectId]) || 0;
      const room = SYNC_PAGE - out.length;
      if (room <= 0) {
        newCursors[projectId] = since;
        more = true;
        continue;
      }
      const rows = q.changesPage.all(projectId, since, room + 1);
      const page = rows.slice(0, room);
      for (const d of page) pushDoc(d);
      if (rows.length > room) {
        newCursors[projectId] = page[page.length - 1].seq;
        more = true;
      } else newCursors[projectId] = seqNow;
    }
    for (const k of echo) {
      const [s, id] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)];
      const d = q.doc.get(s, id);
      if (d && roles.has(d.project_id)) pushDoc(d);
      else if (!d) out.push({ store: s, id, deleted: true, data: null });
    }
    for (const r of rejected) {
      if (!seen.has(`${r.store}:${r.id}`) && !q.doc.get(r.store, r.id)) out.push({ store: r.store, id: r.id, deleted: true, data: null });
    }

    const removed = Object.keys(cursors).filter((p) => !roles.has(p));
    return { changes: out, cursors: newCursors, rejected, removed, projects: projectsList(user.id), ...(more ? { more: true } : {}) };
  }

  // ---------- Rutas de la API ----------
  async function api(req, res, url) {
    const method = req.method;
    const p = url.pathname.replace(/^\/api/, '');
    const parts = p.split('/').filter(Boolean);

    if (method === 'GET' && p === '/health') {
      store.db.prepare('SELECT 1').get(); // si la base de datos no responde, contesta 500 (lo ve el vigilante del alojamiento)
      return send(res, 200, { ok: true, app: 'obraplan', version: 4, backups: true, mail: !!mailer });
    }

    if (method === 'POST' && p === '/register') {
      throttle(req);
      const body = await readJSON(req);
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim().slice(0, 80);
      const password = String(body.password || '');
      if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Introduce un email válido');
      if (!name) throw new HttpError(400, 'Introduce tu nombre');
      checkNewPassword(password, [email, name]);
      // Una cuenta sin confirmar no bloquea a la dueña del correo: registrarse otra vez la sustituye (nunca llegó a tener nada dentro)
      const taken = () => {
        const u = q.userByEmail.get(email);
        return u && !(needsVerify(u) && !q.memberCountOf.get(u.id).n) ? u : null;
      };
      const used = 'Ya existe una cuenta con ese email. Inicia sesión o recupera la contraseña.';
      if (taken()) throw new HttpError(409, used);
      const inv = body.invite ? validInvite(String(body.invite)) : null;
      if (inv) checkInvitee(inv, email);
      // Servidor en pruebas (nº 269, CUENTAS): solo entran los correos de la lista y las personas invitadas a un proyecto
      if (allowed && !inv && !allowed.has(email) && !q.invitationsForEmail.all(email, Date.now()).length) {
        throw new HttpError(403, 'Por ahora las cuentas nuevas son solo por invitación. Pide a quien lleva la obra que te invite con este correo.');
      }
      const user = { id: crypto.randomUUID(), email, name, created_at: Date.now() };
      const pass = await hashPassword(password, gate);
      if (taken()) throw new HttpError(409, used);
      store.transaction(() => {
        const old = q.userByEmail.get(email);
        if (old) {
          q.deleteEmailCode.run(old.id);
          q.deleteSessionsOf.run(old.id);
          q.deleteRecoveryOf.run(old.id);
          q.deleteResetCodesOf.run(old.id);
          q.deleteUser.run(old.id);
        }
        q.insertUser.run(user.id, email, name, pass, user.created_at);
        // Con correo, el acceso se da al confirmar el email; sin correo, tener el enlace personal es la prueba. Registrarse con el
        // email de alguien invitado, sin el enlace, ya no da acceso a nada (nº 251).
        if (inv && !needsVerify(user)) acceptInvite(validInvite(inv.token), user.id);
      });
      log(`registro: ${maskEmail(email)}`);
      audit('registro', user.id, req);
      if (needsVerify(user)) await sendVerifyCode(user.id, email).catch(() => {}); // si falla, puede pedir otro
      return send(res, 201, newSession(user, req));
    }

    if (method === 'POST' && p === '/login') {
      throttle(req);
      const body = await readJSON(req);
      const email = String(body.email || '').trim().toLowerCase();
      const user = q.userByEmail.get(email);
      if (!(await guardedVerify(email, body.password, user?.pass, req))) throw new HttpError(401, 'Email o contraseña incorrectos');
      if (!user.pass.startsWith(HASH_PREFIX)) q.updateUserPass.run(await hashPassword(String(body.password), gate), user.id); // coste antiguo
      if (user.totp_on) {
        if (!body.code) attempts.get(clientIp(req))?.pop(); // la contraseña era buena: no es un intento fallido
        if (!body.code) throw new HttpError(401, 'Escribe el código de 6 cifras de tu aplicación de códigos.', { need: 'code' });
        secondFactor(user, body.code, req);
      }
      const device = describeAgent(req.headers['user-agent']);
      if (!q.knownDevice.get(user.id, device)) notify(user, 'Nuevo acceso a tu cuenta', `Se ha iniciado sesión desde un dispositivo nuevo: ${device}.`);
      audit('entrar', user.id, req);
      // Un inicio de sesión correcto no gasta intentos de su IP (nº 217): 40 personas de una obra tras la misma wifi que
      // entran por la mañana no deben bloquear a la 31.ª. Los intentos fallidos sí cuentan.
      attempts.get(clientIp(req))?.pop();
      return send(res, 200, newSession(user, req));
    }

    // Recuperar la contraseña con un código de recuperación (de la cuenta) o de restablecimiento (del administrador del servidor).
    if (method === 'POST' && p === '/recover') {
      throttle(req);
      const body = await readJSON(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      checkLocked(email);
      const user = q.userByEmail.get(email);
      const hash = hashCode(body.code);
      const reset = q.resetCode.get(hash);
      const viaReset = user && reset && reset.user_id === user.id && reset.expires_at > Date.now();
      const viaRecovery = user && !viaReset && q.recoveryCode.get(user.id, hash);
      if (!viaReset && !viaRecovery) {
        failed(email);
        log(`seguridad: código de recuperación incorrecto (${maskEmail(email)}) desde ${clientIp(req)}`);
        audit('código para cambiar la contraseña incorrecto', user?.id, req, user ? '' : maskEmail(email));
        throw new HttpError(401, 'El email o el código no son correctos (o el código ya se usó o ha caducado)');
      }
      checkNewPassword(password, [email, user.name]);
      if (user.totp_on && !body.second) throw new HttpError(401, 'Escribe también el código de 6 cifras de tu aplicación de códigos.', { need: 'code' });
      const pass = await hashPassword(password, gate);
      if (user.totp_on) secondFactor(user, body.second, req, viaRecovery ? hash : '');
      store.transaction(() => {
        if (viaReset) q.deleteResetCode.run(hash);
        else q.deleteRecovery.run(user.id, hash);
        q.updateUserPass.run(pass, user.id);
        q.deleteSessionsOf.run(user.id); // se cierran todas las sesiones abiertas
      });
      failures.delete(email);
      log(`contraseña recuperada: ${maskEmail(email)}`);
      audit('contraseña recuperada', user.id, req);
      notify(user, 'Se cambió tu contraseña', 'La contraseña de tu cuenta se cambió con un código de recuperación.');
      return send(res, 200, { ...newSession(user, req), recoveryCodesLeft: q.recoveryCount.get(user.id).n });
    }

    // Código para cambiar la contraseña, por correo. Responde lo mismo (y tarda lo mismo) exista o no la cuenta.
    if (method === 'POST' && p === '/recover/send') {
      throttle(req);
      const email = String((await readJSON(req)).email || '').trim().toLowerCase();
      if (!mailer) throw new HttpError(501, 'Este servidor no envía correos. Pide un código a quien lo gestiona.');
      if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Introduce un email válido');
      mailQuota(`clave:${email}`, 6);
      const target = q.userByEmail.get(email);
      if (target) {
        const code = makeCode(3);
        q.deleteResetCodesOf.run(target.id); // solo vale el último
        q.insertResetCode.run(hashCode(code), target.id, Date.now() + CODE_MINUTES * 60000);
        sendMail(email, codeMail({ code, reason: 'recover', minutes: CODE_MINUTES }));
      }
      return send(res, 200, { ok: true });
    }

    // Datos de una invitación para quien tiene el enlace (se muestran antes de iniciar sesión).
    if (method === 'GET' && parts[0] === 'invite' && parts.length === 2) {
      throttle(req);
      const inv = validInvite(parts[1]);
      return send(res, 200, { ...inviteInfo(inv), email: inv.email, account: !!q.userByEmail.get(inv.email) });
    }

    const { user, token } = authenticate(req);

    // Confirmar el email con el código recibido (cuenta nueva o cambio de email)
    if (p === '/me/verify' && method === 'POST') {
      const { code } = await readJSON(req);
      const row = q.emailCode.get(user.id);
      if (!row || row.expires_at < Date.now() || row.tries >= CODE_TRIES) throw new HttpError(410, 'El código ha caducado. Pide uno nuevo.');
      q.tryEmailCode.run(user.id);
      if (row.hash !== emailCodeHash(user.id, code)) throw new HttpError(400, 'El código no es correcto. Revisa el último correo que te enviamos.');
      const other = q.userByEmail.get(row.email);
      if (other && other.id !== user.id) throw new HttpError(409, 'Ya existe otra cuenta con ese email');
      const now = Date.now();
      store.transaction(() => {
        q.verifyUser.run(row.email, now, user.id);
        q.deleteEmailCode.run(user.id);
      });
      log(`email confirmado: ${maskEmail(row.email)}`);
      audit('email confirmado', user.id, req, maskEmail(row.email));
      if (row.email !== user.email) notify(user, 'Se cambió el correo de tu cuenta', `Ahora se entra con ${maskEmail(row.email)}. Este correo ya no sirve para entrar.`);
      return send(res, 200, { user: publicUser({ ...user, email: row.email, verified_at: now }), projects: projectsList(user.id) });
    }
    if (p === '/me/verify/send' && method === 'POST') {
      const email = q.emailCode.get(user.id)?.email || user.email;
      if (!mailer || (email === user.email && !needsVerify(user))) throw new HttpError(400, 'No hay ningún email por confirmar');
      if (!(await sendVerifyCode(user.id, email))) throw new HttpError(502, 'No se pudo enviar el correo. Inténtalo de nuevo en unos minutos.');
      return send(res, 200, { ok: true });
    }
    // Sin confirmar el email solo se puede confirmar, consultar la cuenta, salir o borrarla
    if (needsVerify(user) && !(p === '/me' && method !== 'PATCH') && p !== '/logout') {
      throw new HttpError(403, 'Confirma tu correo para continuar: abre PlanMark y escribe el código que te enviamos.');
    }

    // Invitaciones para mí: solo con el email confirmado (si no, cualquiera podría registrarse con el correo de otra persona y verlas)
    if (p === '/me/invitations' && method === 'GET') {
      const mine = user.verified_at ? q.invitationsForEmail.all(user.email, Date.now()).filter(inviteAlive) : [];
      return send(res, 200, { invitations: mine.map((inv) => ({ token: inv.token, ...inviteInfo(inv) })) });
    }
    if (method === 'POST' && parts[0] === 'invite' && parts.length === 3 && ['accept', 'decline'].includes(parts[2])) {
      const inv = validInvite(parts[1]);
      checkInvitee(inv, user.email);
      const name = projectName(inv.project_id);
      if (parts[2] === 'decline') {
        q.deleteInvitation.run(inv.project_id, inv.email);
        return send(res, 200, { ok: true });
      }
      const project = store.transaction(() => acceptInvite(inv, user.id));
      log(`acceso: ${user.id} acepta la invitación a ${project.id} como ${project.role}`);
      audit('invitación aceptada', user.id, req, `${project.id} · ${project.role}`);
      return send(res, 200, { project, projects: projectsList(user.id), projectName: name });
    }

    // ---------- Mi cuenta ----------
    if (p === '/me' && method === 'PATCH') {
      const body = await readJSON(req);
      const name = String(body.name || '').trim().slice(0, 80);
      if (!name) throw new HttpError(400, 'Introduce tu nombre');
      q.updateUserName.run(name, user.id);
      return send(res, 200, { user: publicUser({ ...user, name }) });
    }
    if (p === '/me/email' && method === 'POST') {
      const body = await readJSON(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!(await guardedVerify(`yo:${user.id}`, body.password, q.userPass.get(user.id).pass, req))) throw new HttpError(403, 'La contraseña no es correcta');
      if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Introduce un email válido');
      const other = q.userByEmail.get(email);
      if (other && other.id !== user.id) throw new HttpError(409, 'Ya existe otra cuenta con ese email');
      if (mailer && email !== user.email) {
        // Se cambia al confirmar el nuevo con un código: así un error al escribirlo no deja a nadie fuera de su cuenta
        if (!(await sendVerifyCode(user.id, email))) throw new HttpError(502, 'No se pudo enviar el correo de confirmación. Inténtalo de nuevo en unos minutos.');
        return send(res, 200, { user: publicUser(user), projects: projectsList(user.id), confirm: email });
      }
      if (email !== user.email) q.updateUserEmail.run(email, user.id);
      log(`cambio de email: ${maskEmail(user.email)} → ${maskEmail(email)}`);
      audit('email cambiado', user.id, req, maskEmail(email));
      return send(res, 200, { user: publicUser({ ...user, email }), projects: projectsList(user.id) });
    }
    if (p === '/me/password' && method === 'POST') {
      const body = await readJSON(req);
      if (!(await guardedVerify(`yo:${user.id}`, body.current, q.userPass.get(user.id).pass, req))) throw new HttpError(403, 'La contraseña actual no es correcta');
      const next = String(body.password || '');
      checkNewPassword(next, [user.email, user.name]);
      const pass = await hashPassword(next, gate);
      store.transaction(() => {
        q.updateUserPass.run(pass, user.id);
        q.deleteOtherSessions.run(user.id, token); // por seguridad, se cierran los demás dispositivos
        q.deleteResetCodesOf.run(user.id);
      });
      log(`contraseña cambiada: ${maskEmail(user.email)}`);
      audit('contraseña cambiada', user.id, req);
      notify(user, 'Se cambió tu contraseña', `La contraseña de tu cuenta se cambió desde ${describeAgent(req.headers['user-agent'])}.`);
      return send(res, 200, { ok: true });
    }
    // Verificación en dos pasos (nº 267): preparar (devuelve el secreto para la aplicación de códigos), activar con un código y quitar
    if (parts[0] === 'me' && parts[1] === 'two-step' && parts.length <= 3) {
      const body = await readJSON(req);
      const row = q.userTotp.get(user.id);
      if (method === 'POST' && parts[2] === 'setup') {
        if (!(await guardedVerify(`yo:${user.id}`, body.password, q.userPass.get(user.id).pass, req))) throw new HttpError(403, 'La contraseña no es correcta');
        if (row.totp_on) throw new HttpError(409, 'La verificación en dos pasos ya está activada');
        const secret = newSecret();
        q.setTotp.run(vault.seal(secret, user.id), null, null, user.id);
        return send(res, 200, { secret: toBase32(secret), uri: totpUri(secret, user.email) });
      }
      if (method === 'POST' && parts[2] === 'enable') {
        if (row.totp_on || !row.totp) throw new HttpError(409, 'Vuelve a empezar la activación');
        checkLocked(`2fa:${user.id}`);
        const step = checkTotp(vault.open(row.totp, user.id), String(body.code || '').replace(/\s/g, ''));
        if (!step) {
          failed(`2fa:${user.id}`);
          throw new HttpError(400, 'El código no es correcto. Comprueba que la hora del teléfono está en automático y escribe el código que ves ahora.');
        }
        // Sin códigos de recuperación, perder el teléfono sería perder la cuenta: se dan aquí si no tenía
        const codes = q.recoveryCount.get(user.id).n ? null : newRecoveryCodes(user.id);
        q.setTotp.run(row.totp, Date.now(), step, user.id);
        failures.delete(`2fa:${user.id}`);
        audit('dos pasos activada', user.id, req);
        notify(user, 'Verificación en dos pasos activada', 'Desde ahora se pide también un código al entrar.');
        return send(res, 200, { user: publicUser({ ...user, totp_on: 1 }), codes });
      }
      if (method === 'DELETE' && parts.length === 2) {
        if (!(await guardedVerify(`yo:${user.id}`, body.password, q.userPass.get(user.id).pass, req))) throw new HttpError(403, 'La contraseña no es correcta');
        if (row.totp_on) secondFactor(user, body.code, req);
        q.setTotp.run(null, null, null, user.id);
        audit('dos pasos desactivada', user.id, req);
        notify(user, 'Verificación en dos pasos desactivada', 'Ahora se entra solo con la contraseña.');
        return send(res, 200, { user: publicUser({ ...user, totp_on: null }) });
      }
    }
    // Todo lo que el servidor sabe de esta persona (nº 267): derecho de acceso de la Ley 29733
    if (p === '/me/export' && method === 'GET') {
      audit('descarga de sus datos', user.id, req);
      return send(res, 200, myData(user));
    }
    if (p === '/me/sessions' && method === 'GET') {
      const mine = sessionId(token);
      const list = q.sessionsOf.all(user.id)
        .filter((s) => Date.now() - s.last_seen <= SESSION_TTL)
        .map((s) => ({ id: sessionId(s.token), device: describeAgent(s.agent || ''), createdAt: s.created_at, lastSeen: s.last_seen, current: sessionId(s.token) === mine }));
      return send(res, 200, { sessions: list });
    }
    if (p === '/me/sessions/others' && method === 'DELETE') {
      q.deleteOtherSessions.run(user.id, token);
      return send(res, 200, { ok: true });
    }
    if (parts[0] === 'me' && parts[1] === 'sessions' && parts.length === 3 && method === 'DELETE') {
      const s = q.sessionsOf.all(user.id).find((x) => sessionId(x.token) === parts[2]);
      if (!s) throw new HttpError(404, 'Esa sesión ya no está abierta');
      q.deleteSession.run(s.token);
      return send(res, 200, { ok: true, current: s.token === token });
    }
    if (p === '/me/recovery-codes' && method === 'POST') {
      const body = await readJSON(req);
      if (!(await guardedVerify(`yo:${user.id}`, body.password, q.userPass.get(user.id).pass, req))) throw new HttpError(403, 'La contraseña no es correcta');
      audit('códigos de recuperación creados', user.id, req);
      return send(res, 200, { codes: newRecoveryCodes(user.id) });
    }
    if (p === '/me' && method === 'DELETE') {
      const body = await readJSON(req);
      if (!(await guardedVerify(`yo:${user.id}`, body.password, q.userPass.get(user.id).pass, req))) throw new HttpError(403, 'La contraseña no es correcta');
      const blocking = blockingProjects(user.id);
      if (blocking.length) {
        throw new HttpError(409, `Eres el único administrador de: ${blocking.join(', ')}. Nombra a otro administrador (Personas › Acceso) o elimina el proyecto antes de borrar tu cuenta.`);
      }
      store.transaction(() => {
        for (const m of q.membershipsOf.all(user.id)) {
          // Los proyectos en los que sólo estaba esta persona se eliminan; en los demás se retira su acceso.
          if (q.memberCount.get(m.project_id).n <= 1) wipeProject(m.project_id, user.id);
          else {
            q.deleteMembership.run(m.project_id, user.id);
            q.claimOwner.run(m.project_id); // si era suyo, pasa al administrador más antiguo
          }
        }
        q.deleteSessionsOf.run(user.id);
        q.deleteRecoveryOf.run(user.id);
        q.deleteResetCodesOf.run(user.id);
        q.deleteEmailCode.run(user.id);
        q.deleteAuditOf.run(user.id);
        q.deleteUser.run(user.id);
        audit('cuenta eliminada', null, null);
      });
      removeUserBackups(user.id); // sus copias en la nube también se borran
      log(`cuenta eliminada: ${maskEmail(user.email)}`);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/logout') {
      q.deleteSession.run(token);
      return send(res, 200, { ok: true });
    }
    if (method === 'GET' && p === '/me') {
      return send(res, 200, {
        user: publicUser(user),
        projects: projectsList(user.id),
        recoveryCodesLeft: q.recoveryCount.get(user.id).n,
        blockingProjects: blockingProjects(user.id),
        prefs: readPrefs(user.id),
      });
    }
    // Preferencias del usuario (tema, fotos, avisos...): se aplican en cualquier dispositivo donde inicie sesión
    if (p === '/me/prefs' && method === 'GET') return send(res, 200, { prefs: readPrefs(user.id) });
    if (p === '/me/prefs' && method === 'PUT') {
      const body = await readJSON(req);
      const json = JSON.stringify(body.prefs ?? null);
      if (!body.prefs || typeof body.prefs !== 'object' || Array.isArray(body.prefs)) throw new HttpError(400, 'Preferencias no válidas');
      if (json.length > 64 * 1024) throw new HttpError(413, 'Preferencias demasiado grandes');
      q.updateUserPrefs.run(json, user.id);
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && p === '/sync') return send(res, 200, handleSync(user, await readJSON(req, MAX_JSON)));

    if (parts[0] === 'backups') return backupRoutes(req, res, parts, user);

    // /files/:id/part: subida por bloques que se reanuda tras un corte (nº 281). Lo recibido se guarda en «<id>.<tamaño>.resume»:
    // el tamaño en el nombre evita mezclar dos contenidos distintos.
    if (parts[0] === 'files' && parts.length === 3 && ID_RE.test(parts[1]) && parts[2] === 'part' && (method === 'GET' || method === 'PATCH')) try {
      const id = parts[1];
      const projectId = String(req.headers['x-project-id'] || '');
      const total = Number(req.headers['x-upload-total']);
      if (!ID_RE.test(projectId)) throw new HttpError(400, 'Falta el proyecto');
      const role = rolesMap(user.id).get(projectId);
      if (!role) throw new HttpError(404, 'Proyecto no encontrado');
      if (!canWrite(role, 'files')) throw new HttpError(403, 'No tienes permiso para subir archivos');
      const existing = q.doc.get('files', id);
      if (existing && existing.project_id !== projectId) throw new HttpError(409, 'Conflicto de identificador');
      if (!Number.isSafeInteger(total) || total <= 0) throw new HttpError(400, 'Falta el tamaño del archivo');
      if (total > MAX_FILE) throw new HttpError(413, 'El archivo es demasiado grande');
      const dest = filePath(projectId, id);
      const partPath = `${dest}.${total}.resume`;
      if (method === 'GET') {
        // Ya estaba entero (se cortó solo la respuesta): no hay que repetirlo
        const complete = (await sizeOf(dest)) === total;
        return send(res, 200, { offset: complete ? total : await sizeOf(partPath), complete });
      }
      // Un bloque cada vez: si el teléfono reintenta mientras el anterior aún se está escribiendo, se mezclarían
      if (partsBusy.has(partPath)) throw new HttpError(503, 'Ese archivo ya se está subiendo');
      partsBusy.add(partPath);
      try {
        const have = await sizeOf(partPath);
        if (Number(req.headers['x-upload-offset']) !== have) return send(res, 409, { error: 'Desfase en la subida', offset: have });
        if (!have && total > (await projectRoom(projectId, id))) throw new HttpError(507, `Este proyecto ha llegado a su límite de ${fmtGB(projectQuota)} en el servidor. Borra archivos que no necesites o avisa a quien lo gestiona.`);
        await checkDisk(total - have);
        await fs.promises.mkdir(path.dirname(partPath), { recursive: true });
        const maxChunk = Math.min(MAX_PART, total - have);
        let written = 0;
        const limit = new Transform({
          transform(chunk, _enc, cb) {
            written += chunk.length;
            if (written > maxChunk) cb(new HttpError(413, 'Bloque demasiado grande'));
            else cb(null, chunk);
          },
        });
        try {
          await pipeline(req, limit, fs.createWriteStream(partPath, { flags: 'a' }));
        } catch (err) {
          if (err.status) throw err;
          throw new HttpError(503, 'La subida se interrumpió'); // lo recibido se conserva: se sigue desde ahí
        }
        const offset = have + written;
        if (offset < total) return send(res, 200, { ok: true, complete: false, offset });
        await fs.promises.rename(partPath, dest);
        return send(res, 200, { ok: true, complete: true, size: total });
      } finally {
        partsBusy.delete(partPath);
      }
    } finally {
      if (!req.readableEnded) req.resume(); // si se rechazó el bloque, se descarta para poder contestar
    }

    // /files/:id
    if (parts[0] === 'files' && parts.length === 2 && ID_RE.test(parts[1])) {
      const id = parts[1];
      if (method === 'PUT') {
        const projectId = String(req.headers['x-project-id'] || '');
        if (!ID_RE.test(projectId)) throw new HttpError(400, 'Falta el proyecto');
        const role = rolesMap(user.id).get(projectId);
        if (!role) throw new HttpError(404, 'Proyecto no encontrado');
        if (!canWrite(role, 'files')) throw new HttpError(403, 'No tienes permiso para subir archivos');
        const existing = q.doc.get('files', id);
        if (existing && existing.project_id !== projectId) throw new HttpError(409, 'Conflicto de identificador');
        const room = await projectRoom(projectId, id);
        if ((Number(req.headers['content-length']) || 1) > room) throw new HttpError(507, `Este proyecto ha llegado a su límite de ${fmtGB(projectQuota)} en el servidor. Borra archivos que no necesites o avisa a quien lo gestiona.`);
        const size = await saveUpload(req, filePath(projectId, id), Math.min(MAX_FILE, room));
        return send(res, 200, { ok: true, size });
      }
      if (method === 'GET') {
        const d = q.doc.get('files', id);
        if (!d || d.deleted || !q.role.get(d.project_id, user.id)) throw new HttpError(404, 'Archivo no encontrado');
        const fp = filePath(d.project_id, id);
        if (!fs.existsSync(fp)) throw new HttpError(404, 'Archivo no disponible todavía');
        const meta = JSON.parse(d.data);
        return sendFile(res, fp, { 'Content-Type': safeType(meta.type), 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff',
          // Un adjunto subido por otra persona (p. ej. un .html) abierto directamente no puede ejecutar nada en esta web
          'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'unsafe-inline'" });
      }
    }

    // /projects/:id/access...
    if (parts[0] === 'projects' && ID_RE.test(parts[1] || '') && parts[2] === 'access') {
      const projectId = parts[1];
      if (method === 'GET' && parts.length === 3) {
        requireRole(user.id, projectId, ROLES);
        const admin = q.role.get(projectId, user.id).role === 'admin';
        return send(res, 200, {
          members: q.projectMembers.all(projectId).map((x) => ({ ...x, owner: !!x.owner })),
          // El enlace de cada invitación solo lo ve quien administra
          invitations: q.invitationsOf.all(projectId).map(({ token: t, ...inv }) => (admin ? { ...inv, token: t } : inv)),
          mail: !!mailer,
        });
      }
      requireRole(user.id, projectId, ['admin']);
      // Invitar: un email, un rol. Repetirlo con el mismo email la renueva (rol y enlace nuevos; el anterior deja de valer)
      if (method === 'POST' && parts.length === 3) {
        const body = await readJSON(req);
        const email = String(body.email || '').trim().toLowerCase();
        const role = String(body.role || '');
        if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Introduce un email válido');
        if (!ROLES.includes(role)) throw new HttpError(400, 'Elige el rol que tendrá en el proyecto');
        const target = q.userByEmail.get(email);
        if (target && q.role.get(projectId, target.id)) throw new HttpError(409, 'Esa persona ya tiene acceso al proyecto');
        if (q.invitationCount.get(projectId).n >= INVITES_PER_PROJECT) throw new HttpError(409, 'Hay demasiadas invitaciones pendientes. Cancela las que ya no hagan falta.');
        if (mailer) {
          mailQuota(`de:${user.id}`, 60);
          mailQuota(`invita:${email}`, 6);
        }
        const now = Date.now();
        const inv = { token: crypto.randomBytes(18).toString('base64url'), email, role, created_at: now, expires_at: now + INVITE_DAYS * 86400000 };
        q.setInvitation.run(projectId, email, role, user.id, now, inv.token, inv.expires_at);
        log(`acceso: ${user.id} invita a ${maskEmail(email)} como ${role} en ${projectId}`);
        audit('invita', user.id, req, `${maskEmail(email)} · ${role} · ${projectId}`);
        const sent = await sendMail(email, inviteMail({
          projectName: projectName(projectId), role, invitedBy: user.name, email, days: INVITE_DAYS, url: `${appUrl}/#/invite/${inv.token}`,
        }));
        return send(res, 201, { ...inv, sent, mail: !!mailer });
      }
      if (parts[3] === 'invitations' && parts[4] && method === 'DELETE') {
        q.deleteInvitation.run(projectId, decodeURIComponent(parts[4]).toLowerCase());
        return send(res, 200, { ok: true });
      }
      const targetId = parts[3];
      if (targetId && parts.length === 4) {
        const current = q.role.get(projectId, targetId);
        if (!current) throw new HttpError(404, 'Esa persona no tiene acceso');
        if (current.owner && targetId !== user.id) throw new HttpError(403, 'Es el propietario del proyecto: nadie puede quitarlo ni cambiar su rol.');
        const lastAdmin = current.role === 'admin' && q.adminCount.get(projectId).n <= 1;
        if (method === 'PATCH') {
          const { role } = await readJSON(req);
          if (targetId === user.id) throw new HttpError(403, 'Nadie puede cambiar su propio rol. Pídeselo a otro administrador del proyecto.');
          if (!ROLES.includes(role)) throw new HttpError(400, 'Rol no válido');
          q.setMembership.run(projectId, targetId, role, Date.now());
          log(`acceso: ${user.id} cambia a ${targetId} de ${current.role} a ${role} en ${projectId}`);
          audit('cambia un rol', user.id, req, `${targetId} · ${current.role} → ${role} · ${projectId}`);
          return send(res, 200, { ok: true });
        }
        if (method === 'DELETE') {
          if (current.owner) throw new HttpError(400, 'Eres el propietario del proyecto: no puedes salir de él.');
          if (lastAdmin) throw new HttpError(400, 'El proyecto necesita al menos un administrador');
          q.deleteMembership.run(projectId, targetId);
          log(`acceso: ${user.id} quita a ${targetId} (${current.role}) de ${projectId}`);
          audit('quita el acceso', user.id, req, `${targetId} · ${current.role} · ${projectId}`);
          return send(res, 200, { ok: true });
        }
      }
    }

    throw new HttpError(404, 'Ruta no encontrada');
  }

  // ---------- Archivos estáticos de la app ----------
  function serveStatic(req, res, url) {
    if (url.pathname === '/.well-known/assetlinks.json') {
      if (!links) throw new HttpError(404, 'No encontrado');
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return res.end(links);
    }
    const legalPage = pages[url.pathname.replace(/\/$/, '')];
    if (legalPage) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" });
      return res.end(legalPage);
    }
    let rel;
    try {
      rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    } catch {
      throw new HttpError(400, 'Dirección no válida');
    }
    // Se resuelve la ruta y DESPUÉS se mira a qué carpeta lleva (nº 237): al revés, «/js/..%2fdata%2fobraplan.db» empezaba por
    // «js» y servía cualquier archivo del proyecto, también la base de datos.
    let full = path.resolve(ROOT, rel);
    if (rel.includes('\0') || !PUBLIC_ENTRIES.has(path.relative(ROOT, full).split(path.sep)[0])) {
      if (/(^|[\\/])\.\.([\\/]|$)|\0/.test(rel)) throw new HttpError(404, 'No encontrado');
      full = path.join(ROOT, 'index.html');
    }
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('No encontrado');
    }
    sendFile(res, full, {
      'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'SAMEORIGIN',
      // Otras webs no pueden meter archivos de la app en las suyas ni quedarse con una referencia a su ventana (nº 267)
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()',
      // Los scripts permitidos los fija la propia página (index.html): así vale también en GitHub Pages, que no deja poner cabeceras
      ...(path.extname(full) === '.html' ? { 'Content-Security-Policy': "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" } : {}),
      ...(hops && /^https/i.test(req.headers['x-forwarded-proto'] || '') ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
    });
  }

  /** Permite usar la API desde la app servida en otra dirección (GitHub Pages → copia en la nube). Con token, sin cookies. */
  function cors(req, res) {
    const origin = req.headers.origin;
    if (!origin || (origins !== '*' && !origins.has(origin))) return;
    res.setHeader('Access-Control-Allow-Origin', origins === '*' ? '*' : origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Project-Id, X-Upload-Offset, X-Upload-Total');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  /** Si el proxy dice que la conexión llegó sin cifrar (nº 267): la página se manda a https y la API se niega (una contraseña iría a la vista). */
  function toHttps(req, res, url) {
    if (!hops || String(req.headers['x-forwarded-proto'] || '').split(',').at(-1).trim().toLowerCase() !== 'http' || url.pathname === '/api/health') return false;
    if (url.pathname.startsWith('/api/')) throw new HttpError(403, 'Conexión sin cifrar: usa la dirección con https://');
    const host = String(req.headers.host || '');
    const target = appUrl || (/^[A-Za-z0-9.-]+$/.test(host) ? `https://${host}` : '');
    if (!target) throw new HttpError(403, 'Conexión sin cifrar: usa la dirección con https://');
    res.writeHead(308, { Location: target + url.pathname.replace(/^\/+/, '/') + url.search });
    res.end();
    return true;
  }

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400);
      return res.end();
    }
    try {
      if (toHttps(req, res, url)) return;
      if (url.pathname.startsWith('/api/')) {
        cors(req, res);
        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          return res.end();
        }
        rateLimit(req);
        await api(req, res, url);
      }
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
      else throw new HttpError(405, 'Método no permitido');
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) log(`error: ${err.stack || err}`);
      if (!res.headersSent) send(res, status, { ...err.data, error: status === 500 ? 'Error interno del servidor' : err.message });
      else res.end();
    }
  });

  // Tiempos de espera (nº 209): Node corta por defecto cualquier petición que dure más de 5 min, y eso partía la subida de un plano
  // grande con mala cobertura. Ahora no hay límite total, pero sí se corta una conexión que lleve 2 min sin enviar nada y unas
  // cabeceras que tarden más de 1 min (conexiones colgadas o lentas a propósito no se quedan ocupando el servidor).
  server.requestTimeout = 0;
  server.headersTimeout = 60000;
  server.setTimeout(120000);

  const tidy = (fn) => () => {
    try {
      fn();
    } catch (err) {
      log(`limpieza: ${err.message}`);
    }
  };
  const cleanup = setInterval(tidy(() => {
    q.deleteOldSessions.run(Date.now() - SESSION_TTL, Date.now() - SESSION_MAX);
    q.deleteOldAudit.run(Date.now() - AUDIT_DAYS * 86400000);
    q.deleteOldResetCodes.run(Date.now());
    q.deleteOldInvitations.run(Date.now() - 30 * 86400000); // las caducadas se ven un mes, por si hay que renovarlas
    for (const { user_id: u } of q.backupUsers.all()) pruneBackups(u);
    pruneParts().catch((err) => log(`subidas a medias: ${err.message}`));
  }), 3600000);
  const counters = setInterval(tidy(pruneCounters), 10 * 60000);
  cleanup.unref();
  counters.unref();
  server.on('close', () => {
    clearInterval(cleanup);
    clearInterval(counters);
    store.close();
  });
  return server;
}
