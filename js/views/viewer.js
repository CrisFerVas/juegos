import { db, statusOf, saveTask, fileUrl, knownUrl, isOverdue, deleteFile } from '../core/db.js';
import { esc, toast, avatar, fmtDate, userName, modal, listenWhile, drawingNow } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { openTaskDrawer, newTaskForm, canModifyTask } from './taskDetail.js';
import { canEdit, session } from '../core/sync.js';
import { createViewport, pinScaleFor } from '../plans/viewport.js';
import { createViewerHistory } from '../plans/viewerhistory.js';
import { bindViewerRail, bindViewerFocus } from '../plans/viewerfocus.js';
import { createPdfLayer, pdfPageWidthMm } from '../plans/hires.js';
import { createSheetSwipe } from '../plans/sheetnav.js';
import { bindViewerCompare } from '../plans/viewercompare.js';
import { openRfiCard, newRfi } from './rficard.js';
import { canManageRfi, saveRfi } from '../project/rfis.js';
import { photoOfTask, taskPosition, pinsHTML, rfisOfSheet } from '../plans/sheetpins.js';
import { mountSheetName, swapViewer } from '../plans/sheetname.js';
import { fitBox, mountArrival } from '../plans/sheetpreview.js';
import { loadPhotoPins, addPhotoPin, openPhotoViewer, photoPinMenu, deletePhotoPin } from '../plans/photopins.js';
import { createMarkupLayer, MARKUP_COLORS } from '../plans/markup.js';
import { createStyleSliders } from '../plans/stylesliders.js';
import { openExportDialog } from '../plans/exportplan.js';
import { createFindBar } from '../plans/findtext.js';
import { mountAutoLinks } from '../plans/autolinks.js';
import { calibrationOf } from '../plans/planscale.js';
import { measuredScaleDialog, scaleText, sheetScaleDialog } from './scaledialogs.js';
import { equipOverlay, mountEquipLayer, equipPinMenu } from '../plans/equiplayer.js';
import { openEquipByKey, placeEquipPin, unplaceEquipPin } from './equipcard.js';
import { newItemDialog, askNewCategory } from './equipdialogs.js';
import { equipCats, BOARD_CAT } from '../plans/equipment.js';
import { ocrDialog } from '../plans/ocr.js';
import { logError } from '../core/errors.js';
import { bindViewerKeys } from '../plans/viewerkeys.js';
import { bindViewerRuns, runsOverlay, RUN_MODES } from '../plans/viewerruns.js';
import { tutorialSeen, openTutorial } from '../core/tutorials.js';
import { createLoupe } from '../plans/loupe.js';
import { openSheetPicker, sheetLabel } from './sheetpicker.js';
import { viewerHTML, TOOL } from './viewertpl.js';
import { loadLinkPins, addLinkPin, addAttachPin, openAttachViewer, linkPinMenu, deleteLinkPin, openLinkTarget } from '../plans/linkpins.js';

const TAP_TOLERANCE = 6;
const LONG_PRESS_MS = 450;

const RAIL_GROUPS = { draw: ['pen', 'marker', 'zone', 'clip', 'eraser'], shapes: ['line', 'polyline', 'arrow', 'rect', 'ellipse', 'cloud'], measure: ['measure', 'path', 'area', 'calibrate'] };

export async function renderViewer(view, ctx, sheetId, params) {
  const sheet = ctx.sheet(sheetId);
  if (!sheet) {
    view.innerHTML = `<div class="empty"><h2>Plano no encontrado</h2><a class="btn" href="#/p/${ctx.project.id}/plans">Volver a planos</a></div>`;
    return;
  }
  // Sin esperar a la imagen: la hoja y su miniatura aparecen ya, y la imagen entra cuando esté leída. Esperándola, la pantalla se quedaba
  // vacía (negra en el tema oscuro) en los teléfonos que tardan en leerla (nº 264)
  const src = knownUrl(sheet.fileId);
  const W = sheet.width, H = sheet.height;
  const versions = [...(sheet.versions || [])].sort((a, b) => b.version - a.version);
  // Documento de varias páginas (PDF que se mantuvo junto al subirlo): se pasa de página con ‹ ›
  const docSiblings = sheet.docId ? ctx.sheets.filter((s) => s.docId === sheet.docId).sort((a, b) => (a.docPage || 0) - (b.docPage || 0)) : [];
  const pageIdx = docSiblings.findIndex((s) => s.id === sheet.id);
  const pageHref = (i) => `#/p/${ctx.project.id}/plans/${docSiblings[i].id}`;
  const vDate = new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', year: 'numeric' });
  // Zoom máximo (píxeles de pantalla por píxel de la imagen base). En PDF se redibuja en vectorial,
  // así que se puede ampliar mucho más sin perder nitidez.
  const MAX_SCALE = sheet.pdfFileId ? 16 : 6;

  const state = {
    scale: 1, tx: 0, ty: 0,
    mode: params.get('place') ? 'place' : params.get('placeEquip') ? 'placeequip' : params.get('placeRfi') ? 'placerfi' : 'view',
    placeTaskId: params.get('place') || null,
    // Equipo que se va a ubicar en el plano (nº 161, desde su ficha)
    // o elemento nuevo de una categoría (nº 181, menú «+ Agregar»: { cat })
    placeEquip: params.get('placeEquip') ? { id: params.get('placeEquip'), name: params.get('equipName') || params.get('placeEquip') } : null,
    hidden: new Set(),
    photosVisible: true,
    rfisVisible: true,
    placeRfiId: params.get('placeRfi') || null,
    linksVisible: true,
    moveLinkId: null,
    listOpen: window.innerWidth > 900,
  };

  // Abierto desde otra pantalla que pide volver a ella (nº 162, p. ej. la ficha de un equipo): la ← vuelve atrás en el historial
  const back = params.get('back') || '';
  const backHref = back.startsWith(`#/p/${ctx.project.id}/`) ? back : '';
  swapViewer(view, viewerHTML({ ctx, sheet, src, W, H, versions, docSiblings, pageIdx, pageHref, vDate, backHref }));
  if (backHref) {
    view.querySelector('#viewer-back').addEventListener('click', (e) => {
      e.preventDefault();
      history.back(); // la entrada anterior es esa pantalla (la ficha la dejó preparada)
    });
  }

  const canvas = view.querySelector('#canvas');
  const stage = view.querySelector('#stage');
  const loadImage = () => fileUrl(sheet.fileId).then((u) => {
    if (u) stage.querySelector('img').src = u;
    else if (stage.isConnected) toast(session.mode === 'server' ? 'Este plano aún no se ha descargado en este dispositivo: aparecerá cuando haya conexión' : 'No se encuentra la imagen de este plano en este dispositivo', 'warn', { key: 'sheet-missing' });
    return u;
  }).catch(logError('Imagen del plano'));
  if (!src) loadImage().then((u) => u || listenWhile(stage, window, 'online', loadImage)); // sin ella se veía una hoja en blanco sin explicación (nº 266)
  const pinsEl = view.querySelector('#pins');
  const plate = mountSheetName(view, canvas, sheetLabel(sheet));
  const listEl = view.querySelector('#list');
  const hint = view.querySelector('#hint');
  const addBtn = view.querySelector('#add-mode');
  const photoBtn = view.querySelector('#photo-mode');
  const rfiBtn = view.querySelector('#rfi-mode');
  const rfiChip = view.querySelector('#filter-rfi');

  const sheetTasks = () => ctx.tasks.filter((t) => t.sheetId === sheet.id && t.x != null);
  let photoPins = [];
  let linkPins = [];
  const reloadLinks = async () => {
    linkPins = await loadLinkPins(ctx.project.id, sheet.id);
  };
  const reloadPhotos = async (docs = null) => {
    docs ||= await db.byProject('markups', ctx.project.id); // fotos, enlaces y adjuntos viven en el mismo almacén
    photoPins = await loadPhotoPins(ctx.project.id, sheet.id, docs);
    linkPins = await loadLinkPins(ctx.project.id, sheet.id, docs);
  };
  // Una sola lectura al abrir: sirve para este plano y para los vecinos que se preparan justo después (nº 243)
  let openingDocs = db.byProject('markups', ctx.project.id);
  setTimeout(() => (openingDocs = null), 1500);

  // ---------- Transformación (zoom y desplazamiento: viewport.js) ----------
  let pdfLayer = null;
  let markupRef = null;
  let runsRef = null; // metrados (nº 201), se crea más abajo
  let compareRef = null;
  // Llegado deslizando: se sigue viendo lo del carrusel hasta que lo de este visor está listo (nº 243)
  const pointers = new Map(); // dedos sobre el plano
  let touched = false; // ya se movió o amplió: no recolocar el plano al terminar de cargar
  let swipeRef = null;
  const arrival = mountArrival(sheet, stage, canvas, () => pointers.size > 0 || !!swipeRef?.isMoving(), () => state, () => !!pdfLayer?.canSharpen());
  // Con el plano entero a la vista, su capa se guarda ya pintada para moverla sin repintar; al ampliar se suelta (se vería borroso)
  let layerScale = 0, layerTimer = 0;
  const keepLayer = (whole) => {
    if (state.scale === layerScale) return;
    layerScale = state.scale;
    stage.classList.remove('still');
    clearTimeout(layerTimer);
    if (state.scale <= whole * 1.08) layerTimer = setTimeout(() => stage.classList.add('still'), 200);
    else arrival.zoomed();
  };
  const { apply, layOut, applySoon, fit, fitAnimated, fitScale, zoomAt, zoomCenter, centerOn, toPlan } = createViewport({
    state, stage, canvas, W, H, maxScale: MAX_SCALE,
    onApply: (whole) => {
      pdfLayer?.schedule();
      markupRef?.refreshSelection();
      markupRef?.refreshClipWin();
      compareRef?.update();
      keepLayer(whole);
      arrival.moved();
    },
  });
  // Ajustado a la pantalla desde el primer fotograma (nº 166): si no, mientras se cargaban fotos y anotaciones el plano se
  // pintaba a tamaño real (enorme) y, al deslizar entre planos, se veía un destello blanco
  fit();
  const inside = (p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

  // ---------- Pines y lista ----------
  const photoOf = (t) => photoOfTask(t, photoPins);
  const taskPos = (t) => taskPosition(t, photoPins);
  const drawPins = () => {
    const tasks = sheetTasks().filter((t) => !state.hidden.has(t.status));
    pinsEl.innerHTML = pinsHTML({
      ctx, sheet, tasks, photoPins, placingId: state.placeTaskId,
      photos: state.photosVisible || state.movePhotoId ? photoPins : null,
      links: state.linksVisible || state.moveLinkId ? linkPins : null,
      rfis: state.rfisVisible ? rfisOfSheet(ctx, sheet) : [],
    });
    const nRfi = rfisOfSheet(ctx, sheet).length;
    rfiChip.textContent = `RFI (${nRfi})`;
    rfiChip.classList.toggle('hidden', !nRfi);
    if (state.moveLinkId) pinsEl.querySelector(`[data-link-pin="${CSS.escape(state.moveLinkId)}"], [data-attach-pin="${CSS.escape(state.moveLinkId)}"]`)?.classList.add('pin-moving');
    if (state.movePhotoId) pinsEl.querySelector(`[data-photo-pin="${CSS.escape(state.movePhotoId)}"]`)?.classList.add('pin-moving');
    const all = sheetTasks();
    listEl.innerHTML = `
      <div class="viewer-list-head"><strong>Tareas en este plano</strong><span class="muted small">${tasks.length}/${all.length}</span></div>
      <ul>${tasks
        .sort((a, b) => a.number - b.number)
        .map((t) => `
          <li data-item="${t.id}">
            <span class="dot" style="background:${statusOf(t.status).color}"></span>
            <div class="viewer-list-text">
              <span>#${t.number} ${esc(t.title)}</span>
              <small class="muted ${isOverdue(t) ? 'text-danger' : ''}">${esc(t.category)}${t.dueDate ? ' · ' + esc(fmtDate(t.dueDate)) : ''}</small>
            </div>
            ${avatar(ctx.member(t.assigneeId))}
          </li>`)
        .join('') || '<li class="muted small">No hay tareas visibles. Pulsa “＋ Tarea” y toca el plano.</li>'}</ul>`;
    listEl.querySelectorAll('[data-item]').forEach((li) =>
      li.addEventListener('click', () => {
        const t = ctx.tasks.find((x) => x.id === li.dataset.item);
        const pos = taskPos(t);
        centerOn(pos.x, pos.y, Math.max(state.scale, fitScale() * 2.5));
        flash(t.id);
        openTaskDrawer(ctx, t.id);
      })
    );
    view.querySelector('.viewer-main').classList.toggle('list-open', state.listOpen);
  };
  const flash = (id) => {
    const p = pinsEl.querySelector(`[data-pin="${id}"]`);
    if (!p) return;
    p.classList.remove('pin-flash');
    void p.offsetWidth;
    p.classList.add('pin-flash');
  };

  const setMode = (mode) => {
    if (mode !== state.mode) markupRef?.deselect();
    if (mode !== 'movelink' && state.moveLinkId) state.moveLinkId = null;
    if (mode !== 'placeequip' && state.placeEquip) {
      if (state.placeEquip.id) history.replaceState(history.state, '', `#/p/${ctx.project.id}/plans/${sheet.id}`);
      state.placeEquip = null;
    }
    if (mode !== 'moveequip' && state.moveEquip) {
      state.moveEquip = null;
      view.querySelector('.equip-pin.pin-moving')?.classList.remove('pin-moving');
    }
    if (mode !== 'placerfi' && state.placeRfiId) {
      state.placeRfiId = null;
      history.replaceState(history.state, '', `#/p/${ctx.project.id}/plans/${sheet.id}`);
    }
    if (mode !== 'movephoto' && state.movePhotoId) {
      state.movePhotoId = null;
      pinsEl.querySelector('.pin-moving')?.classList.remove('pin-moving');
    }
    state.mode = mode;
    runsRef?.onMode(mode);
    if (mode !== 'draw') markupRef?.clipCancel();
    canvas.classList.toggle('mode-add', ['add', 'place', 'placeequip', 'moveequip', 'photo', 'movephoto', 'link', 'attach', 'movelink', 'rfi', 'placerfi'].includes(mode));
    rfiBtn.classList.toggle('btn-active', mode === 'rfi');
    view.querySelector('#links-btn').classList.toggle('btn-active', mode === 'link' || mode === 'attach');
    view.querySelector('#equip-btn').classList.toggle('btn-active', mode === 'placeequip');
    photoBtn.classList.toggle('btn-active', mode === 'photo');
    canvas.classList.toggle('mode-draw', mode === 'draw');
    markupBar.classList.toggle('hidden', mode !== 'draw');
    markupBtn.classList.toggle('btn-active', mode === 'draw');
    if (mode === 'draw') {
      markup.setVisible(true);
      if (window.innerWidth <= 900 && state.listOpen) {
        state.listOpen = false; // más espacio para dibujar en el móvil
        drawPins();
      }
      syncMarkupBar();
    }
    addBtn.classList.toggle('btn-active', mode === 'add');
    addBtn.title = mode === 'add' ? 'Cancelar' : 'Crear una tarea en el plano';
    view.querySelector('#view-rail').classList.toggle('hidden', mode === 'draw' || RUN_MODES.includes(mode));
    closeFlyouts();
    if (mode === 'add') showHint('Toca el plano donde quieres crear la tarea');
    else if (mode === 'photo') showHint('Toca el punto del plano donde tomas la foto');
    else if (mode === 'rfi') showHint('Toca el punto del plano de tu pregunta', 'Cancelar');
    else if (mode === 'placerfi') showHint(`Toca dónde va el RFI ${ctx.rfis.find((r) => r.id === state.placeRfiId)?.number ?? ''}`, 'Cancelar');
    else if (mode === 'link') showHint('Toca el punto del plano donde va el enlace', 'Cancelar');
    else if (mode === 'attach') showHint('Toca el punto del plano donde adjuntas el video o archivo', 'Cancelar');
    else if (mode === 'movelink') showHint('Toca el nuevo punto', 'Cancelar');
    else if (mode === 'moveequip') showHint(`Toca el nuevo punto de ${state.moveEquip?.name || 'el equipo'}`, 'Cancelar');
    else if (mode === 'placeequip') showHint(state.placeEquip?.name ? `Toca el plano donde está ${state.placeEquip.name}` : `Toca el plano donde está: ${state.placeEquip?.cat || 'Equipo'}`, 'Cancelar');
    else if (mode === 'place') {
      const t = ctx.tasks.find((x) => x.id === state.placeTaskId);
      showHint(`Toca el plano para ubicar la tarea #${t?.number ?? ''}`);
    } else if (mode === 'movephoto') showHint('Toca el nuevo punto de la foto o arrástrala', 'Cancelar');
    else showHint('');
  };
  const showHint = (text, action = '') => {
    hint.textContent = text;
    hint.classList.toggle('hint-action', !!action);
    if (action) {
      // Botón dentro del aviso (p. ej. cancelar el movimiento de una foto)
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.textContent = action;
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', () => setMode('view'));
      hint.append(' ', btn);
    }
    hint.classList.toggle('hidden', !text);
  };

  // Actualiza sólo los pines (y anotaciones) cuando cambia algo desde el panel lateral u otro usuario.
  ctx.onTaskChanged = async () => {
    await ctx.reload();
    await reloadPhotos();
    drawPins();
    await markup.load();
  };

  // ---------- Anotaciones ----------
  const markupBar = view.querySelector('#markup-bar');
  const lastOfGroup = {};
  function closeFlyouts() {
    view.querySelectorAll('.rail-group.open').forEach((g) => {
      g.classList.remove('open');
      g.querySelector('[aria-expanded]')?.setAttribute('aria-expanded', 'false');
    });
  }
  const markupBtn = view.querySelector('#markup-mode');
  const currentSheet = () => ctx.sheet(sheet.id) || sheet;
  // Escala con la que se mide: la del plano, la general del proyecto o la leída del cajetín (nº 233)
  let paperMm = sheet.pageWidthMm || null;
  const calibration = () => calibrationOf(currentSheet(), ctx.project, paperMm);
  // Abierto para medir la escala: 'general' (desde Ajustes, para todos los planos) o 'plano' (desde el menú del plano)
  let calibrateFor = canEdit(ctx.project.id) ? params.get('calibrate') : null;
  const markup = createMarkupLayer({
    ctx, sheet, stage,
    getScale: () => state.scale,
    getCalibration: () => calibration(),
    onCalibrate: (points) => onMeasured(points).catch(logError('Visor: calibrar')),
    onRecord: () => recordHist({ src: 'markup' }),
    onColorShown: (c) => {
      hiddenColors = hiddenColors.filter((h) => h !== c);
      saveHiddenColors();
      renderColorFilters();
    },
  });
  // Ocultar anotaciones por color (nº 65): se recuerda en este dispositivo para todos los planos
  let hiddenColors = [];
  try { hiddenColors = JSON.parse(localStorage.getItem('obraplan.hiddenMarkupColors') || '[]').map((c) => String(c).toLowerCase()); } catch { /* sin almacenamiento */ }
  const saveHiddenColors = () => {
    try { localStorage.setItem('obraplan.hiddenMarkupColors', JSON.stringify(hiddenColors)); } catch { /* sin almacenamiento */ }
  };
  markup.setHiddenColors(hiddenColors);
  const colorName = (c) => MARKUP_COLORS.find((k) => k.c.toLowerCase() === c)?.n || c;
  const colorBox = view.querySelector('#color-filter-box');
  const colorChips = view.querySelector('#color-filters');
  function renderColorFilters() {
    const used = markup.colorsInUse();
    // Orden de la paleta; después, colores que no estén en ella
    const order = [...MARKUP_COLORS.map((k) => k.c.toLowerCase()), ...used.keys()];
    const colors = [...new Set(order)].filter((c) => used.has(c));
    colorBox.classList.toggle('hidden', !colors.length);
    const anyHidden = colors.some((c) => hiddenColors.includes(c));
    colorChips.innerHTML = colors.map((c) => {
      const on = !hiddenColors.includes(c);
      return `<button class="chip color-chip${on ? ' active' : ''}" data-hide-color="${c}" style="--c:${c}" aria-pressed="${on}" title="${on ? 'Ocultar' : 'Mostrar'} las anotaciones de color ${colorName(c).toLowerCase()}"><span class="chip-dot"></span>${colorName(c)} <span class="chip-count">${used.get(c)}</span></button>`;
    }).join('') + (anyHidden ? '<button class="chip active" data-show-all-colors style="--c:var(--accent)">Mostrar todos</button>' : '');
  }
  colorChips.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-show-all-colors')) hiddenColors = [];
    else {
      const c = b.dataset.hideColor;
      hiddenColors = hiddenColors.includes(c) ? hiddenColors.filter((h) => h !== c) : [...hiddenColors, c];
    }
    saveHiddenColors();
    markup.setHiddenColors(hiddenColors);
    renderColorFilters();
  });
  markupRef = markup;
  // Lupa al dibujar con el dedo (el dedo tapa el punto que se está pintando)
  const loupe = createLoupe({ img: stage.querySelector('img'), svg: stage.querySelector('svg.markups'), W, H, bounds: () => canvas.getBoundingClientRect(), getHires: () => stage.querySelector('canvas.hires') });
  let loupeOn = false;
  const showLoupe = (e) => {
    if (!loupeOn) return;
    const p = toPlan(e.clientX, e.clientY);
    loupe.show(e.clientX, e.clientY, p.x * W, p.y * H, state.scale);
  };
  const onLeaveLoupe = () => {
    if (!view.isConnected) {
      loupe.destroy();
      window.removeEventListener('hashchange', onLeaveLoupe);
    }
  };
  window.addEventListener('hashchange', onLeaveLoupe);
  const canTouchMarkups = () => canEdit(ctx.project.id) && markupsVisible && ['view', 'draw'].includes(state.mode);
  const drawTool = () => (state.mode === 'draw' ? markup.settings.tool : null);
  const selBar = view.querySelector('#sel-bar');
  const selInfo = view.querySelector('#sel-info');
  selBar.addEventListener('pointerdown', (e) => e.stopPropagation());
  const selSliders = createStyleSliders(view.querySelector('#sel-sliders'), markup);
  const toolSliders = createStyleSliders(markupBar.querySelector('[data-sliders]'), markup);
  markup.onSelectionZoom(() => selSliders.sync());
  markup.onSelectionChange((m) => {
    selBar.classList.toggle('hidden', !m);
    markupBar.classList.toggle('hidden', !!m || state.mode !== 'draw');
    if (m) {
      selBar.querySelectorAll('[data-sel-color]').forEach((b) => b.classList.toggle('active', b.dataset.selColor === m.color));
      selInfo.innerHTML = markupInfoHTML(m);
      selSliders.sync();
      showHint('Arrastra para mover · usa los círculos para cambiar el tamaño');
    } else if (state.mode === 'draw') syncMarkupBar();
    else showHint('');
  });
  selBar.querySelectorAll('[data-sel-color]').forEach((b) =>
    (b.onclick = async () => {
      await markup.recolorSelected(b.dataset.selColor);
      selBar.querySelectorAll('[data-sel-color]').forEach((x) => x.classList.toggle('active', x === b));
    })
  );
  view.querySelector('#sel-delete').onclick = async () => {
    await markup.deleteSelected();
    toast('Anotación eliminada');
  };
  view.querySelector('#sel-copy').onclick = async () => {
    if (!(await markup.duplicateSelected())) return;
    toast('Copia creada: arrástrala a su sitio', 'ok', { key: 'markup-copy' });
    showHint('Arrastra la copia a su sitio · ⧉ para otra copia');
  };
  view.querySelector('#sel-done').onclick = () => markup.deselect();
  const stampFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  /** Autoría de la anotación seleccionada (nº 119): quién la hizo y quién la modificó por última vez, con fecha y hora. */
  function markupInfoHTML(m) {
    const line = (cls, verb, who, at) =>
      at ? `<span class="${cls}"><b>${verb}</b> ${esc(who || 'Sin nombre')} · <time datetime="${new Date(at).toISOString()}">${esc(stampFmt.format(new Date(at)))}</time></span>` : '';
    return line('sel-created', 'Creada por', m.author, m.createdAt) + (m.editedAt ? line('sel-edited', 'Modificada por', m.editedBy, m.editedAt) : '');
  }
  function syncMarkupBar() {
    const s = markup.settings;
    markupBar.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === s.tool));
    markupBar.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('active', b.dataset.color === s.color));
    toolSliders.sync();
    // Grupos de la barra: muestran la herramienta elegida (o la última usada del grupo)
    for (const [g, tools] of Object.entries(RAIL_GROUPS)) {
      // El recorte (experimental) no queda como herramienta por defecto del grupo: solo se activa eligiéndolo (nº 186)
      if (tools.includes(s.tool) && s.tool !== 'clip') lastOfGroup[g] = s.tool;
      const btn = markupBar.querySelector(`[data-group-btn="${g}"]`);
      btn.innerHTML = TOOL[tools.includes(s.tool) ? s.tool : lastOfGroup[g] || tools[0]].i;
      btn.classList.toggle('active', tools.includes(s.tool));
    }
    markupBar.querySelector('.color-dot').style.background = s.color;
    view.querySelector('#markup-undo').disabled = !hist.canUndo() && !markup.multiPending();
    view.querySelector('#markup-redo').disabled = !hist.canRedo();
    if (markup.selected()) return;
    canvas.dataset.tool = s.tool;
    const pending = markup.multiPending();
    const finishBtn = view.querySelector('#markup-finish');
    finishBtn.classList.toggle('hidden', !pending);
    finishBtn.textContent = s.tool === 'polyline' && pending
      ? `Terminar línea (${pending - 1} ${pending === 2 ? 'tramo' : 'tramos'})`
      : s.tool === 'zone' && pending ? `Terminar zona (${pending - 1} ${pending === 2 ? 'tramo' : 'tramos'})`
      : `Terminar (${pending} ${pending === 1 ? 'punto' : 'puntos'})`;
    view.querySelectorAll('.clip-btn').forEach((b) => b.classList.toggle('hidden', s.tool !== 'clip'));
    if (s.tool === 'clip' && !markup.clipActive()) {
      startClipWindow();
      // Primera vez: vídeo corto que avisa de que es experimental
      if (!tutorialSeen('recortar')) setTimeout(() => s.tool === 'clip' && canvas.isConnected && !tutorialSeen('recortar') && openTutorial('recortar'), 250);
    }
    if (s.tool !== 'clip') markup.clipCancel();
    updateScaleChip();
    const needsScale = ['measure', 'path', 'area'].includes(s.tool) && !calibration();
    const hints = {
      hand: 'Arrastra para mover el plano',
      text: 'Toca el plano donde quieres escribir',
      eraser: 'Toca o arrastra sobre una anotación para borrarla',
      measure: 'Arrastra de un punto a otro para medir',
      path: 'Toca cada punto del recorrido y pulsa Terminar',
      zone: markup.multiPending() ? 'Sigue el contorno · termina el último trazo sobre el primer punto ◯ para cerrar y resaltar' : 'Traza el contorno de la zona en tramos; ciérralo sobre el primer punto para resaltar el interior',
      polyline: markup.multiPending() ? 'El siguiente trazo sigue desde el final · pulsa Terminar al acabar' : 'Traza el primer tramo; los siguientes se unen al final del anterior',
      area: 'Toca los vértices; toca el primero (o Terminar) para cerrar',
      calibrate: calibrateFor === 'general' ? 'Traza una línea entre dos columnas (o ejes) cuya distancia conozcas' : 'Traza una línea sobre una cota conocida del plano',
      clip: 'Experimental · ajusta el recuadro sobre el resaltado; «Borrar dentro» quita lo que cubre',
    };
    if (needsScale) return showHint('Primero calibra la escala: pulsa «Sin escala» o usa la herramienta Calibrar');
    showHint(hints[s.tool] || 'Dibuja con un dedo · usa dos dedos para mover y hacer zoom');
  }
  markupBar.addEventListener('pointerdown', (e) => e.stopPropagation());
  markupBar.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = async () => {
    await markup.finishMulti();
    markup.setTool(b.dataset.tool);
    closeFlyouts();
    syncMarkupBar();
  }));
  // Grupos: el primer toque elige la última herramienta usada del grupo y abre las demás a la izquierda
  markupBar.querySelectorAll('[data-group-btn]').forEach((b) => (b.onclick = async () => {
    const g = b.dataset.groupBtn;
    const wrap = b.closest('.rail-group');
    const wasOpen = wrap.classList.contains('open');
    closeFlyouts();
    if (RAIL_GROUPS[g] && !RAIL_GROUPS[g].includes(markup.settings.tool)) {
      await markup.finishMulti();
      markup.setTool(lastOfGroup[g] || RAIL_GROUPS[g][0]);
      syncMarkupBar();
    }
    if (!wasOpen) wrap.classList.add('open');
  }));
  markupBar.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', closeFlyouts));
  view.querySelector('#markup-finish').onclick = async () => { await markup.finishMulti({ fromButton: true }); syncMarkupBar(); };
  /** Recuadro de recorte inicial: en el centro de la zona visible del plano. */
  function startClipWindow() {
    const r = canvas.getBoundingClientRect();
    const a = toPlan(r.left + r.width * 0.25, r.top + r.height * 0.3), b = toPlan(r.left + r.width * 0.75, r.top + r.height * 0.6);
    const c = (v) => Math.min(1, Math.max(0, v));
    markup.clipStart([c(a.x), c(a.y), c(b.x), c(b.y)]);
  }
  const applyClip = async (mode) => {
    const n = await markup.clipApply(mode);
    toast(n ? `${n} anotación(es) recortada(s) · puedes deshacerlo con ↶` : 'El recuadro no toca ninguna anotación que se pueda recortar (resaltados, líneas o formas)', n ? undefined : 'error');
    syncMarkupBar();
  };
  // En algunos Android el primer clic tras arrastrar el recuadro se pierde: también al levantar el dedo
  const onTap = (btn, fn) => {
    let down = false;
    let lastUp = -Infinity;
    btn.addEventListener('pointerdown', () => (down = true));
    btn.addEventListener('pointerleave', () => (down = false));
    btn.addEventListener('pointerup', () => {
      if (down) {
        lastUp = performance.now();
        fn();
      }
      down = false;
    });
    btn.addEventListener('click', () => {
      if (performance.now() - lastUp > 700) fn();
    });
  };
  onTap(view.querySelector('#clip-cut'), () => applyClip('cut'));
  onTap(view.querySelector('#clip-keep'), () => applyClip('keep'));
  onTap(view.querySelector('#clip-help'), () => openTutorial('recortar'));

  // ---------- Escala / calibración (ventanas en scaledialogs.js; qué escala manda, en planscale.js) ----------
  function updateScaleChip() {
    const c = calibration();
    const chip = view.querySelector('#scale-chip');
    chip.classList.toggle('scale-set', !!c);
    chip.textContent = !c ? 'Sin escala' : c.method === 'scale' ? `Escala ${scaleText(c)}` : 'Escala calibrada';
    chip.title = c?.general ? 'Escala general del proyecto. Pulsa para poner otra a este plano' : 'Escala del plano para las mediciones';
  }
  const scaleChanged = () => {
    runsRef?.refresh();
    markup.render();
    syncMarkupBar();
  };
  const openScale = () => sheetScaleDialog(ctx, currentSheet(), {
    onSaved: scaleChanged,
    onMeasure: (close) => {
      close();
      if (state.mode !== 'draw') setMode('draw');
      markup.setTool('calibrate');
      syncMarkupBar();
    },
  });
  async function onMeasured(points) {
    if (Math.hypot((points[1][0] - points[0][0]) * W, (points[1][1] - points[0][1]) * H) * state.scale < 10) return toast('Traza una línea más larga sobre la cota', 'error');
    await measuredScaleDialog(ctx, currentSheet(), points, {
      general: calibrateFor === 'general',
      onSaved: () => {
        calibrateFor = null;
        markup.setTool('measure'); // para comprobarla midiendo otra distancia
        scaleChanged();
      },
    });
  }
  view.querySelector('#scale-chip').onclick = openScale;
  // Planos antiguos sin el ancho del papel guardado: se lee del PDF para poder aplicar la escala general
  if (!paperMm && ctx.project.planScale) pdfPageWidthMm(sheet).then((mm) => {
    paperMm = mm;
    if (mm && canvas.isConnected) scaleChanged();
  }).catch(logError('Visor: escala del plano'));
  markupBar.querySelectorAll('[data-color]').forEach((b) => (b.onclick = () => { markup.setColor(b.dataset.color); syncMarkupBar(); }));
  // Con un recorrido o una línea múltiple a medias, ↶ quita su último punto
  view.querySelector('#markup-undo').onclick = () => (markup.popVertex() ? syncMarkupBar() : undoHist());
  view.querySelector('#markup-redo').onclick = () => redoHist();
  view.querySelector('#hist-undo').onclick = () => undoHist();
  view.querySelector('#hist-redo').onclick = () => redoHist();
  view.querySelector('#markup-done').onclick = async () => {
    await markup.finishMulti();
    markup.deselect();
    setMode('view');
  };
  markupBtn.onclick = () => setMode(state.mode === 'draw' ? 'view' : 'draw');
  let markupsVisible = true;
  try { markupsVisible = localStorage.getItem('obraplan.markupsVisible') !== '0'; } catch { /* sin almacenamiento */ }
  const visBtn = view.querySelector('#markup-visible');
  const applyVisible = () => {
    markup.setVisible(markupsVisible);
    visBtn.setAttribute('aria-pressed', String(markupsVisible));
    visBtn.classList.toggle('off', !markupsVisible);
    visBtn.classList.toggle('active', markupsVisible);
    visBtn.title = markupsVisible ? 'Ocultar anotaciones' : 'Mostrar anotaciones';
  };
  visBtn.onclick = () => {
    markupsVisible = !markupsVisible;
    if (!markupsVisible) markup.deselect();
    if (!markupsVisible && state.mode === 'draw') setMode('view');
    try { localStorage.setItem('obraplan.markupsVisible', markupsVisible ? '1' : '0'); } catch { /* sin almacenamiento */ }
    applyVisible();
  };

  // ---------- Interacción ----------
  let gesture = null;
  let autoLinkAt = () => null; // citas a otros planos (nº 132), se define más abajo
  let equipAt = () => null; // códigos de equipos (nº 141), se define más abajo
  let longPress = null;
  let pressStart = null;

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (swipe.isBusy() && gesture?.type !== 'swipe') {
      // Aún está pasando a otro plano: solo se puede volver a coger la fila para seguir deslizando
      gesture = pointers.size === 1 ? { type: 'waiting', startX: e.clientX, startY: e.clientY, touch: e.pointerType === 'touch' } : null;
      return;
    }
    loupeOn = e.pointerType !== 'mouse' && pointers.size === 1;
    if (pointers.size > 1) loupe.hide();
    clearTimeout(longPress);
    if (pointers.size === 2 && gesture?.type === 'edit') markup.endEdit();
    if (pointers.size === 2 && gesture?.type === 'swipe') swipe.cancel(); // segundo dedo: se pasa a pellizcar

    // Con una anotación seleccionada: arrastrar un tirador la redimensiona, arrastrarla la mueve
    if (pointers.size === 1 && markup.selected()) {
      const p = toPlan(e.clientX, e.clientY);
      const part = markup.pickSelection(p);
      if (part) {
        markup.beginEdit(part, p);
        gesture = { type: 'edit' };
        return;
      }
      markup.deselect();
    }
    const tool = drawTool();
    const photoPinEl = state.mode === 'view' && pointers.size === 1 ? e.target.closest('[data-photo-pin]') : null;
    const linkPinEl = state.mode === 'view' && pointers.size === 1 ? e.target.closest('[data-link-pin], [data-attach-pin]') : null;
    if (linkPinEl && canEdit(ctx.project.id)) {
      longPress = setTimeout(() => {
        if (pointers.size !== 1 || !gesture || gesture.moved || gesture.type !== 'pan') return;
        gesture.handled = true;
        navigator.vibrate?.(15);
        const doc = linkPins.find((x) => x.id === (linkPinEl.dataset.linkPin || linkPinEl.dataset.attachPin));
        if (doc) openLinkMenu(doc);
      }, LONG_PRESS_MS);
    } else
    // Pulsación larga sobre una foto del plano: menú para verla, moverla o eliminarla
    if (photoPinEl && canEdit(ctx.project.id)) {
      const start = { x: e.clientX, y: e.clientY };
      pressStart = start;
      longPress = setTimeout(() => {
        if (pointers.size !== 1 || !gesture || gesture.moved || gesture.type !== 'pan') return;
        gesture.handled = true; // al levantar el dedo no se abre el visor
        navigator.vibrate?.(15);
        const doc = photoPins.find((x) => x.id === photoPinEl.dataset.photoPin);
        if (doc) openPhotoMenu(doc);
      }, LONG_PRESS_MS);
    }
    // Pulsación larga sobre un equipo ubicado en el plano: menú para ver su ficha, moverlo o quitarlo (nº 191)
    else if (state.mode === 'view' && pointers.size === 1 && canEdit(ctx.project.id) && equipAt(toPlan(e.clientX, e.clientY))) {
      const start = { x: e.clientX, y: e.clientY };
      pressStart = start;
      longPress = setTimeout(() => {
        if (pointers.size !== 1 || !gesture || gesture.moved || gesture.type !== 'pan') return;
        const eq = equipAt(toPlan(start.x, start.y));
        if (!eq) return;
        gesture.handled = true;
        navigator.vibrate?.(15);
        openEquipMenu(eq);
      }, LONG_PRESS_MS);
    }
    // Pulsación larga sobre una anotación: seleccionarla
    else if (pointers.size === 1 && canTouchMarkups() && tool !== 'eraser' && tool !== 'clip') {
      const start = { x: e.clientX, y: e.clientY };
      pressStart = start;
      longPress = setTimeout(() => {
        if (pointers.size !== 1 || !gesture || gesture.moved || !['pan', 'draw'].includes(gesture.type)) return;
        const p = toPlan(start.x, start.y);
        const item = markup.hitTest(p);
        if (!item) return;
        if (gesture.type === 'draw') markup.cancel();
        markup.select(item);
        markup.beginEdit('move', p);
        gesture = { type: 'edit' };
        navigator.vibrate?.(15);
      }, LONG_PRESS_MS);
    }
    // Metrados (nº 201): trazar un recorrido o pintar su avance; si el toque no empieza uno, el plano se mueve
    if (RUN_MODES.includes(state.mode)) {
      if (pointers.size === 1 && runsRef.gestures.down(toPlan(e.clientX, e.clientY))) {
        gesture = { type: 'run' };
        showLoupe(e);
        return;
      }
      if (pointers.size === 2 && gesture?.type === 'run') runsRef.gestures.cancel();
    }
    if (tool === 'clip') {
      // Herramienta de recorte: se arrastra el recuadro o sus tiradores; fuera de él, se mueve el plano
      const part = pointers.size === 1 ? markup.clipPick(toPlan(e.clientX, e.clientY)) : null;
      if (part) {
        markup.clipBegin(part, toPlan(e.clientX, e.clientY));
        gesture = { type: 'clipwin' };
        return;
      }
    } else if (pointers.size === 1 && tool && !['hand', 'text', 'path', 'area'].includes(tool) && inside(toPlan(e.clientX, e.clientY))) {
      // Solo se dibuja dentro del plano (nº 69): empezar fuera mueve el plano, como con la mano
      const p = toPlan(e.clientX, e.clientY);
      if (tool === 'eraser') {
        gesture = { type: 'erase' };
        markup.eraseAt(p).then(syncMarkupBar);
      } else if (markup.start(p)) {
        gesture = { type: 'draw' };
        showLoupe(e);
      }
      return;
    }
    if (pointers.size === 2 && gesture?.type === 'draw') markup.cancel();
    if (pointers.size === 1) {
      const pin = e.target.closest('[data-pin], [data-photo-pin], [data-rfi-pin]');
      gesture = { type: 'pan', startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, pinId: pin?.dataset.pin, photoId: pin?.dataset.photoPin, rfiId: pin?.dataset.rfiPin, pinEl: pin, touch: e.pointerType === 'touch',
        linkId: e.target.closest('[data-link-pin]')?.dataset.linkPin, attachId: e.target.closest('[data-attach-pin]')?.dataset.attachPin };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gesture = { type: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > TAP_TOLERANCE) {
      clearTimeout(longPress);
      pressStart = null;
    }
    if (gesture.type === 'clipwin') return markup.clipDrag(toPlan(e.clientX, e.clientY));
    if (gesture.type === 'edit') {
      showLoupe(e);
      return markup.editTo(toPlan(e.clientX, e.clientY));
    }
    if (gesture.type === 'draw') {
      if (pointers.size === 1) showLoupe(e);
      return markup.move(toPlan(e.clientX, e.clientY));
    }
    if (gesture.type === 'run') {
      if (pointers.size === 1) showLoupe(e);
      return runsRef.gestures.move(toPlan(e.clientX, e.clientY));
    }
    if (gesture.type === 'erase') return void markup.eraseAt(toPlan(e.clientX, e.clientY)).then(syncMarkupBar);
    if (gesture.type === 'swipe') return swipe.move(e.clientX, e.timeStamp);
    if (gesture.type === 'waiting') {
      const dx = e.clientX - gesture.startX, dy = e.clientY - gesture.startY;
      if (!gesture.touch || Math.abs(dx) <= TAP_TOLERANCE || Math.abs(dx) <= Math.abs(dy)) return;
      gesture = { type: 'swipe' };
      return swipe.begin(e.clientX, e.timeStamp);
    }
    if (gesture.type === 'pan') {
      if (!gesture.moved && Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY) > TAP_TOLERANCE) {
        gesture.moved = true;
        // Deslizar en horizontal con un dedo y el plano sin ampliar: carrusel de planos de la carpeta (nº 160, 165)
        const dx = e.clientX - gesture.startX, dy = e.clientY - gesture.startY;
        if (gesture.touch && pointers.size === 1 && state.mode === 'view' && !gesture.pinId && !gesture.rfiId && swipe.available &&
          state.scale <= fitScale() * 1.08 && Math.abs(dx) > Math.abs(dy)) {
          clearTimeout(longPress);
          gesture = { type: 'swipe' };
          return swipe.begin(e.clientX, e.timeStamp); // desde aquí: sin el salto de los píxeles que costó reconocer el gesto
        }
      }
      if (!gesture.moved) return;
      // Pines de tareas: se arrastran directamente. Fotos: solo la que se está moviendo (desde su menú)
      // Un pin de tarea solo lo puede mover quien creó la tarea
      const draggable = (gesture.pinId && state.mode === 'view' && canModifyTask(ctx, ctx.tasks.find((t) => t.id === gesture.pinId))) || (gesture.photoId && state.mode === 'movephoto' && gesture.photoId === state.movePhotoId) ||
        (gesture.rfiId && state.mode === 'view' && canManageRfi(ctx.rfis.find((r) => r.id === gesture.rfiId)));
      if (draggable && canEdit(ctx.project.id)) {
        // Arrastrar un pin para reubicar la tarea
        const p = toPlan(e.clientX, e.clientY);
        gesture.pinEl.style.left = `${Math.min(1, Math.max(0, p.x)) * W}px`;
        gesture.pinEl.style.top = `${Math.min(1, Math.max(0, p.y)) * H}px`;
        gesture.pinEl.classList.add('pin-dragging');
        gesture.pinEl.classList.remove('pin-on-photo'); // al arrastrarla se separa de la foto
        gesture.dragging = true;
      } else {
        touched = true;
        state.tx += e.clientX - gesture.lastX;
        state.ty += e.clientY - gesture.lastY;
        applySoon();
      }
      gesture.lastX = e.clientX;
      gesture.lastY = e.clientY;
    } else if (gesture.type === 'pinch' && pointers.size === 2) {
      touched = true;
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const r = canvas.getBoundingClientRect();
      state.tx += mid.x - gesture.mid.x;
      state.ty += mid.y - gesture.mid.y;
      zoomAt(dist / gesture.dist, mid.x - r.left, mid.y - r.top, applySoon);
      gesture.dist = dist;
      gesture.mid = mid;
    }
  });

  // Plano siguiente o anterior del proyecto (nº 160, 179): deslizando (abajo, en endPointer) o con el teclado en PC
  const showName = (s) => {
    plate.set(sheetLabel(s));
    view.querySelector('.sheet-switch-name').textContent = sheetLabel(s);
  };
  /** Anotaciones y pines de un plano vecino, para que asome completo. */
  const neighborOverlay = async (s) => {
    const el = document.createElement('div');
    el.className = 'stage-ghost';
    const { k } = fitBox(s, canvas.clientWidth, canvas.clientHeight);
    const inv = pinScaleFor(Math.max(s.width, s.height) * k);
    el.classList.toggle('pins-compact', inv < 0.7);
    el.style.cssText = `width:${s.width}px;height:${s.height}px;--inv:${inv / k};--px:${1 / k}`;
    const docs = await (openingDocs || db.byProject('markups', ctx.project.id));
    const photos = await loadPhotoPins(ctx.project.id, s.id, docs), links = await loadLinkPins(ctx.project.id, s.id, docs);
    const pins = document.createElement('div');
    pins.className = 'pins';
    pins.innerHTML = pinsHTML({ ctx, sheet: s, tasks: ctx.tasks.filter((t) => t.sheetId === s.id && t.x != null), photoPins: photos, links });
    el.append(pins);
    pins.before(await equipOverlay(ctx, s));
    await runsOverlay(ctx, s, el);
    if (markupsVisible) {
      const layer = createMarkupLayer({ ctx, sheet: s, stage: el, getScale: () => k, getCalibration: () => calibrationOf(s, ctx.project, s.pageWidthMm || null) });
      layer.setHiddenColors(hiddenColors);
      await layer.load(docs);
    }
    return el;
  };
  const swipe = createSheetSwipe({
    ctx, sheet, canvas, stage,
    overlay: neighborOverlay,
    onTarget: showName,
    onEdge: (dir) => toast(dir > 0 ? 'Es el último plano del proyecto' : 'Es el primer plano del proyecto', 'info', { important: true, key: 'sheet-edge', duration: 1800 }),
  });
  swipeRef = swipe;
  const swipeSheet = (dir) => swipe.go(dir);
  const sheetKeys = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('#modal-root > *, .drawer, .sheet-picker-wrap, .camera, .tut-wrap') || state.mode !== 'view' || markup.selected()) return;
    const dir = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    swipeSheet(dir);
  };
  listenWhile(canvas, document, 'keydown', sheetKeys); // #view sigue en la página: se ata al lienzo de este plano (nº 177)
  // Botones ‹ › a los lados del nombre del plano (PC, nº 207): el mismo paso que deslizar o las flechas del teclado
  for (const [sel, dir] of [['#stc-prev', -1], ['#stc-next', 1]]) {
    const btn = view.querySelector(sel);
    const next = swipe.neighbor(dir);
    btn.disabled = !next;
    btn.title = next ? `${dir < 0 ? 'Plano anterior' : 'Plano siguiente'}: ${sheetLabel(next)} (${dir < 0 ? '←' : '→'})` : dir < 0 ? 'Es el primer plano del proyecto' : 'Es el último plano del proyecto';
    btn.onclick = () => swipeSheet(dir);
  }

  let lastTap = null;
  const DOUBLE_TAP_MS = 350;
  const endPointer = async (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    loupe.hide();
    clearTimeout(longPress);
    pressStart = null;
    const g = gesture;
    if (g?.type === 'clipwin') {
      markup.clipEnd();
      gesture = null;
      return;
    }
    if (g?.type === 'edit') {
      gesture = pointers.size ? { type: 'pan', startX: 0, startY: 0, lastX: [...pointers.values()][0].x, lastY: [...pointers.values()][0].y, moved: true } : null;
      await markup.endEdit();
      return syncMarkupBar();
    }
    if (g?.type === 'run') {
      gesture = null;
      if (e.type === 'pointercancel') return runsRef.gestures.cancel();
      return runsRef.gestures.up();
    }
    if (g?.type === 'waiting') {
      gesture = null;
      return;
    }
    if (g?.type === 'swipe') {
      gesture = null;
      if (e.type === 'pointercancel') return swipe.cancel();
      return swipe.end(e.clientX, e.timeStamp);
    }
    if (pointers.size > 0) {
      // Al levantar un dedo del pellizco, continuar paneando con el otro
      const [p] = [...pointers.values()];
      gesture = { type: 'pan', startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, moved: true };
      return;
    }
    gesture = null;
    if (g?.type === 'draw') {
      if (e.type === 'pointercancel') markup.cancel();
      else await markup.end();
      return syncMarkupBar();
    }
    if (g?.type === 'erase') return;
    if (!g || e.type === 'pointercancel') return;

    if (g.handled) return; // la pulsación larga ya abrió el menú
    if (g.dragging && g.photoId) return movePhotoTo(g.photoId, toPlan(e.clientX, e.clientY));
    if (g.dragging && g.rfiId) return moveRfi(g.rfiId, toPlan(e.clientX, e.clientY));
    if (g.dragging) {
      const task = ctx.tasks.find((t) => t.id === g.pinId);
      const p = toPlan(e.clientX, e.clientY);
      // Si iba pegada a una foto, al moverla a otro sitio se separa (deshacer la vuelve a pegar)
      const wasOnPhoto = !!photoOf(task);
      const before = { x: task.x, y: task.y, photoPinDetached: task.photoPinDetached || false };
      const after = { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)), photoPinDetached: wasOnPhoto || before.photoPinDetached };
      recordHist({ src: 'task', taskId: task.id, before, after });
      Object.assign(task, after);
      await saveTask(task, 'Reubicada en el plano', userName());
      toast(`Tarea #${task.number} reubicada`);
      drawPins();
      return;
    }
    // Deslizar con un dedo, con el plano sin ampliar: plano siguiente o anterior de la carpeta (nº 160)
    if (g.moved) return;

    // Toque (tap)
    const p = toPlan(e.clientX, e.clientY);
    if (state.mode === 'draw') {
      if (['path', 'area'].includes(markup.settings.tool)) {
        if (!inside(p)) return toast('Toca dentro del plano', 'error');
        await markup.addVertex(p);
        return syncMarkupBar();
      }
      if (markup.settings.tool === 'text') {
        if (!inside(p)) return toast('Toca dentro del plano', 'error');
        markup.addText(p);
        setTimeout(syncMarkupBar, 400);
      }
      return;
    }
    if (state.mode === 'photo') {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      setMode('view');
      const saved = await addPhotoPin(ctx, sheet, p);
      if (saved) {
        recordPhoto(saved.id, null, saved);
        await reloadPhotos();
        drawPins();
      }
      return;
    }
    if (state.mode === 'rfi' || state.mode === 'placerfi') {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      const id = state.mode === 'placerfi' ? state.placeRfiId : null;
      setMode('view');
      showRfis(true);
      if (!id) return void newRfi(ctx, { sheetId: sheet.id, x: p.x, y: p.y }).catch(logError('RFI: crear'));
      await moveRfi(id, p);
      return openRfiCard(ctx, id);
    }
    if (state.mode === 'moveequip' && state.moveEquip) {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      const { id, name, from } = state.moveEquip;
      setMode('view');
      if (await placeEquipPin(ctx, id, sheet, p)) {
        await equipLayer.refresh();
        toast(`${name} movido`, 'ok', { action: { label: 'Deshacer', run: async () => {
          await placeEquipPin(ctx, id, sheet, from);
          await equipLayer.refresh();
        } } });
      }
      return;
    }
    if (state.mode === 'movephoto') {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      return movePhotoTo(state.movePhotoId, p);
    }
    if (state.mode === 'link' || state.mode === 'attach') {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      const mode = state.mode;
      setMode('view');
      const saved = mode === 'link' ? await addLinkPin(ctx, sheet, p) : await addAttachPin(ctx, sheet, p);
      if (saved) {
        state.linksVisible = true;
        await reloadLinks();
        drawPins();
      }
      return;
    }
    if (state.mode === 'movelink') {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      const doc = linkPins.find((x) => x.id === state.moveLinkId);
      setMode('view');
      if (doc) {
        doc.points = [[p.x, p.y]];
        await db.put('markups', doc);
        toast('Movido');
      }
      return drawPins();
    }
    if (state.mode === 'view' && g.linkId) {
      const doc = linkPins.find((x) => x.id === g.linkId);
      if (doc) openLinkTarget(ctx, doc);
      return;
    }
    if (state.mode === 'view' && g.rfiId) return openRfiCard(ctx, g.rfiId);
    const free = state.mode === 'view' && !g.pinId && !g.photoId && !g.linkId && !g.attachId;
    // Doble toque (o doble clic) en el plano: vuelve a verse entero, listo para deslizar a otro plano (nº 189)
    if (free) {
      const prev = lastTap;
      lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
      if (prev && e.timeStamp - prev.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40) {
        lastTap = null;
        return fitAnimated();
      }
    } else lastTap = null;
    const run = free ? runsRef.at(p) : null;
    if (run) return runsRef.openRun(run.run); // recorrido de metrado: su avance y acciones (nº 201)
    const equip = free ? equipAt(p) : null;
    if (equip) {
      // Equipo, tablero… agregado en el plano (nº 181): se abre su ficha
      openEquipByKey(ctx, equip.id, sheet, { onChange: () => equipLayer.refresh(), onRemove: () => equipLayer.refresh() }).catch(logError('Equipos: abrir ficha'));
      return;
    }
    const cited = free ? autoLinkAt(p) : null;
    if (cited) {
      // Cita de otro plano escrita en este (nº 132): se abre ese plano
      location.hash = `#/p/${ctx.project.id}/plans/${cited.id}`;
      return;
    }
    if (state.mode === 'view' && g.attachId) {
      const doc = linkPins.find((x) => x.id === g.attachId);
      if (doc) showAttachments(doc);
      return;
    }
    if (state.mode === 'view' && g.photoId) {
      const doc = photoPins.find((x) => x.id === g.photoId);
      if (doc) showPhotos(doc);
      return;
    }
    if (state.mode === 'add') {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      setMode('view');
      await newTaskForm(ctx, { sheetId: sheet.id, x: p.x, y: p.y });
    } else if (state.mode === 'placeequip' && state.placeEquip) {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      const { id, name, cat } = state.placeEquip;
      setMode('view');
      if (!id) {
        // Elemento nuevo (nº 181): nombre, categoría y descripción; queda en la carpeta de este plano
        newItemDialog(ctx, { cat, sheet, point: p, onSaved: async (doc) => {
          await equipLayer.refresh();
          toast(`${doc.alias || doc.display} agregado en este plano`, 'ok', { important: true, action: { label: 'Ver ficha', run: () => openEquipByKey(ctx, doc.id, sheet, { onChange: () => equipLayer.refresh(), onRemove: () => equipLayer.refresh() }).catch(logError('Equipos: abrir ficha')) } });
        } });
        return;
      }
      const placed = await placeEquipPin(ctx, id, sheet, p);
      await equipLayer.refresh();
      if (placed) toast(`${name} ubicado en este plano`, 'ok', { important: true, action: { label: 'Ver ficha', run: () => openEquipByKey(ctx, id, sheet, { onChange: () => equipLayer.refresh(), onRemove: () => equipLayer.refresh() }).catch(logError('Equipos: abrir ficha')) } });
    } else if (state.mode === 'place') {
      if (!inside(p)) return toast('Toca dentro del plano', 'error');
      const task = await db.get('tasks', state.placeTaskId);
      if (task) {
        task.sheetId = sheet.id;
        task.x = p.x;
        task.y = p.y;
        await saveTask(task, `Ubicada en el plano ${sheet.name}`, userName());
        toast(`Tarea #${task.number} ubicada`);
      }
      state.placeTaskId = null;
      history.replaceState(null, '', `#/p/${ctx.project.id}/plans/${sheet.id}`);
      setMode('view');
      await ctx.reload();
      drawPins();
      if (task) openTaskDrawer(ctx, task.id);
    } else if (g.pinId) {
      openTaskDrawer(ctx, g.pinId);
    }
  };
  // PC: el cursor cambia a «mano» al pasar por una cita a otro plano (nº 132)
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || pointers.size) return;
    const over = state.mode === 'view' && !e.target.closest('[data-pin], [data-rfi-pin], [data-photo-pin], [data-link-pin], [data-attach-pin]') && (() => {
      const q = toPlan(e.clientX, e.clientY);
      return autoLinkAt(q) || equipAt(q) || runsRef.at(q);
    })();
    canvas.classList.toggle('over-auto-link', !!over);
  });
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(Math.exp(-delta * 0.0015), e.clientX - r.left, e.clientY - r.top, applySoon);
  }, { passive: false });

  view.querySelector('#zoom-in').onclick = () => zoomCenter(1.4);
  view.querySelector('#zoom-out').onclick = () => zoomCenter(1 / 1.4);
  view.querySelector('#zoom-fit').onclick = fit;
  view.querySelector('#export-pdf').onclick = () => openExportDialog(ctx, [currentSheet()]);
  // Texto dibujado como líneas (fuentes SHX): reconocerlo con OCR (nº 142). Cuando termina el de este plano (desde aquí o desde
  // la cola automática, nº 144) se vuelve a abrir para que la búsqueda, las citas y los equipos lo incluyan.
  const ocrBtn = view.querySelector('#ocr-text');
  if (ocrBtn) ocrBtn.onclick = () => ocrDialog(ctx, currentSheet());
  const onOcr = (e) => {
    if (drawingNow() && canvas.isConnected) return void setTimeout(onOcr, 1500, e); // al terminar el trazo (nº 266)
    if (canvas.isConnected && !e.detail?.partial && e.detail?.sheetId === currentSheet().id && location.hash.includes(`/plans/${e.detail.sheetId}`)) ctx.rerender();
  };
  listenWhile(canvas, window, 'obraplan:ocr', onOcr);
  // Ventanas de la barra superior: capas/filtros (ojo) y menú (⋮)
  const toolbar = view.querySelector('.viewer-toolbar');
  const setPop = (cls) => {
    for (const [c, id] of [['show-filters', '#filters-toggle'], ['show-menu', '#viewer-more']]) {
      const on = c === cls && !toolbar.classList.contains(c);
      toolbar.classList.toggle(c, on);
      view.querySelector(id).setAttribute('aria-expanded', String(on));
    }
  };
  view.querySelector('#filters-toggle').onclick = () => {
    renderColorFilters(); // los colores usados cambian al dibujar o borrar
    setPop('show-filters');
  };
  view.querySelector('#viewer-more').onclick = () => setPop('show-menu');
  view.querySelector('#viewer-menu').addEventListener('click', (e) => e.target.closest('button') && setPop(null));
  canvas.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tool-rail, .markup-ctx, .markup-bar, .version-chip, .compare-bar, .viewer-hint, .find-bar')) return;
    setPop(null);
    closeFlyouts();
  }, true);
  // Barra plegable y «ver solo el plano» (viewerfocus.js)
  bindViewerRail(view);
  // Llegado deslizando desde otro plano (nº 165): la barra ya estaba a la vista, no repite su entrada
  if (document.documentElement.dataset.nav === 'sheet') {
    const rail = view.querySelector('#view-rail');
    rail?.classList.add('intro-off');
    view.querySelector('#rail-toggle')?.addEventListener('click', () => rail.classList.remove('intro-off'), { once: true });
  }
  bindViewerFocus({ view, state, drawPins, fit });

  view.querySelector('#toggle-list').onclick = () => {
    state.listOpen = !state.listOpen;
    drawPins();
  };
  addBtn.onclick = () => setMode(state.mode === 'add' ? 'view' : 'add');
  rfiBtn.onclick = () => setMode(state.mode === 'rfi' ? 'view' : 'rfi');
  const showRfis = (on) => {
    state.rfisVisible = on;
    rfiChip.classList.toggle('active', on);
    drawPins();
  };
  rfiChip.onclick = () => showRfis(!state.rfisVisible);
  photoBtn.onclick = () => setMode(state.mode === 'photo' ? 'view' : 'photo');
  // Enlaces y adjuntos: el botón despliega las dos opciones a la izquierda
  const linksGroup = view.querySelector('[data-vgroup="links"]');
  view.querySelector('#links-btn').onclick = () => {
    if (state.mode === 'link' || state.mode === 'attach') return setMode('view');
    const open = !linksGroup.classList.contains('open');
    closeFlyouts();
    linksGroup.classList.toggle('open', open);
    view.querySelector('#links-btn').setAttribute('aria-expanded', String(open));
  };
  // «+ Agregar» (nº 181): equipo, tablero u otra categoría (o una nueva) → se toca el punto del plano → nombre y descripción
  const equipGroup = view.querySelector('[data-vgroup="equip"]');
  const equipMenu = view.querySelector('#equip-menu');
  const startEquip = (cat) => {
    closeFlyouts();
    state.placeEquip = { cat };
    setMode('placeequip');
  };
  view.querySelector('#equip-btn').onclick = () => {
    if (state.mode === 'placeequip') return setMode('view');
    const open = !equipGroup.classList.contains('open');
    closeFlyouts();
    if (open) {
      // Equipos (con sus categorías) y, aparte, Tableros (nº 200)
      equipMenu.innerHTML = `<p class="flyout-title">Equipos</p>${equipCats().map((c) => `<button class="flyout-item" role="menuitem" data-equip-cat="${esc(c)}">${icon(/^equipo/i.test(c) ? 'fan' : 'pin')}<span>${esc(c)}</span></button>`).join('')}
        <button class="flyout-item flyout-new" role="menuitem" id="equip-new-cat">${icon('plus')}<span>Nueva categoría…</span></button>
        <p class="flyout-title flyout-title-sep">Tableros</p>
        <button class="flyout-item" role="menuitem" data-equip-cat="${esc(BOARD_CAT)}">${icon('grid')}<span>Tablero</span></button>`;
    }
    equipGroup.classList.toggle('open', open);
    view.querySelector('#equip-btn').setAttribute('aria-expanded', String(open));
  };
  equipMenu.onclick = async (e) => {
    const item = e.target.closest('[data-equip-cat], #equip-new-cat');
    if (!item) return;
    if (item.id !== 'equip-new-cat') return startEquip(item.dataset.equipCat);
    closeFlyouts();
    const c = await askNewCategory();
    if (c) startEquip(c);
  };
  view.querySelector('#link-mode').onclick = () => {
    closeFlyouts();
    setMode('link');
  };
  view.querySelector('#attach-mode').onclick = () => {
    closeFlyouts();
    setMode('attach');
  };
  // Calibrar escala y medir desde la barra principal (estilo Fieldwire)
  const scaleGroup = view.querySelector('[data-vgroup="scale"]');
  view.querySelector('#scale-rail-btn').onclick = () => {
    const open = !scaleGroup.classList.contains('open');
    closeFlyouts();
    scaleGroup.classList.toggle('open', open);
    view.querySelector('#scale-rail-btn').setAttribute('aria-expanded', String(open));
  };
  view.querySelector('#scale-calibrate').onclick = () => {
    closeFlyouts();
    openScale();
  };
  view.querySelector('#menu-calibrate').onclick = () => openScale();
  view.querySelectorAll('[data-quick-measure]').forEach((b) =>
    b.addEventListener('click', () => {
      closeFlyouts();
      if (state.mode !== 'draw') setMode('draw');
      markup.setTool(b.dataset.quickMeasure);
      syncMarkupBar();
    })
  );
  view.querySelector('#filter-links').onclick = (e) => {
    state.linksVisible = !state.linksVisible;
    e.currentTarget.classList.toggle('active', state.linksVisible);
    drawPins();
  };
  // Metrados (nº 201): recorridos de cada partida y su avance pintado (viewerruns.js)
  runsRef = bindViewerRuns({ view, ctx, sheet, stage, canvas, state, setMode, closeFlyouts, calibration, openScale });
  layOut(); // las capas de anotaciones y metrados se han creado después del primer ajuste
  // Citas a otros planos (nº 132): códigos como «A-501» escritos en el plano que abren ese plano (autolinks.js)
  const autoLayer = mountAutoLinks(view, ctx, sheet, sheetLabel);
  autoLinkAt = (p) => autoLayer.at(p, [10 / (W * state.scale), 10 / (H * state.scale)]);
  // Códigos de equipos (nº 141): tocar «UMA-01» en el plano abre la ficha del equipo
  const equipLayer = mountEquipLayer(view, ctx, sheet);
  equipAt = (p) => equipLayer.at(p, [10 / (W * state.scale), 10 / (H * state.scale)]);
  view.querySelector('#filter-photos').onclick = (e) => {
    state.photosVisible = !state.photosVisible;
    e.currentTarget.classList.toggle('active', state.photosVisible);
    drawPins();
  };
  // ---------- Deshacer / rehacer en el plano (viewerhistory.js) ----------
  const hist = createViewerHistory({
    view, ctx, sheet,
    isDrawing: () => state.mode === 'draw',
    getMarkup: () => markup,
    reloadPhotos,
    onChange: () => {
      drawPins();
      if (state.mode === 'draw') syncMarkupBar();
    },
    onMarkupRecord: () => syncMarkupBar(), // p. ej. zona cerrada desde el aviso
  });
  const recordHist = (entry) => hist.record(entry);
  const recordPhoto = (id, before, after) => hist.recordPhoto(id, before, after);
  const undoHist = () => hist.undo();
  const redoHist = () => hist.redo();
  /** Coloca un RFI en un punto de este plano (arrastrado, o ubicado desde su ficha). */
  async function moveRfi(id, p) {
    const rfi = await db.get('rfis', id);
    if (!rfi || !canManageRfi(rfi)) return;
    const put = async (pos, text) => {
      await saveRfi(Object.assign(rfi, pos), text);
      await ctx.onTaskChanged();
    };
    const from = { sheetId: rfi.sheetId, x: rfi.x, y: rfi.y };
    const clamp = (v) => Math.min(1, Math.max(0, v));
    await put({ sheetId: sheet.id, x: clamp(p.x), y: clamp(p.y) }, `Ubicado en el plano ${sheet.name}`);
    toast(`RFI ${rfi.number} ubicado`, 'ok', { action: { label: 'Deshacer', run: () => put(from, 'Ubicación deshecha') } });
  }
  async function movePhotoTo(id, p) {
    const doc = photoPins.find((x) => x.id === id);
    setMode('view');
    if (!doc) return drawPins();
    const before = structuredClone(doc);
    // Las tareas antiguas pegadas a esta foto (reconocidas por su posición) quedan vinculadas antes de moverla:
    // así la siguen a su sitio nuevo y se guarda ese sitio como su posición
    const np = [Math.min(1, Math.max(0, p.x)), Math.min(1, Math.max(0, p.y))];
    for (const t of sheetTasks().filter((t) => photoOf(t) === doc)) {
      t.photoPinId = doc.id;
      [t.x, t.y] = np;
      await db.put('tasks', t);
    }
    doc.points = [np];
    await db.put('markups', doc);
    recordPhoto(doc.id, before, doc);
    toast('Foto movida');
    drawPins();
  }

  function showAttachments(doc) {
    openAttachViewer(ctx, doc, {
      canEdit: canEdit(ctx.project.id),
      onChange: async () => {
        await reloadLinks();
        drawPins();
      },
    });
  }
  function openLinkMenu(doc) {
    linkPinMenu(doc, {
      open: () => (doc.type === 'link' ? openLinkTarget(ctx, doc) : showAttachments(doc)),
      retarget: async () => {
        if (await addLinkPin(ctx, sheet, null, doc)) {
          await reloadLinks();
          drawPins();
        }
      },
      move: () => {
        setMode('movelink');
        state.moveLinkId = doc.id;
        drawPins();
      },
      remove: async () => {
        if (await deleteLinkPin(ctx, doc)) {
          await reloadLinks();
          drawPins();
        }
      },
    });
  }

  function openEquipMenu(eq) {
    const name = eq.text || eq.key;
    const refresh = () => equipLayer.refresh();
    equipPinMenu(name, {
      view: () => openEquipByKey(ctx, eq.id, sheet, { onChange: refresh, onRemove: refresh }).catch(logError('Equipos: abrir ficha')),
      move: () => {
        state.moveEquip = { id: eq.id, name, from: { x: eq.x, y: eq.y } };
        setMode('moveequip');
        view.querySelector(`#equip-links [data-equip-pin="${CSS.escape(eq.id)}"]`)?.classList.add('pin-moving');
      },
      remove: async () => {
        const pin = await unplaceEquipPin(ctx, eq.id, sheet);
        await refresh();
        if (pin) toast(`${name} quitado de este plano`, 'ok', { action: { label: 'Deshacer', run: async () => {
          await placeEquipPin(ctx, eq.id, sheet, pin);
          await refresh();
        } } });
      },
    }, eq.kind === 'board' ? 'Tableros' : 'Equipos');
  }
  // PC: clic derecho sobre un equipo del plano abre el mismo menú
  canvas.addEventListener('contextmenu', (e) => {
    if (state.mode !== 'view' || !canEdit(ctx.project.id)) return;
    const eq = equipAt(toPlan(e.clientX, e.clientY));
    if (!eq) return;
    e.preventDefault();
    openEquipMenu(eq);
  });

  function openPhotoMenu(doc) {
    photoPinMenu(doc, {
      view: () => showPhotos(doc),
      move: () => {
        setMode('movephoto');
        state.movePhotoId = doc.id;
        drawPins();
      },
      remove: async () => {
        const before = structuredClone(doc);
        if (await deletePhotoPin(ctx, doc, { keepFiles: true })) {
          recordPhoto(doc.id, before, null);
          await reloadPhotos();
          drawPins();
        }
      },
    });
  }

  function showPhotos(doc) {
    openPhotoViewer(ctx, doc, {
      canEdit: canEdit(ctx.project.id),
      record: (before, after) => recordPhoto(doc.id, before, after),
      onChange: async () => {
        await reloadPhotos();
        drawPins();
      },
      onCreateTask: async (pin, copies) => {
        // La tarea queda vinculada al punto de fotos y se dibuja pegada a su icono (nº 123)
        const task = await newTaskForm(ctx, { sheetId: sheet.id, x: pin.points[0][0], y: pin.points[0][1], photoIds: copies, photoPinId: pin.id });
        if (!task) for (const id of copies) await deleteFile(id); // cancelada: no dejar copias sueltas
      },
    });
  }
  view.querySelector('#sheet-switch').onclick = (e) => openSheetPicker(ctx, sheet.id, e.currentTarget);
  // Nombre completo del plano abajo en el centro, con lápiz para renombrarlo (nº 127). En un documento de varias páginas
  // se renombra el documento (todas sus páginas).
  view.querySelector('#stc-rename').onclick = () => {
    if (!canEdit(ctx.project.id)) return;
    const isDoc = !!sheet.docId;
    modal({
      title: isDoc ? 'Renombrar el documento' : 'Renombrar el plano',
      body: `<label class="field"><span>${isDoc ? 'Nombre del documento (todas sus páginas)' : 'Nombre del plano'}</span>
        <input name="name" required value="${esc(isDoc ? sheet.docName : sheet.name)}" autocomplete="off" /></label>`,
      submitLabel: 'Guardar',
      onSubmit: async (v) => {
        const name = v.name.trim();
        if (!name) return;
        if (isDoc) {
          for (const p of ctx.sheets.filter((x) => x.docId === sheet.docId)) {
            p.docName = name;
            await db.put('sheets', p);
          }
          sheet.docName = name;
        } else {
          sheet.name = name;
          await db.put('sheets', sheet);
        }
        const label = sheetLabel(sheet);
        plate.set(label);
        view.querySelector('.sheet-switch-name').textContent = label;
        document.title = `${label} · ${ctx.project.name} · PlanMark`;
      },
    });
    setTimeout(() => document.querySelector('.modal input[name=name]')?.select(), 60);
  };
  view.querySelectorAll('[data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.filter;
      if (state.hidden.has(id)) state.hidden.delete(id);
      else state.hidden.add(id);
      b.classList.toggle('active', !state.hidden.has(id));
      drawPins();
    })
  );

  // Redibujado nítido desde el PDF original al hacer zoom
  pdfLayer = createPdfLayer({ sheet, stage, container: canvas, getState: () => state, baseScale: arrival.baseScale, isMoving: () => pointers.size > 0, onSharp: arrival.sharp });

  // ---------- Comparar versiones (viewercompare.js) ----------
  const compare = bindViewerCompare({
    view, sheet, versions, stage, canvas, state, markup, pdfLayer, showHint,
    leaveDraw: () => {
      if (state.mode !== 'view') setMode('view');
      markup.deselect();
    },
    onClose: () => applyVisible(),
  });
  compareRef = compare;

  // ---------- Estado inicial ----------
  drawPins(); // las tareas ya están cargadas: se ven a la vez que el plano (las fotos y enlaces llegan justo después)
  const docs = await (openingDocs || db.byProject('markups', ctx.project.id));
  await reloadPhotos(docs);
  drawPins();
  applyVisible();
  await markup.load(docs);
  // La copia que venía en el carrusel se quita cuando equipos y metrados ya están pintados: si no, desaparecían un momento (nº 265)
  Promise.all([equipLayer.ready, runsRef.ready]).then(() => arrival.ready());
  await new Promise((r) => requestAnimationFrame(r));
  if (!touched) fit();
  setMode(state.mode);
  if (calibrateFor) {
    setMode('draw');
    markup.setTool('calibrate');
    syncMarkupBar();
  }
  if (params.get('compare')) compare.open(params.get('compare'));
  // ---------- Buscar texto escrito en el plano (nº 70; módulo findtext.js) ----------
  const finder = createFindBar({ view, sheet, W, H, maxScale: MAX_SCALE, canvas, stage, centerOn, fitScale, showHint });
  if (params.get('find')) finder.start(params.get('find'));
  // Atajos de teclado para PC (nº 77; módulo viewerkeys.js)
  bindViewerKeys({ view, anchor: canvas, markup, finder, isDrawing: () => state.mode === 'draw', redo: () => redoHist(), syncMarkupBar });
  // Tutoriales del visor: primero cómo moverse por el plano; en el PC, la siguiente vez, los atajos de teclado

  // Abierto desde la ficha de un equipo ubicado a mano (nº 161): se centra en su punto y parpadea
  const equipKey = params.get('equip');
  if (equipKey) {
    await equipLayer.refresh();
    const pin = equipLayer.pinOf(equipKey);
    if (pin) {
      centerOn(pin.x, pin.y, fitScale() * 2.5);
      const el = view.querySelector(`#equip-links [data-equip-pin="${CSS.escape(pin.id)}"]`);
      el?.classList.add('flash');
      setTimeout(() => el?.classList.remove('flash'), 2400);
    }
  }
  // Abierto desde la pantalla Fotos (nº 279): se centra en el punto de esa foto
  const photoPin = params.get('photo') && photoPins.find((p) => p.id === params.get('photo'));
  if (photoPin) {
    centerOn(photoPin.points[0][0], photoPin.points[0][1], fitScale() * 2.5);
    const el = pinsEl.querySelector(`[data-photo-pin="${CSS.escape(photoPin.id)}"]`);
    el?.classList.add('flash');
    setTimeout(() => el?.classList.remove('flash'), 2400);
  }
  // Abierto desde la ficha de un RFI o desde Fotos (nº 286)
  const rfi = params.get('rfi') && rfisOfSheet(ctx, sheet).find((r) => r.id === params.get('rfi'));
  if (rfi) {
    centerOn(rfi.x, rfi.y, fitScale() * 2.5);
    pinsEl.querySelector(`[data-rfi-pin="${CSS.escape(rfi.id)}"]`)?.classList.add('pin-flash');
    openRfiCard(ctx, rfi.id);
  }
  const focusId = params.get('task');
  const focus = focusId && ctx.tasks.find((t) => t.id === focusId && t.sheetId === sheet.id && t.x != null);
  if (focus) {
    const pos = taskPos(focus);
    centerOn(pos.x, pos.y, fitScale() * 2.5);
    flash(focus.id);
    openTaskDrawer(ctx, focus.id);
  }
}
