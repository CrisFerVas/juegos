// Servidor HTTP de PlanMark: sirve la app web y la API de cuentas y sincronización.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openStore, SYNCED_STORES, ROLES } from './store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_ENTRIES = new Set(['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons', 'vendor']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
};
const SESSION_TTL = 30 * 86400000;
const MAX_JSON = 25 * 1024 * 1024;
const MAX_FILE = 8 * 1024 * 1024 * 1024; // planos de gran formato y modelos 3D (se guarda en streaming)
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- Contraseñas ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(password, stored) {
  const [, saltHex, hashHex] = stored.split('$');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}
function checkNewPassword(password) {
  if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
  if (password.length > 200) throw new HttpError(400, 'La contraseña es demasiado larga');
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
/** Identificador público de una sesión (nunca se devuelve el token). */
const sessionId = (token) => sha256(token).slice(0, 16);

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
function mergeTask(winner, other) {
  const out = { ...winner };
  const comments = new Map();
  for (const c of [...(other.comments || []), ...(winner.comments || [])]) comments.set(c.id || `${c.at}|${c.text}`, c);
  out.comments = [...comments.values()].sort((a, b) => a.at - b.at);
  const activity = new Map();
  for (const a of [...(other.activity || []), ...(winner.activity || [])]) activity.set(`${a.at}|${a.text}`, a);
  out.activity = [...activity.values()].sort((a, b) => a.at - b.at);
  return out;
}

export function createApp({ dataDir, log = () => {}, ipLimit = 30 }) {
  fs.mkdirSync(path.join(dataDir, 'files'), { recursive: true });
  const store = openStore(path.join(dataDir, 'obraplan.db'));
  const { q } = store;
  const attempts = new Map(); // límite de intentos de acceso por IP
  const failures = new Map(); // intentos fallidos por cuenta (email) → [instantes]
  const LOCK_WINDOW = 15 * 60000;
  const LOCK_AFTER = 8;

  // ---------- Utilidades HTTP ----------
  const send = (res, status, body, headers = {}) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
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
  async function readJSON(req) {
    const buf = await readBody(req, MAX_JSON);
    try {
      return buf.length ? JSON.parse(buf.toString('utf8')) : {};
    } catch {
      throw new HttpError(400, 'JSON no válido');
    }
  }

  function throttle(req) {
    const ip = req.socket.remoteAddress || 'unknown';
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

  function authenticate(req) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new HttpError(401, 'Inicia sesión para continuar');
    const s = q.session.get(token);
    if (!s || Date.now() - s.last_seen > SESSION_TTL) throw new HttpError(401, 'La sesión ha caducado');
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
  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.created_at });
  const rolesMap = (userId) => new Map(q.rolesOf.all(userId).map((r) => [r.project_id, r.role]));
  const projectsList = (userId) => q.rolesOf.all(userId).map((r) => ({ id: r.project_id, role: r.role }));

  function newSession(user, req) {
    const token = crypto.randomBytes(32).toString('hex');
    const agent = String(req.headers['user-agent'] || '').slice(0, 300);
    q.insertSession.run(token, user.id, Date.now(), Date.now(), agent);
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
    q.deleteProjectInviteLinks.run(projectId);
    q.upsertDoc.run('projects', projectId, projectId, null, Date.now(), 1, store.nextSeq(), userId);
    removeProjectFiles(projectId);
  }

  /** Enlace de invitación válido (o error) por su token. */
  function validInvite(token) {
    const link = /^[A-Za-z0-9_-]{16,80}$/.test(token) ? q.inviteLink.get(token) : null;
    if (!link || link.expires_at < Date.now() || !q.projectKnown.get(link.project_id, link.project_id) || !q.adminCount.get(link.project_id).n)
      throw new HttpError(404, 'La invitación no existe o ha caducado. Pide un enlace nuevo.');
    return link;
  }
  /** Da acceso con un enlace de invitación; si ya tenía acceso, conserva el rol más alto. */
  function acceptInvite(link, userId) {
    const current = q.role.get(link.project_id, userId)?.role;
    if (!current || ROLES.indexOf(link.role) < ROLES.indexOf(current)) q.setMembership.run(link.project_id, userId, link.role, Date.now());
    if (!current) q.useInviteLink.run(link.token);
    return { id: link.project_id, role: q.role.get(link.project_id, userId).role };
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
  /** Guarda la subida directamente en disco (sin cargarla en memoria) y la mueve a su sitio al terminar. */
  function saveUpload(req, dest) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.${crypto.randomBytes(6).toString('hex')}.part`;
    return new Promise((resolve, reject) => {
      let size = 0;
      const out = fs.createWriteStream(tmp);
      const fail = (err) => {
        out.destroy();
        fs.rmSync(tmp, { force: true });
        reject(err);
      };
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_FILE) {
          req.unpipe(out);
          req.resume();
          fail(new HttpError(413, 'El archivo supera el tamaño máximo (8 GB)'));
        }
      });
      req.on('error', fail);
      out.on('error', fail);
      out.on('finish', () => {
        if (size > MAX_FILE) return;
        fs.renameSync(tmp, dest);
        resolve(size);
      });
      req.pipe(out);
    });
  }

  const filePath = (projectId, id) => path.join(dataDir, 'files', projectId, id);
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
          const isNewProject = ch.store === 'projects' && ch.op === 'put' && !q.projectKnown.get(projectId, projectId);
          if (!isNewProject) {
            rejected.push({ store: ch.store, id: ch.id, reason: 'sin acceso' });
            continue;
          }
          q.setMembership.run(projectId, user.id, 'admin', now);
          roles.set(projectId, 'admin');
          role = 'admin';
        }
        if (!canWrite(role, ch.store)) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'sin permiso' });
          echo.add(key);
          continue;
        }

        const existing = q.doc.get(ch.store, ch.id);
        if (existing && existing.project_id !== projectId) {
          rejected.push({ store: ch.store, id: ch.id, reason: 'conflicto de identificador' });
          continue;
        }

        if (ch.op === 'del' && ch.store === 'tasks' && existing && !existing.deleted && taskOwnedByOther(JSON.parse(existing.data), user.id)) {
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
        let rev = Number(ch.rev) || now;

        if (existing && existing.deleted) {
          echo.add(key); // no se resucitan documentos borrados
          continue;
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
            data = mergeTask(current, { comments: data.comments, activity: (data.activity || []).filter(allowed) });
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
          } else if (rev < existing.rev) {
            echo.add(key); // la versión del servidor es más reciente
            continue;
          }
        } else if (ch.store === 'tasks' || ch.store === 'forms') {
          if (ch.store === 'tasks') data.createdById = user.id; // la autoría la pone el servidor
          // Evita números duplicados cuando varias personas crean tareas o partes sin conexión.
          if (!Number.isInteger(data.number) || q.numberTaken.get(ch.store, projectId, ch.id, data.number)) {
            data.number = q.maxNumber.get(ch.store, projectId).n + 1;
            echo.add(key);
          }
        }
        q.upsertDoc.run(ch.store, ch.id, projectId, JSON.stringify(data), rev, 0, store.nextSeq(), user.id);
      }
    });

    // Cambios a devolver: todo lo posterior al cursor de cada proyecto del usuario.
    const out = [];
    const seen = new Set();
    const pushDoc = (d) => {
      const k = `${d.store}:${d.id}`;
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ store: d.store, id: d.id, projectId: d.project_id, rev: d.rev, deleted: !!d.deleted, data: d.deleted ? null : JSON.parse(d.data) });
    };
    for (const [projectId] of roles) {
      const since = Number(cursors[projectId]) || 0;
      for (const d of q.changesSince.all(projectId, since)) pushDoc(d);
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

    const seqNow = store.currentSeq();
    const newCursors = Object.fromEntries([...roles.keys()].map((p) => [p, seqNow]));
    const removed = Object.keys(cursors).filter((p) => !roles.has(p));
    return { changes: out, cursors: newCursors, rejected, removed, projects: projectsList(user.id) };
  }

  // ---------- Rutas de la API ----------
  async function api(req, res, url) {
    const method = req.method;
    const p = url.pathname.replace(/^\/api/, '');
    const parts = p.split('/').filter(Boolean);

    if (method === 'GET' && p === '/health') return send(res, 200, { ok: true, app: 'obraplan', version: 2 });

    if (method === 'POST' && p === '/register') {
      throttle(req);
      const body = await readJSON(req);
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim().slice(0, 80);
      const password = String(body.password || '');
      if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Introduce un email válido');
      if (!name) throw new HttpError(400, 'Introduce tu nombre');
      checkNewPassword(password);
      if (q.userByEmail.get(email)) throw new HttpError(409, 'Ya existe una cuenta con ese email. Inicia sesión o recupera la contraseña.');
      const link = body.invite ? validInvite(String(body.invite)) : null;
      const user = { id: crypto.randomUUID(), email, name, created_at: Date.now() };
      store.transaction(() => {
        q.insertUser.run(user.id, email, name, hashPassword(password), user.created_at);
        // Las invitaciones pendientes se convierten en acceso al registrarse.
        for (const inv of q.invitationsForEmail.all(email)) {
          q.setMembership.run(inv.project_id, user.id, inv.role, Date.now());
          q.deleteInvitation.run(inv.project_id, email);
        }
        if (link) acceptInvite(link, user.id);
      });
      log(`registro: ${email}`);
      return send(res, 201, newSession(user, req));
    }

    if (method === 'POST' && p === '/login') {
      throttle(req);
      const body = await readJSON(req);
      const email = String(body.email || '').trim().toLowerCase();
      checkLocked(email);
      const user = q.userByEmail.get(email);
      if (!user || !verifyPassword(String(body.password || ''), user.pass)) {
        failed(email);
        throw new HttpError(401, 'Email o contraseña incorrectos');
      }
      failures.delete(email);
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
        throw new HttpError(401, 'El email o el código no son correctos (o el código ya se usó o ha caducado)');
      }
      checkNewPassword(password);
      store.transaction(() => {
        if (viaReset) q.deleteResetCode.run(hash);
        else q.deleteRecovery.run(user.id, hash);
        q.updateUserPass.run(hashPassword(password), user.id);
        q.deleteSessionsOf.run(user.id); // se cierran todas las sesiones abiertas
      });
      failures.delete(email);
      log(`contraseña recuperada: ${email}`);
      return send(res, 200, { ...newSession(user, req), recoveryCodesLeft: q.recoveryCount.get(user.id).n });
    }

    // Datos públicos de un enlace de invitación (para mostrarlos antes de iniciar sesión).
    if (method === 'GET' && parts[0] === 'invite' && parts.length === 2) {
      throttle(req);
      const link = validInvite(parts[1]);
      return send(res, 200, { projectName: projectName(link.project_id), role: link.role, expiresAt: link.expires_at });
    }

    const { user, token } = authenticate(req);

    if (method === 'POST' && parts[0] === 'invite' && parts[2] === 'accept' && parts.length === 3) {
      const link = validInvite(parts[1]);
      const project = acceptInvite(link, user.id);
      return send(res, 200, { project, projects: projectsList(user.id), projectName: projectName(link.project_id) });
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
      if (!verifyPassword(String(body.password || ''), q.userPass.get(user.id).pass)) throw new HttpError(403, 'La contraseña no es correcta');
      if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Introduce un email válido');
      const other = q.userByEmail.get(email);
      if (other && other.id !== user.id) throw new HttpError(409, 'Ya existe otra cuenta con ese email');
      store.transaction(() => {
        q.updateUserEmail.run(email, user.id);
        // Invitaciones pendientes para el nuevo email
        for (const inv of q.invitationsForEmail.all(email)) {
          if (!q.role.get(inv.project_id, user.id)) q.setMembership.run(inv.project_id, user.id, inv.role, Date.now());
          q.deleteInvitation.run(inv.project_id, email);
        }
      });
      log(`cambio de email: ${user.email} → ${email}`);
      return send(res, 200, { user: publicUser({ ...user, email }), projects: projectsList(user.id) });
    }
    if (p === '/me/password' && method === 'POST') {
      const body = await readJSON(req);
      if (!verifyPassword(String(body.current || ''), q.userPass.get(user.id).pass)) throw new HttpError(403, 'La contraseña actual no es correcta');
      const next = String(body.password || '');
      checkNewPassword(next);
      store.transaction(() => {
        q.updateUserPass.run(hashPassword(next), user.id);
        q.deleteOtherSessions.run(user.id, token); // por seguridad, se cierran los demás dispositivos
        q.deleteResetCodesOf.run(user.id);
      });
      return send(res, 200, { ok: true });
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
      if (!verifyPassword(String(body.password || ''), q.userPass.get(user.id).pass)) throw new HttpError(403, 'La contraseña no es correcta');
      const codes = Array.from({ length: 8 }, () => makeCode(2));
      store.transaction(() => {
        q.deleteRecoveryOf.run(user.id); // los anteriores dejan de valer
        for (const c of codes) q.insertRecovery.run(user.id, hashCode(c), Date.now());
      });
      return send(res, 200, { codes });
    }
    if (p === '/me' && method === 'DELETE') {
      const body = await readJSON(req);
      if (!verifyPassword(String(body.password || ''), q.userPass.get(user.id).pass)) throw new HttpError(403, 'La contraseña no es correcta');
      const blocking = blockingProjects(user.id);
      if (blocking.length) {
        throw new HttpError(409, `Eres el único administrador de: ${blocking.join(', ')}. Nombra a otro administrador (Equipo › Acceso) o elimina el proyecto antes de borrar tu cuenta.`);
      }
      store.transaction(() => {
        for (const m of q.membershipsOf.all(user.id)) {
          // Los proyectos en los que sólo estaba esta persona se eliminan; en los demás se retira su acceso.
          if (q.memberCount.get(m.project_id).n <= 1) wipeProject(m.project_id, user.id);
          else q.deleteMembership.run(m.project_id, user.id);
        }
        q.deleteSessionsOf.run(user.id);
        q.deleteRecoveryOf.run(user.id);
        q.deleteResetCodesOf.run(user.id);
        q.deleteUser.run(user.id);
      });
      log(`cuenta eliminada: ${user.email}`);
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
    if (method === 'POST' && p === '/sync') return send(res, 200, handleSync(user, await readJSON(req)));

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
        const size = await saveUpload(req, filePath(projectId, id));
        return send(res, 200, { ok: true, size });
      }
      if (method === 'GET') {
        const d = q.doc.get('files', id);
        if (!d || d.deleted || !q.role.get(d.project_id, user.id)) throw new HttpError(404, 'Archivo no encontrado');
        const fp = filePath(d.project_id, id);
        if (!fs.existsSync(fp)) throw new HttpError(404, 'Archivo no disponible todavía');
        const meta = JSON.parse(d.data);
        res.writeHead(200, { 'Content-Type': meta.type || 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' });
        fs.createReadStream(fp).pipe(res);
        return;
      }
    }

    // /projects/:id/access...
    if (parts[0] === 'projects' && ID_RE.test(parts[1] || '') && parts[2] === 'access') {
      const projectId = parts[1];
      if (method === 'GET' && parts.length === 3) {
        requireRole(user.id, projectId, ROLES);
        const admin = q.role.get(projectId, user.id).role === 'admin';
        return send(res, 200, {
          members: q.projectMembers.all(projectId),
          invitations: q.invitationsOf.all(projectId),
          links: admin ? q.inviteLinksOf.all(projectId, Date.now()) : [],
        });
      }
      requireRole(user.id, projectId, ['admin']);
      if (parts[3] === 'links' && parts.length === 4 && method === 'POST') {
        const body = await readJSON(req);
        const role = String(body.role || 'miembro');
        if (!ROLES.includes(role)) throw new HttpError(400, 'Rol no válido');
        const days = Math.min(30, Math.max(1, Number(body.days) || 7));
        const linkToken = crypto.randomBytes(18).toString('base64url');
        const now = Date.now();
        q.insertInviteLink.run(linkToken, projectId, role, user.id, now, now + days * 86400000);
        return send(res, 201, { token: linkToken, role, created_at: now, expires_at: now + days * 86400000, uses: 0 });
      }
      if (parts[3] === 'links' && parts[4] && parts.length === 5 && method === 'DELETE') {
        q.deleteInviteLink.run(projectId, parts[4]);
        return send(res, 200, { ok: true });
      }
      if (method === 'POST' && parts.length === 3) {
        const body = await readJSON(req);
        const email = String(body.email || '').trim().toLowerCase();
        const role = String(body.role || 'miembro');
        if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Introduce un email válido');
        if (!ROLES.includes(role)) throw new HttpError(400, 'Rol no válido');
        const target = q.userByEmail.get(email);
        if (target) {
          if (q.role.get(projectId, target.id)) throw new HttpError(409, 'Esa persona ya tiene acceso');
          q.setMembership.run(projectId, target.id, role, Date.now());
          return send(res, 201, { status: 'added' });
        }
        q.setInvitation.run(projectId, email, role, user.id, Date.now());
        return send(res, 201, { status: 'invited' });
      }
      if (parts[3] === 'invitations' && parts[4] && method === 'DELETE') {
        q.deleteInvitation.run(projectId, decodeURIComponent(parts[4]).toLowerCase());
        return send(res, 200, { ok: true });
      }
      const targetId = parts[3];
      if (targetId && parts.length === 4) {
        const current = q.role.get(projectId, targetId);
        if (!current) throw new HttpError(404, 'Esa persona no tiene acceso');
        const lastAdmin = current.role === 'admin' && q.adminCount.get(projectId).n <= 1;
        if (method === 'PATCH') {
          const { role } = await readJSON(req);
          if (!ROLES.includes(role)) throw new HttpError(400, 'Rol no válido');
          if (lastAdmin && role !== 'admin') throw new HttpError(400, 'El proyecto necesita al menos un administrador');
          q.setMembership.run(projectId, targetId, role, Date.now());
          return send(res, 200, { ok: true });
        }
        if (method === 'DELETE') {
          if (lastAdmin) throw new HttpError(400, 'El proyecto necesita al menos un administrador');
          q.deleteMembership.run(projectId, targetId);
          return send(res, 200, { ok: true });
        }
      }
    }

    throw new HttpError(404, 'Ruta no encontrada');
  }

  // ---------- Archivos estáticos de la app ----------
  function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const top = rel.split('/')[0];
    if (!PUBLIC_ENTRIES.has(top)) rel = 'index.html';
    const full = path.resolve(ROOT, rel);
    if (!full.startsWith(ROOT + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('No encontrado');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(full).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
      else throw new HttpError(405, 'Método no permitido');
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) log(`error: ${err.stack || err}`);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Error interno del servidor' : err.message });
      else res.end();
    }
  });

  const cleanup = setInterval(() => {
    q.deleteOldSessions.run(Date.now() - SESSION_TTL);
    q.deleteOldResetCodes.run(Date.now());
    q.deleteOldInviteLinks.run(Date.now());
  }, 3600000);
  cleanup.unref();
  server.on('close', () => {
    clearInterval(cleanup);
    store.close();
  });
  return server;
}
