// Refuerzo de la seguridad (nº 267): verificación en dos pasos, contraseñas fáciles, avisos, registro, mis datos, espacio, HTTPS y copias.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { totpCode, checkTotp, toBase32, openVault } from '../twofactor.js';
import { weakPassword } from '../passwords.js';
import { snapshotNow } from '../snapshot.js';

const PW = 'tres-palabras-al-azar';
const ROOT = path.resolve(import.meta.dirname, '../..');
const box = [];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'obraplan-dur-'));
const open = [];
async function start(options = {}) {
  const dataDir = options.dataDir || tmp();
  const server = createApp({ ipLimit: 1000, ...options, dataDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, { token, body, raw, headers = {} } = {}) => {
    const res = await fetch(base + url, { method, redirect: 'manual', body: raw ?? (body && JSON.stringify(body)),
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/130', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers } });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text.startsWith('{') ? JSON.parse(text) : text };
  };
  const stop = () => new Promise((r) => {
    if (!server.listening) return r();
    server.closeAllConnections();
    server.close(r);
  });
  open.push({ stop, dataDir });
  return { call, dataDir, stop, db: () => new DatabaseSync(path.join(dataDir, 'obraplan.db')) };
}
const register = async (s, email) => (await s.call('POST', '/api/register', { body: { email, name: 'Rosa Quispe', password: PW } })).body;
const base32 = (s) => Buffer.from([...s].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g).map((b) => parseInt(b, 2)));
const step = () => Math.floor(Date.now() / 30000);
let s;
before(async () => {
  s = await start({ mailer: { send: async (m) => void box.push(m) }, appUrl: 'https://planmark.test' });
});
after(async () => {
  for (const o of open) await o.stop().catch(() => {});
  for (const o of open) fs.rmSync(o.dataDir, { recursive: true, force: true });
});
async function verified(email) {
  const u = await register(s, email);
  const code = box.filter((m) => m.to === email && /^\d{6}/.test(m.subject)).at(-1).subject.slice(0, 6);
  await s.call('POST', '/api/me/verify', { token: u.token, body: { code } });
  return u;
}
async function withTwoStep(email) {
  const u = await verified(email);
  const setup = (await s.call('POST', '/api/me/two-step/setup', { token: u.token, body: { password: PW } })).body;
  const secret = base32(setup.secret);
  const on = await s.call('POST', '/api/me/two-step/enable', { token: u.token, body: { code: totpCode(secret, step() - 1) } });
  assert.equal(on.status, 200);
  return { ...u, secret, codes: on.body.codes, uri: setup.uri };
}

test('los códigos son los del estándar (RFC 6238) y no se pueden repetir', () => {
  const key = Buffer.from('12345678901234567890');
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']]) {
    assert.equal(totpCode(key, Math.floor(seconds / 30)), code);
  }
  assert.equal(toBase32(key), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  const now = 59000;
  assert.equal(checkTotp(key, '287082', 0, now), 1);
  assert.equal(checkTotp(key, '287082', 1, now), 0, 'ya usado');
  assert.equal(checkTotp(key, '287082', 0, now + 90000), 0, 'caducado');
});

test('dos pasos: sin el código no se entra, y cada código vale una vez', async () => {
  const u = await withTwoStep('dos@x.test');
  assert.equal(u.codes.length, 8, 'se dan códigos de recuperación al activarla');
  assert.match(u.uri, /^otpauth:\/\/totp\/PlanMark%3Ados%40x\.test\?secret=/);
  const login = (code, password = PW) => s.call('POST', '/api/login', { body: { email: 'dos@x.test', password, code } });
  const first = await login();
  assert.deepEqual([first.status, first.body.need, first.body.token], [401, 'code', undefined]);
  assert.equal((await login('000000', 'mala-clave')).body.need, undefined, 'con la contraseña mal no se dice que hay segundo paso');
  const code = totpCode(u.secret, step());
  const ok = await login(code);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.twoStep, true);
  assert.equal((await login(code)).status, 401, 'el mismo código otra vez');
  assert.equal((await login(u.codes[0].toLowerCase())).status, 200, 'con un código de recuperación');
  assert.equal((await login(u.codes[0])).status, 401, 'gastado');
  // Quitarla exige la contraseña y un código
  assert.equal((await s.call('DELETE', '/api/me/two-step', { token: u.token, body: { password: PW, code: '1' } })).status, 401);
  assert.equal((await s.call('DELETE', '/api/me/two-step', { token: u.token, body: { password: PW, code: u.codes[1] } })).status, 200);
  assert.equal((await login()).status, 200);
});

test('dos pasos: probar códigos se bloquea y se avisa a la persona', async () => {
  const u = await withTwoStep('ataque@x.test');
  const tries = [];
  for (let i = 0; i < 10; i++) tries.push((await s.call('POST', '/api/login', { body: { email: 'ataque@x.test', password: PW, code: 'ZZZZ-ZZZZ' } })).status);
  assert.deepEqual(tries, [401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
  assert.equal((await s.call('POST', '/api/login', { body: { email: 'ataque@x.test', password: PW, code: totpCode(u.secret, step()) } })).status, 429);
  assert.equal(box.filter((m) => m.to === 'ataque@x.test' && /Alguien sabe tu contraseña/.test(m.subject)).length, 1);
});

test('dos pasos: cambiar la contraseña con un código también lo pide', async () => {
  const u = await withTwoStep('olvido@x.test');
  const recover = (body) => s.call('POST', '/api/recover', { body: { email: 'olvido@x.test', password: 'otra-frase-distinta', ...body } });
  const r = await recover({ code: u.codes[0] });
  assert.deepEqual([r.status, r.body.need], [401, 'code']);
  assert.equal((await recover({ code: u.codes[0], second: u.codes[0] })).status, 401, 'el mismo código no vale para las dos cosas');
  assert.equal((await recover({ code: u.codes[0], second: totpCode(u.secret, step()) })).status, 200);
});

test('el secreto está cifrado en la base de datos y atado a su cuenta', async () => {
  const u = await withTwoStep('cifrado@x.test');
  const db = s.db();
  const { totp } = db.prepare('SELECT totp FROM users WHERE id = ?').get(u.user.id);
  db.close();
  assert.ok(!Buffer.from(totp, 'base64').includes(u.secret));
  const vault = openVault(s.dataDir);
  assert.deepEqual(vault.open(totp, u.user.id), u.secret);
  assert.throws(() => vault.open(totp, 'otra-cuenta'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(s.dataDir, 'clave.key')).mode & 0o777, 0o600);
});

test('contraseñas fáciles: se rechazan; las largas y normales, no', async () => {
  for (const p of ['12345678', 'password', 'Contraseña2026!', 'qwertyuiop', 'aaaaaaaa', '12121212', 'planmark2026', 'Rosa.Quispe', 'rquispe123', '87654321', 'abcdefgh1']) {
    assert.equal(weakPassword(p, ['rquispe@obra.pe', 'Rosa Quispe']), true, p);
  }
  for (const p of [PW, 'caballo-grapa-pila', 'Vv8#kq2Lm', 'contraseña-segura', 'nueva-clave-1', 'mi perro come pan', 'ducto45Tornillo']) {
    assert.equal(weakPassword(p, ['rquispe@obra.pe', 'Rosa Quispe']), false, p);
  }
  assert.equal((await s.call('POST', '/api/register', { body: { email: 'facil@x.test', name: 'X', password: '12345678' } })).status, 400);
});

test('avisos por correo: dispositivo nuevo una sola vez y cambio de contraseña', async () => {
  const u = await verified('aviso@x.test');
  const mails = (re) => box.filter((m) => m.to === 'aviso@x.test' && re.test(m.subject)).length;
  const login = (ua) => s.call('POST', '/api/login', { body: { email: 'aviso@x.test', password: PW }, headers: { 'User-Agent': ua } });
  await login('Mozilla/5.0 (Linux; Android 14) Chrome/130');
  assert.equal(mails(/Nuevo acceso/), 0, 'es el dispositivo con el que se registró');
  await login('Mozilla/5.0 (Windows NT 10.0) Firefox/130');
  await login('Mozilla/5.0 (Windows NT 10.0) Firefox/131');
  assert.equal(mails(/Nuevo acceso/), 1);
  await s.call('POST', '/api/me/password', { token: u.token, body: { current: PW, password: 'otra-frase-distinta' } });
  assert.equal(mails(/Se cambió tu contraseña/), 1);
});

test('registro de seguridad y «mis datos»: solo lo suyo, sin secretos; se borra con la cuenta', async () => {
  const a = await verified('datos@x.test');
  const b = await verified('ajeno@x.test');
  await s.call('POST', '/api/sync', { token: a.token, body: { cursors: {}, changes: [
    { store: 'projects', id: 'pd1', op: 'put', rev: 1, data: { name: 'Hospital' } },
    { store: 'tasks', id: 'td1', projectId: 'pd1', op: 'put', rev: 1, data: { title: 'Sellar ducto' } }] } });
  const inv = (await s.call('POST', '/api/projects/pd1/access', { token: a.token, body: { email: 'ajeno@x.test', role: 'miembro' } })).body;
  await s.call('POST', `/api/invite/${inv.token}/accept`, { token: b.token });
  await s.call('POST', '/api/sync', { token: b.token, body: { cursors: {}, changes: [{ store: 'tasks', id: 'td2', projectId: 'pd1', op: 'put', rev: 1, data: { title: 'De otra persona' } }] } });
  await s.call('POST', '/api/login', { body: { email: 'datos@x.test', password: 'mala-clave' } });
  const { status, body } = await s.call('GET', '/api/me/export', { token: a.token });
  assert.equal(status, 200);
  assert.equal(body.cuenta.email, 'datos@x.test');
  assert.deepEqual(body.proyectos.map((p) => [p.nombre, p.rol, p.tareasCreadas.map((t) => t.titulo)]), [['Hospital', 'admin', ['Sellar ducto']]]);
  const facts = body.actividad.map((x) => x.hecho);
  for (const f of ['registro', 'email confirmado', 'invita', 'contraseña incorrecta', 'descarga de sus datos']) assert.ok(facts.includes(f), f);
  const text = JSON.stringify(body);
  assert.ok(!/scrypt|ajeno@x\.test|De otra persona/.test(text) && !text.includes(a.token));
  await s.call('DELETE', `/api/projects/pd1/access/${b.user.id}`, { token: a.token });
  assert.equal((await s.call('DELETE', '/api/me', { token: a.token, body: { password: PW } })).status, 200);
  const db = s.db();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit WHERE user_id = ?').get(a.user.id).n, 0);
  assert.match(JSON.stringify(db.prepare('EXPLAIN QUERY PLAN SELECT at FROM audit WHERE user_id = ? ORDER BY at DESC').all('x')), /audit_user/);
  db.close();
});

test('una sesión caduca a los 180 días aunque se use a diario', async () => {
  const u = await verified('vieja@x.test');
  const db = s.db();
  db.prepare('UPDATE sessions SET created_at = ? WHERE user_id = ?').run(Date.now() - 181 * 86400000, u.user.id);
  db.close();
  assert.equal((await s.call('GET', '/api/me', { token: u.token })).status, 401);
});

test('espacio: límite por proyecto y disco casi lleno (507, para que la app lo reintente)', async () => {
  const q = await start({ projectQuota: 1000 });
  const { token } = await register(q, 'lleno@x.test');
  const file = (id) => ({ store: 'files', id, projectId: 'pq', op: 'put', rev: 1, data: { name: id } });
  await q.call('POST', '/api/sync', { token, body: { cursors: {}, changes: [{ store: 'projects', id: 'pq', op: 'put', rev: 1, data: { name: 'P' } }, file('f1'), file('f2')] } });
  const put = (srv, id, n) => srv.call('PUT', `/api/files/${id}`, { token, raw: Buffer.alloc(n), headers: { 'X-Project-Id': 'pq' } });
  assert.equal((await put(q, 'f1', 700)).status, 200);
  assert.equal((await put(q, 'f2', 400)).status, 507);
  assert.equal((await put(q, 'f1', 900)).status, 200, 'sustituir un archivo no cuenta dos veces');
  assert.equal((await put(q, 'f2', 100)).status, 200);
  await q.stop();
  const full = await start({ dataDir: q.dataDir, minFree: Number.MAX_SAFE_INTEGER });
  assert.equal((await put(full, 'f1', 1)).status, 507);
  assert.equal((await full.call('POST', '/api/sync', { token, body: { cursors: {}, changes: [] } })).status, 200, 'lo demás sigue funcionando');
});

test('sin cifrar: la página pasa a https y la API se niega', async () => {
  const p = await start({ trustProxy: 1 });
  const http = { 'X-Forwarded-Proto': 'http' };
  assert.equal((await p.call('POST', '/api/login', { headers: http, body: {} })).status, 403);
  assert.equal((await p.call('GET', '/api/health', { headers: http })).status, 200, 'el vigilante del alojamiento');
  const r = await p.call('GET', '//otra.web/x', { headers: http });
  assert.deepEqual([r.status, r.headers.get('location')], [403, null], 'sin dirección conocida (aquí, con puerto) no se redirige');
  const q = await start({ trustProxy: 1, appUrl: 'https://planmark.test' });
  const to = await q.call('GET', '/?a=1', { headers: http });
  assert.deepEqual([to.status, to.headers.get('location')], [308, 'https://planmark.test/?a=1']);
  const page = await q.call('GET', '/', { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
  assert.equal(page.headers.get('cross-origin-resource-policy'), 'same-origin');
});

test('la copia diaria se puede restaurar: un servidor nuevo arranca con ella y se entra igual', async () => {
  const u = await withTwoStep('copia@x.test');
  const file = await snapshotNow(s.dataDir);
  const dir = tmp();
  fs.copyFileSync(file, path.join(dir, 'obraplan.db'));
  fs.copyFileSync(path.join(s.dataDir, 'clave.key'), path.join(dir, 'clave.key'));
  const r = await start({ dataDir: dir });
  assert.equal((await r.call('POST', '/api/login', { body: { email: 'copia@x.test', password: PW, code: totpCode(u.secret, step()) } })).status, 200);
});

test('arranque seguro: permisos de Node al mínimo, carpeta cerrada y avisos', { skip: process.platform === 'win32' }, async () => {
  const dataDir = tmp();
  open.push({ stop: async () => {}, dataDir });
  fs.chmodSync(dataDir, 0o755);
  const child = spawn(process.execPath, ['scripts/start-seguro.mjs'], { cwd: ROOT, env: { ...process.env, DATA_DIR: dataDir, PORT: '18231', HOST: '127.0.0.1' } });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  try {
    for (let i = 0; i < 100 && !/copia diaria/.test(out); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(out, /copia diaria de la base de datos/, out);
    assert.match(out, /Seguridad: TRUST_PROXY/);
    assert.doesNotMatch(out, /Node sin «--permission»/);
    const res = await fetch('http://127.0.0.1:18231/api/register', { method: 'POST', body: JSON.stringify({ email: 'a@x.test', name: 'A', password: PW }) });
    assert.equal(res.status, 201);
    assert.equal(fs.statSync(dataDir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(dataDir, 'obraplan.db')).mode & 0o777, 0o600);
    const list = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/admin.js', 'actividad', 'a@x.test'], { cwd: ROOT, env: { ...process.env, DATA_DIR: dataDir } });
    assert.match(String(list), /registro\ta@x\.test/);
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => child.once('exit', r));
  }
});
