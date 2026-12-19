// Informe en PDF de la prueba de 1000 usuarios (nº 216) y de la escalonada (nº 217): lee el .json de scripts/carga1000.mjs y genera
// el PDF con las gráficas (SVG) y las tablas, con el Chromium de Playwright. Con escalones añade la tabla y las gráficas por escalón.
// Uso: node scripts/carga1000-informe.mjs [resultados.json] [salida.pdf]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const IN = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL('../docs/carga1000-resultados.json', import.meta.url));
const r = JSON.parse(fs.readFileSync(IN, 'utf8'));
const OUT = process.argv[3] ? path.resolve(process.argv[3])
  : fileURLToPath(new URL(r.params.steps ? '../resultados/PlanMark-prueba-escalonada.pdf' : '../docs/PlanMark-prueba-1000-usuarios.pdf', import.meta.url));
const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version.split('.')[1];
const P = r.params;
const C = { s1: '#257de0', s2: '#f47230', s3: '#00b894', text: '#191919', muted: '#666666', grid: '#e6e8ec', band: '#f3f5f8' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n, d = 0) => Number(n).toLocaleString('es-PE', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (list, p) => {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
// Máximo sin «...» (con cientos de miles de valores, Math.max(...lista) desborda la pila)
const most = (list) => list.reduce((m, x) => (x > m ? x : m), 0);
const isErr = (s) => s === 0 || s >= 500 || (s >= 400 && s !== 404);
// Un acceso que el servidor pide repetir (503 cola de contraseñas llena, 429) no es un fallo: el usuario lo reintenta y entra
const isBusy = (e) => e[1] === 'login' && (e[3] === 503 || e[3] === 429);
const failed = (e) => isErr(e[3]) && !isBusy(e);

// ---------- Datos ----------
const ev = r.events; // [t ms, tipo, ms, estado]
const end = most(ev.map((e) => e[0])) / 1000;
const STEPS = P.steps || null;
const stepS = P.steadyMin * 60; // con escalones, duración de cada uno
const steadyFrom = STEPS ? 0 : P.rampS, steadyTo = STEPS ? STEPS.length * stepS : P.rampS + P.steadyMin * 60;
const BIN = 5;
const bins = Math.ceil(end / BIN) + 1;
const rps = Array(bins).fill(0), errs = Array(bins).fill(0), lat = Array.from({ length: bins }, () => []);
for (const [t, k, ms, s] of ev) {
  const b = Math.floor(t / 1000 / BIN);
  rps[b] += 1 / BIN;
  if (failed([t, k, ms, s])) errs[b]++;
  if (k === 'sync' || k === 'rafaga' || k === 'sync-final') lat[b].push(ms);
}
// Conectados: cada usuario hace una descarga inicial al entrar (con o sin escribir la contraseña)
const joins = ev.filter((e) => e[1] === 'sync-inicial').map((e) => e[0] / 1000).sort((a, b) => a - b);
const online = Array.from({ length: bins }, (_, b) => [b * BIN, joins.filter((t) => t <= b * BIN).length]);
const kinds = [
  ['login', 'Inicio de sesión'], ['sync-inicial', 'Descarga inicial (proyecto completo)'], ['sync', 'Sincronización cada 15 s'],
  ['subir-foto', 'Subir foto (250 KB)'], ['descargar-foto', 'Abrir foto de un compañero'], ['rafaga', `Ráfaga: ${fmt(P.users)} a la vez`], ['sync-final', 'Sincronización final'],
];
const steady = ev.filter((e) => e[0] / 1000 >= steadyFrom && e[0] / 1000 < steadyTo);
const total = ev.length, totalErr = ev.filter(failed).length, totalBusy = ev.filter(isBusy).length;
const syncSteady = steady.filter((e) => e[1] === 'sync').map((e) => e[2]);
const srvSteady = r.server.filter((m) => m.t / 1000 >= steadyFrom && m.t / 1000 < steadyTo);
const maxOf = (a, f) => a.reduce((m, x) => Math.max(m, f(x)), 0);
const avgOf = (a, f) => a.reduce((s, x) => s + f(x), 0) / Math.max(1, a.length);
const prop = r.propagation.map((p) => p[1] / 1000);
const phoneProp = (r.phones || []).flatMap((p) => p.propagation || []).map((p) => p[1] / 1000);
const I = r.integrity;
const ok = I.matching === I.users && I.commentsLost === 0 && I.failedUsers === 0;

// ---------- Gráficas SVG ----------
function chart({ series, yMax, yUnit, w = 720, h = 190, xMax = end, phases = true, yTicks = 4, area = false }) {
  const m = { l: 46, r: 14, t: 18, b: 26 };
  const X = (x) => m.l + (x / xMax) * (w - m.l - m.r), Y = (y) => h - m.b - (Math.min(y, yMax) / yMax) * (h - m.t - m.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">`;
  if (phases) {
    const bands = STEPS ? [...STEPS.map((n, k) => [k * stepS, (k + 1) * stepS, fmt(n)]), [steadyTo, xMax, 'Ráfagas']]
      : [[0, steadyFrom, 'Entrada'], [steadyFrom, steadyTo, 'Trabajo normal'], [steadyTo, xMax, 'Ráfagas']];
    bands.forEach(([a, b, name], i) => {
      if (STEPS ? i % 2 === 1 || i === bands.length - 1 : i !== 1) s += `<rect x="${X(a)}" y="${m.t}" width="${X(b) - X(a)}" height="${h - m.t - m.b}" fill="${C.band}"/>`;
      s += `<text x="${(X(a) + X(b)) / 2}" y="${m.t - 6}" font-size="9" fill="${C.muted}" text-anchor="middle">${name}</text>`;
    });
  }
  for (let i = 0; i <= yTicks; i++) {
    const v = (yMax / yTicks) * i;
    s += `<line x1="${m.l}" x2="${w - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}" stroke-width="1"/>`;
    s += `<text x="${m.l - 6}" y="${Y(v) + 3}" font-size="9" fill="${C.muted}" text-anchor="end">${fmt(v, Number.isInteger(v) ? 0 : 1)}${yUnit}</text>`;
  }
  // Una etiqueta cada 30 s, 1, 2, 3, 5 o 10 min: las que quepan sin amontonarse (~1 cada 55 px)
  const step = [30, 60, 120, 180, 300, 600].find((k) => xMax / k <= (w - m.l - m.r) / 55) || 600;
  for (let x = 0; x <= xMax; x += step) {
    s += `<text x="${X(x)}" y="${h - m.b + 14}" font-size="9" fill="${C.muted}" text-anchor="middle">${x < 60 ? `${x} s` : `${fmt(x / 60, x % 60 ? 1 : 0)} min`}</text>`;
  }
  for (const se of series) {
    const d = se.points.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('');
    if (area) s += `<path d="${d}L${X(se.points.at(-1)[0])},${Y(0)}L${X(se.points[0][0])},${Y(0)}Z" fill="${se.color}" opacity=".12"/>`;
    s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  return `${s}</svg>`;
}
function hist(values, { w = 720, h = 170, max = 20 } = {}) {
  const m = { l: 46, r: 14, t: 10, b: 26 };
  const counts = Array(max).fill(0);
  for (const v of values) counts[Math.min(max - 1, Math.floor(v))]++;
  const share = counts.map((c) => (c / Math.max(1, values.length)) * 100);
  const yMax = nice(Math.max(4, ...share));
  const bw = (w - m.l - m.r) / max;
  const Y = (y) => h - m.b - (y / yMax) * (h - m.t - m.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">`;
  for (let i = 0; i <= 4; i++) {
    const v = (yMax / 4) * i;
    s += `<line x1="${m.l}" x2="${w - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${m.l - 6}" y="${Y(v) + 3}" font-size="9" fill="${C.muted}" text-anchor="end">${fmt(v)} %</text>`;
  }
  share.forEach((v, i) => {
    const x = m.l + i * bw + 1, y = Y(v), hh = Y(0) - y;
    if (hh > 0) s += `<path d="M${x},${Y(0)}V${y + Math.min(4, hh)}q0,-4 4,-4h${bw - 10}q4,0 4,4V${Y(0)}Z" fill="${C.s1}"/>`;
    if (i % 2 === 0 || i === max - 1) s += `<text x="${x + bw / 2 - 1}" y="${h - m.b + 14}" font-size="9" fill="${C.muted}" text-anchor="middle">${i === max - 1 ? `≥${i}` : i}</text>`;
  });
  return `${s}</svg>`;
}
// Máximo «redondo» del eje para 4 divisiones (1, 2, 2,5 o 5 × 10^n por división)
const nice = (v) => {
  const raw = Math.max(v, 1e-9) / 4, pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * pow).find((k) => k >= raw) * 4;
};
const legend = (items) => `<div class="legend">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('')}</div>`;

const latSeries = (p) => lat.map((l, b) => [b * BIN, l.length ? pct(l, p) : null]).filter((x) => x[1] != null);
const latMax = nice(Math.max(20, maxOf(latSeries(0.99), (x) => x[1])));
const rpsMax = nice(Math.max(...rps));
const cpuPts = r.server.map((m) => [m.t / 1000, m.cpu]).filter((x) => x[0] >= 0);
const ramPts = r.server.map((m) => [m.t / 1000, m.rss / 2 ** 20]).filter((x) => x[0] >= 0);
const lagPts = r.server.map((m) => [m.t / 1000, m.lagP99]).filter((x) => x[0] >= 0);
const ramMax = nice(maxOf(ramPts, (x) => x[1]));
const lagMax = nice(Math.max(20, maxOf(lagPts, (x) => x[1])));

// ---------- Escalones (nº 217) ----------
// Cada escalón se mide desde que han entrado sus usuarios (tras los primeros ${P.rampS} s) hasta que empieza el siguiente.
const stepStats = (STEPS || []).map((n, k) => {
  const a = k * stepS + P.rampS, b = (k + 1) * stepS;
  const win = ev.filter((e) => e[0] / 1000 >= a && e[0] / 1000 < b);
  const sy = win.filter((e) => e[1] === 'sync').map((e) => e[2]);
  const srv = r.server.filter((m) => m.t / 1000 >= a && m.t / 1000 < b);
  const pr = r.propagation.filter((x) => x[0] / 1000 >= a && x[0] / 1000 < b).map((x) => x[1] / 1000);
  return {
    users: n, rps: win.length / (b - a), p50: pct(sy, 0.5), p95: pct(sy, 0.95), p99: pct(sy, 0.99),
    errors: win.filter(failed).length, errRate: win.filter(failed).length / Math.max(1, win.length),
    cpu: avgOf(srv, (m) => m.cpu), cpuMax: maxOf(srv, (m) => m.cpu), ram: maxOf(srv, (m) => m.rss) / 2 ** 20, lag: maxOf(srv, (m) => m.lagP99),
    prop95: pct(pr, 0.95),
  };
});
// «Rodilla»: primer escalón en que el servicio empeora de forma clara (criterios fijados antes de mirar los datos)
const kneeWhy = (st) => [
  st.errRate > 0.001 && `${fmt(st.errRate * 100, 2)} % de errores (> 0,1 %)`,
  st.p95 > 300 && `sincronización p95 de ${fmt(st.p95)} ms (> 300 ms)`,
  st.cpu > 80 && `CPU media del ${fmt(st.cpu)} % de un núcleo (> 80 %)`,
  st.lag > 200 && `bloqueo p99 de ${fmt(st.lag)} ms (> 200 ms)`,
].filter(Boolean);
const knee = stepStats.find((st) => kneeWhy(st).length);
// Primeros síntomas (sin llegar a los umbrales): p95 más de 10 veces el del primer escalón o CPU media > 60 %
const hint = !knee && stepStats.find((st) => st.p95 > 10 * Math.max(1, stepStats[0].p95) || st.cpu > 60);
const lastOk = knee ? stepStats[stepStats.indexOf(knee) - 1] : stepStats.at(-1);
function stepChart({ series, yMax, yUnit, w = 360, h = 175 }) {
  const m = { l: 46, r: 16, t: 12, b: 30 };
  const xMax = STEPS.at(-1);
  const X = (x) => m.l + (x / xMax) * (w - m.l - m.r), Y = (y) => h - m.b - (Math.min(y, yMax) / yMax) * (h - m.t - m.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">`;
  for (let i = 0; i <= 4; i++) {
    const v = (yMax / 4) * i;
    s += `<line x1="${m.l}" x2="${w - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${m.l - 6}" y="${Y(v) + 3}" font-size="9" fill="${C.muted}" text-anchor="end">${fmt(v, Number.isInteger(v) ? 0 : 1)}${yUnit}</text>`;
  }
  STEPS.forEach((n) => (s += `<text x="${X(n)}" y="${h - m.b + 14}" font-size="9" fill="${C.muted}" text-anchor="middle">${fmt(n / 1000, n % 1000 ? 1 : 0)} mil</text>`));
  s += `<text x="${(w + m.l) / 2}" y="${h - 3}" font-size="9" fill="${C.muted}" text-anchor="middle">usuarios conectados</text>`;
  if (knee) s += `<line x1="${X(knee.users)}" x2="${X(knee.users)}" y1="${m.t}" y2="${h - m.b}" stroke="#c62828" stroke-dasharray="3 3"/>`;
  for (const se of series) {
    const pts = stepStats.map((st) => [X(st.users), Y(se.get(st))]);
    s += `<path d="${pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round"/>`;
    for (const [x, y] of pts) s += `<circle cx="${x}" cy="${y}" r="4" fill="${se.color}" stroke="#fff" stroke-width="2"/>`;
  }
  return `${s}</svg>`;
}
const stepRows = stepStats.map((st) => `<tr${st === knee ? ' class="knee"' : ''}><td>${fmt(st.users)}</td><td>${fmt(st.rps)}</td><td>${fmt(st.p50)}</td><td>${fmt(st.p95)}</td><td>${fmt(st.p99)}</td>
<td>${st.errors ? `<b class="bad">${fmt(st.errors)}</b>` : '0'}</td><td>${fmt(st.cpu)} % <small>(máx. ${fmt(st.cpuMax)})</small></td><td>${fmt(st.ram)} MB</td><td>${fmt(st.lag)} ms</td><td>${fmt(st.prop95, 1)} s</td></tr>`).join('');

// ---------- Tablas ----------
const rows = kinds.map(([k, name]) => {
  const list = ev.filter((e) => e[1] === k);
  const ms = list.map((e) => e[2]);
  const e = list.filter(failed).length, busy = list.filter(isBusy).length;
  return `<tr><td>${esc(name)}</td><td>${fmt(list.length)}</td><td>${fmt(pct(ms, 0.5))}</td><td>${fmt(pct(ms, 0.95))}</td><td>${fmt(pct(ms, 0.99))}</td><td>${fmt(most(ms))}</td><td>${e ? `<b class="bad">${fmt(e)}</b>` : '0'}${busy ? ` <small>(+${fmt(busy)} «ocupado», reintentados)</small>` : ''}</td></tr>`;
}).join('');
const phonesRows = (r.phones || []).map((p) => {
  const pp = (p.propagation || []).map((x) => x[1] / 1000);
  return `<tr><td>${esc(p.name)}</td><td>${fmt(p.bootMs / 1000, 1)} s</td><td>${fmt(p.dataMs / 1000, 1)} s</td><td>${fmt(pp.length)}</td><td>${fmt(pct(pp, 0.5), 1)} s</td><td>${fmt(pct(pp, 0.95), 1)} s</td><td>${p.errors.length ? `<b class="bad">${p.errors.length}</b>` : '0'}</td></tr>`;
}).join('');
const date = new Date(r.date).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'long', timeStyle: 'short' });
const kpi = (v, l, sub = '') => `<div class="kpi"><b>${v}</b><span>${l}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;

const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>PlanMark · Prueba de carga</title>
<style>
@page { size: A4; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; }
body { font: 10.5px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: ${C.text}; margin: 0; }
h1 { font-size: 21px; margin: 0 0 2px; letter-spacing: -.01em; }
h2 { font-size: 13.5px; margin: 16px 0 6px; padding-bottom: 3px; border-bottom: 1px solid ${C.grid}; break-after: avoid; }
h3 { font-size: 11px; margin: 10px 0 2px; break-after: avoid; }
p { margin: 4px 0; }
.sub { color: ${C.muted}; }
.verdict { margin: 10px 0; padding: 9px 12px; border-radius: 8px; border: 1px solid ${ok ? '#9bd3a6' : '#f0a5a5'}; background: ${ok ? '#eef8f0' : '#fdeeee'}; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 8px 0; }
.kpi { border: 1px solid ${C.grid}; border-radius: 8px; padding: 7px 9px; }
.kpi b { display: block; font-size: 17px; font-variant-numeric: tabular-nums; }
.kpi span { display: block; color: ${C.muted}; font-size: 9.5px; }
.kpi small { color: ${C.muted}; font-size: 8.5px; }
table { width: 100%; border-collapse: collapse; margin: 4px 0; font-variant-numeric: tabular-nums; break-inside: avoid; }
th, td { text-align: right; padding: 3px 6px; border-bottom: 1px solid ${C.grid}; }
th:first-child, td:first-child { text-align: left; }
th { font-weight: 600; color: ${C.muted}; font-size: 9.5px; }
.params td:first-child { color: ${C.muted}; width: 42%; }
.params td { text-align: left; }
.fig { break-inside: avoid; margin: 6px 0 10px; }
.legend { display: flex; gap: 14px; font-size: 9.5px; color: ${C.muted}; margin: 0 0 2px 46px; }
.legend i { display: inline-block; width: 12px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 5px; }
.bad { color: #c62828; }
tr.knee td { background: #fdeeee; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.shot { display: grid; grid-template-columns: 170px 1fr; gap: 14px; align-items: start; break-inside: avoid; }
.shot img { width: 170px; border: 1px solid ${C.grid}; border-radius: 10px; }
code { font: 9.5px ui-monospace, Menlo, monospace; background: #f3f4f6; padding: 1px 4px; border-radius: 4px; }
ul { margin: 4px 0; padding-left: 16px; } li { margin: 2px 0; }
.page { break-before: page; }
</style></head><body>
<h1>PlanMark · Prueba de carga ${STEPS ? `escalonada hasta ${fmt(P.users)} usuarios` : `con ${fmt(P.users)} usuarios simultáneos`}</h1>
<p class="sub">${esc(date)} (hora de Perú) · servidor de equipo de PlanMark v${esc(version)} · ${fmt(end / 60, 1)} min de prueba · ${fmt(total)} peticiones</p>
<div class="verdict"><b>${ok ? 'Resultado: superada.' : 'Resultado: con incidencias.'}</b>
${STEPS ? (knee ? `El servidor aguantó bien hasta <b>${lastOk ? fmt(lastOk.users) : '—'} usuarios</b>; con ${fmt(knee.users)} empezó a empeorar: ${esc(kneeWhy(knee).join('; '))}. `
  : `El servidor aguantó todos los escalones, hasta <b>${fmt(P.users)} usuarios</b> a la vez, sin pasar ningún umbral (p95 &gt; 300 ms, errores &gt; 0,1 %, CPU &gt; 80 %, bloqueo &gt; 200 ms)${hint ? `; con ${fmt(hint.users)} ya muestra los primeros síntomas de saturación (p95 ${fmt(hint.p95)} ms)` : ''}. `) : ''}${fmt(P.users)} usuarios trabajaron a la vez sobre ${fmt(P.projects)} proyectos compartidos. ${fmt(totalErr)} peticiones fallidas de ${fmt(total)} (${fmt(totalErr / total * 100, 2)} %)${totalBusy ? `; además ${fmt(totalBusy)} accesos recibieron «servidor ocupado» y entraron al reintentar` : ''}.
Al terminar, ${fmt(I.matching)} de ${fmt(I.users)} copias locales coinciden exactamente con el servidor y se perdieron ${fmt(I.commentsLost)} de ${fmt(I.commentsPosted)} comentarios escritos a la vez sobre las mismas tareas.</div>
<div class="kpis">
${kpi(`${fmt(pct(syncSteady, 0.5))} / ${fmt(pct(syncSteady, 0.95))} / ${fmt(pct(syncSteady, 0.99))} ms`, 'Sincronización p50 / p95 / p99', 'en trabajo normal')}
${kpi(`${fmt(steady.length / (steadyTo - steadyFrom), 0)} pet/s`, 'Carga media sostenida', `pico ${fmt(Math.max(...rps), 0)} pet/s (media de 5 s)`)}
${kpi(`${fmt(avgOf(srvSteady, (m) => m.cpu))} %`, 'CPU del servidor (1 núcleo)', `pico ${fmt(maxOf(r.server, (m) => m.cpu))} %`)}
${kpi(`${fmt(maxOf(r.server, (m) => m.rss) / 2 ** 20)} MB`, 'Memoria máxima del servidor', `bloqueo p99 máx. ${fmt(maxOf(r.server, (m) => m.lagP99))} ms`)}
</div>

<h2>1. Qué se probó</h2>
<p>Se arrancó el servidor de PlanMark (el mismo código que se publicaría, <code>server/</code>, Node + SQLite) en un proceso propio y
${fmt(P.users)} usuarios simulados en ${P.workers} procesos aparte, que hacen <b>las mismas peticiones que la app</b> (<code>js/core/sync.js</code>).
Mientras tanto, ${P.observers} teléfonos simulados (Chromium, Pixel 7) abrieron la <b>app real</b> en modo equipo para medir lo que ve una persona.</p>
<ul>
${STEPS ? `<li><b>Escalones</b>: ${STEPS.map((n) => fmt(n)).join(' → ')} usuarios, ${fmt(P.steadyMin, 1)} min cada uno. Los usuarios nuevos de cada escalón entran en sus primeros ${P.rampS} s y descargan su proyecto completo; el ${fmt((1 - P.loginShare) * 100)} % ya tiene la sesión guardada (como en la app, duran 30 días) y el ${fmt(P.loginShare * 100)} % escribe la contraseña.</li>
<li><b>Trabajo</b> en cada escalón:`
  : `<li><b>Entrada</b> (${P.rampS} s): los ${fmt(P.users)} usuarios inician sesión escalonados y descargan su proyecto completo (${P.tasksPerProject} tareas + fotos).</li>
<li><b>Trabajo normal</b> (${P.steadyMin} min):`} cada usuario sincroniza cada ${P.syncEveryS} s como la app; en el ${P.actionProb * 100} % de las vueltas cambia algo (50 % comenta una tarea de otro, 30 % crea una tarea, 20 % cambia el estado de una suya) y sube una foto de ${P.photoKB} KB cada ~${P.photoEveryMin} min; abre el 20 % de las fotos nuevas de sus compañeros.</li>
<li><b>Ráfagas</b> (s ${P.bursts.map((b) => fmt(b)).join(' y ')}): los ${fmt(P.users)} sincronizan exactamente a la vez (el peor caso: p. ej. todos recuperan la conexión al mismo tiempo). Luego, una sincronización final y la comprobación de datos.</li>
</ul>

<h2>2. Usuarios y peticiones</h2>
<div class="two">
<div class="fig"><h3>Usuarios conectados</h3>${chart({ series: [{ color: C.s1, points: online }], yMax: nice(P.users), yUnit: '', w: 360, h: 170, area: true })}</div>
<div class="fig"><h3>Peticiones por segundo (media de 5 s)</h3>${chart({ series: [{ color: C.s1, points: rps.map((v, b) => [b * BIN, v]) }], yMax: rpsMax, yUnit: '', w: 360, h: 170 })}</div>
</div>

<h2>3. Tiempo de respuesta de la sincronización</h2>
<div class="fig">${legend([[C.s1, 'Mediana (p50)'], [C.s2, 'p95'], [C.s3, 'p99']])}
${chart({ series: [{ color: C.s3, points: latSeries(0.99) }, { color: C.s2, points: latSeries(0.95) }, { color: C.s1, points: latSeries(0.5) }], yMax: latMax, yUnit: ' ms' })}
<p class="sub">Tiempo de cada <code>POST /api/sync</code> (enviar cambios y recibir los de los demás), medido por el cliente, agrupado cada ${BIN} s.
En trabajo normal la mediana es ${fmt(pct(syncSteady, 0.5))} ms. En las ráfagas los ${fmt(P.users)} piden a la vez y esperan en cola: la última respuesta llega a los
${fmt(maxOf(ev.filter((e) => e[1] === 'rafaga'), (e) => e[2]))} ms, es decir, el servidor atiende ~${fmt(P.users / (maxOf(ev.filter((e) => e[1] === 'rafaga'), (e) => e[2]) / 1000), 0)} sincronizaciones por segundo en un solo núcleo.</p></div>

<table><thead><tr><th>Operación</th><th>Peticiones</th><th>p50 ms</th><th>p95 ms</th><th>p99 ms</th><th>Máx ms</th><th>Errores</th></tr></thead><tbody>${rows}</tbody></table>
<p class="sub">Errores = sin respuesta, 5xx o 4xx inesperado. Una foto aún subiéndose (404 «no disponible todavía», ${fmt(r.notReady)} casos) no cuenta como error: la app la reintenta al abrirla.</p>

${STEPS ? `<h2>Escalones: ¿hasta cuántos usuarios aguanta?</h2>
<div class="two">
<div class="fig"><h3>Sincronización según usuarios conectados</h3>${legend([[C.s1, 'p50'], [C.s2, 'p95'], [C.s3, 'p99']])}
${stepChart({ series: [{ color: C.s3, get: (st) => st.p99 }, { color: C.s2, get: (st) => st.p95 }, { color: C.s1, get: (st) => st.p50 }], yMax: nice(Math.max(20, ...stepStats.map((st) => st.p99))), yUnit: ' ms' })}</div>
<div class="fig"><h3>CPU media del servidor según usuarios</h3>
${stepChart({ series: [{ color: C.s1, get: (st) => st.cpu }], yMax: 100, yUnit: ' %' })}</div>
</div>
<table><thead><tr><th>Usuarios</th><th>pet/s</th><th>sync p50 ms</th><th>p95</th><th>p99</th><th>Errores</th><th>CPU (1 núcleo)</th><th>RAM</th><th>Bloqueo p99</th><th>Llegada p95</th></tr></thead><tbody>${stepRows}</tbody></table>
<p class="sub">Medido en cada escalón desde que entraron sus usuarios hasta el siguiente. Umbrales para «empieza a empeorar» (fijados antes de la prueba): sincronización p95 &gt; 300 ms, errores &gt; 0,1 %, CPU media &gt; 80 % de un núcleo o bloqueo del bucle &gt; 200 ms.
${knee ? 'La fila en rojo y la línea discontinua marcan el primer escalón que pasa un umbral.' : `Ningún escalón pasó un umbral.${hint ? ` Los primeros síntomas de saturación aparecen con <b>${fmt(hint.users)}</b> usuarios (p95 ${fmt(hint.p95)} ms, CPU media ${fmt(hint.cpu)} % y picos del ${fmt(hint.cpuMax)} %): ahí está el margen real de un solo proceso.` : ''}`} El servidor usa un solo proceso de Node: la CPU se mide sobre un núcleo, aunque la máquina tenga ${r.machine.cores}.</p>` : ''}

<h2>4. Recursos del servidor</h2>
<div class="two">
<div class="fig"><h3>CPU (% de un núcleo)</h3>${chart({ series: [{ color: C.s1, points: cpuPts }], yMax: 100, yUnit: ' %', w: 360, h: 165 })}</div>
<div class="fig"><h3>Memoria (RSS)</h3>${chart({ series: [{ color: C.s1, points: ramPts }], yMax: ramMax, yUnit: ' MB', w: 360, h: 165 })}</div>
</div>
<div class="fig"><h3>Bloqueo del bucle de eventos (p99 por segundo)</h3>${chart({ series: [{ color: C.s1, points: lagPts }], yMax: lagMax, yUnit: ' ms', h: 150 })}
<p class="sub">Node atiende todas las peticiones en un hilo: si algo lo bloquea, todos esperan. Un valor bajo y plano indica que nada síncrono lento (contraseñas, compresión, consultas sin índice) frena a los demás.</p></div>

<h2>5. Cuánto tarda un cambio en llegar a los compañeros</h2>
<div class="fig"><h3>Desde que alguien crea una tarea hasta que otro miembro del proyecto la recibe (${fmt(prop.length)} entregas; eje en segundos)</h3>${hist(prop)}
<p class="sub">p50 ${fmt(pct(prop, 0.5), 1)} s · p95 ${fmt(pct(prop, 0.95), 1)} s · máx. ${fmt(most(prop), 1)} s. Lo marca el intervalo de sincronización de la app (${P.syncEveryS} s): la espera media teórica es ~${P.syncEveryS / 2} s más el tiempo de respuesta; un reparto plano entre 0 y ${P.syncEveryS} s indica que el servidor no añade retraso.</p></div>

<h3>La app real en ${P.observers} teléfonos durante la prueba</h3>
<div class="shot">${r.shot ? `<img src="data:image/png;base64,${r.shot}" alt="">` : '<div></div>'}<div>
<table><thead><tr><th>Teléfono</th><th>Arranque</th><th>Con datos</th><th>Tareas recibidas</th><th>Llegada p50</th><th>p95</th><th>Errores JS</th></tr></thead><tbody>${phonesRows}</tbody></table>
<p class="sub">Abiertos a los 30 s, ${STEPS ? 'durante el primer escalón' : `en plena entrada de los ${fmt(P.users)} usuarios`}. «Con datos»: hasta tener las ${P.tasksPerProject} tareas del proyecto en el teléfono. «Llegada»: desde que otro usuario crea una tarea hasta que aparece en el teléfono (${fmt(phoneProp.length)} tareas). La captura es la lista de Tareas de un teléfono a mitad de la prueba.</p>
</div></div>

<h2>6. Integridad de los datos</h2>
<table class="params"><tbody>
<tr><td>Copias locales idénticas al servidor al terminar</td><td><b>${fmt(I.matching)} de ${fmt(I.users)}</b> (huella SHA-1 de cada documento, su estado y nº de comentarios)</td></tr>
<tr><td>Comentarios escritos a la vez sobre las mismas tareas</td><td><b>${fmt(I.commentsPosted)}</b> aceptados · <b>${fmt(I.commentsLost)}</b> perdidos (el servidor fusiona los comentarios de cada tarea)</td></tr>
<tr><td>Cambios rechazados por permisos</td><td>${fmt(r.rejected)} (solo quien crea una tarea puede cambiarla; los usuarios simulados respetan la regla)</td></tr>
<tr><td>Usuarios que no pudieron terminar</td><td>${fmt(I.failedUsers)}</td></tr>
<tr><td>Documentos en el servidor</td><td>${Object.entries(I.docs).map(([k, v]) => `${esc({ files: 'fotos', projects: 'proyectos', tasks: 'tareas' }[k] || k)}: ${fmt(v)}`).join(' · ')}</td></tr>
<tr><td>Fotos con su archivo en disco</td><td>${fmt(I.filesOnDisk)} de ${fmt(I.docs.files || 0)} · ${fmt(I.filesMB)} MB · base de datos ${fmt(I.dbMB, 1)} MB</td></tr>
</tbody></table>

<h2>7. Parámetros para validarla</h2>
<table class="params"><tbody>
<tr><td>Máquina (servidor y clientes juntos)</td><td>${esc(r.machine.cpu)} · ${r.machine.cores} núcleos · ${fmt(r.machine.ramGB, 0)} GB · ${esc(r.machine.os)}</td></tr>
<tr><td>Software</td><td>Node ${esc(r.machine.node)} · SQLite ${esc(r.machine.sqlite)} (node:sqlite, WAL) · Chromium de Playwright para los teléfonos</td></tr>
<tr><td>Procesos</td><td>1 servidor · ${P.workers} procesos de clientes (fetch con keep-alive) · 1 navegador con ${P.observers} pestañas</td></tr>
<tr><td>Usuarios y proyectos</td><td>${fmt(P.users)} + ${P.observers} teléfonos · ${fmt(P.projects)} proyectos de ${P.team} personas · ${P.tasksPerProject} tareas y ${P.seedFiles} fotos de partida por proyecto</td></tr>
<tr><td>Fases</td><td>${STEPS ? `escalones ${STEPS.map((n) => fmt(n)).join(' / ')} de ${fmt(P.steadyMin, 1)} min (entrada de cada uno en ${P.rampS} s; ${fmt(P.loginShare * 100)} % escribe la contraseña)` : `entrada ${P.rampS} s · trabajo ${P.steadyMin} min`} · ráfagas en s ${P.bursts.map((b) => fmt(b)).join(' y ')} · final en s ${fmt(P.finalS)}</td></tr>
<tr><td>Comportamiento por usuario</td><td>sync cada ${P.syncEveryS} s (±10 %) · cambio en ${P.actionProb * 100} % de las vueltas · foto ${P.photoKB} KB cada ~${P.photoEveryMin} min · abre 20 % de las fotos nuevas</td></tr>
<tr><td>Preparación (fuera de la medida)</td><td>${fmt(r.setup.registrations)} registros, 40 a la vez: p50 ${fmt(r.setup.regP50)} ms, p95 ${fmt(r.setup.regP95)} ms (scrypt asíncrono)</td></tr>
<tr><td>Retardo de los procesos cliente</td><td>p99 ${r.clientLag.map((c) => `${fmt(c.p99)} ms`).join(' / ')} (bajo = los tiempos medidos no los infla el propio cliente)</td></tr>
<tr><td>Límites desactivados</td><td>${esc(P.limitsNote)}; en producción siguen activos (30 intentos de acceso cada 10 min por IP, 1200 peticiones/min por IP sin sesión y 600 por persona)</td></tr>
<tr><td>Cómo repetirla</td><td>${STEPS ? `<code>node scripts/carga1000.mjs ${STEPS.join(',')} ${P.steadyMin}</code> → <code>node scripts/carga1000-informe.mjs resultados/carga-escalonada.json</code>` : '<code>node scripts/carga1000.mjs 1000 5</code> → <code>node scripts/carga1000-informe.mjs</code> (datos brutos en <code>docs/carga1000-resultados.json</code>)'}</td></tr>
</tbody></table>

<h3>Límites de la prueba</h3>
<ul>
<li>Todo corre en una sola máquina de ${r.machine.cores} núcleos y por la red local: no incluye la latencia de internet (≈ 50-150 ms desde Perú a un servidor en EE. UU.), TLS ni un proxy delante. El tiempo que verá una persona ≈ estos tiempos + la latencia de su red.</li>
<li>Los clientes comparten la máquina con el servidor: en un alojamiento dedicado el servidor tendría más margen.</li>
<li>Los usuarios simulados no dibujan la interfaz; la parte de interfaz la cubren los ${P.observers} teléfonos con la app real y las ${'146'} pruebas e2e del proyecto.</li>
<li>No se probaron archivos grandes (planos PDF de decenas de MB) ni la copia en la nube con muchos usuarios a la vez.</li>
</ul>
${r.errors.length ? `<h3>Primeros errores registrados</h3><ul>${[...new Set(r.errors)].slice(0, 8).map((e) => `<li><code>${esc(e)}</code></li>`).join('')}</ul>` : ''}
</body></html>`;

const htmlFile = OUT.replace(/\.pdf$/, '.html');
fs.writeFileSync(htmlFile, html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`file://${htmlFile}`);
await page.pdf({
  path: OUT, format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font-size:8px;color:#8a93a6;padding:0 14mm;display:flex;justify-content:space-between;font-family:system-ui,sans-serif"><span>PlanMark · Prueba de carga</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
});
await browser.close();
fs.rmSync(htmlFile);
console.log(`PDF generado: ${OUT}`);
