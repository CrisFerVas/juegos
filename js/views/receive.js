// «Recibir un proyecto» (#/recibir, nº 128): adonde lleva el enlace o el QR de «Compartir proyecto». Se elige el archivo recibido (.zip o el PDF que lo lleva dentro, nº 223)
// (o llega solo si se compartió desde WhatsApp a la app instalada: el service worker lo guarda en la caché `obraplan-inbox`)
// y se carga el proyecto. Si ya existía (mismo proyecto), se pregunta antes de reemplazarlo.
import { db } from '../core/db.js';
import { esc, pickFiles, progressToast, confirmDialog, fmtSize } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { restoreFromZips, zipProjects } from '../backup/devicebackup.js';
import { logError } from '../core/errors.js';

const INBOX = 'obraplan-inbox';

/** Archivo compartido a la app instalada (Web Share Target), si lo hay. */
async function inboxFile() {
  try {
    const cache = await caches.open(INBOX);
    const res = await cache.match('compartido');
    if (!res) return null;
    const name = decodeURIComponent(res.headers.get('X-File-Name') || 'proyecto.zip');
    return new File([await res.blob()], name, { type: res.headers.get('Content-Type') || 'application/zip' });
  } catch {
    return null;
  }
}
const clearInbox = () => caches.delete(INBOX).catch(() => {});

export async function renderReceive(view, params) {
  const from = params.get('de');
  const pname = params.get('p');
  view.innerHTML = `
    <div class="page-head"><div>
      <a href="#/" class="muted small back-link">${icon('back', 16)} Proyectos</a>
      <h1>Recibir un proyecto</h1>
    </div></div>
    <div class="card receive-card">
      <div class="receive-hero">
        <img src="icons/icon-192.png" alt="" class="receive-logo" />
        <p>${from ? `<strong>${esc(from)}</strong> te ha compartido` : 'Te han compartido'} ${pname ? `el proyecto <strong>«${esc(pname)}»</strong>` : 'un proyecto'}.</p>
      </div>
      <div id="receive-body"></div>
    </div>`;
  const body = view.querySelector('#receive-body');

  const pickStep = () => {
    body.innerHTML = `
      <ol class="receive-steps">
        <li><strong>Descarga el archivo</strong> que te enviaron (.pdf o .zip; en WhatsApp, tócalo para descargarlo). Si llegó en varias partes, descarga todas.</li>
        <li><strong>Elígelo aquí</strong> y el proyecto se cargará en este teléfono con sus planos, tareas y fotos.</li>
      </ol>
      <button type="button" class="btn btn-primary btn-block" id="receive-pick">${icon('download', 18)} Elegir el archivo</button>
      <p class="muted small">Es una copia: lo que cambies aquí no se envía a quien te la compartió.</p>`;
    body.querySelector('#receive-pick').addEventListener('click', async () => {
      const files = await pickFiles({ multiple: true });
      if (files.length) preview(files);
    });
  };

  const preview = async (files) => {
    const label = files.length === 1 ? files[0].name : `${files.length} archivos`;
    let projects;
    try {
      projects = await zipProjects(files);
    } catch (err) {
      body.querySelector('.receive-error')?.remove();
      body.insertAdjacentHTML('afterbegin', `<p class="receive-error">${esc(err.message || 'No se pudo leer el archivo')}</p>`);
      return;
    }
    const existing = new Set((await db.all('projects')).map((p) => p.id));
    body.innerHTML = `
      <p class="muted small">${esc(label)} · ${esc(fmtSize(files.reduce((a, f) => a + f.size, 0)))}</p>
      <ul class="receive-list">${projects.map((p) => `
        <li>${icon('plans', 20)}<span><strong>${esc(p.name)}</strong><small>${p.sheets} plano${p.sheets === 1 ? '' : 's'} · ${p.tasks} tarea${p.tasks === 1 ? '' : 's'}${existing.has(p.id) ? ' · <b>ya lo tienes</b>' : ''}</small></span></li>`).join('')}</ul>
      <button type="button" class="btn btn-primary btn-block" id="receive-open">${icon('check', 18)} Abrir ${projects.length > 1 ? `los ${projects.length} proyectos` : 'el proyecto'}</button>
      <button type="button" class="btn btn-block" id="receive-other">Elegir otro archivo</button>`;
    body.querySelector('#receive-other').addEventListener('click', pickStep);
    body.querySelector('#receive-open').addEventListener('click', async (e) => {
      const repeated = projects.filter((p) => existing.has(p.id));
      if (repeated.length && !(await confirmDialog(`Ya tienes «${repeated[0].name}» en este teléfono. ¿Reemplazarlo con la copia recibida? Se perderán los cambios que hayas hecho en tu versión.`, { okLabel: 'Reemplazar' }))) return;
      e.currentTarget.disabled = true;
      const pt = progressToast('Recibiendo el proyecto', label);
      try {
        const r = await restoreFromZips(files, (m, f) => pt.update(m, f));
        await clearInbox();
        pt.done(`${r.projects} proyecto${r.projects === 1 ? '' : 's'} y ${r.files} archivos`, 'Proyecto recibido');
        location.hash = r.projectIds?.length === 1 ? `#/p/${r.projectIds[0]}/plans` : '#/';
      } catch (err) {
        if (!err.expected) logError('Recibir proyecto')(err);
        pt.fail(err.message || 'No se pudo cargar la copia');
        body.querySelector('#receive-open').disabled = false;
      }
    });
  };

  const shared = params.get('inbox') ? await inboxFile() : null;
  if (shared) preview([shared]);
  else pickStep();
}
