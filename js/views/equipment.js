// Pantalla «Equipos» (nº 141; desde la v186, nº 181): equipos, tableros y otros elementos que se agregan a mano en el plano con
// «+ Agregar» (visor) eligiendo una categoría, agrupados por categoría y separados por la carpeta del plano donde se agregaron,
// con su estado en obra (pendiente, instalado, probado, en marcha), descripción, notas y fotos. Tocar uno abre su ficha; desde
// ella se va a cada plano donde está ubicado. Ya no se leen del texto de los planos.

import { esc, modal, toast, confirmDialog, choosePhotos, download, progressToast, fmtDateTime, logError, trackOverlay, listenWhile } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { db, deleteFile, fileBlob, fileIsVideo } from '../core/db.js';
import { canEdit } from '../core/sync.js';
import { savePhotos } from '../media/media.js';
import { mountAnnotatedPhoto, mediaList, mediaThumb, openPhotoAnnotator, flattenAnnotatedPhoto } from '../media/photoannotate.js';
import {
  equipStatuses, setEquipStatuses, marksOf, mainStatusOf, DEFAULT_STATUS, newStatusId, inkOn, equipStatus, equipCats, setEquipCats, addEquipCat, cleanCat, catOf, catPlural, codeKey, equipDocs, saveEquip, byCode, scopeOf, BOARD_CAT, isBoardCat,
} from '../plans/equipment.js';
import { sheetLabel } from './sheetpicker.js';
import { normPath } from '../plans/folders.js';
import { buildXlsx } from '../core/xlsx.js';
import { blobZip } from '../core/zip.js';
import { ICON_EYE, ICON_MOVE, ICON_TRASH } from '../plans/photopins.js';

// Carpetas (nº 169-170, 172): cada elemento es de la carpeta del plano donde se agregó (`scope`, ruta completa); los que no
// están en ningún plano van en «Sin carpeta» (ROOT). Elegir una carpeta incluye sus subcarpetas.
const ROOT = '/';
const inside = (path, f) => (f === ROOT ? path === ROOT : path === f || path.startsWith(`${f}/`));
const folderName = (f) => (f === ROOT ? 'Sin carpeta' : f.split('/').join(' › '));

// Equipos y tableros (nº 200): dos secciones con la misma pantalla, ficha y estados, pero cada una con sus elementos. Un
// elemento es un tablero si su categoría es «Tablero»; el mismo nombre en Equipos y en Tableros son dos elementos distintos.
export const KINDS = {
  equip: { route: 'equipment', title: 'Equipos', one: 'equipo', many: 'equipos', file: 'Equipos', icon: 'fan' },
  board: { route: 'boards', title: 'Tableros', one: 'tablero', many: 'tableros', file: 'Tableros', icon: 'grid' },
};
export const kindOfCat = (c) => (isBoardCat(c) ? 'board' : 'equip');
const kindOf = (it) => kindOfCat(it.cat);

/** Elemento de la lista a partir de su documento: { id, key, display, cat, scope, places: [{ sheet, pin }], doc }. */
function itemOf(ctx, doc) {
  const places = (doc.pins || []).map((pin) => ({ sheet: ctx.sheets.find((s) => s.id === pin.sheetId), pin })).filter((p) => p.sheet);
  const scope = normPath(doc.scope === ROOT ? '' : doc.scope) || (places[0] ? scopeOf(places[0].sheet) : ROOT);
  return { id: doc.id, key: doc.key, display: doc.alias || doc.display || doc.key, cat: catOf(doc), scope, places, doc };
}
/** Elementos del proyecto (los descartados de la versión con lectura automática, nº 158, ya no salen). */
export async function loadItems(ctx) {
  await separateByFolder(ctx);
  const docs = await equipDocs(ctx.project.id);
  return docs.filter((d) => !d.dismissed).map((d) => itemOf(ctx, d)).sort((a, b) => byCode(a.display, b.display));
}

/**
 * Cada carpeta, sus elementos (nº 182). Un documento que tiene puntos en planos de otra carpeta (datos de versiones anteriores
 * o «Ubicar en un plano» de otra carpeta) se separa: esos puntos pasan al elemento del mismo nombre de esa carpeta o a uno nuevo
 * (Pendiente, sin notas ni fotos). Así «UMA-01» de la Estación 02 y de la Estación 03 nunca comparten estado, notas ni fotos.
 * Devuelve true si cambió algo. En cola: dos pantallas que cargan a la vez no separan dos veces.
 */
let separating = Promise.resolve(false);
function separateByFolder(ctx) {
  const run = () => splitDocs(ctx);
  separating = separating.then(run, run);
  return separating;
}
async function splitDocs(ctx) {
  const pid = ctx.project.id;
  const docs = await equipDocs(pid); // leídos de nuevo: incluye lo que haya separado otra carga en cola
  const sheetOf = (id) => ctx.sheets.find((s) => s.id === id) || ctx.trash?.find((s) => s.id === id);
  const live = docs.filter((d) => !d.dismissed);
  const ownOf = (d) => {
    const first = (d.pins || []).map((pin) => sheetOf(pin.sheetId)).find(Boolean);
    return normPath(d.scope === ROOT ? '' : d.scope) || (first ? scopeOf(first) : ROOT);
  };
  let changed = 0;
  for (const d of live) {
    const own = ownOf(d);
    const moved = new Map(); // carpeta → puntos
    const keep = [];
    for (const pin of d.pins || []) {
      const sh = sheetOf(pin.sheetId);
      const f = sh ? scopeOf(sh) : own;
      if (f === own) keep.push(pin);
      else {
        if (!moved.has(f)) moved.set(f, []);
        moved.get(f).push(pin);
      }
    }
    if (!moved.size) continue;
    for (const [f, pins] of moved) {
      const target = live.find((x) => x !== d && x.key === d.key && ownOf(x) === f && kindOfCat(catOf(x)) === kindOfCat(catOf(d)));
      if (target) {
        const had = new Set((target.pins || []).map((x) => x.sheetId));
        const merged = await saveEquip(pid, target.key, { scope: f, pins: [...(target.pins || []), ...pins.filter((x) => !had.has(x.sheetId))] }, target);
        live[live.indexOf(target)] = merged;
      } else {
        live.push(await saveEquip(pid, d.key, { display: d.display, alias: d.alias || '', cat: catOf(d), scope: f, pins, manual: true }));
      }
    }
    live[live.indexOf(d)] = await saveEquip(pid, d.key, { scope: own, pins: keep }, d);
    changed++;
  }
  if (changed) toast(`${plural(changed, 'elemento estaba', 'elementos estaban')} en planos de otras carpetas: se separaron, cada carpeta con los suyos`, 'info', { important: true, key: 'equip-split' });
  return changed > 0;
}

const statusOfItem = (it) => mainStatusOf(it.doc);
/** ¿Cuenta el elemento en ese estado? El primero («Pendiente») = sin ninguno marcado; los demás, si está marcado (nº 196). */
const hasStatus = (it, id) => {
  const m = marksOf(it.doc);
  return id === equipStatuses()[0].id ? !m.length : m.includes(id);
};
/** Estados marcados, o el primero si no hay ninguno. */
const shownStatuses = (it) => {
  const m = marksOf(it.doc);
  return m.length ? m.map((id) => equipStatus(id)) : [equipStatuses()[0]];
};
/** Guarda un cambio; un documento antiguo sin carpeta pasa a tener la suya. */
async function saveItem(ctx, item, patch) {
  const saved = await saveEquip(ctx.project.id, item.key, { ...(item.doc?.scope ? {} : { scope: item.scope }), ...patch }, item.doc);
  item.doc = saved;
  return saved;
}
const inFolder = (items, folder) => (folder ? items.filter((it) => inside(it.scope, folder)) : items);
/** Árbol de carpetas con elementos, en orden (cada carpeta seguida de sus subcarpetas; «Sin carpeta» al final):
 *  [{ id, name, depth, count }], `count` = elementos de esa carpeta y sus subcarpetas. */
function folderTree(items) {
  const sets = new Map();
  for (const it of items) {
    const f = it.scope;
    const parts = f === ROOT ? [ROOT] : f.split('/').map((_, i, all) => all.slice(0, i + 1).join('/'));
    for (const id of parts) sets.set(id, (sets.get(id) || 0) + 1);
  }
  const key = (id) => (id === ROOT ? ['￿'] : id.split('/'));
  return [...sets.entries()].map(([id, count]) => ({ id, name: id === ROOT ? 'Sin carpeta' : id.split('/').at(-1), depth: id === ROOT ? 0 : id.split('/').length - 1, count }))
    .sort((a, b) => {
      const ka = key(a.id), kb = key(b.id);
      for (let i = 0; i < Math.min(ka.length, kb.length); i++) {
        const c = ka[i].localeCompare(kb[i], 'es', { numeric: true });
        if (c) return c;
      }
      return ka.length - kb.length;
    });
}
/** Orden de las categorías: el de la lista del usuario y, después, las demás por nombre. */
function catOrder(a, b) {
  const list = equipCats();
  const ia = list.indexOf(a), ib = list.indexOf(b);
  return (ia < 0 ? 1e3 : ia) - (ib < 0 ? 1e3 : ib) || a.localeCompare(b, 'es');
}
const fileSafe = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Nombre de carpeta o archivo válido en Windows, Android y Mac (se conservan tildes y espacios)
const pathSafe = (t) => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '') || 'sin nombre';
const MEDIA_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

// ---------- Categorías ----------
/** Pide el nombre de una categoría nueva y la guarda. Devuelve su nombre ('' si se cancela). */
export function askNewCategory() {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title: 'Nueva categoría',
      body: `<label>Nombre <input name="cat" required maxlength="30" placeholder="p. ej. Válvula, Sensor, Luminaria" autocomplete="off" /></label>
        <p class="muted small">Aparecerá en el menú «+ Agregar» del plano y como grupo en la lista de Equipos.</p>`,
      submitLabel: 'Crear',
      onSubmit: (v) => {
        if (isBoardCat(v.cat)) {
          toast('Los tableros tienen su propia sección: en el plano elige «Tablero» en «+ Agregar»', 'warn');
          return false;
        }
        const c = addEquipCat(v.cat);
        if (!c) return false;
        done = true;
        resolve(c);
      },
      onClose: () => !done && resolve(''),
    });
  });
}

/** Ventana para quitar, añadir y ordenar las categorías del menú «+ Agregar». Los elementos conservan la suya. */
function categoriesDialog(onChange) {
  let list = equipCats();
  modal({
    title: 'Categorías',
    submitLabel: 'Listo',
    body: `<p class="muted small">Las que salen en el menú <strong>+ Agregar</strong> del plano. Quitar una no cambia los elementos que ya la tienen.</p>
      <div class="eq-prefix-add">
        <input name="newcat" maxlength="30" placeholder="Nueva categoría, p. ej. Válvula" autocomplete="off" enterkeyhint="done" />
        <button type="button" class="btn btn-primary" data-add>Añadir</button>
      </div>
      <div class="eq-prefix-chips" data-chips></div>`,
    onOpen: (el) => {
      el.querySelector('.modal-foot [data-close]')?.remove(); // todo se guarda al momento
      const input = el.querySelector('[name=newcat]');
      const draw = () => {
        el.querySelector('[data-chips]').innerHTML = list.length
          ? list.map((c) => `<span class="chip active eq-prefix" style="--c:var(--accent)">${esc(c)}
            <button type="button" class="eq-prefix-x" data-remove="${esc(c)}" aria-label="Quitar ${esc(c)}">✕</button></span>`).join('')
          : '<p class="muted small eq-prefix-empty">No hay categorías: añade al menos una para poder agregar elementos en el plano.</p>';
      };
      const add = () => {
        if (!input.value.trim()) return;
        addEquipCat(input.value);
        list = equipCats();
        input.value = '';
        draw();
        onChange();
      };
      el.querySelector('[data-add]').addEventListener('click', () => {
        add();
        input.focus();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); // Intro añade, no cierra la ventana
        add();
      });
      el.querySelector('[data-chips]').addEventListener('click', (e) => {
        const c = e.target.closest('[data-remove]')?.dataset.remove;
        if (!c) return;
        list = setEquipCats(list.filter((x) => x !== c));
        draw();
        onChange();
      });
      draw();
      if (matchMedia('(pointer: coarse)').matches) setTimeout(() => el.contains(document.activeElement) && document.activeElement.blur(), 60);
    },
    onSubmit: () => add0(),
  });
  // Lo escrito sin pulsar «Añadir» también vale
  function add0() {
    const input = document.querySelector('#modal-root [name=newcat]');
    if (input?.value.trim()) {
      addEquipCat(input.value);
      onChange();
    }
  }
}

/**
 * Estados de los equipos (nº 194): nombre y color comunes a todos (no por elemento). Se guardan al momento. Quitar un estado no
 * borra datos: sus elementos pasan a verse con el primero de la lista. `usage(id)` = cuántos elementos lo tienen.
 */
function statusesDialog(usage, onChange) {
  let list = equipStatuses().map((s) => ({ ...s }));
  const save = () => {
    list = setEquipStatuses(list).map((s) => ({ ...s }));
    onChange();
  };
  modal({
    title: 'Estados',
    submitLabel: 'Listo',
    body: `<p class="muted small">Los estados de todos los equipos y el color de su etiqueta en el plano. Toca el color para cambiarlo.</p>
      <div class="eq-status-list" data-list></div>
      <div class="eq-status-tools">
        <button type="button" class="btn btn-sm" data-add>${icon('plus', 16)} Añadir estado</button>
        <button type="button" class="btn btn-sm btn-ghost" data-reset>Volver a los de siempre</button>
      </div>`,
    onOpen: (el) => {
      el.querySelector('.modal-foot [data-close]')?.remove(); // todo se guarda al momento
      const box = el.querySelector('[data-list]');
      const draw = () => {
        box.innerHTML = list.map((s, i) => {
          const n = usage(s.id);
          return `<div class="eq-status-row" data-i="${i}">
            <label class="eq-status-color" style="--c:${s.color}" title="Color de «${esc(s.label)}»">
              <input type="color" value="${s.color}" data-color aria-label="Color de ${esc(s.label)}" /></label>
            <input class="eq-status-name" value="${esc(s.label)}" maxlength="30" data-label aria-label="Nombre del estado ${i + 1}" enterkeyhint="done" autocomplete="off" />
            <span class="eq-status-prev" style="background:${s.color};color:${inkOn(s.color)}">${esc(s.label)}</span>
            <span class="eq-status-move">
              <button type="button" class="icon-btn icon-btn-sm" data-up ${i ? '' : 'disabled'} aria-label="Subir">▲</button>
              <button type="button" class="icon-btn icon-btn-sm" data-remove ${list.length > 1 ? '' : 'disabled'} aria-label="Quitar ${esc(s.label)}" title="${n ? `${n} elemento${n === 1 ? '' : 's'} con este estado` : 'Quitar'}">✕</button>
            </span>
          </div>`;
        }).join('') + `<p class="muted small eq-status-note">${firstNote()}</p>`;
      };
      const firstNote = () => `Un elemento sin estado o con uno quitado se ve como <strong>${esc(list[0].label)}</strong> (el primero).`;
      const rowOf = (e) => Number(e.target.closest('[data-i]')?.dataset.i);
      box.addEventListener('input', (e) => {
        const i = rowOf(e);
        if (!(i >= 0)) return;
        const row = box.querySelector(`[data-i="${i}"]`);
        if (e.target.matches('[data-color]')) {
          list[i].color = e.target.value;
          row.querySelector('.eq-status-color').style.setProperty('--c', e.target.value);
        } else if (e.target.matches('[data-label]')) list[i].label = e.target.value;
        const prev = row.querySelector('.eq-status-prev');
        prev.textContent = list[i].label;
        prev.style.background = list[i].color;
        prev.style.color = inkOn(list[i].color);
      });
      box.addEventListener('change', (e) => {
        const i = rowOf(e);
        if (!(i >= 0)) return;
        if (e.target.matches('[data-label]') && !list[i].label.trim()) {
          list[i].label = equipStatuses().find((s) => s.id === list[i].id)?.label || 'Estado';
          e.target.value = list[i].label;
        }
        save();
        box.querySelector('.eq-status-note').innerHTML = firstNote();
      });
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches('[data-label]')) {
          e.preventDefault(); // Intro guarda el nombre, no cierra la ventana
          e.target.blur();
        }
      });
      box.addEventListener('click', async (e) => {
        const i = rowOf(e);
        if (!(i >= 0)) return;
        if (e.target.closest('[data-up]') && i > 0) {
          [list[i - 1], list[i]] = [list[i], list[i - 1]];
          save();
          draw();
        } else if (e.target.closest('[data-remove]') && list.length > 1) {
          const s = list[i];
          const n = usage(s.id);
          const to = (i === 0 ? list[1] : list[0]).label;
          if (n && !(await confirmDialog(`¿Quitar el estado «${s.label}»? ${n} elemento${n === 1 ? ' lo tiene y se verá' : 's lo tienen y se verán'} como «${to}» (no se borra nada).`, { okLabel: 'Quitar' }))) return;
          list.splice(i, 1);
          save();
          draw();
        }
      });
      el.querySelector('[data-add]').addEventListener('click', () => {
        const palette = ['#8b5cf6', '#ef4444', '#14b8a6', '#ec4899', '#84cc16', '#f97316'];
        list.push({ id: newStatusId(), label: `Estado ${list.length + 1}`, color: palette[list.length % palette.length] });
        save();
        draw();
        const inp = box.querySelector(`[data-i="${list.length - 1}"] [data-label]`);
        inp?.focus();
        inp?.select();
      });
      el.querySelector('[data-reset]').addEventListener('click', () => {
        list = setEquipStatuses(DEFAULT_STATUS).map((s) => ({ ...s }));
        onChange();
        draw();
      });
      draw();
    },
    onSubmit: () => {
      document.activeElement?.blur?.(); // guarda el nombre que se esté escribiendo
    },
  });
}

/** Opciones de un desplegable de categorías (la actual primero si ya no está en la lista) y «Nueva categoría…». */
const catOptions = (current) => {
  const list = equipCats();
  const all = current && !list.includes(current) ? [current, ...list] : list;
  return `${all.map((c) => `<option value="${esc(c)}" ${c === current ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">＋ Nueva categoría…</option>`;
};

/**
 * Campo del nombre o código (nº 183): el teclado del teléfono (p. ej. Samsung) pone un espacio solo después de «.», y «UI-2.»
 * acababa en «UI-2. 12». Mientras se escribe, se quita el espacio que sigue a «.», «/», «-» o «_» (sin mover el cursor).
 */
function noSpaceAfterDot(input) {
  input.addEventListener('input', () => {
    const v = input.value;
    const clean = (t) => t.replace(/([./\-_])\s+/g, '$1');
    if (clean(v) === v) return;
    const caret = clean(v.slice(0, input.selectionStart ?? v.length)).length;
    input.value = clean(v);
    try { input.setSelectionRange(caret, caret); } catch { /* campo sin selección */ }
  });
}

/**
 * Agregar un elemento (nº 181): nombre o código, categoría y descripción. Desde el plano lleva el punto tocado (`sheet`, `point`)
 * y su carpeta es la del plano; desde la lista, la carpeta elegida (o «Sin carpeta»). Si en esa carpeta ya hay uno con el mismo
 * nombre, desde el plano se avisa y, si es el mismo, se ubica ese también en este punto. `onSaved(doc)` al terminar.
 */
export function newItemDialog(ctx, { cat = '', sheet = null, point = null, scope = '', onSaved = () => {} } = {}) {
  const c = cleanCat(cat) || equipCats()[0] || 'Equipo';
  const board = isBoardCat(c); // un tablero no elige categoría (nº 200)
  // Desde la lista se elige la carpeta (nº 182): la que se esté viendo o cualquiera con planos
  const folders = [...new Set([scope || ROOT, ROOT, ...ctx.sheets.map(scopeOf)])].sort((a, b) =>
    (a === ROOT) - (b === ROOT) || a.localeCompare(b, 'es', { numeric: true }));
  const whereOf = (v) => (sheet ? scopeOf(sheet) : v?.folder || scope || ROOT);
  let confirmMerge = ''; // clave del que ya está en la carpeta, tras avisar (desde el plano)
  const { el } = modal({
    title: `Agregar ${c.toLocaleLowerCase('es')}`,
    body: `
      <label>Nombre o código <input name="code" required maxlength="60" placeholder="${board ? 'p. ej. TG-1, TD-02, Tablero de bombas' : 'p. ej. UMA-01, VE-SAN1, Válvula de corte 3'}" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" /></label>
      ${board ? `<input type="hidden" name="cat" value="${esc(BOARD_CAT)}" />` : `<label>Categoría <select name="cat">${catOptions(c)}</select></label>`}
      <label class="eq-newcat hidden">Nombre de la categoría nueva <input name="newcat" maxlength="30" placeholder="p. ej. Válvula" autocomplete="off" /></label>
      <label>Descripción <input name="name" placeholder="${board ? 'p. ej. Tablero general, 400 V' : 'p. ej. UMA de oficinas, 5.000 m³/h'}" /></label>
      ${sheet
    ? `<p class="muted small eq-where">${icon('folder', 14)} ${esc(folderName(scopeOf(sheet)))} · ${esc(sheetLabel(sheet))}</p>`
    : `<label>Carpeta <select name="folder">${folders.map((f) => `<option value="${esc(f)}" ${f === (scope || ROOT) ? 'selected' : ''}>${esc(folderName(f))}</option>`).join('')}</select></label>`}
      <p class="muted small">Cada carpeta tiene sus propios elementos: el mismo nombre en otra carpeta es otro elemento.</p>
      <div class="eq-same hidden" role="alert"></div>`,
    submitLabel: 'Agregar',
    onSubmit: async (v, form) => {
      const code = codeKey(v.code);
      if (!code) return false;
      const category = v.cat === '__new' ? addEquipCat(v.newcat) : cleanCat(v.cat);
      if (!category) {
        form.querySelector('[name=newcat]').classList.add('invalid');
        return false;
      }
      const where = whereOf(v);
      const same = (await loadItems(ctx)).find((it) => it.key === code.key && it.scope === where && kindOf(it) === kindOfCat(category));
      let doc;
      if (same && !sheet) {
        form.querySelector('[name=code]').classList.add('invalid');
        toast(`Ya hay un elemento «${same.display}» en ${folderName(where)}`, 'warn');
        return false;
      }
      if (same && confirmMerge !== same.id) {
        // Antes de juntarlo con el que ya está en esta carpeta, se pregunta (nunca se mezcla sin avisar)
        confirmMerge = same.id;
        const box = el.querySelector('.eq-same');
        const on = same.places.map((pl) => sheetLabel(pl.sheet));
        box.innerHTML = `<strong>Ya hay «${esc(same.display)}» en ${esc(folderName(where))}</strong>${on.length ? ` (en ${esc(on.join(', '))})` : ''}.
          Si es el mismo, pulsa <strong>Ubicar aquí</strong> y se marcará también en este plano. Si es otro, cámbiale el nombre.`;
        box.classList.remove('hidden');
        el.querySelector('[type=submit]').textContent = 'Ubicar aquí';
        form.querySelector('[name=code]').classList.add('invalid');
        return false;
      }
      if (same) {
        doc = await saveItem(ctx, same, { pins: [...(same.doc.pins || []).filter((x) => x.sheetId !== sheet.id), { sheetId: sheet.id, x: point.x, y: point.y }] });
        toast(`${same.display} se ubicó también en este plano`, 'info', { important: true });
      } else {
        doc = await saveEquip(ctx.project.id, code.key, {
          display: code.display, cat: category, scope: where, name: v.name.trim(), manual: true,
          pins: sheet ? [{ sheetId: sheet.id, x: point.x, y: point.y }] : [],
        });
      }
      onSaved(doc);
    },
  });
  const select = el.querySelector('select[name=cat]');
  const newcat = el.querySelector('.eq-newcat');
  select?.addEventListener('change', () => {
    newcat.classList.toggle('hidden', select.value !== '__new');
    if (select.value === '__new') newcat.querySelector('input').focus();
  });
  noSpaceAfterDot(el.querySelector('[name=code]'));
  el.querySelector('[name=code]').addEventListener('input', (e) => {
    e.target.classList.remove('invalid');
    if (!confirmMerge) return;
    confirmMerge = '';
    el.querySelector('.eq-same').classList.add('hidden');
    el.querySelector('[type=submit]').textContent = 'Agregar';
  });
}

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
 * Archivos del .zip de fotos (nº 174, 181): «Carpeta/Subcarpeta/<Categoría en plural>/<elemento>/<elemento>_01.jpg». La carpeta
 * es la del elemento (`scope`; sin plano, «Sin carpeta»). Fotos y vídeos, en el orden de la ficha.
 */
async function equipmentPhotoEntries(items) {
  const entries = [];
  const usedDirs = new Map(); // carpeta del equipo → equipo (dos equipos con el mismo nombre no se mezclan)
  for (const it of items) {
    const scope = it.scope && it.scope !== ROOT ? it.scope : ROOT;
    const folders = [...(scope === ROOT ? ['Sin carpeta'] : scope.split('/').map(pathSafe)), pathSafe(catPlural(it.cat))];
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
        <div class="eq-filters">
          <button type="button" class="eq-filter ${state.status ? '' : 'active'}" data-status="">Todos <b>${all.length}</b></button>
          ${equipStatuses().map((s) => `<button type="button" class="eq-filter ${state.status === s.id ? 'active' : ''}" data-status="${s.id}" style="--c:${s.color}"><span class="eq-dot"></span>${esc(s.label)} <b>${counts[s.id]}</b>${pct(counts[s.id])}</button>`).join('')}
          ${unplaced ? `<button type="button" class="eq-filter eq-filter-unplaced ${state.unplaced ? 'active' : ''}" data-unplaced aria-pressed="${!!state.unplaced}">${icon('alert', 15)} Sin ubicar <b>${unplaced}</b>${pct(unplaced)}</button>` : ''}
        </div>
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
    body.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => {
      state.status = view.dataset[stKey] = b.dataset.status;
      draw();
    }));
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
    listenWhile(wrap, document, 'keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    });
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

/** Libro de Excel (nº 164): hoja «Equipos» (una fila por elemento), «Resumen» (categorías × estados) y «Por carpeta». */
export function equipmentWorkbook(ctx, items, { folder = '', kind = 'equip' } = {}) {
  const K = KINDS[kind];
  const when = (t) => (t ? new Date(t) : null);
  // Carpeta y subcarpetas en columnas separadas (nº 171): «Carpeta», «Subcarpeta», «Subcarpeta 2»… tantas como niveles haya
  const partsOf = (f) => (f === ROOT ? ['Sin carpeta'] : f.split('/'));
  const levels = Math.max(1, ...items.map((it) => partsOf(it.scope).length));
  const levelHeaders = Array.from({ length: levels }, (_, i) => (i === 0 ? 'Carpeta' : i === 1 ? 'Subcarpeta' : `Subcarpeta ${i}`));
  const equipos = {
    name: K.title,
    columns: [
      { header: 'Nombre', width: 18 }, { header: 'Categoría', width: 16 }, { header: 'Estado', width: 26, wrap: true }, ...equipStatuses().map((st) => ({ header: st.label, width: Math.max(10, Math.min(22, st.label.length + 3)) })),
      ...levelHeaders.map((header) => ({ header, width: 20 })), { header: 'Descripción', width: 32, wrap: true }, { header: 'Notas', width: 40, wrap: true },
      { header: 'Nº de planos', width: 12 }, { header: 'Planos', width: 48, wrap: true }, { header: 'Fotos y vídeos', width: 14 },
      { header: 'Agregado por', width: 20 }, { header: 'Actualizado', width: 17 }, { header: 'Actualizado por', width: 20 },
    ],
    rows: items.map((it) => [
      it.display, it.cat, shownStatuses(it).map((x) => x.label).join(', '), ...equipStatuses().map((st) => (hasStatus(it, st.id) ? 'Sí' : 'No')), ...levelHeaders.map((_, i) => partsOf(it.scope)[i] || ''), it.doc?.name || '', it.doc?.notes || '',
      it.places.length, it.places.map((p) => sheetLabel(p.sheet)).join('\n'), it.doc?.photoIds?.length || 0,
      it.doc?.author || '', when(it.doc?.updatedAt), it.doc?.editedBy || '',
    ]),
  };
  // Resumen: cuántos elementos de cada categoría hay en cada estado
  const cats = [...new Set(items.map((it) => it.cat))].sort(catOrder);
  const count = (cat, st) => items.filter((it) => it.cat === cat && (!st || hasStatus(it, st))).length;
  const resumen = {
    name: 'Resumen',
    columns: [{ header: 'Categoría', width: 24 }, ...equipStatuses().map((s) => ({ header: s.label, width: 13 })), { header: 'Total', width: 10 }],
    rows: [
      ...cats.map((c) => [c, ...equipStatuses().map((s) => count(c, s.id)), count(c)]),
      ['TOTAL', ...equipStatuses().map((s) => items.filter((it) => hasStatus(it, s.id)).length), items.length],
    ],
  };
  // Resumen por carpeta y subcarpeta (solo en la lista de todo el proyecto y si hay más de una)
  const tree = folderTree(items);
  const sheetsOut = [equipos, resumen];
  if (!folder && tree.length > 1) {
    sheetsOut.push({
      name: 'Por carpeta',
      columns: [...levelHeaders.map((header) => ({ header, width: 22 })), ...equipStatuses().map((s) => ({ header: s.label, width: 13 })), { header: 'Total', width: 10 }],
      rows: tree.map((f) => [...levelHeaders.map((_, i) => (i === f.depth ? f.name : i < f.depth ? partsOf(f.id)[i] : '')), ...equipStatuses().map((s) => inFolder(items, f.id).filter((it) => hasStatus(it, s.id)).length), f.count]),
    });
  }
  return buildXlsx(sheetsOut, { title: `${K.title} · ${ctx.project.name || ''}${folder ? ` · ${folder}` : ''}` });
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
function pickSheetForEquip(ctx, item, closeFicha) {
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

/** Menú de un elemento ubicado en el plano (pulsación larga o clic derecho, nº 191): ver la ficha, moverlo o quitarlo del plano. */
export function equipPinMenu(name, { view, move, remove }, list = 'Equipos') {
  const { el, close } = modal({
    title: name,
    sheet: true,
    body: `
      <div class="photo-source">
        <button type="button" class="source-btn" data-act="view">${ICON_EYE}<span><strong>Ver ficha</strong><small>Estado, notas y fotos</small></span></button>
        <button type="button" class="source-btn" data-act="move">${ICON_MOVE}<span><strong>Mover</strong><small>Toca el nuevo punto en el plano</small></span></button>
        <button type="button" class="source-btn source-danger" data-act="remove">${ICON_TRASH}<span><strong>Quitar de este plano</strong><small>Sigue en la lista de ${esc(list)}</small></span></button>
      </div>`,
  });
  const acts = { view, move, remove };
  el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    close();
    acts[b.dataset.act]?.();
  }));
}

/**
 * Capa del visor con los elementos ubicados en el plano (etiquetas verdes con su nombre). Devuelve `at(p, pad)`: el elemento
 * bajo el punto `p` (0-1) con un margen `pad = [mx, my]` para el dedo, o null. Se recuerda por dispositivo si se ve o no.
 */
export function mountEquipLayer(view, ctx, sheet) {
  const box = view.querySelector('#equip-links');
  // Dos interruptores en 👁 (nº 200): «Equipos» y «Tableros», recordados por dispositivo
  const layers = {
    equip: { chip: view.querySelector('#filter-equip'), key: 'obraplan.equipLinks', on: true },
    board: { chip: view.querySelector('#filter-board'), key: 'obraplan.boardLinks', on: true },
  };
  for (const l of Object.values(layers)) {
    try {
      l.on = localStorage.getItem(l.key) !== '0';
    } catch {
      /* sin almacenamiento */
    }
  }
  const apply = () => {
    for (const [k, l] of Object.entries(layers)) {
      l.chip?.classList.toggle('active', l.on);
      box.classList.toggle(`hide-${k}`, !l.on);
    }
  };
  apply();
  for (const l of Object.values(layers)) {
    if (!l.chip) continue;
    l.chip.onclick = () => {
      l.on = !l.on;
      try {
        localStorage.setItem(l.key, l.on ? '1' : '0');
      } catch {
        /* sin almacenamiento */
      }
      apply();
    };
  }
  let pins = [];
  const render = () => loadItems(ctx)
    .then((items) => {
      pins = items.filter((it) => it.scope === scopeOf(sheet)).flatMap((it) => it.places.filter((pl) => pl.sheet.id === sheet.id).map((pl) => ({ id: it.id, key: it.key, cat: it.cat, kind: kindOf(it), text: it.display, color: statusOfItem(it).color, x: pl.pin.x, y: pl.pin.y })));
      if (!box.isConnected) return;
      // Tableros con etiqueta cuadrada (`is-board`), equipos redondeada
      box.innerHTML = pins.map((e) => `<span class="equip-pin${e.kind === 'board' ? ' is-board' : ''}" data-equip-pin="${esc(e.id)}" title="${esc(e.cat)} ${esc(e.text)}: ver la ficha" style="left:${e.x * 100}%;top:${e.y * 100}%;--c:${e.color};--ink:${inkOn(e.color)}"><b>${esc(e.text)}</b></span>`).join('');
      for (const [k, l] of Object.entries(layers)) {
        if (!l.chip) continue;
        const n = pins.filter((e) => e.kind === k).length;
        l.chip.textContent = `${KINDS[k].title} (${n})`;
        l.chip.classList.toggle('hidden', !n);
      }
    })
    .catch(logError('Equipos en el plano'));
  render();
  return {
    at(p, [mx, my]) {
      // Las etiquetas quedan encima del punto: zona de toque más amplia (solo las capas visibles)
      return pins.find((e) => layers[e.kind].on && Math.abs(p.x - e.x) <= mx * 4 && p.y <= e.y + my && p.y >= e.y - my * 5) || null;
    },
    refresh: render,
    pinOf: (id) => pins.find((e) => e.id === id) || pins.find((e) => e.key === id) || null,
  };
}
