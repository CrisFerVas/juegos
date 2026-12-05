// Metrados de instalaciones según el avance (nº 201).
// - Partidas (almacén `quantities`): { id, projectId, name, color, unit: 'm', createdAt, author }.
// - Recorridos en el plano (almacén `markups`, `type: 'run'`): { itemId, sheetId, points: [[x, y]…] (0-1), done: [{ a, b, at, by }] }.
//   `done` son los tramos ejecutados («pintados» con el dedo sobre el recorrido), como fracciones 0-1 de su longitud, sin
//   solaparse; cada uno con la fecha y quién lo marcó, para el avance semanal y mensual. Los metros salen de la escala del
//   plano (`sheet.calibration`), así que se recalculan solos si se corrige la calibración.

import { db, uid } from '../core/db.js';
import { userName, modal, esc, toast } from '../core/ui.js';

export const RUN_COLORS = ['#2563eb', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626', '#0d9488', '#4f46e5', '#65a30d'];
export const DONE_COLOR = '#22c55e';
const NS = 'http://www.w3.org/2000/svg';
const EPS = 1e-4;

// ---------- Datos ----------
export async function runItems(projectId) {
  return (await db.byProject('quantities', projectId)).filter((d) => !d.trashedAt).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}
export const cleanItemName = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60);
export async function saveRunItem(projectId, patch, existing = null) {
  const now = Date.now();
  const doc = existing ? { ...existing } : { id: uid(), projectId, unit: 'm', createdAt: now, author: userName() };
  Object.assign(doc, patch, { updatedAt: now });
  await db.put('quantities', doc);
  return doc;
}
/** Elimina una partida y todos sus recorridos. */
export async function deleteRunItem(projectId, item) {
  for (const r of await runDocs(projectId)) if (r.itemId === item.id) await db.del('markups', r.id);
  await db.del('quantities', item.id);
}
export async function runDocs(projectId) {
  return (await db.byProject('markups', projectId)).filter((m) => m.type === 'run' && !m.trashedAt && m.points?.length > 1);
}
/** Color libre para una partida nueva. */
export const nextRunColor = (items) => RUN_COLORS.find((c) => !items.some((i) => i.color === c)) || RUN_COLORS[items.length % RUN_COLORS.length];

/**
 * Ventana para crear o cambiar una partida (nombre y color). Devuelve la partida guardada o null.
 * El nombre no puede repetir el de otra partida del proyecto.
 */
export function partidaDialog(ctx, existing = null) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    runItems(ctx.project.id).then((items) => {
      const color = existing?.color || nextRunColor(items);
      modal({
        title: existing ? 'Partida' : 'Nueva partida',
        submitLabel: existing ? 'Guardar' : 'Crear',
        body: `
          <label class="field"><span>Nombre de la partida *</span>
            <input name="name" required maxlength="60" value="${esc(existing?.name || '')}" placeholder="Ej.: Ducto de impulsión, Tubería agua helada 2&quot;" autocomplete="off"></label>
          <fieldset class="field run-colors"><span>Color en el plano</span>
            <div class="run-color-row">${RUN_COLORS.map((c) => `<label class="run-color" style="--rc:${c}"><input type="radio" name="color" value="${c}"${c === color ? ' checked' : ''} aria-label="Color ${c}"><span></span></label>`).join('')}</div>
          </fieldset>
          <p class="muted small">Se mide en metros lineales con la escala de cada plano.</p>`,
        onSubmit: async (v, form) => {
          const name = cleanItemName(v.name);
          if (!name) return false;
          if (items.some((i) => i.id !== existing?.id && i.name.toLowerCase() === name.toLowerCase())) {
            form.querySelector('[name=name]').classList.add('invalid');
            toast('Ya hay una partida con ese nombre', 'error');
            return false;
          }
          finish(await saveRunItem(ctx.project.id, { name, color: v.color || color }, existing));
        },
        onClose: () => finish(null),
      });
    });
  });
}

// ---------- Geometría ----------
/** Metros por píxel del plano según su calibración (o null si no tiene escala). */
export const metersPerPx = (sheet) => (sheet?.calibration?.metersPerWidth && sheet.width ? sheet.calibration.metersPerWidth / sheet.width : null);
const toPx = (points, W, H) => points.map(([x, y]) => [x * W, y * H]);
/** Longitudes acumuladas (px) en cada vértice. */
function cumul(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return c;
}
export const lengthPx = (points, W, H) => cumul(toPx(points, W, H)).at(-1) || 0;
/** Longitud del recorrido en metros (null sin escala). */
export function runMeters(run, sheet) {
  const k = metersPerPx(sheet);
  return k ? lengthPx(run.points, sheet.width, sheet.height) * k : null;
}
export const doneFraction = (run) => Math.min(1, (run.done || []).reduce((s, d) => s + Math.max(0, d.b - d.a), 0));

/** Punto del recorrido más cercano a `p` (0-1): `s` = fracción de la longitud (0-1), `d` = distancia en px del plano, `seg`. */
export function projectOn(points, W, H, p) {
  const pts = toPx(points, W, H);
  const c = cumul(pts);
  const L = c.at(-1) || 1;
  const [px, py] = [p.x * W, p.y * H];
  let best = { s: 0, d: Infinity, seg: 0 };
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best.d) best = { s: (c[i - 1] + t * Math.sqrt(l2)) / L, d, seg: i - 1 };
  }
  return best;
}
/** Fracciones [a, b] del tramo `seg` (entre dos vértices). */
export function segmentSpan(points, W, H, seg) {
  const c = cumul(toPx(points, W, H));
  const L = c.at(-1) || 1;
  return [c[seg] / L, c[seg + 1] / L];
}
/** Trozo del recorrido entre las fracciones a y b, como lista de puntos en px del plano. */
function slicePx(points, W, H, a, b) {
  const pts = toPx(points, W, H);
  const c = cumul(pts);
  const L = c.at(-1) || 1;
  const at = (s) => {
    const len = s * L;
    let i = 1;
    while (i < pts.length - 1 && c[i] < len) i++;
    const seg = c[i] - c[i - 1] || 1;
    const t = Math.max(0, Math.min(1, (len - c[i - 1]) / seg));
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  };
  const out = [at(a)];
  for (let i = 1; i < pts.length - 1; i++) if (c[i] / L > a && c[i] / L < b) out.push(pts[i]);
  out.push(at(b));
  return out;
}

/** Añade el tramo ejecutado [a, b] (solo la parte que aún no estaba pintada) con su fecha y autor. */
export function addDone(done = [], a, b, at = Date.now(), by = userName()) {
  [a, b] = [Math.max(0, Math.min(a, b)), Math.min(1, Math.max(a, b))];
  let pieces = [[a, b]];
  for (const d of done) {
    pieces = pieces.flatMap(([x, y]) => (d.b <= x || d.a >= y ? [[x, y]] : [[x, Math.max(x, d.a)], [Math.min(y, d.b), y]]));
  }
  const add = pieces.filter(([x, y]) => y - x > EPS).map(([x, y]) => ({ a: round(x), b: round(y), at, by }));
  return [...done, ...add];
}
/** Quita lo ejecutado dentro de [a, b] (cada trozo que queda conserva su fecha). */
export function removeDone(done = [], a, b) {
  [a, b] = [Math.min(a, b), Math.max(a, b)];
  return done.flatMap((d) => {
    if (d.b <= a || d.a >= b) return [d];
    return [{ ...d, b: Math.max(d.a, a) }, { ...d, a: Math.min(d.b, b) }].filter((x) => x.b - x.a > EPS);
  });
}
const round = (v) => Math.round(v * 1e6) / 1e6;

// ---------- Capa del visor ----------
/**
 * Recorridos del plano en una capa SVG propia (debajo de los pines). El trazo tiene siempre el mismo grosor en pantalla
 * (`--px` del visor = 1 px de pantalla en px del plano). Devuelve las funciones para trazar un recorrido nuevo y pintar o
 * quitar el avance.
 */
export function mountRunLayer({ ctx, sheet, stage }) {
  const W = sheet.width, H = sheet.height;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'runs');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.innerHTML = '<g class="runs-saved"></g><g class="runs-draft"></g>';
  stage.insertBefore(svg, stage.querySelector('.pins'));
  const [savedG, draftG] = svg.children;
  let runs = [];
  let items = [];
  let visible = true;
  const itemOf = (id) => items.find((i) => i.id === id);
  const line = (pts, cls, extra = '') => `<polyline class="${cls}" points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"${extra}/>`;

  function render() {
    savedG.innerHTML = runs.map((r) => {
      const color = itemOf(r.itemId)?.color || '#64748b';
      const done = (r.done || []).map((d) => line(slicePx(r.points, W, H, d.a, d.b), 'run-done')).join('');
      const [sx, sy] = [r.points[0][0] * W, r.points[0][1] * H];
      const [ex, ey] = [r.points.at(-1)[0] * W, r.points.at(-1)[1] * H];
      return `<g class="run" data-run="${r.id}" style="--rc:${color}">${line(toPx(r.points, W, H), 'run-plan')}${done}<circle class="run-end" cx="${sx}" cy="${sy}"/><circle class="run-end" cx="${ex}" cy="${ey}"/></g>`;
    }).join('');
  }
  async function load() {
    [items, runs] = await Promise.all([runItems(ctx.project.id), runDocs(ctx.project.id)]);
    runs = runs.filter((r) => r.sheetId === sheet.id).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    render();
    return runs;
  }
  /** Recorrido más cercano a `p` a menos de `tolPx` px de pantalla. */
  function hit(p, tolPx, scale) {
    if (!visible) return null;
    let best = null;
    for (const r of runs) {
      const pr = projectOn(r.points, W, H, p);
      if (pr.d * scale <= tolPx && (!best || pr.d < best.pr.d)) best = { run: r, pr };
    }
    return best;
  }

  // ---- Trazar un recorrido nuevo: cada arrastre (o toque) añade un tramo desde el último punto ----
  let draft = null; // { item, points }
  const drawDraft = () => {
    if (!draft?.points.length) return void (draftG.innerHTML = '');
    const pts = toPx(draft.points, W, H);
    draftG.innerHTML = `<g class="run run-drafting" style="--rc:${draft.item.color}">${pts.length > 1 ? line(pts, 'run-plan') : ''}${pts.map(([x, y], i) => `<circle class="run-vertex${i === 0 ? ' first' : ''}" cx="${x}" cy="${y}"/>`).join('')}</g>`;
  };
  const clamp = (p) => [Math.min(1, Math.max(0, p.x)), Math.min(1, Math.max(0, p.y))];

  // ---- Pintar (o quitar) avance sobre un recorrido ----
  let paint = null; // { run, s0, min, max, seg, moved, remove }
  const drawPaint = () => {
    if (!paint) return void (draftG.innerHTML = '');
    const { run, min, max, remove } = paint;
    draftG.innerHTML = max - min > EPS ? `<g class="run" style="--rc:${itemOf(run.itemId)?.color || '#64748b'}">${line(slicePx(run.points, W, H, min, max), remove ? 'run-unpaint' : 'run-done run-painting')}</g>` : '';
  };
  async function saveRun(run, patch) {
    Object.assign(run, patch, { updatedAt: Date.now(), editedBy: userName() });
    await db.put('markups', run);
    render();
  }

  load().catch(() => {});
  return {
    load,
    hit,
    runs: () => runs,
    items: () => items,
    itemOf,
    setVisible(v) {
      visible = v;
      svg.style.display = v ? '' : 'none';
    },
    // Trazado
    startDraft(item) {
      // Una partida recién creada aún no está en la lista de la capa: sin esto su recorrido saldría gris
      items = items.filter((i) => i.id !== item.id).concat(item);
      draft = { item, points: [] };
      drawDraft();
    },
    draftItem: () => draft?.item || null,
    draftDown(p) {
      if (!draft) return false;
      const q = clamp(p);
      if (!draft.points.length) draft.points.push(q, [...q]);
      else draft.points.push(q);
      drawDraft();
      return true;
    },
    draftMove(p) {
      if (!draft?.points.length) return;
      draft.points[draft.points.length - 1] = clamp(p);
      drawDraft();
    },
    /** Al soltar: un tramo de menos de 4 px de pantalla no cuenta (el primer toque deja solo el punto de inicio). */
    draftUp(scale) {
      const pts = draft?.points;
      if (!pts || pts.length < 2) return;
      const [x0, y0] = pts.at(-2), [x1, y1] = pts.at(-1);
      if (Math.hypot((x1 - x0) * W, (y1 - y0) * H) * scale < 4) pts.pop();
      drawDraft();
    },
    /** Segundo dedo (zoom) o gesto cancelado: se quita el tramo en curso. */
    draftCancelSegment() {
      if (draft?.points.length > 1) draft.points.pop();
      else if (draft) draft.points = [];
      drawDraft();
    },
    draftPop() {
      if (!draft?.points.length) return false;
      draft.points.pop();
      if (draft.points.length === 1) draft.points = [];
      drawDraft();
      return true;
    },
    draftPoints: () => draft?.points.length || 0,
    draftLengthPx: () => (draft?.points.length > 1 ? lengthPx(draft.points, W, H) : 0),
    async draftFinish() {
      const d = draft;
      draft = d ? { item: d.item, points: [] } : null; // se sigue con la misma partida
      drawDraft();
      if (!d || d.points.length < 2) return null;
      const now = Date.now();
      const doc = { id: uid(), projectId: ctx.project.id, sheetId: sheet.id, type: 'run', itemId: d.item.id, points: d.points.map(([x, y]) => [round(x), round(y)]), done: [], createdAt: now, updatedAt: now, author: userName() };
      await db.put('markups', doc);
      runs.push(doc);
      render();
      return doc;
    },
    endDraft() {
      draft = null;
      drawDraft();
    },
    // Avance
    paintDown(p, scale, remove = false) {
      const h = hit(p, 30, scale);
      if (!h) return false;
      paint = { run: h.run, s0: h.pr.s, min: h.pr.s, max: h.pr.s, seg: h.pr.seg, remove, start: [p.x, p.y], moved: false };
      return true;
    },
    paintMove(p, scale) {
      if (!paint) return;
      if (!paint.moved && Math.hypot((p.x - paint.start[0]) * W, (p.y - paint.start[1]) * H) * scale > 6) paint.moved = true;
      const { s } = projectOn(paint.run.points, W, H, p);
      paint.min = Math.min(paint.min, s);
      paint.max = Math.max(paint.max, s);
      drawPaint();
    },
    paintCancel() {
      paint = null;
      drawPaint();
    },
    /** Al soltar: arrastre = el trozo recorrido; toque = el tramo entero (entre dos vértices) bajo el dedo. Devuelve el cambio para deshacerlo. */
    async paintUp() {
      const pt = paint;
      paint = null;
      drawPaint();
      if (!pt) return null;
      let [a, b] = pt.moved ? [pt.min, pt.max] : segmentSpan(pt.run.points, W, H, pt.seg);
      if (b - a <= EPS) return null;
      const before = structuredClone(pt.run.done || []);
      const done = pt.remove ? removeDone(before, a, b) : addDone(before, a, b);
      if (JSON.stringify(done) === JSON.stringify(before)) return null;
      await saveRun(pt.run, { done });
      return { run: pt.run, before, after: done };
    },
    async restore(change) {
      await saveRun(change.run, { done: change.before });
    },
    saveRun,
    async remove(run) {
      await db.del('markups', run.id);
      runs = runs.filter((r) => r.id !== run.id);
      render();
    },
    async put(run) {
      await db.put('markups', run);
      runs = runs.filter((r) => r.id !== run.id).concat(run);
      render();
    },
  };
}
