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

// ---------- Muchos usuarios tras la misma IP (nº 217) ----------
async function smallApp(opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-nat-'));
  const app = createApp({ dataDir: dir, ...opts });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${app.address().port}/api`;
  const post = (p, body, token) => fetch(url + p, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const close = () => new Promise((r) => app.close(() => { fs.rmSync(dir, { recursive: true, force: true }); r(); }));
  return { url, post, close };
}

test('con sesión, el límite de peticiones es por persona: una obra entera tras la misma IP no se bloquea', async () => {
  const s = await smallApp({ apiLimit: 4, userLimit: 6, ipLimit: 100 });
  try {
    const tokens = [];
    for (let i = 0; i < 3; i++) tokens.push((await (await s.post('/register', { email: `nat${i}@x.test`, name: 'N', password: 'contraseña-segura' })).json()).token);
    // 3 personas × 5 sincronizaciones = 15 peticiones desde 127.0.0.1, muy por encima del límite sin sesión (4)
    const codes = [];
    for (const t of tokens) for (let k = 0; k < 5; k++) codes.push((await s.post('/sync', { changes: [], cursors: {} }, t)).status);
    assert.ok(codes.every((c) => c === 200), codes.join(','));
    // Una sola sesión que se pasa de su límite (6 por minuto) sí recibe 429
    assert.equal((await s.post('/sync', { changes: [], cursors: {} }, tokens[0])).status, 200);
    assert.equal((await s.post('/sync', { changes: [], cursors: {} }, tokens[0])).status, 429);
    // Inventar tokens no salta el límite por IP: cuentan contra el techo de la IP (20 × 4 = 80)
    const fake = [];
    for (let k = 0; k < 85; k++) fake.push((await s.post('/sync', {}, `falso-${k}-xxxxxxxxxxxxxxxx`)).status);
    assert.equal(fake.at(-1), 429);
    assert.ok(fake.slice(0, 60).every((c) => c === 401));
  } finally {
    await s.close();
  }
});

test('los inicios de sesión correctos no gastan los intentos de la IP; los fallidos sí', async () => {
  const t = await smallApp({ ipLimit: 3, hashSlots: 4 });
  try {
    // Límite de 3 intentos por IP: se registra 1 cuenta (gasta 1) y se entra 8 veces seguidas desde la misma IP
    assert.equal((await t.post('/register', { email: 'w@x.test', name: 'W', password: 'contraseña-segura' })).status, 201);
    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await t.post('/login', { email: 'w@x.test', password: 'contraseña-segura' })).status);
    assert.deepEqual(codes, Array(8).fill(200));
    // Los fallidos sí cuentan: con el registro ya van 1 + 2 = 3 → el siguiente es 429
    const bad = [];
    for (let i = 0; i < 3; i++) bad.push((await t.post('/login', { email: 'w@x.test', password: 'mala-contraseña' })).status);
    assert.deepEqual(bad, [401, 401, 429]);
  } finally {
    await t.close();
  }
});

test('cola de contraseñas: con demasiados inicios de sesión a la vez, el exceso recibe 503 y el resto entra', async () => {
  const s = await smallApp({ ipLimit: 1000, hashSlots: 1, hashQueue: 2 });
  try {
    assert.equal((await s.post('/register', { email: 'q@x.test', name: 'Q', password: 'contraseña-segura' })).status, 201);
    const codes = await Promise.all(Array.from({ length: 8 }, () => s.post('/login', { email: 'q@x.test', password: 'contraseña-segura' }).then((r) => r.status)));
    assert.equal(codes.filter((c) => c === 200).length >= 3, true, codes.join(','));
    assert.ok(codes.includes(503), codes.join(','));
    assert.ok(codes.every((c) => c === 200 || c === 503), codes.join(','));
    // Pasado el pico, se vuelve a entrar con normalidad
    assert.equal((await s.post('/login', { email: 'q@x.test', password: 'contraseña-segura' })).status, 200);
  } finally {
    await s.close();
  }
});

test('datos de prueba de carga (nº 217): se crean y se borran, y nunca en un servidor con cuentas reales', async () => {
  const { spawnSync } = await import('node:child_process');
  const { openStore } = await import('../store.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-k6-'));
  const admin = (...a) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('../admin.js', import.meta.url).pathname, ...a],
    { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  try {
    openStore(path.join(dir, 'obraplan.db')).close();
    const made = admin('prueba-carga', 'crear', '45');
    assert.equal(made.status, 0, made.stderr);
    const password = made.stdout.match(/^\s+(carga-\S+)\s*$/m)[1];
    // Se puede entrar con ellas y cada una ve su obra con sus 100 tareas
    const app = createApp({ dataDir: dir });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${app.address().port}/api`;
    const login = await (await fetch(`${url}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'carga41@prueba.invalid', password }) })).json();
    const sync = await (await fetch(`${url}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` }, body: JSON.stringify({ changes: [], cursors: {} }) })).json();
    assert.equal(sync.changes.filter((c) => c.store === 'tasks' && c.projectId === 'carga-obra0002').length, 100);
    await new Promise((r) => app.close(r));
    // Con una cuenta real en el servidor, se niega
    const store = openStore(path.join(dir, 'obraplan.db'));
    store.q.insertUser.run('real', 'persona@empresa.com', 'Persona', 'x', Date.now());
    store.close();
    const refused = admin('prueba-carga', 'crear', '10');
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /cuenta\(s\) reales/);
    // Borrar quita las cuentas de prueba y sus obras, y deja la real
    assert.equal(admin('prueba-carga', 'borrar').status, 0);
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'obraplan.db'), { readOnly: true });
    assert.deepEqual(db.prepare('SELECT email FROM users').all().map((r) => r.email), ['persona@empresa.com']);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM docs WHERE project_id LIKE 'carga-obra%'").get().n, 0);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
