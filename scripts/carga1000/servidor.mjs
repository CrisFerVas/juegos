// Servidor de PlanMark para la prueba de 1000 usuarios (nº 216), en su propio proceso para medirlo sin la carga de los clientes.
// Lo arranca scripts/carga1000.mjs con fork(); cada segundo le envía CPU, memoria y retardo del bucle de eventos.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createApp } from '../../server/app.js';

const dataDir = process.argv[2];
// Todos los usuarios simulados salen de la misma IP (127.0.0.1): se quitan los límites por IP, que en producción frenan abusos
// (límite por persona y cola de contraseñas como en producción, nº 217)
const server = createApp({ dataDir, ipLimit: 1e9, apiLimit: 1e9 });
let open = 0;
server.on('connection', (s) => {
  open++;
  s.on('close', () => open--);
});
server.keepAliveTimeout = 30000;
server.listen(0, '127.0.0.1', () => process.send({ type: 'ready', port: server.address().port }));

const loop = monitorEventLoopDelay({ resolution: 10 });
loop.enable();
let cpu = process.cpuUsage();
let at = performance.now();
setInterval(() => {
  const now = performance.now();
  const used = process.cpuUsage(cpu);
  const mem = process.memoryUsage();
  process.send({
    type: 'metric', t: Date.now(),
    cpu: (used.user + used.system) / 1000 / (now - at) * 100, // % de un núcleo (Node atiende las peticiones en un hilo)
    rss: mem.rss, heap: mem.heapUsed,
    lagP99: loop.percentile(99) / 1e6, lagMax: loop.max / 1e6,
    conns: open,
  });
  loop.reset();
  cpu = process.cpuUsage();
  at = now;
}, 1000);
process.on('message', (m) => m === 'stop' && server.close(() => process.exit(0)));
process.on('disconnect', () => process.exit(0));
