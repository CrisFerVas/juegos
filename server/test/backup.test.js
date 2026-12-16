// Copias de seguridad en la nube (nº 209): incrementales, por usuario, con historial y límite de espacio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
