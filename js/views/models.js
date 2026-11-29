// Modelos 3D del proyecto (nº 86): lista, subir (FBX de Navisworks, IFC de Revit, GLB/glTF, OBJ), renombrar, descargar,
// papelera y abrir en el visor 3D (`model3d.js`). Documentos del almacén `models`:
//   { id, projectId, name, format, fileId, size, thumbId, views: [{ id, name, pos, target, clip }], upZ, createdAt, author }
import { db, uid, saveFile, fileUrl, fileBlob, deleteFile } from '../db.js';
import { esc, toast, progressToast, modal, confirmDialog, pickFiles, userName, fmtDateTime, download, logError } from '../ui.js';
import { icon } from '../icons.js';
import { canEdit } from '../sync.js';
import { openModelViewer, modelFormat, packOf, zipModel, FORMAT_LABEL, MODEL_EXT } from '../model3d.js';
import { maybeTutorial } from '../tutorials.js';

const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const MAX_SIZE = 400 * 1048576;

/** Abre un modelo del proyecto en el visor 3D. */
export function openModel(ctx, model, onChange) {
  maybeTutorial('modelos3d-visor');
  return openModelViewer({ model, canEdit: canEdit(ctx.project.id), onChange });
}

/** Elige archivos y los guarda como modelos. Devuelve los documentos creados. */
export async function uploadModels(ctx) {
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
    if (f.size > MAX_SIZE) {
      toast(`«${f.name}» pesa ${mb(f.size)}: el máximo es ${mb(MAX_SIZE)}. Exporta solo una parte del modelo.`, 'error');
      continue;
    }
    const fileId = await saveFile(ctx.project.id, f, f.name);
    const doc = {
      id: uid(), projectId: ctx.project.id, name: f.name.replace(/\.gz$/i, '').replace(/\.[^.]+$/, ''), format, fileId, size: f.size, ...(pack ? { pack } : {}),
      // El ejemplo descargado a mano cuenta como el ejemplo (no se vuelve a ofrecer)
      ...(f.name === 'snowdon-towers.ifc.gz' && f.size === SAMPLE.size ? { name: SAMPLE.name, sample: true } : {}),
      views: [], upZ: false, author: userName(), createdAt: Date.now(), updatedAt: Date.now(),
    };
    await db.put('models', doc);
    created.push(doc);
  }
  if (created.length) toast(created.length === 1 ? `«${created[0].name}» añadido` : `${created.length} modelos añadidos`, 'ok', { title: 'Modelos 3D' });
  return created;
}

// ---------- Modelo de ejemplo (nº 91) ----------
// Snowdon Towers: proyecto de ejemplo de Autodesk Revit 2026 (arquitectura), exportado a IFC y comprimido (30 MB; 149 MB
// sin comprimir; 6.023 elementos). No va dentro de la app: se descarga al pedirlo y se guarda comprimido en el teléfono.
export const SAMPLE = {
  name: 'Snowdon Towers (ejemplo)',
  url: 'https://raw.githubusercontent.com/nrhodes1/Tally-viewer/a5b194ed972abd6f327e91a30246004c911ae70f/sample/snowdon-towers.ifc.gz',
  size: 30226805,
  credit: 'Proyecto de ejemplo de Autodesk Revit 2026 (arquitectura)',
};

/** Descarga el modelo de ejemplo y lo añade al proyecto. `onProgress(fracción)`. Devuelve el documento creado. */
export async function addSampleModel(projectId, onProgress) {
  const res = await fetch(SAMPLE.url);
  if (!res.ok) throw new Error(`No se pudo descargar el modelo de ejemplo (error ${res.status})`);
  const total = Number(res.headers.get('content-length')) || SAMPLE.size;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress?.(Math.min(1, got / total));
  }
  const blob = new Blob(chunks, { type: 'application/gzip' });
  const doc = {
    id: uid(), projectId, name: SAMPLE.name, format: 'ifc', pack: 'gz', fileId: await saveFile(projectId, blob, 'snowdon-towers.ifc.gz'),
    size: blob.size, views: [], upZ: false, sample: true, author: 'PlanMark', createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.put('models', doc);
  return doc;
}

/** La casa de ejemplo de versiones anteriores (v93–v96) ya no se usa: se quita del dispositivo (nº 91). */
export const isOldSampleHouse = (m) => m.sample && /^Casa de ejemplo/.test(m.name || '');

async function downloadSample(ctx, btn, refresh) {
  if (!navigator.onLine) return toast('Sin conexión: el modelo de ejemplo se descarga de internet (30 MB)', 'error');
  btn.disabled = true;
  const pt = progressToast('Modelo de ejemplo', 'Descargando Snowdon Towers (30 MB)...');
  try {
    await addSampleModel(ctx.project.id, (f) => pt.update(`Descargando Snowdon Towers... ${Math.round(f * 100)} %`, f));
    pt.done('Snowdon Towers está listo: ábrelo para recorrerlo', 'Modelo de ejemplo');
    await refresh();
  } catch (e) {
    btn.disabled = false;
    // «Failed to fetch» = no se pudo conectar (sin red o bloqueado, p. ej. en la vista previa de Claude): no es un fallo de
    // la app, así que no va al registro de errores; se explica y se ofrece descargarlo a mano y subirlo.
    const blocked = e instanceof TypeError;
    if (!blocked) logError('Modelos 3D: modelo de ejemplo')(e);
    pt.close();
    sampleFailedDialog(ctx, blocked ? null : e?.message, refresh);
  }
}

/** No se pudo descargar el ejemplo: por qué y cómo conseguirlo igualmente. */
function sampleFailedDialog(ctx, detail, refresh) {
  const preview = /claudeusercontent\.com|claude\.ai/.test(location.hostname);
  const { el, close } = modal({
    title: 'No se pudo descargar el ejemplo',
    sheet: true,
    body: `
      <p>${detail ? esc(detail) : preview
        ? 'Estás en la <strong>vista previa de Claude</strong>, que bloquea las descargas desde otras webs. En la app (GitHub Pages o instalada en el teléfono) funciona.'
        : 'No hay conexión con el servidor del ejemplo, o tu red lo bloquea. Inténtalo de nuevo más tarde.'}</p>
      <p class="muted small">También puedes descargarlo tú (Snowdon Towers, ${esc(SAMPLE.credit)}, 30 MB, <code>.ifc.gz</code>) y subirlo
        con «Subir modelo»: se abre igual, sin descomprimirlo.</p>
      <div class="row-gap">
        <a class="btn" href="${esc(SAMPLE.url)}" target="_blank" rel="noopener" download>${icon('download', 18)} Descargar el archivo</a>
        <button type="button" class="btn" data-copy>Copiar el enlace</button>
        <button type="button" class="btn btn-primary" data-upload>${icon('upload', 18)} Subir el archivo descargado</button>
      </div>`,
  });
  el.querySelector('[data-copy]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE.url);
      toast('Enlace copiado: pégalo en el navegador para descargar el modelo');
    } catch {
      toast(SAMPLE.url, 'info', { title: 'Enlace del modelo de ejemplo', duration: 15000 });
    }
  });
  el.querySelector('[data-upload]').addEventListener('click', async () => {
    close();
    if ((await uploadModels(ctx)).length) await refresh();
  });
}

export async function trashModel(model) {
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
                <small class="muted">${mb(m.size)}${m.pack ? " comprimido" : ""} · ${esc(fmtDateTime(m.createdAt))}${m.views?.length ? ` · ${m.views.length} vista${m.views.length === 1 ? '' : 's'}` : ''}</small>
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
        <p class="muted small model-sample-note">Ejemplo: <strong>Snowdon Towers</strong>, ${esc(SAMPLE.credit)}. Se descarga al pedirlo (30 MB).</p>` : ''}
      </div>`}
    ${models.length && editable && !models.some((m) => m.sample) ? `<button type="button" class="btn btn-sm model-sample-btn" data-sample>${icon('cube', 16)} Añadir el modelo de ejemplo (Snowdon Towers, 30 MB)</button>` : ''}
    ${editable ? `<button class="fab write mobile-only" id="models-fab" aria-label="Subir modelo 3D">${icon('plus', 28)}</button>` : ''}`;

  const refresh = async () => {
    await ctx.reload();
    ctx.rerender();
  };
  const add = async () => {
    if ((await uploadModels(ctx)).length) await refresh();
  };
  view.querySelectorAll('#add-model, #add-model-empty, #models-fab').forEach((b) => b.addEventListener('click', add));
  view.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => downloadSample(ctx, b, refresh)));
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
    { icon: 'download', label: `Descargar (${FORMAT_LABEL[m.format]}, ${mb(m.size)})`, run: async () => {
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
