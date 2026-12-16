// Robustez del servidor con muchos usuarios (nº 209): paginación de /sync, subidas cortadas, IP tras un proxy, CORS,
// límites y errores al enviar archivos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { createApp } from '../app.js';

let server, base, dataDir, port;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-robust-'));
  // Restos de una subida a medias de un arranque anterior: se borran al arrancar
  fs.mkdirSync(path.join(dataDir, 'files', 'pX'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'files', 'pX', 'f1.abc.part'), 'resto');
  server = createApp({ dataDir, ipLimit: 5, trustProxy: true, corsOrigins: 'https://app.example' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function call(method, url, { token, body, headers = {}, raw } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
let n = 0;
async function register(ip) {
  const i = ++n;
  return (await call('POST', '/api/register', { headers: { 'X-Forwarded-For': ip || `10.0.0.${i}` }, body: { email: `r${i}@x.test`, name: 'R', password: 'contraseña-segura' } })).body;
}

test('al arrancar se borran las subidas que quedaron a medias', () => {
  assert.equal(fs.existsSync(path.join(dataDir, 'files', 'pX', 'f1.abc.part')), false);
});

test('tras un proxy, el límite de intentos es por la IP real de cada usuario (no la del proxy)', async () => {
  // 6 personas distintas tras el mismo proxy: antes compartían IP y la 6.ª quedaba bloqueada (límite 5 en esta prueba)
  for (let i = 0; i < 6; i++) assert.ok((await register(`192.168.1.${i + 1}`)).token, `registro ${i}`);
  // La misma IP sí se limita
  const ip = '172.16.0.9';
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await call('POST', '/api/login', { headers: { 'X-Forwarded-For': ip }, body: { email: 'nadie@x.test', password: 'x' } })).status);
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429]);
});

test('/sync envía los cambios por páginas y un dispositivo nuevo recibe todo', async () => {
  const { token } = await register();
  const changes = [{ store: 'projects', id: 'pg1', op: 'put', rev: 1, data: { id: 'pg1', name: 'Grande' } }];
  for (let i = 0; i < 4500; i++) changes.push({ store: 'markups', id: `m${i}`, projectId: 'pg1', op: 'put', rev: 1, data: { type: 'pen', i } });
  assert.equal((await call('POST', '/api/sync', { token, body: { changes, cursors: {} } })).status, 200);
  let cursors = {}, got = new Set(), pages = 0, res;
  do {
    res = (await call('POST', '/api/sync', { token, body: { changes: [], cursors } })).body;
    assert.ok(res.changes.length <= 2000, 'como mucho 2000 por respuesta');
    res.changes.forEach((c) => got.add(`${c.store}:${c.id}`));
    cursors = res.cursors;
    pages++;
  } while (res.more && pages < 10);
  assert.equal(pages, 3);
  assert.equal(got.size, 4501);
  // Ya al día: nada más que enviar
  const after = (await call('POST', '/api/sync', { token, body: { changes: [], cursors } })).body;
  assert.equal(after.changes.length, 0);
  assert.equal(after.more, undefined);
});

test('una subida cortada a medias no deja archivos abiertos ni restos y el servidor sigue respondiendo', async () => {
  const { token } = await register();
  await call('POST', '/api/sync', { token, body: { changes: [{ store: 'projects', id: 'pu1', op: 'put', rev: 1, data: { id: 'pu1', name: 'P' } }], cursors: {} } });
  // Petición que anuncia 10 MB, envía 64 KB y corta la conexión (como un teléfono que pierde la señal)
  await new Promise((resolve) => {
    const sock = net.connect(port, '127.0.0.1', () => {
      sock.write(`PUT /api/files/fcut HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\nX-Project-Id: pu1\r\nContent-Length: 10485760\r\n\r\n`);
      sock.write(Buffer.alloc(65536));
      setTimeout(() => sock.destroy(), 150);
      setTimeout(resolve, 400);
    });
  });
  const dir = path.join(dataDir, 'files', 'pu1');
  const left = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  assert.deepEqual(left, [], 'sin .part ni archivo a medias');
  assert.equal((await call('GET', '/api/health')).status, 200);
  // Y una subida completa sí funciona
  const ok = await call('PUT', '/api/files/fok', { token, raw: Buffer.from('hola'), headers: { 'X-Project-Id': 'pu1', 'Content-Type': 'application/octet-stream' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.size, 4);
});

test('un archivo que falla al leerse no tumba el servidor', async () => {
  const { token } = await register();
  await call('POST', '/api/sync', {
    token,
    body: {
      changes: [
        { store: 'projects', id: 'pe1', op: 'put', rev: 1, data: { id: 'pe1', name: 'P' } },
        { store: 'files', id: 'fdir', projectId: 'pe1', op: 'put', rev: 1, data: { name: 'x.pdf', type: 'text/html\r\nX-Evil: 1' } },
      ],
      cursors: {},
    },
  });
  // El «archivo» es una carpeta: leerlo da error (EISDIR) a mitad de respuesta
  fs.mkdirSync(path.join(dataDir, 'files', 'pe1', 'fdir'), { recursive: true });
  await fetch(`${base}/api/files/fdir`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.arrayBuffer()).catch(() => null);
  assert.equal((await call('GET', '/api/health')).status, 200);
  // Tipo raro (con saltos de línea) → se sirve como binario genérico y sin ejecutar nada
  fs.rmSync(path.join(dataDir, 'files', 'pe1', 'fdir'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'files', 'pe1', 'fdir'), '<script>alert(1)</script>');
  const r = await call('GET', '/api/files/fdir', { token });
  assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
});

test('CORS: la app en otra dirección permitida puede usar la API; otras no', async () => {
  const pre = await fetch(`${base}/api/backups`, { method: 'OPTIONS', headers: { Origin: 'https://app.example', 'Access-Control-Request-Method': 'PUT' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://app.example');
  assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
  const other = await fetch(`${base}/api/health`, { headers: { Origin: 'https://malo.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('límite general de peticiones por IP', async () => {
  const small = createApp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-rl-')), apiLimit: 3 });
  await new Promise((r) => small.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${small.address().port}/api/health`;
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await fetch(url)).status);
  await new Promise((r) => small.close(r));
  assert.deepEqual(codes, [200, 200, 200, 429]);
});

test('las sesiones se guardan con hash (nº 211): una base de datos robada no sirve para entrar', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const login = await call('POST', '/api/register', { body: { email: 'hash@x.test', name: 'Hash', password: 'contraseña-segura' } });
  const token = login.body.token;
  const db = new DatabaseSync(path.join(dataDir, 'obraplan.db'));
  const stored = db.prepare("SELECT s.token FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = 'hash@x.test'").all().map((r) => r.token);
  db.close();
  assert.equal(stored.length, 1);
  assert.notEqual(stored[0], token, 'no se guarda el token');
  assert.equal((await call('GET', '/api/me', { token })).status, 200);
  assert.equal((await call('GET', '/api/me', { token: stored[0] })).status, 401, 'con el valor guardado no se entra');
  // La lista de sesiones y cerrar las demás siguen funcionando
  const second = (await call('POST', '/api/login', { body: { email: 'hash@x.test', password: 'contraseña-segura' } })).body.token;
  const list = (await call('GET', '/api/me/sessions', { token })).body.sessions;
  assert.equal(list.length, 2);
  assert.equal(list.filter((s) => s.current).length, 1);
  assert.equal((await call('DELETE', '/api/me/sessions/others', { token })).status, 200);
  assert.equal((await call('GET', '/api/me', { token: second })).status, 401);
  assert.equal((await call('GET', '/api/me', { token })).status, 200);
});

test('una base de datos antigua (tokens sin hash) se convierte al abrir sin cerrar las sesiones', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-old-'));
  const old = createApp({ dataDir: dir });
  await new Promise((r) => old.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${old.address().port}`;
  const reg = await (await fetch(`${url}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'vieja@x.test', name: 'V', password: 'contraseña-segura' }) })).json();
  await new Promise((r) => old.close(r));
  // Como la dejaba la versión anterior: el token tal cual y user_version 0
  const db = new DatabaseSync(path.join(dir, 'obraplan.db'));
  db.prepare('UPDATE sessions SET token = ?').run(reg.token);
  db.exec('PRAGMA user_version = 0');
  db.close();
  const again = createApp({ dataDir: dir });
  await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const me = await fetch(`http://127.0.0.1:${again.address().port}/api/me`, { headers: { Authorization: `Bearer ${reg.token}` } });
  assert.equal(me.status, 200, 'la sesión sigue abierta');
  await new Promise((r) => again.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('copia diaria de la base de datos en un hilo aparte (nº 211)', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { snapshotNow } = await import('../snapshot.js');
  const dest = await snapshotNow(dataDir, { keep: 2 });
  assert.ok(dest && fs.existsSync(dest));
  const copy = new DatabaseSync(dest);
  assert.ok(copy.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'hash@x.test'").get().n === 1, 'la copia tiene los datos');
  copy.close();
  assert.equal(await snapshotNow(dataDir, { keep: 2 }), null, 'una sola por día');
  // Se guardan solo las últimas `keep`
  const dir = path.dirname(dest);
  for (const d of ['2020-01-01', '2020-01-02', '2020-01-03']) fs.writeFileSync(path.join(dir, `obraplan-${d}.db`), '');
  fs.rmSync(dest);
  await snapshotNow(dataDir, { keep: 2 });
  assert.deepEqual(fs.readdirSync(dir).sort(), ['obraplan-2020-01-03.db', path.basename(dest)]);
});
