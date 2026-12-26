// Metrados en el visor de planos (nº 201): trazar recorridos de una partida y pintar (o quitar) su avance con el dedo o el
// ratón. Modos del visor: `run` (trazar), `runpaint` (pintar avance) y `rununpaint` (quitar avance). La capa y los datos
// están en runs.js; aquí van la barra inferior, el menú de la barra lateral, los gestos y el menú de un recorrido.

import { esc, modal, toast, listenWhile } from '../core/ui.js';
import { canEdit } from '../core/sync.js';
import { icon } from '../core/icons.js';
import { logError } from '../core/errors.js';
import { openTutorial, tutorialSeen } from '../core/tutorials.js';
import { mountRunLayer, doneFraction, runItems, partidaDialog, lengthPx, addDone } from './runs.js';

export const RUN_MODES = ['run', 'runpaint', 'rununpaint'];
const fmtM = (m) => `${m.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;

/** ¿Se ven los metrados en los planos en este dispositivo? */
const runsOn = () => {
  try {
    return localStorage.getItem('obraplan.runLinks') !== '0';
  } catch {
    return true; // sin almacenamiento
  }
};
/** Recorridos de un plano vecino, para que asome con ellos al deslizar (nº 265). */
export async function runsOverlay(ctx, sheet, stage) {
  const layer = mountRunLayer({ ctx, sheet, stage });
  layer.setVisible(runsOn());
  await layer.load();
}

export function bindViewerRuns({ view, ctx, sheet, stage, canvas, state, setMode, closeFlyouts, calibration, openScale }) {
  const layer = mountRunLayer({ ctx, sheet, stage });
  const W = sheet.width, H = sheet.height;
  const bar = view.querySelector('#run-bar');
  const group = view.querySelector('[data-vgroup="runs"]');
  const btn = view.querySelector('#run-btn');
  const menu = view.querySelector('#run-menu');
  const chip = view.querySelector('#filter-runs');
  const editable = canEdit(ctx.project.id);
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---- Capa visible u oculta (👁 › Metrados), recordado en este dispositivo ----
  let shown = runsOn();
  const syncChip = () => {
    const n = layer.runs().length;
    chip.classList.toggle('hidden', !n);
    chip.classList.toggle('active', shown);
    chip.setAttribute('aria-pressed', String(shown));
    chip.textContent = `Metrados (${n})`;
    layer.setVisible(shown || RUN_MODES.includes(state.mode));
  };
  chip.onclick = () => {
    shown = !shown;
    try { localStorage.setItem('obraplan.runLinks', shown ? '1' : '0'); } catch { /* sin almacenamiento */ }
    for (const svg of view.querySelectorAll('.stage-ghost > .runs')) svg.style.display = shown ? '' : 'none'; // los vecinos ya preparados
    syncChip();
  };
  const ready = layer.load().then(syncChip).catch(logError('Metrados: cargar'));

  // ---- Barra inferior del modo ----
  const undo = []; // { kind: 'run', run } | { kind: 'paint', change }
  const k = () => (calibration()?.metersPerWidth || 0) / W || null; // metros por píxel (null sin escala)
  const runMeters = (run) => (k() ? lengthPx(run.points, W, H) * k() : null);
  const syncBar = () => {
    const mode = state.mode;
    bar.classList.toggle('hidden', !RUN_MODES.includes(mode));
    if (!RUN_MODES.includes(mode)) return;
    const item = layer.draftItem();
    const sw = view.querySelector('#run-swatch');
    sw.style.background = mode === 'run' ? item?.color || '#64748b' : mode === 'runpaint' ? '#22c55e' : '#ef4444';
    const title = view.querySelector('#run-title');
    const info = view.querySelector('#run-info');
    const finish = view.querySelector('#run-finish');
    const scale = k();
    if (mode === 'run') {
      title.textContent = item?.name || 'Recorrido';
      const n = layer.draftPoints();
      const len = layer.draftLengthPx();
      if (!n) info.textContent = 'Toca el inicio y arrastra por el recorrido';
      else info.textContent = `${n - 1} tramo${n === 2 ? '' : 's'}${scale && len ? ` · ${fmtM(len * scale)}` : ''}`;
      finish.textContent = 'Guardar';
      finish.disabled = n < 2;
    } else {
      title.textContent = mode === 'runpaint' ? 'Pintar avance' : 'Quitar avance';
      info.textContent = mode === 'runpaint' ? 'Pasa el dedo por lo ejecutado · toca un tramo para marcarlo entero' : 'Pasa el dedo por lo que no está ejecutado';
      finish.textContent = 'Listo';
      finish.disabled = false;
    }
    view.querySelector('#run-scale').classList.toggle('hidden', !!scale);
    view.querySelector('#run-undo').disabled = !(mode === 'run' && layer.draftPoints()) && !undo.some((u) => (mode === 'run' ? u.kind === 'run' : u.kind === 'paint'));
  };

  async function saveDraft() {
    const run = await layer.draftFinish();
    if (!run) return null;
    undo.push({ kind: 'run', run });
    const m = runMeters(run);
    toast(m != null ? `Recorrido guardado · ${fmtM(m)}` : 'Recorrido guardado (sin escala: los metros saldrán al ponerle escala al plano)', 'ok', { important: true, key: 'run-saved' });
    syncChip();
    return run;
  }
  async function doUndo() {
    if (state.mode === 'run' && layer.draftPop()) return syncBar();
    const kinds = state.mode === 'run' ? 'run' : 'paint';
    const i = undo.map((u) => u.kind).lastIndexOf(kinds);
    if (i < 0) return;
    const [u] = undo.splice(i, 1);
    if (u.kind === 'run') await layer.remove(u.run);
    else await layer.restore(u.change);
    syncChip();
    syncBar();
  }
  view.querySelector('#run-undo').onclick = () => doUndo().catch(logError('Metrados: deshacer'));
  view.querySelector('#run-finish').onclick = async () => {
    if (state.mode === 'run') {
      await saveDraft().catch(logError('Metrados: guardar recorrido'));
      return syncBar();
    }
    setMode('view');
  };
  view.querySelector('#run-scale').onclick = () => {
    setMode('view'); // guarda el recorrido a medias
    openScale();
  };
  view.querySelector('#run-close').onclick = () => setMode('view');

  // ---- Menú de la barra lateral: partidas para trazar y pintar/quitar avance ----
  const startRun = (item) => {
    closeFlyouts();
    layer.startDraft(item);
    setMode('run');
  };
  btn.onclick = async () => {
    if (RUN_MODES.includes(state.mode)) return setMode('view');
    const open = !group.classList.contains('open');
    closeFlyouts();
    if (open) {
      const items = await runItems(ctx.project.id);
      const has = layer.runs().length > 0;
      menu.innerHTML = `<p class="flyout-title">Trazar recorrido <span class="beta-tag">Beta</span></p>
        ${items.map((i) => `<button class="flyout-item" role="menuitem" data-run-item="${i.id}"><span class="run-dot" style="--rc:${i.color}"></span><span>${esc(i.name)}</span></button>`).join('')}
        <button class="flyout-item flyout-new" role="menuitem" data-run-act="new">${icon('plus')}<span>Nueva partida…</span></button>
        ${has ? `<p class="flyout-title flyout-title-sep">Avance</p>
        <button class="flyout-item" role="menuitem" data-run-act="paint"><span class="run-dot" style="--rc:#22c55e"></span><span>Pintar avance</span></button>
        <button class="flyout-item" role="menuitem" data-run-act="unpaint"><span class="run-dot run-dot-off" style="--rc:#ef4444"></span><span>Quitar avance</span></button>` : ''}
        <a class="flyout-item" role="menuitem" href="#/p/${ctx.project.id}/metrados">${icon('tape')}<span>Ver metrados</span></a>`;
    }
    group.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    // La primera vez se avisa de que está en pruebas, con el vídeo de cómo se usa
    if (open && !tutorialSeen('metrar')) openTutorial('metrar');
  };
  menu.onclick = async (e) => {
    const el = e.target.closest('[data-run-item], [data-run-act]');
    if (!el) return;
    if (el.dataset.runItem) {
      const item = (await runItems(ctx.project.id)).find((i) => i.id === el.dataset.runItem);
      if (item) startRun(item);
      return;
    }
    const act = el.dataset.runAct;
    closeFlyouts();
    if (act === 'new') {
      const item = await partidaDialog(ctx);
      if (item) startRun(item);
    } else setMode(act === 'paint' ? 'runpaint' : 'rununpaint');
  };

  // ---- Gestos (los llama el visor) ----
  let active = false;
  const gestures = {
    /** Primer dedo en un modo de metrado: true si empieza un trazo o un pintado (si no, el plano se mueve). */
    down(p) {
      if (state.mode === 'run') {
        if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return false;
        active = layer.draftDown(p);
      } else if (state.mode === 'runpaint' || state.mode === 'rununpaint') {
        active = layer.paintDown(p, state.scale, state.mode === 'rununpaint');
      } else active = false;
      if (active) syncBar();
      return active;
    },
    move(p) {
      if (!active) return;
      if (state.mode === 'run') layer.draftMove(p);
      else layer.paintMove(p, state.scale);
      if (state.mode === 'run') syncBar();
    },
    /** Segundo dedo (zoom) o gesto cancelado. */
    cancel() {
      if (!active) return;
      active = false;
      if (state.mode === 'run') layer.draftCancelSegment();
      else layer.paintCancel();
      syncBar();
    },
    async up() {
      if (!active) return;
      active = false;
      if (state.mode === 'run') {
        layer.draftUp(state.scale);
      } else {
        const change = await layer.paintUp();
        if (change) undo.push({ kind: 'paint', change });
      }
      syncBar();
    },
  };

  // ---- Cambio de modo (lo llama setMode del visor) ----
  let lastMode = 'view';
  async function onMode(mode) {
    const was = lastMode;
    lastMode = mode;
    // Al salir del trazado con tramos sin guardar, se guardan (no se pierde lo dibujado)
    if (was === 'run' && mode !== 'run' && layer.draftPoints() > 1) await saveDraft().catch(logError('Metrados: guardar recorrido'));
    if (mode !== 'run') layer.endDraft();
    btn.classList.toggle('btn-active', RUN_MODES.includes(mode));
    canvas.classList.toggle('mode-run', mode === 'run');
    canvas.classList.toggle('mode-runpaint', mode === 'runpaint' || mode === 'rununpaint');
    syncChip();
    syncBar();
  }

  // ---- Tocar un recorrido en modo normal: su menú ----
  function at(p) {
    return layer.hit(p, 14, state.scale);
  }
  function openRun(run) {
    const item = layer.itemOf(run.itemId);
    const m = runMeters(run);
    const f = doneFraction(run);
    const pct = Math.round(f * 100);
    const len = m != null ? fmtM(m) : `${Math.round(lengthPx(run.points, W, H))} px (plano sin escala)`;
    const last = (run.done || []).reduce((a, d) => (d.at > (a?.at || 0) ? d : a), null);
    const { el, close } = modal({
      title: item?.name || 'Recorrido',
      sheet: true,
      body: `
        <div class="run-sum" style="--rc:${item?.color || '#64748b'}">
          <div class="run-sum-row"><span>Recorrido</span><b>${len}</b></div>
          <div class="run-sum-row"><span>Ejecutado</span><b>${m != null ? fmtM(m * f) : ''} (${pct} %)</b></div>
          <div class="run-sum-bar"><span style="width:${pct}%"></span></div>
          ${last ? `<p class="muted run-sum-last">Último avance: ${esc(last.by || '')} · ${new Date(last.at).toLocaleDateString('es')}</p>` : ''}
        </div>
        ${editable ? `<div class="photo-source">
          <button type="button" class="source-btn" data-act="paint">${icon('pencil')}<span><strong>Pintar avance</strong><small>Pasa el dedo por lo ejecutado</small></span></button>
          ${f > 0 ? `<button type="button" class="source-btn" data-act="unpaint">${icon('undo')}<span><strong>Quitar avance</strong><small>Por si se marcó de más</small></span></button>` : ''}
          <button type="button" class="source-btn" data-act="done">${icon('check')}<span><strong>Marcar todo como ejecutado</strong><small>El recorrido entero</small></span></button>
          <label class="field run-cat"><span>Partida</span><select name="item" data-act-item>${layer.items().map((i) => `<option value="${i.id}"${i.id === run.itemId ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>
          <button type="button" class="source-btn source-danger" data-act="del">${icon('trash')}<span><strong>Eliminar recorrido</strong><small>Con su avance</small></span></button>
        </div>` : ''}`,
    });
    el.querySelector('[data-act-item]')?.addEventListener('change', async (e) => {
      await layer.saveRun(run, { itemId: e.target.value });
      toast('Partida cambiada', 'ok', { important: true });
    });
    el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.act;
      close();
      if (act === 'paint') setMode('runpaint');
      else if (act === 'unpaint') setMode('rununpaint');
      else if (act === 'done') {
        const before = structuredClone(run.done || []);
        await layer.saveRun(run, { done: addDone(before, 0, 1) });
        toast('Recorrido ejecutado al 100 %', 'ok', { important: true, action: { label: 'Deshacer', run: () => layer.saveRun(run, { done: before }) } });
      } else if (act === 'del') {
        const copy = structuredClone(run);
        await layer.remove(run);
        syncChip();
        toast('Recorrido eliminado', 'ok', { action: { label: 'Deshacer', run: async () => {
          await layer.put(copy);
          syncChip();
        } } });
      }
    }));
  }

  // ---- Teclado en PC: Intro guarda, Retroceso deshace, Esc sale ----
  listenWhile(canvas, document, 'keydown', (e) => {
    if (!RUN_MODES.includes(state.mode) || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('#modal-root > *')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      setMode('view');
    } else if (e.key === 'Enter' && state.mode === 'run') {
      e.preventDefault();
      saveDraft().then(syncBar).catch(logError('Metrados: guardar recorrido'));
    } else if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      doUndo().catch(logError('Metrados: deshacer'));
    }
  });

  return { gestures, onMode, at, openRun, refresh: syncBar, ready };
}
