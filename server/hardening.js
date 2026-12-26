// Revisión al arrancar (nº 267): permisos de la carpeta de datos y avisos de lo que falta para un servidor abierto a internet.
import fs from 'node:fs';
import path from 'node:path';

/** Solo la cuenta del servidor puede leer los datos: 700 las carpetas y 600 la base de datos, sus copias y la clave. */
export function lockData(dataDir, log = () => {}) {
  process.umask(0o077); // lo que se cree desde aquí
  if (process.platform === 'win32') return; // en Windows los permisos van por la carpeta del usuario
  const files = fs.readdirSync(dataDir).filter((f) => /^(obraplan\.db.*|clave\.key)$/.test(f));
  const snaps = path.join(dataDir, 'snapshots');
  try {
    for (const d of ['', 'files', 'backups', 'snapshots']) if (fs.existsSync(path.join(dataDir, d))) fs.chmodSync(path.join(dataDir, d), 0o700);
    for (const f of files) fs.chmodSync(path.join(dataDir, f), 0o600);
    if (fs.existsSync(snaps)) for (const f of fs.readdirSync(snaps)) fs.chmodSync(path.join(snaps, f), 0o600);
  } catch (err) {
    log(`seguridad: no se pudieron cerrar los permisos de ${dataDir}: ${err.message}`); // p. ej. un disco montado que no los admite
  }
}

/** Lo que conviene arreglar antes de abrir el servidor a internet. Se escribe en el registro al arrancar. */
export function warnings({ env, trustProxy, mailer, corsOrigins, ipLimit, dataDir, root }) {
  const out = [];
  if (!trustProxy) out.push('TRUST_PROXY sin poner: sin un proxy con HTTPS delante, las contraseñas viajan sin cifrar. Úsalo así solo en tu equipo.');
  if (corsOrigins === '*') out.push('CORS_ORIGINS sin poner: cualquier web puede llamar a la API. Pon la dirección de tu app.');
  if (!mailer) out.push('SMTP_URL sin poner: no se confirma el correo de las cuentas ni se avisa de accesos nuevos.');
  if (ipLimit > 100) out.push(`IP_LIMIT=${ipLimit} es para pruebas de carga: en el servidor real, quítalo.`);
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') out.push('NODE_TLS_REJECT_UNAUTHORIZED=0 acepta certificados falsos: quítalo.');
  if (process.getuid?.() === 0) out.push('El servidor se ejecuta como root: usa una cuenta sin permisos (la imagen de Docker ya lo hace).');
  if (!process.permission) out.push('Node sin «--permission»: arráncalo con «npm run start:seguro» para que solo pueda tocar sus carpetas.');
  if (!path.relative(root, dataDir).startsWith('..') && env.NODE_ENV === 'production') out.push('DATA_DIR está dentro de la carpeta de la app: ponla fuera.');
  return out;
}
