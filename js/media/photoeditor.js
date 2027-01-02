// Editor de anotaciones de una foto (nº 274): barra de herramientas a la derecha, sobre la foto, como en el plano.
// Las anotaciones las dibuja y guarda la misma capa que en los planos (`markup.js`), con la medida que escribe el usuario (`dim`).

import { db, fileBlob } from '../core/db.js';
import { toast, trackOverlay, listenWhile, fmtDateTime, esc, fileSafe, download } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { logError } from '../core/errors.js';
import { MARKUP_TOOLS, MARKUP_COLORS } from '../plans/markup.js';
import { createStyleSliders } from '../plans/stylesliders.js';
import { createLoupe } from '../plans/loupe.js';
import { shareFile } from '../backup/backuppdf.js';
import { mountAnnotatedPhoto, flattenAnnotatedPhoto, onTap, photoWheel, MAX_ZOOM } from './photoannotate.js';

const LONG_PRESS_MS = 450;
const TAP_TOLERANCE = 6;
const TOOL = Object.fromEntries(MARKUP_TOOLS.map((t) => [t.id, t]));
/** Herramientas que comparten botón: se ve la última usada y al tocarlo se despliegan las demás. */
const GROUPS = { draw: ['pen', 'marker'], shapes: ['arrow', 'line', 'rect', 'ellipse', 'cloud'] };
const PHOTO_TOOLS = [...GROUPS.draw, ...GROUPS.shapes, 'dim', 'text', 'hand'];
const NAMES = { hand: 'Mover', dim: 'Medida' };
const TIPS = {
  dim: 'Arrastra de un punto a otro y agrega una descripción',
  text: 'Toca donde quieres escribir',
  hand: 'Arrastra una anotación para moverla',
  eraser: 'Toca lo que quieras borrar',
};

const railTool = (id) => `<button type="button" class="rail-btn" data-tool="${id}" title="${TOOL[id].n}" aria-label="${NAMES[id] || TOOL[id].n}">${id === 'hand' ? icon('move') : TOOL[id].i}</button>`;
const railGroup = (id, label) => `
  <div class="rail-group" data-group="${id}">
    <button type="button" class="rail-btn" data-group-btn="${id}" title="${label}" aria-label="${label}"></button>
    <div class="flyout">${GROUPS[id].map((t) => `<button type="button" class="markup-tool" data-tool="${t}" title="${TOOL[t].n}" aria-label="${TOOL[t].n}">${TOOL[t].i}</button>`).join('')}</div>
  </div>`;

/** Editor de anotaciones a pantalla completa para una foto. Resuelve al cerrarse. */
export function openPhotoAnnotator(ctx, fileId) {
  return new Promise(async (resolve) => {
    const meta = await db.get('files', fileId).catch(() => null);
    const when = fmtDateTime(meta?.createdAt);
    const el = document.createElement('div');
    el.className = 'photo-editor';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Anotar foto');
    el.innerHTML = `
      <header class="pe-head">
        <button type="button" class="icon-btn" id="pe-done" title="Volver (todo queda guardado)" aria-label="Volver">${icon('back')}</button>
        <strong class="pe-title">${esc(when) || 'Foto'}</strong>
        <div class="pe-zoom" role="group" aria-label="Zoom">
          <button type="button" class="btn btn-sm" id="pe-zout" title="Alejar" aria-label="Alejar">−</button>
          <button type="button" class="btn btn-sm pe-zval" id="pe-zfit" title="Ver la foto entera" aria-label="Ver la foto entera">100%</button>
          <button type="button" class="btn btn-sm" id="pe-zin" title="Acercar" aria-label="Acercar">+</button>
        </div>
        <button type="button" class="icon-btn" id="pe-share" title="Compartir la foto con sus anotaciones" aria-label="Compartir">${icon('share')}</button>
      </header>
      <div class="pe-main">
        <div class="pe-area" id="pe-area"></div>
        <p class="pe-tip" id="pe-tip" role="status"></p>
        <button type="button" class="btn pe-edit hidden" id="pe-edit">${icon('pencil', 18)}<span></span></button>
        <div class="tool-rail pe-rail" id="pe-tools" role="toolbar" aria-label="Herramientas de anotación">
          <div class="rail-tools">
            ${railGroup('draw', 'Lápiz y rotulador')}
            ${railGroup('shapes', 'Flecha, línea y formas')}
            ${railTool('dim')}
            ${railTool('text')}
            <div class="rail-group" data-group="style">
              <button type="button" class="rail-btn" data-group-btn="style" title="Color, grosor y letra" aria-label="Color, grosor y letra"><span class="color-dot"></span></button>
              <div class="flyout flyout-style">
                <div class="flyout-colors">${MARKUP_COLORS.map((c) => `<button type="button" class="markup-color" data-color="${c.c}" style="--mc:${c.c}" title="${c.n}" aria-label="Color ${c.n}"></button>`).join('')}</div>
                <div class="style-sliders" data-sliders></div>
              </div>
            </div>
            ${railTool('hand')}
            <button type="button" class="rail-btn pe-trash" id="pe-del" title="Eliminar una anotación" aria-label="Eliminar una anotación">${icon('trash')}</button>
            <span class="rail-sep"></span>
            <button type="button" class="rail-btn" id="pe-undo" title="Deshacer" aria-label="Deshacer">${icon('undo')}</button>
            <button type="button" class="rail-btn" id="pe-redo" title="Rehacer" aria-label="Rehacer">${icon('redo')}</button>
          </div>
          <button type="button" class="rail-btn rail-toggle" id="pe-toggle" title="Plegar la barra" aria-label="Plegar o desplegar las herramientas" aria-expanded="true">${icon('chevronDown')}</button>
        </div>
      </div>`;
    // En la misma capa que los diálogos: queda encima del visor de fotos, y los diálogos
    // que se abran después (p. ej. el texto o la medida) quedan encima del editor.
    document.getElementById('modal-root').appendChild(el);
    const $ = (s) => el.querySelector(s);
    const area = $('#pe-area');
    const view = await mountAnnotatedPhoto(area, ctx, fileId);
    if (!view) {
      el.remove();
      toast('No se pudo abrir la foto', 'error');
      return resolve();
    }
    const { layer } = view;
    // Nunca se abre con la papelera puesta: un toque borraría algo sin querer
    if (!PHOTO_TOOLS.includes(layer.settings.tool)) layer.setTool('pen');

    const rail = $('#pe-tools');
    const last = Object.fromEntries(Object.entries(GROUPS).map(([g, tools]) => [g, tools[0]]));
    const closeFlyouts = () => rail.querySelectorAll('.rail-group.open').forEach((g) => g.classList.remove('open'));
    /** Con la barra plegada no hay herramienta (nº 275): los dedos solo mueven y amplían la foto. */
    const viewing = () => rail.classList.contains('collapsed');
    const sliders = createStyleSliders(rail.querySelector('[data-sliders]'), layer);
    const sync = () => {
      const s = layer.settings;
      const sel = layer.selected();
      for (const [g, tools] of Object.entries(GROUPS)) {
        if (tools.includes(s.tool)) last[g] = s.tool;
        const b = rail.querySelector(`[data-group-btn=${g}]`);
        b.innerHTML = TOOL[last[g]].i;
        b.classList.toggle('active', tools.includes(s.tool));
      }
      const color = sel?.color || s.color;
      rail.querySelector('.color-dot').style.background = color;
      rail.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === s.tool));
      rail.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('active', b.dataset.color === color));
      sliders.sync();
      $('#pe-del').classList.toggle('active', s.tool === 'eraser');
      $('#pe-undo').disabled = !layer.canUndo();
      $('#pe-redo').disabled = !layer.canRedo();
      area.dataset.tool = viewing() ? 'hand' : s.tool;
      const editable = ['dim', 'text'].includes(sel?.type);
      $('#pe-edit').classList.toggle('hidden', !editable);
      if (editable) $('#pe-edit span').textContent = sel.type === 'text' ? 'Cambiar texto' : sel.text ? 'Cambiar descripción' : 'Agregar descripción';
      $('#pe-tip').textContent = sel || viewing() ? '' : TIPS[s.tool] || '';
    };
    const pick = (tool) => {
      layer.deselect();
      layer.setTool(tool);
      el.classList.remove('touched');
      sync();
    };
    layer.onSelectionChange(sync);
    layer.onSelectionZoom(() => sliders.sync());
    rail.querySelectorAll('[data-tool]').forEach((b) => onTap(b, () => { closeFlyouts(); pick(b.dataset.tool); }));
    rail.querySelectorAll('[data-group-btn]').forEach((b) => onTap(b, () => {
      const g = b.dataset.groupBtn;
      const open = !b.parentElement.classList.contains('open');
      closeFlyouts();
      b.parentElement.classList.toggle('open', open);
      if (GROUPS[g] && !GROUPS[g].includes(layer.settings.tool)) pick(last[g]);
    }));
    // Con una anotación elegida, el color y el grosor se le aplican a ella; si no, a lo siguiente que se dibuje
    rail.querySelectorAll('[data-color]').forEach((b) => onTap(b, async () => {
      closeFlyouts();
      layer.setColor(b.dataset.color);
      await layer.recolorSelected(b.dataset.color);
      sync();
    }));
    let before = 'pen'; // herramienta a la que se vuelve al soltar la papelera
    const trash = async () => {
      closeFlyouts();
      if (layer.selected()) {
        await layer.deleteSelected();
        return sync();
      }
      const tool = layer.settings.tool;
      if (tool !== 'eraser') before = tool;
      pick(tool === 'eraser' ? before : 'eraser');
    };
    onTap($('#pe-del'), trash);
    const undo = async () => { await layer.undo(); sync(); };
    const redo = async () => { await layer.redo(); sync(); };
    onTap($('#pe-undo'), undo);
    onTap($('#pe-redo'), redo);
    onTap($('#pe-edit'), () => layer.selected() && layer.editText(layer.selected()));
    onTap($('#pe-toggle'), () => {
      closeFlyouts();
      const open = !rail.classList.toggle('collapsed');
      $('#pe-toggle').setAttribute('aria-expanded', String(open));
      $('#pe-toggle').title = open ? 'Plegar la barra y mover la foto' : 'Volver a anotar';
      layer.deselect();
      if (layer.settings.tool === 'eraser') layer.setTool(before); // al desplegarla, que un toque no borre
      sync();
    });
    view.onZoom((z) => {
      $('#pe-zfit').textContent = `${Math.round(z * 100)}%`;
      $('#pe-zout').disabled = z <= 1.001;
      $('#pe-zin').disabled = z >= MAX_ZOOM;
      el.classList.toggle('zoomed', z > 1.001);
    });
    onTap($('#pe-zin'), () => view.zoomAt(1.5));
    onTap($('#pe-zout'), () => view.zoomAt(1 / 1.5));
    onTap($('#pe-zfit'), () => view.resetZoom());
    area.addEventListener('wheel', photoWheel(view), { passive: false });

    // Compartir: la foto con lo dibujado encima (o la original si no tiene nada); si el navegador no comparte, se descarga
    let sharing = false;
    $('#pe-share').addEventListener('click', async () => {
      if (sharing) return;
      sharing = true;
      try {
        const blob = (await flattenAnnotatedPhoto(area)) || (await fileBlob(fileId));
        if (!blob) return toast('No se encontró el archivo en este dispositivo', 'error');
        const name = `Foto_${fileSafe(when) || 'obra'}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
        const sent = await shareFile(new File([blob], name, { type: blob.type || 'image/jpeg' })).catch((err) => {
          logError('Anotar foto: compartir')(err);
          return null;
        });
        if (sent === null) download(name, blob);
      } catch (err) {
        logError('Anotar foto: preparar para compartir')(err);
        toast('No se pudo preparar la foto', 'error');
      } finally {
        sharing = false;
      }
    });
    // PC: Ctrl+Z / Ctrl+Y y Supr
    listenWhile(el, document, 'keydown', (e) => {
      if (document.querySelector('#modal-root').lastElementChild !== el) return; // hay una ventana delante
      const key = e.key.toLowerCase();
      const act = (e.ctrlKey || e.metaKey) && key === 'z' ? (e.shiftKey ? redo : undo)
        : (e.ctrlKey || e.metaKey) && key === 'y' ? redo
          : (key === 'delete' || key === 'backspace') && layer.selected() ? trash : null;
      if (!act) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      act();
    }, true);

    let closed = false;
    const closeEditor = () => {
      if (closed) return;
      closed = true;
      layer.deselect();
      view.destroy();
      // Se oculta y se retira un instante después: así absorbe el "clic" que sigue al toque
      // y no cierra por error el visor que hay debajo.
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      setTimeout(() => el.remove(), 400);
      resolve();
    };
    onTap($('#pe-done'), closeEditor);
    trackOverlay(el, closeEditor); // Atrás del móvil = volver (las anotaciones ya están guardadas)

    // ---------- Gestos ----------
    // Un dedo: dibujar / editar. Dos dedos: zoom y desplazamiento (cancela el trazo en curso).
    const pts = new Map();
    let g = null;
    let timer = null;
    let lastTap = { t: -Infinity, x: 0, y: 0 };
    // Lupa al dibujar con el dedo
    const loupe = createLoupe({ img: area.querySelector('.photo-stage-img'), svg: area.querySelector('svg.markups'), W: view.width, H: view.height, bounds: () => area.getBoundingClientRect() });
    let loupeOn = false;
    const showLoupe = (e) => {
      if (!loupeOn || pts.size !== 1) return;
      const p = view.toPhoto(e.clientX, e.clientY);
      loupe.show(e.clientX, e.clientY, p.x * view.width, p.y * view.height, view.scale);
    };
    new MutationObserver((_, obs) => {
      if (!el.isConnected) {
        loupe.destroy();
        obs.disconnect();
      }
    }).observe(document.body, { childList: true, subtree: true });
    const pinchInfo = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    };
    area.addEventListener('pointerdown', async (e) => {
      el.classList.add('touched'); // la ayuda de la herramienta ya no hace falta
      closeFlyouts();
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      area.setPointerCapture(e.pointerId);
      loupeOn = e.pointerType !== 'mouse' && pts.size === 1;
      if (pts.size > 1) loupe.hide();
      if (pts.size === 2) {
        clearTimeout(timer);
        if (g?.type === 'draw') layer.cancel();
        else if (g?.type === 'edit') await layer.endEdit();
        g = { type: 'pinch', ...pinchInfo() };
        sync();
        return;
      }
      if (g || pts.size > 2) return; // tercer dedo, o restos de un pellizco
      const p = view.toPhoto(e.clientX, e.clientY);
      const start = { x: e.clientX, y: e.clientY };
      if (viewing()) {
        g = { type: 'pan', start, x: e.clientX, y: e.clientY };
        return;
      }
      if (layer.selected()) {
        const part = layer.pickSelection(p);
        if (part) {
          layer.beginEdit(part, p);
          g = { type: 'edit', start };
          return;
        }
        layer.deselect();
      }
      const tool = layer.settings.tool;
      if (tool === 'hand') {
        // Mover: sobre una anotación, la lleva; en otra parte, desplaza la foto
        const item = layer.hitTest(p);
        if (item) {
          layer.select(item);
          layer.beginEdit('move', p);
        }
        g = { type: item ? 'edit' : 'pan', start, x: e.clientX, y: e.clientY };
        return;
      }
      if (tool === 'eraser') {
        g = { type: 'erase', start };
        layer.eraseAt(p).then(sync);
        return;
      }
      g = tool === 'text' ? { type: 'tap', start } : layer.start(p) ? { type: 'draw', start } : { type: 'tap', start };
      if (g.type === 'draw') showLoupe(e);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!g || g.moved || !['draw', 'tap'].includes(g.type)) return;
        const item = layer.hitTest(p);
        if (!item) return;
        if (g.type === 'draw') layer.cancel();
        layer.select(item);
        layer.beginEdit('move', p);
        g = { type: 'edit', start };
        navigator.vibrate?.(15);
        sync();
      }, LONG_PRESS_MS);
    });
    area.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!g || g.type === 'ignore') return;
      if (g.type === 'pinch') {
        if (pts.size < 2) return;
        const n = pinchInfo();
        view.panBy(n.mx - g.mx, n.my - g.my);
        view.zoomAt(n.d / g.d, n.mx, n.my);
        Object.assign(g, n);
        return;
      }
      if (!g.moved && Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) > TAP_TOLERANCE) {
        g.moved = true;
        clearTimeout(timer);
      }
      const p = view.toPhoto(e.clientX, e.clientY);
      if (g.type === 'edit' || g.type === 'draw') showLoupe(e);
      if (g.type === 'pan') {
        view.panBy(e.clientX - g.x, e.clientY - g.y);
        Object.assign(g, { x: e.clientX, y: e.clientY });
      } else if (g.type === 'edit') layer.editTo(p);
      else if (g.type === 'draw') layer.move(p);
      else if (g.type === 'erase') layer.eraseAt(p).then(sync);
    });
    const end = async (e) => {
      if (!pts.delete(e.pointerId)) return;
      loupe.hide();
      clearTimeout(timer);
      const cur = g;
      if (cur && (cur.type === 'pinch' || cur.type === 'ignore')) {
        // Tras un pellizco no se dibuja con el dedo que queda hasta levantarlos todos
        const [rest] = pts.values();
        // …pero sin herramienta sí sigue moviendo la foto
        g = !rest ? null : viewing() && pts.size === 1 ? { type: 'pan', start: rest, x: rest.x, y: rest.y, moved: true } : { type: 'ignore' };
        return;
      }
      g = null;
      if (!cur) return;
      if (cur.type === 'pan' && viewing() && !cur.moved && e.type !== 'pointercancel') {
        // Doble toque, como en el visor: ampliar ahí o volver a la foto entera
        const now = performance.now();
        const twice = now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
        if (twice && view.zoom > 1.001) view.resetZoom();
        else if (twice) view.zoomAt(2.5, e.clientX, e.clientY);
        lastTap = { t: twice ? -Infinity : now, x: e.clientX, y: e.clientY };
      }
      if (cur.type === 'edit') await layer.endEdit();
      else if (cur.type === 'draw') {
        // Con «Medida», un toque sobre una ya puesta sirve para cambiarla
        const old = !cur.moved && layer.settings.tool === 'dim' && layer.hitTest(view.toPhoto(e.clientX, e.clientY));
        if (e.type === 'pointercancel' || old?.type === 'dim') layer.cancel();
        else await layer.end();
        if (e.type !== 'pointercancel' && old?.type === 'dim') layer.editText(old);
      } else if (cur.type === 'tap' && !cur.moved && layer.settings.tool === 'text') {
        const p = view.toPhoto(e.clientX, e.clientY);
        const old = layer.hitTest(p);
        if (old?.type === 'text') layer.editText(old);
        else if (p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) layer.addText(p);
      }
      sync();
      setTimeout(sync, 400); // tras añadir un texto
    };
    area.addEventListener('pointerup', end);
    area.addEventListener('pointercancel', end);
    sync();
  });
}
