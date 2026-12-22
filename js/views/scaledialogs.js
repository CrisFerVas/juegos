// Escala de los planos (nº 233): la general del proyecto (Ajustes) y la propia de un plano. Ventanas compartidas por el visor,
// la lista de planos y Ajustes. Las reglas (cuál manda) están en plans/planscale.js.

import { db } from '../core/db.js';
import { esc, modal, toast, userName, confirmDialog } from '../core/ui.js';
import { isAdmin } from '../core/sync.js';
import { pdfPageWidthMm } from '../plans/hires.js';
import { calibrationOf, detectScale, generalFits, hasOwnScale, snapScale } from '../plans/planscale.js';
import { normPath, prettyPath } from '../plans/folders.js';
import { sheetLabel } from './sheetpicker.js';

const nf = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
const num = (x) => Number(String(x || '').replace(/\s/g, '').replace(',', '.'));
const plans = (n) => `${n} plano${n === 1 ? '' : 's'}`;
export const scaleText = (c) => (c.method === 'scale' ? `1:${nf.format(c.scale)}` : 'calibrada');
const generalText = (g) => (g.n ? `1:${nf.format(g.n)}` : 'medida sobre una imagen');

/** Guarda (o quita, con null) la escala propia de un plano. */
export async function saveSheetScale(ctx, sheet, calibration) {
  const fresh = (await db.get('sheets', sheet.id)) || sheet;
  if (calibration) fresh.calibration = calibration;
  else {
    delete fresh.calibration;
    // Quitada a mano sin otra que la sustituya: no volver a aplicar sola la leída del plano al abrirlo
    if (!generalFits(fresh, ctx.project.planScale)) fresh.noAutoScale = true;
  }
  await db.put('sheets', fresh);
  await ctx.reload();
}

async function saveGeneral(ctx, planScale) {
  const p = (await db.get('projects', ctx.project.id)) || ctx.project;
  if (planScale) p.planScale = { ...planScale, by: userName(), at: Date.now() };
  else delete p.planScale;
  p.updatedAt = Date.now();
  await db.put('projects', p);
  await ctx.reload();
}

const usingGeneral = (ctx) => ctx.sheets.filter((s) => !hasOwnScale(s) && generalFits(s, ctx.project.planScale));

/** Ventana «¿Cuánto mide?» tras trazar una línea sobre una cota o entre dos columnas. `general`: viene de Ajustes. */
export async function measuredScaleDialog(ctx, sheet, points, { general = false, onSaved }) {
  const { width: W, height: H } = sheet;
  const px = Math.hypot((points[1][0] - points[0][0]) * W, (points[1][1] - points[0][1]) * H);
  const paperMm = await pdfPageWidthMm(sheet);
  const written = (await detectScale(sheet).catch(() => null))?.auto?.n || null;
  const admin = isAdmin(ctx.project.id);
  const metersPerWidth = (f) => (num(f.len) * Number(f.unit) * W) / px;
  const { el } = modal({
    title: general ? 'Escala general de los planos' : 'Escala del plano',
    body: `<p class="muted small">¿Cuánto mide en la realidad la línea que has trazado?</p>
      <div class="row2">
        <label class="field"><span>Medida real *</span><input id="cal-len" name="len" inputmode="decimal" required placeholder="Ej. 8,50" /></label>
        <label class="field"><span>Unidad</span><select id="cal-unit" name="unit"><option value="1">m</option><option value="0.01">cm</option><option value="0.001">mm</option></select></label>
      </div>
      <p class="small" id="cal-preview" aria-live="polite"></p>
      ${admin ? `<label class="check-label"><input type="checkbox" name="all" ${general ? 'checked' : ''} /> Usar para todos los planos del proyecto</label>` : ''}`,
    submitLabel: 'Guardar escala',
    onSubmit: async (v) => {
      const mpw = metersPerWidth(v);
      if (!(mpw > 0)) return toast('Escribe una medida válida', 'error'), false;
      const reference = `${v.len} ${({ 1: 'm', 0.01: 'cm', 0.001: 'mm' })[v.unit]}`;
      if (admin && v.all) {
        const scale = paperMm ? { n: snapScale((mpw * 1000) / paperMm, written), ...(written ? { written } : {}) } : { mPerPx: mpw / W, w: W, h: H };
        // El plano medido pasa a usar la general, aunque tuviera una propia
        if (hasOwnScale(sheet)) {
          const fresh = await db.get('sheets', sheet.id);
          delete fresh.calibration;
          await db.put('sheets', fresh);
        }
        await saveGeneral(ctx, { ...scale, sheetId: sheet.id, sheetName: sheetLabel(sheet), reference });
        toast(`${ctx.project.planScale.n ? `1:${nf.format(ctx.project.planScale.n)} en` : 'Se aplica a'} ${plans(usingGeneral(ctx).length)}. Compruébala midiendo otra distancia que conozcas.`, 'ok',
          { title: 'Escala general guardada', important: true });
      } else {
        await saveSheetScale(ctx, sheet, { method: 'line', metersPerWidth: mpw, reference, by: userName(), at: Date.now() });
        toast('Escala calibrada');
      }
      onSaved?.();
    },
  });
  // La escala que resulta, mientras se escribe: un error de coma o de unidad se ve antes de guardar
  const form = el.querySelector('form');
  form.addEventListener('input', () => {
    const mpw = metersPerWidth({ len: form.len.value, unit: form.unit.value });
    const n = mpw > 0 && paperMm ? snapScale((mpw * 1000) / paperMm, written) : null;
    el.querySelector('#cal-preview').innerHTML = !n ? '' : `Escala: <strong>1:${nf.format(n)}</strong>${written && Math.abs(n / written - 1) > 0.02
      ? ` · el plano dice 1:${nf.format(written)}. Si el PDF no está a su tamaño original es normal; si no, revisa la medida.` : ''}`;
  });
}

/** Ventana «Escala del plano»: escribirla, elegir la del cajetín, medirla o volver a la general. `pages`: las de un documento. */
export async function sheetScaleDialog(ctx, sheet, { pages = [sheet], onSaved, onMeasure }) {
  const paperMm = await pdfPageWidthMm(sheet);
  const c = calibrationOf(sheet, ctx.project, paperMm);
  const own = hasOwnScale(sheet);
  const fits = generalFits(sheet, ctx.project.planScale);
  const g = ctx.project.planScale;
  const found = paperMm ? await detectScale(sheet).catch(() => ({ candidates: [], none: false })) : { candidates: [], none: false };
  const status = c?.general ? `Usa la <strong>escala general del proyecto</strong>${g.n ? ` (${generalText(g)})` : ''}. Si este plano tiene otra, cámbiala aquí: solo le afecta a él.`
    : c?.auto ? (c.source === 'cajetín' ? 'Leída del cajetín del plano.' : `Leída del plano: «${esc(c.source)}».`)
    : own && fits ? `Este plano tiene su propia escala${c.method === 'scale' ? ` (${scaleText(c)})` : ''}; la general del proyecto es ${generalText(g)}.` : '';
  const { el, close } = modal({
    title: 'Escala del plano',
    body: `${status ? `<p class="muted small" id="cal-status">${status}</p>` : ''}
      ${paperMm ? `
      <label class="field"><span>Escala del plano (1:N)</span>
        <input id="cal-scale" name="scale" inputmode="decimal" placeholder="Ej. 100" value="${c?.method === 'scale' ? c.scale : ''}" /></label>
      ${found.candidates.length ? `<div class="cal-found"><span class="muted small">Escrita en el plano:</span>
        ${found.candidates.map((f) => `<button type="button" class="cal-pick${c?.method === 'scale' && c.scale === f.n ? ' active' : ''}" data-scale="${f.n}" title="${esc(f.text)}">1:${nf.format(f.n)}${f.block ? ' <small>cajetín</small>' : ''}</button>`).join('')}</div>`
        : found.none ? '<p class="muted small">El cajetín dice que el plano no está a escala (S/E): calibra con una cota.</p>' : ''}
      <p class="muted small">Tamaño del papel: ${nf.format(paperMm)} mm de ancho. Usa la escala de impresión que indica el cajetín del plano.</p>`
      : '<p class="muted small">Traza una línea sobre una distancia que conozcas (entre columnas o ejes) y escribe cuánto mide en la realidad.</p>'}
      <div class="actions-row">
        ${onMeasure ? '<button type="button" class="btn btn-sm" id="cal-measure">Medir en el plano</button>' : ''}
        ${own || c?.auto ? `<button type="button" class="btn btn-sm" id="cal-clear">${fits ? 'Usar la escala general' : 'Quitar calibración'}</button>` : ''}
      </div>`,
    submitLabel: paperMm ? 'Guardar escala' : 'Entendido',
    onSubmit: async (v) => {
      if (!paperMm) return;
      const n = num(v.scale);
      if (!(n > 0)) return toast('Escribe la escala, por ejemplo 100 para 1:100', 'error'), false;
      // Sin cambios y con la general: sigue con ella
      if (c?.general && n === c.scale) return;
      for (const s of pages) {
        const mm = await pdfPageWidthMm(s);
        if (mm) await saveSheetScale(ctx, s, { method: 'scale', scale: n, metersPerWidth: (mm * n) / 1000, by: userName(), at: Date.now() });
      }
      toast(`Escala 1:${nf.format(n)} guardada`);
      onSaved?.();
    },
  });
  el.querySelectorAll('.cal-pick').forEach((b) => b.addEventListener('click', () => {
    const input = el.querySelector('#cal-scale');
    input.value = b.dataset.scale;
    el.querySelectorAll('.cal-pick').forEach((x) => x.classList.toggle('active', x === b));
    input.focus();
  }));
  el.querySelector('#cal-measure')?.addEventListener('click', () => onMeasure(close));
  el.querySelector('#cal-clear')?.addEventListener('click', async () => {
    for (const s of pages) await saveSheetScale(ctx, s, null);
    close();
    toast(fits ? 'El plano usa la escala general' : 'Calibración eliminada');
    onSaved?.();
  });
}

/** Dirección del visor para medir la escala trazando una línea; la ← vuelve a `back`. */
export const measureHref = (ctx, sheetId, kind, back) => `#/p/${ctx.project.id}/plans/${sheetId}?calibrate=${kind}&back=${encodeURIComponent(back)}`;

/** Tarjeta «Escala de los planos» de los Ajustes del proyecto. */
export function mountScaleCard(box, ctx) {
  const g = ctx.project.planScale;
  const has = !!(g?.n || g?.mPerPx);
  const admin = isAdmin(ctx.project.id);
  const own = ctx.sheets.filter(hasOwnScale);
  const none = has ? ctx.sheets.filter((s) => !hasOwnScale(s) && !generalFits(s, g)) : [];
  const links = (list) => `<ul class="scale-list">${list.map((s) => `<li><a class="link" href="#/p/${ctx.project.id}/plans/${s.id}">${esc(sheetLabel(s))}</a>${s.calibration ? ` <span class="muted small">${esc(scaleText(s.calibration))}</span>` : ''}</li>`).join('')}</ul>`;
  box.innerHTML = `
    <h3>Escala de los planos</h3>
    ${has ? `<p class="scale-now"><strong>${generalText(g)}</strong> <span class="muted small">${g.reference ? `medida en «${esc(g.sheetName)}» con ${esc(g.reference)}` : 'escrita a mano'}</span></p>
      <p class="muted small">La usan ${usingGeneral(ctx).length} de ${plans(ctx.sheets.length)}, y también los que subas después.</p>`
    : `<p class="muted small">Pon una sola vez la escala de todos los planos: elige uno, traza una línea entre dos columnas y escribe cuánto mide en la realidad.
        Si algún plano tiene otra escala, cámbiala en ese plano.</p>`}
    ${!admin ? '<p class="muted small">Solo los administradores pueden cambiar esto.</p>' : !ctx.sheets.length ? '<p class="muted small">Primero sube los planos del proyecto.</p>' : `
    <div class="actions-row">
      <button type="button" class="btn btn-primary" id="scale-measure">${has ? 'Volver a medir' : 'Medir en un plano'}</button>
      <button type="button" class="btn" id="scale-write">Escribir 1:N</button>
      ${has ? '<button type="button" class="btn" id="scale-clear">Quitar</button>' : ''}
    </div>`}
    ${own.length ? `<details class="scale-more"><summary>${plans(own.length)} con su propia escala</summary>${links(own)}
      ${has && admin ? '<button type="button" class="btn btn-sm" id="scale-all">Usar la general en todos</button>' : ''}</details>` : ''}
    ${none.length ? `<details class="scale-more"><summary>${plans(none.length)} sin escala</summary>
      <p class="muted small">${g.n ? 'Son imágenes sin tamaño de papel conocido' : 'No tienen el tamaño del plano medido'}: calibra cada uno al abrirlo.</p>${links(none)}</details>` : ''}`;
  const refresh = () => mountScaleCard(box, ctx);
  const back = `#/p/${ctx.project.id}/settings`;

  box.querySelector('#scale-measure')?.addEventListener('click', () => {
    const groups = new Map();
    for (const s of ctx.sheets) groups.set(normPath(s.folder), [...(groups.get(normPath(s.folder)) || []), s]);
    modal({
      title: 'Medir la escala',
      body: `<label class="field"><span>Plano</span><select name="sheet">${[...groups].map(([f, list]) => `<optgroup label="${esc(prettyPath(f) || 'Sin carpeta')}">
          ${list.map((s) => `<option value="${esc(s.id)}" ${s.id === g?.sheetId ? 'selected' : ''}>${esc(sheetLabel(s))}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <p class="muted small">Elige uno donde sepas la distancia entre dos columnas o ejes. Cuanto más separados estén, más precisa será la escala.</p>`,
      submitLabel: 'Abrir y medir',
      onSubmit: (v) => {
        location.hash = measureHref(ctx, v.sheet, 'general', back);
      },
    });
  });
  box.querySelector('#scale-write')?.addEventListener('click', () => modal({
    title: 'Escala general de los planos',
    body: `<label class="field"><span>Escala (1:N) *</span><input name="n" inputmode="decimal" required placeholder="Ej. 50" value="${g?.n || ''}" /></label>
      <p class="muted small">Es la escala de impresión del cajetín y vale si los PDF están a su tamaño original. Si no lo sabes, es más seguro medir en un plano.</p>`,
    submitLabel: 'Guardar escala',
    onSubmit: async (v) => {
      const n = num(v.n);
      if (!(n > 0)) return toast('Escribe la escala, por ejemplo 50 para 1:50', 'error'), false;
      await saveGeneral(ctx, { n });
      refresh();
    },
  }));
  box.querySelector('#scale-clear')?.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Quitar la escala general? Los planos que la usan quedarán sin escala, salvo los que la digan en su cajetín.', { okLabel: 'Quitar' }))) return;
    await saveGeneral(ctx, null);
    refresh();
  });
  box.querySelector('#scale-all')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`¿Usar la escala general en los ${plans(own.length)} que tienen la suya? Se perderá la que se les puso a mano.`, { okLabel: 'Usar la general' }))) return;
    for (const s of own.filter((x) => generalFits(x, g))) {
      const fresh = await db.get('sheets', s.id);
      delete fresh.calibration;
      await db.put('sheets', fresh);
    }
    await ctx.reload();
    refresh();
  });
}
