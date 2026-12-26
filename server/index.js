// Arranque del servidor: `npm start`
// Variables: PORT, HOST, DATA_DIR, TRUST_PROXY=1 (detrás de Render, Fly.io, nginx…; 2 si hay dos proxies seguidos), CORS_ORIGINS (p. ej.
// «https://crisfervas.github.io»; por defecto cualquiera), BACKUP_QUOTA_GB (espacio de copias por usuario, 20 por defecto),
// SNAPSHOT_DAYS (copias diarias de la base de datos que se guardan en DATA_DIR/snapshots, 7 por defecto; 0 = ninguna).
// Correos (nº 251): SMTP_URL (smtps://usuario:clave@servidor:465), MAIL_FROM («PlanMark <avisos@tudominio.pe>») y APP_URL (dirección
// pública de la app, https://…). Con ellos se envían las invitaciones y se exige confirmar el email; sin ellos, se reparte el enlace.
// Espacio (nº 267): PROJECT_QUOTA_GB (archivos por proyecto, 50 por defecto; 0 = sin límite) y MIN_FREE_GB (lo que se deja libre en el disco, 1).
// Para un servidor abierto a internet, arrancar con `npm run start:seguro` o Docker y seguir docs/seguridad/servidor.md.
// Límites contra abusos (nº 217): IP_LIMIT (accesos por IP cada 10 min, 30), API_LIMIT (peticiones sin sesión por IP y minuto,
// 1200), USER_LIMIT (peticiones por sesión y minuto, 600). Subir IP_LIMIT solo en un servidor de pruebas de carga, nunca en el real.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app.js';
import { startSnapshots } from './snapshot.js';
import { createMailer } from './mail.js';
import { lockData, warnings } from './hardening.js';

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0';
const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const log = (m) => console.log(`[${new Date().toISOString()}] ${m}`);
const num = (name, def) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : def);
// Hilos de Node para archivos y contraseñas: 8 en vez de 4 (las contraseñas usan entre 2 y 4 según los núcleos, ver la cola en app.js)
process.env.UV_THREADPOOL_SIZE ||= '8';

const gb = (name, def) => (Number(process.env[name]) >= 0 && process.env[name] ? Number(process.env[name]) : def) * 1024 ** 3;
fs.mkdirSync(dataDir, { recursive: true });
lockData(dataDir, log);

const { SMTP_URL, MAIL_FROM } = process.env;
const appUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
let mailer = null;
if (SMTP_URL) {
  if (!/^https?:\/\/[^/]+/.test(appUrl)) throw new Error('Con SMTP_URL hace falta APP_URL (la dirección pública de la app, p. ej. https://planmark.pe) para los enlaces de los correos');
  mailer = createMailer({ url: SMTP_URL, from: MAIL_FROM });
}

const trustProxy = /^\d+$/.test(process.env.TRUST_PROXY || '') ? Number(process.env.TRUST_PROXY) : /^(true|yes|si|sí)$/i.test(process.env.TRUST_PROXY || '');
const corsOrigins = process.env.CORS_ORIGINS || '*';
const ipLimit = num('IP_LIMIT', 30);
const server = createApp({
  mailer,
  appUrl,
  dataDir,
  log,
  trustProxy,
  corsOrigins,
  backupQuota: (Number(process.env.BACKUP_QUOTA_GB) || 20) * 1024 ** 3,
  projectQuota: gb('PROJECT_QUOTA_GB', 50),
  minFree: gb('MIN_FREE_GB', 1),
  ipLimit,
  apiLimit: num('API_LIMIT', 1200),
  userLimit: num('USER_LIMIT', 600),
  hashSlots: Math.min(4, Math.max(2, os.availableParallelism() - 1)),
});
server.listen(port, host, () => {
  console.log(`PlanMark escuchando en http://localhost:${port}  (datos en ${dataDir})`);
  for (const w of warnings({ env: process.env, trustProxy, mailer, corsOrigins, ipLimit, dataDir, root: path.resolve(import.meta.dirname, '..') })) console.log(`· Seguridad: ${w}`);
  const days = process.env.SNAPSHOT_DAYS;
  startSnapshots(dataDir, { keep: days === undefined || days === '' ? 7 : Math.max(0, Number(days) || 0), log });
});

// Un fallo inesperado queda registrado; si fuera grave, se apaga para que el alojamiento lo reinicie limpio
process.on('unhandledRejection', (err) => log(`promesa sin controlar: ${err?.stack || err}`));
process.on('uncaughtException', (err) => {
  log(`error sin controlar: ${err?.stack || err}`);
  shutdown(1);
});

// Apagado ordenado: deja de aceptar conexiones, cierra las inactivas y, si alguna tarda más de 10 s, sale igualmente
function shutdown(code = 0) {
  server.close(() => process.exit(code));
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(code), 10000).unref();
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => shutdown(0));
