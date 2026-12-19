// Prueba k6 completa en este ordenador, sin servidor publicado (nº 217): crea un servidor de PlanMark temporal en 127.0.0.1 con
// usuarios y obras inventados, lanza k6 contra él, mide la CPU y la memoria del servidor y genera el informe PDF.
// Uso: node pruebas/k6/local.mjs [usuarios=500] [trabajo|escalones|pico] [minutos] [escalones, p. ej. 500,1000,2000]
// Necesita k6 instalado (https://grafana.com/docs/k6/latest/set-up/install-k6/) o su ruta en la variable K6.
// Nada sale del ordenador: el servidor solo escucha en 127.0.0.1 y su carpeta de datos se borra al terminar.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const [usersArg, mode = 'trabajo', minArg, stepsArg] = process.argv.slice(2);
const steps = mode === 'escalones' ? String(stepsArg || '250,500,1000,2000') : '';
const users = mode === 'escalones' ? Math.max(...steps.split(',').map(Number)) : Number(usersArg) || 500;
const k6 = process.env.K6 || 'k6';
if (spawnSync(k6, ['version']).status !== 0) {
  console.error('No se encuentra k6. Instálalo (Windows: winget install k6 --source winget) o indica su ruta en la variable K6.');
  process.exit(1);
}
const out = path.join(root, 'resultados');
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (/^k6-.*\.json$/.test(f)) fs.rmSync(path.join(out, f));

// 1. Datos de prueba (con el servidor parado: el servidor guarda en memoria el último nº de cambio al arrancar)
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-k6-'));
const { openStore } = await import('../../server/store.js');
openStore(path.join(dataDir, 'obraplan.db')).close();
const seed = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(root, 'server/admin.js'), 'prueba-carga', 'crear', String(users)],
  { env: { ...process.env, DATA_DIR: dataDir }, encoding: 'utf8' });
const password = seed.stdout.match(/^\s+(carga-\S+)\s*$/m)?.[1];
if (!password) throw new Error(`No se pudieron crear los datos de prueba: ${seed.stderr || seed.stdout}`);
console.log(seed.stdout.split('\n')[0]);

// 2. Servidor temporal, con sus medidas cada segundo
const srv = fork(path.join(root, 'scripts/carga1000/servidor.mjs'), [dataDir], {
  execArgv: ['--disable-warning=ExperimentalWarning'], env: { ...process.env, UV_THREADPOOL_SIZE: '8' },
});
const metrics = [];
const port = await new Promise((r) => srv.on('message', (m) => (m.type === 'ready' ? r(m.port) : m.type === 'metric' && metrics.push(m))));
const T0 = Date.now();

// 3. k6
console.log(`k6: ${users} usuarios, escenario ${mode}${steps ? ` (${steps})` : ''}…`);
const code = await new Promise((resolve) => {
  // --no-usage-report: k6 no envía sus estadísticas de uso a Grafana (nada sale del ordenador)
  const p = spawn(k6, ['run', '--quiet', '--no-usage-report', path.join(root, 'pruebas/k6/planmark.js')], {
    cwd: root, stdio: 'inherit',
    env: { ...process.env, BASE_URL: `http://127.0.0.1:${port}`, PASSWORD: password, USUARIOS: String(users), ESCENARIO: mode,
      ...(minArg ? { MINUTOS: minArg } : {}), ...(steps ? { ESCALONES: steps } : {}), SALIDA: path.join(out, 'k6-0.json') },
  });
  p.on('exit', resolve);
});
fs.writeFileSync(path.join(out, 'k6-servidor.json'), JSON.stringify({
  machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), os: `${os.type()} ${os.release()}`, node: process.version },
  local: true, metrics: metrics.filter((m) => m.t >= T0).map((m) => ({ ...m, t: m.t - T0 })),
}));
srv.send('stop');
fs.rmSync(dataDir, { recursive: true, force: true });
console.log(code === 0 ? 'k6 terminó: umbrales cumplidos.' : `k6 terminó con código ${code} (algún umbral no se cumplió o hubo un fallo).`);

// 4. Informe
spawnSync(process.execPath, [path.join(root, 'pruebas/k6/informe.mjs')], { stdio: 'inherit', cwd: root });
process.exit(0);
