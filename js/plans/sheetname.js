// Nombre del plano abajo en el centro, con lápiz para renombrarlo (nº 127) y ‹ › en PC (nº 207). Desde el nº 244 no va dentro del
// visor: es una pieza de `#view` que sigue siendo la misma al pasar de plano. Solo se cambia el texto, y el borde izquierdo no
// se mueve entre nombres parecidos, así que de «… SECTOR 4» a «… SECTOR 5» lo único que cambia en pantalla es el número.
import { icon } from '../core/icons.js';

const HTML = `
  <div class="sheet-title-chip" id="sheet-title-chip">
    <button type="button" class="stc-nav stc-prev" id="stc-prev" aria-label="Plano anterior">${icon('chevronRight', 20)}</button>
    <span class="stc-name" id="stc-name"></span>
    <button type="button" class="stc-edit write" id="stc-rename" title="Renombrar el plano" aria-label="Renombrar el plano">${icon('edit', 16)}</button>
    <button type="button" class="stc-nav stc-next" id="stc-next" aria-label="Plano siguiente">${icon('chevronRight', 20)}</button>
  </div>`;
const KEEP_LEFT = 14; // px que puede quedar descentrado para no mover la parte común del nombre

/** Pone el visor nuevo en `view`; si ya había uno, solo se cambia ese y el nombre del plano se queda como está. */
export function swapViewer(view, html) {
  const old = view.querySelector(':scope > .viewer');
  if (!old || !view.querySelector(':scope > .stc-host')) {
    view.innerHTML = html;
    return;
  }
  const t = document.createElement('template');
  t.innerHTML = html;
  old.replaceWith(t.content.firstElementChild);
}

/** Coloca (o reutiliza) el nombre sobre el lienzo del visor. Devuelve `set(texto)`. */
export function mountSheetName(view, canvas, label) {
  let host = view.querySelector(':scope > .stc-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'stc-host';
    host.innerHTML = HTML;
    view.append(host);
  }
  const chip = host.firstElementChild;
  const name = host.querySelector('#stc-name');
  const center = () => Math.max(0, Math.round((host.clientWidth - chip.offsetWidth) / 2));
  const put = (left) => {
    host.dataset.left = left;
    chip.style.left = `${left}px`;
  };
  const cover = () => {
    // Mismo sitio que el lienzo (en PC, sin la lista de tareas de la derecha)
    const v = view.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    const box = [c.left - v.left, c.top - v.top, c.width, c.height].map(Math.round).join();
    if (!c.width || host.dataset.box === box) return;
    host.dataset.box = box;
    const [left, top, width, height] = box.split(',');
    Object.assign(host.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    put(center());
  };
  const set = (text) => {
    const before = name.textContent;
    if (before === text) return;
    // Se cambia el contenido del mismo nodo de texto: ni se crea ni se quita nada
    if (name.firstChild) name.firstChild.data = text;
    else name.textContent = text;
    name.title = text;
    const mid = center();
    const now = +host.dataset.left;
    const alike = before && before[0] === text[0];
    if (!alike || !Number.isFinite(now) || Math.abs(now - mid) > KEEP_LEFT) put(mid);
  };
  cover();
  set(label);
  // El tamaño del nombre también cambia sin que cambie el texto (barra desplegada, fuente que termina de cargar)
  let width = chip.offsetWidth;
  const obs = new ResizeObserver(() => {
    if (!canvas.isConnected) return obs.disconnect();
    cover();
  });
  obs.observe(canvas);
  const fit = new ResizeObserver(() => {
    if (!canvas.isConnected) return fit.disconnect();
    if (Math.abs(chip.offsetWidth - width) > 2 * KEEP_LEFT) put(center());
    width = chip.offsetWidth;
  });
  fit.observe(chip);
  return { set };
}
