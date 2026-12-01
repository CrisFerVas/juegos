// Pasar de un plano al siguiente o al anterior de la misma carpeta (nº 160): deslizando con el dedo en el visor (con el plano
// sin ampliar) o con ← → / Re Pág · Av Pág en PC. El orden es el de la lista de Planos (por nombre) y las páginas de un
// documento van seguidas, en su orden.
import { normPath } from './folders.js';

/** Planos de la carpeta de `sheet`, en el orden de la lista de Planos. */
export function folderSequence(ctx, sheet) {
  const folder = normPath(sheet.folder);
  const out = [];
  const seenDocs = new Set();
  for (const s of ctx.sheets) {
    if (normPath(s.folder) !== folder) continue;
    if (!s.docId) out.push(s);
    else if (!seenDocs.has(s.docId)) {
      seenDocs.add(s.docId);
      out.push(...ctx.sheets.filter((x) => x.docId === s.docId).sort((a, b) => (a.docPage || 0) - (b.docPage || 0)));
    }
  }
  return out;
}

/**
 * Abre el plano vecino (`dir` = 1 siguiente, -1 anterior). Sustituye la dirección actual (Atrás vuelve a Planos, no recorre
 * todos los planos vistos) y pide la transición lateral. Devuelve false si no hay más planos en ese sentido.
 */
export function goToNeighbor(ctx, sheet, dir) {
  const list = folderSequence(ctx, sheet);
  const i = list.findIndex((s) => s.id === sheet.id);
  const next = list[i + dir];
  if (i < 0 || !next) return false;
  document.documentElement.dataset.navNext = dir > 0 ? 'push' : 'pop';
  // Se conserva a dónde vuelve la ← (nº 162)
  const back = new URLSearchParams(location.hash.split('?')[1] || '').get('back');
  location.replace(`#/p/${ctx.project.id}/plans/${next.id}${back ? `?back=${encodeURIComponent(back)}` : ''}`);
  return true;
}
