// Documentos de los RFI (nº 286): PDF de uno (pregunta, recorte del plano, fotos y respuestas) para enviarlo a quien debe responder, y
// registro de todos en Excel.

import { db, fileBlob } from '../core/db.js';
import { toast, progressToast, download, fileSafe, fileSafeName, logError } from '../core/ui.js';
import { buildXlsx } from '../core/xlsx.js';
import { shareFile } from '../backup/backuppdf.js';
import { loadPdfLib } from '../plans/exportplan.js';
import { planCrop, photoImage, loadLogo, fmtStamp, fmtDay } from './photoreport.js';
import { rfiStatus, impactLabel, isRfiOverdue } from './rfis.js';

const dayOf = (iso) => (iso ? fmtDay(`${iso}T12:00`) : '');
const personOf = (ctx, id) => {
  const m = ctx.member(id);
  return m ? `${m.name}${m.company ? ` (${m.company})` : ''}` : '';
};

async function buildRfiPdf(ctx, rfi) {
  const st = rfiStatus(rfi.status);
  const sheet = ctx.sheet(rfi.sheetId);
  const annotated = new Set((await db.byProject('markups', ctx.project.id)).filter((m) => String(m.sheetId).startsWith('photo:')).map((m) => m.sheetId.slice(6)));
  const files = new Map((await db.byProject('files', ctx.project.id)).map((f) => [f.id, f]));
  const media = async (ids) => {
    const photos = [];
    let videos = 0;
    for (const id of ids || []) {
      const f = files.get(id);
      if (/^video\//.test(f?.type || '')) videos++;
      else {
        const image = await photoImage(ctx, id, annotated);
        if (image) photos.push({ image, caption: `Foto ${photos.length + 1}${f?.createdAt ? ` · ${fmtStamp(f.createdAt)}` : ''}` });
      }
    }
    return { photos, videos };
  };
  const base = { meta: [], text: '', plan: null, pairs: [], checklist: [], comments: [] };
  const [company, client] = await Promise.all([loadLogo(ctx.project.logoCompanyId), loadLogo(ctx.project.logoClientId)]);
  const sections = [{
    ...base, title: rfi.title, color: st.color, text: rfi.question, ...(await media(rfi.photoIds)),
    plan: sheet ? { name: sheet.name, image: rfi.x == null ? null : await planCrop(sheet, rfi.x, rfi.y, { label: String(rfi.number), color: st.color }).catch(() => null) } : null,
  }];
  if (rfi.answers.length) sections.push({ heading: 'Respuestas' });
  for (const a of rfi.answers) {
    sections.push({ ...base, title: a.kind === 'ask' ? `Aclaración pedida por ${a.from}` : `Respuesta de ${a.from}`, color: a.kind === 'ask' ? '#c2410c' : '#2563eb', meta: [['Fecha', fmtStamp(a.at)]], text: a.text, ...(await media(a.photoIds)) });
  }
  const { buildReportPdf } = await import('./reportpdf.js');
  return buildReportPdf({
    title: `RFI ${rfi.number} · Solicitud de información`,
    subtitle: ctx.project.name,
    logos: company || client ? { company, client } : null,
    info: [
      ['Estado', `${st.label}${isRfiOverdue(rfi) ? ' (vencido)' : ''}`],
      ['Para', personOf(ctx, rfi.assigneeId) || 'Sin asignar'],
      ['De', rfi.createdBy],
      ['Fecha', fmtStamp(rfi.createdAt)],
      ['Responder antes de', dayOf(rfi.dueDate)],
      ['Impacto en costo', impactLabel(rfi.costImpact)],
      ['Impacto en plazo', impactLabel(rfi.timeImpact)],
      ['Documentos', (rfi.fileIds || []).map((id) => files.get(id)?.name).filter(Boolean).join(', ')],
    ].filter(([, v]) => v),
    sections,
  });
}

/** Un documento adjunto como archivo, con su nombre. null si no está en este dispositivo. */
async function rfiDocument(id) {
  const [meta, blob] = [await db.get('files', id), await fileBlob(id).catch(() => null)];
  return blob ? new File([blob], meta?.name || 'documento', { type: meta?.type || blob.type }) : null;
}

/** Añade al final del PDF las páginas de los documentos adjuntos que sean PDF (los demás solo van nombrados). */
async function withDocuments(blob, rfi) {
  const pdfs = (await Promise.all((rfi.fileIds || []).map(rfiDocument))).filter((f) => f && isPdf(f));
  if (!pdfs.length) return blob;
  const { PDFDocument } = await loadPdfLib();
  const out = await PDFDocument.load(await blob.arrayBuffer());
  for (const f of pdfs) {
    try {
      const src = await PDFDocument.load(await f.arrayBuffer());
      for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
    } catch (e) {
      logError('RFI: documento protegido')(e);
      toast(`«${f.name}» está protegido: envíalo aparte`, 'warn');
    }
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Crea el PDF y lo comparte (WhatsApp, correo…); si el dispositivo no puede compartir archivos, lo descarga. */
export async function sendRfiPdf(ctx, rfi) {
  // De uno aprobado se envía su propio documento, tal cual
  if (rfi.status === 'approved' && rfi.fileIds.length) {
    const files = (await Promise.all(rfi.fileIds.map(rfiDocument))).filter(Boolean);
    if (!files.length) return toast('El documento no está en este dispositivo', 'error');
    const sent = files.length === 1 ? await shareFile(files[0], { title: rfi.title }).catch(() => null) : null;
    if (sent == null) for (const f of files) download(fileSafeName(f.name), f);
    return;
  }
  const job = progressToast(`RFI ${rfi.number}`, 'Creando el PDF…');
  try {
    const blob = await withDocuments(await buildRfiPdf(ctx, rfi), rfi);
    const name = `RFI-${rfi.number}_${fileSafe(ctx.project.name) || 'proyecto'}.pdf`;
    const sent = await shareFile(new File([blob], name, { type: 'application/pdf' }), { title: `RFI ${rfi.number} · ${rfi.title}` }).catch(() => null);
    if (sent == null) download(name, blob);
    job.done(name, sent == null ? 'PDF descargado' : 'PDF listo');
  } catch (e) {
    logError('RFI: crear PDF')(e);
    job.fail(e.message || 'No se pudo crear el PDF');
  }
}

/** Registro de RFI en Excel, una fila por solicitud. */
export function rfiWorkbook(ctx, list) {
  const when = (t) => (t ? new Date(t) : null);
  return buildXlsx([{
    name: 'RFI',
    columns: [
      { header: 'Nº', width: 7 }, { header: 'Título', width: 34, wrap: true }, { header: 'Estado', width: 13 }, { header: 'Vencido', width: 10 }, { header: 'Pregunta', width: 50, wrap: true }, { header: 'Para', width: 26, wrap: true },
      { header: 'Responder antes de', width: 18 }, { header: 'Impacto en costo', width: 17 }, { header: 'Impacto en plazo', width: 17 }, { header: 'Plano', width: 30, wrap: true },
      { header: 'Última respuesta', width: 50, wrap: true }, { header: 'Respondió', width: 22 }, { header: 'Fecha de respuesta', width: 18 }, { header: 'Creado por', width: 20 }, { header: 'Creado', width: 17 },
    ],
    rows: [...list].sort((a, b) => a.number - b.number).map((r) => {
      const last = r.answers.filter((a) => a.kind !== 'ask').at(-1);
      return [r.number, r.title, rfiStatus(r.status).label, isRfiOverdue(r) ? 'Sí' : 'No', r.question, personOf(ctx, r.assigneeId), dayOf(r.dueDate), impactLabel(r.costImpact), impactLabel(r.timeImpact),
        ctx.sheet(r.sheetId)?.name || '', last?.text || '', last?.from || '', when(last?.at), r.createdBy || '', when(r.createdAt)];
    }),
  }], { title: `RFI · ${ctx.project.name || ''}` });
}
