// Tabla completa de permisos (auditoría nº 255): cada papel × cada acción, llamando a la API directamente (sin pasar por la pantalla),
// recuperar de una copia lo borrado y poner en marcha el servidor desde la copia diaria de la base de datos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { snapshotNow } from '../snapshot.js';

const boot = async (dir) => {
  const s = createApp({ dataDir: dir, ipLimit: 1000 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { s, base: `http://127.0.0.1:${s.address().port}`, stop: () => (s.closeAllConnections(), new Promise((r) => s.close(r))) };
};
let app, dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-roles-'));
  app = await boot(dir);
});
after(async () => {
  await app.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});
async function call(method, url, token, body, headers = {}, base = app.base) {
  const raw = typeof body === 'string';
  const r = await fetch(`${base}/api${url}`, { method, headers: { ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: raw ? body : body && JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
}
const reg = async (name) => (await call('POST', '/register', null, { name, email: `${name}@prueba.invalid`, password: 'contraseña-segura' })).body;
const put = (store, id, projectId, data, extra = {}) => ({ store, id, projectId, op: 'put', rev: Date.now(), data: { id, projectId, ...data }, ...extra });
const del = (store, id, projectId) => ({ store, id, projectId, op: 'del' });
const sync = async (u, ...changes) => (await call('POST', '/sync', u.token, { changes, cursors: {} })).body;
const seen = async (u, store, id) => (await sync(u)).changes.find((c) => c.store === store && c.id === id)?.data;

test('papeles × acciones: cada uno puede lo suyo y nada más', async () => {
  const people = {};
  for (const r of ['propietario', 'admin', 'miembro', 'seguidor', 'ajeno', 'victima']) people[r] = await reg(r);
  const boss = people.propietario;
  const P = 'obra';
  await sync(boss, put('projects', P, undefined, { name: 'Obra' }), put('sheets', 'plano', P, { name: 'A-1' }), put('tasks', 'tarea', P, { number: 1, title: 'De la jefa', status: 'p1', comments: [], activity: [] }), put('files', 'foto', P, { name: 'f' }));
  await call('PUT', '/files/foto', boss.token, 'bytes', { 'X-Project-Id': P });
  const join = async (who, role) => {
    const inv = await call('POST', `/projects/${P}/access`, boss.token, { email: who.user.email, role });
    assert.equal(inv.status, 201);
    assert.equal((await call('POST', `/invite/${inv.body.token}/accept`, who.token, {})).status, 200);
  };
  for (const r of ['admin', 'miembro', 'seguidor']) await join(people[r], r);
  await join(people.victima, 'miembro');

  const ok = (r) => (Array.isArray(r.rejected) ? !r.rejected.length : r.status < 300);
  const ACTIONS = {
    'ver los datos': [(u) => sync(u).then((r) => ({ status: r.changes.some((c) => c.id === 'plano') ? 200 : 403 })), '11110'],
    'descargar un archivo': [(u) => call('GET', '/files/foto', u.token), '11110'],
    'cambiar el proyecto': [(u) => sync(u, put('projects', P, undefined, { name: 'Obra' })), '11000'],
    'añadir un plano': [(u) => sync(u, put('sheets', `plano-${u.user.name}`, P, { name: 'x' })), '11100'],
    'borrar un plano': [(u) => sync(u, del('sheets', `plano-${u.user.name}`, P)), '11100'],
    'subir un archivo': [(u) => call('PUT', `/files/f-${u.user.name}`, u.token, 'x', { 'X-Project-Id': P }), '11100'],
    'crear una tarea': [(u) => sync(u, put('tasks', `t-${u.user.name}`, P, { title: 'x' })), '11100'],
    'invitar': [(u) => call('POST', `/projects/${P}/access`, u.token, { email: `x-${u.user.name}@prueba.invalid`, role: 'miembro' }), '11000'],
    'cambiar el papel de otro': [(u) => call('PATCH', `/projects/${P}/access/${people.victima.user.id}`, u.token, { role: 'seguidor' }), '11000'],
    'cambiar su propio papel': [(u) => call('PATCH', `/projects/${P}/access/${u.user.id}`, u.token, { role: 'admin' }), '00000'],
    'quitar al propietario': [(u) => call('DELETE', `/projects/${P}/access/${boss.user.id}`, u.token), '00000'],
    'ver quién tiene acceso': [(u) => call('GET', `/projects/${P}/access`, u.token), '11110'],
  };
  const order = ['propietario', 'admin', 'miembro', 'seguidor', 'ajeno'];
  for (const [name, [run, want]] of Object.entries(ACTIONS)) {
    let got = '';
    for (const r of order) got += ok(await run(people[r])) ? 1 : 0;
    assert.equal(got, want, `${name} (${order.join(', ')})`);
  }
  // Tarea de otra persona: el miembro solo comenta; el administrador, además, cambia el estado; nadie más cambia el título ni la borra
  for (const r of ['admin', 'miembro', 'seguidor', 'ajeno']) {
    await sync(people[r], put('tasks', 'tarea', P, { number: 9, title: `de ${r}`, status: r === 'miembro' ? 'verified' : 'done', createdById: people[r].user.id, comments: [{ id: r, at: 1, text: r }], activity: [] }));
    await sync(people[r], del('tasks', 'tarea', P));
  }
  const t = await seen(boss, 'tasks', 'tarea');
  assert.deepEqual([t.title, t.number, t.createdById, t.status], ['De la jefa', 1, boss.user.id, 'done']);
  assert.deepEqual(t.comments.map((c) => c.id).sort(), ['admin', 'miembro']);
  // Eliminar el proyecto: solo el propietario
  for (const r of ['admin', 'miembro', 'seguidor', 'ajeno']) await sync(people[r], del('projects', P, P));
  assert.ok(await seen(boss, 'projects', P));
  await sync(boss, del('projects', P, P));
  assert.equal(await seen(people.admin, 'projects', P), undefined);
  // Recuperarlo de una copia: solo quien lo eliminó, y vuelve a ser suyo; los demás no entran solos
  for (const r of ['admin', 'ajeno']) assert.ok((await sync(people[r], put('projects', P, undefined, { name: 'robo' }, { restore: true }))).rejected.length);
  assert.ok((await sync(boss, put('projects', P, undefined, { name: 'Obra' }))).rejected.length, 'un cambio atrasado no resucita el proyecto');
  const back = await sync(boss, put('projects', P, undefined, { name: 'Obra' }, { restore: true }), put('sheets', 'plano', P, { name: 'A-1' }, { restore: true }));
  assert.deepEqual([back.rejected.length, back.projects.find((p) => p.id === P)], [0, { id: P, role: 'admin', owner: true }]);
  assert.equal(await seen(people.admin, 'sheets', 'plano'), undefined);
});

test('Especificaciones (nº 289): las sube quien edita; solo su autor o un administrador las cambia o elimina', async () => {
  const [ana, beto, caro] = [await reg('esp-ana'), await reg('esp-beto'), await reg('esp-caro')];
  await sync(ana, put('projects', 'ep', undefined, { name: 'Obra EDI' }));
  for (const [who, role] of [[beto, 'miembro'], [caro, 'seguidor']]) {
    const inv = await call('POST', '/projects/ep/access', ana.token, { email: who.user.email, role });
    assert.equal((await call('POST', `/invite/${inv.body.token}/accept`, who.token, {})).status, 200);
  }
  await sync(ana, put('specs', 's1', 'ep', { name: 'EDI.pdf', folder: 'EDI', fileId: 'f1' }));
  await sync(beto, put('specs', 's2', 'ep', { name: 'Norma.pdf', folder: '', fileId: 'f2', createdById: ana.user.id }));
  assert.equal((await seen(caro, 'specs', 's1')).name, 'EDI.pdf');
  assert.equal((await seen(ana, 'specs', 's2')).createdById, beto.user.id);
  for (const change of [put('specs', 's1', 'ep', { name: 'Otro.pdf', fileId: 'f1' }), del('specs', 's1', 'ep')]) assert.ok((await sync(beto, change)).rejected.length);
  assert.ok((await sync(caro, put('specs', 's3', 'ep', { name: 'x.pdf', fileId: 'f3' }))).rejected.length);
  assert.equal((await seen(ana, 'specs', 's1')).name, 'EDI.pdf');
  await sync(ana, put('specs', 's2', 'ep', { name: 'Norma 2.pdf', fileId: 'f2' }));
  assert.deepEqual([(await seen(beto, 'specs', 's2')).name, (await seen(beto, 'specs', 's2')).createdById], ['Norma 2.pdf', beto.user.id]);
  await sync(ana, del('specs', 's2', 'ep'));
  assert.ok(!(await seen(beto, 'specs', 's2')));
});

// RFI (nº 286): numeración, quién puede cambiarlos y respuestas dadas a la vez
test('RFI: los responde quien edita; solo su autor o un administrador los cambia, cierra o elimina', async () => {
  const [ana, beto, caro] = [await reg('rfi-ana'), await reg('rfi-beto'), await reg('rfi-caro')];
  await sync(ana, put('projects', 'rp', undefined, { name: 'Obra RFI' }));
  for (const [who, role] of [[beto, 'miembro'], [caro, 'seguidor']]) {
    const inv = await call('POST', '/projects/rp/access', ana.token, { email: who.user.email, role });
    assert.equal((await call('POST', `/invite/${inv.body.token}/accept`, who.token, {})).status, 200);
  }
  const base = { number: 1, title: 'Nivel', question: '¿?', status: 'open', answers: [], activity: [] };
  const answer = (id, at) => ({ id, at, kind: 'answer', by: id, from: id, text: id });
  await sync(ana, put('rfis', 'r1', 'rp', base));
  await sync(beto, put('rfis', 'r2', 'rp', { ...base, title: 'Otro' })); // mismo número sin conexión
  assert.equal((await seen(ana, 'rfis', 'r1')).createdById, ana.user.id);
  assert.equal((await seen(ana, 'rfis', 'r2')).number, 2);
  // Un miembro responde el de otra persona: entra la respuesta, no los demás cambios
  await sync(beto, put('rfis', 'r1', 'rp', { ...base, title: 'Cambiado', status: 'closed', answers: [answer('a1', 5)] }));
  let r = await seen(ana, 'rfis', 'r1');
  assert.deepEqual([r.title, r.status, r.answers.map((a) => a.id)], ['Nivel', 'answered', ['a1']]);
  // La autora añade la suya sin haber visto la otra: se conservan las dos
  await sync(ana, put('rfis', 'r1', 'rp', { ...base, title: 'Nivel del ducto', status: 'answered', answers: [answer('a2', 9)] }));
  r = await seen(beto, 'rfis', 'r1');
  assert.deepEqual([r.title, r.answers.map((a) => a.id)], ['Nivel del ducto', ['a1', 'a2']]);
  // Reabierto por su autora: un miembro que reenvía lo ya respondido no lo cambia ni lo da por respondido, y no puede pedir la aclaración (nº 291)
  await sync(ana, put('rfis', 'r1', 'rp', { ...base, title: 'Nivel del ducto', status: 'open', answers: r.answers }));
  await sync(beto, put('rfis', 'r1', 'rp', { ...base, answers: [{ ...answer('a2', 9), text: 'Cambiada' }, { ...answer('a4', 11), kind: 'ask' }] }));
  r = await seen(ana, 'rfis', 'r1');
  assert.deepEqual([r.status, r.answers.map((a) => a.text)], ['open', ['a1', 'a2']]);
  // El seguidor no responde, y un miembro no elimina el de otra persona; la administradora sí el de un miembro
  assert.ok((await sync(caro, put('rfis', 'r1', 'rp', { ...base, answers: [answer('a3', 10)] }))).rejected.length);
  assert.ok((await sync(beto, del('rfis', 'r1', 'rp'))).rejected.length);
  assert.ok(await seen(ana, 'rfis', 'r1'));
  await sync(ana, del('rfis', 'r2', 'rp'));
  assert.ok(!(await seen(beto, 'rfis', 'r2')));
});

// Papelera (nº 291): un miembro no borra lo de otros; el administrador puede vaciarla, pero no borrar una tarea que su autor no eliminó
test('borrado definitivo de una tarea: su autor, o un administrador si ya está en la papelera', async () => {
  const [ana, beto, caro] = [await reg('pap-ana'), await reg('pap-beto'), await reg('pap-caro')];
  await sync(ana, put('projects', 'pp', undefined, { name: 'Obra papelera' }));
  for (const who of [beto, caro]) {
    const inv = await call('POST', '/projects/pp/access', ana.token, { email: who.user.email, role: 'miembro' });
    await call('POST', `/invite/${inv.body.token}/accept`, who.token, {});
  }
  const task = { number: 1, title: 'De Beto', status: 'open' };
  await sync(beto, put('tasks', 'pt', 'pp', task));
  assert.ok((await sync(ana, del('tasks', 'pt', 'pp'))).rejected.length, 'viva: ni el administrador');
  await sync(beto, put('tasks', 'pt', 'pp', { ...task, trashedAt: 5 }));
  assert.ok((await sync(caro, del('tasks', 'pt', 'pp'))).rejected.length, 'en la papelera: otro miembro, no');
  assert.ok(!(await sync(ana, del('tasks', 'pt', 'pp'))).rejected.length);
  assert.ok(!(await seen(beto, 'tasks', 'pt')));
});

test('recuperar el servidor desde la copia diaria: cuentas, permisos y datos siguen', async () => {
  const u = await reg('nadia');
  await sync(u, put('projects', 'np', undefined, { name: 'Obra de Nadia' }), put('sheets', 'ns', 'np', { name: 'S-1' }));
  const snap = await snapshotNow(dir);
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-recupera-'));
  fs.copyFileSync(snap, path.join(dir2, 'obraplan.db'));
  const b = await boot(dir2);
  const login = await call('POST', '/login', null, { email: 'nadia@prueba.invalid', password: 'contraseña-segura' }, {}, b.base);
  assert.equal(login.status, 200);
  const data = (await call('POST', '/sync', login.body.token, { changes: [], cursors: {} }, {}, b.base)).body;
  assert.equal(data.changes.find((c) => c.id === 'ns').data.name, 'S-1');
  assert.deepEqual(data.projects, [{ id: 'np', role: 'admin', owner: true }]);
  await b.stop();
  fs.rmSync(dir2, { recursive: true, force: true });
});
