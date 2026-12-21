// Copia de seguridad en un solo archivo PDF (nº 223), para enviarla por WhatsApp, correo, Drive…
//
// Chrome solo deja compartir (Web Share) imágenes, audio, vídeo, texto y PDF: un .zip nunca llega a WhatsApp, se descarga. Por eso
// la copia .zip va DENTRO de un PDF de verdad, como archivo adjunto (/EmbeddedFiles, sin comprimir): al abrirlo se ve una página que
// explica qué es y cómo restaurarla, y cualquier lector de PDF muestra el .zip adjunto. PlanMark lo restaura sacando el .zip de su
// sitio: la 3.ª línea del PDF dice dónde empieza y cuánto mide (`%PlanMark-backup zip=… len=…`).
//
// El PDF se monta con trozos de Blob (el .zip no se copia en memoria), igual que el propio .zip.

const MARK = /%PlanMark-backup zip=(\d+) len=(\d+)/;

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
export function wrapBackupPdf(zip, { title, lines = [], zipName = 'PlanMark-copia.zip' }) {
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

  const head = (zipAt) => `%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n%PlanMark-backup zip=${String(zipAt).padStart(12, '0')} len=${String(zip.size).padStart(12, '0')}\n`;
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
  push(latin1(`7 0 obj\n<< /Type /EmbeddedFile /Subtype /application#2Fzip /Length ${zip.size} /Params << /Size ${zip.size} >> >>\nstream\n`));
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
 * Si `file` es una copia en PDF de PlanMark, devuelve el .zip que lleva dentro (como File); si es un .zip, el mismo archivo.
 * Un PDF cualquiera (un plano) da un error «esperado» (del usuario, no de la app).
 */
export async function unwrapBackup(file) {
  const start = new TextDecoder('latin1').decode(await file.slice(0, 120).arrayBuffer());
  if (!start.startsWith('%PDF')) return file;
  const m = start.match(MARK);
  if (!m) throw Object.assign(new Error(`«${file.name}» es un PDF normal, no una copia de PlanMark`), { expected: true });
  const at = Number(m[1]), len = Number(m[2]);
  const zip = file.slice(at, at + len, 'application/zip');
  const sig = new Uint8Array(await zip.slice(0, 2).arrayBuffer());
  if (zip.size !== len || sig[0] !== 0x50 || sig[1] !== 0x4b) throw Object.assign(new Error(`«${file.name}» está incompleto o dañado`), { expected: true });
  return new File([zip], String(file.name || 'copia').replace(/\.pdf$/i, '.zip'), { type: 'application/zip' });
}

/**
 * Envía un archivo con el menú «Compartir» del sistema (WhatsApp, correo, Drive…). `true` si se envió, `false` si se canceló,
 * `null` si el navegador no puede compartir archivos. Si preparar el archivo tardó y el navegador ya no lo permite sin otro toque
 * (NotAllowedError), lanza ese error para pedir el toque con un botón.
 */
export async function shareFile(file, { title, text } = {}) {
  if (typeof navigator.share !== 'function' || !navigator.canShare?.({ files: [file] })) return null;
  try {
    await navigator.share({ files: [file], title, text });
    return true;
  } catch (err) {
    if (err?.name === 'AbortError') return false;
    throw err;
  }
}
