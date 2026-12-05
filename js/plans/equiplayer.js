// Equipos y tableros en el visor de planos (nº 205): etiquetas con el color del estado (nº 194) y su menú (mover, quitar; nº 191).

import { esc, modal, logError } from '../core/ui.js';
import { inkOn, scopeOf } from './equipment.js';
import { ICON_EYE, ICON_MOVE, ICON_TRASH } from './photopins.js';
import { KINDS, kindOf, loadItems, statusOfItem } from './equipitems.js';

/** Menú de un elemento ubicado en el plano (pulsación larga o clic derecho, nº 191): ver la ficha, moverlo o quitarlo del plano. */
export function equipPinMenu(name, { view, move, remove }, list = 'Equipos') {
  const { el, close } = modal({
    title: name,
    sheet: true,
    body: `
      <div class="photo-source">
        <button type="button" class="source-btn" data-act="view">${ICON_EYE}<span><strong>Ver ficha</strong><small>Estado, notas y fotos</small></span></button>
        <button type="button" class="source-btn" data-act="move">${ICON_MOVE}<span><strong>Mover</strong><small>Toca el nuevo punto en el plano</small></span></button>
        <button type="button" class="source-btn source-danger" data-act="remove">${ICON_TRASH}<span><strong>Quitar de este plano</strong><small>Sigue en la lista de ${esc(list)}</small></span></button>
      </div>`,
  });
  const acts = { view, move, remove };
  el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    close();
    acts[b.dataset.act]?.();
  }));
}

/**
 * Capa del visor con los elementos ubicados en el plano (etiquetas verdes con su nombre). Devuelve `at(p, pad)`: el elemento
 * bajo el punto `p` (0-1) con un margen `pad = [mx, my]` para el dedo, o null. Se recuerda por dispositivo si se ve o no.
 */
export function mountEquipLayer(view, ctx, sheet) {
  const box = view.querySelector('#equip-links');
  // Dos interruptores en 👁 (nº 200): «Equipos» y «Tableros», recordados por dispositivo
  const layers = {
    equip: { chip: view.querySelector('#filter-equip'), key: 'obraplan.equipLinks', on: true },
    board: { chip: view.querySelector('#filter-board'), key: 'obraplan.boardLinks', on: true },
  };
  for (const l of Object.values(layers)) {
    try {
      l.on = localStorage.getItem(l.key) !== '0';
    } catch {
      /* sin almacenamiento */
    }
  }
  const apply = () => {
    for (const [k, l] of Object.entries(layers)) {
      l.chip?.classList.toggle('active', l.on);
      box.classList.toggle(`hide-${k}`, !l.on);
    }
  };
  apply();
  for (const l of Object.values(layers)) {
    if (!l.chip) continue;
    l.chip.onclick = () => {
      l.on = !l.on;
      try {
        localStorage.setItem(l.key, l.on ? '1' : '0');
      } catch {
        /* sin almacenamiento */
      }
      apply();
    };
  }
  let pins = [];
  const render = () => loadItems(ctx)
    .then((items) => {
      pins = items.filter((it) => it.scope === scopeOf(sheet)).flatMap((it) => it.places.filter((pl) => pl.sheet.id === sheet.id).map((pl) => ({ id: it.id, key: it.key, cat: it.cat, kind: kindOf(it), text: it.display, color: statusOfItem(it).color, x: pl.pin.x, y: pl.pin.y })));
      if (!box.isConnected) return;
      // Tableros con etiqueta cuadrada (`is-board`), equipos redondeada
      box.innerHTML = pins.map((e) => `<span class="equip-pin${e.kind === 'board' ? ' is-board' : ''}" data-equip-pin="${esc(e.id)}" title="${esc(e.cat)} ${esc(e.text)}: ver la ficha" style="left:${e.x * 100}%;top:${e.y * 100}%;--c:${e.color};--ink:${inkOn(e.color)}"><b>${esc(e.text)}</b></span>`).join('');
      for (const [k, l] of Object.entries(layers)) {
        if (!l.chip) continue;
        const n = pins.filter((e) => e.kind === k).length;
        l.chip.textContent = `${KINDS[k].title} (${n})`;
        l.chip.classList.toggle('hidden', !n);
      }
    })
    .catch(logError('Equipos en el plano'));
  render();
  return {
    at(p, [mx, my]) {
      // Las etiquetas quedan encima del punto: zona de toque más amplia (solo las capas visibles)
      return pins.find((e) => layers[e.kind].on && Math.abs(p.x - e.x) <= mx * 4 && p.y <= e.y + my && p.y >= e.y - my * 5) || null;
    },
    refresh: render,
    pinOf: (id) => pins.find((e) => e.id === id) || pins.find((e) => e.key === id) || null,
  };
}
