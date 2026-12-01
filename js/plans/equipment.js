// Lista de equipos sacada de los planos (nº 141). Con el texto que la app ya lee de los PDF (plantext.js) se buscan los
// códigos de equipos («UMA-01», «VEX-02», «FC-3A», «TG-1»…) por su prefijo y se agrupan: cada equipo dice en qué planos y en
// qué punto aparece. Lo que el usuario añade (estado, descripción, notas, fotos) se guarda en el almacén `equipment`, un
// documento por equipo identificado por su código normalizado (`key`), así que sobrevive a nuevas versiones del plano.

import { db, uid } from '../core/db.js';
import { userName } from '../core/ui.js';
import { sheetTextIndex, hasText } from './plantext.js';
import { sheetCodes, spanBox } from './autolinks.js';

/** Prefijos que se buscan por defecto (climatización, ventilación, bombeo y tableros) y el nombre de cada tipo. */
export const EQUIP_TYPES = {
  UMA: 'Unidades manejadoras de aire', UMAE: 'Unidades manejadoras de aire exterior', AHU: 'Unidades manejadoras de aire',
  FC: 'Fancoils', FCU: 'Fancoils', UE: 'Unidades exteriores', UC: 'Unidades condensadoras', CU: 'Unidades condensadoras',
  UI: 'Unidades interiores', VRF: 'Sistemas VRF', RTU: 'Equipos de cubierta (rooftop)',
  VEX: 'Ventiladores de extracción', VE: 'Ventiladores de extracción', EXT: 'Extractores', EX: 'Extractores',
  VIN: 'Ventiladores de inyección', VI: 'Ventiladores de inyección', INY: 'Inyectores', IN: 'Inyectores', UV: 'Unidades de ventilación',
  CH: 'Enfriadoras (chillers)', CHL: 'Enfriadoras (chillers)', ENF: 'Enfriadoras', TR: 'Torres de enfriamiento',
  BAH: 'Bombas de agua helada', BAC: 'Bombas de agua de condensación', BC: 'Bombas', BOM: 'Bombas',
  VAV: 'Cajas de caudal variable', CAV: 'Cajas de caudal constante',
  TG: 'Tableros generales', TD: 'Tableros de distribución', TF: 'Tableros de fuerza', TC: 'Tableros de control',
};

/** Estados de un equipo en obra, en orden. */
export const EQUIP_STATUS = [
  { id: 'pending', label: 'Pendiente', color: '#94a3b8' },
  { id: 'installed', label: 'Instalado', color: '#3b82f6' },
  { id: 'tested', label: 'Probado', color: '#f59e0b' },
  { id: 'running', label: 'En marcha', color: '#22c55e' },
];
export const equipStatus = (id) => EQUIP_STATUS.find((s) => s.id === id) || EQUIP_STATUS[0];

// ---------- Prefijos (por usuario, se sincronizan con las preferencias) ----------
// Se guardan solo los cambios respecto a la lista de serie: { add: [...], remove: [...] } (nº 148). Así los prefijos que la app
// añada en versiones nuevas (p. ej. EX, IN y UV en la v151) aparecen también a quien ya había cambiado la lista. Antes se guardaba
// la lista entera (un array): se convierte al leerla.
const PREFIX_KEY = 'obraplan.equipPrefixes';
/** Prefijos que llegaron después de que se pudiera guardar la lista entera: una lista antigua no los quitaba a propósito. */
const ADDED_LATER = ['EX', 'IN', 'UV'];
const DEFAULTS = () => Object.keys(EQUIP_TYPES);
/** «UMA», «uma», «VE-SAN2» → «UMA», «UMA», «VE»: las letras del principio (hasta 6). */
export const cleanPrefix = (p) => (String(p || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[A-Z]+/)?.[0] || '').slice(0, 6);

function prefixChanges() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(PREFIX_KEY));
  } catch {
    /* sin almacenamiento o valor dañado */
  }
  if (Array.isArray(saved)) {
    // Formato antiguo (lista entera)
    const list = new Set(saved.map(cleanPrefix).filter(Boolean));
    const defs = DEFAULTS();
    return { add: [...list].filter((p) => !defs.includes(p)), remove: defs.filter((p) => !list.has(p) && !ADDED_LATER.includes(p)) };
  }
  const list = (x) => (Array.isArray(x) ? [...new Set(x.map(cleanPrefix).filter(Boolean))] : []);
  return { add: list(saved?.add), remove: list(saved?.remove) };
}

export function equipPrefixes() {
  const { add, remove } = prefixChanges();
  const list = [...DEFAULTS().filter((p) => !remove.includes(p)), ...add.filter((p) => !DEFAULTS().includes(p))];
  return list.length ? [...new Set(list)] : DEFAULTS();
}
/** Guarda la lista que se ve (se convierte en cambios respecto a la de serie). Devuelve la lista guardada. */
export function setEquipPrefixes(list) {
  const clean = [...new Set(list.map(cleanPrefix).filter(Boolean))];
  const defs = DEFAULTS();
  const add = clean.filter((p) => !defs.includes(p));
  const remove = clean.length ? defs.filter((p) => !clean.includes(p)) : [];
  try {
    if (!add.length && !remove.length) localStorage.removeItem(PREFIX_KEY);
    else localStorage.setItem(PREFIX_KEY, JSON.stringify({ add, remove }));
  } catch {
    /* sin almacenamiento */
  }
  return equipPrefixes();
}
export const typeLabel = (prefix) => EQUIP_TYPES[prefix] || `Equipos ${prefix}`;

// ---------- Detección en el texto de los planos ----------
/**
 * Código normalizado: «UMA 01», «UMA-1» y «uma_01» son el mismo equipo («UMA-1»). Lo que sigue al número también es parte
 * del código: «UI-3.11/2» (unidad 2 del local 3.11) y «UI-3.11/1» son equipos distintos (nº 144). Entre el prefijo y el número
 * puede ir una palabra corta del sistema o del local: «VE-SAN2» (ventilador del sanitario 2) = «VE-SAN-2» (nº 145).
 */
const keyOf = (prefix, n, suffix, ext = '', sub = '') => `${prefix}-${sub}${parseInt(n, 10)}${suffix || ''}${ext.replace(/[‐‑–—]/g, '-')}`;
// Guiones que usan los programas de dibujo (AutoCAD escribe a veces «UI–3» con guion largo)
const DASH = '\\-‐‑–—';

function codeRegex(prefixes) {
  const alt = [...prefixes].sort((a, b) => b.length - a.length).join('|');
  // Solo en mayúsculas, como se rotulan los equipos en los planos (así no se confunden con palabras normales). Tras el prefijo,
  // con guion, una palabra corta opcional («VE-SAN2», «UE-AA01»; sin guion no, para no tomar «VER 2»); tras el número, cualquier
  // número de tramos «.11», «/2», «-A1» («UI-3.11/2»)
  return new RegExp(`(^|[^A-Za-z0-9])(${alt})(?:[${DASH}_]([A-Z]{1,6})[${DASH}_]?|[${DASH}_ ]?)(\\d{1,3})([A-Z]?)((?:[./${DASH}]\\d{1,4}[A-Z]?)*)(?![A-Za-z0-9])`, 'g');
}

// Códigos solo con letras tras el guion (nº 152): «VI-OCU», «VE-SAN» (sin número). Con guion obligatorio y en mayúsculas; no
// valen si siguen cifras o tramos («VE-SAN2» y «VI-OCU-2» los toma la expresión de arriba).
function wordRegex(prefixes) {
  const alt = [...prefixes].sort((a, b) => b.length - a.length).join('|');
  return new RegExp(`(^|[^A-Za-z0-9])(${alt})[${DASH}_]([A-Z]{2,8})(?![A-Za-z0-9]|[${DASH}_./]\\d)`, 'g');
}

/** Códigos de equipos escritos en un plano: [{ key, prefix, text, b }] (b = caja 0-1 de la hoja). */
export async function sheetEquipment(sheet, sheets, prefixes = equipPrefixes()) {
  if (!hasText(sheet) || !prefixes.length) return [];
  const planCodes = sheetCodes(sheets); // los códigos de planos («E-01») no son equipos
  const re = codeRegex(prefixes);
  const words = wordRegex(prefixes);
  const out = [];
  for (const it of await sheetTextIndex(sheet)) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(it.s))) {
      const [, lead, prefix, sub = '', n, suffix, ext] = m;
      if (!ext && !sub && planCodes.has(`${prefix}${parseInt(n, 10)}${suffix}`)) continue;
      const start = m.index + lead.length;
      out.push({ key: keyOf(prefix, n, suffix, ext, sub), prefix, text: it.s.slice(start, re.lastIndex), b: spanBox(it, start, re.lastIndex) });
    }
    words.lastIndex = 0;
    while ((m = words.exec(it.s))) {
      const [, lead, prefix, word] = m;
      const start = m.index + lead.length;
      out.push({ key: `${prefix}-${word}`, prefix, text: it.s.slice(start, words.lastIndex), b: spanBox(it, start, words.lastIndex) });
    }
  }
  return out;
}

/**
 * Equipos de todos los planos PDF: Map key → { key, prefix, display, places: [{ sheet, text, b, count }] }.
 * `onProgress(hechos, total)` mientras se lee el texto (la primera vez de cada plano tarda; luego queda guardado).
 */
export async function scanEquipment(sheets, { prefixes = equipPrefixes(), onProgress = () => {}, isCancelled = () => false } = {}) {
  const list = sheets.filter(hasText);
  const found = new Map();
  let done = 0;
  onProgress(0, list.length);
  for (const sheet of list) {
    if (isCancelled()) break;
    const hits = await sheetEquipment(sheet, sheets, prefixes).catch(() => []);
    for (const h of hits) {
      const eq = found.get(h.key) || { key: h.key, prefix: h.prefix, display: h.text, forms: new Map(), places: [] };
      eq.forms.set(h.text, (eq.forms.get(h.text) || 0) + 1);
      const place = eq.places.find((p) => p.sheet.id === sheet.id);
      if (place) place.count++;
      else eq.places.push({ sheet, text: h.text, b: h.b, count: 1 });
      found.set(h.key, eq);
    }
    onProgress(++done, list.length);
  }
  // Se muestra la forma más escrita en los planos («UMA-01» antes que «UMA 01»)
  for (const eq of found.values()) {
    eq.display = [...eq.forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
      .replace(/^([A-Z]+)[_ ‐‑–—]/, '$1-').replace(/[‐‑–—]/g, '-');
    delete eq.forms;
  }
  return found;
}

/** Orden natural de códigos: UMA-2 antes que UMA-10. */
export const byCode = (a, b) => a.localeCompare(b, 'es', { numeric: true });

// ---------- Datos del usuario (almacén `equipment`) ----------
/** Documentos de equipos del proyecto, por código. */
export async function equipDocs(projectId) {
  const docs = await db.byProject('equipment', projectId);
  return new Map(docs.filter((d) => !d.trashedAt).map((d) => [d.key, d]));
}

/** Guarda los cambios de un equipo (crea su documento la primera vez). */
export async function saveEquip(projectId, key, patch, existing = null) {
  const now = Date.now();
  const doc = existing ? { ...existing } : { id: uid(), projectId, key, status: 'pending', name: '', notes: '', photoIds: [], createdAt: now, author: userName() };
  Object.assign(doc, patch, { updatedAt: now, editedBy: userName() });
  await db.put('equipment', doc);
  return doc;
}

/** Código válido escrito a mano («uma 3» → { key: 'UMA-3', prefix: 'UMA', display: 'UMA-3' }; también «UI-3.11/2», «VE-SAN2») o null. */
export function parseCode(text) {
  const m = /^\s*([A-Za-z]{1,5})(?:[-_]([A-Za-z]{1,6})-?|[-_ ]?)(\d{1,3})([A-Za-z]?)((?:[./-]\d{1,4}[A-Za-z]?)*)\s*$/.exec(text || '');
  if (m) {
    const [prefix, sub, suffix, ext] = [m[1], m[2] || '', m[4], m[5]].map((x) => x.toUpperCase());
    return { key: keyOf(prefix, m[3], suffix, ext, sub), prefix, display: `${prefix}-${sub}${m[3]}${suffix}${ext}` };
  }
  // Sin número (nº 152): «VI-OCU», «VE SAN» o un nombre de una palabra («CHILLER»). Letras, cifras y separadores; el tipo
  // es lo que va antes del primer separador.
  const t = String(text || '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_‐‑–—]+/g, '-');
  if (!/^[A-Z][A-Z0-9]*(?:[-./][A-Z0-9]+)*$/.test(t) || t.length > 24) return null;
  const prefix = t.split(/[-./]/)[0].replace(/\d.*$/, '').slice(0, 6);
  return { key: t, prefix, display: t };
}
