// Listas de todos los proyectos a las que lleva el menú del inicio en PC (nº 282): tareas (`#/tareas/<filtro>`) y fotos (`#/fotos`).

import { statusOf, isOverdue } from '../core/db.js';
import { esc, onGone, fmtDateTime, logError } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { mediaList, mediaThumb } from '../media/photoannotate.js';
import { projectPhotos } from '../project/projectphotos.js';
import { homeData, taskGroups, taskHref, dueText, fillHomeSide } from './homeside.js';

const MAX_TASKS = 300;
const MAX_PHOTOS = 120;

export async function renderHomeTasks(view, filter) {
  const data = await homeData();
  if (!view.isConnected) return;
  const groups = taskGroups(data);
  const cur = groups.find((g) => g.id === filter) || groups.find((g) => g.id === 'abiertas');
  fillHomeSide(data, cur.id);
  const names = new Map(data.projects.map((p) => [p.id, p.name]));
  const sheets = new Map(data.sheets.map((s) => [s.id, s.name]));
  view.innerHTML = `
    <div class="page-head"><div><h1>${cur.label}</h1><p class="muted">${cur.list.length} en todos tus proyectos</p></div></div>
    <nav class="home-filters" aria-label="Filtro de tareas">${groups.map((g) => `<a class="chip ${g === cur ? 'active' : ''}" href="#/tareas/${g.id}" ${g === cur ? 'aria-current="page"' : ''}>${g.label} (${g.list.length})</a>`).join('')}</nav>
    ${cur.list.length ? `<div class="card home-list">
      ${cur.list.slice(0, MAX_TASKS).map((t) => `
        <a class="home-row" href="${taskHref(t)}">
          <span class="home-dot" style="background:${statusOf(t.status).color}" title="${esc(statusOf(t.status).label)}"></span>
          <strong><span class="muted">#${esc(t.number)}</span> ${esc(t.title)}</strong>
          <span class="muted">${esc(names.get(t.projectId))}</span>
          <span class="muted">${esc(sheets.get(t.sheetId) || '')}</span>
          <span class="${isOverdue(t) ? 'text-danger' : 'muted'}">${esc(dueText(t))}</span>
        </a>`).join('')}
    </div>${cur.list.length > MAX_TASKS ? `<p class="muted small">Se ven las ${MAX_TASKS} más urgentes. Abre un proyecto para ver las demás.</p>` : ''}`
    : `<div class="empty"><div class="empty-icon">${icon('check', 40)}</div><h2>Nada por aquí</h2><p class="muted">No hay tareas en esta lista.</p></div>`}`;
}

/** Las últimas fotos de todos los proyectos. Al tocar una se abre en grande en las fotos de su proyecto. `load`: datos de un proyecto. */
export async function renderHomePhotos(view, load) {
  const data = await homeData();
  if (!view.isConnected) return;
  fillHomeSide(data, 'fotos');
  view.innerHTML = '<div class="page-head"><div><h1>Fotos recientes</h1><p class="muted" role="status">Buscando fotos…</p></div></div>';
  let photos = [];
  for (const p of data.projects) {
    const ctx = await load(p.id);
    if (!view.isConnected) return;
    if (ctx) for (const g of await projectPhotos(ctx)) photos.push(...g.photos.map((x) => ({ ...x, project: p })));
  }
  if (!view.isConnected) return;
  const total = photos.length;
  photos = photos.sort((a, b) => b.at - a.at).slice(0, MAX_PHOTOS);
  view.querySelector('.page-head .muted').textContent = !total ? 'En todos tus proyectos' : total > photos.length ? `Las ${photos.length} últimas de ${total}. Las demás están en las fotos de cada proyecto.` : `${total} en todos tus proyectos`;
  view.insertAdjacentHTML('beforeend', photos.length ? `<div class="home-photos">${photos.map((p) => `
      <a class="home-photo" href="#/p/${p.project.id}/photos?see=${encodeURIComponent(p.id)}" title="${esc(p.title)}">
        <span class="ph-item" data-ph="${esc(p.id)}"><span class="ph-img"></span></span>
        <strong>${esc(p.title)}</strong><small class="muted">${esc(p.project.name)}</small><small class="muted">${esc(fmtDateTime(p.at))}</small>
      </a>`).join('')}</div>`
    : `<div class="empty"><div class="empty-icon">${icon('camera', 40)}</div><h2>Aún no hay fotos</h2><p class="muted">Aquí salen las últimas fotos de los planos, las tareas, los equipos y los partes.</p></div>`);
  const seer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seer.unobserve(e.target);
      mediaList([e.target.dataset.ph]).then(([m]) => m.url && e.target.isConnected && (e.target.firstElementChild.innerHTML = mediaThumb(m))).catch(logError('Fotos recientes: miniatura'));
    }
  }, { rootMargin: '400px 0px' });
  const grid = view.querySelector('.home-photos');
  if (!grid) return;
  grid.querySelectorAll('[data-ph]').forEach((b) => seer.observe(b));
  onGone(grid, () => seer.disconnect());
}
