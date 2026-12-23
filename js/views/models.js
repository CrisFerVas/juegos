// Modelos 3D del proyecto (nº 86): lista, subir (FBX de Navisworks, IFC de Revit, GLB/glTF, OBJ), renombrar, descargar,
// papelera y abrir en el visor 3D (`model3d.js`). Documentos del almacén `models`:
//   { id, projectId, name, format, fileId, size, thumbId, views: [{ id, name, pos, target, clip }], upZ, createdAt, author }
import { planSpot } from '../models3d/modelplans.js';
import { db, uid, saveTask, saveFile, fileUrl, fileBlob, deleteFile, statusOf } from '../core/db.js';
import { esc, toast, modal, confirmDialog, pickFiles, userName, fmtDateTime, download, logError, fmtSize } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { canEdit } from '../core/sync.js';
import { openModelViewer } from '../models3d/model3d.js';
import { modelFormat, packOf, zipModel, FORMAT_LABEL, MODEL_EXT } from '../models3d/modelload.js';
import { newTaskForm, openTaskDrawer } from './taskDetail.js';
import { maybeTutorial } from '../core/tutorials.js';

/** Espacio libre que el navegador deja a la app (bytes), o null si no se sabe. */
async function freeSpace() {
  try {
    const { quota, usage } = await navigator.storage.estimate();
    return quota ? Math.max(0, quota - (usage || 0)) : null;
  } catch { return null; }
}


/** Abre un modelo del proyecto en el visor 3D. `focus`: id de la tarea a la que ir; `place`: la que hay que colocar en él (nº 239). */
export async function openModel(ctx, model, onChange, { focus, place } = {}) {
  maybeTutorial('modelos3d-visor');
  let dirty = false;
  // Las fichas de tarea que se abren sobre el modelo refrescan sus pines; la pantalla de debajo se actualiza al cerrar el visor
  const over = Object.assign(Object.create(ctx), {
    onTaskChanged() {
      dirty = true;
      document.querySelector('.m3d:not(.closing)')?._m3d()?.tasks?.refresh().catch(logError('Visor 3D: tareas'));
    },
  });
  const tasks = {
    canEdit: canEdit(ctx.project.id), focus, place,
    list: async () => (await db.byProject('tasks', ctx.project.id)).filter((t) => t.modelId === model.id && !t.trashedAt),
    // Si el modelo tiene planos (nº 240), la tarea queda también en el plano de su piso
    create: ({ storey, ...preset }) => newTaskForm(over, { ...preset, ...planSpot(ctx.sheets, model.id, preset.modelPin, storey), modelId: model.id }),
    open: (id) => openTaskDrawer(over, id),
    async move(id, modelPin, storey) {
      const t = await db.get('tasks', id);
      dirty = true;
      await saveTask(Object.assign(t, { modelId: model.id, modelPin }, planSpot(ctx.sheets, model.id, modelPin, storey)), `Ubicada en el modelo «${model.name}»`, userName());
    },
  };
  await openModelViewer({ model, canEdit: tasks.canEdit, onChange, tasks });
  if (dirty) await (ctx.onTaskChanged ? ctx.onTaskChanged() : ctx.rerender());
}

/** Elige archivos y los guarda como modelos. Devuelve los documentos creados. */
async function uploadModels(ctx) {
  const files = await pickFiles({ accept: '*/*', multiple: true }); // Android oculta los .fbx/.ifc si se filtra por extensión
  const created = [];
  for (const f of files) {
    const pack = packOf(f.name);
    let format = modelFormat(f.name);
    // .zip: el formato es el del modelo que lleva dentro (se mira sin descomprimir)
    if (pack === 'zip' && !format) format = modelFormat((await zipModel(f).catch(() => null))?.name || '');
    if (!format) {
      const ext = f.name.split('.').pop().toLowerCase();
      toast(ext === 'nwd' || ext === 'nwc' || ext === 'nwf'
        ? 'Los archivos de Navisworks (.nwd/.nwc) son cerrados: expórtalo antes como FBX (Archivo › Exportar › FBX).'
        : `«${f.name}» no es un modelo 3D admitido (${MODEL_EXT.map((e) => e.toUpperCase()).join(', ')}, también comprimidos en .gz, .zip o .ifczip).`, 'error', { title: 'Formato no admitido', duration: 9000 });
      continue;
    }
    // Sin límite de peso: solo se comprueba que quepa en el espacio libre del dispositivo
    const free = await freeSpace();
    if (free != null && f.size > free) {
      toast(`«${f.name}» pesa ${fmtSize(f.size)} y en el dispositivo quedan ${fmtSize(free)} libres para la app.`, 'error', { title: 'No hay espacio' });
      continue;
    }
    const fileId = await saveFile(ctx.project.id, f, f.name);
    const doc = {
      id: uid(), projectId: ctx.project.id, name: f.name.replace(/\.gz$/i, '').replace(/\.[^.]+$/, ''), format, fileId, size: f.size, ...(pack ? { pack } : {}),
      views: [], upZ: false, author: userName(), createdAt: Date.now(), updatedAt: Date.now(),
    };
    await db.put('models', doc);
    created.push(doc);
  }
  if (created.length) toast(created.length === 1 ? `«${created[0].name}» añadido` : `${created.length} modelos añadidos`, 'ok', { title: 'Modelos 3D' });
  return created;
}

// ---------- Modelo de ejemplo (nº 110, nº 139) ----------
// Edificio de oficinas «Torre Mirador» generado en el propio teléfono (js/models3d/samplebuilding.js): IFC4 de ~2.200 elementos con
// estructura, fachada, núcleo e instalaciones completas, con propiedades, cantidades y materiales en español, sin descargar
// nada. Se guarda comprimido (gzip). Sustituye a la vivienda de dos plantas (v116-v143), que sigue para las pruebas.
const SAMPLE = { id: 'torre', name: 'Torre Mirador (ejemplo)', file: 'torre-mirador-ejemplo.ifc' };
const isCurrentSample = (m) => m.sample === SAMPLE.id;

/** Crea el modelo de ejemplo en el proyecto. Devuelve el documento creado. */
export async function addSampleModel(projectId, ifcText = null) {
  const { buildingIfc } = await import('../models3d/samplebuilding.js');
  let blob = new Blob([ifcText || buildingIfc()], { type: 'application/octet-stream' });
  let pack = null;
  if (typeof CompressionStream === 'function') {
    try {
      blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
      pack = 'gz';
    } catch {
      /* sin compresión: se guarda tal cual */
    }
  }
  const doc = {
    id: uid(), projectId, name: SAMPLE.name, format: 'ifc', fileId: await saveFile(projectId, blob, pack ? `${SAMPLE.file}.gz` : SAMPLE.file),
    size: blob.size, ...(pack ? { pack } : {}), views: [], upZ: false, sample: SAMPLE.id, author: 'PlanMark', createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.put('models', doc);
  return doc;
}

/** La casa de ejemplo de versiones anteriores (v93–v96) ya no se usa: se quita del dispositivo (nº 91). */
export const isOldSampleHouse = (m) => m.sample && /^Casa de ejemplo/.test(m.name || '');

async function createSample(ctx, btn, refresh) {
  btn.disabled = true;
  try {
    await addSampleModel(ctx.project.id);
    toast('Ábrelo para girarlo, cortarlo, medir y ver las propiedades de cada elemento', 'ok', { title: 'Edificio de ejemplo listo' });
    await refresh();
  } catch (e) {
    btn.disabled = false;
    logError('Modelos 3D: modelo de ejemplo')(e);
  }
}

async function trashModel(model) {
  await db.put('models', { ...model, trashedAt: Date.now(), trashedBy: userName() });
}
export async function restoreModel(model) {
  const { trashedAt, trashedBy, ...rest } = model;
  await db.put('models', rest);
}
/** Borrado definitivo: el modelo, su archivo y su miniatura. */
export async function purgeModel(model) {
  await deleteFile(model.fileId);
  if (model.thumbId) await deleteFile(model.thumbId);
  await db.del('models', model.id);
}

export async function renderModels(view, ctx) {
  ctx.onTaskChanged = null;
  const editable = canEdit(ctx.project.id);
  const models = [...ctx.models].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { numeric: true }));
  const thumbs = Object.fromEntries(await Promise.all(models.map(async (m) => [m.id, m.thumbId ? await fileUrl(m.thumbId).catch(() => '') : ''])));

  const openTasks = (m) => ctx.tasks.filter((t) => t.modelId === m.id && statusOf(t.status).open).length;

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="sec-title">Modelos 3D</h1>
        <p class="muted">${models.length ? `${models.length} modelo${models.length === 1 ? '' : 's'} · ` : ''}FBX (Navisworks), IFC (Revit), GLB y OBJ</p>
      </div>
      ${editable && models.length ? `<div class="actions models-actions"><button class="btn btn-primary" id="add-model">${icon('upload', 18)} Subir modelo</button></div>` : ''}
    </div>
    ${models.length ? `
      <div class="model-grid">
        ${models.map((m, i) => `
          <article class="model-card" data-model="${esc(m.id)}" style="--i:${i}">
            <button type="button" class="model-open" data-open="${esc(m.id)}" aria-label="Abrir ${esc(m.name)} en 3D">
              <div class="model-thumb">${thumbs[m.id] ? `<img src="${thumbs[m.id]}" alt="" loading="lazy" />` : `<span class="model-ico">${icon('cube', 44)}</span>`}
                <span class="model-format">${esc(FORMAT_LABEL[m.format] || m.format)}</span></div>
              <div class="model-meta">
                <strong title="${esc(m.name)}">${esc(m.name)}</strong>
                <small class="muted">${fmtSize(m.size)}${m.pack ? " comprimido" : ""} · ${esc(fmtDateTime(m.createdAt))}${m.views?.length ? ` · ${m.views.length} vista${m.views.length === 1 ? '' : 's'}` : ''}${openTasks(m) ? ` · ${openTasks(m)} tarea${openTasks(m) === 1 ? '' : 's'}` : ''}</small>
              </div>
            </button>
            <button type="button" class="icon-btn model-more" data-more="${esc(m.id)}" aria-label="Opciones de ${esc(m.name)}">${icon('more')}</button>
          </article>`).join('')}
      </div>` : `
      <div class="empty model-empty">
        <div class="trash-empty-ico">${icon('cube', 44)}</div>
        <h2>Aún no hay modelos 3D</h2>
        <p class="muted">Sube el modelo de la obra para recorrerlo en el teléfono: girar, cortar en planta o alzado, ocultar capas y ver las propiedades de cada elemento.</p>
        <ul class="model-howto muted small">
          <li><strong>Navisworks</strong>: Archivo › Exportar › FBX (los .nwd/.nwc no se pueden abrir directamente).</li>
          <li><strong>Revit</strong>: Archivo › Exportar › IFC (conserva las propiedades de cada elemento).</li>
          <li><strong>Otros</strong>: GLB (glTF en un solo archivo) u OBJ.</li>
          <li>También comprimidos: <strong>.ifczip</strong> (Revit), <strong>.zip</strong> o <strong>.gz</strong>. Se guardan comprimidos y ocupan menos.</li>
        </ul>
        ${editable ? `<div class="row-gap model-empty-actions"><button class="btn btn-primary" id="add-model-empty">${icon('upload', 18)} Subir modelo</button>
          <button class="btn" data-sample>${icon('cube', 18)} Probar con el modelo de ejemplo</button></div>
        <p class="muted small model-sample-note">Ejemplo: un <strong>edificio de oficinas de 7 plantas con sótano</strong> (unos 2.200 elementos): estructura, fachada de muro cortina, ascensores, escaleras y todas las instalaciones (climatización, agua helada, rociadores, electricidad e iluminación) con sus propiedades. Se crea al momento, sin descargar nada.</p>` : ''}
      </div>`}
    ${models.length && editable && !models.some(isCurrentSample) ? `<button type="button" class="btn btn-sm model-sample-btn" data-sample>${icon('cube', 16)} Añadir el modelo de ejemplo (edificio de oficinas)</button>` : ''}
    ${editable ? `<button class="fab write mobile-only" id="models-fab" aria-label="Subir modelo 3D">${icon('plus', 28)}</button>` : ''}`;

  const refresh = async () => {
    await ctx.reload();
    ctx.rerender();
  };
  const add = async () => {
    if ((await uploadModels(ctx)).length) await refresh();
  };
  view.querySelectorAll('#add-model, #add-model-empty, #models-fab').forEach((b) => b.addEventListener('click', add));
  view.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => createSample(ctx, b, refresh)));
  const byId = (id) => models.find((m) => m.id === id);
  view.querySelectorAll('[data-open]').forEach((b) =>
    b.addEventListener('click', async () => {
      const m = byId(b.dataset.open);
      let changed = false;
      await openModel(ctx, m, () => (changed = true));
      if (changed) await refresh();
    })
  );
  view.querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', () => modelMenu(ctx, byId(b.dataset.more), editable, refresh)));
}

function modelMenu(ctx, m, editable, refresh) {
  const items = [
    { icon: 'cube', label: 'Abrir en 3D', run: () => openModel(ctx, m, refresh) },
    editable && { icon: 'edit', label: 'Cambiar el nombre', run: () => renameModel(m, refresh) },
    { icon: 'download', label: `Descargar (${FORMAT_LABEL[m.format]}, ${fmtSize(m.size)})`, run: async () => {
      const blob = await fileBlob(m.fileId);
      if (!blob) return toast('El archivo no está disponible en este dispositivo', 'error');
      const ext = m.pack === 'gz' ? `${m.format}.gz` : m.pack === 'zip' ? 'zip' : m.format;
      download(`${m.name}.${ext}`.replace(/[^\w.\- ]+/g, '_'), blob);
    } },
    editable && { icon: 'trash', label: 'Eliminar', run: async () => {
      if (!(await confirmDialog(`¿Eliminar «${m.name}»? Irá a la papelera durante 30 días.`))) return;
      await trashModel(m);
      toast('Modelo en la papelera', 'ok', { action: { label: 'Deshacer', run: async () => { await restoreModel({ ...m, trashedAt: 1 }); await refresh(); } } });
      await refresh();
    } },
  ].filter(Boolean);
  const { el, close } = modal({
    title: m.name,
    sheet: true,
    body: `<div class="action-list">${items.map((it, i) => `<button type="button" class="action-item" data-i="${i}">${icon(it.icon)}<span>${esc(it.label)}</span></button>`).join('')}</div>`,
  });
  el.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
    close();
    Promise.resolve(items[Number(b.dataset.i)].run()).catch(logError('Modelos 3D'));
  }));
}

function renameModel(m, refresh) {
  modal({
    title: 'Cambiar el nombre',
    sheet: true,
    body: `<label class="field"><span>Nombre *</span><input name="name" required maxlength="120" value="${esc(m.name)}" /></label>`,
    onSubmit: async (v) => {
      await db.put('models', { ...m, name: v.name.trim(), updatedAt: Date.now() });
      await refresh();
    },
  });
}
