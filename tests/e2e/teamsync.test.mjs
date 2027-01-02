// Dos personas trabajando a la vez con el servidor de equipo (auditoría nº 255): lo que hace una llega a la otra y no se pierde nada
// aunque el servidor falle a ratos, se corte la respuesta, los relojes no coincidan o se recupere una copia de algo borrado.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { launch, newPhone, openApp, until } from './helpers.mjs';

let api, url, dataDir, browser;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-equipo-'));
  api = createApp({ dataDir, ipLimit: 1000 });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${api.address().port}/`;
  browser = await launch();
});
after(async () => {
  await browser?.close();
  api.closeAllConnections();
  await new Promise((r) => api.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const call = async (p, token, body, method = body ? 'POST' : 'GET') => {
  const r = await fetch(`${url}api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  assert.ok(r.ok, `${method} ${p}: ${r.status}`);
  return r.json();
};
let n = 0;
/** Cuenta nueva con la app abierta y la sesión iniciada. `clock`: desfase de su reloj en ms. */
async function device(name, { clock = 0, account = null } = {}) {
  const acc = account || (await call('/register', null, { name, email: `${name}${++n}@prueba.invalid`, password: 'contraseña-segura' }));
  const d = await newPhone(browser);
  await d.context.addInitScript(([a, ms]) => {
    if (!localStorage.getItem('obraplan.session')) localStorage.setItem('obraplan.session', JSON.stringify({ token: a.token, user: a.user, roles: {}, owned: [] }));
    if (ms) {
      const real = Date.now.bind(Date);
      Date.now = () => real() + ms;
    }
  }, [acc, clock]);
  await openApp(d.page, url);
  return { ...d, ...acc, account: acc };
}
const sync = (d) => d.page.evaluate(async () => {
  const { syncNow, session } = await import('/js/core/sync.js');
  const { db } = await import('/js/core/db.js');
  for (let i = 0; i < 40; i++) {
    await syncNow();
    await new Promise((r) => setTimeout(r, 120));
    if (session.status === 'ok' && !(await db.outboxCount())) return true;
  }
  return false;
});
const get = (d, store, id) => d.page.evaluate(async ([s, i]) => (await import('/js/core/db.js')).db.get(s, i), [store, id]);
const patch = (d, store, id, p) => d.page.evaluate(async ([s, i, x]) => {
  const { db } = await import('/js/core/db.js');
  await db.put(s, { ...(await db.get(s, i)), ...x });
}, [store, id, p]);
const seed = (d) => d.page.evaluate(async () => {
  const { db, createProject, createTask, uid } = await import('/js/core/db.js');
  const p = await createProject({ name: 'Obra compartida' });
  const sheet = { id: uid(), projectId: p.id, name: 'A-101', folder: '', width: 100, height: 100, createdAt: Date.now() };
  await db.put('sheets', sheet);
  const task = await createTask(p, { title: 'Primera', sheetId: sheet.id });
  return { p: p.id, sheet: sheet.id, task: task.id };
});
async function join(owner, guest, projectId, role) {
  const inv = await call(`/projects/${projectId}/access`, owner.token, { email: guest.user.email, role });
  await call(`/invite/${inv.token}/accept`, guest.token, {});
}
/** Todo lo que hay en un dispositivo, para comparar dos (sin el contenido de los archivos). */
const dump = (d, pid) => d.page.evaluate(async (id) => {
  const { db, STORES } = await import('/js/core/db.js');
  const out = {};
  for (const s of STORES) if (s !== 'projects') out[s] = (await db.byProject(s, id)).map(({ blob, ...r }) => r).sort((a, b) => a.id.localeCompare(b.id));
  return out;
}, pid);

test('un fallo pasajero del servidor al subir una foto no la pierde: se reintenta y llega a los demás', async () => {
  const a = await device('ana');
  const b = await device('beto');
  const ids = await seed(a);
  assert.ok(await sync(a));
  await join(a, b, ids.p, 'miembro');
  let fails = 2;
  await a.context.route('**/api/files/*', (route) => (route.request().method() === 'PUT' && fails-- > 0 ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"ocupado"}' }) : route.continue()));
  const file = await a.page.evaluate(async (pid) => (await import('/js/core/db.js')).saveFile(pid, new Blob(['contenido de la foto'], { type: 'image/jpeg' }), 'foto.jpg'), ids.p);
  await sync(a);
  await until(a.page, async () => (await (await import('/js/core/db.js')).db.outboxCount()) === 0);
  assert.ok(await sync(b));
  const text = await b.page.evaluate(async (id) => (await (await import('/js/core/db.js')).fileBlob(id))?.text(), file);
  assert.equal(text, 'contenido de la foto');
  await a.context.close();
  await b.context.close();
});

test('el reloj atrasado de un teléfono no hace que se pierdan sus cambios', async () => {
  const a = await device('ana');
  const b = await device('beto', { clock: -3600_000 });
  const ids = await seed(a);
  await sync(a);
  await join(a, b, ids.p, 'miembro');
  await sync(b);
  await patch(b, 'sheets', ids.sheet, { name: 'A-101 corregido' });
  await sync(b);
  await sync(a);
  assert.equal((await get(b, 'sheets', ids.sheet)).name, 'A-101 corregido', 'el cambio se perdió en su propio teléfono');
  assert.equal((await get(a, 'sheets', ids.sheet)).name, 'A-101 corregido');
  await a.context.close();
  await b.context.close();
});

test('si se corta la respuesta del servidor, al reintentar no se repite el número de una tarea', async () => {
  const a = await device('ana');
  const b = await device('beto');
  const ids = await seed(a);
  await sync(a);
  await join(a, b, ids.p, 'miembro');
  await sync(b);
  const create = (d, title) => d.page.evaluate(async ([pid, t]) => {
    const { db, createTask } = await import('/js/core/db.js');
    return (await createTask(await db.get('projects', pid), { title: t })).id;
  }, [ids.p, title]);
  await a.context.setOffline(true);
  await b.context.setOffline(true);
  await create(a, 'de Ana'); // las dos se crean con el número 2
  const tb = await create(b, 'de Beto');
  await a.context.setOffline(false);
  await sync(a);
  let cut = true;
  await b.context.route('**/api/sync', async (route) => {
    if (!cut) return route.continue();
    cut = false;
    await route.fetch().catch(() => null); // el servidor lo recibe y lo guarda…
    return route.abort(); // …pero la respuesta no llega
  });
  await b.context.setOffline(false);
  await sync(b);
  await sync(a);
  const da = await dump(a, ids.p);
  assert.deepEqual(da.tasks.map((t) => t.number).sort(), [1, 2, 3]);
  assert.equal(da.tasks.find((t) => t.id === tb).number, 3);
  assert.deepEqual(await dump(b, ids.p), da, 'los dos dispositivos deben tener lo mismo');
  await a.context.close();
  await b.context.close();
});

test('editar mientras llegan cambios del servidor: no se pisa lo que se acaba de escribir', async () => {
  const a = await device('ana');
  const b = await device('beto');
  const ids = await seed(a);
  await sync(a);
  await join(a, b, ids.p, 'miembro');
  await sync(b);
  await patch(a, 'sheets', ids.sheet, { discipline: 'Estructura' });
  await sync(a);
  // Se escribe justo antes de guardar cada cambio que llega
  await b.page.evaluate(async (id) => {
    const { db } = await import('/js/core/db.js');
    const real = db.get;
    let done = false;
    db.get = async (s, i) => {
      const r = await real(s, i);
      if (s === 'sheets' && i === id && !done) {
        done = true;
        await db.put('sheets', { ...(await real(s, i)), name: 'Escrito por Beto' });
      }
      return r;
    };
  }, ids.sheet);
  await sync(b);
  await sync(a);
  assert.equal((await get(b, 'sheets', ids.sheet)).name, 'Escrito por Beto');
  assert.equal((await get(a, 'sheets', ids.sheet)).name, 'Escrito por Beto');
  await a.context.close();
  await b.context.close();
});

for (const what of ['un plano', 'el proyecto']) {
  test(`restaurar una copia después de borrar ${what} lo recupera (también en el servidor)`, async () => {
    const a = await device('ana');
    const ids = await seed(a);
    const file = await a.page.evaluate(async (pid) => (await import('/js/core/db.js')).saveFile(pid, new Blob(['plano'], { type: 'application/pdf' }), 'p.pdf'), ids.p);
    await sync(a);
    await a.page.evaluate(async () => {
      const { buildBackupZip } = await import('/js/backup/devicebackup.js');
      self.__copy = new File([await buildBackupZip()], 'copia.zip');
    });
    await a.page.evaluate(async ([ids, file, all]) => {
      const { db, deleteProject, deleteFile } = await import('/js/core/db.js');
      if (all) return deleteProject(ids.p);
      await deleteFile(file);
      await db.del('sheets', ids.sheet);
    }, [ids, file, what === 'el proyecto']);
    await sync(a);
    // Dos veces: no debe duplicar nada
    for (let i = 0; i < 2; i++) await a.page.evaluate(async () => (await import('/js/backup/devicebackup.js')).restoreFromZips([self.__copy]));
    await sync(a);
    await sync(a);
    const a2 = await device('ana', { account: a.account }); // otro dispositivo de la misma cuenta también lo recibe entero
    await sync(a2);
    for (const d of [a, a2]) {
      const got = await d.page.evaluate(async () => {
        const { db, fileBlob } = await import('/js/core/db.js');
        const [ps, sheets, tasks, files] = await Promise.all(['projects', 'sheets', 'tasks', 'files'].map((s) => db.all(s)));
        return { projects: ps.map((p) => p.name), sheets: sheets.map((s) => s.name), tasks: tasks.map((t) => t.title), linked: tasks[0]?.sheetId === sheets[0]?.id, text: await (await fileBlob(files[0]?.id))?.text() };
      });
      assert.deepEqual(got, { projects: ['Obra compartida'], sheets: ['A-101'], tasks: ['Primera'], linked: true, text: 'plano' });
    }
    await a.context.close();
    await a2.context.close();
  });
}

test('la copia de un proyecto lleva los archivos que este teléfono aún no había descargado', async () => {
  const a = await device('ana');
  const ids = await seed(a);
  const file = await a.page.evaluate(async (pid) => (await import('/js/core/db.js')).saveFile(pid, new Blob(['plano nunca abierto']), 'p.pdf'), ids.p);
  await sync(a);
  const a2 = await device('ana', { account: a.account });
  await sync(a2);
  assert.ok(!(await get(a2, 'files', file)).blob);
  const names = await a2.page.evaluate(async (pid) => {
    const { buildBackupZip } = await import('/js/backup/devicebackup.js');
    return new TextDecoder().decode(await (await buildBackupZip(() => {}, { projectId: pid })).arrayBuffer());
  }, ids.p);
  assert.match(names, /plano nunca abierto/);
  await a.context.close();
  await a2.context.close();
});

test('quitar el acceso a alguien mientras trabaja: el proyecto desaparece de su teléfono y no estropea el del resto', async () => {
  const a = await device('ana');
  const b = await device('beto');
  const ids = await seed(a);
  await sync(a);
  await join(a, b, ids.p, 'miembro');
  await sync(b);
  await patch(b, 'sheets', ids.sheet, { name: 'cambio tardío' });
  await call(`/projects/${ids.p}/access/${b.user.id}`, a.token, undefined, 'DELETE');
  await sync(b);
  await sync(a);
  assert.equal((await dump(b, ids.p)).sheets.length, 0);
  assert.equal((await get(a, 'sheets', ids.sheet)).name, 'A-101');
  await a.context.close();
  await b.context.close();
});

test('muchas anotaciones grandes de golpe (más de lo que admite un envío) suben por partes y llegan todas', async () => {
  const a = await device('ana');
  const ids = await seed(a);
  await a.page.evaluate(async (pid) => {
    const { db, uid } = await import('/js/core/db.js');
    const points = Array.from({ length: 10000 }, (_, i) => [i / 12345.678, i / 23456.789]);
    for (let i = 0; i < 100; i++) await db.put('markups', { id: uid(), projectId: pid, sheetId: 's', type: 'pen', points, createdAt: i }); // ~38 MB
  }, ids.p);
  await until(a.page, async () => {
    const { syncNow } = await import('/js/core/sync.js');
    await syncNow();
    return (await (await import('/js/core/db.js')).db.outboxCount()) === 0;
  }, undefined, { timeout: 90000 }); // en GitHub tarda ~40 s
  const a2 = await device('ana', { account: a.account });
  await sync(a2);
  assert.equal((await dump(a2, ids.p)).markups.length, 100);
  await a.context.close();
  await a2.context.close();
});

test('dos personas editan y comentan la misma tarea sin conexión: se juntan y los dos quedan igual', async () => {
  const a = await device('ana');
  const b = await device('beto');
  const ids = await seed(a);
  await sync(a);
  await join(a, b, ids.p, 'admin');
  await sync(b);
  const say = (d, text, extra) => d.page.evaluate(async ([id, text, extra]) => {
    const { db, saveTask, uid } = await import('/js/core/db.js');
    const t = await db.get('tasks', id);
    t.comments.push({ id: uid(), at: Date.now(), by: text, text });
    await saveTask(Object.assign(t, extra), 'Comentario añadido', text);
  }, [ids.task, text, extra]);
  await say(a, 'Ana', { title: 'Título nuevo' });
  await say(b, 'Beto', { status: 'done' });
  await sync(b);
  await sync(a);
  await sync(b);
  const da = await dump(a, ids.p);
  assert.deepEqual(await dump(b, ids.p), da);
  assert.deepEqual(da.tasks[0].comments.map((c) => c.text).sort(), ['Ana', 'Beto']);
  assert.equal(da.tasks[0].title, 'Título nuevo');
  await a.context.close();
  await b.context.close();
});

// El servidor entregaba los módulos .mjs con un tipo que el navegador rechaza: con servidor no se podía subir ningún PDF. Y un plano
// que aún no se había descargado se veía como una hoja en blanco, sin explicación (auditoría nº 266).
test('subir un PDF con el servidor y abrirlo en otro dispositivo: sin red lo explica y al volver aparece', async () => {
  const a = await device('ana'), b = await device('beto');
  const { pid, sid } = await a.page.evaluate(async () => {
    const { createDemoProject } = await import('/js/project/modeldemo.js');
    const p = await createDemoProject(); // sus planos son PDF
    return { pid: p.id, sid: (await (await import('/js/core/db.js')).db.byProject('sheets', p.id))[0].id };
  });
  await sync(a);
  await join(a, b, pid, 'seguidor');
  await sync(b);
  await b.context.setOffline(true);
  await b.page.evaluate((h) => (location.hash = h), `#/p/${pid}/plans/${sid}`);
  await b.page.waitForFunction(() => /aún no se ha descargado/.test(document.querySelector('.toast')?.innerText || ''), null, { timeout: 8000 });
  await b.context.setOffline(false);
  await b.page.waitForFunction(() => document.querySelector('#stage img')?.naturalWidth > 1000, null, { timeout: 15000 });
  await a.context.close();
  await b.context.close();
});

// Con el servidor sin espacio para archivos (nº 267), lo demás debe seguir llegando, y el archivo se queda guardado hasta que quepa.
test('servidor lleno: la foto espera en el teléfono y las tareas siguen sincronizando', async () => {
  const a = await device('ana');
  const ids = await seed(a);
  await sync(a);
  let tries = 0;
  let full = true;
  await a.context.route('**/api/files/*', (r) => (r.request().method() === 'PUT' && full ? (tries++, r.fulfill({ status: 507, json: { error: 'El servidor se ha quedado sin espacio' } })) : r.continue()));
  await a.page.evaluate(async (pid) => {
    const { db } = await import('/js/core/db.js');
    for (const id of ['foto1', 'foto2']) await db.put('files', { id, projectId: pid, name: `${id}.jpg`, type: 'image/jpeg', size: 4, createdAt: Date.now(), blob: new Blob(['foto']) });
    await (await import('/js/core/sync.js')).syncNow();
  }, ids.p);
  await a.page.waitForSelector('.toast:has-text("sin espacio")');
  await patch(a, 'tasks', ids.task, { title: 'Con el servidor lleno' });
  await a.page.evaluate(async () => (await import('/js/core/sync.js')).syncNow());
  await until(a.page, async () => (await (await import('/js/core/db.js')).db.outboxAll()).every((e) => e.store === 'files'));
  assert.equal(tries, 1, 'no se vuelve a gastar datos subiendo lo que no cabe');
  const left = await a.page.evaluate(async () => (await (await import('/js/core/db.js')).db.outboxAll()).map((e) => e.id).sort());
  assert.deepEqual(left, ['foto1', 'foto2']);
  // Al volver a haber sitio (aquí, al abrir la app otra vez), suben solas
  full = false;
  await a.page.reload();
  assert.equal(await sync(a), true);
  await a.context.close();
});

test('un archivo grande sigue donde se cortó y nunca se da por subido a medias (nº 281)', async () => {
  const a = await device('ana');
  const b = await device('beto');
  const ids = await seed(a);
  assert.ok(await sync(a));
  await join(a, b, ids.p, 'miembro');
  const sent = [];
  let cut = true, clash = 5;
  await a.context.route('**/api/files/*/part', async (r) => {
    const req = r.request();
    if (req.method() !== 'PATCH') return r.continue();
    const at = Number(req.headers()['x-upload-offset']);
    // Primero, el servidor insiste en otra cantidad (antes, un 409 repetido borraba el archivo de la lista de pendientes)
    if (clash-- > 0) return r.fulfill({ status: 409, json: { error: 'Desfase', offset: 0 } });
    if (at > 0 && cut) return (cut = false), r.abort();
    sent.push(at);
    return r.continue();
  });
  const file = await a.page.evaluate(async (pid) => {
    const bytes = new Uint8Array(9 * 1024 * 1024).map((_, i) => (i * 7 + (i >> 12)) % 256);
    return (await import('/js/core/db.js')).saveFile(pid, new Blob([bytes], { type: 'image/jpeg' }), 'grande.jpg');
  }, ids.p);
  const queued = () => a.page.evaluate(async (id) => (await (await import('/js/core/db.js')).db.outboxAll()).some((e) => e.id === id), file);
  await a.page.evaluate(async () => (await import('/js/core/sync.js')).syncNow());
  assert.equal(await queued(), true, 'sigue pendiente tras los rechazos');
  clash = 0;
  await sync(a);
  await until(a.page, async () => (await (await import('/js/core/db.js')).db.outboxCount()) === 0, null, { timeout: 30000 });
  assert.equal(await queued(), false);
  assert.deepEqual(sent, [0, 4 * 1024 * 1024, 8 * 1024 * 1024], 'cada bloque, una sola vez');
  assert.ok(await sync(b));
  const same = await b.page.evaluate(async (id) => {
    const u = new Uint8Array(await (await (await import('/js/core/db.js')).fileBlob(id)).arrayBuffer());
    return u.length === 9 * 1024 * 1024 && u.every((v, i) => v === (i * 7 + (i >> 12)) % 256);
  }, file);
  assert.equal(same, true);
  await a.context.close();
  await b.context.close();
});

test('«solo con Wi-Fi»: con datos móviles lo grande espera sin frenar las tareas, y sube al llegar el Wi-Fi (nº 281)', async () => {
  const a = await device('ana');
  const ids = await seed(a);
  assert.ok(await sync(a));
  await a.page.evaluate(() => {
    localStorage.setItem('obraplan.syncWifiOnly', '1');
    window.__net = 'cellular';
    Object.defineProperty(navigator.connection, 'type', { get: () => window.__net, configurable: true });
  });
  const first = [];
  await a.context.route('**/api/sync', (r) => (first.push(...r.request().postDataJSON().changes.map((c) => c.store)), r.continue()));
  await a.page.evaluate(async (pid) => (await import('/js/core/db.js')).saveFile(pid, new Blob([new Uint8Array(3 * 1024 * 1024)], { type: 'image/jpeg' }), 'g.jpg'), ids.p);
  await patch(a, 'tasks', ids.task, { title: 'Con datos móviles' });
  await until(a.page, async () => (await (await import('/js/core/db.js')).db.outboxAll()).every((e) => e.store === 'files'));
  await a.page.waitForTimeout(600);
  assert.ok(first.length < 12, `sincroniza sin parar: ${first.length}`);
  assert.equal(await a.page.evaluate(async () => (await (await import('/js/core/db.js')).db.outboxCount())), 1);
  await a.page.evaluate(() => {
    window.__net = 'wifi';
    navigator.connection.dispatchEvent(new Event('change'));
  });
  await until(a.page, async () => (await (await import('/js/core/db.js')).db.outboxCount()) === 0);
  await a.page.goto(`${url}#/config/fotos`);
  await a.page.waitForSelector('#sync-wifi-only:checked');
  await a.context.close();
});

test('papelera en equipo (nº 291): lo caducado de otra persona no pierde sus fotos, y el administrador sí la vacía', async () => {
  const ana = await device('pana'), beto = await device('pbeto'), caro = await device('pcaro');
  const { p } = await seed(ana);
  await sync(ana);
  await join(ana, beto, p, 'miembro');
  await join(ana, caro, p, 'seguidor');
  // Ana deja en la papelera, hace 40 días, una tarea, un RFI y un documento con sus archivos
  const ids = await ana.page.evaluate(async (pid) => {
    const { db, createTask, saveFile, thumbUrl } = await import('/js/core/db.js');
    const { createRfi } = await import('/js/project/rfis.js');
    const { addSpec } = await import('/js/project/specs.js');
    const project = await db.get('projects', pid);
    const img = await (await fetch('/icons/icon-64.png')).blob();
    const [f1, f2] = [await saveFile(pid, img, 'foto.png'), await saveFile(pid, img, 'rfi.png')];
    const task = await createTask(project, { title: 'Con foto', photoIds: [f1] });
    const rfi = await createRfi(project, { title: 'Con foto', question: '¿?', photoIds: [f2], fileIds: [] });
    await addSpec(project, new File(['texto de prueba'], 'Norma.txt'), '');
    const [spec] = await db.byProject('specs', pid);
    const at = { trashedAt: Date.now() - 40 * 86400000, trashedBy: 'Ana' };
    for (const [s, d] of [['tasks', task], ['rfis', rfi], ['specs', spec]]) await db.put(s, { ...(await db.get(s, d.id)), ...at });
    return { files: [f1, f2, spec.fileId], docs: [['tasks', task.id], ['rfis', rfi.id], ['specs', spec.id]] };
  }, p);
  await sync(ana);
  const left = (d) => d.page.evaluate(async (i) => {
    const { db } = await import('/js/core/db.js');
    return [...(await Promise.all(i.docs.map(([s, id]) => db.get(s, id)))), ...(await Promise.all(i.files.map((id) => db.get('files', id))))].filter(Boolean).length;
  }, ids);
  for (const d of [beto, caro]) {
    await sync(d);
    await openApp(d.page, url, `#/p/${p}/trash`);
    await d.page.waitForSelector('.trash-item');
    assert.equal(await d.page.locator('.trash-item').count(), 3);
    assert.equal(await d.page.locator('[data-purge], [data-restore], #empty-trash').count(), 0);
    await sync(d);
    assert.equal(await left(d), 6);
  }
  await beto.page.evaluate(async (id) => (await import('/js/core/db.js')).thumbUrl(id), ids.files[0]);
  const thumb = () => beto.page.evaluate(async (id) => !!(await (await import('/js/core/db.js')).db.metaGet(`thumb:v1:${id}`)), ids.files[0]);
  assert.ok(await thumb());
  // Ana administra y es la autora: al abrir el proyecto se borran de verdad para todos, también la miniatura guardada en los demás
  await openApp(ana.page, url, `#/p/${p}/trash`);
  await ana.page.waitForSelector('.trash-empty');
  await sync(ana);
  await sync(beto);
  assert.deepEqual([await left(ana), await left(beto), await thumb()], [0, 0, false]);
  for (const d of [ana, beto, caro]) await d.context.close();
});
