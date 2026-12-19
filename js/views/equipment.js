// Pantalla «Equipos» y «Tableros» (nº 141, 181, 200): lista de los elementos agregados a mano en el plano, agrupados por carpeta y
// categoría, con filtros de estado, desplegable de carpetas, Excel y fotos. Desde la v211 (nº 205) el resto va aparte:
// plans/equipitems.js (datos de la lista), views/equipdialogs.js (ventanas), views/equipcard.js (ficha), views/equipexport.js
// (Excel y fotos) y plans/equiplayer.js (etiquetas del visor).

import { esc, toast, download, progressToast, logError, trackOverlay, listenWhile, fileSafe } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { canEdit } from '../core/sync.js';
import { equipStatuses, catPlural, BOARD_CAT } from '../plans/equipment.js';
import { blobZip } from '../core/zip.js';
import { ROOT, folderName, KINDS, kindOf, loadItems, statusOfItem, hasStatus, shownStatuses, inFolder, folderTree, catOrder, plural } from '../plans/equipitems.js';
import { categoriesDialog, statusesDialog, newItemDialog } from './equipdialogs.js';
import { equipmentPhotoEntries, equipmentWorkbook } from './equipexport.js';
import { openEquipDialog, pickSheetForEquip } from './equipcard.js';

export async function renderEquipment(view, ctx, params = new URLSearchParams(), kind = 'equip') {
  ctx.onTaskChanged = null;
  const K = KINDS[kind];
  const board = kind === 'board';
  const ofKind = (list) => list.filter((it) => kindOf(it) === kind);
  const qKey = board ? 'bdQ' : 'eqQ', stKey = board ? 'bdStatus' : 'eqStatus';
  const editable = canEdit(ctx.project.id);
  const token = (view.dataset.eqToken = String(Math.random()));
  const folderKey = `obraplan.${board ? 'boardFolder' : 'equipFolder'}.${ctx.project.id}`;
  let savedFolder = '';
  try { savedFolder = sessionStorage.getItem(folderKey) || ''; } catch { /* sin almacenamiento */ }
  const state = { q: view.dataset[qKey] || '', status: view.dataset[stKey] || '', folder: savedFolder };
  const intro = board ? 'Tableros agregados en los planos, con su estado en obra' : 'Equipos y otros elementos agregados en los planos, con su estado en obra';

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="sec-title">${K.title}</h1>
        <p class="muted" id="eq-sub">${intro}</p>
      </div>
      <div class="actions eq-actions">
        ${editable ? `<button class="btn" id="eq-states" title="Estados (los mismos para equipos y tableros) y su color en el plano">${icon('palette', 18)} Estados</button>` : ''}
        ${editable && !board ? `<button class="btn" id="eq-cats" title="Categorías del menú «+ Agregar» del plano">${icon('settings', 18)} Categorías</button>` : ''}
        <button class="btn" id="eq-xlsx" title="Descargar la lista en Excel (.xlsx)">${icon('download', 18)} Excel</button>
        <button class="btn" id="eq-photos" title="Descargar las fotos en un .zip, en carpetas por carpeta, categoría y elemento">${icon('camera', 18)} Descargar fotos</button>
        ${editable ? `<button class="btn btn-primary" id="eq-add">${icon('plus', 18)} Añadir</button>` : ''}
      </div>
    </div>
    <div id="eq-body"></div>`;

  let items = ofKind(await loadItems(ctx));
  if (token !== view.dataset.eqToken || !view.isConnected) return;
  const body = view.querySelector('#eq-body');
  let fresh = new Set(); // elementos recién agregados (se marcan un momento)

  const treeOf = () => folderTree(items);
  const current = () => {
    if (state.folder && !treeOf().some((t) => t.id === state.folder)) state.folder = ''; // la carpeta ya no tiene elementos
    return inFolder(items, state.folder);
  };
  const open = (it) => openEquipDialog(ctx, it, { onChange: (doc, { regroup } = {}) => { it.doc = doc; regroup ? refresh() : draw(); }, onRemove: () => refresh() });
  const draw = () => {
    const q = state.q.trim().toUpperCase();
    const tree = treeOf();
    const showTabs = tree.some((t) => t.id !== ROOT);
    const all = current();
    const unplaced = all.filter((it) => !it.places.length).length;
    if (!unplaced) state.unplaced = false;
    const shown = all.filter((it) => (!state.status || hasStatus(it, state.status)) && (!state.unplaced || !it.places.length)
      && (!q || it.display.toUpperCase().includes(q) || (it.doc?.name || '').toUpperCase().includes(q) || it.cat.toUpperCase().includes(q)));
    const counts = Object.fromEntries(equipStatuses().map((s) => [s.id, all.filter((it) => hasStatus(it, s.id)).length]));
    // La barra apilada reparte por estado principal (suma el total); los filtros cuentan cada estado marcado
    const mains = Object.fromEntries(equipStatuses().map((s) => [s.id, all.filter((it) => statusOfItem(it).id === s.id).length]));
    // Porcentaje de los elementos a la vista (proyecto o carpeta elegida), en pequeño dentro del botón (nº 195)
    const pct = (n) => {
      if (!all.length) return '';
      const v = (n / all.length) * 100;
      return `<small class="eq-pct">(${n && v < 1 ? '<1' : Math.round(v)} %)</small>`;
    };
    // Anillo de colores del botón «Todos los estados»: el reparto de la barra apilada
    let acc = 0;
    const ring = all.length ? `conic-gradient(${equipStatuses().filter((st) => mains[st.id]).map((st) => {
      const a = acc; acc += (mains[st.id] / all.length) * 360;
      return `${st.color} ${a}deg ${acc}deg`;
    }).join(', ')})` : 'var(--surface-2)';
    const running = counts.running || 0;
    view.querySelector('#eq-sub').textContent = items.length
      ? `${state.folder ? `${folderName(state.folder)} · ` : ''}${plural(all.length, 'elemento', 'elementos')} · ${running} en marcha (${all.length ? Math.round((running / all.length) * 100) : 0} %)`
      : intro;
    if (!items.length) {
      body.innerHTML = `
        <div class="empty eq-empty">
          <div class="trash-empty-ico">${icon(K.icon, 44)}</div>
          <h2>Aún no hay ${K.many}</h2>
          <p class="muted">${board
            ? 'Abre un plano, pulsa <strong>＋ Agregar</strong> en la barra de herramientas, elige <strong>Tablero</strong> y toca el punto donde está.'
            : 'Abre un plano, pulsa <strong>＋ Agregar</strong> en la barra de herramientas, elige <strong>Equipo</strong> u otra categoría (también puedes crear las tuyas) y toca el punto donde está.'}
            Cada carpeta de planos tiene sus propios ${K.many}.</p>
          <div class="row-gap eq-empty-actions">
            <a class="btn btn-primary" href="#/p/${ctx.project.id}/plans">${icon('plans', 18)} Ir a Planos</a>
            ${editable ? `<button class="btn" data-add-empty>${icon('plus', 18)} Añadir sin plano</button>` : ''}
          </div>
        </div>`;
      body.querySelector('[data-add-empty]')?.addEventListener('click', addDialog);
      return;
    }
    // Con elementos de varias carpetas a la vista, un grupo por carpeta y categoría (nº 182): «UMA-01» de cada estación queda
    // bajo su propia carpeta y no parecen el mismo
    const byFolder = new Set(shown.map((it) => it.scope)).size > 1;
    const order = new Map(tree.map((t, i) => [t.id, i]));
    const groups = new Map();
    for (const it of shown) {
      const g = byFolder ? `${it.scope}\u0000${it.cat}` : it.cat;
      if (!groups.has(g)) groups.set(g, { cat: it.cat, scope: byFolder ? it.scope : '', list: [] });
      groups.get(g).list.push(it);
    }
    const sortedGroups = [...groups.values()].sort((a, b) => (order.get(a.scope) ?? -1) - (order.get(b.scope) ?? -1) || catOrder(a.cat, b.cat));
    body.innerHTML = `
      ${showTabs ? `<button type="button" class="eq-folder-btn${state.folder ? ' picked' : ''}" data-folder-menu aria-haspopup="listbox" aria-expanded="false">
        <span class="eqf-ico">${icon(state.folder ? 'folder' : 'layers', 18)}</span>
        <span class="eqf-label"><small>Carpeta</small><span>${esc(state.folder ? folderName(state.folder) : 'Todo el proyecto')}</span></span>
        <b>${all.length}</b><span class="eqf-chev">${icon('chevronDown', 18)}</span>
      </button>` : ''}
      <div class="eq-summary" role="group" aria-label="Estado de los elementos">
        <div class="eq-stack" aria-hidden="true">${equipStatuses().map((s) => mains[s.id] ? `<i style="--c:${s.color};flex:${mains[s.id]}"></i>` : '').join('')}</div>
        ${(() => {
          // Desplegable de estados con sus colores (nº 221): antes una fila de botones que ocupaba media pantalla
          const cur = equipStatuses().find((s) => s.id === state.status);
          const n = cur ? counts[cur.id] : all.length;
          return `<button type="button" class="eq-folder-btn eq-status-btn${cur ? ' picked' : ''}" data-status-menu aria-haspopup="listbox" aria-expanded="false"${cur ? ` style="--c:${cur.color}"` : ''}>
            <span class="eqf-ico eqs-swatch${cur ? '' : ' all'}" style="--ring:${ring}"></span>
            <span class="eqf-label"><small>Estado</small><span>${esc(cur ? cur.label : 'Todos los estados')}</span></span>
            <b>${n}</b>${cur ? pct(n) : ''}<span class="eqf-chev">${icon('chevronDown', 18)}</span>
          </button>`;
        })()}
        ${unplaced ? `<div class="eq-filters"><button type="button" class="eq-filter eq-filter-unplaced ${state.unplaced ? 'active' : ''}" data-unplaced aria-pressed="${!!state.unplaced}">${icon('alert', 15)} Sin ubicar <b>${unplaced}</b>${pct(unplaced)}</button></div>` : ''}
      </div>
      <label class="searchbar eq-search">${icon('search', 20)}<input type="search" id="eq-q" placeholder="Buscar por nombre, categoría o descripción" value="${esc(state.q)}" /></label>
      <div class="eq-list">
        ${shown.length ? sortedGroups.map(({ cat, scope, list }) => `
          <section class="eq-group" data-cat="${esc(cat)}"${scope ? ` data-scope="${esc(scope)}"` : ''}>
            <h3>${esc(catPlural(cat))} <span class="muted">${list.length}</span>${scope ? `<span class="eq-group-folder">${icon('folder', 14)} ${esc(folderName(scope))}</span>` : ''}</h3>
            ${list.map((it, i) => {
              const st = statusOfItem(it);
              const placed = it.places.length > 0;
              const bits = [it.doc?.name, placed ? plural(it.places.length, 'plano', 'planos') : '', it.doc?.photoIds?.length ? plural(it.doc.photoIds.length, 'foto', 'fotos') : ''].filter(Boolean);
              const row = `<button type="button" class="eq-row${fresh.has(it.id) ? ' eq-new' : ''}${placed ? '' : ' eq-unplaced'}" data-eq="${esc(it.id)}" style="--i:${i};--c:${st.color}">
                <span class="eq-code">${esc(it.display)}</span>
                <span class="eq-info">${placed ? '' : `<span class="eq-alert">${icon('alert', 14)} Sin ubicar en el plano</span>${bits.length ? ' · ' : ''}`}${esc(bits.join(' · '))}</span>
                <span class="eq-pills">${shownStatuses(it).map((x) => `<span class="eq-pill" style="--c:${x.color}">${esc(x.label)}</span>`).join('')}</span>
              </button>`;
              // Sin ningún punto en un plano (nº 192): aviso en la fila y botón para ubicarlo
              return placed || !editable ? row : `<div class="eq-row-wrap" style="--i:${i}">${row}
                <button type="button" class="eq-place-btn" data-place="${esc(it.id)}" aria-label="Ubicar ${esc(it.display)} en un plano">${icon('pin', 18)}<span>Ubicar</span></button></div>`;
            }).join('')}
          </section>`).join('') : `<p class="muted eq-none">${all.length ? 'Ningún elemento coincide con la búsqueda.' : 'No hay elementos en esta carpeta.'}</p>`}
      </div>`;
    const input = body.querySelector('#eq-q');
    input.addEventListener('input', () => {
      state.q = view.dataset[qKey] = input.value;
      const pos = input.selectionStart;
      draw();
      const again = body.querySelector('#eq-q');
      again.focus();
      again.setSelectionRange(pos, pos);
    });
    body.querySelector('[data-folder-menu]')?.addEventListener('click', (e) => folderMenu(e.currentTarget));
    body.querySelector('[data-status-menu]')?.addEventListener('click', (e) => statusMenu(e.currentTarget, { all, counts, pct }));
    body.querySelector('[data-unplaced]')?.addEventListener('click', () => { state.unplaced = !state.unplaced; draw(); });
    body.querySelectorAll('[data-place]').forEach((b) => b.addEventListener('click', () => {
      const it = items.find((x) => x.id === b.dataset.place);
      if (it) pickSheetForEquip(ctx, it);
    }));
    body.querySelectorAll('[data-eq]').forEach((b) => b.addEventListener('click', () => {
      const it = items.find((x) => x.id === b.dataset.eq);
      if (it) open(it);
    }));
  };
  draw();
  // Al volver de un plano abierto desde la ficha (nº 162): `?open=<id>` reabre esa ficha. Se quita de la dirección para que
  // recargar o volver otra vez no la abra de nuevo.
  const reopen = params.get('open');
  if (reopen) {
    history.replaceState(null, '', `#/p/${ctx.project.id}/${K.route}`);
    const it = items.find((x) => x.id === reopen) || items.find((x) => x.key === reopen);
    if (it) {
      body.querySelector(`[data-eq="${CSS.escape(it.id)}"]`)?.scrollIntoView({ block: 'center' });
      open(it);
    }
  }

  // Desplegable de carpetas y subcarpetas (nº 170): «Todo el proyecto» y el árbol de carpetas con elementos, con buscador si son muchas
  function folderMenu(btn) {
    const tree = treeOf();
    const row = (id, name, depth, count, ico) => `<button type="button" class="eqf-item${state.folder === id ? ' current' : ''}" role="option"
        aria-selected="${state.folder === id}" data-folder="${esc(id)}" data-name="${esc(folderName(id || ROOT).toLowerCase())}" style="--d:${depth}">
        <span class="eqf-ico">${icon(ico, 18)}</span><span class="eqf-name">${esc(name)}</span><b>${count}</b>
        ${state.folder === id ? `<span class="sp-check">${icon('check', 16)}</span>` : ''}</button>`;
    const panel = dropMenu(btn, 'Carpetas', `
        ${tree.length > 8 ? `<label class="sp-search">${icon('search', 16)}<input type="search" placeholder="Buscar carpeta" aria-label="Buscar carpeta" /></label>` : ''}
        <div class="sp-list">${row('', 'Todo el proyecto', 0, items.length, 'layers')}
          ${tree.map((t) => row(t.id, t.name, t.depth, t.count, 'folder')).join('')}<p class="sp-empty hidden">Ninguna carpeta coincide</p></div>`,
    '[data-folder]', (item) => {
      state.folder = item.dataset.folder;
      try { sessionStorage.setItem(folderKey, state.folder); } catch { /* sin almacenamiento */ }
      draw();
    });
    const search = panel.querySelector('.sp-search input');
    if (search) {
      if (matchMedia('(pointer: fine)').matches) setTimeout(() => search.focus(), 60);
      search.oninput = () => {
        const q = search.value.trim().toLowerCase();
        let any = false;
        panel.querySelectorAll('.eqf-item').forEach((b) => {
          const on = !q || !b.dataset.folder || b.dataset.name.includes(q);
          b.classList.toggle('hidden', !on);
          any ||= on && !!b.dataset.folder;
        });
        panel.querySelector('.sp-empty').classList.toggle('hidden', any);
      };
    }
  }

  // Desplegable de estados (nº 221): cada estado con su color, cuántos lo tienen, su porcentaje y una barrita de avance
  function statusMenu(btn, { all, counts, pct }) {
    const row = (id, label, n, color) => {
      const on = (state.status || '') === id;
      const share = all.length ? (n / all.length) * 100 : 0;
      return `<button type="button" class="eqf-item eqs-item${on ? ' current' : ''}" role="option" aria-selected="${on}" data-status="${esc(id)}"${color ? ` style="--c:${color};--p:${share}%"` : ''}>
        ${color ? '<span class="eq-dot"></span>' : `<span class="eqf-ico">${icon('layers', 18)}</span>`}
        <span class="eqf-name">${esc(label)}</span><b>${n}</b>${color ? pct(n) : ''}
        ${on ? `<span class="sp-check">${icon('check', 16)}</span>` : ''}</button>`;
    };
    dropMenu(btn, 'Estados', `<div class="sp-list">${row('', 'Todos los estados', all.length)}
        ${equipStatuses().map((st) => row(st.id, st.label, counts[st.id], st.color)).join('')}</div>`,
    '[data-status]', (item) => {
      state.status = view.dataset[stKey] = item.dataset.status;
      draw();
    });
  }

  // Panel de cristal bajo un botón (reutiliza el del selector de planos); se cierra al elegir, al tocar fuera, con Esc o con Atrás
  function dropMenu(btn, label, html, pick, onPick) {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-picker-wrap eqf-wrap';
    wrap.innerHTML = `<div class="sheet-picker eqf-menu" role="listbox" aria-label="${label}">${html}</div>`;
    const panel = wrap.firstElementChild;
    const r = btn.getBoundingClientRect();
    const w = Math.min(380, window.innerWidth - 16);
    panel.style.top = `${r.bottom + 6}px`;
    panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    panel.style.maxHeight = `${Math.max(220, Math.min(560, window.innerHeight - r.bottom - 20))}px`;
    document.body.append(wrap);
    btn.setAttribute('aria-expanded', 'true');
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      btn.setAttribute('aria-expanded', 'false');
      wrap.classList.add('closing');
      setTimeout(() => wrap.remove(), 200);
    };
    wrap.addEventListener('click', (e) => {
      const item = e.target.closest(pick);
      if (item) onPick(item);
      if (item || e.target === wrap) close();
    });
    trackOverlay(wrap, close);
    listenWhile(wrap, document, 'keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    });
    // Centrar lo elegido moviendo solo la lista: scrollIntoView desplazaba también la página y el panel quedaba lejos de su botón
    const cur = panel.querySelector('.eqf-item.current'), list = cur?.closest('.sp-list');
    if (list) {
      const a = cur.getBoundingClientRect(), b = list.getBoundingClientRect();
      list.scrollTop += a.top - b.top - (list.clientHeight - a.height) / 2;
    }
    return panel;
  }

  async function refresh() {
    try {
      const before = new Set(items.map((it) => it.id));
      const next = ofKind(await loadItems(ctx));
      if (token !== view.dataset.eqToken || !view.isConnected) return;
      items = next;
      fresh = new Set(next.map((it) => it.id).filter((k) => !before.has(k)));
      body.classList.add('eq-live');
      draw();
    } catch (err) {
      logError('Equipos: actualizar')(err);
    }
  }

  // Añadir sin plano: queda en la carpeta elegida arriba (o «Sin carpeta») hasta ubicarlo en un plano
  function addDialog() {
    newItemDialog(ctx, { scope: state.folder, cat: board ? BOARD_CAT : '', onSaved: () => refresh() });
  }
  view.querySelector('#eq-add')?.addEventListener('click', addDialog);
  view.querySelector('#eq-cats')?.addEventListener('click', () => categoriesDialog(() => {}));
  view.querySelector('#eq-states')?.addEventListener('click', () => statusesDialog((id) => items.filter((it) => hasStatus(it, id)).length, () => draw()));

  // Fotos (nº 174): un .zip con una carpeta por carpeta/subcarpeta de los planos, categoría y elemento
  view.querySelector('#eq-photos').addEventListener('click', async () => {
    const list = current().filter((it) => it.doc?.photoIds?.length);
    if (!list.length) {
      toast(state.folder ? `Ningún ${K.one} de esta carpeta tiene fotos` : `Ningún ${K.one} tiene fotos todavía`, 'warn');
      return;
    }
    const code = fileSafe(ctx.project.code || ctx.project.name || 'proyecto');
    const part = state.folder ? `-${fileSafe(folderName(state.folder))}` : '';
    const prog = progressToast(`Fotos de los ${K.many}`, 'Preparando…');
    try {
      const entries = await equipmentPhotoEntries(list);
      if (!entries.length) {
        prog.fail('No se encontraron los archivos de las fotos en este dispositivo');
        return;
      }
      const zip = await blobZip(entries, (i, n, frac) => prog.update(i < n ? `Foto ${i + 1} de ${n}` : 'Guardando…', frac));
      download(`Fotos-${K.many}-${code}${part}-${new Date().toISOString().slice(0, 10)}.zip`, zip);
      prog.done(`${plural(entries.length, 'foto', 'fotos')} de ${plural(new Set(entries.map((e) => e.equip)).size, 'elemento', 'elementos')}`, 'Fotos descargadas');
    } catch (err) {
      logError('Equipos: fotos')(err);
      prog.fail('No se pudo crear el archivo con las fotos');
    }
  });

  // Excel (nº 164): hoja «Equipos» con todos los datos y hoja «Resumen» por categoría y estado
  view.querySelector('#eq-xlsx').addEventListener('click', () => {
    try {
      // Se descarga lo que se ve: todo el proyecto o solo la carpeta elegida
      const blob = equipmentWorkbook(ctx, current(), { folder: state.folder ? folderName(state.folder) : '', kind });
      const code = fileSafe(ctx.project.code || ctx.project.name || 'proyecto');
      const part = state.folder ? `-${fileSafe(folderName(state.folder))}` : '';
      download(`${K.file}-${code}${part}-${new Date().toISOString().slice(0, 10)}.xlsx`, blob);
    } catch (err) {
      logError('Equipos: Excel')(err);
      toast('No se pudo crear el archivo de Excel', 'error');
    }
  });
}
