// Prueba de carga de PlanMark con k6 (nº 217): usuarios que hacen exactamente lo que hace la app (js/core/sync.js) contra un
// SERVIDOR DE PRUEBAS. Instrucciones en pruebas/k6/LEEME.md. Variables (k6 run -e NOMBRE=valor):
//   BASE_URL   dirección del servidor de pruebas (obligatoria)        PASSWORD  la que dio `npm run admin -- prueba-carga crear`
//   USUARIOS   usuarios en total entre todas las máquinas (100)        TRAMO     «máquina/máquinas», p. ej. 2/4 (0/1)
//   ESCENARIO  trabajo | escalones | pico (trabajo)                    MINUTOS   duración del trabajo o de cada escalón (10 / 3)
//   ESCALONES  usuarios de cada escalón, p. ej. 1000,2500,5000,10000   FOTO_KB   tamaño de cada foto (250)
//   SALIDA     archivo .json del resumen para el informe (resultados/k6-0.json)
import http from 'k6/http';
import exec from 'k6/execution';
import { sleep } from 'k6';
import { Trend, Rate, Counter } from 'k6/metrics';
import crypto from 'k6/crypto';

const E = __ENV;
const BASE = String(E.BASE_URL || '').replace(/\/+$/, '');
const TOTAL = Number(E.USUARIOS) || 100;
const [SHARD, SHARDS] = String(E.TRAMO || '0/1').split('/').map(Number);
const MODE = E.ESCENARIO || 'trabajo';
const MIN = Number(E.MINUTOS) || (MODE === 'escalones' ? 3 : 10);
const STEPS = String(E.ESCALONES || '').split(',').map(Number).filter((n) => n > 0).sort((a, b) => a - b);
const SYNC_EVERY = 15; // s, como SYNC_INTERVAL de la app
const MINE = Math.ceil(TOTAL / SHARDS); // usuarios de esta máquina (como mucho)
if (!BASE) throw new Error('Falta BASE_URL: la dirección del servidor de PRUEBAS (nunca el que usan las personas)');
if (!E.PASSWORD) throw new Error('Falta PASSWORD: la que mostró «npm run admin -- prueba-carga crear»');
if (MODE === 'escalones' && !STEPS.length) throw new Error('ESCENARIO=escalones necesita ESCALONES, p. ej. 1000,2500,5000');

// ---------- Escenarios ----------
const share = (n) => Math.max(1, Math.round(n / SHARDS));
const RAMP = Math.max(1, Math.ceil(TOTAL / 2000)); // min de entrada: ~33 accesos/s en total (la cola de contraseñas da ~75/s)
let stages, total;
if (MODE === 'escalones') {
  stages = STEPS.flatMap((n) => [{ duration: '30s', target: share(n) }, { duration: `${MIN * 60 - 30}s`, target: share(n) }]);
  total = STEPS.length * MIN;
} else if (MODE === 'pico') {
  // Inicio de turno: todos abren la app y escriben la contraseña en 2 minutos
  stages = [{ duration: '2m', target: share(TOTAL) }, { duration: `${MIN}m`, target: share(TOTAL) }];
  total = 2 + MIN;
} else {
  stages = [{ duration: `${RAMP}m`, target: share(TOTAL) }, { duration: `${MIN}m`, target: share(TOTAL) }];
  total = RAMP + MIN;
}
// Una submedida por minuto y por escalón (se piden como «umbrales» que siempre se cumplen: es la forma de que k6 las resuma)
const perMinute = {};
for (let m = 0; m <= total + 1; m++) {
  perMinute[`sync_ms{min:${m}}`] = ['max>=0'];
  perMinute[`peticiones{min:${m}}`] = ['count>=0'];
  perMinute[`errores{min:${m}}`] = ['rate>=0'];
}
STEPS.forEach((n, k) => {
  perMinute[`sync_ms{paso:${k}}`] = ['max>=0'];
  perMinute[`errores{paso:${k}}`] = ['rate>=0'];
  perMinute[`peticiones{paso:${k}}`] = ['count>=0'];
});

export const options = {
  scenarios: { planmark: { executor: 'ramping-vus', startVUs: 0, stages, gracefulRampDown: '20s', gracefulStop: '30s' } },
  thresholds: {
    // Criterios de «superada» fijados de antemano
    sync_ms: ['p(95)<300'],
    errores: ['rate<0.001'],
    ...perMinute,
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max', 'count'],
  discardResponseBodies: false,
  noConnectionReuse: false,
  userAgent: 'PlanMark-k6 (prueba de carga)',
};

// ---------- Medidas ----------
const T = {
  login: new Trend('login_ms', true), inicial: new Trend('inicial_ms', true), sync: new Trend('sync_ms', true),
  subir: new Trend('subir_foto_ms', true), abrir: new Trend('abrir_foto_ms', true),
};
const llegada = new Trend('llegada_s');
const errores = new Rate('errores');
const peticiones = new Counter('peticiones');
const ocupado = new Counter('ocupado'); // accesos que recibieron 503/429 y se reintentaron
const rechazados = new Counter('rechazados');
const PHOTO = new Uint8Array((Number(E.FOTO_KB) || 250) * 1024).map((_, i) => (i * 31 + 7) & 255).buffer;

// Minuto (y escalón) de la prueba en que ocurre cada petición, contado desde que empezó el escenario
const tags = () => {
  const since = (Date.now() - exec.scenario.startTime) / 60000;
  const t = { min: String(Math.floor(since)) };
  if (STEPS.length) t.paso = String(Math.min(STEPS.length - 1, Math.floor(since / MIN)));
  return t;
};
function call(trend, method, path, body, params = {}) {
  const tg = tags();
  const res = http.request(method, BASE + path, body, { ...params, tags: { ...tg, name: path.split('/').slice(0, 3).join('/') }, timeout: '60s' });
  trend.add(res.timings.duration, tg);
  peticiones.add(1, tg);
  const bad = res.status === 0 || res.status >= 500 || (res.status >= 400 && res.status !== 404);
  const busy = trend === T.login && (res.status === 503 || res.status === 429);
  errores.add(bad && !busy, tg);
  return res;
}

// ---------- Estado de cada usuario (cada VU es una persona) ----------
let me = null; // { token, id, name, projectId }
let cursors = {};
const tasks = new Map(); // id → tarea (como mucho 60, para comentar y cambiar estados)
const mine = [];
const seen = new Set();
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const uuid = () => crypto.md5(`${Math.random()}${Date.now()}${exec.vu.idInTest}`, 'hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

function login() {
  const index = SHARD + (exec.vu.idInTest - 1) * SHARDS; // reparto intercalado: cada máquina toca todas las obras
  if (index >= TOTAL) return sleep(60);
  for (let i = 0; i < 10; i++) {
    const res = call(T.login, 'POST', '/api/login', JSON.stringify({ email: `carga${index}@prueba.invalid`, password: E.PASSWORD }), { headers: { 'Content-Type': 'application/json' } });
    if (res.status === 200) {
      const out = res.json();
      me = { token: out.token, id: out.user.id, name: out.user.name, projectId: `carga-obra${String(Math.floor(index / 20)).padStart(4, '0')}` };
      return sync(T.inicial, false);
    }
    if (res.status !== 503 && res.status !== 429) return sleep(30); // cuenta inexistente o contraseña mal: no insistir
    ocupado.add(1);
    sleep(2 + Math.random() * 4);
  }
}

function sync(trend, actions) {
  const auth = { headers: { Authorization: `Bearer ${me.token}`, 'Content-Type': 'application/json' } };
  const changes = [];
  let photo = null;
  const list = [...tasks.values()];
  if (actions && Math.random() < 0.25 && list.length) {
    const r = Math.random();
    if (r < 0.5) {
      const t = pick(list);
      const c = { id: uuid(), at: Date.now(), text: `Comentario de prueba de ${me.name}`, author: me.name, authorId: me.id };
      changes.push({ store: 'tasks', id: t.id, projectId: me.projectId, op: 'put', rev: Date.now(), data: { ...t, comments: [...(t.comments || []), c] } });
    } else if (r < 0.8 || !mine.length) {
      const id = uuid();
      const data = { id, projectId: me.projectId, title: `Tarea de ${me.name}`, number: null, status: 'p2', category: 'General', comments: [],
        activity: [{ at: Date.now(), text: 'Creada' }], createdAt: Date.now(), updatedAt: Date.now(), _t0: Date.now() };
      changes.push({ store: 'tasks', id, projectId: me.projectId, op: 'put', rev: Date.now(), data });
      mine.push(id);
      seen.add(id);
    } else {
      const t = tasks.get(pick(mine));
      if (t) changes.push({ store: 'tasks', id: t.id, projectId: me.projectId, op: 'put', rev: Date.now(), data: { ...t, status: t.status === 'done' ? 'p2' : 'done', updatedAt: Date.now() } });
    }
  }
  if (actions && Math.random() < SYNC_EVERY / 240) { // una foto cada ~4 min por persona
    const id = uuid();
    photo = { id, projectId: me.projectId, name: `foto-${id.slice(0, 8)}.jpg`, type: 'image/jpeg', size: PHOTO.byteLength, createdAt: Date.now(), _t0: Date.now() };
    changes.push({ store: 'files', id, projectId: me.projectId, op: 'put', rev: Date.now(), data: photo });
  }
  const fresh = [];
  let send = changes;
  for (let page = 0; page < 50; page++) {
    const res = call(trend, 'POST', '/api/sync', JSON.stringify({ changes: send, cursors }), auth);
    send = [];
    if (res.status === 401) return (me = null); // sesión perdida: volverá a entrar
    if (res.status !== 200) return;
    const out = res.json();
    if (page === 0 && out.rejected?.length) rechazados.add(out.rejected.length);
    for (const c of out.changes) {
      if (c.store === 'tasks' && !c.deleted) {
        if (tasks.size < 60 || tasks.has(c.id)) tasks.set(c.id, c.data);
        if (c.data._t0 && !seen.has(c.id) && trend !== T.inicial) llegada.add((Date.now() - c.data._t0) / 1000, tags());
      }
      if (c.store === 'files' && c.data?._t0 && !seen.has(c.id) && trend !== T.inicial) fresh.push(c.id);
      seen.add(c.id);
    }
    cursors = out.cursors;
    if (!out.more) break;
  }
  if (seen.size > 5000) seen.clear(); // que la memoria de cada usuario no crezca sin fin
  // Como la app: los archivos se suben después de los datos, y se abren algunas fotos nuevas de los compañeros
  if (photo) call(T.subir, 'PUT', `/api/files/${photo.id}`, PHOTO, { headers: { Authorization: `Bearer ${me.token}`, 'X-Project-Id': me.projectId, 'Content-Type': 'application/octet-stream' } });
  for (const id of fresh) if (Math.random() < 0.2) call(T.abrir, 'GET', `/api/files/${id}`, null, { headers: { Authorization: `Bearer ${me.token}` }, responseType: 'none' });
}

export default function () {
  if (!me) {
    sleep(Math.random() * 3); // que no entren todos en el mismo milisegundo
    login();
    return;
  }
  sleep(SYNC_EVERY * (0.9 + Math.random() * 0.2));
  sync(T.sync, true);
}

// Resumen para el informe: sin la dirección del servidor ni contraseñas (el archivo puede acabar en un artefacto público)
export function handleSummary(data) {
  const out = E.SALIDA || `resultados/k6-${SHARD}.json`;
  const info = { shard: SHARD, shards: SHARDS, users: TOTAL, mode: MODE, minutes: MIN, steps: STEPS, totalMin: total, fotoKB: Number(E.FOTO_KB) || 250, date: new Date().toISOString() };
  return { [out]: JSON.stringify({ info, metrics: data.metrics, state: data.state }), stdout: resumen(data) };
}
function resumen(data) {
  const m = data.metrics, v = (k, s) => (m[k] ? m[k].values[s] : 0);
  return `\nPlanMark · k6 (${MODE}, ${TOTAL} usuarios, máquina ${SHARD + 1}/${SHARDS})\n` +
    `  peticiones ${v('peticiones', 'count')} · errores ${(v('errores', 'rate') * 100).toFixed(2)} % · «ocupado» ${v('ocupado', 'count')}\n` +
    `  sync p50 ${v('sync_ms', 'med').toFixed(0)} ms · p95 ${v('sync_ms', 'p(95)').toFixed(0)} ms · p99 ${v('sync_ms', 'p(99)').toFixed(0)} ms\n` +
    `  llegada a compañeros p95 ${v('llegada_s', 'p(95)').toFixed(1)} s\n`;
}
