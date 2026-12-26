// Seguridad del servidor (auditoría nº 237): rutas de archivos, IP real tras un proxy, intentos de contraseña, límites y registros.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';

const PW = 'clave-de-prueba-1';
const logs = [];
let server, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-seg-'));
  server = createApp({ dataDir, trustProxy: true, ipLimit: 40, log: (m) => logs.push(m) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});
const post = (url, body, { token, ip = '10.1.1.1' } = {}) =>
  fetch(base + url, { method: 'POST', headers: { 'X-Forwarded-For': ip, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const register = async (email) => (await post('/api/register', { email, name: 'Prueba', password: PW })).json();

test('solo se sirven los archivos de la app: con «..%2f» no se sale de sus carpetas', async () => {
  for (const p of ['/js/..%2fserver%2fapp.js', '/js/..%2fpackage.json', '/css/..%2f.git%2fHEAD', '/js/..%2fdata%2fobraplan.db', '/js/..%2f..%2f..%2fetc%2fpasswd', '/js/%2e%2e%2fserver%2findex.js', '/js/app.js%00.png']) {
    assert.equal((await fetch(base + p)).status, 404, p);
  }
  assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 400, 'dirección mal codificada');
  assert.equal((await fetch(`${base}/js/app.js`)).status, 200);
  for (const p of ['/', '/server/app.js', '/package.json', '/una/ruta']) assert.match(await (await fetch(base + p)).text(), /<title>PlanMark/, p);
});

test('cada archivo de la app sale con su tipo: con «nosniff», el navegador rechaza un módulo o un wasm sin él (nº 266)', async () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const files = ['index.html', 'manifest.webmanifest', 'sw.js', ...['css', 'js', 'icons', 'vendor', 'tutoriales'].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => `${d}/${f}`))];
  const oneOfEach = new Map(files.filter((f) => /\.\w+$/.test(f) && !f.endsWith('.md')).map((f) => [path.extname(f), f]));
  assert.ok(oneOfEach.size > 8);
  for (const [ext, f] of oneOfEach) {
    const type = (await fetch(`${base}/${f}`)).headers.get('content-type');
    assert.notEqual(type, 'application/octet-stream', f);
    if (/^\.m?js$/.test(ext)) assert.match(type, /^text\/javascript/, f);
  }
});

test('cabeceras de seguridad en la página y en la API', async () => {
  const h = (await fetch(base, { headers: { 'X-Forwarded-Proto': 'https' } })).headers;
  assert.match(h.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.equal(h.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(h.get('strict-transport-security'), /max-age=\d+/);
  assert.equal((await fetch(`${base}/api/health`)).headers.get('x-content-type-options'), 'nosniff');
});

test('inventar direcciones en X-Forwarded-For no salta el límite de intentos', async () => {
  const app = createApp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-xff-')), trustProxy: true, ipLimit: 3 });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const codes = [];
  for (let i = 0; i < 5; i++) {
    codes.push((await fetch(`http://127.0.0.1:${app.address().port}/api/login`, { method: 'POST', headers: { 'X-Forwarded-For': `1.2.3.${i}, 9.9.9.9` }, body: JSON.stringify({ email: `x${i}@x.test`, password: 'x' }) })).status);
  }
  await new Promise((r) => app.close(r));
  assert.deepEqual(codes, [401, 401, 401, 429, 429]);
});

test('probar contraseñas se bloquea: a la vez al entrar y con una sesión robada', async () => {
  const { token } = await register('fuerza@x.test');
  const at = (await Promise.all(Array.from({ length: 14 }, (_, i) => post('/api/login', { email: 'fuerza@x.test', password: `mala${i}` }, { ip: `10.2.0.${i}` })))).map((r) => r.status);
  assert.equal(at.filter((s) => s === 401).length, 8, 'aunque lleguen todas a la vez, solo 8 intentos');
  const me = [];
  for (let i = 0; i < 10; i++) me.push((await post('/api/me/password', { current: `mala${i}`, password: 'otra-clave-99' }, { token })).status);
  assert.deepEqual(me, [...Array(8).fill(403), 429, 429]);
  assert.ok(logs.some((l) => l.startsWith('seguridad: contraseña incorrecta')), 'los fallos quedan registrados');
  assert.ok(!logs.some((l) => l.includes('fuerza@x.test')), 'sin el email completo');
});

test('contraseñas antiguas siguen valiendo y se renuevan con el coste actual al entrar', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  await register('antigua@x.test');
  const db = new DatabaseSync(path.join(dataDir, 'obraplan.db'));
  const salt = crypto.randomBytes(16);
  db.prepare('UPDATE users SET pass = ? WHERE email = ?').run(`scrypt$${salt.toString('hex')}$${crypto.scryptSync(PW, salt, 64).toString('hex')}`, 'antigua@x.test');
  assert.equal((await post('/api/login', { email: 'antigua@x.test', password: PW })).status, 200);
  assert.match(db.prepare('SELECT pass FROM users WHERE email = ?').get('antigua@x.test').pass, /^scrypt\$16384\$8\$5\$/);
  db.close();
  assert.equal((await post('/api/login', { email: 'antigua@x.test', password: PW })).status, 200);
  assert.equal((await post('/api/login', { email: 'antigua@x.test', password: 'otra' })).status, 401);
});

test('cuerpos enormes o mal formados no cuestan memoria ni rompen la sincronización', async () => {
  const big = await post('/api/login', JSON.stringify({ email: 'a@x.test', password: 'x'.repeat(400000) })).then((r) => r.status, () => 'cortada');
  assert.ok(big === 413 || big === 'cortada', String(big));
  assert.equal((await post('/api/login', 'null')).status, 400);
  const { token } = await register('sync@x.test');
  const sync = async (changes) => (await post('/api/sync', { changes, cursors: {} }, { token })).status;
  assert.equal(await sync([{ store: 'projects', id: 'ps1', op: 'put', data: { name: 'P' } }, { store: 'tasks', id: 'ts1', projectId: 'ps1', op: 'put', data: { comments: 5, activity: [null] } }]), 200);
  assert.equal(await sync([{ store: 'tasks', id: 'ts1', projectId: 'ps1', op: 'put', data: { comments: [{ id: 'c', at: 1, text: 'hola' }] } }]), 200, 'antes: error 500 para siempre en esa tarea');
});
