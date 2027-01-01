// Lector de un documento de Especificaciones (nº 289): abre la página citada con el párrafo marcado. Los PDF y las imágenes se ven como son, con
// zoom; de Word, Excel y texto se muestra el texto leído. Lo que no se puede leer se descarga para abrirlo con otra app.

import { fileBlob, fileUrl } from '../core/db.js';
import { esc, modal, toast, download, fileSafe, logError, listenWhile } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { withDoc } from '../plans/hires.js';
import { zoomStage } from '../media/photoannotate.js';
import { specKind, specText } from '../project/spectext.js';
import { highlight } from '../project/specsearch.js';

const BLOCK = 200; // párrafos a la vez en la vista de texto

export async function downloadSpec(spec) {
  const blob = await fileBlob(spec.fileId);
  if (!blob) return toast('El documento no está en este dispositivo: conéctate para descargarlo', 'error');
  const ext = spec.name.match(/\.[a-z0-9]+$/i)?.[0] || '';
  download(`${fileSafe(ext ? spec.name.slice(0, -ext.length) : spec.name) || 'documento'}${ext}`, blob);
}


/** `hit`: lo que se citó ({ k, x, marks } de `ask`). */
export async function openSpec(spec, hit = null) {
  const kind = specKind(spec.name);
  const url = await fileUrl(spec.fileId);
  if (!url) return toast('El documento no está en este dispositivo: conéctate para descargarlo', 'error');
  const data = await specText(spec);
  const paged = kind === 'pdf' || kind === 'image';
  if (!kind || (!paged && !data?.passages.length) || (kind === 'pdf' && data?.error)) return downloadSpec(spec); // se abre con otra app
  const { el } = modal({ title: spec.name.replace(/\.[^.]+$/, ''), full: true, quiet: true, body: `<div class="spec-reader"></div>` });
  el.querySelector('.modal-head [data-close]').insertAdjacentHTML('beforebegin', `<button type="button" class="icon-btn" data-dl title="Descargar" aria-label="Descargar">${icon('download')}</button>`);
  el.querySelector('[data-dl]').onclick = () => downloadSpec(spec).catch(logError('Especificaciones: descargar'));
  const box = el.querySelector('.spec-reader');
  if (paged) return showPages(box, spec, kind, url, hit);
  showText(box, data.passages, hit);
}

// ---------- Páginas ----------
async function showPages(box, spec, kind, url, hit) {
  const total = kind === 'pdf' ? await withDoc(spec.fileId, (doc) => doc.numPages).catch(() => 0) : 1;
  if (!total) {
    box.innerHTML = '<p class="muted spec-wait">No se puede mostrar este documento.</p>';
    return;
  }
  box.innerHTML = `<div class="spec-page"></div>
    ${total > 1 ? `<div class="spec-nav"><button type="button" class="btn" data-go="-1" aria-label="Página anterior">${icon('chevronLeft')}</button>
      <label>Página <input type="number" inputmode="numeric" min="1" max="${total}" aria-label="Ir a la página" /> de ${total}</label>
      <button type="button" class="btn" data-go="1" aria-label="Página siguiente">${icon('chevronRight')}</button></div>` : ''}`;
  const frame = box.querySelector('.spec-page');
  const input = box.querySelector('input');
  let n = Math.min(total, Math.max(1, hit?.x.p || 1));
  let view = null;
  let turn = 0;
  let timer = 0;
  const show = async () => {
    const mine = ++turn;
    if (input) {
      input.value = n;
      box.querySelector('[data-go="-1"]').disabled = n === 1;
      box.querySelector('[data-go="1"]').disabled = n === total;
    }
    const stage = document.createElement('div');
    stage.className = 'photo-stage';
    const [W, H] = kind === 'image' ? await drawImage(stage, url) : await pageSize(spec.fileId, n);
    if (mine !== turn || !box.isConnected) return;
    Object.assign(stage.style, { width: `${W}px`, height: `${H}px` });
    if (hit?.x.b && hit.x.p === n) {
      const [x0, y0, x1, y1] = hit.x.b;
      stage.insertAdjacentHTML('beforeend', `<div class="spec-mark" style="left:${(x0 * 100 - 1).toFixed(2)}%;top:${(y0 * 100 - 0.5).toFixed(2)}%;width:${((x1 - x0) * 100 + 2).toFixed(2)}%;height:${((y1 - y0) * 100 + 1).toFixed(2)}%"></div>`);
    }
    view?.destroy();
    // La página nueva sustituye a la anterior ya dibujada, en un marco nuevo (los gestos del anterior se van con él)
    const next = frame.cloneNode(false);
    next.className = 'spec-page photo-frame';
    next.append(stage);
    box.querySelector('.spec-page').replaceWith(next);
    // Cada zoom, con la resolución justa: una imagen mucho mayor que el hueco se ve con las letras rotas
    let drawn = 0;
    const sharpen = async () => {
      const want = Math.min(MAX_SCALE(W, H), (view.scale * (devicePixelRatio || 1)));
      if (kind !== 'pdf' || mine !== turn || !stage.isConnected || (want < drawn * 1.15 && want > drawn * 0.6)) return;
      drawn = want;
      const c = await pageCanvas(spec.fileId, n, want);
      if (mine !== turn || drawn !== want) return;
      const old = stage.querySelector('canvas');
      if (old) old.replaceWith(c);
      else stage.prepend(c);
    };
    view = zoomStage(next, stage, W, H, { zoomable: true, onSwipe: (d) => go(n + d), onApply: () => {
      clearTimeout(timer);
      if (drawn) timer = setTimeout(() => sharpen().catch(logError('Especificaciones: nitidez')), 160);
    } });
    await sharpen();
  };
  const go = (to) => {
    const p = Math.min(total, Math.max(1, Math.round(to) || n));
    if (input) input.value = p;
    if (p === n) return;
    n = p;
    show().catch(logError('Especificaciones: página'));
  };
  box.addEventListener('click', (e) => {
    const d = e.target.closest('[data-go]');
    if (d) go(n + Number(d.dataset.go));
  });
  input?.addEventListener('change', () => go(Number(input.value)));
  listenWhile(box, document, 'keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(e.key)) return;
    e.preventDefault();
    go(n + (e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 1));
  });
  await show();
}

/** Tamaño de la página, en puntos del PDF. */
const pageSize = (fileId, n) => withDoc(fileId, async (doc) => {
  const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
  return [Math.round(vp.width), Math.round(vp.height)];
});
/** Como mucho 12 Mpx por página. */
const MAX_SCALE = (w, h) => Math.sqrt(12e6 / (w * h));
function pageCanvas(fileId, n, scale) {
  return withDoc(fileId, async (doc) => {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale });
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(vp.width), height: Math.round(vp.height) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    return c;
  });
}
async function drawImage(stage, url) {
  const img = Object.assign(new Image(), { src: url, alt: '', draggable: false });
  await img.decode();
  stage.append(img);
  return [img.naturalWidth, img.naturalHeight];
}

// ---------- Texto ----------
function showText(box, passages, hit) {
  let from = Math.max(0, (hit?.k ?? 0) - 40);
  const draw = () => {
    const list = passages.slice(from, from + BLOCK);
    let h = null;
    box.innerHTML = `<article class="spec-text">
      <p class="muted small">Texto del documento. Para verlo con su formato, descárgalo.</p>
      ${from ? '<button type="button" class="btn btn-sm" data-move="-1">Ver lo anterior</button>' : ''}
      ${list.map((x, i) => {
        const on = from + i === hit?.k;
        const head = x.h && x.h !== h ? `<h3>${esc(x.h)}</h3>` : '';
        h = x.h;
        return `${head}<p${on ? ' class="spec-target"' : ''}>${on ? highlight(x.t, hit.marks).map((t) => (t.on ? `<mark>${esc(t.t)}</mark>` : esc(t.t))).join('') : esc(x.t)}</p>`;
      }).join('')}
      ${from + BLOCK < passages.length ? '<button type="button" class="btn btn-sm" data-move="1">Ver lo siguiente</button>' : ''}</article>`;
  };
  draw();
  box.querySelector('.spec-target')?.scrollIntoView({ block: 'center' });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-move]');
    if (!b) return;
    from = Math.max(0, from + Number(b.dataset.move) * BLOCK);
    draw();
    box.scrollTop = 0;
  });
}
