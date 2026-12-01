// Enlaces automáticos entre planos (nº 132). Los planos de un juego suelen nombrarse con un código al principio
// («A-101 PLANTA BAJA», «E-01 VENTILACIÓN VESTÍBULO») y se citan unos a otros en el dibujo («VER A-501», «DETALLE 3/E-02»).
// Con el texto que la app ya lee de los PDF (plantext.js) se buscan esos códigos y se convierten en zonas tocables que abren
// el plano citado. No se guarda nada: se calculan al abrir el plano (el texto ya está guardado).
import { sheetTextIndex, hasText } from './plantext.js';
import { esc } from '../core/ui.js';
import { logError } from '../core/errors.js';

// Código de plano: 1-4 letras, separador opcional (- _ . o espacio), número y, opcionalmente, «.N» y una letra final.
const PART = '([A-Za-z]{1,4})[-_. ]?(\\d{1,4})(?:[.](\\d{1,3}))?([A-Za-z]?)';
const NAME_CODE = new RegExp(`^\\s*${PART}(?![A-Za-z0-9])`);
// En el dibujo solo cuentan en mayúsculas (así no se confunden con palabras normales)
const TEXT_CODE = /(^|[^A-Za-z0-9])([A-Z]{1,4})[-_. ]?(\d{1,4})(?:[.](\d{1,3}))?([A-Z]?)(?![A-Za-z0-9])/g;

const norm = (letters, n1, n2, suffix) =>
  `${letters.toUpperCase()}${parseInt(n1, 10)}${n2 ? `.${parseInt(n2, 10)}` : ''}${(suffix || '').toUpperCase()}`;

/** Código normalizado del nombre de un plano («E-01 Ventilación» → «E1»), o null. */
function sheetCode(sheet) {
  const m = NAME_CODE.exec(sheet?.name || '');
  return m ? norm(m[1], m[2], m[3], m[4]) : null;
}

/** Código → plano, solo con los códigos que no se repiten (si dos planos tienen el mismo, no se enlaza ninguno). */
export function sheetCodes(sheets) {
  const map = new Map();
  const dup = new Set();
  for (const s of sheets) {
    const c = sheetCode(s);
    if (!c) continue;
    if (map.has(c) && map.get(c).id !== s.id) dup.add(c);
    else map.set(c, s);
  }
  for (const c of dup) map.delete(c);
  return map;
}

/**
 * Caja (0-1 de la hoja) de los caracteres `start`–`end` de un trozo de texto del índice, estimada por su posición.
 * Texto horizontal: se recorta a esa parte; vertical (girado): se usa todo el trozo.
 */
export function spanBox(it, start, end) {
  const [x0, y0, x1, y1] = it.b;
  const len = it.s.length || 1;
  if (x1 - x0 < y1 - y0) return [x0, y0, x1, y1];
  return [x0 + ((x1 - x0) * start) / len, y0, x0 + ((x1 - x0) * end) / len, y1];
}

/**
 * Citas de otros planos dentro del texto de `sheet`: [{ target, text, b: [x0, y0, x1, y1] }] en coordenadas 0-1 de la hoja.
 * La caja de cada cita se estima dentro de su trozo de texto por la posición de los caracteres.
 */
export async function autoLinksFor(sheet, sheets, { max = 400 } = {}) {
  if (!hasText(sheet)) return [];
  const codes = sheetCodes(sheets);
  const own = sheetCode(sheet);
  if (own) codes.delete(own);
  if (!codes.size) return [];
  const index = await sheetTextIndex(sheet);
  const out = [];
  for (const it of index) {
    const s = it.s;
    TEXT_CODE.lastIndex = 0;
    let m;
    while ((m = TEXT_CODE.exec(s))) {
      const target = codes.get(norm(m[2], m[3], m[4], m[5]));
      if (!target) continue;
      const start = m.index + m[1].length;
      const end = TEXT_CODE.lastIndex;
      out.push({ target, text: s.slice(start, end), b: spanBox(it, start, end) });
      if (out.length >= max) return out;
    }
  }
  return out;
}

/**
 * Capa del visor con las citas a otros planos (recuadros `#auto-links` y chip `#filter-autolinks` de 👁; sacada de viewer.js).
 * Se recuerda por dispositivo. Devuelve `at(p, [mx, my])`: el plano citado bajo el punto `p` (0-1) con ese margen, o null
 * (la capa de pines va encima, así que el visor comprueba el toque aquí). `label(sheet)` = nombre del plano.
 */
export function mountAutoLinks(view, ctx, sheet, label) {
  const box = view.querySelector('#auto-links');
  const chip = view.querySelector('#filter-autolinks');
  const KEY = 'obraplan.autoLinks';
  let on = true;
  try {
    on = localStorage.getItem(KEY) !== '0';
  } catch {
    /* sin almacenamiento */
  }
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
  let list = [];
  autoLinksFor(sheet, ctx.sheets)
    .then((found) => {
      list = found;
      if (!found.length || !box.isConnected) return;
      box.innerHTML = found.map((l) => {
        const [a, b, c, d] = l.b;
        const text = `Abrir ${label(l.target)}`;
        return `<span class="auto-link" data-auto-link="${l.target.id}" title="${esc(text)}" aria-label="${esc(text)}" style="left:${a * 100}%;top:${b * 100}%;width:${(c - a) * 100}%;height:${(d - b) * 100}%"></span>`;
      }).join('');
      chip.textContent = `Citas a otros planos (${found.length})`;
      chip.classList.remove('hidden');
    })
    .catch(logError('Citas a otros planos'));
  return {
    at(p, [mx, my]) {
      if (!on || !list.length) return null;
      const hit = list.find((l) => p.x >= l.b[0] - mx && p.x <= l.b[2] + mx && p.y >= l.b[1] - my && p.y <= l.b[3] + my);
      return hit && ctx.sheet(hit.target.id) ? hit.target : null;
    },
  };
}
