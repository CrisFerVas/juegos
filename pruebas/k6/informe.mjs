// Informe PDF de las pruebas k6 de PlanMark (nº 217). Junta los resúmenes de todas las máquinas (resultados/k6-<n>.json) y, si la
// prueba fue local, las medidas del servidor (resultados/k6-servidor.json). No incluye la dirección del servidor ni contraseñas.
// Uso: node pruebas/k6/informe.mjs [carpeta=resultados] [salida.pdf]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = path.resolve(process.argv[2] || path.join(root, 'resultados'));
const OUT = path.resolve(process.argv[3] || path.join(dir, 'PlanMark-prueba-k6.pdf'));
const parts = fs.readdirSync(dir).filter((f) => /^k6-\d+\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
if (!parts.length) throw new Error(`No hay resúmenes k6-<n>.json en ${dir}`);
const srvFile = path.join(dir, 'k6-servidor.json');
const srv = fs.existsSync(srvFile) ? JSON.parse(fs.readFileSync(srvFile, 'utf8')) : null;
const info = parts[0].info;
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version.split('.')[1];
const C = { s1: '#257de0', s2: '#f47230', s3: '#00b894', text: '#191919', muted: '#666666', grid: '#e6e8ec', band: '#f3f5f8' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n, d = 0) => Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: d, maximumFractionDigits: d });
const nice = (v) => {
  const raw = Math.max(v, 1e-9) / 4, pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * pow).find((k) => k >= raw) * 4;
};

// ---------- Unir las máquinas ----------
// Con varias máquinas, los percentiles no se pueden sumar: la mediana es la media ponderada y p95/p99/máx. el peor de todas
// (estimación prudente). Con una sola máquina son exactos.
function trend(key) {
  const list = parts.map((p) => p.metrics[key]?.values).filter((v) => v && v.count);
  const n = list.reduce((s, v) => s + v.count, 0);
  if (!n) return null;
  return { count: n, med: list.reduce((s, v) => s + v.med * v.count, 0) / n, p95: Math.max(...list.map((v) => v['p(95)'])),
    p99: Math.max(...list.map((v) => v['p(99)'])), max: Math.max(...list.map((v) => v.max)) };
}
const counter = (key) => parts.reduce((s, p) => s + (p.metrics[key]?.values.count || 0), 0);
function rate(key) {
  const list = parts.map((p) => p.metrics[key]?.values).filter(Boolean);
  const n = list.reduce((s, v) => s + (v.passes + v.fails), 0);
  return { rate: n ? list.reduce((s, v) => s + v.passes, 0) / n : 0, n, bad: list.reduce((s, v) => s + v.passes, 0) };
}
const sync = trend('sync_ms') || { count: 0, med: 0, p95: 0, p99: 0, max: 0 };
const err = rate('errores');
const total = counter('peticiones');
const busy = counter('ocupado');
const lleg = trend('llegada_s');
const durMin = Math.max(...parts.map((p) => p.state.testRunDurationMs)) / 60000;
const ok = sync.p95 < 300 && err.rate < 0.001;
const minutes = Array.from({ length: Math.ceil(durMin) }, (_, m) => m);
const perMin = minutes.map((m) => ({
  m, n: counter(`peticiones{min:${m}}`), s: trend(`sync_ms{min:${m}}`), e: rate(`errores{min:${m}}`),
})).filter((x) => x.n);
const steps = (info.steps || []).map((u, k) => ({ users: u, n: counter(`peticiones{paso:${k}}`), s: trend(`sync_ms{paso:${k}}`), e: rate(`errores{paso:${k}}`) }));
const knee = steps.find((st) => st.s && (st.s.p95 > 300 || st.e.rate > 0.001));
const lastOk = knee ? steps[steps.indexOf(knee) - 1] : steps.at(-1);

// ---------- Gráficas ----------
function chart({ series, yMax, yUnit, w = 720, h = 180, xMax, xLabel = (x) => `${x} min`, xTicks }) {
  const m = { l: 46, r: 14, t: 12, b: 26 };
  const X = (x) => m.l + (x / xMax) * (w - m.l - m.r), Y = (y) => h - m.b - (Math.min(y, yMax) / yMax) * (h - m.t - m.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">`;
  for (let i = 0; i <= 4; i++) {
    const v = (yMax / 4) * i;
    s += `<line x1="${m.l}" x2="${w - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${m.l - 6}" y="${Y(v) + 3}" font-size="9" fill="${C.muted}" text-anchor="end">${fmt(v, Number.isInteger(v) ? 0 : 1)}${yUnit}</text>`;
  }
  for (const x of xTicks) s += `<text x="${X(x)}" y="${h - m.b + 14}" font-size="9" fill="${C.muted}" text-anchor="middle">${xLabel(x)}</text>`;
  for (const se of series) {
    const pts = se.points.filter((p) => p[1] != null);
    s += `<path d="${pts.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('')}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (se.dots) for (const [x, y] of pts) s += `<circle cx="${X(x)}" cy="${Y(y)}" r="4" fill="${se.color}" stroke="#fff" stroke-width="2"/>`;
  }
  return `${s}</svg>`;
}
const legend = (items) => `<div class="legend">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('')}</div>`;
const every = (max) => Array.from({ length: Math.floor(max / (max > 20 ? 5 : max > 8 ? 2 : 1)) + 1 }, (_, i) => i * (max > 20 ? 5 : max > 8 ? 2 : 1));
const xMax = Math.max(1, Math.ceil(durMin));
const latMax = nice(Math.max(20, ...perMin.map((x) => x.s?.p99 || 0)));
const rpsMax = nice(Math.max(1, ...perMin.map((x) => x.n / 60)));
const kinds = [['login_ms', 'Inicio de sesión'], ['inicial_ms', 'Descarga inicial del proyecto'], ['sync_ms', 'Sincronización cada 15 s'],
  ['subir_foto_ms', `Subir foto (${info.fotoKB} KB)`], ['abrir_foto_ms', 'Abrir foto de un compañero']];
const rows = kinds.map(([k, name]) => {
  const t = trend(k);
  return t ? `<tr><td>${esc(name)}</td><td>${fmt(t.count)}</td><td>${fmt(t.med)}</td><td>${fmt(t.p95)}</td><td>${fmt(t.p99)}</td><td>${fmt(t.max)}</td></tr>` : '';
}).join('');
const sm = srv?.metrics || [];
const mode = { trabajo: 'Trabajo normal', escalones: 'Escalones', pico: 'Inicio de turno (todos entran en 2 min)' }[info.mode] || info.mode;
const kpi = (v, l, sub = '') => `<div class="kpi"><b>${v}</b><span>${l}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
const date = new Date(info.date).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'long', timeStyle: 'short' });

const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>PlanMark · Prueba k6</title><style>
@page { size: A4; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; }
body { font: 10.5px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: ${C.text}; margin: 0; }
h1 { font-size: 21px; margin: 0 0 2px; } h2 { font-size: 13.5px; margin: 16px 0 6px; padding-bottom: 3px; border-bottom: 1px solid ${C.grid}; break-after: avoid; }
h3 { font-size: 11px; margin: 10px 0 2px; } p { margin: 4px 0; } .sub { color: ${C.muted}; }
.verdict { margin: 10px 0; padding: 9px 12px; border-radius: 8px; border: 1px solid ${ok ? '#9bd3a6' : '#f0a5a5'}; background: ${ok ? '#eef8f0' : '#fdeeee'}; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 8px 0; }
.kpi { border: 1px solid ${C.grid}; border-radius: 8px; padding: 7px 9px; } .kpi b { display: block; font-size: 17px; font-variant-numeric: tabular-nums; }
.kpi span { display: block; color: ${C.muted}; font-size: 9.5px; } .kpi small { color: ${C.muted}; font-size: 8.5px; }
table { width: 100%; border-collapse: collapse; margin: 4px 0; font-variant-numeric: tabular-nums; break-inside: avoid; }
th, td { text-align: right; padding: 3px 6px; border-bottom: 1px solid ${C.grid}; } th:first-child, td:first-child { text-align: left; }
th { font-weight: 600; color: ${C.muted}; font-size: 9.5px; } .params td:first-child { color: ${C.muted}; width: 38%; } .params td { text-align: left; }
.fig { break-inside: avoid; margin: 6px 0 10px; } .two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.legend { display: flex; gap: 14px; font-size: 9.5px; color: ${C.muted}; margin: 0 0 2px 46px; }
.legend i { display: inline-block; width: 12px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 5px; }
.bad { color: #c62828; } tr.knee td { background: #fdeeee; } code { font: 9.5px ui-monospace, Menlo, monospace; background: #f3f4f6; padding: 1px 4px; border-radius: 4px; }
ul { margin: 4px 0; padding-left: 16px; }
</style></head><body>
<h1>PlanMark · Prueba de carga k6 · ${fmt(info.users)} usuarios</h1>
<p class="sub">${esc(date)} (hora de Perú) · servidor de PlanMark v${esc(version)} · ${esc(mode)} · ${fmt(durMin, 1)} min · ${parts.length} máquina(s) generando carga${srv?.local ? ' · servidor local (127.0.0.1)' : ' · servidor de pruebas (dirección no incluida)'}</p>
<div class="verdict"><b>${ok ? 'Resultado: superada.' : 'Resultado: no superada.'}</b>
Criterios fijados antes de la prueba: sincronización p95 &lt; 300 ms (${fmt(sync.p95)} ms) y errores &lt; 0,1 % (${fmt(err.rate * 100, 2)} %: ${fmt(err.bad)} de ${fmt(err.n)}).
${steps.length ? (knee ? `En escalones, aguantó bien hasta <b>${lastOk ? fmt(lastOk.users) : '—'}</b> usuarios y empezó a empeorar con ${fmt(knee.users)}.` : `Aguantó todos los escalones, hasta ${fmt(steps.at(-1).users)} usuarios.`) : ''}
${busy ? `${fmt(busy)} accesos recibieron «servidor ocupado» (cola de contraseñas llena) y entraron al reintentar.` : ''}</div>
<div class="kpis">
${kpi(`${fmt(sync.med)} / ${fmt(sync.p95)} / ${fmt(sync.p99)} ms`, 'Sincronización p50 / p95 / p99')}
${kpi(`${fmt(total / (durMin * 60))} pet/s`, 'Carga media', `pico ${fmt(Math.max(0, ...perMin.map((x) => x.n / 60)))} pet/s (minuto)`)}
${kpi(`${fmt(err.rate * 100, 2)} %`, 'Errores', `${fmt(err.bad)} de ${fmt(total)} peticiones`)}
${kpi(lleg ? `${fmt(lleg.med, 1)} / ${fmt(lleg.p95, 1)} s` : '—', 'Llegada a compañeros p50 / p95', `sincronizan cada 15 s`)}
</div>

<h2>1. Qué se probó</h2>
<p>k6 simuló ${fmt(info.users)} personas que hacen <b>las mismas peticiones que la app</b> (<code>js/core/sync.js</code>): entrar, descargar su obra,
sincronizar cada 15 s y, en el 25 % de las vueltas, comentar una tarea, crear una o cambiar el estado de una suya; además suben una foto de ${info.fotoKB} KB cada ~4 min
y abren el 20 % de las fotos nuevas de sus compañeros. Obras de 20 personas con 100 tareas de partida (<code>npm run admin -- prueba-carga crear</code>).</p>
<p>Escenario: <b>${esc(mode)}</b>${info.mode === 'escalones' ? ` (${info.steps.map((n) => fmt(n)).join(' → ')} usuarios, ${info.minutes} min cada uno)` : `, ${info.minutes} min`}.</p>

<h2>2. Peticiones y tiempos minuto a minuto</h2>
<div class="two">
<div class="fig"><h3>Peticiones por segundo</h3>${chart({ series: [{ color: C.s1, points: perMin.map((x) => [x.m + 0.5, x.n / 60]) }], yMax: rpsMax, yUnit: '', w: 360, h: 165, xMax, xTicks: every(xMax) })}</div>
<div class="fig"><h3>Errores (%)</h3>${chart({ series: [{ color: C.s2, points: perMin.map((x) => [x.m + 0.5, x.e.rate * 100]) }], yMax: nice(Math.max(1, ...perMin.map((x) => x.e.rate * 100))), yUnit: ' %', w: 360, h: 165, xMax, xTicks: every(xMax) })}</div>
</div>
<div class="fig"><h3>Sincronización por minuto</h3>${legend([[C.s1, 'p50'], [C.s2, 'p95'], [C.s3, 'p99']])}
${chart({ series: [{ color: C.s3, points: perMin.map((x) => [x.m + 0.5, x.s?.p99]) }, { color: C.s2, points: perMin.map((x) => [x.m + 0.5, x.s?.p95]) }, { color: C.s1, points: perMin.map((x) => [x.m + 0.5, x.s?.med]) }], yMax: latMax, yUnit: ' ms', xMax, xTicks: every(xMax) })}</div>
<table><thead><tr><th>Operación</th><th>Peticiones</th><th>p50 ms</th><th>p95 ms</th><th>p99 ms</th><th>Máx ms</th></tr></thead><tbody>${rows}</tbody></table>
<p class="sub">Tiempo medido por k6 desde que envía la petición hasta que recibe la respuesta completa${srv?.local ? '' : ': incluye la red de internet y el cifrado (HTTPS)'}.${parts.length > 1 ? ' Con varias máquinas, p95, p99 y máximo son los de la peor máquina.' : ''}</p>

${steps.length ? `<h2>3. Escalones</h2>
<div class="fig">${legend([[C.s1, 'p50'], [C.s2, 'p95'], [C.s3, 'p99']])}
${chart({ series: [{ color: C.s3, dots: true, points: steps.map((st) => [st.users, st.s?.p99]) }, { color: C.s2, dots: true, points: steps.map((st) => [st.users, st.s?.p95]) }, { color: C.s1, dots: true, points: steps.map((st) => [st.users, st.s?.med]) }],
  yMax: nice(Math.max(20, ...steps.map((st) => st.s?.p99 || 0))), yUnit: ' ms', h: 170, xMax: steps.at(-1).users, xTicks: steps.map((st) => st.users), xLabel: (x) => fmt(x) })}</div>
<table><thead><tr><th>Usuarios</th><th>pet/s</th><th>sync p50 ms</th><th>p95</th><th>p99</th><th>Errores</th></tr></thead><tbody>
${steps.map((st) => `<tr${st === knee ? ' class="knee"' : ''}><td>${fmt(st.users)}</td><td>${fmt(st.n / (info.minutes * 60))}</td><td>${fmt(st.s?.med)}</td><td>${fmt(st.s?.p95)}</td><td>${fmt(st.s?.p99)}</td><td>${fmt(st.e.rate * 100, 2)} %</td></tr>`).join('')}
</tbody></table>
<p class="sub">«Empieza a empeorar» = sincronización p95 &gt; 300 ms o errores &gt; 0,1 % (en rojo).</p>` : ''}

<h2>${steps.length ? 4 : 3}. Servidor</h2>
${sm.length ? `<div class="two">
<div class="fig"><h3>CPU (% de un núcleo)</h3>${chart({ series: [{ color: C.s1, points: sm.map((m) => [m.t / 60000, m.cpu]) }], yMax: 100, yUnit: ' %', w: 360, h: 160, xMax, xTicks: every(xMax) })}</div>
<div class="fig"><h3>Memoria (MB)</h3>${chart({ series: [{ color: C.s1, points: sm.map((m) => [m.t / 60000, m.rss / 2 ** 20]) }], yMax: nice(Math.max(...sm.map((m) => m.rss / 2 ** 20))), yUnit: '', w: 360, h: 160, xMax, xTicks: every(xMax) })}</div>
</div><p class="sub">Bloqueo del bucle de eventos: p99 máx. ${fmt(Math.max(...sm.map((m) => m.lagP99)))} ms. Servidor y k6 en la misma máquina (${esc(srv.machine.cpu)}, ${srv.machine.cores} núcleos): orientativo.</p>`
  : '<p>Las medidas del servidor (CPU, memoria, disco) se miran en el panel del alojamiento durante la prueba: k6 solo ve los tiempos desde fuera.</p>'}

<h2>${steps.length ? 5 : 4}. Parámetros</h2>
<table class="params"><tbody>
<tr><td>Generadores de carga</td><td>${parts.length} máquina(s) con k6 · ${fmt(info.users)} usuarios repartidos entre ellas</td></tr>
<tr><td>Comportamiento por usuario</td><td>sync cada 15 s (±10 %) · cambio en el 25 % de las vueltas · foto ${info.fotoKB} KB cada ~4 min · abre el 20 % de las fotos nuevas</td></tr>
<tr><td>Accesos «ocupado» reintentados</td><td>${fmt(busy)} · cambios rechazados por permisos: ${fmt(counter('rechazados'))}</td></tr>
<tr><td>Cómo repetirla</td><td>ver <code>pruebas/k6/LEEME.md</code></td></tr>
</tbody></table>
<ul class="sub"><li>k6 no dibuja la interfaz: la app en sí la cubren las pruebas e2e y la prueba de 1000 usuarios con teléfonos simulados.</li>
<li>No verifica la integridad de los datos al final (eso lo hace <code>scripts/carga1000.mjs</code> en local).</li></ul>
</body></html>`;

const htmlFile = OUT.replace(/\.pdf$/, '.html');
fs.writeFileSync(htmlFile, html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`file://${htmlFile}`);
await page.pdf({ path: OUT, format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font-size:8px;color:#8a93a6;padding:0 14mm;display:flex;justify-content:space-between;font-family:system-ui,sans-serif"><span>PlanMark · Prueba k6</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>' });
await browser.close();
fs.rmSync(htmlFile);
console.log(`PDF generado: ${OUT}`);
