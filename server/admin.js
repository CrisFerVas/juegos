// Tareas de administración del servidor desde la línea de comandos.
//   npm run admin -- reset-password <email> [horas]   Código de un solo uso para restablecer la contraseña
//   npm run admin -- users                            Lista de cuentas
//   npm run admin -- actividad [email] [cuántos]      Registro de seguridad: accesos, contraseñas, permisos (nº 267)
//   npm run admin -- quitar-dos-pasos <email>         Si perdió el teléfono y los códigos de recuperación
//   npm run admin -- prueba-carga crear <usuarios>    Cuentas y obras inventadas para las pruebas k6 (nº 217); solo en un
//   npm run admin -- prueba-carga borrar              servidor de pruebas: se niega si hay cuentas reales
// Usa la misma carpeta de datos que el servidor (DATA_DIR, por defecto ./data). Puede ejecutarse con el servidor en marcha.
import path from 'node:path';
import fs from 'node:fs';
import { openStore } from './store.js';
import crypto from 'node:crypto';
import { makeCode, hashCode, hashPassword } from './app.js';

const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const file = path.join(dataDir, 'obraplan.db');
const [cmd, ...args] = process.argv.slice(2);

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
if (!fs.existsSync(file)) fail(`No hay datos en ${dataDir} (variable DATA_DIR).`);
const store = openStore(file);
const { q, db } = store;

if (cmd === 'reset-password') {
  const email = String(args[0] || '').trim().toLowerCase();
  const hours = Math.min(168, Math.max(1, Number(args[1]) || 24));
  const user = email && q.userByEmail.get(email);
  if (!user) fail(`No existe ninguna cuenta con el email «${email}».`);
  const code = makeCode(3);
  q.insertResetCode.run(hashCode(code), user.id, Date.now() + hours * 3600000);
  console.log(`Código para ${user.name} <${user.email}> (válido ${hours} h, un solo uso):\n\n    ${code}\n`);
  console.log('En la app: Iniciar sesión › ¿Olvidaste tu contraseña? › introduce el email, este código y la contraseña nueva.');
} else if (cmd === 'users') {
  const rows = db.prepare(`SELECT u.email, u.name, u.created_at, COUNT(m.project_id) AS projects
    FROM users u LEFT JOIN memberships m ON m.user_id = u.id GROUP BY u.id ORDER BY u.created_at`).all();
  for (const r of rows) console.log(`${r.email}\t${r.name}\t${r.projects} proyecto(s)\t${new Date(r.created_at).toISOString().slice(0, 10)}`);
  if (!rows.length) console.log('No hay cuentas.');
} else if (cmd === 'actividad') {
  const email = args.find((a) => a.includes('@'))?.trim().toLowerCase();
  const limit = Math.min(10000, Number(args.find((a) => /^\d+$/.test(a))) || 100);
  const user = email && q.userByEmail.get(email);
  if (email && !user) fail(`No existe ninguna cuenta con el email «${email}».`);
  const rows = user ? q.auditOf.all(user.id, limit).map((r) => ({ ...r, email })) : q.auditAll.all(limit);
  for (const r of rows.reverse()) console.log([new Date(r.at).toISOString(), r.event, r.email || r.user_id || '-', r.ip || '-', r.device || '-', r.detail || ''].join('\t'));
  if (!rows.length) console.log('Aún no hay nada anotado.');
} else if (cmd === 'quitar-dos-pasos') {
  const email = String(args[0] || '').trim().toLowerCase();
  const user = email && q.userByEmail.get(email);
  if (!user) fail(`No existe ninguna cuenta con el email «${email}».`);
  if (!user.totp_on) fail('Esa cuenta no tiene la verificación en dos pasos activada.');
  q.setTotp.run(null, null, null, user.id);
  q.deleteSessionsOf.run(user.id);
  q.insertAudit.run(Date.now(), user.id, 'dos pasos quitada por el administrador del servidor', null, null, null);
  console.log('Quitada, y cerradas sus sesiones. Comprueba antes, por otro medio (una llamada), que de verdad te lo pide esa persona.');
} else if (cmd === 'prueba-carga') {
  await loadTestData(args[0], Number(args[1]));
} else {
  console.log('Uso:\n  npm run admin -- reset-password <email> [horas]\n  npm run admin -- users\n  npm run admin -- actividad [email] [cuántos]\n  npm run admin -- quitar-dos-pasos <email>\n  npm run admin -- prueba-carga crear <usuarios> | borrar');
}

/**
 * Datos inventados para las pruebas de carga con k6 (pruebas/k6, nº 217): cuentas carga<N>@prueba.invalid (el dominio .invalid
 * no existe: nunca es el email de nadie), obras de 20 personas con 100 tareas cada una. Se crean directamente en la base de
 * datos (registrar 10 000 cuentas por la API tardaría minutos y chocaría con los límites contra abusos). Se niega a hacerlo si
 * el servidor tiene cuentas reales: estas pruebas van contra un servidor de pruebas, nunca contra el que usan las personas.
 */
async function loadTestData(action, count) {
  const TEST = '%@prueba.invalid';
  if (action === 'borrar') {
    const ids = db.prepare('SELECT id FROM users WHERE email LIKE ?').all(TEST).map((r) => r.id);
    store.transaction(() => {
      db.prepare("DELETE FROM docs WHERE project_id LIKE 'carga-obra%'").run();
      db.prepare("DELETE FROM memberships WHERE project_id LIKE 'carga-obra%'").run();
      for (const id of ids) q.deleteUser.run(id);
    });
    // Fotos que subieron los usuarios de prueba
    const files = path.join(dataDir, 'files');
    for (const dir of fs.existsSync(files) ? fs.readdirSync(files) : []) {
      if (dir.startsWith('carga-obra')) fs.rmSync(path.join(files, dir), { recursive: true, force: true });
    }
    console.log(`Borradas ${ids.length} cuentas de prueba y sus obras.`);
    return;
  }
  if (action !== 'crear' || !(count > 0)) fail('Uso: npm run admin -- prueba-carga crear <usuarios> | borrar');
  const real = db.prepare('SELECT COUNT(*) AS n FROM users WHERE email NOT LIKE ?').get(TEST).n;
  if (real > 0 && !args.includes('--forzar')) {
    fail(`Este servidor tiene ${real} cuenta(s) reales: las pruebas de carga se hacen en un servidor de pruebas aparte.`);
  }
  const TEAM = 20, TASKS = 100;
  // Una contraseña nueva y aleatoria en cada preparación (todas las cuentas de prueba la comparten)
  const password = `carga-${crypto.randomBytes(9).toString('base64url')}`;
  const pass = await hashPassword(password);
  const now = Date.now();
  const exists = db.prepare('SELECT 1 FROM users WHERE email = ?');
  let made = 0;
  store.transaction(() => {
    for (let i = 0; i < count; i++) {
      const email = `carga${i}@prueba.invalid`;
      const pid = `carga-obra${String(Math.floor(i / TEAM)).padStart(4, '0')}`;
      if (exists.get(email)) {
        q.updateUserPass.run(pass, db.prepare('SELECT id FROM users WHERE email = ?').get(email).id);
        continue;
      }
      const id = crypto.randomUUID();
      q.insertUser.run(id, email, `Usuario de prueba ${i}`, pass, now);
      q.verifyUser.run(email, now, id); // no hay buzón donde confirmarlo
      q.setMembership.run(pid, id, i % TEAM === 0 ? 'admin' : 'miembro', now);
      made++;
      if (i % TEAM) continue;
      q.upsertDoc.run('projects', pid, pid, JSON.stringify({ id: pid, name: `Obra de prueba ${i / TEAM + 1}`, categories: ['General'] }), 1, 0, store.nextSeq(), id);
      for (let t = 0; t < TASKS; t++) {
        const data = { id: `${pid}_t${t}`, projectId: pid, title: `Tarea inicial ${t + 1}`, number: t + 1, status: 'p2', category: 'General',
          comments: [], activity: [], createdAt: now, createdById: id };
        q.upsertDoc.run('tasks', data.id, pid, JSON.stringify(data), 1, 0, store.nextSeq(), id);
      }
    }
  });
  console.log(`Cuentas de prueba: ${made} nuevas (${count} en total), obras de ${TEAM} personas con ${TASKS} tareas.`);
  console.log(`Contraseña de todas ellas (dásela a k6 como PASSWORD; no la publiques):\n\n    ${password}\n`);
  console.log('Al terminar las pruebas: npm run admin -- prueba-carga borrar');
}
store.close();
