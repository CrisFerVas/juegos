// Prueba de 1000 usuarios a la vez (nº 216). Uso: node scripts/carga1000.mjs [usuarios=1000] [minutos estables=5] [salida.json]
// Prueba escalonada (nº 217): node scripts/carga1000.mjs 1000,2500,5000,10000,15000 [minutos por escalón=3] [salida.json]
//   Los usuarios se suman por escalones (cada grupo entra en 30 s) hasta el máximo, para ver en qué punto empieza a empeorar.
//   Como en la realidad, el 90 % ya tiene la sesión guardada y solo el 10 % escribe la contraseña.
// - Servidor de PlanMark en su propio proceso (scripts/carga1000/servidor.mjs), con una carpeta de datos temporal.
// - Proyectos de 20 personas (como obras con su equipo), cada uno con 100 tareas y 5 fotos de partida.
// - Los usuarios simulados (3 procesos, scripts/carga1000/usuarios.mjs) entran escalonados, trabajan como la app
//   (sincronizan cada 15 s; comentarios, tareas nuevas, estados y fotos), luego 2 ráfagas de todos a la vez y una sincronización final.
// - Además, 3 teléfonos simulados con Chromium abren la app real (modo equipo) y miden cuánto tardan en ver lo que crean los demás.
// - Al final comprueba que todas las copias coinciden con el servidor y que no se perdió ningún comentario.
// El informe en PDF se genera después con scripts/carga1000-informe.mjs. Todo es local (127.0.0.1) y con usuarios inventados.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const STEPS = String(process.argv[2] || '').includes(',') ? process.argv[2].split(',').map(Number).filter((n) => n > 0).sort((a, b) => a - b) : null;
const USERS = STEPS ? STEPS.at(-1) : Number(process.argv[2]) || 1000;
const STEADY = (Number(process.argv[3]) || (STEPS ? 3 : 5)) * 60000; // con escalones: duración de cada escalón
const OUT = process.argv[4] ? path.resolve(process.argv[4])
  : fileURLToPath(new URL(STEPS ? '../resultados/carga-escalonada.json' : '../docs/carga1000-resultados.json', import.meta.url));
const TEAM = 20, TASKS = 100, SEED_FILES = 5, RAMP = STEPS ? 30000 : 60000, WORKERS = 3, OBSERVERS = 3;
const LOGIN_SHARE = STEPS ? 0.1 : 1; // parte de los usuarios que escribe la contraseña al empezar
const PROJECTS = Math.ceil(USERS / TEAM);
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-1000-'));
const srv = fork(here('./carga1000/servidor.mjs'), [dataDir], { execArgv: ['--disable-warning=ExperimentalWarning'], env: { ...process.env, UV_THREADPOOL_SIZE: '8' } });
const metrics = [];
const port = await new Promise((resolve) => srv.on('message', (m) => (m.type === 'ready' ? resolve(m.port) : m.type === 'metric' && metrics.push(m))));
const base = `http://127.0.0.1:${port}`;
log(`servidor en ${base} (datos en ${dataDir})`);

async function api(method, url, { token, body, raw, headers = {} } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : raw,
  });
  const out = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${out?.error || ''}`);
  return out;
}
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  }));
  return out;
}

// ---------- Preparación (no forma parte de la medida) ----------
const t0Setup = Date.now();
const users = Array.from({ length: USERS + OBSERVERS }, (_, i) => ({
  email: `u${i}@carga.test`, password: 'contraseña-segura-1000', name: i < USERS ? `Usuario ${i}` : `Teléfono ${i - USERS + 1}`,
  projectId: `obra${String(i < USERS ? Math.floor(i / TEAM) : i - USERS).padStart(3, '0')}`,
}));
const regMs = [];
const sessions = await pool(users, 40, async (u) => {
  const t = performance.now();
  const r = await api('POST', '/api/register', { body: { email: u.email, name: u.name, password: u.password } });
  regMs.push(performance.now() - t);
  return r;
});
log(`${users.length} cuentas creadas en ${((Date.now() - t0Setup) / 1000).toFixed(0)} s`);
const photo = crypto.randomBytes(250 * 1024);
await pool(Array.from({ length: PROJECTS }, (_, k) => k), 10, async (k) => {
  const pid = `obra${String(k).padStart(3, '0')}`;
  const admin = sessions[k * TEAM];
  const changes = [{ store: 'projects', id: pid, op: 'put', rev: 1, data: { id: pid, name: `Obra ${k + 1}`, categories: ['General', 'Climatización', 'Electricidad'] } }];
  for (let t = 0; t < TASKS; t++) {
    changes.push({ store: 'tasks', id: `${pid}_t${t}`, projectId: pid, op: 'put', rev: 1,
      data: { title: `Tarea inicial ${t + 1}`, number: t + 1, status: 'p2', category: 'General', comments: [], activity: [], createdAt: Date.now() } });
  }
  const files = Array.from({ length: SEED_FILES }, (_, f) => `${pid}_f${f}`);
  for (const id of files) changes.push({ store: 'files', id, projectId: pid, op: 'put', rev: 1, data: { name: `${id}.jpg`, type: 'image/jpeg', size: photo.length } });
  await api('POST', '/api/sync', { token: admin.token, body: { changes, cursors: {} } });
  for (const id of files) await api('PUT', `/api/files/${id}`, { token: admin.token, raw: photo, headers: { 'X-Project-Id': pid, 'Content-Type': 'application/octet-stream' } });
  const members = users.map((u, i) => ({ u, i })).filter(({ u, i }) => u.projectId === pid && i !== k * TEAM);
  for (const { u } of members) await api('POST', `/api/projects/${pid}/access`, { token: admin.token, body: { email: u.email, role: 'miembro' } });
});
log(`${PROJECTS} proyectos con ${TASKS} tareas y ${SEED_FILES} fotos cada uno (preparación ${((Date.now() - t0Setup) / 1000).toFixed(0)} s)`);

// ---------- Escenario ----------
const T0 = Date.now() + 5000;
const steadyEnd = T0 + (STEPS ? STEPS.length * STEADY : RAMP + STEADY);
const bursts = [steadyEnd + 15000, steadyEnd + 30000];
const finalAt = steadyEnd + 50000;
const metricsFrom = metrics.length;
const groups = Array.from({ length: WORKERS }, () => []);
// Momento de entrada de cada usuario: repartidos en RAMP (o, con escalones, en los primeros 30 s de su escalón)
const offsetOf = (i) => {
  if (!STEPS) return (i / USERS) * RAMP;
  const k = STEPS.findIndex((n) => i < n), from = k ? STEPS[k - 1] : 0;
  return k * STEADY + ((i - from) / (STEPS[k] - from)) * RAMP;
};
users.slice(0, USERS).forEach((u, i) => {
  const s = sessions[i];
  const saved = Math.random() >= LOGIN_SHARE ? { token: s.token, userId: s.user.id } : {};
  groups[i % WORKERS].push({ ...u, ...saved, offset: offsetOf(i) });
});
const workers = groups.map((g) => {
  const w = fork(here('./carga1000/usuarios.mjs'), [], { execArgv: ['--max-old-space-size=4096'] });
  const done = new Promise((r) => w.on('message', (m) => m.type === 'done' && r(m)));
  w.send({ type: 'run', base, T0, steadyEnd, bursts, finalAt, users: g });
  return { w, done };
});
log(STEPS ? `escenario: escalones de ${STEPS.join(', ')} usuarios, ${STEADY / 60000} min cada uno, 2 ráfagas y sincronización final (~${((finalAt - Date.now()) / 60000).toFixed(1)} min)`
  : `escenario: entrada en 60 s, ${STEADY / 60000} min de trabajo, 2 ráfagas y sincronización final (~${((finalAt - Date.now()) / 60000).toFixed(1)} min)`);
const tick = setInterval(() => {
  const m = metrics.at(-1);
  log(`t=${((Date.now() - T0) / 1000).toFixed(0)} s · CPU servidor ${m.cpu.toFixed(0)} % · RAM ${(m.rss / 2 ** 20).toFixed(0)} MB · conexiones ${m.conns} · bloqueo p99 ${m.lagP99.toFixed(0)} ms`);
}, 30000);

// ---------- La app real en 3 teléfonos (Chromium) mientras tanto ----------
const browserResult = runObservers().catch((err) => ({ error: err.message }));
async function runObservers() {
  const { launch, newPhone } = await import('../tests/e2e/helpers.mjs');
  const browser = await launch();
  await new Promise((r) => setTimeout(r, T0 + 30000 - Date.now())); // en plena entrada de usuarios
  const results = await Promise.all(sessions.slice(USERS).map(async (s, n) => {
    const u = users[USERS + n];
    const { page, context, errors } = await newPhone(browser);
    await context.addInitScript((session) => localStorage.setItem('obraplan.session', JSON.stringify(session)),
      { token: s.token, user: s.user, roles: Object.fromEntries((s.projects || []).map((p) => [p.id, p.role])) });
    // Los permisos se dieron después de registrarse: el primer /sync trae el proyecto
    const start = Date.now();
    await page.goto(`${base}/#/p/${u.projectId}/tasks`);
    await page.waitForFunction(() => window.__obraplanBooted, null, { timeout: 60000 });
    const bootMs = Date.now() - start;
    const count = () => page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('tasks')).length);
    while ((await count()) < 100 && Date.now() - start < 120000) await page.waitForTimeout(250);
    const dataMs = Date.now() - start;
    await page.goto(`${base}/#/p/${u.projectId}/tasks`);
    const seen = new Set((await page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('tasks')).map((t) => t.id))));
    const prop = [];
    let shot = null;
    while (Date.now() < steadyEnd) {
      const fresh = await page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('tasks')).filter((t) => t._t0).map((t) => [t.id, t._t0]));
      const now = Date.now();
      for (const [id, t] of fresh) if (!seen.has(id)) {
        seen.add(id);
        prop.push([now - T0, now - t]);
      }
      if (!shot && n === 0 && now > T0 + RAMP + STEADY / 2) {
        await page.goto(`${base}/#/p/${u.projectId}/tasks`);
        await page.waitForTimeout(1500);
        shot = (await page.screenshot({ type: 'png' })).toString('base64');
      }
      await page.waitForTimeout(1000);
    }
    const appErrors = await page.evaluate(() => (self.ObraErrors?.list?.() || []).map((e) => e.message || String(e)));
    await context.close();
    return { name: u.name, bootMs, dataMs, propagation: prop, errors: [...errors, ...appErrors], shot };
  }));
  await browser.close();
  return results;
}

const parts = await Promise.all(workers.map((w) => w.done));
clearInterval(tick);
const phones = await browserResult;
log('escenario terminado: comprobando la coherencia de los datos');

// ---------- Verificación: la verdad del servidor, proyecto a proyecto ----------
const truth = {};
const comments = new Set();
let serverFiles = 0;
for (let k = 0; k < PROJECTS; k++) {
  const pid = `obra${String(k).padStart(3, '0')}`;
  const docs = new Map();
  let cursors = {};
  for (let i = 0; i < 100; i++) {
    const r = await api('POST', '/api/sync', { token: sessions[k * TEAM].token, body: { changes: [], cursors } });
    for (const c of r.changes) docs.set(`${c.store}:${c.id}`, c.deleted ? null : c.data);
    cursors = r.cursors;
    if (!r.more) break;
  }
  const rows = [...docs.entries()].filter(([, d]) => d).map(([k2, d]) => `${k2}|${d.status || ''}|${(d.comments || []).length}`).sort();
  truth[pid] = crypto.createHash('sha1').update(rows.join('\n')).digest('hex');
  for (const [key, d] of docs) {
    if (!d) continue;
    if (key.startsWith('tasks:')) for (const c of d.comments || []) comments.add(`${d.id}|${c.id}`);
    if (key.startsWith('files:') && fs.existsSync(path.join(dataDir, 'files', pid, d.id))) serverFiles++;
  }
}
const finals = parts.flatMap((p) => p.finals);
const posted = parts.flatMap((p) => p.posted);
const events = parts.flatMap((p) => p.events).sort((a, b) => a[0] - b[0]);
const dbFile = path.join(dataDir, 'obraplan.db');
const db = new DatabaseSync(dbFile, { readOnly: true });
const counts = Object.fromEntries(db.prepare('SELECT store, COUNT(*) n FROM docs WHERE deleted = 0 GROUP BY store').all().map((r) => [r.store, r.n]));
const sqlite = db.prepare('SELECT sqlite_version() v').get().v;
db.close();
const dirSize = (d) => fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((s, e) => s + fs.statSync(path.join(e.parentPath, e.name)).size, 0) : 0;

const result = {
  date: new Date().toISOString(),
  params: { users: USERS, observers: OBSERVERS, team: TEAM, projects: PROJECTS, tasksPerProject: TASKS, seedFiles: SEED_FILES, photoKB: 250,
    rampS: RAMP / 1000, steadyMin: STEADY / 60000, steps: STEPS, loginShare: LOGIN_SHARE, syncEveryS: 15, actionProb: 0.25, photoEveryMin: 4, workers: WORKERS, bursts: bursts.map((b) => (b - T0) / 1000), finalS: (finalAt - T0) / 1000,
    limitsNote: 'Límites por IP desactivados: todos los usuarios simulados salen de 127.0.0.1 (el límite por persona y la cola de contraseñas siguen activos)' },
  machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), os: `${os.type()} ${os.release()}`, node: process.version, sqlite },
  setup: { registrations: regMs.length, regP50: pct(regMs, 0.5), regP95: pct(regMs, 0.95) },
  events, propagation: parts.flatMap((p) => p.propagation).sort((a, b) => a[0] - b[0]),
  server: metrics.slice(metricsFrom).map((m) => ({ ...m, t: m.t - T0 })),
  errors: parts.flatMap((p) => p.errors).slice(0, 40), notReady: parts.reduce((s, p) => s + p.notReady, 0), rejected: parts.reduce((s, p) => s + p.rejected, 0),
  busy: parts.reduce((s, p) => s + (p.busy || 0), 0),
  clientLag: parts.map((p) => ({ p99: p.clientLagP99, max: p.clientLagMax })),
  integrity: {
    users: finals.length, failedUsers: finals.filter((f) => f.failed).length, failures: finals.filter((f) => f.failed).map((f) => f.failed).slice(0, 10),
    matching: finals.filter((f) => !f.failed && truth[f.projectId] === f.digest).length,
    commentsPosted: posted.length, commentsLost: posted.filter(([t, c]) => !comments.has(`${t}|${c}`)).length,
    docs: counts, filesOnDisk: serverFiles, dbMB: +(fs.statSync(dbFile).size / 2 ** 20).toFixed(1), filesMB: +(dirSize(path.join(dataDir, 'files')) / 2 ** 20).toFixed(0),
  },
  phones: Array.isArray(phones) ? phones.map(({ shot, ...p }) => p) : phones,
  shot: Array.isArray(phones) ? phones.find((p) => p.shot)?.shot || null : null,
};
function pct(list, p) {
  const s = [...list].sort((a, b) => a - b);
  return +(s[Math.min(s.length - 1, Math.floor(p * s.length))] || 0).toFixed(1);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(result));
log(`resultados en ${OUT} · ${events.length} peticiones · coinciden ${result.integrity.matching}/${finals.length} · comentarios perdidos ${result.integrity.commentsLost}/${posted.length}`);
srv.send('stop');
for (const { w } of workers) w.kill();
fs.rmSync(dataDir, { recursive: true, force: true });
process.exit(0);
