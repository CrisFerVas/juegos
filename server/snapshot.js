// Copia diaria de la base de datos del servidor (nº 211): DATA_DIR/snapshots/obraplan-AAAA-MM-DD.db, las últimas SNAPSHOT_DAYS.
//
// Se hace con `VACUUM INTO` (una copia coherente aunque haya escrituras a la vez, gracias al modo WAL) en un hilo aparte
// (worker_threads): node:sqlite es síncrono y copiar una base de datos grande bloquearía el servidor varios segundos.
// Solo copia la base de datos (usuarios, proyectos, tareas, copias en la nube…); los archivos (planos, fotos) están en
// DATA_DIR/files y DATA_DIR/backups y necesitan la copia del disco del alojamiento.

import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const WORKER = `
const { workerData, parentPort } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(workerData.src);
try {
  db.exec("VACUUM INTO '" + workerData.dest.replace(/'/g, "''") + "'");
} finally {
  db.close();
}
// Una copia que no se puede leer no es una copia (nº 267): se revisa antes de darla por buena y de borrar las antiguas
const copy = new DatabaseSync(workerData.dest, { readOnly: true });
const check = copy.prepare('PRAGMA quick_check').get();
copy.close();
if (Object.values(check)[0] !== 'ok') throw new Error('la copia está dañada: ' + Object.values(check)[0]);
parentPort.postMessage('ok');
`;

const dayName = (d = new Date()) => `obraplan-${d.toISOString().slice(0, 10)}.db`;

/** Hace la copia de hoy si aún no existe y borra las que sobran. Devuelve la ruta de la copia (o null si ya estaba). */
export async function snapshotNow(dataDir, { keep = 7 } = {}) {
  const dir = path.join(dataDir, 'snapshots');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, dayName());
  if (fs.existsSync(dest)) return null;
  const tmp = `${dest}.part`;
  fs.rmSync(tmp, { force: true });
  await new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { eval: true, workerData: { src: path.join(dataDir, 'obraplan.db'), dest: tmp } });
    w.once('message', resolve);
    w.once('error', reject);
    w.once('exit', (code) => code && reject(new Error(`La copia terminó con el código ${code}`)));
  });
  fs.renameSync(tmp, dest);
  const old = fs.readdirSync(dir).filter((f) => /^obraplan-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().reverse().slice(keep);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return dest;
}

/** Copia al arrancar (si hoy no hay) y luego cada hora comprueba si toca la del día. `keep` = 0 la desactiva. */
export function startSnapshots(dataDir, { keep = 7, log = console.log } = {}) {
  if (!keep) return () => {};
  const run = () => snapshotNow(dataDir, { keep })
    .then((f) => f && log(`copia diaria de la base de datos: ${path.basename(f)}`))
    .catch((err) => log(`no se pudo hacer la copia diaria de la base de datos: ${err.message}`));
  run();
  const timer = setInterval(run, 3600000);
  timer.unref();
  return () => clearInterval(timer);
}
