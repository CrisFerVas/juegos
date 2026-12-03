// Pantalla «Equipos» (nº 141): los equipos que aparecen escritos en los planos PDF, agrupados por tipo, con su estado en obra
// (pendiente, instalado, probado, en marcha), descripción, notas y fotos. Tocar un equipo abre su ficha; desde ella se va
// a cada plano donde aparece (la búsqueda de texto del visor lo centra y lo marca). También se pueden añadir a mano.

import { esc, modal, toast, confirmDialog, choosePhotos, download, progressToast, fmtDateTime, logError, trackOverlay, listenWhile } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { db, deleteFile, fileBlob } from '../core/db.js';
import { canEdit } from '../core/sync.js';
import { savePhotos } from '../media/media.js';
import { mountAnnotatedPhoto, mediaList, mediaThumb, openPhotoAnnotator, flattenAnnotatedPhoto } from '../media/photoannotate.js';
import { hasText } from '../plans/plantext.js';
import {
  EQUIP_STATUS, EQUIP_TYPES, equipStatus, equipPrefixes, setEquipPrefixes, cleanPrefix, typeLabel, scanEquipment, sheetEquipment,
  equipDocs, saveEquip, parseCode, byCode, scopeOf, equipId, splitEquipId,
} from '../plans/equipment.js';
import { sheetLabel } from './sheetpicker.js';
import { normPath } from '../plans/folders.js';
import { buildXlsx } from '../core/xlsx.js';
import { blobZip } from '../core/zip.js';
import { ocrDialog } from '../plans/ocr.js';

const sheetTime = (s) => s.uploadedAt || s.createdAt || 0;
/**
 * Carpeta a la que pertenece un documento antiguo sin carpeta (anterior al nº 172) cuyo código está en varias (nº 173): la del
 * plano donde se ubicó a mano; si no, la única cuyos planos ya estaban subidos cuando se guardó el equipo; si no, la que se subió
 * primero. Así el estado marcado en una estación no aparece en otra con los mismos nombres.
 */
function ownerScope(doc, byScope, sheets) {
  const scopes = [...byScope.keys()];
  if (scopes.length === 1) return scopes[0];
  const pinned = new Set((doc.pins || []).map((p) => sheets.find((s) => s.id === p.sheetId)).filter(Boolean).map(scopeOf)
    .filter((sc) => byScope.has(sc)));
  if (pinned.size) return [...pinned].sort()[0];
  const first = (sc) => Math.min(...byScope.get(sc).map((pl) => sheetTime(pl.sheet)));
  const before = scopes.filter((sc) => first(sc) <= (doc.createdAt || 0));
  return (before.length === 1 ? before : scopes).sort((a, b) => first(a) - first(b) || a.localeCompare(b))[0];
}
/**
 * Copias que hizo la v177 al repartir un documento antiguo entre carpetas (con el estado de la otra carpeta): se guardaron justo
 * antes del cambio del original y no se han tocado después. Se descartan (y se borran) para que cada carpeta tenga solo lo suyo.
 */
function splitCopies(all) {
  const out = new Set();
  for (const x of all) {
    if (!x.scope || x.dismissed || (x.updatedAt || 0) - (x.createdAt || 0) > 1000) continue;
    const src = all.find((y) => y !== x && y.key === x.key && y.scope && y.scope !== x.scope && (y.createdAt || 0) < x.createdAt
      && y.updatedAt >= x.createdAt && y.updatedAt - x.createdAt < 3000);
    if (src) out.add(x);
  }
  return out;
}

/** Equipos del proyecto: los encontrados en los planos más los añadidos a mano, cada uno con su documento (o null).
 *  Cada carpeta tiene los suyos (nº 172): un código escrito en planos de dos carpetas da dos equipos (`scope`, `id`). */
async function loadItems(ctx, opts = {}) {
  const [found, docs] = await Promise.all([scanEquipment(ctx.sheets, opts), equipDocs(ctx.project.id)]);
  const copies = splitCopies([...docs.values()]);
  for (const [k, d] of docs) {
    if (!copies.has(d)) continue;
    docs.delete(k);
    db.del('equipment', d.id).catch(logError('Equipos: limpiar copias'));
  }
  const used = new Set();
  let items = [];
  for (const eq of found.values()) {
    const byScope = new Map();
    for (const pl of eq.places) {
      const sc = scopeOf(pl.sheet);
      if (!byScope.has(sc)) byScope.set(sc, []);
      byScope.get(sc).push(pl);
    }
    // Documento antiguo, sin carpeta: es solo de UNA carpeta (la suya, `ownerScope`); en las demás el equipo empieza sin datos
    const legacy = docs.get(eq.key) || null;
    const owner = legacy && ownerScope(legacy, byScope, ctx.sheets);
    for (const [scope, places] of [...byScope.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es', { numeric: true }))) {
      const own = docs.get(equipId(eq.key, scope)) || (scope === owner ? legacy : null);
      if (own) used.add(own);
      items.push({ ...eq, places, scope, id: equipId(eq.key, scope), doc: own, scopes: [...byScope.keys()] });
    }
  }
  // Documentos de una carpeta donde ya no está el código (p. ej. se movió el plano): pasan a un equipo del mismo código sin datos
  for (const doc of docs.values()) {
    if (used.has(doc) || !found.has(doc.key)) continue;
    const free = items.find((it) => it.key === doc.key && !it.doc);
    if (free) {
      free.doc = doc;
      used.add(doc);
    }
  }
  for (const doc of docs.values()) {
    if (used.has(doc) || (found.has(doc.key) && !doc.scope)) continue;
    const prefix = doc.key.split('-')[0];
    items.push({ key: doc.key, prefix, display: doc.display || doc.key, places: [], doc, scope: doc.scope || null, id: equipId(doc.key, doc.scope) });
  }
  // Ubicados a mano en un plano (nº 161): cada `doc.pins` [{ sheetId, x, y }] es un sitio más (o marca el que ya tenía ese plano).
  // Un documento antiguo compartido por varias carpetas pone cada punto solo en el equipo de la carpeta de ese plano.
  for (const it of items) {
    for (const pin of it.doc?.pins || []) {
      const sheet = ctx.sheets.find((s) => s.id === pin.sheetId);
      if (!sheet) continue;
      it.places = it.places.map((pl) => ({ ...pl }));
      const same = it.places.find((pl) => pl.sheet.id === sheet.id);
      if (same) same.pin = pin;
      else it.places.push({ sheet, text: it.display, count: 1, pin, manualOnly: true });
    }
  }
  // Lecturas equivocadas que el usuario descartó (nº 158): no salen en la lista ni en el plano; se pueden recuperar
  const dismissed = items.filter((it) => it.doc?.dismissed).sort((a, b) => byCode(a.display, b.display));
  items = items.filter((it) => !it.doc?.dismissed);
  // Nombre corregido a mano (nº 156, p. ej. cuando el OCR leyó mal): se ve con ese nombre y, si coincide con otro equipo de la
  // lista, se juntan en uno (planos de los dos; se quedan los datos del que los tenga)
  for (const it of items) {
    const fixed = it.doc?.alias && parseCode(it.doc.alias);
    if (!fixed) continue;
    it.readAs = it.display; // como se leyó en el plano
    it.display = fixed.display;
    it.prefix = fixed.prefix;
    it.aliasKey = fixed.key;
  }
  const byKey = new Map();
  for (const it of items) {
    const k = it.aliasKey || it.key;
    const prev = byKey.get(equipId(k, it.scope));
    if (!prev) {
      byKey.set(equipId(k, it.scope), it);
      continue;
    }
    // Se queda el que tiene datos (o el que ya se llamaba así); el otro aporta sus planos
    const score = (x) => (x.doc ? 2 : 0) + (x.key === k ? 1 : 0);
    const [keep, drop] = score(it) > score(prev) ? [it, prev] : [prev, it];
    keep.places = keep.places.map((pl) => ({ ...pl }));
    for (const pl of drop.places) {
      const same = keep.places.find((x) => x.sheet.id === pl.sheet.id);
      if (same) same.count += pl.count;
      else keep.places.push(pl);
    }
    keep.merged = [...(keep.merged || []), drop.key, drop.id, ...(drop.merged || [])];
    byKey.set(equipId(k, it.scope), keep);
  }
  items = [...byKey.values()].sort((a, b) => byCode(a.display, b.display));
  items.dismissed = dismissed;
  return items;
}

const statusOfItem = (it) => equipStatus(it.doc?.status);
const ident = (it) => equipId(it.aliasKey || it.key, it.scope);

/** Guarda un cambio del equipo de su carpeta (nº 172); un documento antiguo sin carpeta pasa a ser de esta (nº 173). */
async function saveItem(ctx, item, patch, doc = item.doc) {
  const saved = await saveEquip(ctx.project.id, item.key, { ...(item.scope ? { scope: item.scope } : {}), ...patch }, doc);
  item.doc = saved;
  return saved;
}
// Carpetas (nº 169-170): la carpeta de cada plano (ruta completa); los planos sueltos van en «Sin carpeta» (ROOT). Elegir una
// carpeta incluye sus subcarpetas.
const ROOT = '/';
const pathOf = (sheet) => normPath(sheet.folder) || ROOT;
const inside = (path, f) => (f === ROOT ? path === ROOT : path === f || path.startsWith(`${f}/`));
const folderName = (f) => (f === ROOT ? 'Sin carpeta' : f.split('/').join(' › '));
const foldersOf = (it) => [...new Set(it.places.map((p) => pathOf(p.sheet)))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
const topsOf = (it) => [...new Set(foldersOf(it).map((f) => f.split('/')[0]))];
/** Los equipos de una carpeta (y sus subcarpetas), con solo los planos de ahí (`''` = todo el proyecto). */
function inFolder(items, folder) {
  if (!folder) return items;
  return items.filter((it) => it.places.some((p) => inside(pathOf(p.sheet), folder)))
    .map((it) => ({ ...it, places: it.places.filter((p) => inside(pathOf(p.sheet), folder)), source: it }));
}
/** Árbol de carpetas con equipos, en orden (cada carpeta seguida de sus subcarpetas; «Sin carpeta» al final):
 *  [{ id, name, depth, count }], `count` = equipos de esa carpeta y sus subcarpetas. */
function folderTree(items) {
  const sets = new Map();
  for (const it of items) {
    for (const f of foldersOf(it)) {
      const parts = f === ROOT ? [ROOT] : f.split('/').map((_, i, all) => all.slice(0, i + 1).join('/'));
      for (const id of parts) {
        if (!sets.has(id)) sets.set(id, new Set());
        sets.get(id).add(it);
      }
    }
  }
  const key = (id) => (id === ROOT ? ['\uffff'] : id.split('/'));
  return [...sets.entries()].map(([id, set]) => ({ id, name: id === ROOT ? 'Sin carpeta' : id.split('/').at(-1), depth: id === ROOT ? 0 : id.split('/').length - 1, count: set.size }))
    .sort((a, b) => {
      const ka = key(a.id), kb = key(b.id);
      for (let i = 0; i < Math.min(ka.length, kb.length); i++) {
        const c = ka[i].localeCompare(kb[i], 'es', { numeric: true });
        if (c) return c;
      }
      return ka.length - kb.length;
    });
}
const fileSafe = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Nombre de carpeta o archivo válido en Windows, Android y Mac (se conservan tildes y espacios)
const pathSafe = (t) => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '') || 'sin nombre';
const MEDIA_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

/**
 * Visor de una foto o vídeo de un equipo (nº 178): zoom, «Descargar» (con las anotaciones dibujadas o el original)
 * y «Anotar foto» si se puede editar.
 */
function openEquipPhoto(ctx, item, fileId, index, editable, isVid) {
  const base = `${fileSafe(item.display) || 'equipo'}_${String(index + 1).padStart(2, '0')}`;
  const { el, close } = modal({
    title: `${item.display} · ${isVid ? 'vídeo' : 'foto'} ${index + 1}`,
    full: true,
    body: `<div class="pv"><div class="pv-stage"><div class="pv-photo" id="eq-pv"></div></div>
      <div class="pv-info"><div class="pv-actions" id="eq-pv-actions"></div></div></div>`,
  });
  const actions = el.querySelector('#eq-pv-actions');
  const dl = icon('download');
  // Los botones van desde el principio (si la barra apareciera después, la foto ya estaría encajada sin ella)
  actions.innerHTML = `<button type="button" class="btn" data-pv-dl="original">${dl} <span>Descargar</span></button>`
    + (editable && !isVid ? '<button type="button" class="btn btn-primary" data-pv-annotate>✎ Anotar foto</button>' : '');
  const original = async () => {
    const blob = await fileBlob(fileId).catch(() => null);
    if (!blob) return toast('No se encontró el archivo en este dispositivo', 'error');
    const meta = await db.get('files', fileId).catch(() => null);
    const fromName = /\.([a-z0-9]{2,5})$/i.exec(meta?.name || '')?.[1];
    download(`${base}.${(MEDIA_EXT[blob.type] || fromName || (isVid ? 'mp4' : 'jpg')).toLowerCase()}`, blob);
  };
  actions.querySelector('[data-pv-dl="original"]').addEventListener('click', original);
  actions.querySelector('[data-pv-annotate]')?.addEventListener('click', async () => {
    await openPhotoAnnotator(ctx, fileId);
    close();
    openEquipPhoto(ctx, item, fileId, index, editable, isVid); // con las anotaciones nuevas
  });
  mountAnnotatedPhoto(el.querySelector('#eq-pv'), ctx, fileId, { zoomable: true }).then(() => {
    if (isVid || !(el.querySelector('#eq-pv svg.markups .markups-saved')?.childElementCount > 0)) return;
    // Con anotaciones: la foto con ellas dibujadas o la original
    actions.querySelector('[data-pv-dl="original"] span').textContent = 'Original';
    actions.insertAdjacentHTML('afterbegin', `<button type="button" class="btn" data-pv-dl="marked">${dl} <span>Con anotaciones</span></button>`);
    actions.querySelector('[data-pv-dl="marked"]').addEventListener('click', async () => {
      const blob = await flattenAnnotatedPhoto(el.querySelector('#eq-pv')).catch(logError('Equipos: foto con anotaciones'));
      if (blob) download(`${base}_anotada.jpg`, blob);
      else original();
    });
  }).catch(logError('Equipos: ver foto'));
}

/**
 * Archivos del .zip de fotos de los equipos (nº 174): «Carpeta/Subcarpeta/<equipo>/<equipo>_01.jpg». La carpeta es la del
 * equipo (`scope`); los añadidos a mano sin plano van en «Sin carpeta». Fotos y vídeos, en el orden de la ficha.
 */
async function equipmentPhotoEntries(items) {
  const entries = [];
  const usedDirs = new Map(); // carpeta del equipo → equipo (dos equipos con el mismo nombre no se mezclan)
  for (const it of items) {
    const scope = it.scope && it.scope !== ROOT ? it.scope : ROOT;
    const folders = scope === ROOT ? ['Sin carpeta'] : scope.split('/').map(pathSafe);
    const name = pathSafe(it.display);
    let dir = [...folders, name].join('/');
    for (let k = 2; usedDirs.has(dir) && usedDirs.get(dir) !== it; k++) dir = [...folders, `${name} (${k})`].join('/');
    usedDirs.set(dir, it);
    let n = 0;
    for (const id of it.doc.photoIds) {
      const blob = await fileBlob(id).catch(() => null);
      if (!blob) continue;
      const meta = await db.get('files', id).catch(() => null);
      const fromName = /\.([a-z0-9]{2,5})$/i.exec(meta?.name || '')?.[1];
      const ext = (MEDIA_EXT[blob.type] || fromName || 'jpg').toLowerCase();
      n++;
      entries.push({ name: `${dir}/${name}_${String(n).padStart(2, '0')}.${ext}`, blob, equip: dir });
    }
  }
  return entries;
}

export async function renderEquipment(view, ctx, params = new URLSearchParams()) {
  ctx.onTaskChanged = null;
  const editable = canEdit(ctx.project.id);
  const pdfs = ctx.sheets.filter(hasText).length;
  const token = (view.dataset.eqToken = String(Math.random()));
  const folderKey = `obraplan.equipFolder.${ctx.project.id}`;
  let savedFolder = '';
  try { savedFolder = sessionStorage.getItem(folderKey) || ''; } catch { /* sin almacenamiento */ }
  const state = { q: view.dataset.eqQ || '', status: view.dataset.eqStatus || '', folder: savedFolder };

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="sec-title">Equipos</h1>
        <p class="muted" id="eq-sub">Equipos escritos en los planos (UMA-01, VEX-02, FC-3…) con su estado en obra</p>
      </div>
      <div class="actions eq-actions">
        ${pdfs ? `<button class="btn" id="eq-ocr" data-ocr title="Leer los códigos dibujados como líneas en los planos PDF (p. ej. fuentes SHX de AutoCAD)">${icon('search', 18)} Buscar con OCR</button>` : ''}
        <button class="btn" id="eq-types" title="Prefijos de los códigos que se buscan en los planos">${icon('settings', 18)} Tipos</button>
        <button class="btn" id="eq-xlsx" title="Descargar la lista en Excel (.xlsx)">${icon('download', 18)} Excel</button>
        <button class="btn" id="eq-photos" title="Descargar las fotos de los equipos en un .zip, en carpetas por carpeta, subcarpeta y equipo">${icon('camera', 18)} Descargar fotos</button>
        ${editable ? `<button class="btn btn-primary" id="eq-add">${icon('plus', 18)} Añadir</button>` : ''}
      </div>
    </div>
    <div class="eq-progress hidden" id="eq-progress"><span>Leyendo el texto de los planos…</span><div class="eq-bar"><i></i></div></div>
    <div id="eq-body"></div>`;

  const progress = view.querySelector('#eq-progress');
  const showProgress = (done, total) => {
    if (token !== view.dataset.eqToken) return;
    progress.classList.toggle('hidden', !total || done >= total);
    progress.querySelector('span').textContent = `Leyendo el texto de los planos… ${done} de ${total}`;
    progress.querySelector('i').style.width = `${total ? (done / total) * 100 : 0}%`;
  };
  const progressTimer = setTimeout(() => progress.classList.remove('hidden'), 300); // solo si tarda
  let items;
  try {
    items = await loadItems(ctx, { onProgress: showProgress, isCancelled: () => token !== view.dataset.eqToken });
  } finally {
    clearTimeout(progressTimer);
  }
  if (token !== view.dataset.eqToken || !view.isConnected) return;
  progress.classList.add('hidden');
  const body = view.querySelector('#eq-body');
  let fresh = new Set(); // equipos que acaban de aparecer (se marcan un momento)

  // Lista general del proyecto o la de una carpeta principal (nº 169)
  const treeOf = () => folderTree(items);
  const current = () => {
    if (state.folder && !treeOf().some((t) => t.id === state.folder)) state.folder = ''; // la carpeta ya no tiene equipos
    return inFolder(items, state.folder);
  };
  const draw = () => {
    const q = state.q.trim().toUpperCase();
    const tree = treeOf();
    const showTabs = tree.some((t) => t.id !== ROOT);
    const all = current();
    const shown = all.filter((it) => (!state.status || statusOfItem(it).id === state.status)
      && (!q || it.display.toUpperCase().includes(q) || (it.doc?.name || '').toUpperCase().includes(q) || typeLabel(it.prefix).toUpperCase().includes(q)));
    const counts = Object.fromEntries(EQUIP_STATUS.map((s) => [s.id, all.filter((it) => statusOfItem(it).id === s.id).length]));
    const running = counts.running || 0;
    view.querySelector('#eq-sub').textContent = items.length
      ? `${state.folder ? `${folderName(state.folder)} · ` : ''}${plural(all.length, 'equipo', 'equipos')} · ${running} en marcha (${all.length ? Math.round((running / all.length) * 100) : 0} %)`
      : 'Equipos escritos en los planos (UMA-01, VEX-02, FC-3…) con su estado en obra';
    if (!items.length) {
      body.innerHTML = `
        <div class="empty eq-empty">
          <div class="trash-empty-ico">${icon('fan', 44)}</div>
          <h2>${pdfs ? 'No se encontraron equipos en los planos' : 'Aún no hay planos PDF'}</h2>
          <p class="muted">${pdfs
            ? `Se buscan códigos como <strong>UMA-01</strong>, <strong>VEX-02</strong> o <strong>TG-1</strong> en el texto de ${plural(pdfs, 'plano PDF', 'planos PDF')}. Si tus equipos usan otros prefijos, añádelos en «Tipos».`
            : 'Sube los planos en PDF: la app leerá los códigos de los equipos (UMA-01, VEX-02…) y armará la lista sola. Los planos que son imágenes no tienen texto.'}</p>
          <div class="row-gap eq-empty-actions">
            ${pdfs ? `<button class="btn btn-primary" data-ocr>${icon('search', 18)} Reconocer texto dibujado (OCR)</button>` : ''}
            ${editable ? `<button class="btn" data-add-empty>${icon('plus', 18)} Añadir un equipo a mano</button>` : ''}
          </div>
          ${pdfs ? '<p class="muted small">Si los rótulos de tus planos están dibujados como líneas (p. ej. fuentes SHX de AutoCAD), el OCR los lee.</p>' : ''}
        </div>`;
      body.querySelector('[data-add-empty]')?.addEventListener('click', addDialog);
      body.querySelector('[data-ocr]')?.addEventListener('click', ocr);
      return;
    }
    const groups = new Map();
    for (const it of shown) {
      const label = typeLabel(it.prefix);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(it);
    }
    body.innerHTML = `
      ${showTabs ? `<button type="button" class="eq-folder-btn${state.folder ? ' picked' : ''}" data-folder-menu aria-haspopup="listbox" aria-expanded="false">
        <span class="eqf-ico">${icon(state.folder ? 'folder' : 'layers', 18)}</span>
        <span class="eqf-label"><small>Carpeta</small><span>${esc(state.folder ? folderName(state.folder) : 'Todo el proyecto')}</span></span>
        <b>${all.length}</b><span class="eqf-chev">${icon('chevronDown', 18)}</span>
      </button>` : ''}
      <div class="eq-summary" role="group" aria-label="Estado de los equipos">
        <div class="eq-stack" aria-hidden="true">${EQUIP_STATUS.map((s) => counts[s.id] ? `<i style="--c:${s.color};flex:${counts[s.id]}"></i>` : '').join('')}</div>
        <div class="eq-filters">
          <button type="button" class="eq-filter ${state.status ? '' : 'active'}" data-status="">Todos <b>${all.length}</b></button>
          ${EQUIP_STATUS.map((s) => `<button type="button" class="eq-filter ${state.status === s.id ? 'active' : ''}" data-status="${s.id}" style="--c:${s.color}"><span class="eq-dot"></span>${s.label} <b>${counts[s.id]}</b></button>`).join('')}
        </div>
      </div>
      <label class="searchbar eq-search">${icon('search', 20)}<input type="search" id="eq-q" placeholder="Buscar equipo, tipo o descripción" value="${esc(state.q)}" /></label>
      <div class="eq-list">
        ${shown.length ? [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([label, list]) => `
          <section class="eq-group">
            <h3>${esc(label)} <span class="muted">${list.length}</span></h3>
            ${list.map((it, i) => {
              const st = statusOfItem(it);
              // Su carpeta: en la lista general y, dentro de una carpeta, si el mismo código sale también en otra subcarpeta (nº 172)
              const twin = it.scope && shown.some((x) => x !== it && x.key === it.key);
              const where = (showTabs && !state.folder) || twin ? (it.scope ? folderName(it.scope) : it.places.length ? topsOf(it).map(folderName).join(', ') : '') : '';
              const bits = [it.doc?.name, where, it.places.length ? plural(it.places.length, 'plano', 'planos') : 'añadido a mano', it.doc?.photoIds?.length ? plural(it.doc.photoIds.length, 'foto', 'fotos') : ''].filter(Boolean);
              return `<button type="button" class="eq-row${fresh.has(ident(it)) ? ' eq-new' : ''}" data-eq="${esc(it.id)}" style="--i:${i};--c:${st.color}">
                <span class="eq-code">${esc(it.display)}</span>
                <span class="eq-info">${esc(bits.join(' · '))}</span>
                <span class="eq-pill">${st.label}</span>
              </button>`;
            }).join('')}
          </section>`).join('') : `<p class="muted eq-none">${all.length ? 'Ningún equipo coincide con la búsqueda.' : 'No hay equipos en esta carpeta.'}</p>`}
      </div>
      ${items.dismissed?.length ? `<p class="muted small eq-dismissed-hint">${plural(items.dismissed.length, 'lectura descartada', 'lecturas descartadas')}.
        <button type="button" class="btn btn-sm" data-dismissed>Ver y recuperar</button></p>` : ''}
`;
    const input = body.querySelector('#eq-q');
    input.addEventListener('input', () => {
      state.q = view.dataset.eqQ = input.value;
      const pos = input.selectionStart;
      draw();
      const again = body.querySelector('#eq-q');
      again.focus();
      again.setSelectionRange(pos, pos);
    });
    body.querySelector('[data-dismissed]')?.addEventListener('click', dismissedDialog);
    body.querySelector('[data-folder-menu]')?.addEventListener('click', (e) => folderMenu(e.currentTarget));
    body.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => {
      state.status = view.dataset.eqStatus = b.dataset.status;
      draw();
    }));
    body.querySelectorAll('[data-eq]').forEach((b) => b.addEventListener('click', () => {
      const it = items.find((x) => x.id === b.dataset.eq);
      if (it) openEquipDialog(ctx, it, { onChange: (doc, { renamed } = {}) => { it.doc = doc; renamed ? refresh() : draw(); }, onRemove: () => refresh() });
    }));
  };
  draw();
  // Al volver de un plano abierto desde la ficha (nº 162): `?open=<clave>` reabre esa ficha. Se quita de la dirección para que
  // recargar o volver otra vez no la abra de nuevo.
  const reopen = params.get('open');
  if (reopen) {
    history.replaceState(null, '', `#/p/${ctx.project.id}/equipment`);
    const it = items.find((x) => x.id === reopen) || items.find((x) => x.key === reopen || x.aliasKey === reopen || (x.merged || []).includes(reopen));
    if (it) {
      body.querySelector(`[data-eq="${CSS.escape(it.id)}"]`)?.scrollIntoView({ block: 'center' });
      openEquipDialog(ctx, it, { onChange: (doc, { renamed } = {}) => { it.doc = doc; renamed ? refresh() : draw(); }, onRemove: () => refresh() });
    }
  }

  // Desplegable de carpetas y subcarpetas (nº 170): «Todo el proyecto» y el árbol de carpetas con equipos, con buscador si son muchas
  function folderMenu(btn) {
    const tree = treeOf();
    const row = (id, name, depth, count, ico) => `<button type="button" class="eqf-item${state.folder === id ? ' current' : ''}" role="option"
        aria-selected="${state.folder === id}" data-folder="${esc(id)}" data-name="${esc(folderName(id || ROOT).toLowerCase())}" style="--d:${depth}">
        <span class="eqf-ico">${icon(ico, 18)}</span><span class="eqf-name">${esc(name)}</span><b>${count}</b>
        ${state.folder === id ? `<span class="sp-check">${icon('check', 16)}</span>` : ''}</button>`;
    const wrap = document.createElement('div');
    wrap.className = 'sheet-picker-wrap eqf-wrap';
    wrap.innerHTML = `<div class="sheet-picker eqf-menu" role="listbox" aria-label="Carpetas">
        ${tree.length > 8 ? `<label class="sp-search">${icon('search', 16)}<input type="search" placeholder="Buscar carpeta" aria-label="Buscar carpeta" /></label>` : ''}
        <div class="sp-list">${row('', 'Todo el proyecto', 0, items.length, 'layers')}
          ${tree.map((t) => row(t.id, t.name, t.depth, t.count, 'folder')).join('')}<p class="sp-empty hidden">Ninguna carpeta coincide</p></div>
      </div>`;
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
      const item = e.target.closest('[data-folder]');
      if (item) {
        state.folder = item.dataset.folder;
        try { sessionStorage.setItem(folderKey, state.folder); } catch { /* sin almacenamiento */ }
        draw();
      }
      if (item || e.target === wrap) close();
    });
    trackOverlay(wrap, close);
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    listenWhile(wrap, document, 'keydown', onKey);
    panel.querySelector('.eqf-item.current')?.scrollIntoView({ block: 'center' });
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

  // En tiempo real (nº 155): mientras el OCR trabaja avisa cada pocos segundos con lo encontrado y la lista se rehace sola,
  // sin repetir la entrada animada ni perder lo que se escribe en el buscador; los equipos nuevos se marcan un momento
  let busy = false, again = false;
  async function refresh() {
    if (busy) return void (again = true);
    busy = true;
    try {
      const before = new Set(items.map(ident));
      const next = await loadItems(ctx);
      if (token !== view.dataset.eqToken || !view.isConnected) return;
      items = next;
      fresh = new Set(next.map(ident).filter((k) => !before.has(k)));
      const q = document.activeElement?.id === 'eq-q' ? document.activeElement : null;
      const pos = q?.selectionStart;
      body.classList.add('eq-live');
      draw();
      if (q) {
        const input = body.querySelector('#eq-q');
        input.focus();
        input.setSelectionRange(pos, pos);
      }
    } catch (err) {
      logError('Equipos: actualizar')(err);
    } finally {
      busy = false;
      if (again) {
        again = false;
        refresh();
      }
    }
  }
  const onOcr = () => {
    if (token !== view.dataset.eqToken) return;
    refresh();
  };
  listenWhile(body, window, 'obraplan:ocr', onOcr); // se suelta al salir de Equipos (nº 177)

  // Lecturas descartadas (nº 158): lista con «Recuperar» para devolver cada una a la lista de equipos
  function dismissedDialog() {
    const { el, close } = modal({ title: 'Lecturas descartadas', body: '<div id="eq-dis"></div>' });
    const box = el.querySelector('#eq-dis');
    const paint = () => {
      const list = items.dismissed || [];
      if (!list.length) return close();
      box.innerHTML = `<p class="muted small">Códigos que quitaste de la lista porque el OCR o el plano los leyó mal. Siguen sin salir aunque se vuelva a reconocer el plano.</p>
        <div class="eq-dis-list">${list.map((it) => `<div class="eq-dis-row"><span class="eq-code">${esc(it.display)}</span>
          <small class="muted">${it.places.length ? plural(it.places.length, 'plano', 'planos') : ''}</small>
          ${editable ? `<button type="button" class="btn btn-sm" data-restore="${esc(it.id)}">${icon('restore', 16)} Recuperar</button>` : ''}</div>`).join('')}</div>`;
      box.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
        const it = list.find((x) => x.id === b.dataset.restore);
        if (!it) return;
        b.disabled = true;
        await saveItem(ctx, it, { dismissed: null }).catch(logError('Equipos: recuperar'));
        await refresh();
        paint();
      }));
    };
    paint();
  }

  // Reconocer el texto dibujado de los planos (nº 142); la lista se va completando con los avisos del OCR
  function ocr() {
    ocrDialog(ctx, null, { onFinish: () => view.isConnected && view.dataset.eqToken === token && refresh() });
  }

  function addDialog() {
    const { el } = modal({
      title: 'Añadir equipo',
      body: `
        <label>Código <input name="code" required placeholder="p. ej. UMA-05 o VI-OCU" autocomplete="off" /></label>
        <label>Descripción <input name="name" placeholder="p. ej. UMA de oficinas, 5.000 m³/h" /></label>
        <p class="muted small">Úsalo para equipos que no están escritos en ningún plano PDF.</p>`,
      submitLabel: 'Añadir',
      onSubmit: async (v, form) => {
        const code = parseCode(v.code);
        if (!code) {
          const input = form.querySelector('[name=code]');
          input.classList.add('invalid');
          toast('Escribe un código de letras (y números si los tiene), como UMA-05 o VI-OCU', 'warn');
          return false;
        }
        const existing = items.find((it) => it.key === code.key);
        if (existing) {
          setTimeout(() => openEquipDialog(ctx, existing, { onChange: (doc) => { existing.doc = doc; draw(); } }), 220);
          return;
        }
        const doc = await saveEquip(ctx.project.id, code.key, { name: v.name.trim(), display: code.display, manual: true });
        const it = { key: code.key, prefix: code.prefix, display: code.display, places: [], doc, scope: null, id: code.key };
        items = [...items, it].sort((a, b) => byCode(a.display, b.display));
        draw();
      },
    });
    el.querySelector('[name=code]').addEventListener('input', (e) => e.target.classList.remove('invalid'));
  }
  view.querySelector('#eq-add')?.addEventListener('click', addDialog);
  view.querySelector('#eq-ocr')?.addEventListener('click', ocr);

  // Tipos que se buscan (nº 148): cada prefijo es una etiqueta que se quita con ✕ y se añade con el campo de abajo; todo se guarda
  // al momento (antes había que pulsar «Guardar» con el teclado abierto y en el teléfono ese toque se podía perder).
  view.querySelector('#eq-types').addEventListener('click', () => {
    const before = equipPrefixes().join(',');
    let list = equipPrefixes();
    let box;
    const say = (msg, type = '') => {
      const el = box.querySelector('[data-msg]');
      el.textContent = msg;
      el.className = `small eq-prefix-msg ${type}`;
    };
    const draw = () => {
      box.querySelector('[data-chips]').innerHTML = list.length
        ? list.map((p) => `
        <span class="chip active eq-prefix" style="--c:var(--accent)" title="${esc(typeLabel(p))}">${esc(p)}
          <button type="button" class="eq-prefix-x" data-remove="${esc(p)}" aria-label="Quitar ${esc(p)}">✕</button></span>`).join('')
        : '<p class="muted small eq-prefix-empty">La lista está vacía: no se busca ningún equipo en los planos. Escribe arriba tus prefijos y pulsa «Añadir».</p>';
      box.querySelector('[data-count]').textContent = `${list.length} ${list.length === 1 ? 'prefijo' : 'prefijos'}`;
      const clear = box.querySelector('[data-clear]');
      if (clear) clear.disabled = !list.length;
    };
    const save = () => {
      list = setEquipPrefixes(list);
      draw();
    };
    // Añade lo escrito (uno o varios separados por comas o espacios). Si se escribe un código entero se toma su prefijo.
    const addTyped = () => {
      const input = box.querySelector('[name=newprefix]');
      const words = input.value.split(/[\s,;]+/).filter(Boolean);
      if (!words.length) return false;
      const added = [], already = [], wrong = [];
      for (const w of words) {
        const p = cleanPrefix(w);
        if (!p) wrong.push(w);
        else if (list.includes(p) || added.includes(p)) already.push(p === w.toUpperCase() ? p : `${p} (de ${w})`);
        else added.push(p);
      }
      list = [...list, ...added];
      save();
      input.value = '';
      const parts = [];
      if (added.length) parts.push(`Añadido: ${added.join(', ')}`);
      if (already.length) parts.push(`ya estaba: ${already.join(', ')}`);
      if (wrong.length) parts.push(`sin letras, no vale: ${wrong.join(', ')}`);
      const msg = parts.join(' · ').replace(/^./, (c) => c.toUpperCase());
      say(msg, added.length ? 'ok' : 'warn');
      if (added.length) countFound(added, msg);
      return true;
    };
    // Cuántos equipos de los prefijos añadidos hay ya en los planos, con el texto que la app guardó al leerlos (y el del OCR):
    // no hace falta volver a escanear. La lista se rehace con ellos al cerrar la ventana.
    let countRun = 0;
    const countFound = async (added, msg) => {
      const run = ++countRun;
      const found = await scanEquipment(ctx.sheets, { prefixes: added }).catch(() => null);
      if (!found || run !== countRun || !box?.isConnected) return;
      const n = found.size;
      say(`${msg} · ${n ? `${plural(n, 'equipo encontrado', 'equipos encontrados')} en los planos` : 'aún no aparece en los planos'}`, n ? 'ok' : 'warn');
    };
    modal({
      title: 'Tipos de equipos que se buscan',
      submitLabel: 'Listo',
      body: `
        <p class="muted small">Prefijos de los códigos escritos en los planos. Se busca el prefijo seguido de un número
          (con o sin guion): <strong>UMA-01</strong>, <strong>VEX 2</strong>, <strong>FC-3A</strong>, <strong>VE-SAN2</strong>.
          Los cambios se guardan al momento y la lista se actualiza con el texto ya leído de los planos (también el del OCR), sin volver a escanearlos.</p>
        <div class="eq-prefix-add">
          <input name="newprefix" placeholder="Nuevo prefijo, p. ej. SPLIT" autocomplete="off" autocapitalize="characters" enterkeyhint="done" />
          <button type="button" class="btn btn-primary" data-add>Añadir</button>
        </div>
        <p data-msg class="small eq-prefix-msg" aria-live="polite"></p>
        <div class="eq-prefix-head"><strong data-count></strong>
          <button type="button" class="btn btn-sm" data-reset>Volver a los de siempre</button></div>
        <div class="eq-prefix-chips" data-chips></div>`,
      onOpen: (el) => {
        box = el;
        el.querySelector('.modal-foot [data-close]')?.remove(); // todo se guarda al momento: no hay nada que cancelar
        draw();
        el.querySelector('[data-add]').addEventListener('click', () => {
          if (!addTyped()) say('Escribe un prefijo, por ejemplo SPLIT', 'warn');
          el.querySelector('[name=newprefix]').focus();
        });
        el.querySelector('[name=newprefix]').addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault(); // Intro añade, no cierra la ventana
          addTyped();
        });
        el.querySelector('[data-chips]').addEventListener('click', (e) => {
          const p = e.target.closest('[data-remove]')?.dataset.remove;
          if (!p) return;
          list = list.filter((x) => x !== p);
          save();
          say(`Quitado: ${p}`, 'ok');
        });
        // Limpiar todo (nº 176): deja la lista vacía para empezar con los prefijos propios; «Deshacer» la recupera
        const foot = el.querySelector('.modal-foot');
        foot.insertAdjacentHTML('afterbegin', `<button type="button" class="btn eq-prefix-clear" data-clear>${icon('trash')} Limpiar todo</button>`);
        foot.querySelector('[data-clear]').addEventListener('click', () => {
          if (!list.length) return;
          const prev = list;
          list = [];
          save();
          say(`Lista vacía (se quitaron ${plural(prev.length, 'prefijo', 'prefijos')}). `, 'warn');
          const msg = el.querySelector('[data-msg]');
          msg.insertAdjacentHTML('beforeend', '<button type="button" class="eq-prefix-undo" data-undo-clear>Deshacer</button>');
          msg.querySelector('[data-undo-clear]').addEventListener('click', () => {
            list = prev;
            save();
            say('Lista recuperada', 'ok');
          });
          el.querySelector('[name=newprefix]').focus();
        });
        draw();
        el.querySelector('[data-reset]').addEventListener('click', () => {
          list = Object.keys(EQUIP_TYPES);
          save();
          say('Vuelve a la lista de siempre', 'ok');
        });
        // En el teléfono no se abre el teclado solo (taparía la lista)
        if (matchMedia('(pointer: coarse)').matches) setTimeout(() => el.contains(document.activeElement) && document.activeElement.blur(), 60);
      },
      onSubmit: () => {
        addTyped(); // lo escrito sin pulsar «Añadir» también vale
      },
      onClose: () => {
        if (box?.querySelector('[name=newprefix]').value.trim()) addTyped();
        if (equipPrefixes().join(',') !== before) renderEquipment(view, ctx).catch(logError('Equipos'));
      },
    });
  });

  // Fotos (nº 174): un .zip con una carpeta por carpeta/subcarpeta de los planos y, dentro, una por equipo con sus fotos
  view.querySelector('#eq-photos').addEventListener('click', async () => {
    const list = current().filter((it) => it.doc?.photoIds?.length);
    if (!list.length) {
      toast(state.folder ? 'Ningún equipo de esta carpeta tiene fotos' : 'Ningún equipo tiene fotos todavía', 'warn');
      return;
    }
    const code = fileSafe(ctx.project.code || ctx.project.name || 'proyecto');
    const part = state.folder ? `-${fileSafe(folderName(state.folder))}` : '';
    const prog = progressToast('Fotos de los equipos', 'Preparando…');
    try {
      const entries = await equipmentPhotoEntries(list);
      if (!entries.length) {
        prog.fail('No se encontraron los archivos de las fotos en este dispositivo');
        return;
      }
      const zip = await blobZip(entries, (i, n, frac) => prog.update(i < n ? `Foto ${i + 1} de ${n}` : 'Guardando…', frac));
      download(`Fotos-equipos-${code}${part}-${new Date().toISOString().slice(0, 10)}.zip`, zip);
      prog.done(`${plural(entries.length, 'foto', 'fotos')} de ${plural(new Set(entries.map((e) => e.equip)).size, 'equipo', 'equipos')}`, 'Fotos descargadas');
    } catch (err) {
      logError('Equipos: fotos')(err);
      prog.fail('No se pudo crear el archivo con las fotos');
    }
  });

  // Excel (nº 164): hoja «Equipos» con todos los datos y hoja «Resumen» por tipo y estado (antes era un CSV)
  view.querySelector('#eq-xlsx').addEventListener('click', () => {
    try {
      // Se descarga lo que se ve: todo el proyecto o solo la carpeta elegida
      const list = current();
      const blob = equipmentWorkbook(ctx, list, { folder: state.folder ? folderName(state.folder) : '' });
      const code = fileSafe(ctx.project.code || ctx.project.name || 'proyecto');
      const part = state.folder ? `-${fileSafe(folderName(state.folder))}` : '';
      download(`Equipos-${code}${part}-${new Date().toISOString().slice(0, 10)}.xlsx`, blob);
    } catch (err) {
      logError('Equipos: Excel')(err);
      toast('No se pudo crear el archivo de Excel', 'error');
    }
  });
}

/** Libro de Excel de los equipos (nº 164): hoja «Equipos» (una fila por equipo) y hoja «Resumen» (tipos × estados). */
export function equipmentWorkbook(ctx, items, { folder = '' } = {}) {
  const when = (t) => (t ? new Date(t) : null);
  // Carpeta y subcarpetas en columnas separadas (nº 171): «Carpeta», «Subcarpeta», «Subcarpeta 2»… tantas como niveles haya.
  // Un equipo que está en planos de varias carpetas lleva una línea por carpeta en cada columna (alineadas).
  const levels = Math.max(1, ...items.flatMap((it) => foldersOf(it).map((f) => (f === ROOT ? 1 : f.split('/').length))));
  const levelHeaders = Array.from({ length: levels }, (_, i) => (i === 0 ? 'Carpeta' : i === 1 ? 'Subcarpeta' : `Subcarpeta ${i}`));
  const partsOf = (f) => (f === ROOT ? ['Sin carpeta'] : f.split('/'));
  const folderCells = (it) => {
    const fs = foldersOf(it).map(partsOf);
    return levelHeaders.map((_, i) => (fs.some((p) => p[i]) ? fs.map((p) => p[i] || '').join('\n') : ''));
  };
  const equipos = {
    name: 'Equipos',
    columns: [
      { header: 'Código', width: 16 }, { header: 'Tipo', width: 26 }, { header: 'Estado', width: 12 },
      ...levelHeaders.map((header) => ({ header, width: 20, wrap: true })), { header: 'Descripción', width: 32, wrap: true }, { header: 'Notas', width: 40, wrap: true },
      { header: 'Nº de planos', width: 12 }, { header: 'Planos', width: 48, wrap: true }, { header: 'Ubicado a mano', width: 15 },
      { header: 'Fotos y vídeos', width: 14 }, { header: 'Origen', width: 14 }, { header: 'Leído en el plano como', width: 22 },
      { header: 'Actualizado', width: 17 }, { header: 'Actualizado por', width: 20 },
    ],
    rows: items.map((it) => {
      const sheets = it.places.map((p) => sheetLabel(p.sheet) + (p.manualOnly ? ' (ubicado a mano)' : ''));
      return [
        it.display, typeLabel(it.prefix), statusOfItem(it).label, ...folderCells(it), it.doc?.name || '', it.doc?.notes || '',
        it.places.length, sheets.join('\n'), it.places.some((p) => p.pin), it.doc?.photoIds?.length || 0,
        it.places.some((p) => !p.manualOnly) ? 'Planos' : 'Añadido a mano', it.readAs || '',
        when(it.doc?.updatedAt), it.doc?.editedBy || '',
      ];
    }),
  };
  // Resumen: cuántos equipos de cada tipo hay en cada estado
  const types = [...new Set(items.map((it) => typeLabel(it.prefix)))].sort((a, b) => a.localeCompare(b, 'es'));
  const count = (type, st) => items.filter((it) => typeLabel(it.prefix) === type && (!st || statusOfItem(it).id === st)).length;
  const resumen = {
    name: 'Resumen',
    columns: [{ header: 'Tipo', width: 30 }, ...EQUIP_STATUS.map((s) => ({ header: s.label, width: 13 })), { header: 'Total', width: 10 }],
    rows: [
      ...types.map((t) => [t, ...EQUIP_STATUS.map((s) => count(t, s.id)), count(t)]),
      ['TOTAL', ...EQUIP_STATUS.map((s) => items.filter((it) => statusOfItem(it).id === s.id).length), items.length],
    ],
  };
  // Resumen por carpeta y subcarpeta (solo en la lista de todo el proyecto y si hay más de una)
  const tree = folderTree(items);
  const sheetsOut = [equipos, resumen];
  if (!folder && tree.length > 1) {
    const sub = (f) => inFolder(items, f.id);
    sheetsOut.push({
      name: 'Por carpeta',
      columns: [...levelHeaders.map((header) => ({ header, width: 22 })), ...EQUIP_STATUS.map((s) => ({ header: s.label, width: 13 })), { header: 'Total', width: 10 }],
      rows: tree.map((f) => [...levelHeaders.map((_, i) => (i === f.depth ? f.name : i < f.depth ? partsOf(f.id)[i] : '')), ...EQUIP_STATUS.map((s) => sub(f).filter((it) => statusOfItem(it).id === s.id).length), f.count]),
    });
  }
  return buildXlsx(sheetsOut, { title: `Equipos · ${ctx.project.name || ''}${folder ? ` · ${folder}` : ''}` });
}

/**
 * Ficha de un equipo: estado, descripción, notas, fotos y los planos donde aparece.
 * `item` = { key, prefix, display, places: [{ sheet, text, count }], doc }.
 */
export async function openEquipDialog(ctx, item, { onChange = () => {}, onRemove = () => {} } = {}) {
  const editable = canEdit(ctx.project.id);
  let doc = item.doc;
  // Abierta desde la pantalla Equipos (no desde el visor): al ir a un plano, Atrás vuelve a esta ficha
  const fromList = location.hash.split('?')[0] === `#/p/${ctx.project.id}/equipment`;
  const backHash = `#/p/${ctx.project.id}/equipment?open=${encodeURIComponent(item.id || item.key)}`;
  // En cola: dos cambios seguidos (estado y descripción) no deben crear dos documentos del mismo equipo
  let queue = Promise.resolve();
  const save = (patch) => (queue = queue.then(async () => {
    doc = await saveItem(ctx, item.source || item, { display: item.readAs || item.display, ...patch }, doc);
    item.doc = doc;
    onChange(doc);
  }).catch(logError('Equipos: guardar')));
  const { el, close } = modal({ title: item.display, body: '<div class="eq-detail" id="eq-detail"></div>' });
  const box = el.querySelector('#eq-detail');

  const paint = async () => {
    const st = equipStatus(doc?.status);
    const media = await mediaList(doc?.photoIds || []);
    box.innerHTML = `
      <p class="muted eq-type">${esc(typeLabel(item.prefix))}${item.scope && item.scope !== ROOT ? ` · ${icon('folder', 14)} ${esc(folderName(item.scope))}` : ''}</p>
      ${editable ? `<label>Nombre del equipo <input id="eq-code" value="${esc(item.display)}" autocomplete="off" autocapitalize="characters" spellcheck="false" /></label>
      <p class="muted small eq-code-hint">${item.readAs
        ? `Corregido a mano. En el plano se leyó «${esc(item.readAs)}». <button type="button" class="btn-link" data-code-reset>Volver al leído</button>`
        : 'Si el OCR lo leyó mal, corrígelo aquí. Si lo cambias al nombre de otro equipo de la lista, se juntan en uno.'}</p>` : ''}
      <div class="eq-status" role="radiogroup" aria-label="Estado del equipo">
        ${EQUIP_STATUS.map((s) => `<button type="button" role="radio" aria-checked="${s.id === st.id}" class="${s.id === st.id ? 'active' : ''}" data-set="${s.id}" style="--c:${s.color}" ${editable ? '' : 'disabled'}>${s.label}</button>`).join('')}
      </div>
      <label>Descripción <input id="eq-name" value="${esc(doc?.name || '')}" placeholder="p. ej. UMA de oficinas, 5.000 m³/h" ${editable ? '' : 'readonly'} /></label>
      <label>Notas <textarea id="eq-notes" rows="3" placeholder="Marca, modelo, serie, observaciones…" ${editable ? '' : 'readonly'}>${esc(doc?.notes || '')}</textarea></label>
      <div class="eq-section-head"><h4>Fotos</h4>${editable ? `<button type="button" class="btn btn-sm" data-photo-add>${icon('camera', 16)} Añadir</button>` : ''}</div>
      ${media.length ? `<div class="photos eq-photos">${media.map((m, i) => `<div class="photo${m.video ? ' is-video' : ''}">${mediaThumb(m, `data-photo="${i}"`, `Foto ${i + 1} de ${esc(item.display)}`)}
        ${editable ? `<button type="button" class="photo-del" data-photo-del="${esc(m.id)}" aria-label="Quitar esta foto">✕</button>` : ''}</div>`).join('')}</div>` : '<p class="muted small">Sin fotos.</p>'}
      <div class="eq-section-head"><h4>En los planos</h4>${editable ? `<button type="button" class="btn btn-sm" data-pin-add>${icon('pin', 16)} Ubicar en un plano</button>` : ''}</div>
      ${item.places.length ? `<div class="eq-places">${item.places.map((p) => `
        <div class="eq-place-row">
          <a class="eq-place" data-go-plan href="#/p/${ctx.project.id}/plans/${p.sheet.id}?${p.manualOnly ? `equip=${encodeURIComponent(item.id || item.key)}` : `find=${encodeURIComponent(p.text)}`}${fromList ? `&back=${encodeURIComponent(backHash)}` : ''}">
            ${icon(p.pin ? 'pin' : 'plans', 18)}<span>${esc(sheetLabel(p.sheet))}</span><small class="muted">${p.manualOnly ? 'ubicado a mano' : p.count > 1 ? `${p.count} veces` : ''}</small>${icon('back', 16)}
          </a>
          ${editable && p.pin ? `<button type="button" class="icon-btn icon-btn-sm" data-pin-del="${esc(p.sheet.id)}" aria-label="Quitar la ubicación en ${esc(sheetLabel(p.sheet))}" title="Quitar la ubicación">✕</button>` : ''}
        </div>`).join('')}</div>` : `<p class="muted small">No aparece escrito en ningún plano PDF.${editable ? ' Pulsa «Ubicar en un plano» para marcar dónde está.' : ''}</p>`}
      ${doc?.updatedAt ? `<p class="muted small eq-stamp">Actualizado ${esc(fmtDateTime(doc.updatedAt))}${doc.editedBy ? ` por ${esc(doc.editedBy)}` : ''}</p>` : ''}
      ${editable && doc?.manual && !item.places.some((pl) => !pl.manualOnly) ? `<button type="button" class="btn btn-sm btn-danger" data-remove>${icon('trash', 16)} Eliminar este equipo</button>` : ''}
      ${editable && item.places.some((pl) => !pl.manualOnly) ? `<div class="eq-discard"><button type="button" class="btn btn-sm btn-danger" data-discard>${icon('trash', 16)} Quitar de la lista (lectura equivocada)</button>
        <small class="muted">Para códigos que el OCR leyó mal o que no son un equipo. No cambia el plano; se puede recuperar.</small></div>` : ''}`;

    // El estado solo cambia sus botones (repintar la ficha perdería lo que se esté escribiendo)
    box.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', async () => {
      box.querySelectorAll('[data-set]').forEach((x) => {
        x.classList.toggle('active', x === b);
        x.setAttribute('aria-checked', String(x === b));
      });
      await save({ status: b.dataset.set });
    }));
    // Corregir el nombre (nº 156): se guarda como `alias`; la lista se rehace (y se junta con otro equipo si se llama igual)
    const code = box.querySelector('#eq-code');
    const rename = (text) => {
      const fixed = text ? parseCode(text) : null;
      if (text && !fixed) {
        code.classList.add('invalid');
        toast('Escribe un nombre de letras (y números si los tiene), como VE-OCU o UMA-05', 'warn');
        return;
      }
      code?.classList.remove('invalid');
      const original = item.readAs || item.display;
      const alias = !fixed || fixed.key === (parseCode(original)?.key ?? item.key) ? '' : fixed.display;
      if ((doc?.alias || '') === alias) return;
      queue = queue.then(async () => {
        doc = await saveItem(ctx, item.source || item, { display: original, alias }, doc);
        item.doc = doc;
        if (alias) item.readAs = original;
        else delete item.readAs;
        item.display = alias || original;
        el.querySelector('.modal-head h2').textContent = item.display;
        onChange(doc, { renamed: true });
        paint();
      }).catch(logError('Equipos: renombrar'));
    };
    code?.addEventListener('change', () => rename(code.value.trim()));
    code?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      code.blur(); // dispara «change»
    });
    box.querySelector('[data-code-reset]')?.addEventListener('click', () => rename(''));
    const name = box.querySelector('#eq-name');
    const notes = box.querySelector('#eq-notes');
    name.addEventListener('change', () => save({ name: name.value.trim() }));
    notes.addEventListener('change', () => save({ notes: notes.value.trim() }));
    box.querySelector('[data-photo-add]')?.addEventListener('click', async () => {
      const files = await choosePhotos({ title: `Fotos de ${item.display}`, video: true });
      if (!files.length) return;
      const ids = await savePhotos(ctx.project.id, files);
      if (ids.length < files.length) toast(`${files.length - ids.length} archivo(s) no se pudieron leer`, 'error');
      if (!ids.length) return;
      await save({ photoIds: [...(doc?.photoIds || []), ...ids] });
      paint();
    });
    box.querySelectorAll('[data-photo]').forEach((img) => img.addEventListener('click', () =>
      openEquipPhoto(ctx, item, doc.photoIds[Number(img.dataset.photo)], Number(img.dataset.photo), editable, img.tagName === 'VIDEO')));
    box.querySelectorAll('[data-photo-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog('¿Quitar esta foto del equipo? Se eliminará del dispositivo.'))) return;
      await save({ photoIds: doc.photoIds.filter((id) => id !== b.dataset.photoDel) });
      await queue;
      // La foto puede seguir en el equipo del mismo código de otra carpeta (copiado de un documento compartido, nº 172)
      const others = [...(await equipDocs(ctx.project.id)).values()].some((d) => d.id !== doc.id && (d.photoIds || []).includes(b.dataset.photoDel));
      if (!others) await deleteFile(b.dataset.photoDel).catch(logError('Equipos: borrar foto'));
      paint();
    }));
    // Ubicar en un plano (nº 161): se elige el plano y en el visor se toca el punto (`?placeEquip=`)
    // Ir al plano desde la ficha (nº 162): la entrada actual del historial pasa a ser «Equipos con esta ficha abierta», así
    // Atrás (del teléfono o la ← del visor, por `back=`) vuelve aquí en vez de a la lista de planos
    if (fromList) box.querySelectorAll('[data-go-plan]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      history.replaceState(null, '', backHash);
      location.hash = a.getAttribute('href');
    }));
    box.querySelector('[data-pin-add]')?.addEventListener('click', () => pickSheetForEquip(ctx, item, close));
    box.querySelectorAll('[data-pin-del]').forEach((b) => b.addEventListener('click', async () => {
      const pins = (doc?.pins || []).filter((pin) => pin.sheetId !== b.dataset.pinDel);
      await save({ pins });
      await queue;
      item.places = item.places.filter((pl) => !(pl.manualOnly && pl.sheet.id === b.dataset.pinDel)).map((pl) => (pl.sheet.id === b.dataset.pinDel ? { ...pl, pin: null } : pl));
      onChange(doc, { renamed: true });
      paint();
    }));
    box.querySelector('[data-discard]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`¿Quitar «${item.display}» de la lista de equipos? Es para lecturas equivocadas: no volverá a salir aunque se reconozca el plano otra vez. Podrás recuperarlo en «Lecturas descartadas».`, { okLabel: 'Quitar' }))) return;
      await save({ dismissed: Date.now() });
      await queue;
      toast(`${item.display} quitado de la lista`, 'info', { important: true });
      onRemove();
      close();
    });
    box.querySelector('[data-remove]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`¿Eliminar ${item.display} de la lista de equipos?`))) return;
      await save({ trashedAt: Date.now() });
      toast(`${item.display} eliminado`, 'info');
      onRemove();
      close();
    });
  };
  await paint();
  // En el teléfono no se abre el teclado solo al ver la ficha (las ventanas ponen el cursor en el primer campo)
  if (matchMedia('(pointer: coarse)').matches) setTimeout(() => box.contains(document.activeElement) && document.activeElement.blur(), 60);
}

/** Desde el visor: abre la ficha del equipo con este código (busca en qué planos más aparece). */
export async function openEquipByKey(ctx, key, sheet = null) {
  const items = await loadItems(ctx);
  const match = (it) => it.id === key || it.key === key || it.aliasKey === key || (it.merged || []).includes(key);
  // El de la carpeta de ese plano (nº 172) antes que el del mismo código en otra carpeta
  const item = items.find((it) => it.id === key) || (sheet && items.find((it) => match(it) && it.scope === scopeOf(sheet))) || items.find(match);
  if (item) openEquipDialog(ctx, item);
}

/** Elegir el plano donde ubicar un equipo; después, en el visor, se toca el punto. */
function pickSheetForEquip(ctx, item, closeFicha) {
  const byFolder = new Map();
  for (const s of ctx.sheets) {
    const f = s.folder || '';
    if (!byFolder.has(f)) byFolder.set(f, []);
    byFolder.get(f).push(s);
  }
  const { el, close } = modal({
    title: `Ubicar ${item.display}`,
    body: `<p class="muted small">Elige el plano y después toca el punto donde está el equipo.</p>
      ${ctx.sheets.length > 8 ? '<label class="searchbar eq-pick-search"><input type="search" id="eq-pick-q" placeholder="Buscar plano" autocomplete="off" /></label>' : ''}
      <div class="eq-pick">${[...byFolder.entries()].sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true })).map(([f, list]) => `
        <div class="eq-pick-group">${byFolder.size > 1 ? `<p class="eq-pick-folder">${esc(f ? f.split('/').join(' › ') : 'Sin carpeta')}</p>` : ''}
          ${list.map((s) => `<button type="button" class="eq-pick-item" data-sheet="${esc(s.id)}" data-name="${esc(sheetLabel(s).toLowerCase())}">${icon('plans', 18)}<span>${esc(sheetLabel(s))}</span></button>`).join('')}
        </div>`).join('') || '<p class="muted">No hay planos en este proyecto.</p>'}</div>`,
  });
  el.querySelector('#eq-pick-q')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    el.querySelectorAll('.eq-pick-item').forEach((b) => b.classList.toggle('hidden', !!q && !b.dataset.name.includes(q)));
  });
  el.querySelectorAll('[data-sheet]').forEach((b) => b.addEventListener('click', () => {
    close();
    closeFicha?.();
    location.hash = `#/p/${ctx.project.id}/plans/${b.dataset.sheet}?placeEquip=${encodeURIComponent(item.id || item.key)}&equipName=${encodeURIComponent(item.display)}`;
  }));
}

/** Guarda el punto del plano donde está un equipo (uno por plano; nº 161). */
export async function placeEquipPin(ctx, id, display, sheetId, p) {
  const items = await loadItems(ctx);
  const { key, scope } = splitEquipId(id);
  const item = items.find((it) => it.id === id) || items.find((it) => it.key === key && (it.scope || null) === scope)
    || { key, scope, id, display, places: [], doc: null };
  const doc = item.doc;
  const pins = [...(doc?.pins || []).filter((x) => x.sheetId !== sheetId), { sheetId, x: p.x, y: p.y }];
  return saveItem(ctx, item, { pins, ...(item.doc ? {} : { display }) });
}

/**
 * Capa del visor con los códigos de equipos del plano (recuadros verdes). Devuelve `at(p, pad)`: el equipo bajo el punto
 * `p` (0-1) con un margen `pad = [mx, my]` para el dedo, o null. Se recuerda por dispositivo si se ve o no.
 */
export function mountEquipLayer(view, ctx, sheet) {
  const box = view.querySelector('#equip-links');
  const chip = view.querySelector('#filter-equip');
  const KEY = 'obraplan.equipLinks';
  let on = true;
  try {
    on = localStorage.getItem(KEY) !== '0';
  } catch {
    /* sin almacenamiento */
  }
  let list = [];
  const apply = () => {
    box.classList.toggle('hidden', !on);
    chip.classList.toggle('active', on);
  };
  apply();
  chip.onclick = () => {
    on = !on;
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      /* sin almacenamiento */
    }
    apply();
  };
  let pins = [];
  const render = () => Promise.all([sheetEquipment(sheet, ctx.sheets), equipDocs(ctx.project.id)])
    .then(([all, docs]) => {
      const here = scopeOf(sheet);
      const docOf = (key) => docs.get(equipId(key, here)) || docs.get(key);
      const found = all.filter((e) => !docOf(e.key)?.dismissed); // sin las lecturas descartadas (nº 158)
      list = found;
      // Equipos ubicados a mano en este plano (nº 161)
      pins = [...docs.values()].flatMap((d) => (d.dismissed ? [] : (d.pins || []).filter((x) => x.sheetId === sheet.id).map((x) => ({ key: d.key, id: equipId(d.key, d.scope), text: d.alias || d.display || d.key, x: x.x, y: x.y }))));
      if (!box.isConnected) return;
      box.innerHTML = found.map((e) => {
        const [a, b, c, d] = e.b;
        return `<span class="equip-link" title="Ver la ficha de ${esc(e.text)}" style="left:${a * 100}%;top:${b * 100}%;width:${(c - a) * 100}%;height:${(d - b) * 100}%"></span>`;
      }).join('') + pins.map((e) => `<span class="equip-pin" data-equip-pin="${esc(e.id)}" title="Ver la ficha de ${esc(e.text)}" style="left:${e.x * 100}%;top:${e.y * 100}%"><b>${esc(e.text)}</b></span>`).join('');
      const n = new Set([...found.map((e) => e.key), ...pins.map((e) => e.key)]).size;
      chip.textContent = `Equipos (${n})`;
      chip.classList.toggle('hidden', !n);
    })
    .catch(logError('Equipos en el plano'));
  render();
  return {
    at(p, [mx, my]) {
      if (!on) return null;
      // Las etiquetas de los ubicados a mano quedan encima del punto: zona de toque más amplia
      const pin = pins.find((e) => Math.abs(p.x - e.x) <= mx * 4 && p.y <= e.y + my && p.y >= e.y - my * 5);
      if (pin) return pin;
      return list.find((e) => p.x >= e.b[0] - mx && p.x <= e.b[2] + mx && p.y >= e.b[1] - my && p.y <= e.b[3] + my) || null;
    },
    refresh: render,
    pinOf: (key) => pins.find((e) => e.id === key) || pins.find((e) => e.key === key) || null,
  };
}
