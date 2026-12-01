// Buscar texto escrito en el plano abierto (nº 70): barra «texto» 1/N ˄ ˅ ✕, zoom animado a la coincidencia y recuadros
// que se desvanecen. Separado de viewer.js en la auditoría (nº 80). El visor le pasa lo que necesita del lienzo.

import { esc, toast, modal } from '../core/ui.js';
import { sheetTextIndex, findInIndex } from './plantext.js';
import { maybeTutorial } from '../core/tutorials.js';

/**
 * @returns {{ start(q: string): Promise<void>, next(step: number): void, close(): void, active(): boolean }}
 */
export function createFindBar({ view, sheet, W, H, maxScale, canvas, stage, centerOn, fitScale, showHint }) {
  const findBar = view.querySelector('#find-bar');
  const hitsEl = view.querySelector('#find-hits');
  let find = null; // { q, matches, i }
  let hitTimer = null;
  const show = (i) => {
    const { matches } = find;
    find.i = (i + matches.length) % matches.length;
    const [x0, y0, x1, y1] = matches[find.i].b;
    findBar.querySelector('.find-n').textContent = `${find.i + 1} / ${matches.length}`;
    hitsEl.innerHTML = matches.map((m, k) => {
      const [a, b, c, d] = m.b;
      return `<span class="find-hit${k === find.i ? ' current' : ''}" style="left:${a * 100}%;top:${b * 100}%;width:${(c - a) * 100}%;height:${(d - b) * 100}%"></span>`;
    }).join('');
    hitsEl.classList.remove('faded');
    clearTimeout(hitTimer);
    hitTimer = setTimeout(() => hitsEl.classList.add('faded'), 4200); // resaltado breve
    // Zoom para que la palabra se lea bien, sin perder el contexto alrededor
    const r = canvas.getBoundingClientRect();
    const boxW = Math.max((x1 - x0) * W, (y1 - y0) * H, 1);
    const target = Math.min(maxScale, Math.max(fitScale() * 2, (Math.min(r.width, r.height) * 0.4) / boxW));
    stage.classList.add('glide');
    centerOn((x0 + x1) / 2, (y0 + y1) / 2, target);
    setTimeout(() => stage.classList.remove('glide'), 600);
  };
  const close = () => {
    find = null;
    findBar.classList.add('hidden');
    hitsEl.innerHTML = '';
  };
  async function start(q) {
    q = String(q || '').trim();
    if (!q) return;
    showHint('Buscando en el texto del plano...');
    let matches = [];
    try {
      matches = findInIndex(await sheetTextIndex(sheet), q);
    } catch {
      showHint('');
      toast('No se pudo leer el texto de este plano', 'error', { key: 'find' });
      return;
    }
    if (!view.isConnected) return;
    showHint('');
    if (!matches.length) {
      close();
      toast(`«${q}» no aparece escrito en este plano`, 'info', { key: 'find' });
      return;
    }
    find = { q, matches, i: 0 };
    maybeTutorial('buscar-texto', 1400);
    findBar.querySelector('.find-q').textContent = `«${q}»`;
    findBar.classList.remove('hidden');
    show(0);
  }
  findBar.addEventListener('pointerdown', (e) => e.stopPropagation()); // no mover el plano al tocar la barra
  findBar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-find]');
    if (!b || !find) return;
    if (b.dataset.find === 'close') close();
    else show(find.i + Number(b.dataset.find));
  });
  view.querySelector('#find-text')?.addEventListener('click', () => {
    modal({
      title: 'Buscar texto en el plano',
      body: `<label class="field"><span>Palabra o referencia (p. ej. el nombre de un equipo)</span><input name="q" required autocomplete="off" value="${esc(find?.q || '')}" /></label>`,
      submitLabel: 'Buscar',
      onSubmit: (v) => { start(v.q); },
    });
  });
  return { start, next: (step) => find && show(find.i + step), close, active: () => !!find };
}
