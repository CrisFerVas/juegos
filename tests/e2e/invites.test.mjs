// Invitar a un proyecto por correo y con rol (nº 251), con el servidor de equipo sirviendo la app: quien administra invita, la otra
// persona se registra, confirma su correo y entra con el rol asignado; también con cuenta ya creada y con la cuenta equivocada.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { launch, newPhone, openApp, expectNoErrors, settle } from './helpers.mjs';

const PW = 'contraseña-segura';
const SHOTS = process.env.SHOTS; // carpeta donde guardar capturas (solo para revisarlas a mano)
const box = [];
let api, url, dataDir, browser;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-invita-'));
  api = createApp({ dataDir, ipLimit: 1000, appUrl: 'https://planmark.test', mailer: { send: async (m) => void box.push(m) } });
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
const lastCode = (to) => box.filter((m) => m.to === to && /^\d{6}/.test(m.subject)).at(-1).subject.slice(0, 6);
const shot = (page, name) => (SHOTS ? page.waitForTimeout(250).then(() => page.screenshot({ path: path.join(SHOTS, `${name}.png`) })) : null);

async function signUp(page, name, email) {
  if (await page.locator('[data-mode=register]').count()) await page.click('[data-mode=register]');
  await page.fill('[name=name]', name);
  if (await page.locator('[name=email]').isEditable()) await page.fill('[name=email]', email);
  await page.fill('[name=password]', PW);
  await page.click('#auth-form [type=submit]');
  await page.waitForSelector('text=Confirma tu correo');
}
async function confirmCode(page, email) {
  await page.fill('[name=code]', lastCode(email));
  await page.click('#auth-form [type=submit]');
  await page.waitForFunction(() => document.querySelector('#view')?.children.length > 0, null, { timeout: 15000 });
}
async function invite(page, email, role) {
  await page.click('#invite');
  await page.waitForFunction(() => document.activeElement?.name === 'email');
  await page.fill('.modal [name=email]', email);
  await page.check(`.modal [name=role][value=${role}]`);
}

for (const desktop of [false, true]) {
  test(`invitar por correo con rol (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const t = desktop ? 'pc' : 'tel';
    const [boss, guest] = [`jefa-${t}@x.test`, `luis-${t}@x.test`];
    const a = await newPhone(browser, { desktop });
    await a.page.goto(url);
    await a.page.waitForSelector('#auth-form');
    await signUp(a.page, 'Rosa Quispe', boss);
    // Recargar sin confirmar: sigue pidiendo el código; uno equivocado avisa
    await a.page.reload();
    await a.page.waitForSelector('text=Confirma tu correo');
    await a.page.fill('[name=code]', lastCode(boss) === '000000' ? '111111' : '000000');
    await a.page.click('#auth-form [type=submit]');
    await a.page.waitForSelector('.auth-error');
    await shot(a.page, `${t}-codigo`);
    await confirmCode(a.page, boss);

    const pid = await a.page.evaluate(async () => {
      const { createProject } = await import('/js/core/db.js');
      const p = await createProject({ name: 'Hospital Norte' });
      await (await import('/js/core/sync.js')).syncNow();
      return p.id;
    });
    await a.page.evaluate((id) => (location.hash = `#/p/${id}/team`), pid);
    await a.page.waitForSelector('#invite');
    await settle(a.page);
    assert.equal(await a.page.locator('.access-list select').count(), 0, 'nadie cambia su propio rol');
    await invite(a.page, guest, 'seguidor');
    await shot(a.page, `${t}-invitar`);
    await a.page.click('.modal [type=submit]');
    await a.page.waitForSelector('text=Invitación enviada');
    await shot(a.page, `${t}-enviada`);
    await a.page.click('.modal [data-close]');
    await a.page.waitForSelector(`.access-list .pending:has-text("${guest}")`);
    await a.page.locator('#access').scrollIntoViewIfNeeded();
    await shot(a.page, `${t}-accesos`);

    // La otra persona abre el enlace del correo: proyecto y rol a la vista, email fijo
    const link = box.filter((m) => m.to === guest).at(-1).text.match(/#\/invite\/\S+/)[0];
    const b = await newPhone(browser, { desktop });
    await b.page.goto(url + link);
    await b.page.waitForSelector('.auth-invite strong');
    assert.match(await b.page.textContent('.auth-invite'), /Rosa Quispe te invita a Hospital Norte como seguidor/);
    assert.equal(await b.page.inputValue('[name=email]'), guest);
    assert.equal(await b.page.locator('[name=email]').isEditable(), false);
    await shot(b.page, `${t}-enlace`);
    await signUp(b.page, 'Luis Rojas', guest);
    await confirmCode(b.page, guest);
    await b.page.waitForFunction((id) => location.hash.includes(id), pid);
    await b.page.waitForFunction((id) => document.querySelector('#view')?.children.length > 0 && location.hash.includes(id), pid);
    const role = await b.page.evaluate(async (id) => (await import('/js/core/sync.js')).roleOf(id), pid);
    assert.equal(role, 'seguidor');
    await b.page.evaluate((id) => (location.hash = `#/p/${id}/team`), pid);
    await b.page.waitForSelector('#access .access-list');
    assert.equal(await b.page.locator('#invite, #access select').count(), 0, 'el invitado no invita ni cambia roles');

    // Quedó en el Equipo de la jefa, listo para asignarle tareas; ella es la propietaria
    await a.page.evaluate(async () => (await import('/js/core/sync.js')).syncNow());
    await a.page.waitForSelector('.member-card:has-text("Luis Rojas")');
    await a.page.reload();
    await a.page.waitForSelector('.access-list li:has-text("Luis Rojas") select');
    assert.match(await a.page.textContent('.access-list li:has-text("Rosa Quispe")'), /Propietario/);
    await shot(a.page, `${t}-equipo`);
    // Como administrador puede invitar, pero no quitar a la propietaria ni eliminar el proyecto
    await a.page.evaluate(async ([id, g]) => {
      const { api } = await import('/js/core/sync.js');
      const { members } = await api(`/projects/${id}/access`);
      await api(`/projects/${id}/access/${members.find((x) => x.email === g).userId}`, { method: 'PATCH', body: { role: 'admin' } });
    }, [pid, guest]);
    await b.page.evaluate(async () => (await import('/js/core/sync.js')).syncNow());
    await b.page.waitForSelector('#invite', { timeout: 20000 }); // sin recargar
    assert.equal(await b.page.evaluate(() => document.body.classList.contains('readonly')), false);
    assert.equal(await b.page.locator('#access select, #access [data-revoke]').count(), 0);
    await b.page.evaluate((id) => (location.hash = `#/p/${id}/settings`), pid);
    await b.page.waitForSelector('#backup-zip');
    assert.equal(await b.page.locator('#delete').count(), 0, 'solo la propietaria elimina el proyecto');

    // Segundo proyecto: ya tiene cuenta, la ve en su inicio y se une
    await a.page.evaluate(async (g) => {
      const { createProject } = await import('/js/core/db.js');
      const s = await import('/js/core/sync.js');
      const p = await createProject({ name: 'Torre Sur' });
      await s.syncNow();
      await s.api(`/projects/${p.id}/access`, { method: 'POST', body: { email: g, role: 'miembro' } });
    }, guest);
    await openApp(b.page, url);
    await b.page.waitForSelector('.inv-card');
    assert.match(await b.page.textContent('.inv-card'), /Torre Sur[\s\S]*Rosa Quispe te invita como Miembro/);
    await shot(b.page, `${t}-inicio`);
    await b.page.click('[data-accept]');
    await b.page.waitForURL(/#\/p\//);
    await openApp(b.page, url);
    await b.page.waitForFunction(() => document.querySelectorAll('.project-card').length === 2);

    // Con la cuenta equivocada: se explica y se ofrece cambiar de cuenta
    const other = await a.page.evaluate(async (id) => (await import('/js/core/sync.js')).api(`/projects/${id}/access`, { method: 'POST', body: { email: 'otra@x.test', role: 'admin' } }), pid);
    await b.page.goto(`${url}#/invite/${other.token}`);
    await b.page.waitForSelector('#switch-account');
    await b.page.click('#switch-account');
    await b.page.waitForSelector('.auth-invite strong');
    assert.equal(await b.page.inputValue('[name=email]'), 'otra@x.test');

    // El menú del proyecto invita en vez de enviar una copia
    await openApp(a.page, url);
    await a.page.click('.project-card:has-text("Hospital Norte") [data-pmenu]');
    await a.page.waitForSelector('[data-pm=invite]');
    assert.equal(await a.page.locator('[data-pm=share]').count(), 0);
    await a.page.click('[data-pm=invite]');
    await a.page.waitForSelector('.inv-roles');
    await expectNoErrors(a.page, a.errors);
    await expectNoErrors(b.page, b.errors);
    await a.context.close();
    await b.context.close();
  });
}

test('olvidar la contraseña: el código llega por correo', async () => {
  const { page, context, errors } = await newPhone(browser);
  await page.goto(url);
  await page.waitForSelector('#auth-form');
  await signUp(page, 'Ana', 'olvido@x.test');
  await confirmCode(page, 'olvido@x.test');
  // Preferencias que se estaban guardando al cerrar la sesión: no cuenta como error (nº 284)
  await page.evaluate(async () => (await import('/js/core/prefs.js')).startPrefsSync(() => Promise.reject(Object.assign(new Error('La sesión ha caducado'), { status: 401 })), null));
  await page.evaluate(async () => (await import('/js/core/sync.js')).logout());
  await page.waitForSelector('[data-mode=recover]');
  await page.click('[data-mode=recover]');
  await page.fill('[name=email]', 'olvido@x.test');
  await page.click('#send-code');
  await page.waitForSelector('.auth-note');
  assert.equal(await page.inputValue('[name=email]'), 'olvido@x.test');
  await page.fill('[name=code]', box.at(-1).text.match(/[A-Z2-9]{4}(-[A-Z2-9]{4}){2}/)[0]);
  await page.fill('[name=password]', 'otra-clave-1');
  await page.click('#auth-form [type=submit]');
  await page.waitForFunction(() => document.querySelector('#view')?.children.length > 0);
  await expectNoErrors(page, errors);
  await context.close();
});
