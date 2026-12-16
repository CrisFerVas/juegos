// Prueba de carga del servidor (nº 209): muchos usuarios a la vez iniciando sesión, subiendo cambios y sincronizando.
// Uso: node scripts/carga.mjs [usuarios=200] [tareas por usuario=100]
// Arranca un servidor de prueba en una carpeta temporal (no toca ./data) y muestra tiempos de respuesta (mediana y p95).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';

const USERS = Number(process.argv[2]) || 200;
const TASKS = Number(process.argv[3]) || 100;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-carga-'));
const server = createApp({ dataDir, ipLimit: 1e9, apiLimit: 1e9 }) // todos los usuarios simulados vienen de la misma IP;
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const call = async (method, url, { token, body } = {}) => {
  const t = performance.now();
  const res = await fetch(base + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${json?.error || ''}`);
  return { json, ms: performance.now() - t };
};
const stats = (name, list) => {
  const s = [...list].sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(0);
  console.log(`${name.padEnd(34)} n=${String(s.length).padStart(5)}  mediana ${at(0.5).padStart(5)} ms  p95 ${at(0.95).padStart(5)} ms  máx ${at(0.999).padStart(5)} ms`);
};
// Retardo del bucle de eventos: si el servidor se bloquea (p. ej. cálculo de contraseñas síncrono), sube mucho
let lagMax = 0;
let last = performance.now();
const lag = setInterval(() => {
  const now = performance.now();
  lagMax = Math.max(lagMax, now - last - 20);
  last = now;
}, 20);

const t0 = performance.now();
const reg = await Promise.all(Array.from({ length: USERS }, (_, i) =>
  call('POST', '/api/register', { body: { email: `u${i}@carga.test`, name: `Usuario ${i}`, password: 'contraseña-segura' } })));
stats('Registro (simultáneo)', reg.map((r) => r.ms));
const logins = await Promise.all(Array.from({ length: USERS }, (_, i) =>
  call('POST', '/api/login', { body: { email: `u${i}@carga.test`, password: 'contraseña-segura' } })));
stats('Inicio de sesión (simultáneo)', logins.map((r) => r.ms));
const tokens = logins.map((r) => r.json.token);

const ups = await Promise.all(tokens.map((token, i) => {
  const pid = `p${i}`;
  const changes = [{ store: 'projects', id: pid, op: 'put', rev: 1, data: { id: pid, name: `Obra ${i}` } }];
  for (let k = 0; k < TASKS; k++) changes.push({ store: 'tasks', id: `t${i}_${k}`, projectId: pid, op: 'put', rev: 1, data: { title: `Tarea ${k}`, number: k + 1, comments: [], activity: [] } });
  return call('POST', '/api/sync', { token, body: { changes, cursors: {} } });
}));
stats(`Subir proyecto + ${TASKS} tareas`, ups.map((r) => r.ms));

// Dispositivo nuevo: baja todo desde cero (paginado si el servidor lo hace)
const fresh = await Promise.all(tokens.map(async (token) => {
  let cursors = {}, n = 0, ms = 0;
  for (let i = 0; i < 50; i++) {
    const r = await call('POST', '/api/sync', { token, body: { changes: [], cursors } });
    n += r.json.changes.length;
    ms += r.ms;
    cursors = r.json.cursors;
    if (!r.json.more) break;
  }
  return { n, ms };
}));
stats('Dispositivo nuevo (descarga todo)', fresh.map((r) => r.ms));
if (fresh.some((r) => r.n < TASKS + 1)) throw new Error('Faltan datos al descargar desde cero');

// Sincronización periódica de todos a la vez (3 rondas)
const polls = [];
for (let round = 0; round < 3; round++) {
  const rs = await Promise.all(tokens.map((token, i) => call('POST', '/api/sync', { token, body: { changes: [], cursors: { [`p${i}`]: 1e12 } } })));
  polls.push(...rs.map((r) => r.ms));
}
stats('Sincronización periódica', polls);
clearInterval(lag);
console.log(`Bloqueo máximo del servidor: ${lagMax.toFixed(0)} ms · total ${((performance.now() - t0) / 1000).toFixed(1)} s · ${USERS} usuarios`);
await new Promise((r) => server.close(r));
fs.rmSync(dataDir, { recursive: true, force: true });
