// Usuarios simulados de la prueba de 1000 usuarios (nº 216) y de la escalonada (nº 217). Cada proceso lleva una parte de los usuarios y hace exactamente
// las peticiones de la app (js/core/sync.js): inicio de sesión, descarga inicial paginada, sincronización cada 15 s con sus
// cambios (comentarios, tareas nuevas, cambios de estado), fotos subidas con PUT /api/files y descargadas al verlas.
// Devuelve al orquestador cada petición con su tiempo, la propagación de las tareas nuevas entre usuarios y el estado final.
import crypto from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const SYNC_EVERY = 15000; // como SYNC_INTERVAL de la app
const PHOTO = crypto.randomBytes(250 * 1024); // una foto de obra reducida (~250 KB)
let cfg;
const events = []; // [t (ms desde T0), tipo, ms, estado HTTP]
const propagation = []; // [t, ms] desde que alguien crea una tarea hasta que otro usuario del proyecto la recibe
const posted = []; // comentarios aceptados: [taskId, commentId]
const errors = [];
let notReady = 0, rejected = 0, busy = 0; // busy: accesos que tuvieron que reintentarse (503/429)
const sleepUntil = (t) => new Promise((r) => setTimeout(r, Math.max(0, t - Date.now())));
const pick = (a) => a[Math.floor(Math.random() * a.length)];

async function call(kind, method, url, { token, body, raw, headers = {} } = {}) {
  const start = performance.now();
  let status = 0;
  try {
    const res = await fetch(cfg.base + url, {
      method,
      headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : raw,
    });
    status = res.status;
    const out = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.arrayBuffer();
    events.push([Date.now() - cfg.T0, kind, performance.now() - start, status]);
    if (!res.ok && !(kind === 'descargar-foto' && status === 404)) throw new Error(`${method} ${url.split('/').slice(0, 3).join('/')} → ${status} ${out?.error || ''}`);
    return { status, out };
  } catch (err) {
    if (!status) events.push([Date.now() - cfg.T0, kind, performance.now() - start, 0]);
    if (errors.length < 30) errors.push(err.message);
    throw err;
  }
}

async function runUser(u) {
  const docs = new Map(); // `${store}:${id}` → datos (lo que guardaría IndexedDB)
  const seen = new Set();
  let cursors = {};
  await sleepUntil(cfg.T0 + u.offset);
  // Como en la app: quien ya tiene la sesión guardada (duran 30 días) no vuelve a escribir la contraseña. Si el servidor está
  // ocupado (503) o frena los accesos (429), se reintenta a los pocos segundos, como haría la persona.
  let token = u.token, me = u.userId;
  for (let i = 0; !token; i++) {
    try {
      const login = (await call('login', 'POST', '/api/login', { body: { email: u.email, password: u.password } })).out;
      token = login.token;
      me = login.user.id;
    } catch (err) {
      if (i >= 8 || !/→ (503|429)/.test(err.message)) throw err;
      busy++;
      await new Promise((r) => setTimeout(r, 2000 + Math.random() * 4000));
    }
  }
  const tasks = () => [...docs.entries()].filter(([k, d]) => k.startsWith('tasks:') && d).map(([, d]) => d);

  async function sync(kind, actions) {
    const changes = [];
    let photo = null;
    if (actions && Math.random() < 0.25) {
      const r = Math.random();
      const mine = tasks().filter((t) => t.createdById === me);
      if (r < 0.5 && tasks().length) {
        const t = pick(tasks());
        const c = { id: crypto.randomUUID(), at: Date.now(), text: `Comentario de prueba de ${u.name}`, author: u.name, authorId: me };
        const data = { ...t, comments: [...(t.comments || []), c] };
        changes.push({ store: 'tasks', id: t.id, projectId: u.projectId, op: 'put', rev: Date.now(), data, comment: c.id });
        docs.set(`tasks:${t.id}`, data);
      } else if (r < 0.8 || !mine.length) {
        const id = crypto.randomUUID();
        const n = Math.max(0, ...tasks().map((t) => t.number || 0)) + 1;
        const data = { id, projectId: u.projectId, title: `Tarea de ${u.name}`, number: n, status: 'p2', category: 'General',
          comments: [], activity: [{ at: Date.now(), text: 'Creada' }], createdAt: Date.now(), updatedAt: Date.now(), _t0: Date.now() };
        changes.push({ store: 'tasks', id, projectId: u.projectId, op: 'put', rev: Date.now(), data });
        docs.set(`tasks:${id}`, data);
      } else {
        const t = pick(mine);
        const data = { ...t, status: t.status === 'done' ? 'p2' : 'done', updatedAt: Date.now() };
        changes.push({ store: 'tasks', id: t.id, projectId: u.projectId, op: 'put', rev: Date.now(), data });
        docs.set(`tasks:${t.id}`, data);
      }
    }
    if (actions && Math.random() < SYNC_EVERY / 240000) { // una foto cada ~4 min por persona
      const id = crypto.randomUUID();
      photo = { id, projectId: u.projectId, name: `foto-${id.slice(0, 8)}.jpg`, type: 'image/jpeg', size: PHOTO.length, createdAt: Date.now(), _t0: Date.now() };
      changes.push({ store: 'files', id, projectId: u.projectId, op: 'put', rev: Date.now(), data: photo });
    }
    const commentIds = changes.filter((c) => c.comment).map((c) => [c.id, c.comment]);
    for (const c of changes) delete c.comment;
    const fresh = [];
    let send = changes;
    for (let page = 0; page < 50; page++) {
      const { out } = await call(kind, 'POST', '/api/sync', { token, body: { changes: send, cursors } });
      send = [];
      if (page === 0) {
        rejected += out.rejected.length;
        for (const [tid, cid] of commentIds) if (!out.rejected.some((r) => r.id === tid)) posted.push([tid, cid]);
      }
      const now = Date.now();
      for (const c of out.changes) {
        const key = `${c.store}:${c.id}`;
        docs.set(key, c.deleted ? null : c.data);
        if (c.deleted || seen.has(key)) continue;
        seen.add(key);
        if (c.store === 'tasks' && c.data._t0 && c.data.createdById !== me && kind !== 'sync-inicial') propagation.push([now - cfg.T0, now - c.data._t0]);
        if (c.store === 'files' && c.data._t0 && !(photo && c.id === photo.id)) fresh.push(c.data);
      }
      cursors = out.cursors;
      if (!out.more) break;
    }
    // Como la app: los archivos se suben después de los datos
    if (photo) await call('subir-foto', 'PUT', `/api/files/${photo.id}`, { token, raw: PHOTO, headers: { 'X-Project-Id': u.projectId, 'Content-Type': 'application/octet-stream' } });
    // Alguien abre algunas de las fotos nuevas de sus compañeros
    for (const f of fresh) {
      if (kind === 'sync-inicial' || Math.random() > 0.2) continue;
      const r = await call('descargar-foto', 'GET', `/api/files/${f.id}`, { token });
      if (r.status === 404) notReady++; // aún subiéndose: la app lo reintenta al abrirla
    }
  }

  await sync('sync-inicial', false);
  let next = Date.now() + Math.random() * SYNC_EVERY;
  while (next < cfg.steadyEnd) {
    await sleepUntil(next);
    try {
      await sync('sync', true);
    } catch { /* contado en errores; la app reintenta en la siguiente vuelta */ }
    next += SYNC_EVERY * (0.9 + Math.random() * 0.2);
  }
  for (const b of cfg.bursts) {
    await sleepUntil(b);
    await sync('rafaga', false).catch(() => {});
  }
  await sleepUntil(cfg.finalAt);
  await sync('sync-final', false).catch(() => {});
  // Estado final de su copia local: huella del proyecto (para comprobar que todos convergen a lo mismo)
  const rows = [...docs.entries()].filter(([, d]) => d).map(([k, d]) => `${k}|${d.status || ''}|${(d.comments || []).length}`).sort();
  return { projectId: u.projectId, docs: rows.length, digest: crypto.createHash('sha1').update(rows.join('\n')).digest('hex') };
}

process.on('message', async (msg) => {
  if (msg.type !== 'run') return;
  cfg = msg;
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const finals = await Promise.all(cfg.users.map((u) => runUser(u).catch((err) => ({ projectId: u.projectId, failed: err.message }))));
  process.send({ type: 'done', events, propagation, posted, errors, notReady, rejected, busy, finals, clientLagP99: loop.percentile(99) / 1e6, clientLagMax: loop.max / 1e6 });
});
