// Invitaciones personales a un proyecto y confirmación del email (nº 251), sin correo configurado y con correo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { openStore } from '../store.js';
import { createMailer } from '../mail.js';

const PW = 'contraseña-segura';
const open = [];
async function start(options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-inv-'));
  const server = createApp({ dataDir, ipLimit: 1000, ...options });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  open.push({ server, dataDir });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, { token, body } = {}) => {
    const res = await fetch(`${base}/api${url}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const register = (email, extra = {}) => call('POST', '/register', { body: { email, name: email.split('@')[0], password: PW, ...extra } });
  const project = (token, id, name) => call('POST', '/sync', { token, body: { changes: [{ store: 'projects', id, op: 'put', rev: 1, data: { id, name } }], cursors: {} } });
  return { call, register, project };
}
const box = [];
const mailer = { send: async (m) => void box.push(m) };
const lastCode = (to) => box.filter((m) => m.to === to).at(-1).subject.match(/^\d{6}/)[0];
const lastInvite = (to) => box.filter((m) => m.to === to && m.text.includes('/#/invite/')).at(-1).text.match(/#\/invite\/(\S+)/)[1];

let s, m;
before(async () => {
  s = await start();
  m = await start({ mailer, appUrl: 'https://planmark.test' });
});
after(async () => {
  for (const { server, dataDir } of open) {
    await new Promise((r) => server.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('la invitación es de un proyecto, un email y un rol, y nadie más puede usarla', async () => {
  const jefa = (await s.register('jefa@x.test')).body;
  await s.project(jefa.token, 'norte', 'Hospital Norte');
  await s.project(jefa.token, 'sur', 'Hospital Sur');
  const invite = (email, role, token = jefa.token, pid = 'norte') => s.call('POST', `/projects/${pid}/access`, { token, body: { email, role } });

  assert.equal((await invite('luis@x.test')).status, 400, 'el rol es obligatorio');
  assert.equal((await invite('luis@x.test', 'jefe supremo')).status, 400);
  assert.equal((await invite('luis', 'miembro')).status, 400);
  const inv = (await invite('Luis@x.test', 'seguidor')).body;
  assert.deepEqual([inv.email, inv.role, inv.sent, inv.mail], ['luis@x.test', 'seguidor', false, false]);
  const info = (await s.call('GET', `/invite/${inv.token}`)).body;
  assert.deepEqual([info.projectName, info.role, info.email, info.invitedBy, info.account], ['Hospital Norte', 'seguidor', 'luis@x.test', 'jefa', false]);
  assert.equal((await s.call('GET', '/invite/no-existe-este-enlace')).status, 404);

  // Otra persona con el enlace: ni registrándose ni con su cuenta
  assert.equal((await s.register('ajeno@x.test', { invite: inv.token })).status, 403);
  const ajeno = (await s.register('ajeno@x.test')).body;
  assert.equal((await s.call('POST', `/invite/${inv.token}/accept`, { token: ajeno.token })).status, 403);
  assert.equal((await s.call('POST', `/invite/${inv.token}/decline`, { token: ajeno.token })).status, 403);

  // Se une con el rol asignado aunque intente enviar otro, y solo a ese proyecto
  const luis = (await s.register('luis@x.test', { invite: inv.token, role: 'admin' })).body;
  assert.deepEqual(luis.projects, [{ id: 'norte', role: 'seguidor' }]);
  assert.equal((await s.call('GET', `/invite/${inv.token}`)).status, 404, 'la invitación se gasta');

  // No puede cambiar su rol ni invitar; quien administra tampoco cambia el suyo
  assert.equal((await s.call('PATCH', `/projects/norte/access/${luis.user.id}`, { token: luis.token, body: { role: 'admin' } })).status, 403);
  assert.equal((await invite('otro@x.test', 'miembro', luis.token)).status, 403);
  assert.equal((await s.call('PATCH', `/projects/norte/access/${jefa.user.id}`, { token: jefa.token, body: { role: 'miembro' } })).status, 403);
  assert.equal((await s.call('PATCH', `/projects/norte/access/${luis.user.id}`, { token: jefa.token, body: { role: 'miembro' } })).status, 200);
  assert.equal((await invite('luis@x.test', 'admin')).status, 409, 'ya está dentro');
});

test('registrarse con el email de un invitado, sin el enlace, no da acceso; renovar y anular', async () => {
  const jefe = (await s.register('jefe@x.test')).body;
  await s.project(jefe.token, 'este', 'Torre Este');
  const invite = (role) => s.call('POST', '/projects/este/access', { token: jefe.token, body: { email: 'marta@x.test', role } });
  const first = (await invite('miembro')).body;
  const marta = (await s.register('marta@x.test')).body;
  assert.deepEqual(marta.projects, []);
  assert.deepEqual((await s.call('GET', '/me/invitations', { token: marta.token })).body.invitations, [], 'email sin confirmar');

  // Renovar con otro rol: el enlace anterior deja de valer
  const second = (await invite('seguidor')).body;
  assert.equal((await s.call('POST', `/invite/${first.token}/accept`, { token: marta.token })).status, 404);
  const list = (await s.call('GET', '/projects/este/access', { token: jefe.token })).body.invitations;
  assert.deepEqual(list.map((i) => [i.email, i.role, i.token]), [['marta@x.test', 'seguidor', second.token]]);
  assert.equal((await s.call('DELETE', '/projects/este/access/invitations/marta%40x.test', { token: jefe.token })).status, 200);
  assert.equal((await s.call('POST', `/invite/${second.token}/accept`, { token: marta.token })).status, 404);

  // Quien no administra ve las pendientes, pero no sus enlaces
  const third = (await invite('miembro')).body;
  await s.call('POST', `/invite/${third.token}/accept`, { token: marta.token });
  await s.call('POST', '/projects/este/access', { token: jefe.token, body: { email: 'pepe@x.test', role: 'miembro' } });
  const seen = (await s.call('GET', '/projects/este/access', { token: marta.token })).body.invitations;
  assert.equal(seen[0].email, 'pepe@x.test');
  assert.ok(!('token' in seen[0]));
  // Cambiar el email de la cuenta al de otro invitado tampoco da acceso
  const listo = (await s.register('listo@x.test')).body;
  await s.call('POST', '/me/email', { token: listo.token, body: { email: 'pepe@x.test', password: PW } });
  assert.deepEqual((await s.call('GET', '/me', { token: listo.token })).body.projects, []);
});

test('invitación caducada: no vale y se puede renovar', async () => {
  const { dataDir } = open[0];
  const jefe = (await s.register('cad@x.test')).body;
  await s.project(jefe.token, 'cad', 'Caducada');
  const inv = (await s.call('POST', '/projects/cad/access', { token: jefe.token, body: { email: 'tarde@x.test', role: 'miembro' } })).body;
  const store = openStore(path.join(dataDir, 'obraplan.db'));
  store.db.prepare('UPDATE invitations SET expires_at = 1 WHERE token = ?').run(inv.token);
  store.close();
  assert.equal((await s.register('tarde@x.test', { invite: inv.token })).status, 404);
  const again = (await s.call('POST', '/projects/cad/access', { token: jefe.token, body: { email: 'tarde@x.test', role: 'miembro' } })).body;
  assert.deepEqual((await s.register('tarde@x.test', { invite: again.token })).body.projects, [{ id: 'cad', role: 'miembro' }]);
});

test('con correo: hay que confirmar el email antes de hacer nada', async () => {
  const eva = (await m.register('eva@x.test')).body;
  assert.equal(eva.user.verified, false);
  assert.equal((await m.project(eva.token, 'p1', 'Obra 1')).status, 403);
  assert.equal((await m.call('GET', '/backups', { token: eva.token })).status, 403);
  const code = lastCode('eva@x.test');
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await m.call('POST', '/me/verify', { token: eva.token, body: { code: wrong } })).status, 400);
  assert.equal((await m.call('POST', '/me/verify', { token: eva.token, body: { code } })).status, 410, 'tras 5 fallos ese código ya no vale');
  assert.equal((await m.call('POST', '/me/verify/send', { token: eva.token })).status, 200);
  const next = lastCode('eva@x.test');
  const ok = await m.call('POST', '/me/verify', { token: eva.token, body: { code: `${next.slice(0, 3)} ${next.slice(3)}` } });
  assert.equal(ok.body.user.verified, true);
  assert.equal((await m.project(eva.token, 'p1', 'Obra 1')).status, 200);
  assert.equal((await m.call('POST', '/login', { body: { email: 'eva@x.test', password: PW } })).body.user.verified, true);
  assert.equal((await m.register('eva@x.test')).status, 409);
});

test('con correo: una cuenta sin confirmar no ocupa el email de su dueña', async () => {
  const falsa = (await m.register('duena@x.test', { password: 'clave-del-intruso' })).body;
  const duena = (await m.register('duena@x.test')).body;
  assert.equal((await m.call('GET', '/me', { token: falsa.token })).status, 401, 'la sesión anterior se cierra');
  assert.equal((await m.call('POST', '/login', { body: { email: 'duena@x.test', password: 'clave-del-intruso' } })).status, 401);
  assert.equal((await m.call('POST', '/me/verify', { token: duena.token, body: { code: lastCode('duena@x.test') } })).status, 200);
});

test('con correo: invitación enviada, aceptada tras confirmar, y pendientes en el inicio', async () => {
  const eva = (await m.call('POST', '/login', { body: { email: 'eva@x.test', password: PW } })).body;
  const invite = (email, role) => m.call('POST', '/projects/p1/access', { token: eva.token, body: { email, role } });
  assert.equal((await invite('raul@x.test', 'miembro')).body.sent, true);
  const mail = box.at(-1);
  assert.match(mail.subject, /eva te invita al proyecto «Obra 1»/);
  assert.match(mail.text, /Tu rol: Miembro/);
  assert.match(mail.text, /https:\/\/planmark\.test\/#\/invite\//);

  const token = lastInvite('raul@x.test');
  const raul = (await m.register('raul@x.test', { invite: token })).body;
  assert.deepEqual(raul.projects, [], 'aún no ha confirmado su email');
  assert.equal((await m.call('POST', `/invite/${token}/accept`, { token: raul.token })).status, 403);
  await m.call('POST', '/me/verify', { token: raul.token, body: { code: lastCode('raul@x.test') } });
  const pending = (await m.call('GET', '/me/invitations', { token: raul.token })).body.invitations;
  assert.deepEqual(pending.map((i) => [i.projectName, i.role, i.invitedBy]), [['Obra 1', 'miembro', 'eva']]);
  assert.deepEqual((await m.call('POST', `/invite/${pending[0].token}/accept`, { token: raul.token })).body.projects, [{ id: 'p1', role: 'miembro' }]);
  assert.deepEqual((await m.call('GET', '/me/invitations', { token: raul.token })).body.invitations, []);

  // Rechazar
  await m.project(eva.token, 'p2', 'Obra 2');
  await m.call('POST', '/projects/p2/access', { token: eva.token, body: { email: 'raul@x.test', role: 'admin' } });
  assert.equal((await m.call('POST', `/invite/${lastInvite('raul@x.test')}/decline`, { token: raul.token })).status, 200);
  assert.deepEqual((await m.call('GET', '/projects/p2/access', { token: eva.token })).body.invitations, []);
});

test('con correo: cambiar el email y recuperar la contraseña con un código', async () => {
  const eva = (await m.call('POST', '/login', { body: { email: 'eva@x.test', password: PW } })).body;
  const r = await m.call('POST', '/me/email', { token: eva.token, body: { email: 'eva.nueva@x.test', password: PW } });
  assert.deepEqual([r.body.confirm, r.body.user.email], ['eva.nueva@x.test', 'eva@x.test'], 'no cambia hasta confirmarlo');
  assert.equal((await m.project(eva.token, 'p1', 'Obra 1')).status, 200, 'mientras, sigue trabajando');
  assert.equal((await m.call('POST', '/me/verify', { token: eva.token, body: { code: lastCode('eva.nueva@x.test') } })).body.user.email, 'eva.nueva@x.test');

  const before = box.length;
  assert.equal((await m.call('POST', '/recover/send', { body: { email: 'nadie@x.test' } })).status, 200);
  assert.equal(box.length, before, 'sin cuenta no se envía nada, pero la respuesta es igual');
  assert.equal((await m.call('POST', '/recover/send', { body: { email: 'eva.nueva@x.test' } })).status, 200);
  const code = box.at(-1).text.match(/[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/)[0];
  assert.equal((await m.call('POST', '/recover', { body: { email: 'eva.nueva@x.test', code, password: 'otra-clave-1' } })).status, 200);
  assert.equal((await s.call('POST', '/recover/send', { body: { email: 'jefa@x.test' } })).status, 501);
});

test('con correo: no se puede llenar el buzón de otra persona', async () => {
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await m.call('POST', '/recover/send', { body: { email: 'victima@x.test' } })).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429, 429]);
});

test('propietario: ningún administrador puede quitarlo, bajarle el rol ni eliminar el proyecto', async () => {
  const ana = (await s.register('ana-p@x.test')).body;
  await s.project(ana.token, 'prop', 'Con dueña');
  const join = async (email, role) => {
    const { token } = (await s.call('POST', '/projects/prop/access', { token: ana.token, body: { email, role } })).body;
    return (await s.register(email, { invite: token })).body;
  };
  const beto = await join('beto-p@x.test', 'admin');
  assert.deepEqual(beto.projects, [{ id: 'prop', role: 'admin' }]);
  const target = `/projects/prop/access/${ana.user.id}`;
  assert.equal((await s.call('PATCH', target, { token: beto.token, body: { role: 'seguidor' } })).status, 403);
  assert.equal((await s.call('DELETE', target, { token: beto.token })).status, 403);
  assert.equal((await s.call('DELETE', target, { token: ana.token })).status, 400);
  // Eliminarlo: se rechaza y se le devuelve entero aunque su cursor esté al día (su dispositivo ya lo había borrado)
  const cursors = (await s.call('POST', '/sync', { token: beto.token, body: { changes: [], cursors: {} } })).body.cursors;
  const del = (await s.call('POST', '/sync', { token: beto.token, body: { changes: [{ store: 'projects', id: 'prop', op: 'del' }], cursors } })).body;
  assert.match(del.rejected[0].reason, /propietario/);
  assert.ok(del.changes.some((c) => c.store === 'projects' && c.data?.name === 'Con dueña'));
  const list = (await s.call('GET', '/projects/prop/access', { token: beto.token })).body.members;
  assert.deepEqual(list.filter((x) => x.owner).map((x) => x.email), ['ana-p@x.test']);
  // La dueña sí puede con el otro administrador; si borra su cuenta, el proyecto pasa al administrador que quede
  assert.equal((await s.call('PATCH', `/projects/prop/access/${beto.user.id}`, { token: ana.token, body: { role: 'admin' } })).status, 200);
  assert.equal((await s.call('DELETE', '/me', { token: ana.token, body: { password: PW } })).status, 200);
  assert.deepEqual((await s.call('GET', '/me', { token: beto.token })).body.projects, [{ id: 'prop', role: 'admin', owner: true }]);
  assert.equal((await s.call('POST', '/sync', { token: beto.token, body: { changes: [{ store: 'projects', id: 'prop', op: 'del' }], cursors: {} } })).body.rejected.length, 0);
});

test('quien se une entra en el Equipo, sin repetir la ficha si ya la tenía', async () => {
  const jefe = (await s.register('jefe-e@x.test')).body;
  await s.project(jefe.token, 'eq', 'Equipo');
  await s.call('POST', '/sync', { token: jefe.token, body: { cursors: {}, changes: [{ store: 'members', id: 'ficha', projectId: 'eq', op: 'put', rev: 1, data: { name: 'Leo', email: 'Leo-e@x.test ', role: 'Encargado' } }] } });
  for (const email of ['leo-e@x.test', 'mia-e@x.test']) {
    const { token } = (await s.call('POST', '/projects/eq/access', { token: jefe.token, body: { email, role: 'seguidor' } })).body;
    await s.register(email, { invite: token });
  }
  const { changes } = (await s.call('POST', '/sync', { token: jefe.token, body: { changes: [], cursors: {} } })).body;
  const team = changes.filter((c) => c.store === 'members').map((c) => c.data);
  assert.deepEqual(team.map((x) => [x.name, x.email.trim().toLowerCase(), x.role]), [['Leo', 'leo-e@x.test', 'Encargado'], ['mia-e', 'mia-e@x.test', '']]);
  assert.match(team[1].color, /^#[0-9a-f]{6}$/);
});

test('base de datos anterior: las invitaciones antiguas reciben su enlace, y los proyectos su propietario', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-mig-'));
  const file = path.join(dir, 'x.db');
  let st = openStore(file);
  st.db.exec(`DROP TABLE invitations; CREATE TABLE invitations (project_id TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL, invited_by TEXT,
    created_at INTEGER NOT NULL, PRIMARY KEY (project_id, email));
    DROP TABLE memberships; CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (project_id, user_id));
    INSERT INTO memberships VALUES ('p', 'u3', 'miembro', 1), ('p', 'u2', 'admin', 3), ('p', 'u1', 'admin', 2);
    INSERT INTO invitations VALUES ('p', 'a@x.test', 'miembro', 'u', 1), ('p', 'b@x.test', 'miembro', 'u', 1)`);
  st.close();
  st = openStore(file);
  const rows = st.q.invitationsOf.all('p');
  assert.match(rows[0].token, /^[0-9a-f]{36}$/);
  assert.notEqual(rows[0].token, rows[1].token);
  assert.ok(rows[0].expires_at > Date.now());
  assert.deepEqual(['u1', 'u2', 'u3'].map((u) => st.q.role.get('p', u).owner), [1, null, null], 'propietario: el administrador más antiguo');
  st.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('envío SMTP: autenticación, tildes, y ninguna cabecera colada desde un nombre', async () => {
  const got = [];
  const smtp = net.createServer((sock) => {
    let data = false, buf = '';
    sock.write('220 hola\r\n');
    sock.on('data', (c) => {
      buf += c;
      for (let i; (i = buf.indexOf('\r\n')) >= 0; ) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        got.push(line);
        if (data) {
          if (line === '.') {
            data = false;
            sock.write('250 ok\r\n');
          }
        } else if (line.startsWith('EHLO')) sock.write('250-prueba\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (line.startsWith('AUTH')) sock.write('235 ok\r\n');
        else if (line === 'DATA') {
          data = true;
          sock.write('354 sigue\r\n');
        } else if (line.startsWith('RCPT') && line.includes('rechazado')) sock.write('550 no existe\r\n');
        else sock.write('250 ok\r\n');
      }
    });
    sock.on('error', () => {});
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const mail = createMailer({ url: `smtp://usuario:cl%40ve@127.0.0.1:${smtp.address().port}`, from: 'PlanMark <avisos@x.test>' });
  await mail.send({ to: 'ana@x.test', subject: 'José te invita\r\nBcc: otro@x.test', text: 'Hola, José', html: '<p>Hola</p>' });
  assert.ok(got.includes(`AUTH PLAIN ${Buffer.from('\0usuario\0cl@ve').toString('base64')}`));
  assert.ok(got.includes('RCPT TO:<ana@x.test>'));
  assert.ok(!got.some((l) => /^Bcc/i.test(l)));
  const subject = got.join('\n').match(/Subject: ((?:.*\n )*.*)/)[1];
  assert.equal([...subject.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((x) => Buffer.from(x[1], 'base64').toString()).join(''), 'José te invita Bcc: otro@x.test');
  assert.ok(got.includes(Buffer.from('Hola, José').toString('base64')));
  await assert.rejects(mail.send({ to: 'rechazado@x.test', subject: 'x', text: 'x', html: 'x' }), /550/);
  await assert.rejects(mail.send({ to: 'a@x.test>\r\nRCPT TO:<b@x.test', subject: 'x', text: 'x', html: 'x' }), /no válida/);
  await new Promise((r) => smtp.close(r));
});
