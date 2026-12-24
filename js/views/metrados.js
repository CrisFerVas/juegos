// Metrados (nº 201): metros lineales de cada partida trazados en los planos y su avance pintado, por semana y por mes.
// Ruta #/p/:id/metrados. Los recorridos se trazan en el visor (barra lateral › wincha); aquí está el resumen y el Excel.

import { todayISO } from '../core/db.js';
import { esc, modal, toast, confirmDialog, download, logError, fileSafe } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { canEdit } from '../core/sync.js';
import { buildXlsx } from '../core/xlsx.js';
import { normPath } from '../plans/folders.js';
import { pdfPageWidthMm } from '../plans/hires.js';
import { runItems, runDocs, metersPerPx, lengthPx, doneFraction, partidaDialog, deleteRunItem } from '../plans/runs.js';
import { sheetLabel } from './sheetpicker.js';

const fmt = (m, d = 2) => (m ?? 0).toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });
const pctOf = (a, b) => (b > 0 ? (a / b) * 100 : 0);
const pad = (n) => String(n).padStart(2, '0');

/** Lunes (00:00) de la semana de `t`. */
function weekStart(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
const weekKey = (t) => {
  const d = weekStart(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const monthKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const keyDate = (k) => {
  const [y, m, d = 1] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
function periodLabel(k, kind) {
  const d = keyDate(k);
  if (kind === 'month') {
    const s = d.toLocaleDateString('es', { month: 'long', year: 'numeric' });
    return s[0].toUpperCase() + s.slice(1);
  }
  const e = new Date(d);
  e.setDate(e.getDate() + 6);
  return `Semana del ${pad(d.getDate())}/${pad(d.getMonth() + 1)} al ${pad(e.getDate())}/${pad(e.getMonth() + 1)}/${e.getFullYear()}`;
}

/**
 * Datos del metrado: por partida (proyectado, ejecutado, saldo), por plano y los tramos ejecutados con su fecha.
 * Los recorridos de planos sin escala cuentan aparte (`noScale`): sus metros no se pueden calcular.
 */
function metradoData(ctx, items, runs, papers = new Map()) {
  const byItem = new Map(items.map((i) => [i.id, { item: i, planned: 0, done: 0, runs: 0, noScale: 0 }]));
  const bySheet = new Map();
  const pieces = []; // { at, by, itemId, sheetId, m }
  for (const r of runs) {
    const sheet = ctx.sheet(r.sheetId);
    const it = byItem.get(r.itemId);
    if (!sheet || !it) continue; // plano en la papelera o partida eliminada
    const k = metersPerPx(sheet, ctx.project, papers.get(sheet.id) ?? sheet.pageWidthMm);
    it.runs++;
    const sk = `${sheet.id}|${r.itemId}`;
    const row = bySheet.get(sk) || { sheet, item: it.item, planned: 0, done: 0, noScale: !k };
    bySheet.set(sk, row);
    if (!k) {
      it.noScale++;
      continue;
    }
    const L = lengthPx(r.points, sheet.width, sheet.height) * k;
    const f = doneFraction(r);
    it.planned += L;
    it.done += L * f;
    row.planned += L;
    row.done += L * f;
    for (const d of r.done || []) pieces.push({ at: d.at || r.updatedAt || r.createdAt, by: d.by || '', itemId: r.itemId, sheetId: sheet.id, m: Math.max(0, d.b - d.a) * L });
  }
  pieces.sort((a, b) => a.at - b.at);
  const sheetRows = [...bySheet.values()].sort((a, b) => sheetLabel(a.sheet).localeCompare(sheetLabel(b.sheet), 'es', { numeric: true }) || a.item.name.localeCompare(b.item.name, 'es'));
  return { items: [...byItem.values()], sheets: sheetRows, pieces };
}

/** Ejecutado por periodo (semana o mes) y partida, con el acumulado hasta ese periodo. */
function periodRows(data, kind, itemId = '') {
  const keyOf = kind === 'month' ? monthKey : weekKey;
  const planned = data.items.filter((i) => !itemId || i.item.id === itemId).reduce((s, i) => s + i.planned, 0);
  const map = new Map();
  for (const p of data.pieces) {
    if (itemId && p.itemId !== itemId) continue;
    const k = keyOf(p.at);
    const row = map.get(k) || { key: k, m: 0, byItem: new Map() };
    row.m += p.m;
    row.byItem.set(p.itemId, (row.byItem.get(p.itemId) || 0) + p.m);
    map.set(k, row);
  }
  let acc = 0;
  return [...map.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).map((r) => {
    acc += r.m;
    return { ...r, acc, pct: pctOf(acc, planned) };
  });
}

export async function renderMetrados(view, ctx) {
  ctx.onTaskChanged = null;
  const editable = canEdit(ctx.project.id);
  const token = (view.dataset.mtToken = String(Math.random()));
  let kind = 'week';
  try { kind = sessionStorage.getItem('obraplan.metradoPeriod') === 'month' ? 'month' : 'week'; } catch { /* sin almacenamiento */ }
  let filterItem = '';

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="sec-title">Metrados <span class="beta-tag">Beta</span></h1>
        <p class="muted">Metros lineales de cada partida trazados en los planos y su avance</p>
        <p class="small mt-beta"><strong>Función beta, en pruebas:</strong> comprueba los metros antes de usarlos en una valorización. <a class="link" href="#/config/comentarios">Cuéntanos qué falla</a></p>
      </div>
      <div class="actions">
        ${editable ? `<button class="btn" id="mt-items">${icon('palette', 18)} Partidas</button>` : ''}
        <button class="btn" id="mt-xlsx" title="Descargar el metrado en Excel (.xlsx)">${icon('download', 18)} Excel</button>
      </div>
    </div>
    <div id="mt-body"></div>`;
  const body = view.querySelector('#mt-body');
  let items = [], runs = [], data = null;

  const load = async () => {
    [items, runs] = await Promise.all([runItems(ctx.project.id), runDocs(ctx.project.id)]);
    // Planos antiguos sin el ancho del papel guardado: se lee del PDF para poder aplicar la escala general
    const papers = new Map();
    for (const id of new Set(runs.map((r) => r.sheetId))) {
      const s = ctx.sheet(id);
      if (s && !s.pageWidthMm && ctx.project.planScale) papers.set(id, await pdfPageWidthMm(s));
    }
    data = metradoData(ctx, items, runs, papers);
  };

  function draw() {
    if (!items.length) {
      body.innerHTML = `
        <div class="empty mt-empty">
          <div class="trash-empty-ico">${icon('tape', 44)}</div>
          <h2>Aún no hay metrados</h2>
          <p class="muted">Traza en los planos el recorrido de cada instalación (ductos, tuberías, bandejas…) y pinta lo que se va ejecutando: aquí verás los metros y el avance de cada semana y de cada mes.</p>
          <ol class="mt-steps muted small">
            <li><strong>Escala</strong>: en <a class="link" href="#/p/${ctx.project.id}/settings">Ajustes</a> › «Escala de los planos», una sola vez para todos.</li>
            <li><strong>Trazar</strong>: botón ${icon('tape', 14)} de la barra del plano › «Nueva partida…» y recorre la instalación tramo a tramo.</li>
            <li><strong>Avance</strong>: ${icon('tape', 14)} › «Pintar avance» y pasa el dedo por lo ejecutado.</li>
          </ol>
          ${editable ? `<div class="actions"><button class="btn btn-primary" id="mt-new">${icon('plus', 18)} Nueva partida</button></div>` : ''}
        </div>`;
      body.querySelector('#mt-new')?.addEventListener('click', async () => {
        if (await partidaDialog(ctx)) refresh();
      });
      return;
    }
    const tot = data.items.reduce((a, i) => ({ p: a.p + i.planned, d: a.d + i.done }), { p: 0, d: 0 });
    const noScale = data.items.reduce((s, i) => s + i.noScale, 0);
    const rows = periodRows(data, kind, filterItem);
    const anyRuns = data.items.some((i) => i.runs);
    body.innerHTML = `
      ${noScale ? `<div class="mt-warn">${icon('alert', 14)} ${noScale} recorrido${noScale === 1 ? '' : 's'} en planos sin escala: no cuentan en los metros. Ponles escala en <a class="link" href="#/p/${ctx.project.id}/settings">Ajustes</a> o al abrirlos.</div>` : ''}
      ${!anyRuns ? `<div class="mt-warn mt-info">Aún no hay recorridos. Abre un plano y usa el botón ${icon('tape', 14)} de la barra para trazarlos.</div>` : ''}
      <section class="card mt-card">
        <h3>Avance por partida</h3>
        <div class="mt-total">
          <div><small>Proyectado</small><b>${fmt(tot.p)} m</b></div>
          <div><small>Ejecutado</small><b>${fmt(tot.d)} m</b></div>
          <div><small>Avance</small><b>${fmt(pctOf(tot.d, tot.p), 1)} %</b></div>
          <div><small>Saldo</small><b>${fmt(tot.p - tot.d)} m</b></div>
        </div>
        <ul class="mt-items">
          ${data.items.map((i) => {
            const pct = pctOf(i.done, i.planned);
            return `<li class="mt-item" style="--rc:${esc(i.item.color)}">
              <div class="mt-item-head"><span class="run-dot"></span><b>${esc(i.item.name)}</b><span class="mt-pct">${fmt(pct, 1)} %</span></div>
              <div class="mt-bar"><span style="width:${Math.min(100, pct)}%"></span></div>
              <div class="mt-item-nums muted small"><span>${fmt(i.done)} de ${fmt(i.planned)} m</span><span>Saldo ${fmt(i.planned - i.done)} m</span>${i.noScale ? `<span class="mt-noscale">${i.noScale} sin escala</span>` : ''}</div>
            </li>`;
          }).join('')}
        </ul>
      </section>
      <section class="card mt-card">
        <div class="mt-card-head">
          <h3>Avance por ${kind === 'month' ? 'mes' : 'semana'}</h3>
          <div class="seg-toggle" role="group" aria-label="Periodo">
            <button type="button" data-period="week" class="${kind === 'week' ? 'active' : ''}" aria-pressed="${kind === 'week'}">Semana</button>
            <button type="button" data-period="month" class="${kind === 'month' ? 'active' : ''}" aria-pressed="${kind === 'month'}">Mes</button>
          </div>
        </div>
        ${items.length > 1 ? `<label class="field mt-filter"><span>Partida</span><select id="mt-item"><option value="">Todas las partidas</option>${items.map((i) => `<option value="${i.id}"${i.id === filterItem ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>` : ''}
        ${rows.length ? `<div class="mt-table-wrap"><table class="mt-table">
          <thead><tr><th>${kind === 'month' ? 'Mes' : 'Semana'}</th><th class="num">Ejecutado</th><th class="num">Acumulado</th><th class="num">Avance</th></tr></thead>
          <tbody>${rows.slice().reverse().map((r) => `<tr data-period-row="${r.key}">
            <td>${esc(periodLabel(r.key, kind))}${!filterItem && r.byItem.size > 1 ? `<div class="mt-split muted small">${[...r.byItem].map(([id, m]) => `<span style="--rc:${esc(items.find((i) => i.id === id)?.color || '#64748b')}"><i class="run-dot"></i>${esc(items.find((i) => i.id === id)?.name || '')} ${fmt(m)} m</span>`).join('')}</div>` : ''}</td>
            <td class="num"><b>${fmt(r.m)} m</b></td><td class="num">${fmt(r.acc)} m</td><td class="num">${fmt(r.pct, 1)} %</td></tr>`).join('')}</tbody>
        </table></div>` : '<p class="muted">Aún no se ha pintado ningún avance.</p>'}
      </section>
      ${data.sheets.length ? `<section class="card mt-card">
        <h3>Por plano</h3>
        <ul class="mt-sheets">
          ${data.sheets.map((s) => `<li><a href="#/p/${ctx.project.id}/plans/${s.sheet.id}" class="mt-sheet" style="--rc:${esc(s.item.color)}">
            <span class="run-dot"></span>
            <span class="mt-sheet-name"><b>${esc(sheetLabel(s.sheet))}</b><small class="muted">${esc(s.item.name)}${normPath(s.sheet.folder) ? ` · ${esc(normPath(s.sheet.folder).replace(/\//g, ' › '))}` : ''}</small></span>
            <span class="mt-sheet-num">${s.noScale ? '<span class="mt-noscale">Sin escala</span>' : `${fmt(s.done)} / ${fmt(s.planned)} m<small class="muted">${fmt(pctOf(s.done, s.planned), 1)} %</small>`}</span>
          </a></li>`).join('')}
        </ul>
      </section>` : ''}`;
    body.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => {
      kind = b.dataset.period;
      try { sessionStorage.setItem('obraplan.metradoPeriod', kind); } catch { /* sin almacenamiento */ }
      draw();
    }));
    body.querySelector('#mt-item')?.addEventListener('change', (e) => {
      filterItem = e.target.value;
      draw();
    });
  }

  async function refresh() {
    await load();
    if (token !== view.dataset.mtToken || !view.isConnected) return;
    draw();
  }
  await refresh();

  view.querySelector('#mt-items')?.addEventListener('click', () => itemsDialog(ctx, refresh));
  view.querySelector('#mt-xlsx').addEventListener('click', async () => {
    try {
      await load();
      const blob = metradoWorkbook(ctx, data);
      const code = fileSafe(ctx.project.code || ctx.project.name || 'proyecto');
      download(`Metrados-${code}-${todayISO()}.xlsx`, blob);
    } catch (err) {
      logError('Metrados: Excel')(err);
      toast('No se pudo crear el archivo de Excel', 'error');
    }
  });
}

/** Ventana «Partidas»: crear, cambiar nombre o color y eliminar (con sus recorridos). */
function itemsDialog(ctx, onChange) {
  const { el } = modal({ title: 'Partidas', body: '<ul class="mt-item-list" id="mt-item-list"></ul><button type="button" class="btn" id="mt-item-add">Nueva partida</button>' });
  const list = el.querySelector('#mt-item-list');
  const paint = async () => {
    const [items, runs] = await Promise.all([runItems(ctx.project.id), runDocs(ctx.project.id)]);
    list.innerHTML = items.length ? items.map((i) => {
      const n = runs.filter((r) => r.itemId === i.id).length;
      return `<li style="--rc:${esc(i.color)}"><span class="run-dot"></span><span class="mt-il-name"><b>${esc(i.name)}</b><small class="muted">${n} recorrido${n === 1 ? '' : 's'}</small></span>
        <button type="button" class="icon-btn" data-edit="${i.id}" aria-label="Cambiar ${esc(i.name)}">${icon('edit', 18)}</button>
        <button type="button" class="icon-btn" data-del="${i.id}" aria-label="Eliminar ${esc(i.name)}">${icon('trash', 18)}</button></li>`;
    }).join('') : '<li class="muted">Sin partidas.</li>';
    return { items, runs };
  };
  paint();
  el.querySelector('#mt-item-add').addEventListener('click', async () => {
    if (await partidaDialog(ctx)) {
      await paint();
      onChange();
    }
  });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-edit], [data-del]');
    if (!b) return;
    const { items, runs } = await paint();
    const item = items.find((i) => i.id === (b.dataset.edit || b.dataset.del));
    if (!item) return;
    if (b.dataset.edit) {
      if (await partidaDialog(ctx, item)) {
        await paint();
        onChange();
      }
      return;
    }
    const n = runs.filter((r) => r.itemId === item.id).length;
    if (!(await confirmDialog(`¿Eliminar la partida «${item.name}»?${n ? ` Se borran también sus ${n} recorrido${n === 1 ? '' : 's'} de los planos y su avance.` : ''}`))) return;
    await deleteRunItem(ctx.project.id, item);
    toast(`Partida «${item.name}» eliminada`, 'ok');
    await paint();
    onChange();
  });
}

/** Libro de Excel: Resumen, Por semana, Por mes, Por plano y Detalle del avance. */
function metradoWorkbook(ctx, data) {
  const name = (id) => data.items.find((i) => i.item.id === id)?.item.name || '';
  const sheetOf = (id) => ctx.sheet(id);
  // Filas por periodo y partida, en orden de fecha
  const per = (kind, cells) => data.items
    .flatMap((it) => periodRows(data, kind, it.item.id).map((r) => ({ key: r.key, name: it.item.name, row: [...cells(r.key), it.item.name, r.m, r.acc, r.pct] })))
    .sort((a, b) => a.key.localeCompare(b.key) || a.name.localeCompare(b.name, 'es'))
    .map((x) => x.row);
  const sunday = (k) => {
    const d = keyDate(k);
    d.setDate(d.getDate() + 6);
    return d;
  };
  const m = { header: '', width: 14, decimals: true };
  return buildXlsx([
    {
      name: 'Resumen',
      columns: [{ header: 'Partida', width: 34 }, { ...m, header: 'Proyectado (m)' }, { ...m, header: 'Ejecutado (m)' }, { ...m, header: 'Avance (%)', width: 12 }, { ...m, header: 'Saldo (m)' }, { header: 'Recorridos', width: 11 }, { header: 'En planos sin escala', width: 18 }],
      rows: [
        ...data.items.map((i) => [i.item.name, i.planned, i.done, pctOf(i.done, i.planned), i.planned - i.done, i.runs, i.noScale]),
        (() => {
          const p = data.items.reduce((s, i) => s + i.planned, 0), d = data.items.reduce((s, i) => s + i.done, 0);
          return ['TOTAL', p, d, pctOf(d, p), p - d, data.items.reduce((s, i) => s + i.runs, 0), data.items.reduce((s, i) => s + i.noScale, 0)];
        })(),
      ],
    },
    {
      name: 'Por semana',
      columns: [{ header: 'Semana (lunes)', width: 16 }, { header: 'Hasta (domingo)', width: 16 }, { header: 'Partida', width: 30 }, { ...m, header: 'Ejecutado en la semana (m)', width: 22 }, { ...m, header: 'Acumulado (m)' }, { ...m, header: 'Avance acumulado (%)', width: 18 }],
      rows: per('week', (k) => [keyDate(k), sunday(k)]),
    },
    {
      name: 'Por mes',
      columns: [{ header: 'Mes', width: 18 }, { header: 'Partida', width: 30 }, { ...m, header: 'Ejecutado en el mes (m)', width: 20 }, { ...m, header: 'Acumulado (m)' }, { ...m, header: 'Avance acumulado (%)', width: 18 }],
      rows: per('month', (k) => [periodLabel(k, 'month')]),
    },
    {
      name: 'Por plano',
      columns: [{ header: 'Carpeta', width: 26 }, { header: 'Plano', width: 34 }, { header: 'Partida', width: 30 }, { ...m, header: 'Proyectado (m)' }, { ...m, header: 'Ejecutado (m)' }, { ...m, header: 'Avance (%)', width: 12 }, { header: 'Con escala', width: 11 }],
      rows: data.sheets.map((s) => [normPath(s.sheet.folder).replace(/\//g, ' › '), sheetLabel(s.sheet), s.item.name, s.noScale ? '' : s.planned, s.noScale ? '' : s.done, s.noScale ? '' : pctOf(s.done, s.planned), !s.noScale]),
    },
    {
      name: 'Detalle avance',
      columns: [{ header: 'Fecha', width: 18 }, { header: 'Partida', width: 30 }, { header: 'Plano', width: 34 }, { ...m, header: 'Metros' }, { header: 'Marcado por', width: 22 }],
      rows: data.pieces.map((p) => [new Date(p.at), name(p.itemId), sheetOf(p.sheetId) ? sheetLabel(sheetOf(p.sheetId)) : '', p.m, p.by]),
    },
  ], { title: `Metrados · ${ctx.project.name || ''}` });
}
