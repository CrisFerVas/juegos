// `npm run start:seguro` (nº 267): el servidor con los permisos de Node al mínimo. Solo puede leer sus archivos y escribir en DATA_DIR; no puede
// abrir otros programas ni leer el resto del disco, aunque un fallo dejara a alguien ejecutar algo dentro. Es lo que usa la imagen de Docker.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(dataDir, { recursive: true });
const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--disable-warning=SecurityWarning', '--permission',
  `--allow-fs-read=${root}`, `--allow-fs-read=${dataDir}`, `--allow-fs-write=${dataDir}`,
  '--allow-worker', // la copia diaria de la base de datos se hace en otro hilo
  path.join(root, 'server/index.js')], { stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 1));
