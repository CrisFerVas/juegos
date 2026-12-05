// Ventanas de Equipos y Tableros (nº 205): nueva categoría, Categorías, Estados (nº 194) y «Agregar» un elemento (nº 181-183).

import { esc, modal, toast, confirmDialog } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { equipStatuses, setEquipStatuses, DEFAULT_STATUS, newStatusId, inkOn, equipCats, setEquipCats, addEquipCat, cleanCat, codeKey, saveEquip, scopeOf, BOARD_CAT, isBoardCat } from '../plans/equipment.js';
import { sheetLabel } from './sheetpicker.js';
import { ROOT, folderName, kindOfCat, kindOf, loadItems, saveItem } from '../plans/equipitems.js';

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
export function categoriesDialog(onChange) {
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
export function statusesDialog(usage, onChange) {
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
export const catOptions = (current) => {
  const list = equipCats();
  const all = current && !list.includes(current) ? [current, ...list] : list;
  return `${all.map((c) => `<option value="${esc(c)}" ${c === current ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">＋ Nueva categoría…</option>`;
};

/**
 * Campo del nombre o código (nº 183): el teclado del teléfono (p. ej. Samsung) pone un espacio solo después de «.», y «UI-2.»
 * acababa en «UI-2. 12». Mientras se escribe, se quita el espacio que sigue a «.», «/», «-» o «_» (sin mover el cursor).
 */
export function noSpaceAfterDot(input) {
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
