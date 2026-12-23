import { db, createProject, createTask, saveFile, importProject, uid, statusOf, isOverdue, fileUrl } from '../core/db.js';
import { icon } from '../core/icons.js';
import { esc, modal, toast, progressToast, pickFiles, fmtDateTime, MEMBER_COLORS, userName } from '../core/ui.js';
import { demoFloorPlan } from '../media/media.js';
import { session, roleOf, ROLE_LABELS } from '../core/sync.js';
import { lastBackupAt } from './diagnostics.js';
import { logError } from '../core/errors.js';
import { addSelfToNewProjects } from '../core/profile.js';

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
  const [projects, allTasks, sheets] = await Promise.all([db.all('projects'), db.all('tasks'), db.all('sheets')]);
  const tasks = allTasks.filter((t) => !t.trashedAt); // las de la papelera no cuentan (nº 81)
  projects.sort((a, b) => b.updatedAt - a.updatedAt);
  // Inicio = solo los proyectos (nº 83): el resumen de tareas está en el Panel de cada proyecto

  const stats = (pid) => {
    const t = tasks.filter((x) => x.projectId === pid);
    const o = t.filter((x) => statusOf(x.status).open);
    const sh = sheets.filter((x) => x.projectId === pid && !x.trashedAt);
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
    </section>
    ${projects.length === 0 ? `
      <div class="empty">
        <div class="empty-icon">${icon('folder', 40)}</div>
        <h2>Aún no tienes proyectos</h2>
        <p class="muted">Crea tu primer proyecto o carga uno de ejemplo para explorar la aplicación.</p>
        <div class="actions center">
          <button class="btn" id="demo">Cargar proyecto de ejemplo</button>
          <button class="btn btn-primary" id="new2">+ Nuevo proyecto</button>
        </div>
        <p class="small"><button class="link" id="demo3d">Proyecto de prueba con modelo 3D y sus planos</button></p>
        <p class="small"><button class="link" id="import">Importar una copia de seguridad</button></p>
      </div>` : `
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
      ${projects.some((p) => p.sample === 'torre3d') ? '' : `<button type="button" class="btn btn-sm home-demo3d" id="demo3d">${icon('cube', 16)} Crear proyecto de prueba 3D con sus planos</button>`}
      ${backupWarning(projects.length > 0)}
      <button class="fab mobile-only" id="new-fab" aria-label="Nuevo proyecto">${icon('plus', 28)}</button>`}
  `;

  // Portadas: miniatura del primer plano de cada proyecto
  view.querySelectorAll('img[data-thumb]').forEach(async (img) => {
    const url = await fileUrl(img.dataset.thumb).catch(() => '');
    if (url) img.src = url;
    else img.replaceWith(Object.assign(document.createElement('span'), { className: 'project-cover-pattern' }));
  });
  view.querySelector('#project-search')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    view.querySelectorAll('.project-card').forEach((c) => (c.hidden = !!q && !c.dataset.name.includes(q)));
  });

  view.querySelector('#backup-now')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const { doDeviceBackup } = await import('../backup/backupui.js');
    if (await doDeviceBackup()) view.querySelector('#backup-warning')?.remove();
    else e.target.disabled = false;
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
    e.target.disabled = true;
    const p = await seedDemo();
    toast('Proyecto de ejemplo creado');
    location.hash = `#/p/${p.id}/plans`;
  });
  view.querySelector('#demo3d')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const pt = progressToast('Proyecto de prueba 3D', 'Generando el edificio');
    try {
      const [{ createModelDemo }, { addSampleModel }] = await Promise.all([import('../project/modeldemo.js'), import('./models.js')]);
      const { project } = await createModelDemo(addSampleModel, (msg, f) => pt.update(msg, f));
      pt.done('Proyecto creado');
      if (view.isConnected && !location.hash.startsWith('#/p/')) location.hash = `#/p/${project.id}/plans`;
    } catch (err) {
      logError('Proyecto de prueba 3D')(err);
      pt.fail(err.message || 'No se pudo crear');
      renderProjects(view);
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
  view.querySelector('#import')?.addEventListener('click', async () => {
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
        renderProjects(view);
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
  });
}

function projectForm() {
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

async function seedDemo() {
  const project = await createProject({
    name: 'Oficinas Centro Norte',
    code: 'OCN-26',
    address: 'Av. de la Construcción 123',
    client: 'Inmobiliaria Ejemplo S.A.',
  });
  const pid = project.id;

  const people = [
    ['Laura Gómez', 'Jefa de obra', 'Constructora Principal'],
    ['Carlos Ruiz', 'Encargado', 'Constructora Principal'],
    ['Marta Díaz', 'Electricista', 'Instalaciones Voltio'],
    ['Javier López', 'Fontanero', 'Hidro Servicios'],
    ['Ana Torres', 'Arquitecta', 'Estudio Torres'],
  ];
  const members = [];
  for (const [i, [name, role, company]] of people.entries()) {
    const m = {
      id: uid(), projectId: pid, name, role, company,
      email: name.toLowerCase().split(' ')[0] + '@ejemplo.com', phone: '',
      color: MEMBER_COLORS[i % MEMBER_COLORS.length], createdAt: Date.now(),
    };
    await db.put('members', m);
    members.push(m);
  }

  const sheets = [];
  for (const [i, name] of ['A-101 Planta baja', 'A-102 Planta primera'].entries()) {
    const plan = await demoFloorPlan(i);
    const sheet = {
      id: uid(), projectId: pid, name, folder: 'Arquitectura', version: 1,
      fileId: await saveFile(pid, plan.blob, name), thumbId: await saveFile(pid, plan.thumb, name + ' (miniatura)'),
      width: plan.width, height: plan.height, createdAt: Date.now(),
    };
    await db.put('sheets', sheet);
    sheets.push(sheet);
  }

  const d = (offset) => {
    const x = new Date();
    x.setDate(x.getDate() + offset);
    return x.toISOString().slice(0, 10);
  };
  const demoTasks = [
    { title: 'Revisar fisura en muro de sala de reuniones', status: 'p1', category: 'Albañilería', a: 1, due: -2, s: 0, x: 0.18, y: 0.3, loc: 'Sala de reuniones' },
    { title: 'Instalar cuadro eléctrico secundario', status: 'p2', category: 'Electricidad', a: 2, due: 3, s: 0, x: 0.78, y: 0.6, loc: 'Cuarto técnico' },
    { title: 'Fuga en lavabo de aseos', status: 'p1', category: 'Fontanería', a: 3, due: 1, s: 0, x: 0.69, y: 0.47, loc: 'Aseos' },
    { title: 'Pintar recepción (2 manos)', status: 'p3', category: 'Pintura', a: 1, due: 10, s: 0, x: 0.44, y: 0.72, loc: 'Recepción' },
    { title: 'Colocar señalización de evacuación', status: 'done', category: 'Seguridad', a: 0, due: -5, s: 0, x: 0.5, y: 0.2, loc: 'Oficina abierta' },
    { title: 'Remates de carpintería en puerta de almacén', status: 'verified', category: 'Carpintería', a: 1, due: -8, s: 0, x: 0.15, y: 0.62, loc: 'Almacén' },
    { title: 'Replanteo de tabiquería de dormitorios', status: 'p2', category: 'Albañilería', a: 1, due: 5, s: 1, x: 0.5, y: 0.7, loc: 'Dormitorio 1' },
    { title: 'Prueba de estanqueidad en baño', status: 'p2', category: 'Fontanería', a: 3, due: -1, s: 1, x: 0.66, y: 0.66, loc: 'Baño' },
    { title: 'Validar acabados de cocina con cliente', status: 'p3', category: 'Acabados', a: 4, due: 14, s: 1, x: 0.8, y: 0.3, loc: 'Cocina' },
    { title: 'Solicitar certificado de instalación eléctrica', status: 'p2', category: 'Electricidad', a: 2, due: 7, s: -1, loc: '' },
  ];
  // Fechas repartidas en las últimas semanas, para que el ejemplo tenga una curva de avance realista
  for (const [idx, t] of demoTasks.entries()) {
    const task = await createTask(project, {
      title: t.title, status: t.status, category: t.category, assigneeId: members[t.a].id,
      dueDate: d(t.due), startDate: d(t.due - 7), location: t.loc,
      sheetId: t.s >= 0 ? sheets[t.s].id : '', x: t.s >= 0 ? t.x : null, y: t.s >= 0 ? t.y : null,
      checklist: t.status === 'p1'
        ? [{ id: uid(), text: 'Inspección visual', done: true }, { id: uid(), text: 'Fotografiar estado actual', done: false }, { id: uid(), text: 'Aprobar solución', done: false }]
        : [],
    }, 'Laura Gómez');
    task.createdAt = Date.now() - 86400000 * (40 - idx * 4);
    if (task.activity?.[0]) task.activity[0].at = task.createdAt;
    if (!statusOf(t.status).open) task.completedAt = task.createdAt + 86400000 * (t.status === 'verified' ? 6 : 12);
    await db.put('tasks', task);
    if (t.status === 'p1') {
      task.comments.push({ id: uid(), by: 'Laura Gómez', at: Date.now() - 3600000, text: 'Por favor, revisar antes del viernes.' });
      await db.put('tasks', task);
    }
  }
  return project;
}
