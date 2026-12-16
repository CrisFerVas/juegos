// Copias acumulativas (nº 210): la primera copia lleva todo y las siguientes solo lo que cambió desde la anterior.
//
// Para saber qué cambió se guarda, por cada destino, una «huella» de cada fila de la última copia hecha (almacén + id → hash
// del contenido) y la lista de archivos (planos, fotos…) que ya están en ese destino. Las huellas van en IndexedDB (meta), no
// en localStorage: con miles de tareas y anotaciones ocupan algunos MB.
//
// Una copia de cambios es { format: 'obraplan-delta', exportedAt, put: { almacén: [filas] }, del: { almacén: [ids] }, prefs? }.
// `applyDelta` la aplica sobre una copia completa (el servidor hace lo mismo en server/app.js).

import { db } from '../core/db.js';

/** Hash de 53 bits de un texto (cyrb53): rápido y con colisiones despreciables para filas sueltas. */
function hash(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const PREFS = '@prefs';
/** Huellas de una copia completa: { rows: { 'almacén\u0000id': hash }, prefs: hash }. */
export function fingerprint(snap) {
  const rows = {};
  for (const [s, list] of Object.entries(snap.stores || {})) for (const r of list) rows[`${s}\u0000${r.id}`] = hash(JSON.stringify(r));
  return { rows, [PREFS]: hash(JSON.stringify(snap.prefs ?? null)) };
}

/**
 * Cambios de `snap` respecto a la copia anterior (`prev` = sus huellas). Devuelve { delta, count, print }:
 * `count` 0 = no ha cambiado nada; `print` son las huellas nuevas, que se guardan cuando la copia termina bien.
 */
export function diffSnapshot(snap, prev) {
  const print = fingerprint(snap);
  const put = {};
  const del = {};
  let count = 0;
  for (const [s, list] of Object.entries(snap.stores || {})) {
    for (const r of list) {
      const k = `${s}\u0000${r.id}`;
      if (prev?.rows?.[k] === print.rows[k]) continue;
      (put[s] ||= []).push(r);
      count++;
    }
  }
  for (const k of Object.keys(prev?.rows || {})) {
    if (k in print.rows) continue;
    const [s, id] = k.split('\u0000');
    (del[s] ||= []).push(id);
    count++;
  }
  const delta = { format: 'obraplan-delta', version: 1, exportedAt: snap.exportedAt, put, del };
  if (prev?.[PREFS] !== print[PREFS]) {
    delta.prefs = snap.prefs ?? null;
    count++;
  }
  return { delta, count, print };
}

/** Aplica una copia de cambios sobre una copia completa (devuelve una copia completa nueva). */
export function applyDelta(snap, delta) {
  const stores = { ...(snap.stores || {}) };
  for (const [s, ids] of Object.entries(delta.del || {})) {
    if (!Array.isArray(stores[s])) continue;
    const gone = new Set(ids);
    stores[s] = stores[s].filter((r) => !gone.has(r.id));
  }
  for (const [s, rows] of Object.entries(delta.put || {})) {
    const byId = new Map((stores[s] || []).map((r) => [r.id, r]));
    for (const r of rows) byId.set(r.id, r);
    stores[s] = [...byId.values()];
  }
  return { ...snap, exportedAt: delta.exportedAt || snap.exportedAt, stores, prefs: 'prefs' in delta ? delta.prefs : snap.prefs };
}

// ---------- Estado por destino ----------
/** Estado guardado de un destino: { print, blobs: { id: tamaño }, ... } o null si nunca se hizo una copia ahí. */
export const loadTarget = (key) => db.metaGet(`backupTarget:${key}`).catch(() => null);
export const saveTarget = (key, value) => db.metaSet(`backupTarget:${key}`, value);
