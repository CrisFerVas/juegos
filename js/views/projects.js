import { createProject, importProject, statusOf, isOverdue, fileUrl } from '../core/db.js';
import { icon } from '../core/icons.js';
import { esc, onGone, modal, toast, progressToast, pickFiles, fmtDateTime, userName } from '../core/ui.js';
import { session, roleOf, ROLE_LABELS } from '../core/sync.js';
import { lastBackupAt } from './diagnostics.js';
import { logError } from '../core/errors.js';
import { addSelfToNewProjects } from '../core/profile.js';
import { homeData, fillHomeSide, homeStats, homeAttend } from './homeside.js';
import { isInstalled, canOfferInstall, onInstallChange, triggerInstall } from '../core/install.js';

const BACKUP_WARN_DAYS = 7;
const NAG_KEY = 'obraplan.backupNagUntil';

/** Aviso en la pantalla de inicio si los datos (solo en este dispositivo) llevan días sin copia. */
function backupWarning(hasProjects) {
  if (session.mode === 'server' || !hasProjects) return '';
  let until = 0;
  try {
    until = Number(localStorage.getItem(NAG_KEY)) || 0;
  } catch {
    /* sin localStorage */
  }
  if (Date.now() < until) return '';
  const last = lastBackupAt();
  const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
  if (days !== null && days < BACKUP_WARN_DAYS) return '';
  return `
    <div class="card backup-warning" id="backup-warning" role="alert">
      <strong>${days === null ? 'Aún no tienes ninguna copia de seguridad' : `Tu última copia de seguridad es de hace ${days} días`}</strong>
      <p class="small">Tus proyectos, planos y fotos solo están guardados en este dispositivo. Si se pierde o se borran los datos del navegador, no se pueden recuperar.</p>
      <div class="actions">
        <button type="button" class="btn btn-primary btn-sm" id="backup-now">Hacer copia ahora</button>
        <a class="btn btn-sm" href="#/config/copia">Opciones</a>
        <button type="button" class="link small" id="backup-later">Recordar en 3 días</button>
      </div>
    </div>`;
}

const WELCOME_KEY = 'obraplan.welcomed';

/** Bienvenida la primera vez que se abre la app sin proyectos (nº 110). En pruebas automáticas solo si se pide. */
function shouldWelcome() {
  try {
    if (localStorage.getItem(WELCOME_KEY)) return false;
    return !navigator.webdriver || localStorage.getItem('obraplan.welcomeAuto') === '1';
  } catch {
    return false;
  }
}

function welcome(view, openNew) {
  try {
    localStorage.setItem(WELCOME_KEY, String(Date.now()));
  } catch {
    /* sin almacenamiento */
  }
  const { el, close } = modal({
    title: 'Bienvenido a PlanMark',
    sheet: true,
    body: `
      <div class="welcome">
        <img class="welcome-logo" src="icons/icon-192.png" alt="" />
        <h3>Tu obra, en tu bolsillo</h3>
        <p class="muted">Crea un proyecto por obra: dentro tendrás planos, tareas, fotos, partes, panel de avance y modelos 3D.</p>
        <ul class="welcome-points">
          <li><span>${icon('plans', 20)}</span><span><strong>Planos nítidos</strong> con tareas, anotaciones y mediciones encima.</span></li>
          <li><span>${icon('camera', 20)}</span><span><strong>Funciona sin conexión</strong>: en la obra no necesitas internet.</span></li>
          <li><span>${icon('upload', 20)}</span><span><strong>Tus datos se guardan en este dispositivo.</strong> Haz una copia de seguridad de vez en cuando (⚙ › Copia de seguridad).</span></li>
        </ul>
        <div class="welcome-actions">
          <button type="button" class="btn btn-primary" data-w="demo">Ver un proyecto de ejemplo</button>
          <button type="button" class="btn" data-w="new">Crear mi primer proyecto</button>
          <a class="link small" href="#/config/copia" data-w="restore">Tengo una copia de seguridad</a>
        </div>
      </div>`,
  });
  el.querySelector('[data-w=demo]').addEventListener('click', () => {
    close();
    view.querySelector('#demo')?.click();
  });
  el.querySelector('[data-w=new]').addEventListener('click', () => {
    close();
    setTimeout(openNew, 110);
  });
  el.querySelector('[data-w=restore]').addEventListener('click', close);
}

const DAY = 86400000;

const isoDay = (offset = 0) => {
  const d = new Date(Date.now() + offset * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** «hace 3 días», «ayer», «hoy a las 10:40». */
function ago(ts) {
  if (!ts) return '';
  const days = Math.floor((new Date(isoDay()).getTime() - new Date(new Date(ts).toDateString()).getTime()) / DAY);
  const time = new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (days <= 0) return `hoy a las ${time}`;
  if (days === 1) return `ayer a las ${time}`;
  if (days < 7) return `hace ${days} días`;
  return fmtDateTime(ts);
}

function greeting() {
  const h = new Date().getHours();
  const hello = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
  const name = session.mode === 'server' ? session.user?.name : userName();
  const first = name && name !== 'Yo' ? name.trim().split(/\s+/)[0] : '';
  return `${hello}${first ? `, ${esc(first)}` : ''}`;
}

export async function renderProjects(view) {
  const data = await homeData();
  const { projects, tasks, sheets } = data;
  fillHomeSide(data, 'home');
  // En el teléfono, solo los proyectos (nº 83); en PC, además, las cifras y «Para atender» (nº 282)

  const stats = (pid) => {
    const t = tasks.filter((x) => x.projectId === pid);
    const o = t.filter((x) => statusOf(x.status).open);
    const sh = sheets.filter((x) => x.projectId === pid);
    const cover = sh.sort((a, b) => (a.folder || '').localeCompare(b.folder || '') || a.name.localeCompare(b.name, 'es', { numeric: true }))[0];
    return { total: t.length, open: o.length, overdue: o.filter(isOverdue).length, plans: sh.length, cover, done: t.length - o.length };
  };
  const date = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

  view.innerHTML = `
    <section class="home-hero">
      <div class="home-hello">
        <h1>${greeting()}</h1>
        <p>${esc(date.charAt(0).toUpperCase() + date.slice(1))}</p>
      </div>
      ${!canOfferInstall() ? '' : `<button type="button" class="btn btn-primary btn-sm home-install" id="install-app">${icon('download', 16)} Instalar app</button>`}
    </section>
    ${session.mode === 'server' ? '<div id="my-invites"></div>' : ''}
    ${projects.length === 0 ? `
      <div class="empty">
        <div class="empty-icon">${icon('folder', 40)}</div>
        <h2>Aún no tienes proyectos</h2>
        <p class="muted">Crea tu primer proyecto o carga uno de ejemplo para explorar la aplicación.</p>
        <div class="actions center">
          <button class="btn" id="demo">Cargar proyecto de ejemplo</button>
          <a class="btn home-tut" href="#/config/tutoriales">${icon('play', 18)} Tutoriales</a>
          <button class="btn btn-primary" id="new2">+ Nuevo proyecto</button>
        </div>
        <p class="small"><button class="link" id="import">Importar una copia de seguridad</button></p>
      </div>` : `
      <div class="home-cols"><div class="home-col">
      ${homeStats(data)}
      <div class="home-sec-head home-projects-head" id="projects">
        <h2>Proyectos</h2>
        <div class="home-tools">
          ${projects.length > 3 ? `<label class="home-search">${icon('search', 16)}<input type="search" id="project-search" placeholder="Buscar" aria-label="Buscar proyectos" /></label>` : ''}
          <button class="icon-btn home-tool" id="import" title="Importar un proyecto o una copia (.zip, .pdf o .json)" aria-label="Importar un proyecto o una copia">${icon('download', 18)}</button>
          <button class="btn btn-primary btn-sm hide-sm" id="new">+ Nuevo proyecto</button>
        </div>
      </div>
      <div class="grid cards project-grid">
        ${projects.map((p, i) => {
          const s = stats(p.id);
          const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
          return `
          <a class="card project-card" href="#/p/${p.id}/plans" data-name="${esc(`${p.name} ${p.code || ''} ${p.address || ''} ${p.client || ''}`.toLowerCase())}" style="--i:${i}">
            <div class="project-cover">
              ${s.cover ? `<img data-thumb="${esc(s.cover.thumbId || s.cover.fileId || '')}" alt="" loading="lazy" />` : '<span class="project-cover-pattern"></span>'}
              <span class="project-badge">${esc((p.code || p.name).slice(0, 3).toUpperCase())}</span>
              ${s.overdue ? `<span class="project-late">${s.overdue} vencida${s.overdue === 1 ? '' : 's'}</span>` : ''}
            </div>
            <div class="project-body">
              <h3>${esc(p.name)}</h3>
              <p class="muted small project-address">${icon('pin', 14)} ${esc(p.address || 'Sin dirección')}</p>
              <div class="project-progress" title="Avance de tareas: ${pct} % cerradas">
                <span style="width:${pct}%"></span>
              </div>
              <div class="project-card-stats">
                <span><strong>${s.open}</strong> abiertas</span>
                <span><strong>${s.plans}</strong> ${s.plans === 1 ? 'plano' : 'planos'}</span>
                <span class="project-pct"><strong>${pct} %</strong> tareas cerradas</span>
              </div>
              <div class="project-foot">
                <p class="muted small project-updated">Actualizado ${esc(ago(p.updatedAt))}${session.mode === 'server' ? ` · <span class="pill">${esc(ROLE_LABELS[roleOf(p.id)].split(' ')[0])}</span>` : ''}</p>
                <button type="button" class="icon-btn project-more" data-pmenu="${esc(p.id)}" title="Opciones del proyecto" aria-label="Opciones de ${esc(p.name)}">${icon('more')}</button>
              </div>
            </div>
          </a>`;
        }).join('')}
      </div>
      <div class="home-more">
        ${projects.some((p) => p.sample === 'torre3d') ? '' : '<button type="button" class="btn btn-sm" id="demo">Cargar proyecto de ejemplo</button>'}
        <a class="btn btn-sm home-tut" href="#/config/tutoriales">${icon('play', 18)} Tutoriales</a>
      </div>
      ${backupWarning(projects.length > 0)}
      </div>${homeAttend(data)}</div>
      <button class="fab mobile-only" id="new-fab" aria-label="Nuevo proyecto">${icon('plus', 28)}</button>`}
  `;

  const invites = view.querySelector('#my-invites');
  if (invites) import('../project/invites.js').then((m) => m.mountMyInvites(invites)).catch(logError('Invitaciones'));

  // Portadas: miniatura del primer plano de cada proyecto
  view.querySelectorAll('img[data-thumb]').forEach(async (img) => {
    const url = await fileUrl(img.dataset.thumb).catch(() => '');
    if (url) img.src = url;
    else img.replaceWith(Object.assign(document.createElement('span'), { className: 'project-cover-pattern' }));
  });
  const installBtn = view.querySelector('#install-app');
  if (installBtn) {
    installBtn.addEventListener('click', () => triggerInstall());
    onGone(installBtn, onInstallChange(() => isInstalled() && installBtn.remove()));
  }
  view.querySelector('#project-search')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    view.querySelectorAll('.project-card').forEach((c) => (c.hidden = !!q && !c.dataset.name.includes(q)));
  });

  view.querySelector('#backup-now')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const { doDeviceBackup } = await import('../backup/backupui.js');
    if (await doDeviceBackup()) view.querySelector('#backup-warning')?.remove();
    else btn.disabled = false;
  });
  view.querySelector('#backup-later')?.addEventListener('click', () => {
    try {
      localStorage.setItem(NAG_KEY, String(Date.now() + 3 * 86400000));
    } catch {
      /* sin localStorage */
    }
    view.querySelector('#backup-warning')?.remove();
  });

  const openNew = () => projectForm();
  view.querySelector('#new')?.addEventListener('click', openNew);
  view.querySelector('#new2')?.addEventListener('click', openNew);
  view.querySelector('#new-fab')?.addEventListener('click', openNew);
  view.querySelector('#demo')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const pt = progressToast('Proyecto de ejemplo', 'Generando el edificio');
    try {
      const { createDemoProject } = await import('../project/modeldemo.js');
      const p = await createDemoProject((msg, f) => pt.update(msg, f));
      pt.done('Proyecto creado');
      if (btn.isConnected) location.hash = `#/p/${p.id}/plans`;
    } catch (err) {
      logError('Proyecto de ejemplo')(err);
      pt.fail(err.message || 'No se pudo crear');
      btn.disabled = false;
    }
  });
  if (!projects.length && shouldWelcome()) welcome(view, openNew);
  // ⋮ de cada proyecto (nº 116): ajustes, copia del proyecto y eliminar (sin abrir el proyecto)
  view.querySelectorAll('[data-pmenu]').forEach((b) =>
    b.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const p = projects.find((x) => x.id === b.dataset.pmenu);
      const { projectMenu } = await import('../project/projectactions.js');
      projectMenu(p, { onDeleted: () => renderProjects(view) });
    })
  );
  view.querySelector('#import')?.addEventListener('click', () => importFiles(() => renderProjects(view)));
}

/** Elegir un proyecto o una copia y restaurarla. `done` vuelve a pintar el inicio. */
export async function importFiles(done) {
  // Sin filtro por tipo (nº 238): Android pone en gris los archivos cuyo tipo no reconoce, y la copia para compartir es un PDF (o varios)
  const files = await pickFiles({ multiple: true });
  if (!files.length) return;
  const [file] = files;
  // Copia de la app (.zip, PDF o sus partes): se restaura igual que en ⚙ › Copia de seguridad. Se mira el contenido, no el nombre
  if ((await file.slice(0, 1).text().catch(() => '')) !== '{') {
    const pt = progressToast('Restaurando la copia', files.length === 1 ? file.name : `${files.length} archivos`);
    try {
      const { restoreFromZips } = await import('../backup/devicebackup.js');
      const r = await restoreFromZips(files, (m, f) => pt.update(m, f));
      pt.done(`${r.projects} proyecto${r.projects === 1 ? '' : 's'} y ${r.files} archivos`, 'Copia restaurada');
      done();
    } catch (err) {
      if (!err.expected) logError('Importar copia')(err);
      pt.fail(err.message || 'No se pudo leer la copia', 'No se pudo restaurar');
    }
    return;
  }
  try {
    const p = await importProject(JSON.parse(await file.text()));
    toast('Proyecto importado');
    location.hash = `#/p/${p.id}/plans`;
  } catch (err) {
    toast(err.message || 'No se pudo importar', 'error');
  }
}

export function projectForm() {
  modal({
    title: 'Nuevo proyecto',
    body: `
      <label class="field"><span>Nombre del proyecto *</span><input name="name" required placeholder="Ej. Edificio Residencial Las Palmas" /></label>
      <div class="row2">
        <label class="field"><span>Código</span><input name="code" placeholder="Ej. LP-2026" /></label>
        <label class="field"><span>Cliente</span><input name="client" /></label>
      </div>
      <label class="field"><span>Dirección</span><input name="address" /></label>`,
    submitLabel: 'Crear proyecto',
    onSubmit: async (v) => {
      const p = await createProject(v);
      await addSelfToNewProjects().catch(() => {}); // entra en el Equipo con los datos de su Perfil
      location.hash = `#/p/${p.id}/plans`;
    },
  });
}
