// Ficha de un equipo o tablero (nº 205): datos, estados, fotos con su visor (nº 178, 193), «En los planos» y ubicarlo en un plano
// (nº 161, 191, 192).

import { esc, modal, toast, confirmDialog, choosePhotos, download, fmtDateTime, logError, listenWhile, fileSafe } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { db, deleteFile, fileBlob, fileIsVideo } from '../core/db.js';
import { canEdit } from '../core/sync.js';
import { savePhotos } from '../media/media.js';
import { mountAnnotatedPhoto, mediaList, mediaThumb, openPhotoAnnotator, flattenAnnotatedPhoto } from '../media/photoannotate.js';
import { equipStatuses, marksOf, codeKey, equipDocs, saveEquip, scopeOf } from '../plans/equipment.js';
import { sheetLabel } from './sheetpicker.js';
import { ROOT, folderName, KINDS, kindOf, loadItems, saveItem } from '../plans/equipitems.js';
import { MEDIA_EXT } from './equipexport.js';
import { askNewCategory, catOptions, noSpaceAfterDot } from './equipdialogs.js';

/**
 * Visor de una foto o vídeo de un equipo (nº 178): zoom, «Descargar» (con las anotaciones dibujadas o el original)
 * y «Anotar foto» si se puede editar.
 */
/**
 * Visor de las fotos y vídeos de un elemento (nº 178, 193): se pasa de una a otra deslizando (sin zoom), con ‹ › o con las
 * flechas del teclado; cada una se puede descargar y, si es foto, anotar.
 */
function openEquipPhoto(ctx, item, fileId, index, editable) {
  const ids = () => item.doc?.photoIds || [];
  let i = Math.max(0, ids().indexOf(fileId));
  if (ids()[i] !== fileId) i = Math.min(index, Math.max(0, ids().length - 1));
  const { el, close } = modal({ title: item.display, full: true, body: '<div class="pv" id="eq-pv-root"></div>' });
  const root = el.querySelector('#eq-pv-root');
  const titleEl = el.querySelector('.modal-head h2');
  let current = null, seq = 0;
  const go = (d) => {
    const n = ids().length;
    if (i + d < 0 || i + d >= n) return;
    i += d;
    show();
  };
  const show = async () => {
    const my = ++seq;
    const list = ids();
    const n = list.length;
    if (!n) return close();
    const id = list[i];
    const isVid = await fileIsVideo(id).catch(() => false);
    if (my !== seq || !root.isConnected) return;
    current?.destroy?.();
    current = null;
    const kind = isVid ? 'vídeo' : 'foto';
    titleEl.textContent = `${item.display} · ${kind} ${i + 1}${n > 1 ? ` de ${n}` : ''}`;
    const base = `${fileSafe(item.display) || 'equipo'}_${String(i + 1).padStart(2, '0')}`;
    const dl = icon('download');
    // Los botones van desde el principio (si la barra apareciera después, la foto ya estaría encajada sin ella)
    root.innerHTML = `<div class="pv-stage"><div class="pv-photo" id="eq-pv"></div>
        ${n > 1 ? `<button type="button" class="pv-nav prev" aria-label="Foto anterior" ${i === 0 ? 'disabled' : ''}>‹</button>
          <button type="button" class="pv-nav next" aria-label="Foto siguiente" ${i === n - 1 ? 'disabled' : ''}>›</button>
          <div class="pv-dots">${list.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>` : ''}</div>
      <div class="pv-info"><div class="pv-actions" id="eq-pv-actions">
        <button type="button" class="btn" data-pv-dl="original">${dl} <span>Descargar</span></button>
        ${editable && !isVid ? '<button type="button" class="btn btn-primary" data-pv-annotate>✎ Anotar foto</button>' : ''}
      </div></div>`;
    const actions = root.querySelector('#eq-pv-actions');
    const original = async () => {
      const blob = await fileBlob(id).catch(() => null);
      if (!blob) return toast('No se encontró el archivo en este dispositivo', 'error');
      const meta = await db.get('files', id).catch(() => null);
      const fromName = /\.([a-z0-9]{2,5})$/i.exec(meta?.name || '')?.[1];
      download(`${base}.${(MEDIA_EXT[blob.type] || fromName || (isVid ? 'mp4' : 'jpg')).toLowerCase()}`, blob);
    };
    actions.querySelector('[data-pv-dl="original"]').addEventListener('click', original);
    actions.querySelector('[data-pv-annotate]')?.addEventListener('click', async () => {
      await openPhotoAnnotator(ctx, id);
      show(); // con las anotaciones nuevas
    });
    root.querySelector('.prev')?.addEventListener('click', () => go(-1));
    root.querySelector('.next')?.addEventListener('click', () => go(1));
    const stage = root.querySelector('.pv-stage');
    // Los vídeos no tienen gestos de zoom: el deslizamiento se mira aquí
    if (isVid) {
      let start = null;
      stage.addEventListener('pointerdown', (e) => { start = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; });
      stage.addEventListener('pointerup', (e) => {
        if (!start || e.target.closest('.pv-nav')) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        start = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) go(dx < 0 ? 1 : -1);
      });
    }
    const v = await mountAnnotatedPhoto(root.querySelector('#eq-pv'), ctx, id, { zoomable: true, onSwipe: (d) => go(d) })
      .catch(logError('Equipos: ver foto'));
    if (my !== seq) return v?.destroy?.();
    current = v;
    if (isVid || !(root.querySelector('#eq-pv svg.markups .markups-saved')?.childElementCount > 0)) return;
    // Con anotaciones: la foto con ellas dibujadas o la original
    actions.querySelector('[data-pv-dl="original"] span').textContent = 'Original';
    actions.insertAdjacentHTML('afterbegin', `<button type="button" class="btn" data-pv-dl="marked">${dl} <span>Con anotaciones</span></button>`);
    actions.querySelector('[data-pv-dl="marked"]').addEventListener('click', async () => {
      const blob = await flattenAnnotatedPhoto(root.querySelector('#eq-pv')).catch(logError('Equipos: foto con anotaciones'));
      if (blob) download(`${base}_anotada.jpg`, blob);
      else original();
    });
  };
  // PC: flechas del teclado (no mientras se anota encima ni con otra ventana delante)
  listenWhile(root, document, 'keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (document.querySelector('.photo-editor') || document.querySelector('#modal-root > .modal-backdrop:last-of-type') !== el) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    go(e.key === 'ArrowRight' ? 1 : -1);
  });
  show();
}

/**
 * Ficha de un elemento: nombre, categoría, estado, descripción, notas, fotos y los planos donde está ubicado.
 * `onChange(doc, { regroup })` tras cada cambio (`regroup` si cambia su nombre, categoría o ubicación).
 */
export async function openEquipDialog(ctx, item, { onChange = () => {}, onRemove = () => {} } = {}) {
  const editable = canEdit(ctx.project.id);
  // Abierta desde la pantalla Equipos (no desde el visor): al ir a un plano, Atrás vuelve a esta ficha
  const K = KINDS[kindOf(item)];
  const fromList = location.hash.split('?')[0] === `#/p/${ctx.project.id}/${K.route}`;
  const backHash = `#/p/${ctx.project.id}/${K.route}?open=${encodeURIComponent(item.id)}`;
  // En cola: dos cambios seguidos (estado y descripción) se guardan uno tras otro
  let queue = Promise.resolve();
  const save = (patch, opts) => (queue = queue.then(async () => {
    await saveItem(ctx, item, patch);
    onChange(item.doc, opts);
  }).catch(logError('Equipos: guardar')));
  const { el, close } = modal({ title: item.display, body: '<div class="eq-detail" id="eq-detail"></div>' });
  const box = el.querySelector('#eq-detail');

  const paint = async () => {
    const doc = item.doc;
    const marked = new Set(marksOf(doc));
    const first = equipStatuses()[0].id;
    const media = await mediaList(doc?.photoIds || []);
    box.innerHTML = `
      <p class="muted eq-type">${esc(item.cat)} · ${icon('folder', 14)} ${esc(folderName(item.scope))}</p>
      ${editable ? `<div class="eq-edit-row">
        <label>Nombre o código <input id="eq-code" value="${esc(item.display)}" maxlength="60" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" /></label>
        ${kindOf(item) === 'board' ? '' : `<label>Categoría <select id="eq-cat">${catOptions(item.cat)}</select></label>`}
      </div>` : ''}
      <div class="eq-status" role="group" aria-label="Estado (se marca cada uno por separado)">
        ${equipStatuses().map((s) => {
          const on = s.id === first ? !marked.size : marked.has(s.id);
          return `<button type="button" aria-pressed="${on}" class="${on ? 'active' : ''}${s.id === first ? ' eq-st-first' : ''}" data-set="${s.id}" style="--c:${s.color}" ${editable ? '' : 'disabled'}><span class="eq-check" aria-hidden="true">✓</span>${esc(s.label)}</button>`;
        }).join('')}
      </div>
      ${editable ? '<p class="muted small eq-status-tip">Marca cada estado por separado; «' + esc(equipStatuses()[0].label) + '» los quita todos.</p>' : ''}
      <label>Descripción <input id="eq-name" value="${esc(doc?.name || '')}" placeholder="p. ej. UMA de oficinas, 5.000 m³/h" ${editable ? '' : 'readonly'} /></label>
      <label>Notas <textarea id="eq-notes" rows="3" placeholder="Marca, modelo, serie, observaciones…" ${editable ? '' : 'readonly'}>${esc(doc?.notes || '')}</textarea></label>
      <div class="eq-section-head"><h4>Fotos</h4>${editable ? `<button type="button" class="btn btn-sm" data-photo-add>${icon('camera', 16)} Añadir</button>` : ''}</div>
      ${media.length ? `<div class="photos eq-photos">${media.map((m, i) => `<div class="photo${m.video ? ' is-video' : ''}">${mediaThumb(m, `data-photo="${i}"`, `Foto ${i + 1} de ${esc(item.display)}`)}
        ${editable ? `<button type="button" class="photo-del" data-photo-del="${esc(m.id)}" aria-label="Quitar esta foto">✕</button>` : ''}</div>`).join('')}</div>` : '<p class="muted small">Sin fotos.</p>'}
      <div class="eq-section-head"><h4>En los planos</h4>${editable ? `<button type="button" class="btn btn-sm${item.places.length ? '' : ' btn-primary'}" data-pin-add>${icon('pin', 16)} Ubicar en un plano</button>` : ''}</div>
      ${item.places.length ? `<div class="eq-places">${item.places.map((p) => `
        <div class="eq-place-row">
          <a class="eq-place" data-go-plan href="#/p/${ctx.project.id}/plans/${p.sheet.id}?equip=${encodeURIComponent(item.id)}${fromList ? `&back=${encodeURIComponent(backHash)}` : ''}">
            ${icon('pin', 18)}<span>${esc(sheetLabel(p.sheet))}</span>${icon('back', 16)}
          </a>
          ${editable ? `<button type="button" class="icon-btn icon-btn-sm" data-pin-del="${esc(p.sheet.id)}" aria-label="Quitar la ubicación en ${esc(sheetLabel(p.sheet))}" title="Quitar la ubicación">✕</button>` : ''}
        </div>`).join('')}</div>` : `<div class="eq-unplaced-box" role="alert">${icon('alert', 20)}<div><strong>Sin ubicar en el plano</strong>
        <p>${editable ? 'Este elemento no tiene ningún punto en un plano. Pulsa «Ubicar en un plano», elige el plano y toca dónde está.' : 'Este elemento no tiene ningún punto en un plano.'}</p></div></div>`}
      ${doc?.updatedAt ? `<p class="muted small eq-stamp">${doc.author ? `Agregado por ${esc(doc.author)} · ` : ''}Actualizado ${esc(fmtDateTime(doc.updatedAt))}${doc.editedBy ? ` por ${esc(doc.editedBy)}` : ''}</p>` : ''}
      ${editable ? `<button type="button" class="btn btn-sm btn-danger" data-remove>${icon('trash', 16)} Eliminar</button>` : ''}`;

    // El estado solo cambia sus botones (repintar la ficha perdería lo que se esté escribiendo)
    // Cada estado se marca por separado (nº 196); el primero («Pendiente») quita todas las marcas
    box.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.set;
      if (id === first) marked.clear();
      else if (marked.has(id)) marked.delete(id);
      else marked.add(id);
      box.querySelectorAll('[data-set]').forEach((x) => {
        const on = x.dataset.set === first ? !marked.size : marked.has(x.dataset.set);
        x.classList.toggle('active', on);
        x.setAttribute('aria-pressed', String(on));
      });
      const marks = equipStatuses().map((s) => s.id).filter((x) => marked.has(x));
      save({ marks, status: marks[marks.length - 1] || first });
    }));
    // Cambiar el nombre: no puede coincidir con otro elemento de la misma carpeta
    const code = box.querySelector('#eq-code');
    if (code) noSpaceAfterDot(code);
    code?.addEventListener('change', async () => {
      const next = codeKey(code.value);
      if (!next || next.display === item.display) {
        code.value = item.display;
        return;
      }
      const twin = (await loadItems(ctx)).find((x) => x.id !== item.id && x.key === next.key && x.scope === item.scope && kindOf(x) === kindOf(item));
      if (twin) {
        code.classList.add('invalid');
        toast(`Ya hay un elemento «${twin.display}» en esta carpeta`, 'warn');
        return;
      }
      code.classList.remove('invalid');
      item.key = next.key;
      item.display = next.display;
      el.querySelector('.modal-head h2').textContent = item.display;
      save({ key: next.key, display: next.display, alias: '' }, { regroup: true });
    });
    code?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      code.blur(); // dispara «change»
    });
    const catSel = box.querySelector('#eq-cat');
    catSel?.addEventListener('change', async () => {
      let c = catSel.value;
      if (c === '__new') c = await askNewCategory();
      if (!c) {
        catSel.innerHTML = catOptions(item.cat);
        return;
      }
      item.cat = c;
      catSel.innerHTML = catOptions(c);
      el.querySelector('.eq-type').innerHTML = `${esc(item.cat)} · ${icon('folder', 14)} ${esc(folderName(item.scope))}`;
      save({ cat: c }, { regroup: true });
    });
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
      await save({ photoIds: [...(item.doc?.photoIds || []), ...ids] });
      paint();
    });
    box.querySelectorAll('[data-photo]').forEach((img) => img.addEventListener('click', () =>
      openEquipPhoto(ctx, item, item.doc.photoIds[Number(img.dataset.photo)], Number(img.dataset.photo), editable)));
    box.querySelectorAll('[data-photo-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog('¿Quitar esta foto? Se eliminará del dispositivo.'))) return;
      await save({ photoIds: item.doc.photoIds.filter((id) => id !== b.dataset.photoDel) });
      await queue;
      // La foto puede seguir en otro elemento (copias de la v177, nº 172)
      const others = (await equipDocs(ctx.project.id)).some((d) => d.id !== item.doc.id && (d.photoIds || []).includes(b.dataset.photoDel));
      if (!others) await deleteFile(b.dataset.photoDel).catch(logError('Equipos: borrar foto'));
      paint();
    }));
    // Ir al plano desde la ficha (nº 162): la entrada actual del historial pasa a ser «Equipos con esta ficha abierta», así
    // Atrás (del teléfono o la ← del visor, por `back=`) vuelve aquí en vez de a la lista de planos
    if (fromList) box.querySelectorAll('[data-go-plan]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      history.replaceState(null, '', backHash);
      location.hash = a.getAttribute('href');
    }));
    // Ubicar en un plano (nº 161): se elige el plano y en el visor se toca el punto (`?placeEquip=`)
    box.querySelector('[data-pin-add]')?.addEventListener('click', () => pickSheetForEquip(ctx, item, close));
    box.querySelectorAll('[data-pin-del]').forEach((b) => b.addEventListener('click', async () => {
      await save({ pins: (item.doc?.pins || []).filter((pin) => pin.sheetId !== b.dataset.pinDel) }, { regroup: true });
      await queue;
      item.places = item.places.filter((pl) => pl.sheet.id !== b.dataset.pinDel);
      paint();
    }));
    box.querySelector('[data-remove]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`¿Eliminar «${item.display}»? Se quita de la lista y de los planos.`))) return;
      await save({ trashedAt: Date.now() });
      await queue;
      const doc = item.doc;
      toast(`${item.display} eliminado`, 'info', {
        action: { label: 'Deshacer', run: () => saveEquip(ctx.project.id, doc.key, { trashedAt: null }, doc).then(() => onRemove()).catch(logError('Equipos: deshacer')) },
      });
      onRemove();
      close();
    });
  };
  await paint();
  // En el teléfono no se abre el teclado solo al ver la ficha (las ventanas ponen el cursor en el primer campo)
  if (matchMedia('(pointer: coarse)').matches) setTimeout(() => box.contains(document.activeElement) && document.activeElement.blur(), 60);
}

/** Desde el visor: abre la ficha del elemento con este id (o, en documentos antiguos, el del código en la carpeta del plano). */
export async function openEquipByKey(ctx, id, sheet = null, opts = {}) {
  const items = await loadItems(ctx);
  // Por nombre, solo el de la carpeta de ese plano (nº 182: nunca el de otra carpeta)
  const item = items.find((it) => it.id === id) || items.find((it) => it.key === id && (sheet ? it.scope === scopeOf(sheet) : true));
  if (item) openEquipDialog(ctx, item, opts);
}

/** Elegir el plano donde ubicar un elemento; después, en el visor, se toca el punto. */
export function pickSheetForEquip(ctx, item, closeFicha) {
  // Solo los planos de su carpeta (nº 182); uno «Sin carpeta» puede ir a cualquiera y pasa a esa carpeta
  const own = item.scope !== ROOT;
  const sheets = own ? ctx.sheets.filter((s) => scopeOf(s) === item.scope) : ctx.sheets;
  const byFolder = new Map();
  for (const s of sheets) {
    const f = s.folder || '';
    if (!byFolder.has(f)) byFolder.set(f, []);
    byFolder.get(f).push(s);
  }
  const { el, close } = modal({
    title: `Ubicar ${item.display}`,
    body: `<p class="muted small">Elige el plano y después toca el punto donde está.${own ? ` Solo los planos de su carpeta, <strong>${esc(folderName(item.scope))}</strong>: en otra carpeta sería otro elemento.` : ''}</p>
      ${sheets.length > 8 ? '<label class="searchbar eq-pick-search"><input type="search" id="eq-pick-q" placeholder="Buscar plano" autocomplete="off" /></label>' : ''}
      <div class="eq-pick">${[...byFolder.entries()].sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true })).map(([f, list]) => `
        <div class="eq-pick-group">${byFolder.size > 1 ? `<p class="eq-pick-folder">${esc(f ? f.split('/').join(' › ') : 'Sin carpeta')}</p>` : ''}
          ${list.map((s) => `<button type="button" class="eq-pick-item" data-sheet="${esc(s.id)}" data-name="${esc(sheetLabel(s).toLowerCase())}">${icon('plans', 18)}<span>${esc(sheetLabel(s))}</span></button>`).join('')}
        </div>`).join('') || `<p class="muted">${own ? 'No hay planos en esta carpeta.' : 'No hay planos en este proyecto.'}</p>`}</div>`,
  });
  el.querySelector('#eq-pick-q')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    el.querySelectorAll('.eq-pick-item').forEach((b) => b.classList.toggle('hidden', !!q && !b.dataset.name.includes(q)));
  });
  el.querySelectorAll('[data-sheet]').forEach((b) => b.addEventListener('click', () => {
    close();
    closeFicha?.();
    location.hash = `#/p/${ctx.project.id}/plans/${b.dataset.sheet}?placeEquip=${encodeURIComponent(item.id)}&equipName=${encodeURIComponent(item.display)}`;
  }));
}

/**
 * Guarda el punto del plano donde está un elemento (uno por plano; nº 161). Uno que aún no tenía plano ni carpeta pasa a la
 * carpeta de este plano.
 */
export async function placeEquipPin(ctx, id, sheet, p) {
  const item = (await loadItems(ctx)).find((it) => it.id === id);
  if (!item) return null;
  if (item.scope !== ROOT && item.scope !== scopeOf(sheet)) {
    toast(`${item.display} es de ${folderName(item.scope)}: en este plano agrégalo como un elemento nuevo`, 'warn');
    return null;
  }
  const pins = [...(item.doc.pins || []).filter((x) => x.sheetId !== sheet.id), { sheetId: sheet.id, x: p.x, y: p.y }];
  const free = item.scope === ROOT && !(item.doc.pins || []).some((x) => x.sheetId !== sheet.id);
  return saveItem(ctx, item, { pins, ...(free ? { scope: scopeOf(sheet) } : {}) });
}

/** Quita la ubicación de un elemento en este plano (el elemento sigue en la lista de Equipos). Devuelve el punto quitado. */
export async function unplaceEquipPin(ctx, id, sheet) {
  const item = (await loadItems(ctx)).find((it) => it.id === id);
  const pin = item?.doc?.pins?.find((x) => x.sheetId === sheet.id);
  if (!pin) return null;
  await saveItem(ctx, item, { pins: item.doc.pins.filter((x) => x.sheetId !== sheet.id) });
  return pin;
}
