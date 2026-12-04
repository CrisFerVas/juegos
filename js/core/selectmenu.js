// Desplegables con el diseño de la app (nº 198): los <select> ya no abren el selector del sistema (en Android, la ventana gris a
// pantalla completa) sino un menú como el de carpetas o el selector de planos. El <select> sigue en la página (valor, formularios,
// eventos «change»): solo se intercepta el toque/clic y las teclas que lo abrirían. Un <select data-native>, múltiple o con
// `size` conserva el selector del sistema.
import { esc, trackOverlay, listenWhile } from './ui.js';
import { icon } from './icons.js';

const usable = (sel) => sel instanceof HTMLSelectElement && !sel.multiple && !(sel.size > 1) && !('native' in sel.dataset) && !sel.disabled;

/** El <select> bajo el punto: con `pointer-events: none` el toque llega a su etiqueta o a su contenedor. */
function selectAt(target, x, y) {
  if (usable(target)) return target;
  const scope = target.closest?.('label') || target;
  for (const sel of scope.querySelectorAll?.('select') || []) {
    if (!usable(sel)) continue;
    const r = sel.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return sel;
  }
  return null;
}

let openMenu = null;

/** Abre el menú de opciones de un <select>. */
export function openSelectMenu(sel) {
  if (openMenu) return;
  const opts = [...sel.options];
  if (!opts.length) return;
  const row = (o, i) => `<button type="button" class="sel-item${o.selected ? ' current' : ''}" role="option" aria-selected="${o.selected}"
      data-i="${i}" data-name="${esc(o.text.toLowerCase())}" ${o.disabled ? 'disabled' : ''} style="--i:${i}">
      <span class="sel-name">${esc(o.text)}</span>${o.selected ? `<span class="sp-check">${icon('check', 16)}</span>` : ''}</button>`;
  let html = '';
  let group = null;
  opts.forEach((o, i) => {
    const g = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement : null;
    if (g !== group) {
      group = g;
      if (g) html += `<p class="sel-group">${esc(g.label)}</p>`;
    }
    html += row(o, i);
  });
  const label = sel.getAttribute('aria-label') || sel.closest('label')?.firstChild?.textContent?.trim() || 'Opciones';
  const wrap = document.createElement('div');
  wrap.className = 'sheet-picker-wrap sel-wrap';
  wrap.innerHTML = `<div class="sheet-picker sel-menu" role="listbox" aria-label="${esc(label)}">
      ${opts.length > 12 ? `<label class="sp-search">${icon('search', 16)}<input type="search" placeholder="Buscar" aria-label="Buscar" /></label>` : ''}
      <div class="sp-list">${html}<p class="sp-empty hidden">Nada coincide</p></div>
    </div>`;
  const panel = wrap.firstElementChild;
  // Debajo del desplegable, del mismo ancho (mín. 220 px); encima si abajo no cabe
  const r = sel.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(Math.max(r.width, 220), vw - 16);
  panel.style.width = `${w}px`;
  panel.style.left = `${Math.max(8, Math.min(r.left, vw - w - 8))}px`;
  const below = vh - r.bottom - 14, above = r.top - 14;
  const want = Math.min(420, opts.length * 48 + 24);
  if (below >= Math.min(want, 240) || below >= above) {
    panel.style.top = `${r.bottom + 6}px`;
    panel.style.maxHeight = `${Math.max(160, Math.min(420, below))}px`;
  } else {
    panel.classList.add('sel-up');
    panel.style.bottom = `${vh - r.top + 6}px`;
    panel.style.maxHeight = `${Math.max(160, Math.min(420, above))}px`;
  }
  document.body.append(wrap);
  sel.setAttribute('aria-expanded', 'true');
  openMenu = wrap;
  let closed = false;
  const close = (refocus) => {
    if (closed) return;
    closed = true;
    openMenu = null;
    sel.setAttribute('aria-expanded', 'false');
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 200);
    if (refocus && matchMedia('(pointer: fine)').matches) sel.focus({ preventScroll: true });
  };
  const pick = (i) => {
    const o = opts[i];
    if (!o || o.disabled) return;
    close(true);
    if (sel.selectedIndex !== i) {
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };
  wrap.addEventListener('click', (e) => {
    const item = e.target.closest('.sel-item');
    if (item) pick(+item.dataset.i);
    else if (e.target === wrap) close(true);
  });
  trackOverlay(wrap, () => close(false));
  const items = () => [...panel.querySelectorAll('.sel-item:not([disabled]):not(.hidden)')];
  // En captura y sin propagar: Esc cierra solo el menú, no la ventana que hay debajo
  listenWhile(wrap, window, 'keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close(true);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const list = items();
      const k = list.indexOf(document.activeElement);
      const next = k < 0 ? list.findIndex((b) => b.classList.contains('current')) : k + (e.key === 'ArrowDown' ? 1 : -1);
      list[Math.max(0, Math.min(list.length - 1, next < 0 ? 0 : next))]?.focus();
    }
  }, true);
  const current = panel.querySelector('.sel-item.current');
  current?.scrollIntoView({ block: 'nearest' });
  const search = panel.querySelector('.sp-search input');
  if (matchMedia('(pointer: fine)').matches) setTimeout(() => (search || current || items()[0])?.focus({ preventScroll: true }), 40);
  if (search) {
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      let any = false;
      panel.querySelectorAll('.sel-item').forEach((b) => {
        const on = !q || b.dataset.name.includes(q);
        b.classList.toggle('hidden', !on);
        any ||= on;
      });
      panel.querySelectorAll('.sel-group').forEach((g) => g.classList.toggle('hidden', !!q));
      panel.querySelector('.sp-empty').classList.toggle('hidden', any);
    };
  }
}

/** Activa los desplegables propios en toda la app (una vez, al arrancar). */
export function startSelectMenus() {
  document.documentElement.classList.add('sel-menus');
  // Clic o toque sobre un <select> (llega a su etiqueta: el <select> no recibe el puntero). Solo si el toque EMPEZÓ sobre él:
  // el «clic fantasma» de un toque que abrió la ventana justo encima (p. ej. tocar el plano para agregar un equipo) no lo abre.
  let downSel = null;
  document.addEventListener('pointerdown', (e) => {
    downSel = e.isPrimary ? selectAt(e.target, e.clientX, e.clientY) : null;
  }, true);
  document.addEventListener('click', (e) => {
    if (e.button !== 0 || !e.isTrusted) return;
    const sel = selectAt(e.target, e.clientX, e.clientY);
    if (!sel) return;
    if (sel !== downSel) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    downSel = null;
    e.preventDefault();
    e.stopPropagation();
    openSelectMenu(sel);
  }, true);
  // Teclado: las teclas que abrirían el selector del sistema abren el menú; las flechas solas siguen cambiando el valor
  document.addEventListener('keydown', (e) => {
    const sel = e.target;
    if (!usable(sel)) return;
    const opens = e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'));
    if (!opens) return;
    e.preventDefault();
    e.stopPropagation();
    openSelectMenu(sel);
  }, true);
}
