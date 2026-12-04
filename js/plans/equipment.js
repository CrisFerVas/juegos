// Equipos, tableros y otros elementos de la obra (nº 141; desde la v186, nº 181, se agregan a mano en el plano con «+ Agregar»
// y una categoría). Cada uno es un documento del almacén `equipment` con su estado, descripción, notas, fotos, la carpeta del
// plano donde se agregó (`scope`, cada carpeta tiene los suyos) y los puntos donde está en los planos (`pins`).

import { db, uid } from '../core/db.js';
import { userName } from '../core/ui.js';
import { normPath } from './folders.js';

/** Estados de serie de un equipo en obra, en orden. Desde la v199 (nº 194) se pueden cambiar en Equipos › Estados. */
export const DEFAULT_STATUS = [
  { id: 'pending', label: 'Pendiente', color: '#94a3b8' },
  { id: 'installed', label: 'Instalado', color: '#3b82f6' },
  { id: 'tested', label: 'Probado', color: '#f59e0b' },
  { id: 'running', label: 'En marcha', color: '#22c55e' },
];
const STATUS_KEY = 'obraplan.equipStatus';
const HEX = /^#[0-9a-f]{6}$/i;
const cleanStatus = (s) => ({
  id: String(s?.id || '').slice(0, 40),
  label: String(s?.label || '').replace(/\s+/g, ' ').trim().slice(0, 30),
  color: HEX.test(s?.color || '') ? s.color.toLowerCase() : '#94a3b8',
});
let statusMemo = { raw: undefined, list: DEFAULT_STATUS };
/** Estados configurados (nombre y color comunes a todos los equipos; por usuario, se sincronizan con las preferencias). */
export function equipStatuses() {
  let raw = null;
  try {
    raw = localStorage.getItem(STATUS_KEY);
  } catch {
    /* sin almacenamiento */
  }
  if (raw === statusMemo.raw) return statusMemo.list;
  let list = DEFAULT_STATUS;
  try {
    const saved = JSON.parse(raw);
    if (Array.isArray(saved)) {
      const clean = saved.map(cleanStatus).filter((s, i, all) => s.id && s.label && all.findIndex((x) => x.id === s.id) === i);
      if (clean.length) list = clean;
    }
  } catch {
    /* valor dañado */
  }
  statusMemo = { raw, list };
  return list;
}
export function setEquipStatuses(list) {
  const clean = (list || []).map(cleanStatus).filter((s, i, all) => s.id && s.label && all.findIndex((x) => x.id === s.id) === i);
  try {
    if (clean.length) localStorage.setItem(STATUS_KEY, JSON.stringify(clean));
    else localStorage.removeItem(STATUS_KEY);
  } catch {
    /* sin almacenamiento */
  }
  return equipStatuses();
}
export const newStatusId = () => `st-${uid()}`;
/** Estado de un equipo; uno que ya no existe (se quitó de la lista) cuenta como el primero. */
export const equipStatus = (id) => {
  const list = equipStatuses();
  return list.find((s) => s.id === id) || list[0];
};
/**
 * Estados marcados de un elemento (nº 196): cada estado se marca por separado (p. ej. «Probado» sin «Liberado»). `doc.marks` =
 * ids marcados, sin el primero de la lista («Pendiente» = ninguno marcado); los documentos anteriores solo tenían `status`.
 * Devuelve los ids en el orden de la lista; uno que ya no existe no cuenta.
 */
export function marksOf(doc) {
  const list = equipStatuses();
  const first = list[0].id;
  const ids = Array.isArray(doc?.marks) ? doc.marks : doc?.status && doc.status !== first ? [doc.status] : [];
  return list.filter((s) => s.id !== first && ids.includes(s.id)).map((s) => s.id);
}
/** Estado principal (color de la etiqueta y de la fila): el último marcado en el orden de la lista, o el primero si no hay. */
export const mainStatusOf = (doc) => {
  const m = marksOf(doc);
  return equipStatus(m[m.length - 1]);
};
/** Texto legible sobre un color: oscuro si el fondo es claro, blanco si es oscuro. */
export function inkOn(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  return L > 0.4 ? '#111827' : '#ffffff';
}

// ---------- Categorías (nº 181; por usuario, se sincronizan con las preferencias) ----------
// Desde la v186 los equipos ya no se leen del texto de los planos: se agregan a mano en el visor con «+ Agregar», eligiendo una
// categoría (Equipo, Tablero… o una creada por el usuario).
const CATS_KEY = 'obraplan.equipCats';
export const DEFAULT_CATS = ['Equipo'];
// Los tableros van aparte (nº 200): sección «Tableros», con los mismos estados que los equipos. Un elemento es un tablero si su
// categoría es «Tablero»; esa categoría ya no sale en la lista de categorías de los equipos.
export const BOARD_CAT = 'Tablero';
/** «  válvula  de corte » → «Válvula de corte» (máx. 30 caracteres). */
export const cleanCat = (t) => {
  const s = String(t || '').replace(/\s+/g, ' ').trim().slice(0, 30);
  return s ? s[0].toLocaleUpperCase('es') + s.slice(1) : '';
};
const sameCat = (a, b) => cleanCat(a).localeCompare(cleanCat(b), 'es', { sensitivity: 'base' }) === 0;
export const isBoardCat = (c) => sameCat(c, BOARD_CAT);

export function equipCats() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(CATS_KEY));
  } catch {
    /* sin almacenamiento o valor dañado */
  }
  const list = (Array.isArray(saved) ? saved.map(cleanCat).filter(Boolean) : DEFAULT_CATS).filter((c) => !isBoardCat(c));
  return list.filter((c, i) => list.findIndex((x) => sameCat(x, c)) === i);
}
export function setEquipCats(list) {
  const clean = list.map(cleanCat).filter((c) => c && !isBoardCat(c)).filter((c, i, all) => all.findIndex((x) => sameCat(x, c)) === i);
  try {
    localStorage.setItem(CATS_KEY, JSON.stringify(clean));
  } catch {
    /* sin almacenamiento */
  }
  return equipCats();
}
/** Añade una categoría (si ya existe, devuelve la que había, con su forma). */
export function addEquipCat(name) {
  const c = cleanCat(name);
  if (!c) return '';
  const had = equipCats().find((x) => sameCat(x, c));
  if (had) return had;
  setEquipCats([...equipCats(), c]);
  return c;
}
/** Categoría de un documento. Los anteriores a la v186 no tienen: los tableros (TG, TD, TF, TC) son «Tablero»; el resto, «Equipo». */
export const catOf = (doc) => cleanCat(doc?.cat) || (/^T[GDFC]-/.test(doc?.key || '') ? BOARD_CAT : 'Equipo');
/** ¿Es un tablero (sección «Tableros», nº 200)? */
export const isBoard = (doc) => isBoardCat(catOf(doc));
/** Plural para los títulos de la lista: Equipo → Equipos, Sensor → Sensores, Luz → Luces. */
export function catPlural(c) {
  const w = c.split(' ');
  const s = w[0];
  w[0] = /[aeiouáéó]$/i.test(s) ? `${s}s` : /z$/i.test(s) ? `${s.slice(0, -1)}ces` : /s$/i.test(s) ? s : `${s}es`;
  return w.join(' ');
}

/** Nombre escrito a mano → { key, display }. Los códigos se normalizan («UMA 01» = «UMA-01» = «UMA-1»); cualquier otro nombre vale tal cual. */
export function codeKey(text) {
  // Sin espacios junto a los separadores («UI-2. 04/1» → «UI-2.04/1») y con guion normal
  const display = String(text || '').replace(/\s+/g, ' ').replace(/\s*([./\-‐‑–—])\s*/g, '$1').replace(/[‐‑–—]/g, '-').trim().slice(0, 60);
  if (!display) return null;
  const code = parseCode(display);
  return { key: code?.key || display.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), display };
}

/** Orden natural de códigos: UMA-2 antes que UMA-10. */
export const byCode = (a, b) => a.localeCompare(b, 'es', { numeric: true });

// ---------- Datos del usuario (almacén `equipment`) ----------
/** Documentos de equipos del proyecto (sin los de la papelera). */
export async function equipDocs(projectId) {
  return (await db.byProject('equipment', projectId)).filter((d) => !d.trashedAt);
}

/**
 * Cada carpeta tiene sus propios equipos (nº 172): «VE-SAN1» en «Estación 02/Ventilación» y en «Estación 03/Ventilación» son dos
 * equipos con estado, notas y fotos aparte. `scope` = ruta completa de la carpeta del plano donde se agregó ('/' = sin carpeta).
 */
export const scopeOf = (sheet) => normPath(sheet?.folder) || '/';
export const equipId = (key, scope) => (scope ? `${key}@${scope}` : key);
export const splitEquipId = (id) => {
  const i = String(id).indexOf('@');
  return i < 0 ? { key: id, scope: null } : { key: id.slice(0, i), scope: id.slice(i + 1) };
};

/** Guarda los cambios de un equipo (crea su documento la primera vez). */
export async function saveEquip(projectId, key, patch, existing = null) {
  const now = Date.now();
  const doc = existing ? { ...existing } : { id: uid(), projectId, key, status: 'pending', name: '', notes: '', photoIds: [], createdAt: now, author: userName() };
  Object.assign(doc, patch, { updatedAt: now, editedBy: userName() });
  await db.put('equipment', doc);
  return doc;
}

/** Código normalizado: «UMA 01», «UMA-1» y «uma_01» son el mismo («UMA-1»); «UI-3.11/2» y «VE-SAN2» se conservan enteros. */
const keyOf = (prefix, n, suffix, ext = '', sub = '') => `${prefix}-${sub}${parseInt(n, 10)}${suffix || ''}${ext}`;

/** Código válido escrito a mano («uma 3» → { key: 'UMA-3', prefix: 'UMA', display: 'UMA-3' }; también «UI-3.11/2», «VE-SAN2») o null. */
export function parseCode(text) {
  // Espacios alrededor de los separadores no cuentan («UI-2. 04/1», «UI - 2 / 1» = «UI-2.04/1», «UI-2/1»)
  text = String(text || '').trim().replace(/\s*([./_\-‐‑–—])\s*/g, '$1').replace(/[‐‑–—]/g, '-');
  const m = /^\s*([A-Za-z]{1,5})(?:[-_]([A-Za-z]{1,6})-?|[-_ ]?)(\d{1,3})([A-Za-z]?)((?:[./-]\d{1,4}[A-Za-z]?)*)\s*$/.exec(text || '');
  if (m) {
    const [prefix, sub, suffix, ext] = [m[1], m[2] || '', m[4], m[5]].map((x) => x.toUpperCase());
    return { key: keyOf(prefix, m[3], suffix, ext, sub), prefix, display: `${prefix}-${sub}${m[3]}${suffix}${ext}` };
  }
  // Sin número (nº 152): «VI-OCU», «VE SAN» o un nombre de una palabra («CHILLER»). Letras, cifras y separadores; el tipo
  // es lo que va antes del primer separador.
  const t = text.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_]+/g, '-').replace(/([-./])[-./]+/g, '$1');
  if (!/^[A-Z][A-Z0-9]*(?:[-./][A-Z0-9]+)*$/.test(t) || t.length > 24) return null;
  const prefix = t.split(/[-./]/)[0].replace(/\d.*$/, '').slice(0, 6);
  return { key: t, prefix, display: t };
}
