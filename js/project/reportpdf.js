// Informe fotográfico en PDF (nº 212), con pdf-lib (el mismo que exporta los planos). A4 vertical: cabecera con los datos
// del informe y, por cada tarea o punto de fotos, sus datos, el recorte del plano y las fotos de dos en dos con su fecha.
// La fuente estándar del PDF (Helvetica) solo tiene caracteres latinos: los demás se sustituyen (→ por ->) o se quitan.
import { loadPdfLib } from '../plans/exportplan.js';

const PW = 595.28, PH = 841.89; // A4 en puntos
const M = 40; // margen
const CW = PW - 2 * M;
const GAP = 12;
const GRAY = [0.39, 0.45, 0.55];
const INK = [0.06, 0.09, 0.16];
const SUBST = { '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≈': '~', '⌀': 'Ø', '−': '-', '\t': ' ', '✗': 'x', '✓': 'v', '·': '·' };

const hexRgb = (hex) => {
  const h = String(hex || '#000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export async function buildReportPdf(report) {
  const L = await loadPdfLib();
  const pdf = await L.PDFDocument.create();
  pdf.setTitle(`${report.title} - ${report.subtitle}`);
  pdf.setCreator('PlanMark');
  pdf.setProducer('PlanMark');
  const font = await pdf.embedFont(L.StandardFonts.Helvetica);
  const bold = await pdf.embedFont(L.StandardFonts.HelveticaBold);
  const charset = new Set(font.getCharacterSet());
  const clean = (s) => [...String(s ?? '')].map((ch) => (charset.has(ch.codePointAt(0)) ? ch : SUBST[ch] ?? (ch.codePointAt(0) > 0xffff ? '' : '?'))).join('');
  const rgb = (c) => L.rgb(...c);

  /** Parte un texto en líneas que caben en `width`. */
  const wrap = (text, f, size, width) => {
    const out = [];
    for (const para of clean(text).split(/\r?\n/)) {
      let line = '';
      for (let word of para.split(/ +/)) {
        // Palabras más largas que la línea (rutas, códigos): se cortan
        while (f.widthOfTextAtSize(word, size) > width) {
          let k = word.length - 1;
          while (k > 1 && f.widthOfTextAtSize(word.slice(0, k), size) > width) k--;
          if (line) out.push(line);
          out.push(word.slice(0, k));
          line = '';
          word = word.slice(k);
        }
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > width && line) {
          out.push(line);
          line = word;
        } else line = next;
      }
      out.push(line);
    }
    return out;
  };

  let page, y; // y = distancia desde el borde superior
  const newPage = () => {
    page = pdf.addPage([PW, PH]);
    y = M;
  };
  const ensure = (h) => {
    if (y + h > PH - M - 14) newPage();
  };
  const text = (lines, { f = font, size = 10, color = INK, x = M, lead = 1.3 } = {}) => {
    for (const ln of lines) {
      ensure(size * lead);
      page.drawText(ln, { x, y: PH - y - size, size, font: f, color: rgb(color) });
      y += size * lead;
    }
  };
  const images = new Map();
  const embed = async (img) => {
    if (!images.has(img.blob)) images.set(img.blob, await pdf.embedJpg(new Uint8Array(await img.blob.arrayBuffer())));
    return images.get(img.blob);
  };
  const rule = (color = [0.89, 0.91, 0.94]) => page.drawLine({ start: { x: M, y: PH - y }, end: { x: PW - M, y: PH - y }, thickness: 0.8, color: rgb(color) });

  // ---- Cabecera ----
  newPage();
  page.drawRectangle({ x: 0, y: PH - 6, width: PW, height: 6, color: rgb([0.15, 0.39, 0.92]) });
  if (report.logos?.company || report.logos?.client) {
    const fitLogo = (img) => {
      if (!img) return null;
      const k = Math.min(160 / img.w, 42 / img.h);
      return { img, w: img.w * k, h: img.h * k };
    };
    const comp = fitLogo(report.logos.company);
    const cli = fitLogo(report.logos.client);
    const rowH = Math.max(comp?.h || 0, cli?.h || 0);
    if (comp) page.drawImage(await embed(comp.img), { x: M, y: PH - y - (rowH + comp.h) / 2, width: comp.w, height: comp.h });
    if (cli) page.drawImage(await embed(cli.img), { x: PW - M - cli.w, y: PH - y - (rowH + cli.h) / 2, width: cli.w, height: cli.h });
    y += rowH + 10;
    rule([0.85, 0.88, 0.92]);
    y += 12;
  }
  text([clean(report.title)], { f: bold, size: 22 });
  text(wrap(report.subtitle, font, 13, CW), { size: 13, color: GRAY });
  y += 6;
  for (const [k, v] of report.info) {
    const lines = wrap(v, font, 10, CW - 100);
    ensure(13 * lines.length);
    page.drawText(clean(k), { x: M, y: PH - y - 9, size: 9, font: bold, color: rgb(GRAY) });
    text(lines, { x: M + 100, size: 10 });
  }
  y += 8;
  rule([0.75, 0.8, 0.88]);
  y += 16;

  // ---- Secciones ----
  for (const s of report.sections) {
    if (s.heading) {
      ensure(60);
      y += 6;
      text([clean(s.heading)], { f: bold, size: 16 });
      rule([0.75, 0.8, 0.88]);
      y += 12;
      continue;
    }
    const titleLines = wrap(s.title, bold, 13, CW - 10);
    ensure(titleLines.length * 17 + 40);
    const top = y;
    text(titleLines, { f: bold, size: 13, x: M + 10 });
    page.drawRectangle({ x: M, y: PH - y + 2, width: 4, height: y - top, color: rgb(hexRgb(s.color)) });
    y += 2;
    if (s.meta.length) text(wrap(s.meta.map(([k, v]) => `${k}: ${v}`).join('   ·   '), font, 9, CW), { size: 9, color: GRAY });
    if (s.text) {
      y += 3;
      text(wrap(s.text, font, 10, CW), { size: 10 });
    }
    // Plano con la ubicación
    if (s.plan?.image) {
      const w = 250, h = (w * s.plan.image.h) / s.plan.image.w;
      y += 8;
      ensure(h);
      page.drawImage(await embed(s.plan.image), { x: M, y: PH - y - h, width: w, height: h });
      const keep = y;
      const tx = M + w + 14, tw = CW - w - 14;
      text(['Ubicación en el plano'], { f: bold, size: 10, x: tx });
      text(wrap(s.plan.name, font, 10, tw), { size: 10, x: tx });
      text(wrap('La marca señala el punto exacto en el plano.', font, 8.5, tw), { size: 8.5, x: tx, color: GRAY });
      y = keep + h;
    } else if (s.plan) {
      y += 3;
      text(wrap(`Plano: ${s.plan.name}`, font, 9, CW), { size: 9, color: GRAY });
    }
    // Fotos Antes / Después en 2 columnas
    const colW = (CW - GAP) / 2;
    if (s.pairs?.length) {
      y += 10;
      ensure(42);
      page.drawRectangle({ x: M, y: PH - y - 18, width: colW, height: 18, color: rgb([0.99, 0.94, 0.92]) });
      page.drawText(clean('ANTES · Observación'), { x: M + 6, y: PH - y - 12.5, size: 8.5, font: bold, color: rgb([0.72, 0.11, 0.11]) });
      page.drawRectangle({ x: M + colW + GAP, y: PH - y - 18, width: colW, height: 18, color: rgb([0.92, 0.98, 0.94]) });
      page.drawText(clean('DESPUÉS · Levantamiento'), { x: M + colW + GAP + 6, y: PH - y - 12.5, size: 8.5, font: bold, color: rgb([0.08, 0.5, 0.24]) });
      y += 22;
      for (const pair of s.pairs) {
        const cols = [pair.before, pair.after].map((p) => {
          if (!p) return null;
          const k = Math.min(colW / p.image.w, 280 / p.image.h);
          return { ...p, w: p.image.w * k, h: p.image.h * k };
        });
        const rh = Math.max(40, ...cols.map((p) => p?.h || 0));
        y += 6;
        ensure(rh + 16);
        for (const [j, p] of cols.entries()) {
          const cx = M + j * (colW + GAP);
          if (p) {
            page.drawImage(await embed(p.image), { x: cx + (colW - p.w) / 2, y: PH - y - p.h, width: p.w, height: p.h });
            page.drawText(clean(p.caption), { x: cx, y: PH - y - rh - 11, size: 8.5, font, color: rgb(GRAY) });
          } else {
            page.drawText(clean('Sin foto'), { x: cx + 6, y: PH - y - 16, size: 8.5, font, color: rgb(GRAY) });
          }
        }
        y += rh + 14;
      }
    }
    // Fotos de dos en dos
    for (let i = 0; i < s.photos.length; i += 2) {
      const row = s.photos.slice(i, i + 2).map((p) => {
        const k = Math.min(colW / p.image.w, 300 / p.image.h);
        return { ...p, w: p.image.w * k, h: p.image.h * k };
      });
      const rh = Math.max(...row.map((p) => p.h));
      y += 10;
      ensure(rh + 16);
      for (const [j, p] of row.entries()) {
        const x = M + j * (colW + GAP) + (colW - p.w) / 2;
        page.drawImage(await embed(p.image), { x, y: PH - y - p.h, width: p.w, height: p.h });
        page.drawText(clean(p.caption), { x: M + j * (colW + GAP), y: PH - y - rh - 11, size: 8.5, font, color: rgb(GRAY) });
      }
      y += rh + 14;
    }
    if (s.videos) {
      y += 4;
      text([`${s.videos} vídeo(s) no incluidos (se pueden ver en la app)`].map(clean), { size: 8.5, color: GRAY });
    }
    if (s.checklist.length) {
      y += 8;
      text([clean(`Lista de verificación (${s.checklist.filter((c) => c.done).length}/${s.checklist.length})`)], { f: bold, size: 10 });
      for (const c of s.checklist) text(wrap(`${c.done ? '[x]' : '[  ]'} ${c.text}`, font, 9, CW - 8), { size: 9, x: M + 8 });
    }
    if (s.comments.length) {
      y += 8;
      text(['Comentarios'], { f: bold, size: 10 });
      for (const c of s.comments) text(wrap(`${c.by || ''} (${c.at}): ${c.text}`, font, 9, CW - 8), { size: 9, x: M + 8 });
    }
    y += 12;
    ensure(10);
    rule();
    y += 16;
  }

  // ---- Pie de página ----
  const pages = pdf.getPages();
  const foot = clean(`PlanMark · ${report.subtitle}`);
  pages.forEach((p, i) => {
    p.drawText(foot.length > 80 ? `${foot.slice(0, 79)}…` : foot, { x: M, y: 22, size: 8, font, color: rgb(GRAY) });
    const n = clean(`Página ${i + 1} de ${pages.length}`);
    p.drawText(n, { x: PW - M - font.widthOfTextAtSize(n, 8), y: 22, size: 8, font, color: rgb(GRAY) });
  });
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
