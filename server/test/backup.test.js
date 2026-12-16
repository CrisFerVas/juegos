// Copias de seguridad en la nube (nº 209): incrementales, por usuario, con historial y límite de espacio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../app.js';

let server, base, dataDir;
const QUOTA = 1024 * 1024; // 1 MB para probar el límite

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-backup-'));
  server = createApp({ dataDir, ipLimit: 1000, backupQuota: QUOTA });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function call(method, url, { token, body, raw, headers = {} } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
const register = async (email) => (await call('POST', '/api/register', { body: { email, name: email, password: 'contraseña-segura' } })).body.token;
const snap = (files, name = 'Obra') => ({
  format: 'obraplan-drive', version: 1, exportedAt: new Date().toISOString(),
  stores: { projects: [{ id: 'p1', name }], tasks: [{ id: 't1', projectId: 'p1', title: 'Tarea' }], files: files.map(([id, size]) => ({ id, projectId: 'p1', name: `${id}.jpg`, size, hasBlob: true })) },
});

let ana, ben;

test('copia completa: comprueba, sube solo lo que falta, guarda y restaura', async () => {
  ana = await register('ana@x.test');
  ben = await register('ben@x.test');
  const files = [['f1', 5], ['f2', 3]];
  const check = await call('POST', '/api/backups/check', { token: ana, body: { files: files.map(([id, size]) => ({ id, size })) } });
  assert.deepEqual(check.body.missing, ['f1', 'f2']);
  // Sin los archivos, la copia se rechaza (no se podría restaurar entera)
  const early = await call('POST', '/api/backups', { token: ana, body: snap(files) });
  assert.equal(early.status, 409);
  assert.deepEqual(early.body.missing, ['f1', 'f2']);
  assert.equal((await call('PUT', '/api/backups/files/f1', { token: ana, raw: Buffer.from('hola!') })).status, 200);
  assert.equal((await call('PUT', '/api/backups/files/f2', { token: ana, raw: Buffer.from('abc') })).status, 200);
  const made = await call('POST', '/api/backups', { token: ana, body: snap(files) });
  assert.equal(made.status, 201);
  assert.equal(made.body.backup.files, 2);
  assert.equal(made.body.backup.projects, 1);
  assert.equal(made.body.backup.filesBytes, 8);

  const list = await call('GET', '/api/backups', { token: ana });
  assert.equal(list.body.backups.length, 1);
  assert.equal(list.body.used, 8);
  const data = await call('GET', `/api/backups/${made.body.backup.id}`, { token: ana });
  assert.equal(data.body.stores.projects[0].name, 'Obra');
  assert.equal((await call('GET', '/api/backups/files/f1', { token: ana })).body.toString(), 'hola!');

  // Segunda copia: los archivos ya están, no hay que volver a subirlos
  const again = await call('POST', '/api/backups/check', { token: ana, body: { files: [{ id: 'f1', size: 5 }, { id: 'f2', size: 3 }, { id: 'f3', size: 9 }] } });
  assert.deepEqual(again.body.missing, ['f3']);
});

test('cada usuario solo ve y descarga sus copias', async () => {
  const mine = (await call('GET', '/api/backups', { token: ana })).body.backups[0];
  assert.equal((await call('GET', '/api/backups', { token: ben })).body.backups.length, 0);
  assert.equal((await call('GET', `/api/backups/${mine.id}`, { token: ben })).status, 404);
  assert.equal((await call('GET', '/api/backups/files/f1', { token: ben })).status, 404);
  assert.equal((await call('DELETE', `/api/backups/${mine.id}`, { token: ben })).status, 404);
  assert.equal((await call('GET', '/api/backups')).status, 401);
});

test('se guardan las últimas 10 copias y se borran los archivos que ya nadie usa', async () => {
  for (let i = 0; i < 11; i++) {
    const r = await call('POST', '/api/backups', { token: ana, body: snap([['f1', 5]], `Obra ${i}`) });
    assert.equal(r.status, 201);
  }
  const list = (await call('GET', '/api/backups', { token: ana })).body;
  assert.equal(list.backups.length, 10);
  assert.equal(list.backups[0].projects, 1);
  // La copia más antigua (la única que usaba f2) se borró; f2 queda huérfano pero se conserva una hora (puede ser de una copia
  // que se está subiendo). Al borrar una copia a mano sí se limpia.
  for (const b of list.backups) assert.equal((await call('DELETE', `/api/backups/${b.id}`, { token: ana })).status, 200);
  const empty = (await call('GET', '/api/backups', { token: ana })).body;
  assert.equal(empty.backups.length, 0);
  assert.equal(empty.used, 0);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'backups')).flatMap((u) => fs.readdirSync(path.join(dataDir, 'backups', u))), []);
});

test('límite de espacio por usuario', async () => {
  const big = Buffer.alloc(QUOTA - 10);
  assert.equal((await call('PUT', '/api/backups/files/g1', { token: ben, raw: big })).status, 200);
  const over = await call('PUT', '/api/backups/files/g2', { token: ben, raw: Buffer.alloc(100) });
  assert.equal(over.status, 507);
  assert.match(over.body.error, /espacio/);
  // Reemplazar el mismo archivo no cuenta dos veces
  assert.equal((await call('PUT', '/api/backups/files/g1', { token: ben, raw: big })).status, 200);
});

test('datos no válidos y borrar la cuenta borra sus copias', async () => {
  assert.equal((await call('POST', '/api/backups', { token: ben, raw: '{nope', headers: { 'Content-Type': 'application/json' } })).status, 400);
  assert.equal((await call('POST', '/api/backups', { token: ben, body: { format: 'otra' } })).status, 400);
  assert.equal((await call('PUT', '/api/backups/files/..%2F..%2Fx', { token: ben, raw: 'x' })).status, 404);
  assert.equal((await call('POST', '/api/backups', { token: ben, body: snap([['g1', QUOTA - 10]]) })).status, 201);
  const me = await call('DELETE', '/api/me', { token: ben, body: { password: 'contraseña-segura' } });
  assert.equal(me.status, 200);
  assert.equal(fs.existsSync(path.join(dataDir, 'backups', 'ben')), false);
  const left = fs.readdirSync(path.join(dataDir, 'backups'));
  for (const u of left) assert.deepEqual(fs.readdirSync(path.join(dataDir, 'backups', u)), []);
});

test('copias con solo los cambios (nº 210): el servidor las aplica sobre la anterior y guarda la versión completa', async () => {
  const cara = await register('cara@x.test');
  const otro = await register('otro@x.test');
  await call('PUT', '/api/backups/files/h1', { token: cara, raw: Buffer.from('12345') });
  const full = snap([['h1', 5]]);
  full.stores.tasks.push({ id: 't2', projectId: 'p1', title: 'Otra' });
  const first = (await call('POST', '/api/backups', { token: cara, body: full })).body.backup;
  assert.equal(first.changes, null, 'la primera es completa');
  const delta = { format: 'obraplan-delta', version: 1, base: first.id, exportedAt: new Date().toISOString(),
    put: { tasks: [{ id: 't1', projectId: 'p1', title: 'Cambiada' }, { id: 't3', projectId: 'p1', title: 'Nueva' }] }, del: { tasks: ['t2'] }, prefs: { version: 1, local: {} } };
  const made = await call('POST', '/api/backups', { token: cara, body: delta });
  assert.equal(made.status, 201);
  assert.equal(made.body.backup.changes, 4);
  assert.equal(made.body.backup.files, 1, 'los archivos de la anterior siguen en la copia');
  const data = (await call('GET', `/api/backups/${made.body.backup.id}`, { token: cara })).body;
  assert.equal(data.format, 'obraplan-drive');
  assert.deepEqual(data.stores.tasks.map((t) => `${t.id}:${t.title}`).sort(), ['t1:Cambiada', 't3:Nueva']);
  assert.equal(data.stores.projects[0].name, 'Obra');
  assert.deepEqual(data.prefs, { version: 1, local: {} });
  // La anterior sigue intacta (cada versión se restaura sola)
  assert.equal((await call('GET', `/api/backups/${first.id}`, { token: cara })).body.stores.tasks.length, 2);
  // Base que no existe o de otro usuario: hay que mandar la copia completa
  for (const [token, base] of [[cara, '00000000-0000-4000-8000-000000000000'], [otro, first.id]]) {
    const r = await call('POST', '/api/backups', { token, body: { ...delta, base } });
    assert.equal(r.status, 409);
    assert.equal(r.body.needFull, true);
  }
  // Un archivo nuevo que aún no se subió
  const withFile = await call('POST', '/api/backups', { token: cara, body: { ...delta, base: first.id, put: { files: [{ id: 'h2', projectId: 'p1', size: 3, hasBlob: true }] }, del: {} } });
  assert.equal(withFile.status, 409);
  assert.deepEqual(withFile.body.missing, ['h2']);
  // Almacenes con nombres raros se ignoran
  const odd = await call('POST', '/api/backups', { token: cara, body: { ...delta, base: first.id, put: { __proto__x: [{ id: 'a' }], 'Malo!': [{ id: 'b' }] }, del: {} } });
  assert.equal(odd.status, 201);
});

test('historial: se guardan las 10 últimas y la última de cada día del último mes', async () => {
  const dan = await register('dan@x.test');
  for (let i = 0; i < 4; i++) assert.equal((await call('POST', '/api/backups', { token: dan, body: snap([], `Obra ${i}`) })).status, 201);
  // Estas 4 pasan a ser de otros días: hace 40 días, dos del mismo día hace 20 y una de hace 5
  const day = Math.floor(Date.now() / 86400000);
  const at = (d, h) => (day - d) * 86400000 + h * 3600000;
  const db = new DatabaseSync(path.join(dataDir, 'obraplan.db'));
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get('dan@x.test').id;
  const oldest = db.prepare('SELECT id FROM backups WHERE user_id = ? ORDER BY created_at ASC LIMIT 4').all(user).map((r) => r.id);
  const times = [at(40, 12), at(20, 11), at(20, 12), at(5, 12)];
  oldest.forEach((id, i) => db.prepare('UPDATE backups SET created_at = ? WHERE id = ?').run(times[i], id));
  db.close();
  // 11 copias de hoy (cada copia nueva poda el historial)
  for (let i = 0; i < 11; i++) assert.equal((await call('POST', '/api/backups', { token: dan, body: snap([], `Hoy ${i}`) })).status, 201);
  const list = (await call('GET', '/api/backups', { token: dan })).body;
  assert.equal(list.days, 30);
  const kept = list.backups.map((b) => b.createdAt);
  assert.equal(kept.length, 12, '10 recientes + la de hace 5 días + la última del día de hace 20');
  assert.ok(kept.includes(times[3]) && kept.includes(times[2]));
  assert.ok(!kept.includes(times[1]) && !kept.includes(times[0]));
});
