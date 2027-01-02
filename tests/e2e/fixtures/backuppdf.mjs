// Copias dentro de un PDF, como las que creaba la app para compartirlas hasta la v304 (nº 223-224). La app ya no las hace (nº 299),
// pero debe seguir leyéndolas: las pruebas las crean con esto.
const SHARE_MAX = 50 * 1024 * 1024;

/** Texto en WinAnsi (las fuentes estándar del PDF): tildes y ñ son el mismo byte que en Latin-1. */
function latin1(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[i] = c < 256 ? c : 63; // «?» lo que no exista en la fuente
  }
  return out;
}
const pdfStr = (s) => `(${String(s).replace(/[\\()]/g, (c) => `\\${c}`)})`;

/**
 * PDF con la copia .zip adjunta. `title`: título de la página; `lines`: párrafos que explican qué es; `zipName`: nombre del
 * adjunto. Devuelve un Blob application/pdf.
 */
export function wrapBackupPdf(zip, { title, lines = [], zipName = 'PlanMark-copia.zip', part }) {
  // Página A4 con el texto (Helvetica estándar, sin incrustar fuentes)
  const text = ['BT', '/F2 20 Tf', '56 770 Td', `${pdfStr(title)} Tj`, '/F1 11 Tf', '0 -34 Td', '15 TL'];
  for (const line of lines) {
    // Párrafos partidos a ~88 caracteres
    const words = String(line).split(/\s+/);
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > 88) {
        text.push(`${pdfStr(cur)} Tj T*`);
        cur = w;
      } else cur = `${cur} ${w}`.trim();
    }
    if (cur) text.push(`${pdfStr(cur)} Tj T*`);
    text.push('T*');
  }
  text.push('ET');
  const content = text.join('\n');

  const head = (zipAt) => `%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n%PlanMark-backup zip=${String(zipAt).padStart(12, '0')} len=${String(zip.size).padStart(12, '0')}${part ? ` part=${String(part.n).padStart(2, '0')}/${String(part.of).padStart(2, '0')} id=${part.id}` : ''}\n`;
  const objs = [
    `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [${pdfStr(zipName)} 6 0 R] >> >> /PageMode /UseAttachments >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 8 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${latin1(content).length} >>\nstream\n${content}\nendstream`,
    `<< /Type /Filespec /F ${pdfStr(zipName)} /UF ${pdfStr(zipName)} /EF << /F 7 0 R >> /Desc (Copia de seguridad de PlanMark) >>`,
  ];
  const fontBold = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  // Cabecera de tamaño fijo: se calcula una vez con un desplazamiento cualquiera y luego con el bueno
  const headLen = latin1(head(0)).length;
  const parts = [];
  const offsets = [];
  let pos = headLen;
  const push = (bytes) => {
    parts.push(bytes);
    pos += bytes.size ?? bytes.length;
  };
  objs.forEach((o, i) => {
    offsets[i + 1] = pos;
    push(latin1(`${i + 1} 0 obj\n${o}\nendobj\n`));
  });
  offsets[7] = pos;
  push(latin1(`7 0 obj\n<< /Type /EmbeddedFile /Subtype /application#2F${part ? 'octet-stream' : 'zip'} /Length ${zip.size} /Params << /Size ${zip.size} >> >>\nstream\n`));
  const zipAt = pos;
  push(zip);
  push(latin1('\nendstream\nendobj\n'));
  offsets[8] = pos;
  push(latin1(`8 0 obj\n${fontBold}\nendobj\n`));
  const xrefAt = pos;
  const xref = ['xref', '0 9', '0000000000 65535 f\r', ...offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n\r`)].join('\n');
  push(latin1(`${xref}\ntrailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`));
  return new Blob([latin1(head(zipAt)), ...parts], { type: 'application/pdf' });
}

/**
 * La copia en uno o varios PDF (nº 224). Si cabe en `max` (lo que Chrome deja compartir), un solo PDF; si no, varias partes de
 * menos de `max` cada una. Devuelve los Blob, o `null` si saldrían más de 99 partes.
 */
export function backupPdfParts(zip, opts, max = SHARE_MAX) {
  const one = wrapBackupPdf(zip, opts);
  if (one.size <= max) return [one];
  const chunk = Math.max(65536, Math.floor((max - (one.size - zip.size) - 16384) / 65536) * 65536);
  const of = Math.ceil(zip.size / chunk);
  if (of > 99) return null;
  const id = Math.random().toString(16).slice(2, 10).padEnd(8, '0');
  const zipName = opts.zipName || 'PlanMark-copia.zip';
  return Array.from({ length: of }, (_, i) => wrapBackupPdf(zip.slice(i * chunk, (i + 1) * chunk), {
    ...opts,
    title: `${opts.title} (parte ${i + 1} de ${of})`,
    zipName: `${zipName}.${String(i + 1).padStart(3, '0')}`,
    part: { n: i + 1, of, id },
    lines: [`Esta es la parte ${i + 1} de ${of} de la copia. Para restaurarla hay que elegir las ${of} partes juntas.`, ...(opts.lines || [])],
  }));
}
