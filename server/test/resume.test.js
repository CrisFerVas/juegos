// Subidas por bloques que se reanudan y fusión de metrados (nº 281)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';

let server, base, dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-resume-'));
  server = createApp({ dataDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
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
  return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}

const register = async (email, name = email.split('@')[0]) =>
  (await call('POST', '/api/register', { body: { email, name, password: 'contraseña-segura' } })).body;
const sync = (token, changes = [], cursors = {}) => call('POST', '/api/sync', { token, body: { changes, cursors } });
const put = (store, id, projectId, data, rev = Date.now()) => ({ store, id, projectId, op: 'put', rev, data: { id, projectId, ...data } });

test('subida reanudable por bloques (/api/files/:id/part) con verificación de offset y descarga exacta', async () => {
  const ana = await register('ana-chunk@obra.pe', 'Ana');
  const pid = 'proj-chunk-1';
  const fid = 'file-chunk-1';
  const payload = crypto.randomBytes(300 * 1024); // 300 KB en 3 bloques
  const chunk1 = payload.subarray(0, 100 * 1024);
  const chunk2 = payload.subarray(100 * 1024, 220 * 1024);
  const chunk3 = payload.subarray(220 * 1024);

  assert.equal((await sync(ana.token, [
    put('projects', pid, pid, { name: 'Obra Bloques' }),
    put('files', fid, pid, { name: 'plano.pdf', type: 'application/pdf', size: payload.length }),
  ])).status, 200);

  // Offset inicial es 0
  const init = await call('GET', `/api/files/${fid}/part`, { token: ana.token, headers: { 'X-Project-Id': pid, 'X-Upload-Total': String(payload.length) } });
  assert.equal(init.status, 200);
  assert.equal(init.body.offset, 0);

  // Bloque 1
  const r1 = await call('PATCH', `/api/files/${fid}/part`, {
    token: ana.token,
    raw: chunk1,
    headers: { 'X-Project-Id': pid, 'X-Upload-Offset': '0', 'X-Upload-Total': String(payload.length) },
  });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.complete, false);
  assert.equal(r1.body.offset, chunk1.length);

  // Desfase de offset (simula reintento duplicado tras corte de red): responde 409 con el offset actual
  const mismatch = await call('PATCH', `/api/files/${fid}/part`, {
    token: ana.token,
    raw: chunk1,
    headers: { 'X-Project-Id': pid, 'X-Upload-Offset': '0', 'X-Upload-Total': String(payload.length) },
  });
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.body.offset, chunk1.length);

  // Reanudar con bloque 2 y bloque 3
  const r2 = await call('PATCH', `/api/files/${fid}/part`, {
    token: ana.token,
    raw: chunk2,
    headers: { 'X-Project-Id': pid, 'X-Upload-Offset': String(chunk1.length), 'X-Upload-Total': String(payload.length) },
  });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.complete, false);
  assert.equal(r2.body.offset, chunk1.length + chunk2.length);

  const r3 = await call('PATCH', `/api/files/${fid}/part`, {
    token: ana.token,
    raw: chunk3,
    headers: { 'X-Project-Id': pid, 'X-Upload-Offset': String(chunk1.length + chunk2.length), 'X-Upload-Total': String(payload.length) },
  });
  assert.equal(r3.status, 200);
  assert.equal(r3.body.complete, true);
  assert.equal(r3.body.size, payload.length);

  // El archivo final se descarga idéntico byte a byte
  const down = await call('GET', `/api/files/${fid}`, { token: ana.token });
  assert.equal(down.status, 200);
  assert.equal(Buffer.compare(down.body, payload), 0);
});

test('metrados sin conexión: fusiona avances simultáneos sin pérdida y respeta desmarcado intencional', async () => {
  const ana = await register('ana-run@obra.pe', 'Ana');
  const ben = await register('ben-run@obra.pe', 'Ben');
  const pid = 'proj-run-1';
  const rid = 'run-1';
  const pts = [[0.1, 0.2], [0.9, 0.2]];

  // Ana crea proyecto y recorrido base, e invita a Ben como miembro
  await sync(ana.token, [
    put('projects', pid, pid, { name: 'Obra Metrados' }, 100),
    put('markups', rid, pid, { type: 'run', sheetId: 's1', itemId: 'i1', points: pts, done: [] }, 100),
  ]);
  const inv = await call('POST', `/api/projects/${pid}/access`, { token: ana.token, body: { email: 'ben-run@obra.pe', role: 'miembro' } });
  await call('POST', `/api/invite/${inv.body.token}/accept`, { token: ben.token });

  // Ambos sincronizan al mismo punto inicial (cursor c0)
  const sAna0 = await sync(ana.token, [], {});
  const sBen0 = await sync(ben.token, [], {});
  const c0Ana = sAna0.body.cursors;
  const c0Ben = sBen0.body.cursors;

  // Sin conexión: Ben pinta [0.4, 0.8] y Ana pinta [0.0, 0.4]
  const sBen1 = await sync(ben.token, [
    put('markups', rid, pid, { type: 'run', sheetId: 's1', itemId: 'i1', points: pts, done: [{ a: 0.4, b: 0.8, at: 200, by: 'Ben' }] }, 200),
  ], c0Ben);
  assert.equal(sBen1.status, 200);

  // Ana sincroniza después con su cursor antiguo c0Ana → el servidor detecta concurrencia y fusiona ambos tramos
  const sAna1 = await sync(ana.token, [
    put('markups', rid, pid, { type: 'run', sheetId: 's1', itemId: 'i1', points: pts, done: [{ a: 0.0, b: 0.4, at: 210, by: 'Ana' }] }, 210),
  ], c0Ana);
  assert.equal(sAna1.status, 200);
  const merged = sAna1.body.changes.find((c) => c.id === rid)?.data;
  assert.ok(merged, 'debe devolver el recorrido fusionado');
  const totalMerged = merged.done.reduce((s, d) => s + (d.b - d.a), 0);
  assert.ok(Math.abs(totalMerged - 0.8) < 1e-3, `esperaba 0.8 ejecutado, obtuvo ${totalMerged}: ${JSON.stringify(merged.done)}`);
  assert.ok(merged.done.some((d) => d.by === 'Ana') && merged.done.some((d) => d.by === 'Ben'));

  // Ahora Ana YA vio la versión fusionada (usa c1Ana) y quita intencionalmente el tramo de Ben
  const c1Ana = sAna1.body.cursors;
  const sAna2 = await sync(ana.token, [
    put('markups', rid, pid, { type: 'run', sheetId: 's1', itemId: 'i1', points: pts, done: [{ a: 0.0, b: 0.4, at: 210, by: 'Ana' }] }, 300),
  ], c1Ana);
  assert.equal(sAna2.status, 200);

  // Ben sincroniza y debe recibir solo [0.0, 0.4] (sin resucitar el tramo quitado)
  const sBen2 = await sync(ben.token, [], sBen1.body.cursors);
  const afterUnpaint = sBen2.body.changes.find((c) => c.id === rid)?.data;
  assert.ok(afterUnpaint);
  assert.equal(afterUnpaint.done.length, 1);
  assert.equal(afterUnpaint.done[0].a, 0);
  assert.equal(afterUnpaint.done[0].b, 0.4);
});

test('subida por bloques: ni se mezclan dos envíos a la vez, ni se da por subido lo que no está entero', async () => {
  const ana = await register('ana-lock@obra.pe', 'Ana');
  const pid = 'proj-lock-1', fid = 'file-lock-1';
  const payload = crypto.randomBytes(400 * 1024);
  await sync(ana.token, [put('projects', pid, pid, { name: 'Obra' }), put('files', fid, pid, { name: 'a.jpg', type: 'image/jpeg', size: payload.length })]);
  const head = (offset, total = payload.length) => ({ 'X-Project-Id': pid, 'X-Upload-Offset': String(offset), 'X-Upload-Total': String(total) });
  const patch = (raw, offset, total) => call('PATCH', `/api/files/${fid}/part`, { token: ana.token, raw, headers: head(offset, total) });
  // El mismo bloque dos veces a la vez (reintento con el primero aún en camino): entra uno solo
  const both = await Promise.all([patch(payload.subarray(0, 200 * 1024), 0), patch(payload.subarray(0, 200 * 1024), 0)]);
  assert.equal(both.filter((r) => r.status === 200).length, 1, JSON.stringify(both.map((r) => r.status)));
  assert.ok(both.some((r) => r.status === 503 || r.status === 409));
  const state = () => call('GET', `/api/files/${fid}/part`, { token: ana.token, headers: head(0) }).then((r) => r.body);
  assert.deepEqual(await state(), { offset: 200 * 1024, complete: false });
  // Otro contenido (otro tamaño) no continúa sobre lo de este
  assert.equal((await call('GET', `/api/files/${fid}/part`, { token: ana.token, headers: head(0, 999) })).body.offset, 0);
  assert.equal((await patch(Buffer.alloc(300 * 1024), 200 * 1024)).status, 413); // más de lo que falta
  // Todos los bytes recibidos, pero sin cerrar (el servidor se reinició justo ahí): no cuenta como completo y se cierra al seguir
  const part = path.join(dataDir, 'files', pid, `${fid}.${payload.length}.resume`);
  fs.writeFileSync(part, payload);
  assert.deepEqual(await state(), { offset: payload.length, complete: false });
  assert.equal((await patch(Buffer.alloc(0), payload.length)).body.complete, true);
  assert.deepEqual(await state(), { offset: payload.length, complete: true }); // si solo se perdió la respuesta, no se repite
  assert.equal(Buffer.compare((await call('GET', `/api/files/${fid}`, { token: ana.token })).body, payload), 0);
  // Quien no es del proyecto, no puede
  const eva = await register('eva-lock@obra.pe', 'Eva');
  assert.equal((await call('GET', `/api/files/${fid}/part`, { token: eva.token, headers: head(0) })).status, 404);
});

test('metrados: si se corta la respuesta, el tramo que uno mismo quitó después no vuelve', async () => {
  const ana = await register('ana-own@obra.pe', 'Ana');
  const pid = 'proj-own-1';
  const run = (done, rev) => put('markups', 'run-own', pid, { type: 'run', sheetId: 's1', itemId: 'i1', points: [[0, 0], [1, 0]], done }, rev);
  await sync(ana.token, [put('projects', pid, pid, { name: 'Obra' }, 100), run([], 100)]);
  const { cursors } = (await sync(ana.token)).body;
  await sync(ana.token, [run([{ a: 0, b: 0.5, at: 1, by: 'Ana' }], 200)], cursors); // la respuesta se pierde: sigue con el cursor de antes
  await sync(ana.token, [run([], 300)], cursors);
  const got = (await sync(ana.token)).body.changes.find((c) => c.id === 'run-own').data;
  assert.deepEqual(got.done, []);
});
