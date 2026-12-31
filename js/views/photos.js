// Fotos del proyecto (nº 279): todas juntas, agrupadas por carpeta y plano. Se ven en grande con el sitio al que corresponden y
// se descargan todas, las de una carpeta o plano, o las que se elijan.

import { esc, modal, toast, download, fmtDateTime, logError, listenWhile, onGone, fileSafe, progressToast, trackOverlay } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { todayISO } from '../core/db.js';
import { blobZip } from '../core/zip.js';
import { mountAnnotatedPhoto, mediaList, mediaThumb } from '../media/photoannotate.js';
import { downloadShown, downloadOriginal, chooseVersion, flattenPhoto } from '../media/photodownload.js';
import { projectPhotos, photoEntries, photoName } from '../project/projectphotos.js';
import { prettyPath, isInside, normPath, baseName, depthOf, parentOf } from '../plans/folders.js';
import { sheetLabel } from './sheetpicker.js';

const NONE = '/'; // opción «Sin carpeta» del desplegable
const MAX_ZIP = 3.8 * 1024 ** 3;
const nameOf = (g) => (g.sheet ? sheetLabel(g.sheet) : g.label);
const whereOf = (g) => (g.folder ? prettyPath(g.folder) : g.sheet ? 'Sin carpeta' : '');
/** «12 fotos y 2 vídeos» */
function countText(list) {
  const v = list.filter((p) => p.video).length, n = list.length - v;
  return [n || !v ? `${n} foto${n === 1 ? '' : 's'}` : '', v ? `${v} vídeo${v === 1 ? '' : 's'}` : ''].filter(Boolean).join(' y ');
}

export async function renderPhotos(view, ctx, params = new URLSearchParams()) {
  ctx.onTaskChanged = null;
  const token = (view.dataset.phToken = String(Math.random()));
  const groups = await projectPhotos(ctx);
  if (token !== view.dataset.phToken || !view.isConnected) return;
  const folderKey = `obraplan.photoFolder.${ctx.project.id}`;
  let folder = '';
  try {
    folder = params.has('f') ? normPath(params.get('f')) : sessionStorage.getItem(folderKey) || '';
    sessionStorage.setItem(folderKey, folder);
  } catch { /* sin almacenamiento */ }
  // Al repintar esta misma pantalla (llegan cambios de otro dispositivo) se conserva lo elegido
  const before = view.querySelector('.ph')?.phPicked;
  const all = new Map(groups.flatMap((g) => g.photos.map((p) => [p.id, { group: g, photo: p, sheetName: nameOf(g) }])));
  const picked = new Set([...(before || [])].filter((id) => all.has(id)));
  let picking = !!before && picked.size > 0;
  let bar = null;

  // Carpetas con fotos (y las que las contienen), con cuántas hay dentro
  const paths = new Map();
  let loose = 0;
  for (const g of groups) {
    if (!g.folder) loose += g.photos.length;
    for (let p = g.folder; p; p = parentOf(p)) paths.set(p, (paths.get(p) || 0) + g.photos.length);
  }
  const order = [...paths.keys()].sort((a, b) => groups.findIndex((g) => isInside(g.folder || NONE, a)) - groups.findIndex((g) => isInside(g.folder || NONE, b)) || depthOf(a) - depthOf(b));
  if (folder && folder !== NONE && !paths.has(folder)) folder = params.has('f') ? folder : '';
  const shownGroups = () => groups.filter((g) => !folder || (folder === NONE ? !g.folder : g.folder && isInside(g.folder, folder)));
  const shownList = () => shownGroups().flatMap((g) => g.photos.map((p) => all.get(p.id)));

  if (!groups.length) {
    view.innerHTML = `
      <div class="page-head"><div><h1 class="sec-title">Fotos</h1></div></div>
      <div class="empty">
        <div class="empty-icon">${icon('camera', 40)}</div>
        <h2>Aún no hay fotos</h2>
        <p class="muted">Aquí se juntan las fotos y los vídeos de los planos, las tareas, los equipos y los partes.</p>
        <div class="actions"><a class="btn btn-primary" href="#/p/${ctx.project.id}/plans">${icon('plans', 18)} Ir a Planos</a></div>
      </div>`;
    return;
  }

  const foldKey = `obraplan.photoFold.${ctx.project.id}`;
  const closedFolders = new Set();
  const closedGroups = new Set();
  try {
    const savedFold = JSON.parse(sessionStorage.getItem(foldKey) || 'null');
    for (const k of savedFold?.folders || []) closedFolders.add(k);
    for (const k of savedFold?.groups || []) closedGroups.add(k);
  } catch { /* sin almacenamiento */ }
  const saveFold = () => {
    try { sessionStorage.setItem(foldKey, JSON.stringify({ folders: [...closedFolders], groups: [...closedGroups] })); } catch { /* sin almacenamiento */ }
  };

  view.innerHTML = `
    <div class="ph">
      <div class="page-head">
        <div>
          <h1 class="sec-title">Fotos</h1>
          <p class="muted" id="ph-sub"></p>
        </div>
        <div class="actions">
          <button type="button" class="btn" id="ph-pick" aria-pressed="false">${icon('check', 18)} <span>Seleccionar</span></button>
          <button type="button" class="btn btn-primary" id="ph-all">${icon('download', 18)} <span></span></button>
        </div>
      </div>
      <div class="ph-tools">
        ${paths.size ? `<label class="field ph-filter"><span>Carpeta</span><select id="ph-folder">
          <option value="">Todo el proyecto (${all.size})</option>
          ${order.map((p) => `<option value="${esc(p)}">${'\u00a0\u00a0\u00a0'.repeat(depthOf(p) - 1)}${depthOf(p) > 1 ? '└ ' : ''}${esc(baseName(p))} (${paths.get(p)})</option>`).join('')}
          ${loose ? `<option value="${NONE}">Sin carpeta (${loose})</option>` : ''}
        </select></label>` : ''}
        <button type="button" class="btn btn-sm ph-fold-all" id="ph-fold-all">${icon('chevronDown', 16)} <span>Plegar todo</span></button>
      </div>
      <div class="ph-list"></div>
    </div>`;
  const root = view.querySelector('.ph');
  const listEl = root.querySelector('.ph-list');
  root.phPicked = picked;

  // Las miniaturas se piden al acercarse a la pantalla: puede haber cientos de fotos
  const seer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seer.unobserve(e.target);
      const box = e.target;
      mediaList([box.dataset.ph]).then(([m]) => {
        if (m.url && box.isConnected) box.querySelector('.ph-img').innerHTML = mediaThumb(m);
      }).catch(logError('Fotos: miniatura'));
    }
  }, { rootMargin: '500px 0px' });
  onGone(root, () => seer.disconnect());

  const mark = () => {
    root.classList.toggle('picking', picking);
    listEl.querySelectorAll('[data-ph]').forEach((b) => {
      const on = picked.has(b.dataset.ph);
      b.classList.toggle('on', on);
      if (picking) b.setAttribute('aria-pressed', String(on));
      else b.removeAttribute('aria-pressed');
    });
    listEl.querySelectorAll('[data-pick-group]').forEach((b) => {
      const g = groups[Number(b.dataset.pickGroup)];
      b.textContent = g.photos.every((p) => picked.has(p.id)) ? 'Desmarcar' : 'Marcar todas';
    });
    const btn = root.querySelector('#ph-pick');
    btn.setAttribute('aria-pressed', String(picking));
    btn.querySelector('span').textContent = picking ? 'Cancelar' : 'Seleccionar';
    if (bar) {
      const list = [...picked].map((id) => all.get(id).photo);
      bar.querySelector('b').textContent = list.length ? countText(list) : 'Toca las fotos que quieras';
      bar.querySelector('#ph-dl').disabled = !list.length;
    }
  };
  const setPicking = (on) => {
    if (on === picking && !!bar === on) return mark();
    picking = on;
    if (on) {
      bar = document.createElement('div');
      bar.className = 'ph-bar';
      bar.innerHTML = `<b aria-live="polite"></b><button type="button" class="btn btn-primary" id="ph-dl">${icon('download', 18)} Descargar</button>`;
      root.appendChild(bar);
      bar.querySelector('#ph-dl').addEventListener('click', () => save([...all.values()].filter((x) => picked.has(x.photo.id)), 'seleccion').then((ok) => ok && setPicking(false)));
      trackOverlay(bar, () => setPicking(false)); // Atrás sale de la selección
    } else {
      picked.clear();
      bar?.remove();
      bar = null;
    }
    mark();
  };
  const toggle = (id) => {
    if (!picked.delete(id)) picked.add(id);
    mark();
  };

  const syncFoldAllBtn = () => {
    const btn = root.querySelector('#ph-fold-all');
    if (!btn) return;
    const shown = shownGroups();
    const visibleFolders = [...new Set(shown.map(whereOf).filter(Boolean))];
    const anyOpen = shown.some((g) => {
      const w = whereOf(g);
      return (!w || !closedFolders.has(w)) && !closedGroups.has(g.id);
    });
    btn.disabled = !shown.length;
    btn.classList.toggle('collapsed', !anyOpen && (visibleFolders.length > 0 || shown.length > 0));
    btn.querySelector('span').textContent = anyOpen ? 'Plegar todo' : 'Desplegar todo';
  };

  const draw = () => {
    const shown = shownGroups();
    const list = shown.flatMap((g) => g.photos);
    root.querySelector('#ph-sub').textContent = `${countText(list)}${folder ? ` en ${folder === NONE ? 'ninguna carpeta' : prettyPath(folder)}` : ' en todo el proyecto'}`;
    const allBtn = root.querySelector('#ph-all');
    allBtn.querySelector('span').textContent = folder ? 'Descargar carpeta' : 'Descargar todas';
    allBtn.disabled = !list.length;
    const sel = root.querySelector('#ph-folder');
    if (sel) sel.value = folder;
    // Agrupamos por carpeta/subcarpeta para poder plegar una carpeta entera o cada plano por separado
    const buckets = [];
    for (const g of shown) {
      const where = whereOf(g);
      const cur = buckets.at(-1);
      if (cur && cur.where === where) cur.items.push(g);
      else buckets.push({ where, items: [g] });
    }
    const renderGroup = (g) => {
      const k = groups.indexOf(g);
      const closed = closedGroups.has(g.id);
      return `
        <section class="card ph-group${closed ? ' collapsed' : ''}" data-group="${k}">
          <header class="ph-head">
            <button type="button" class="icon-btn ph-group-fold" data-fold-group="${k}" aria-expanded="${!closed}" title="${closed ? 'Mostrar fotos' : 'Ocultar fotos'}" aria-label="${closed ? 'Mostrar' : 'Ocultar'} las fotos de ${esc(nameOf(g))}">${icon('chevronDown', 18)}</button>
            <span class="ph-name">
              ${g.sheet ? `<a href="#/p/${ctx.project.id}/plans/${esc(g.sheet.id)}" title="Abrir el plano">${esc(nameOf(g))}</a>` : `<strong>${esc(nameOf(g))}</strong>`}
              <small class="muted">${countText(g.photos)}</small>
            </span>
            <button type="button" class="btn btn-sm ph-group-pick" data-pick-group="${k}"></button>
            <button type="button" class="icon-btn ph-group-dl" data-dl-group="${k}" title="Descargar estas fotos" aria-label="Descargar las fotos de ${esc(nameOf(g))}">${icon('download', 20)}</button>
          </header>
          <div class="ph-grid">${g.photos.map((p) => `
            <div class="ph-cell"><button type="button" class="ph-item" data-ph="${esc(p.id)}" title="${esc(p.title)}" aria-label="${p.video ? 'Vídeo' : 'Foto'}: ${esc(p.title)}">
              <span class="ph-img"></span><span class="ph-src" aria-hidden="true">${icon(p.source, 14)}</span><span class="ph-check" aria-hidden="true">${icon('check', 16)}</span>
            </button><button type="button" class="ph-get" data-get="${esc(p.id)}" title="Descargar" aria-label="Descargar ${p.video ? 'el vídeo' : 'la foto'}: ${esc(p.title)}"><span>${icon('download', 16)}</span></button></div>`).join('')}</div>
        </section>`;
    };
    listEl.innerHTML = buckets.map((b) => {
      const cards = b.items.map(renderGroup).join('');
      if (!b.where) return cards;
      const closed = closedFolders.has(b.where);
      const photos = b.items.flatMap((g) => g.photos);
      return `
        <div class="ph-folder${closed ? ' collapsed' : ''}" data-folder-box="${esc(b.where)}">
          <h2 class="folder-title ph-folder-head" role="button" tabindex="0" data-fold-folder="${esc(b.where)}" aria-expanded="${!closed}">
            <i class="ph-chev" aria-hidden="true">${icon('chevronDown', 16)}</i>
            ${icon('folder', 16)}
            <span>${esc(b.where)}</span>
            <small class="muted ph-folder-count">${countText(photos)}</small>
          </h2>
          <div class="ph-folder-body">${cards}</div>
        </div>`;
    }).join('') || '<p class="muted ph-none">No hay fotos en esta carpeta.</p>';
    listEl.querySelectorAll('[data-ph]').forEach((b) => seer.observe(b));
    syncFoldAllBtn();
    mark();
  };

  const toggleFolderFold = (where) => {
    if (!closedFolders.delete(where)) closedFolders.add(where);
    saveFold();
    const box = listEl.querySelector(`[data-folder-box="${CSS.escape(where)}"]`);
    const closed = closedFolders.has(where);
    if (box) {
      box.classList.toggle('collapsed', closed);
      box.querySelector('[data-fold-folder]')?.setAttribute('aria-expanded', String(!closed));
    }
    syncFoldAllBtn();
  };

  /** `k`: su lugar en `groups`; el `id` lleva separadores que no se conservan al escribirlo en la página. */
  const toggleGroupFold = (k) => {
    const g = groups[k], gid = g.id;
    if (!closedGroups.delete(gid)) closedGroups.add(gid);
    saveFold();
    const sec = listEl.querySelector(`[data-group="${k}"]`);
    const closed = closedGroups.has(gid);
    if (sec) {
      sec.classList.toggle('collapsed', closed);
      const btn = sec.querySelector('[data-fold-group]');
      if (btn) {
        btn.setAttribute('aria-expanded', String(!closed));
        btn.title = closed ? 'Mostrar fotos' : 'Ocultar fotos';
        btn.setAttribute('aria-label', `${closed ? 'Mostrar' : 'Ocultar'} las fotos de ${nameOf(g)}`);
      }
    }
    syncFoldAllBtn();
  };

  // Mantener pulsada una foto empieza la selección con ella
  let hold = 0, held = false;
  listEl.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-ph]');
    clearTimeout(hold);
    held = false;
    if (!b || picking || !e.isPrimary || e.button) return;
    hold = setTimeout(() => {
      held = true;
      picked.add(b.dataset.ph);
      setPicking(true);
      navigator.vibrate?.(12);
    }, 450);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) listEl.addEventListener(type, () => clearTimeout(hold));
  listEl.addEventListener('contextmenu', (e) => e.target.closest('[data-ph]') && matchMedia('(pointer: coarse)').matches && e.preventDefault());
  listenWhile(root, document, 'scroll', () => clearTimeout(hold), { capture: true, passive: true });
  listEl.addEventListener('keydown', (e) => {
    const fh = (e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-fold-folder]');
    if (!fh) return;
    e.preventDefault();
    toggleFolderFold(fh.dataset.foldFolder);
  });
  listEl.addEventListener('click', (e) => {
    if (held) {
      held = false;
      return;
    }
    const fh = e.target.closest('[data-fold-folder]');
    if (fh) return toggleFolderFold(fh.dataset.foldFolder);
    const gf = e.target.closest('[data-fold-group]');
    if (gf) return toggleGroupFold(Number(gf.dataset.foldGroup));
    const b = e.target.closest('[data-ph]');
    if (b) return picking ? toggle(b.dataset.ph) : openPhoto(ctx, shownList(), b.dataset.ph);
    const get = e.target.closest('[data-get]');
    if (get) {
      const p = all.get(get.dataset.get).photo;
      const base = fileSafe(photoName(p)) || 'foto';
      return p.marked && !p.video ? chooseVersion(p.id, base, () => flattenPhoto(ctx, p.id)) : downloadOriginal(p.id, base);
    }
    const pick = e.target.closest('[data-pick-group]');
    if (pick) {
      const ids = groups[Number(pick.dataset.pickGroup)].photos.map((p) => p.id);
      const every = ids.every((id) => picked.has(id));
      for (const id of ids) every ? picked.delete(id) : picked.add(id);
      return mark();
    }
    const dl = e.target.closest('[data-dl-group]');
    if (dl) {
      const g = groups[Number(dl.dataset.dlGroup)];
      return save(g.photos.map((p) => all.get(p.id)), fileSafe(nameOf(g)).slice(0, 50));
    }
    // Tocar la cabecera del plano (fuera del enlace al plano y botones) también pliega/despliega sus fotos
    const head = e.target.closest('.ph-head');
    if (head && !e.target.closest('a, button')) {
      const sec = head.closest('[data-group]');
      if (sec) toggleGroupFold(Number(sec.dataset.group));
    }
  });
  root.querySelector('#ph-fold-all').addEventListener('click', () => {
    const shown = shownGroups();
    const anyOpen = shown.some((g) => {
      const w = whereOf(g);
      return (!w || !closedFolders.has(w)) && !closedGroups.has(g.id);
    });
    for (const g of shown) {
      const w = whereOf(g);
      if (anyOpen) {
        if (w) closedFolders.add(w);
        closedGroups.add(g.id);
      } else {
        if (w) closedFolders.delete(w);
        closedGroups.delete(g.id);
      }
    }
    saveFold();
    draw();
  });
  root.querySelector('#ph-pick').addEventListener('click', () => setPicking(!picking));
  root.querySelector('#ph-all').addEventListener('click', () => save(shownList(), !folder ? '' : folder === NONE ? 'sin-carpeta' : fileSafe(folder).slice(0, 50)));
  root.querySelector('#ph-folder')?.addEventListener('change', (e) => {
    folder = e.target.value;
    try { sessionStorage.setItem(folderKey, folder); } catch { /* sin almacenamiento */ }
    // Lo elegido en otra carpeta se conserva: se pueden juntar fotos de varias
    draw();
  });

  /** Una sola foto se descarga tal cual; varias, en un .zip con una carpeta por carpeta y plano. */
  let saving = false;
  async function save(list, part) {
    if (saving || !list.length) return false;
    if (list.reduce((a, x) => a + x.photo.size, 0) > MAX_ZIP) {
      toast('Son más de 4 GB para un solo archivo. Descárgalas por carpetas.', 'warn', { important: true });
      return false;
    }
    saving = true;
    const prog = progressToast('Descargar fotos', 'Preparando…');
    try {
      const { entries, missing } = await photoEntries(ctx, list, (i, n) => prog.update(`Preparando ${i + 1} de ${n}`, (i / n) * 0.5));
      if (!entries.length) {
        prog.fail('Los archivos no están en este dispositivo');
        return false;
      }
      if (entries.length === 1) {
        const file = entries[0].name.split('/').at(-1);
        const dot = file.lastIndexOf('.');
        download(`${fileSafe(file.slice(0, dot))}${file.slice(dot)}`, entries[0].blob);
      } else {
        const zip = await blobZip(entries, (i, n, frac) => prog.update(i < n ? `Guardando ${i + 1} de ${n}` : 'Guardando…', 0.5 + frac / 2));
        const code = fileSafe(ctx.project.code || ctx.project.name || 'proyecto');
        download(`Fotos-${code}${part ? `-${part}` : ''}-${todayISO()}.zip`, zip);
      }
      prog.done(`${countText(list)}${missing ? ` · ${missing} no están en este dispositivo` : ''}`, 'Descargado');
      return true;
    } catch (err) {
      logError('Fotos: descargar')(err);
      prog.fail('No se pudieron preparar las fotos. Prueba con menos a la vez.');
      return false;
    } finally {
      saving = false;
    }
  }

  draw();
  if (picking) setPicking(true);
  // Al volver del plano o de la ficha a la que se fue desde una foto, se abre esa foto otra vez
  const see = params.get('see');
  if (see || params.has('f')) history.replaceState(history.state, '', `#/p/${ctx.project.id}/photos`);
  if (see && all.has(see)) {
    const target = all.get(see).group;
    const w = whereOf(target);
    let redraw = false;
    if (!shownList().some((x) => x.photo.id === see)) {
      folder = '';
      redraw = true;
    }
    if (w && closedFolders.delete(w)) redraw = true;
    if (closedGroups.delete(target.id)) redraw = true;
    if (redraw) {
      saveFold();
      draw();
    }
    listEl.querySelector(`[data-ph="${CSS.escape(see)}"]`)?.scrollIntoView({ block: 'center' });
    openPhoto(ctx, shownList(), see);
  }
}

/** Una foto en grande con la carpeta y el plano a los que corresponde; se pasa de una a otra deslizando, con ‹ › o con ← →. */
function openPhoto(ctx, list, id) {
  let i = Math.max(0, list.findIndex((x) => x.photo.id === id));
  let current = null, seq = 0;
  const { el } = modal({ title: 'Foto', full: true, body: '<div class="pv ph-view"></div>', onClose: () => current?.destroy?.() });
  const root = el.querySelector('.ph-view');
  const go = (d) => {
    if (!list[i + d]) return;
    i += d;
    show();
  };
  const show = async () => {
    const my = ++seq;
    const { group: g, photo: p } = list[i];
    current?.destroy?.();
    current = null;
    el.querySelector('.modal-head h2').textContent = `${p.video ? 'Vídeo' : 'Foto'} ${i + 1} de ${list.length}`;
    const row = (ico, label, text) => (text ? `<p class="ph-where">${icon(ico, 18)}<span><small class="muted">${label}</small>${esc(text)}</span></p>` : '');
    root.innerHTML = `
      <div class="pv-stage">
        <div class="pv-photo"></div>
        ${list.length > 1 ? `<button type="button" class="pv-nav prev" aria-label="Foto anterior" ${i ? '' : 'disabled'}>‹</button>
        <button type="button" class="pv-nav next" aria-label="Foto siguiente" ${i < list.length - 1 ? '' : 'disabled'}>›</button>` : ''}
      </div>
      <div class="pv-info">
        <div class="ph-facts">
          ${row('folder', 'Carpeta', whereOf(g))}
          ${row('plans', g.sheet ? 'Plano' : 'Sección', nameOf(g))}
          ${row(p.source, [p.at ? fmtDateTime(p.at) : '', p.by].filter(Boolean).map(esc).join(' · ') || 'Origen', p.title)}
        </div>
        <div class="pv-actions">
          <button type="button" class="btn" data-ph-dl>${icon('download', 18)} Descargar</button>
          <a class="btn btn-primary" data-ph-go href="${esc(p.href)}">${icon(p.go === 'Ver en el plano' ? 'pin' : p.source, 18)} ${esc(p.go)}</a>
        </div>
      </div>`;
    const box = root.querySelector('.pv-photo');
    root.querySelector('.prev')?.addEventListener('click', () => go(-1));
    root.querySelector('.next')?.addEventListener('click', () => go(1));
    root.querySelector('[data-ph-dl]').addEventListener('click', () => downloadShown(box, p.id, fileSafe(photoName(p)) || 'foto'));
    // Atrás (o la ← del plano) vuelve a esta foto
    root.querySelector('[data-ph-go]').addEventListener('click', (e) => {
      e.preventDefault();
      const back = `#/p/${ctx.project.id}/photos?see=${encodeURIComponent(p.id)}`;
      history.replaceState(null, '', back);
      location.hash = p.href.includes('/plans/') ? `${p.href}&back=${encodeURIComponent(back)}`.replace('?&', '?') : p.href;
    });
    if (p.video) {
      // Los vídeos no tienen gestos de zoom: el deslizamiento se mira aquí
      let start = null;
      const stage = root.querySelector('.pv-stage');
      stage.addEventListener('pointerdown', (e) => { start = e.isPrimary && !e.target.closest('.pv-nav') ? { x: e.clientX, y: e.clientY } : null; });
      stage.addEventListener('pointerup', (e) => {
        if (!start) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        start = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) go(dx < 0 ? 1 : -1);
      });
    }
    const v = await mountAnnotatedPhoto(box, ctx, p.id, { zoomable: true, onSwipe: go }).catch(logError('Fotos: ver foto'));
    if (my !== seq || !root.isConnected) return v?.destroy?.();
    current = v;
  };
  listenWhile(root, document, 'keydown', (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || document.querySelector('#modal-root > .modal-backdrop:last-of-type') !== el) return;
    e.preventDefault();
    go(e.key === 'ArrowRight' ? 1 : -1);
  });
  show();
}
