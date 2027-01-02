// Ventana de una foto o un vídeo (nº 301), la misma en toda la app: plano, Equipos, tareas, partes, RFI y Fotos.
//  · Teléfono: pegada a la foto, 90 % de la pantalla como mucho, con el peso y la fecha arriba y los botones en una barra abajo.
//  · PC: ficha con la foto a la izquierda y los datos y botones a la derecha, 85 % de lo que ocupaba antes.
//  · Teléfono en horizontal: pantalla completa (queda muy poco alto), con los botones a la derecha.
// El editor de anotaciones es otra pantalla (`photoeditor.js`).

import { db, fileIsVideo, fileSize, dayISO } from '../core/db.js';
import { esc, modal, fmtDate, fmtSize, listenWhile, logError } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { mountAnnotatedPhoto } from './photoannotate.js';

// Las mismas condiciones que en el CSS (bloque nº 301)
const LAND = matchMedia('(orientation: landscape) and (max-height: 540px)');
const WIDE = matchMedia('(min-width: 901px) and (min-height: 541px)');
const TALL_SHARE = 0.9, WIDE_SHARE = 0.85, SIDE = 300;

const button = (a, k) => {
  const tag = a.href ? 'a' : 'button';
  return `<${tag} ${a.href ? `href="${esc(a.href)}"` : 'type="button"'} class="mw-btn${a.main ? ' is-main' : ''}" data-mw="${k}" ${a.attrs || ''}>${icon(a.icon)}<span>${esc(a.label)}${a.more ? `<i> ${esc(a.more)}</i>` : ''}</span></${tag}>`;
};

/** Ancho y alto de lo que se ha montado; un vídeo los dice al leer su cabecera (se espera poco: si no llega, se supone 16:9). */
async function sizeOf(box, view) {
  if (view?.width) return [view.width, view.height];
  const v = box.querySelector('video');
  if (!v) return [4, 3];
  if (!v.videoWidth) await Promise.race([new Promise((ok) => v.addEventListener('loadedmetadata', ok, { once: true })), new Promise((ok) => setTimeout(ok, 500))]);
  return v.videoWidth ? [v.videoWidth, v.videoHeight] : [16, 9];
}

/**
 * Abre la ventana. `ids()` da las fotos y vídeos entre los que se pasa (deslizando, con ‹ › o con ← →) e `index`, la primera.
 * `describe(id, i, esVideo)` devuelve lo de cada una:
 *   title    nombre de arriba («Foto» si falta) · at = fecha si no vale la del archivo
 *   info     HTML siempre a la vista · data = HTML que en el teléfono va dentro de «Más» · items = HTML de las demás opciones
 *   buttons  [{ icon, label, more, main, attrs, href, run(caja de la foto, evento) }]
 *   bind     función(raíz) para enlazar `info`, `data` e `items`
 * Devuelve { close, show(i) }: `show` vuelve a pintar tras un cambio (sin número, la misma).
 */
export function openMediaWindow(ctx, { ids, index = 0, name = '', describe }) {
  let i = Math.min(Math.max(0, index), Math.max(0, ids().length - 1));
  let view = null, seq = 0, ratio = 0, menuOpen = false;
  let grown = { key: '', w: 0, h: 0 };
  const { el, close } = modal({
    title: 'Foto', full: true, focus: false, body: `<div class="pv ${name}"></div>`,
    onClose: () => {
      if (el.contains(document.activeElement)) document.activeElement.blur(); // guarda la descripción a medio escribir
      view?.destroy?.();
    },
  });
  el.classList.add('mw-wait'); // no se ve hasta saber la forma de la primera foto: así no cambia de tamaño al aparecer
  const win = el.querySelector('.modal');
  win.classList.add('media-win');
  const root = el.querySelector('.pv');
  const head = el.querySelector('.modal-head');
  head.querySelector('h2').outerHTML = '<div class="mw-title"><h2>Foto</h2><small class="mw-facts"></small></div>';
  root.innerHTML = '<div class="pv-stage"></div><div class="mw-side"></div>';
  const stage = root.querySelector('.pv-stage'), side = root.querySelector('.mw-side');
  const pager = document.createElement('div');
  pager.className = 'mw-pager';
  pager.innerHTML = `<button type="button" class="pv-nav prev" aria-label="Foto anterior">${icon('chevronLeft')}</button><span aria-live="polite"></span>
    <button type="button" class="pv-nav next" aria-label="Foto siguiente">${icon('chevronRight')}</button>`;
  const [prev, next] = pager.querySelectorAll('button');
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));

  const panel = () => side.querySelector('.pv-panel');
  const setMenu = (on) => {
    menuOpen = on;
    side.classList.toggle('open', on);
    side.querySelector('#pv-menu-btn')?.setAttribute('aria-expanded', String(on));
    fit();
  };

  /** Da a la ventana la forma de la foto. Solo crece: si encogiera al pasar de foto, ‹ › se moverían bajo el dedo. */
  function fit() {
    // ‹ 1 de 2 ›: arriba en el teléfono, sobre los botones en PC
    if (WIDE.matches) { if (pager.parentElement !== side) side.insertBefore(pager, side.querySelector('.mw-bar')); }
    else if (pager.parentElement !== head) head.insertBefore(pager, head.querySelector('[data-close]'));
    if (LAND.matches) {
      win.style.width = win.style.height = '';
      return;
    }
    const wide = WIDE.matches, iw = innerWidth, ih = innerHeight;
    const maxW = Math.round(wide ? WIDE_SHARE * Math.min(1100, iw - 32) : TALL_SHARE * iw);
    const maxH = Math.round(wide ? WIDE_SHARE * (ih - 32) : TALL_SHARE * ih);
    const key = `${wide}/${iw}x${ih}`;
    if (grown.key !== key) grown = { key, w: 0, h: 0 };
    const r = ratio || 4 / 3;
    const edge = win.offsetHeight - win.clientHeight;
    const menu = panel()?.scrollHeight || 0;
    let w, h;
    if (wide) {
      const room = maxW - SIDE - edge;
      const pw = Math.min(room, Math.max(340, (maxH - edge) * r));
      w = pw + SIDE + edge;
      const need = head.offsetHeight + [...side.children].reduce((t, c) => t + (c.matches('.pv-panel') ? menu : c.offsetHeight), 0);
      h = Math.max(pw / r, 460, need) + edge;
    } else {
      w = grown.w || maxW;
      for (let n = 0; n < 2; n++) { // los datos ocupan más o menos alto según el ancho
        win.style.width = `${w}px`;
        const bars = head.offsetHeight + side.offsetHeight + edge;
        w = Math.max(grown.w, Math.min(maxW, Math.max(pager.hidden ? 260 : 310, (maxH - bars) * r)));
        h = bars + Math.max(180, w / r);
      }
      if (menuOpen) h = Math.max(h, head.offsetHeight + menu + side.offsetHeight + 20);
    }
    grown.w = Math.min(maxW, Math.max(grown.w, Math.round(w)));
    grown.h = Math.min(maxH, Math.max(grown.h, Math.round(h)));
    win.style.width = `${grown.w}px`;
    win.style.height = `${grown.h}px`;
  }

  async function show(to = i) {
    const my = ++seq;
    const list = ids();
    if (!list.length) return close();
    i = Math.min(Math.max(0, to), list.length - 1);
    const id = list[i];
    pager.hidden = list.length < 2;
    pager.querySelector('span').textContent = `${i + 1} de ${list.length}`;
    prev.disabled = i === 0;
    next.disabled = i === list.length - 1;
    // Mientras se lee la nueva sigue la anterior, apagada; los botones esperan: así nunca se descarga o anota la que no es
    root.classList.add('mw-loading');
    side.inert = true;
    const box = document.createElement('div');
    box.className = 'pv-photo mw-next';
    stage.appendChild(box);
    const [video, size, file] = await Promise.all([fileIsVideo(id), fileSize(id), db.get('files', id).catch(() => null)]);
    const v = await mountAnnotatedPhoto(box, ctx, id, { zoomable: true, weight: false, onSwipe: go }).catch(logError('Ver foto'));
    const [W, H] = await sizeOf(box, v);
    if (my !== seq || !root.isConnected) {
      box.remove();
      return v?.destroy?.();
    }
    view?.destroy?.();
    view = v;
    [...stage.children].forEach((c) => c !== box && c.remove());
    box.classList.remove('mw-next');
    ratio = W / H;
    paint(describe(id, i, video), { id, video, size, at: file?.createdAt, box });
    root.classList.remove('mw-loading');
    side.inert = false;
    fit();
    el.classList.remove('mw-wait');
  }

  function paint(d, { video, size, at, box }) {
    const kind = video ? 'Vídeo' : 'Foto';
    head.querySelector('h2').textContent = d.title || kind;
    win.setAttribute('aria-label', d.title ? `${kind} · ${d.title}` : kind);
    const day = d.at || at;
    head.querySelector('.mw-facts').innerHTML = [size ? `<span class="mw-weight" title="Lo que pesa este archivo">${fmtSize(size)}</span>` : '', day ? fmtDate(dayISO(day)) : ''].filter(Boolean).join(' · ');
    pager.remove();
    if (!d.items && !d.data) menuOpen = false;
    side.classList.toggle('open', menuOpen);
    side.innerHTML = `
      ${d.info ? `<div class="pv-info">${d.info}</div>` : ''}
      ${d.data || d.items ? `<div class="pv-panel" id="pv-panel">${d.data || ''}${d.items ? `<div class="pv-items">${d.items}</div>` : ''}</div>` : ''}
      <div class="mw-bar">${d.buttons.map(button).join('')}
        ${d.data || d.items ? `<button type="button" class="mw-btn${d.items ? '' : ' mw-only-info'}" id="pv-menu-btn" aria-expanded="${menuOpen}" aria-controls="pv-panel">${icon('more')}<span>Más<i> opciones</i></span></button>` : ''}
      </div>`;
    d.buttons.forEach((b, k) => b.run && side.querySelector(`[data-mw="${k}"]`).addEventListener('click', (e) => b.run(box, e)));
    side.querySelector('#pv-menu-btn')?.addEventListener('click', () => setMenu(!menuOpen));
    d.bind?.(side);
  }

  function go(d) {
    if (i + d >= 0 && i + d < ids().length) show(i + d);
  }

  // Tocar la foto pliega «Más» (sin impedir el zoom ni el deslizamiento). En PC la ficha no tapa nada: se queda
  let start = null;
  stage.addEventListener('pointerdown', (e) => {
    if (menuOpen && !WIDE.matches) setMenu(false);
    start = view?.video && e.isPrimary ? { x: e.clientX, y: e.clientY } : null; // los vídeos no tienen gestos de zoom: se desliza aquí
  });
  stage.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) go(dx < 0 ? 1 : -1);
  });
  // PC: flechas del teclado (no al escribir, al anotar encima ni con otra ventana delante)
  listenWhile(root, document, 'keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (document.querySelector('.photo-editor') || document.querySelector('#modal-root > .modal-backdrop:last-of-type') !== el) return;
    if (e.target.closest?.('input, textarea, select, video, [contenteditable]')) return;
    e.preventDefault();
    go(e.key === 'ArrowRight' ? 1 : -1);
  });
  listenWhile(root, window, 'resize', fit);
  show();
  return { close, show };
}
