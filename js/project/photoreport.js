// Informe fotográfico (nº 212): las fotos de las tareas y las colocadas en los planos, con sus anotaciones dibujadas, la
// fecha y hora de cada una y un recorte del plano que muestra dónde se tomaron. Se descarga en PDF (reportpdf.js) o en
// Word .docx (reportdocx.js), a elección del usuario. Las fotos se reducen a REPORT_PX para que el archivo se pueda enviar
// por correo o WhatsApp; los vídeos no caben en un documento y solo se cuentan.
import { photoStage, STAGE_NAMES } from '../media/photostage.js';
import { db, fileBlob, fileIsVideo, statusOf } from '../core/db.js';
import { esc, modal, toast, progressToast, download, userName, fileSafe, logError } from '../core/ui.js';
import { flattenPhoto } from '../media/photodownload.js';
import { fmtDur } from '../media/voicenote.js';

const REPORT_PX = 1600; // lado mayor de cada foto en el informe
const PLAN_W = 900, PLAN_H = 600; // recorte del plano (3:2)
const PREF = 'obraplan.photoReport';

const DAY = 86400000;
const PERIODS = {
  all: { label: 'Todas las fechas', from: () => 0 },
  today: { label: 'Hoy', from: () => new Date().setHours(0, 0, 0, 0) },
  week: { label: 'Últimos 7 días', from: () => new Date().setHours(0, 0, 0, 0) - 6 * DAY },
  month: { label: 'Últimos 30 días', from: () => new Date().setHours(0, 0, 0, 0) - 29 * DAY },
  custom: { label: 'Elegir fechas', from: () => 0 },
};

const loadPref = () => {
  try {
    return JSON.parse(localStorage.getItem(PREF)) || {};
  } catch {
    return {};
  }
};
const savePref = (p) => {
  try {
    localStorage.setItem(PREF, JSON.stringify(p));
  } catch {
    /* sin almacenamiento: se usa lo de siempre */
  }
};

export const fmtStamp = (ts) =>
  ts ? new Date(ts).toLocaleString('es', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const fmtDay = (ts) => new Date(ts).toLocaleDateString('es', { day: '2-digit', month: '2-digit', year: 'numeric' });
const isoDay = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Blob → { blob JPEG, w, h } reducido a `max` px de lado. */
async function toJpeg(source, max = REPORT_PX) {
  const bmp = source instanceof Blob ? await createImageBitmap(source) : source;
  try {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    const out = { blob, w: c.width, h: c.height };
    c.width = c.height = 0;
    return out;
  } finally {
    if (source instanceof Blob) bmp.close?.();
  }
}

/** Foto con sus anotaciones dibujadas (si las tiene), ya reducida. null si no está en este dispositivo. */
export async function photoImage(ctx, id, annotated) {
  if (annotated.has(id)) {
    const flat = await flattenPhoto(ctx, id).catch(logError('Informe: foto anotada'));
    if (flat) return toJpeg(flat);
  }
  const blob = await fileBlob(id).catch(() => null);
  return blob ? toJpeg(blob).catch(() => null) : null;
}

/** Recorte del plano alrededor de (x, y) (0-1) con una marca: el número de la tarea o un punto de foto. */
export async function planCrop(sheet, x, y, { label = '', color = '#2563eb' } = {}) {
  const blob = await fileBlob(sheet.fileId).catch(() => null);
  if (!blob) return null;
  const bmp = await createImageBitmap(blob);
  try {
    const W = bmp.width, H = bmp.height;
    // Ventana de 3:2 que cubre ~25 % del ancho del plano (en planos A0 se ve la zona y sus referencias)
    let cw = Math.max(Math.min(W, H) * 0.3, W * 0.25);
    let ch = (cw * PLAN_H) / PLAN_W;
    if (ch > H) [ch, cw] = [H, (H * PLAN_W) / PLAN_H];
    cw = Math.min(cw, W);
    const sx = Math.min(Math.max(0, x * W - cw / 2), W - cw);
    const sy = Math.min(Math.max(0, y * H - ch / 2), H - ch);
    const c = document.createElement('canvas');
    c.width = PLAN_W;
    c.height = PLAN_H;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, PLAN_W, PLAN_H);
    g.imageSmoothingQuality = 'high';
    const k = Math.min(PLAN_W / cw, PLAN_H / ch);
    const ox = (PLAN_W - cw * k) / 2, oy = (PLAN_H - ch * k) / 2;
    g.drawImage(bmp, sx, sy, cw, ch, ox, oy, cw * k, ch * k);
    const px = ox + (x * W - sx) * k, py = oy + (y * H - sy) * k;
    // Halo para que la marca se vea sobre cualquier dibujo
    g.beginPath();
    g.arc(px, py, 56, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 213, 0, .28)';
    g.fill();
    g.beginPath();
    g.arc(px, py, 28, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#fff';
    g.stroke();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${label.length > 2 ? 19 : 25}px Arial, sans-serif`;
    g.fillText(label || '•', px, py + 1);
    g.strokeStyle = '#94a3b8';
    g.lineWidth = 2;
    g.strokeRect(1, 1, PLAN_W - 2, PLAN_H - 2);
    const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    c.width = c.height = 0;
    return out ? { blob: out, w: PLAN_W, h: PLAN_H } : null;
  } finally {
    bmp.close?.();
  }
}

/**
 * Qué entra en el informe, sin cargar todavía las fotos: [{ kind: 'task'|'pin', … , photos: [{ id, at }], videos }].
 * `from`/`to` (ms) filtran las fotos por su fecha; con `withEmpty` entran también las tareas sin fotos en ese periodo.
 */
async function collectReport(ctx, { tasks = [], pins = true, sheetId = '', from = 0, to = Infinity, withEmpty = false }) {
  const files = new Map((await db.byProject('files', ctx.project.id)).map((f) => [f.id, f]));
  const when = (id, fallback) => files.get(id)?.createdAt || fallback || 0;
  const inRange = (t) => t >= from && t <= to;
  const split = async (ids, fallback) => {
    const photos = [];
    let videos = 0;
    for (const id of ids || []) {
      const at = when(id, fallback);
      if (!inRange(at)) continue;
      if (await fileIsVideo(id)) videos++;
      else photos.push({ id, at });
    }
    return { photos, videos };
  };
  const items = [];
  for (const t of [...tasks].sort((a, b) => a.number - b.number)) {
    const { photos, videos } = await split(t.photoIds, t.createdAt);
    if (photos.length || videos || withEmpty) items.push({ kind: 'task', task: t, photos, videos });
  }
  if (pins) {
    const markups = await db.byProject('markups', ctx.project.id);
    const list = markups.filter((m) => m.type === 'photo' && !m.trashedAt && ctx.sheet(m.sheetId) && (!sheetId || sheetId === '_none' || m.sheetId === sheetId));
    list.sort((a, b) => ctx.sheets.indexOf(ctx.sheet(a.sheetId)) - ctx.sheets.indexOf(ctx.sheet(b.sheetId)) || a.createdAt - b.createdAt);
    for (const p of list) {
      const { photos, videos } = await split(p.photoIds, p.createdAt);
      if (photos.length || videos) items.push({ kind: 'pin', pin: p, photos, videos });
    }
  }
  return items;
}

/** Logo del proyecto (empresa o cliente), reducido para la cabecera del informe. */
export async function loadLogo(id) {
  if (!id) return null;
  const blob = await fileBlob(id).catch(() => null);
  return blob ? toJpeg(blob, 600).catch(() => null) : null;
}

/**
 * Prepara el informe (fotos reducidas y recortes del plano). `onProgress(hechas, total)`.
 * Devuelve { title, subtitle, logos, info: [[etiqueta, valor]], sections: [...] } para reportpdf.js / reportdocx.js.
 */
async function prepareReport(ctx, items, { periodLabel = '' } = {}, onProgress = () => {}) {
  const annotated = new Set((await db.byProject('markups', ctx.project.id)).filter((m) => String(m.sheetId).startsWith('photo:')).map((m) => m.sheetId.slice(6)));
  const [companyLogo, clientLogo] = await Promise.all([loadLogo(ctx.project.logoCompanyId), loadLogo(ctx.project.logoClientId)]);
  const logos = companyLogo || clientLogo ? { company: companyLogo, client: clientLogo } : null;
  const total = items.reduce((a, it) => a + it.photos.length, 0);
  let done = 0;
  let missing = 0;
  const photosOf = async (it, doc = null) => {
    const out = [];
    for (const [i, p] of it.photos.entries()) {
      const image = await photoImage(ctx, p.id, annotated);
      onProgress(++done, total);
      if (!image) {
        missing++;
        continue;
      }
      const stage = photoStage(doc, p.id);
      out.push({ image, stage, caption: `${STAGE_NAMES[stage] || `Foto ${i + 1}`} · ${fmtStamp(p.at)}` });
    }
    return out;
  };
  const sections = [];
  let pinsHeading = false;
  for (const it of items) {
    if (it.kind === 'task') {
      const t = it.task;
      const st = statusOf(t.status);
      const m = ctx.member(t.assigneeId);
      const sheet = ctx.sheet(t.sheetId);
      const comments = (t.comments || []).map((c) => ({ by: c.by, at: fmtStamp(c.at), text: c.audioId ? `Nota de voz (${fmtDur(c.dur)})${c.text ? ` · ${c.text}` : ''}` : c.text }));
      const allPhotos = await photosOf(it, t);
      const before = allPhotos.filter((p) => p.stage === 'before');
      const after = allPhotos.filter((p) => p.stage === 'after');
      const pairs = [];
      for (let i = 0; i < Math.max(before.length, after.length); i++) pairs.push({ before: before[i] || null, after: after[i] || null });
      const photos = pairs.length ? allPhotos.filter((p) => !p.stage) : allPhotos;
      sections.push({
        title: `#${t.number} · ${t.title}`,
        color: st.color,
        meta: [
          ['Estado', st.label],
          ['Categoría', t.category],
          ['Responsable', m ? `${m.name}${m.company ? ` (${m.company})` : ''}` : 'Sin asignar'],
          ['Ubicación', t.location],
          ['Vencimiento', t.dueDate ? fmtDay(`${t.dueDate}T12:00`) : ''],
          ['Creada', `${fmtStamp(t.createdAt)}${t.createdBy ? ` · ${t.createdBy}` : ''}`],
        ].filter(([, v]) => v),
        text: t.description || '',
        plan: sheet && t.x != null ? { name: sheet.name, image: await planCrop(sheet, t.x, t.y, { label: String(t.number), color: st.color }).catch(() => null) } : sheet ? { name: sheet.name, image: null } : null,
        checklist: (t.checklist || []).map((c) => ({ text: c.text, done: !!c.done })),
        pairs,
        photos,
        videos: it.videos,
        comments,
      });
    } else {
      const p = it.pin;
      const sheet = ctx.sheet(p.sheetId);
      if (!pinsHeading) {
        sections.push({ heading: 'Fotos en los planos' });
        pinsHeading = true;
      }
      sections.push({
        title: p.caption ? `${sheet.name} · ${p.caption}` : sheet.name,
        color: '#2563eb',
        meta: [['Plano', sheet.name], ['Tomadas por', p.author], ['Fecha', fmtStamp(p.createdAt)]].filter(([, v]) => v),
        text: '',
        plan: { name: sheet.name, image: await planCrop(sheet, p.points[0][0], p.points[0][1], { color: '#2563eb' }).catch(() => null) },
        pairs: [],
        photos: await photosOf(it),
        videos: it.videos,
        checklist: [],
        comments: [],
      });
    }
  }
  const nPhotos = sections.reduce((a, s) => a + (s.photos?.length || 0) + (s.pairs || []).reduce((k, r) => k + (r.before ? 1 : 0) + (r.after ? 1 : 0), 0), 0);
  const nTasks = items.filter((i) => i.kind === 'task').length;
  return {
    title: 'Informe fotográfico',
    subtitle: ctx.project.name,
    logos,
    info: [
      ['Proyecto', ctx.project.name],
      ['Dirección', ctx.project.address || ''],
      ['Periodo', periodLabel],
      ['Contenido', `${nTasks ? `${nTasks} tarea(s) · ` : ''}${nPhotos} foto(s)`],
      ['Preparado por', userName()],
      ['Fecha', fmtStamp(Date.now())],
    ].filter(([, v]) => v),
    sections,
    missing,
  };
}

/** Ventana del informe: formato (PDF o Word), qué incluir y de qué fechas. `tasks` = las tareas de la lista actual. */
export function openPhotoReport(ctx, { tasks = ctx.tasks, sheetId = '' } = {}) {
  const pref = loadPref();
  const fmt = pref.format === 'docx' ? 'docx' : 'pdf';
  const period = PERIODS[pref.period] ? pref.period : 'all';
  const today = isoDay(Date.now());
  const { el } = modal({
    title: 'Informe fotográfico',
    submitLabel: 'Crear informe',
    body: `
      <div class="field"><span>Formato</span>
        <div class="segmented report-format">
          <label><input type="radio" name="format" value="pdf" ${fmt === 'pdf' ? 'checked' : ''} /><span style="--c:var(--accent)">PDF</span></label>
          <label><input type="radio" name="format" value="docx" ${fmt === 'docx' ? 'checked' : ''} /><span style="--c:var(--accent)">Word</span></label>
        </div>
      </div>
      <div class="field"><span>Incluir</span>
        <label class="check-label"><input type="checkbox" name="tasks" ${tasks.length ? 'checked' : 'disabled'} /> Fotos de las tareas <span class="muted small">(${tasks.length} de la lista)</span></label>
        <label class="check-label"><input type="checkbox" name="pins" ${pref.pins === false ? '' : 'checked'} /> Fotos colocadas en los planos</label>
        <label class="check-label"><input type="checkbox" name="empty" ${pref.empty ? 'checked' : ''} /> También las tareas sin fotos</label>
      </div>
      <label class="field"><span>Fotos tomadas</span>
        <select name="period">${Object.entries(PERIODS).map(([k, p]) => `<option value="${k}" ${k === period ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
      </label>
      <div class="row2 report-dates" ${period === 'custom' ? '' : 'hidden'}>
        <label class="field"><span>Desde</span><input type="date" name="from" value="${esc(pref.from || today)}" max="${today}" /></label>
        <label class="field"><span>Hasta</span><input type="date" name="to" value="${esc(pref.to || today)}" /></label>
      </div>
      <p class="muted small">Cada foto lleva sus anotaciones, la fecha y hora y un recorte del plano que muestra dónde se tomó.</p>`,
    onSubmit: (v) => {
      const p = { format: v.format, period: v.period, pins: !!v.pins, empty: !!v.empty, from: v.from, to: v.to };
      if (!v.tasks && !v.pins) {
        toast('Elige qué fotos incluir', 'warn');
        return false;
      }
      savePref(p);
      let from = PERIODS[p.period].from(), to = Infinity;
      let label = PERIODS[p.period].label;
      if (p.period === 'custom') {
        from = p.from ? new Date(`${p.from}T00:00`).getTime() : 0;
        to = p.to ? new Date(`${p.to}T23:59:59.999`).getTime() : Infinity;
        label = `${p.from ? fmtDay(from) : '…'} – ${p.to ? fmtDay(to) : '…'}`;
      }
      createReport(ctx, { tasks: v.tasks ? tasks : [], pins: p.pins, sheetId, from, to, withEmpty: p.empty, format: p.format, periodLabel: label });
    },
  });
  const sel = el.querySelector('[name=period]');
  sel.addEventListener('change', () => (el.querySelector('.report-dates').hidden = sel.value !== 'custom'));
}

async function createReport(ctx, opts) {
  const job = progressToast('Informe fotográfico', 'Buscando las fotos…');
  try {
    const items = await collectReport(ctx, opts);
    if (!items.length) return job.fail('No hay fotos en las fechas elegidas', 'Informe vacío');
    const report = await prepareReport(ctx, items, opts, (n, total) => job.update(`Preparando foto ${n} de ${total}…`, total ? (n / total) * 0.9 : undefined));
    job.update(opts.format === 'docx' ? 'Creando el documento de Word…' : 'Creando el PDF…', 0.95);
    const build = opts.format === 'docx' ? (await import('./reportdocx.js')).buildReportDocx : (await import('./reportpdf.js')).buildReportPdf;
    const blob = await build(report);
    const name = `Informe-fotografico_${fileSafe(ctx.project.name) || 'proyecto'}_${isoDay(Date.now())}.${opts.format === 'docx' ? 'docx' : 'pdf'}`;
    download(name, blob);
    job.done(`${name}${report.missing ? ` · ${report.missing} foto(s) no están en este dispositivo` : ''}`, 'Informe listo');
  } catch (e) {
    logError('Informe fotográfico')(e);
    job.fail(e.message || 'No se pudo crear el informe');
  }
}
