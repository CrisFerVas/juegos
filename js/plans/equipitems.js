// Elementos de Equipos y Tableros como los muestra la app (sacado de views/equipment.js, nº 205): carpetas (nº 169-172, 182),
// equipos frente a tableros (nº 200), carga de la lista a partir de los documentos del almacén `equipment` y sus estados.
// La configuración (estados, categorías, códigos) y el guardado están en plans/equipment.js.

import { toast } from '../core/ui.js';
import { equipStatuses, marksOf, mainStatusOf, equipStatus, equipCats, catOf, equipDocs, saveEquip, byCode, scopeOf, isBoardCat } from './equipment.js';
import { normPath } from './folders.js';

// Carpetas (nº 169-170, 172): cada elemento es de la carpeta del plano donde se agregó (`scope`, ruta completa); los que no
// están en ningún plano van en «Sin carpeta» (ROOT). Elegir una carpeta incluye sus subcarpetas.
export const ROOT = '/';
const inside = (path, f) => (f === ROOT ? path === ROOT : path === f || path.startsWith(`${f}/`));
export const folderName = (f) => (f === ROOT ? 'Sin carpeta' : f.split('/').join(' › '));

// Equipos y tableros (nº 200): dos secciones con la misma pantalla, ficha y estados, pero cada una con sus elementos. Un
// elemento es un tablero si su categoría es «Tablero»; el mismo nombre en Equipos y en Tableros son dos elementos distintos.
export const KINDS = {
  equip: { route: 'equipment', title: 'Equipos', one: 'equipo', many: 'equipos', file: 'Equipos', icon: 'fan' },
  board: { route: 'boards', title: 'Tableros', one: 'tablero', many: 'tableros', file: 'Tableros', icon: 'grid' },
};
export const kindOfCat = (c) => (isBoardCat(c) ? 'board' : 'equip');
export const kindOf = (it) => kindOfCat(it.cat);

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
  const items = docs.filter((d) => !d.dismissed).map((d) => itemOf(ctx, d)).sort((a, b) => byCode(a.display, b.display));
  last = { pid: ctx.project.id, items };
  return items;
}
// Última lista leída: al cambiar de plano las etiquetas salen con ella al momento, mientras se vuelve a leer (nº 265)
let last = null;
export const knownItems = (ctx) => (last?.pid === ctx.project.id ? last.items : null);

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

export const statusOfItem = (it) => mainStatusOf(it.doc);
/** ¿Cuenta el elemento en ese estado? El primero («Pendiente») = sin ninguno marcado; los demás, si está marcado (nº 196). */
export const hasStatus = (it, id) => {
  const m = marksOf(it.doc);
  return id === equipStatuses()[0].id ? !m.length : m.includes(id);
};
/** Estados marcados, o el primero si no hay ninguno. */
export const shownStatuses = (it) => {
  const m = marksOf(it.doc);
  return m.length ? m.map((id) => equipStatus(id)) : [equipStatuses()[0]];
};
/** Guarda un cambio; un documento antiguo sin carpeta pasa a tener la suya. */
export async function saveItem(ctx, item, patch) {
  const saved = await saveEquip(ctx.project.id, item.key, { ...(item.doc?.scope ? {} : { scope: item.scope }), ...patch }, item.doc);
  item.doc = saved;
  return saved;
}
export const inFolder = (items, folder) => (folder ? items.filter((it) => inside(it.scope, folder)) : items);
/** Árbol de carpetas con elementos, en orden (cada carpeta seguida de sus subcarpetas; «Sin carpeta» al final):
 *  [{ id, name, depth, count }], `count` = elementos de esa carpeta y sus subcarpetas. */
export function folderTree(items) {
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
export function catOrder(a, b) {
  const list = equipCats();
  const ia = list.indexOf(a), ib = list.indexOf(b);
  return (ia < 0 ? 1e3 : ia) - (ib < 0 ? 1e3 : ib) || a.localeCompare(b, 'es');
}
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
