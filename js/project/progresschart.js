// Gráfico de avance de tareas (Panel del proyecto; no mide el avance real de la obra). SVG propio, sin librerías.
// Cuatro vistas, elegibles y recordadas por dispositivo:
//  - «Curva de avance»: tareas totales (referencia gris) frente a cerradas, acumuladas en el tiempo.
//  - «Pendientes»: tareas abiertas en cada momento (área).
//  - «Ritmo semanal»: tareas cerradas en cada periodo (columnas).
//  - «Por categoría»: % de tareas cerradas de cada categoría (barras horizontales).
// Pasar el dedo o el ratón muestra el detalle; «Ver tabla» da los mismos datos en una tabla.
import { statusOf } from '../core/db.js';
import { esc } from '../core/ui.js';

const KEY = 'obraplan.dashChart';
const DAY = 86400000;
const CHART_VIEWS = [
  { id: 'curva', label: 'Avance', title: 'Curva de avance: tareas totales y cerradas en el tiempo' },
  { id: 'pendientes', label: 'Pendientes', title: 'Tareas abiertas en cada momento' },
  { id: 'ritmo', label: 'Ritmo', title: 'Tareas cerradas en cada periodo' },
  { id: 'categoria', label: 'Categorías', title: '% de tareas cerradas por categoría' },
];

const closedAt = (t) => (statusOf(t.status).open ? null : t.completedAt || t.updatedAt || t.createdAt);
const startOfDay = (ts) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const startOfWeek = (ts) => {
  const d = new Date(startOfDay(ts));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // lunes
  return d.getTime();
};

/**
 * Serie temporal del avance: un punto por semana (o por mes si la obra dura más de 26 semanas) desde la primera tarea
 * hasta hoy. Cada punto: fin del periodo, tareas totales y cerradas hasta entonces, abiertas, y cerradas en el periodo.
 */
export function progressSeries(tasks, now = Date.now()) {
  if (!tasks.length) return { unit: 'semana', points: [] };
  const first = Math.min(...tasks.map((t) => t.createdAt || now));
  let unit = 'semana';
  let starts = [];
  for (let s = startOfWeek(first); s <= now; s += 7 * DAY) starts.push(s);
  if (starts.length > 26) {
    unit = 'mes';
    starts = [];
    const d = new Date(first);
    for (let m = new Date(d.getFullYear(), d.getMonth(), 1); m.getTime() <= now; m.setMonth(m.getMonth() + 1)) starts.push(m.getTime());
  }
  const closedTimes = tasks.map(closedAt).filter((c) => c != null);
  const points = starts.map((start, i) => {
    const end = Math.min(i + 1 < starts.length ? starts[i + 1] : now + 1, now + 1) - 1;
    const total = tasks.filter((t) => (t.createdAt || 0) <= end).length;
    const closed = closedTimes.filter((c) => c <= end).length;
    const closedHere = closedTimes.filter((c) => c >= start && c <= end).length;
    return { start, end, total, closed, open: total - closed, closedHere };
  });
  return { unit, points };
}

/** % de tareas cerradas por categoría (de mayor a menor número de tareas). */
export function categoryProgress(tasks) {
  const map = new Map();
  for (const t of tasks) {
    const c = t.category || 'Sin categoría';
    const r = map.get(c) || { label: c, total: 0, closed: 0 };
    r.total++;
    if (!statusOf(t.status).open) r.closed++;
    map.set(c, r);
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

/** Divisiones «redondas» del eje (enteros). */
function niceTicks(max) {
  if (max <= 4) return Array.from({ length: Math.max(1, max) + 1 }, (_, i) => i);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => max / s <= 5) || Math.ceil(max / 5);
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

const fmtDay = (ts) => new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
const fmtMonth = (ts) => new Date(ts).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }).replace('.', '');
const periodLabel = (p, unit) => (unit === 'mes' ? fmtMonth(p.start) : `Semana del ${fmtDay(p.start)}`);

function readView() {
  try {
    const v = localStorage.getItem(KEY);
    return CHART_VIEWS.some((x) => x.id === v) ? v : 'curva';
  } catch {
    return 'curva';
  }
}

export function renderProgressChart(box, tasks) {
  let view = readView();
  let table = false;
  const series = progressSeries(tasks);
  const cats = categoryProgress(tasks);
  const closedNow = tasks.filter((t) => !statusOf(t.status).open).length;
  const pct = tasks.length ? Math.round((closedNow / tasks.length) * 100) : 0;

  box.innerHTML = `
    <div class="viz-head">
      <div>
        <h3>Avance de tareas</h3>
        <p class="muted small viz-sub"></p>
      </div>
      <div class="viz-controls">
        <div class="viz-seg" role="tablist" aria-label="Tipo de gráfico">
          ${CHART_VIEWS.map((v) => `<button type="button" role="tab" data-view="${v.id}" title="${v.title}">${v.label}</button>`).join('')}
        </div>
        <button type="button" class="btn btn-sm viz-table-btn" aria-pressed="false">Ver tabla</button>
      </div>
    </div>
    <div class="viz-legend"></div>
    <div class="viz-plot"></div>
    <div class="viz-table" hidden></div>`;
  const plot = box.querySelector('.viz-plot');
  const tip = document.createElement('div');
  tip.className = 'viz-tip';
  tip.hidden = true;

  const subtitle = () => {
    const n = series.points.length;
    const per = series.unit === 'mes' ? 'mes' : 'semana';
    return {
      curva: `${pct} % de las tareas cerradas · ${closedNow} de ${tasks.length}`,
      pendientes: `${tasks.length - closedNow} tareas abiertas ahora`,
      ritmo: `Tareas cerradas por ${per}${n ? ` · media ${(closedNow / n).toLocaleString('es', { maximumFractionDigits: 1 })}` : ''}`,
      categoria: `% de tareas cerradas en cada categoría`,
    }[view];
  };

  const draw = () => {
    box.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
    box.querySelector('.viz-sub').textContent = subtitle();
    const legend = box.querySelector('.viz-legend');
    legend.innerHTML = view === 'curva'
      ? '<span><i class="viz-key viz-key-ref"></i>Total de tareas</span><span><i class="viz-key viz-key-1"></i>Cerradas</span>'
      : '';
    legend.hidden = view !== 'curva';
    const tableBox = box.querySelector('.viz-table');
    tableBox.hidden = !table;
    plot.hidden = table;
    box.querySelector('.viz-table-btn').textContent = table ? 'Ver gráfico' : 'Ver tabla';
    box.querySelector('.viz-table-btn').setAttribute('aria-pressed', String(table));
    if (table) {
      tableBox.innerHTML = tableHTML();
      return;
    }
    if (!tasks.length) {
      plot.innerHTML = '<p class="muted small viz-empty">Aún no hay tareas: el avance aparecerá aquí cuando se creen y se cierren.</p>';
      return;
    }
    if (view === 'categoria') drawCategories();
    else drawTime();
  };

  function tableHTML() {
    if (view === 'categoria') {
      return `<table class="viz-tbl"><thead><tr><th>Categoría</th><th>Cerradas</th><th>Total</th><th>Avance</th></tr></thead><tbody>${cats
        .map((c) => `<tr><td>${esc(c.label)}</td><td>${c.closed}</td><td>${c.total}</td><td>${Math.round((c.closed / c.total) * 100)} %</td></tr>`)
        .join('')}</tbody></table>`;
    }
    return `<table class="viz-tbl"><thead><tr><th>${series.unit === 'mes' ? 'Mes' : 'Semana'}</th><th>Total</th><th>Cerradas</th><th>Abiertas</th><th>Cerradas en el periodo</th></tr></thead><tbody>${series.points
      .map((p) => `<tr><td>${esc(periodLabel(p, series.unit))}</td><td>${p.total}</td><td>${p.closed}</td><td>${p.open}</td><td>${p.closedHere}</td></tr>`)
      .join('')}</tbody></table>`;
  }

  // ---------- Gráficos en el tiempo ----------
  function drawTime() {
    const pts = series.points;
    const W = Math.max(280, plot.clientWidth || 600);
    const H = 240;
    const m = { l: 34, r: view === 'curva' ? 84 : 14, t: 14, b: 28 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const val = (p) => (view === 'pendientes' ? p.open : view === 'ritmo' ? p.closedHere : p.total);
    const max = Math.max(1, ...pts.map(val), ...(view === 'curva' ? pts.map((p) => p.closed) : []));
    const ticks = niceTicks(max);
    const top = ticks[ticks.length - 1];
    const y = (v) => m.t + ih - (v / top) * ih;
    const bars = view === 'ritmo';
    const band = iw / Math.max(1, pts.length);
    const x = (i) => (bars ? m.l + band * i + band / 2 : m.l + (pts.length > 1 ? (i / (pts.length - 1)) * iw : iw / 2));
    // Etiquetas del eje X: unas 6, repartidas
    const every = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(iw / 64))));
    const xl = pts
      .map((p, i) => (i % every === 0 || i === pts.length - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(series.unit === 'mes' ? fmtMonth(p.start) : fmtDay(p.start))}</text>` : ''))
      .join('');
    const grid = ticks.map((t) => `<line class="viz-grid" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text class="viz-ytick" x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join('');
    const line = (fn) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(fn(p)).toFixed(1)}`).join(' ');
    let marks = '';
    if (bars) {
      const bw = Math.max(3, Math.min(28, band - 6));
      marks = pts
        .map((p, i) => {
          if (!p.closedHere) return '';
          const h = Math.max(2, ih * (p.closedHere / top));
          const x0 = x(i) - bw / 2;
          const y0 = m.t + ih - h;
          const r = Math.min(4, bw / 2, h);
          return `<path class="viz-bar" data-i="${i}" d="M${x0},${m.t + ih} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${m.t + ih} Z"/>`;
        })
        .join('');
    } else if (view === 'pendientes') {
      marks = `<path class="viz-area" d="${line(val)} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)} Z"/><path class="viz-line" d="${line(val)}"/>`;
      if (pts.length < 3) marks += pts.map((p, i) => `<circle class="viz-dot viz-dot-1" cx="${x(i)}" cy="${y(val(p))}" r="4.5"/>`).join('');
    } else {
      const last = pts[pts.length - 1];
      // Etiquetas directas al final de cada línea (sin solaparse)
      let yT = y(last.total);
      let yC = y(last.closed);
      if (Math.abs(yT - yC) < 14) yT = yC - 14;
      marks = `
        <path class="viz-area" d="${line((p) => p.closed)} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)} Z"/>
        <path class="viz-line viz-line-ref" d="${line((p) => p.total)}"/>
        <path class="viz-line" d="${line((p) => p.closed)}"/>
        <text class="viz-end" x="${x(pts.length - 1) + 8}" y="${yT + 4}">${last.total} total</text>
        <text class="viz-end" x="${x(pts.length - 1) + 8}" y="${yC + 4}">${last.closed} cerradas</text>`;
      // Con pocos puntos (p. ej. una sola semana) las líneas casi no se ven: se marcan los puntos
      if (pts.length < 3) marks += pts.map((p, i) => `<circle class="viz-dot viz-dot-ref" cx="${x(i)}" cy="${y(p.total)}" r="4.5"/><circle class="viz-dot viz-dot-1" cx="${x(i)}" cy="${y(p.closed)}" r="4.5"/>`).join('');
    }
    plot.innerHTML = `
      <svg class="viz-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(subtitle())}">
        ${grid}<g class="viz-xticks">${xl}</g>${marks}
        <line class="viz-cross" y1="${m.t}" y2="${m.t + ih}" style="display:none"/>
        <g class="viz-dots"></g>
        <rect class="viz-hit" x="${m.l}" y="${m.t}" width="${iw}" height="${ih + m.b}" fill="transparent"/>
      </svg>`;
    plot.append(tip);
    // Detalle al pasar el dedo o el ratón: línea vertical + puntos + recuadro
    const svg = plot.querySelector('svg');
    const cross = svg.querySelector('.viz-cross');
    const dots = svg.querySelector('.viz-dots');
    const show = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ev.clientX - r.left;
      const i = Math.max(0, Math.min(pts.length - 1, bars ? Math.floor((px - m.l) / band) : Math.round(((px - m.l) / iw) * (pts.length - 1))));
      const p = pts[i];
      if (!p) return;
      svg.querySelectorAll('.viz-bar').forEach((b) => b.classList.toggle('dim', Number(b.dataset.i) !== i));
      if (!bars) {
        cross.style.display = '';
        cross.setAttribute('x1', x(i));
        cross.setAttribute('x2', x(i));
        const vals = view === 'curva' ? [['ref', p.total], ['1', p.closed]] : [['1', p.open]];
        dots.innerHTML = vals.map(([k, v]) => `<circle class="viz-dot viz-dot-${k}" cx="${x(i)}" cy="${y(v)}" r="4.5"/>`).join('');
      }
      const rows = view === 'curva'
        ? `<div><i class="viz-key viz-key-ref"></i>Total <b>${p.total}</b></div><div><i class="viz-key viz-key-1"></i>Cerradas <b>${p.closed}</b></div><div class="muted">Avance ${p.total ? Math.round((p.closed / p.total) * 100) : 0} %</div>`
        : view === 'pendientes'
          ? `<div>Abiertas <b>${p.open}</b></div><div class="muted">${p.total} creadas · ${p.closed} cerradas</div>`
          : `<div>Cerradas <b>${p.closedHere}</b></div>`;
      tip.innerHTML = `<strong>${esc(periodLabel(p, series.unit))}</strong>${rows}`;
      tip.hidden = false;
      const right = x(i) + 12;
      tip.style.left = `${Math.max(4, right + tip.offsetWidth > W ? x(i) - tip.offsetWidth - 12 : right)}px`;
      tip.style.top = `${m.t}px`;
    };
    const hide = () => {
      tip.hidden = true;
      cross.style.display = 'none';
      dots.innerHTML = '';
      svg.querySelectorAll('.viz-bar').forEach((b) => b.classList.remove('dim'));
    };
    const hit = svg.querySelector('.viz-hit');
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', hide);
  }

  // ---------- % por categoría ----------
  function drawCategories() {
    plot.innerHTML = `<div class="viz-cats">${cats
      .map((c) => {
        const p = Math.round((c.closed / c.total) * 100);
        return `<div class="viz-cat" title="${esc(`${c.label}: ${c.closed} de ${c.total} cerradas`)}">
          <span class="viz-cat-label">${esc(c.label)}</span>
          <span class="viz-cat-track"><span class="viz-cat-fill" style="width:${p}%"></span></span>
          <span class="viz-cat-val"><b>${p} %</b> <span class="muted">${c.closed}/${c.total}</span></span>
        </div>`;
      })
      .join('')}</div>`;
  }

  box.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      view = b.dataset.view;
      try {
        localStorage.setItem(KEY, view);
      } catch {
        /* sin almacenamiento */
      }
      draw();
    })
  );
  box.querySelector('.viz-table-btn').addEventListener('click', () => {
    table = !table;
    draw();
  });
  // Se vuelve a dibujar al cambiar el ancho (girar la tablet, abrir el menú…)
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    if (!box.isConnected) return ro.disconnect();
    const w = plot.clientWidth;
    if (w && Math.abs(w - lastW) > 4) {
      lastW = w;
      if (!table && view !== 'categoria') draw();
    }
  });
  ro.observe(plot);
  draw();
}
