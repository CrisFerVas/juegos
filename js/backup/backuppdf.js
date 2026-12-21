// Copia de seguridad en un solo archivo PDF (nº 223), para enviarla por WhatsApp, correo, Drive…
//
// Chrome solo deja compartir (Web Share) imágenes, audio, vídeo, texto y PDF: un .zip nunca llega a WhatsApp, se descarga. Por eso
// la copia .zip va DENTRO de un PDF de verdad, como archivo adjunto (/EmbeddedFiles, sin comprimir): al abrirlo se ve una página que
// explica qué es y cómo restaurarla, y cualquier lector de PDF muestra el .zip adjunto. PlanMark lo restaura sacando el .zip de su
// sitio: la 3.ª línea del PDF dice dónde empieza y cuánto mide (`%PlanMark-backup zip=… len=…`).
//
// El PDF se monta con trozos de Blob (el .zip no se copia en memoria), igual que el propio .zip.
//
// Chrome no deja compartir más de 50 MB de una vez (lo rechaza con «Permission denied», nº 224): una copia mayor se parte en
// varios PDF (`part=1/5 id=…` en la misma línea) que se envían uno a uno y se restauran eligiéndolos juntos.

const MARK = /%PlanMark-backup zip=(\d+) len=(\d+)(?: part=(\d+)\/(\d+) id=(\w+))?/;
/** Lo más que Chrome deja compartir de una vez (suma de los archivos). */
export const SHARE_MAX = 50 * 1024 * 1024;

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
export function backupPdfParts(zip, opts, max = self.__PLANMARK_SHARE_MAX || SHARE_MAX) {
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

/** Datos de la línea de PlanMark de un PDF: `null` si no es PDF; `{}` si es un PDF cualquiera. */
async function pdfMark(file) {
  const start = new TextDecoder('latin1').decode(await file.slice(0, 160).arrayBuffer());
  if (!start.startsWith('%PDF')) return null;
  const m = start.match(MARK);
  if (!m) return {};
  return { at: Number(m[1]), len: Number(m[2]), n: m[3] ? Number(m[3]) : 0, of: m[4] ? Number(m[4]) : 0, id: m[5] };
}
const userError = (msg) => Object.assign(new Error(msg), { expected: true });
const isZipStart = async (blob) => {
  const sig = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  return sig[0] === 0x50 && sig[1] === 0x4b;
};

/**
 * Si `file` es una copia en PDF de PlanMark, devuelve el .zip que lleva dentro (como File); si es un .zip, el mismo archivo.
 * Un PDF cualquiera (un plano) da un error «esperado» (del usuario, no de la app).
 */
export async function unwrapBackup(file) {
  const [zip] = await unwrapBackups([file]);
  return zip;
}

/**
 * Como `unwrapBackup` para varios archivos a la vez: las partes de una copia partida (nº 224) se unen en un solo .zip. Si falta
 * alguna parte, error «esperado» que dice cuál.
 */
export async function unwrapBackups(list) {
  const out = [];
  const groups = new Map();
  for (const file of list) {
    const m = await pdfMark(file);
    if (!m) {
      out.push(file);
      continue;
    }
    if (m.at == null) throw userError(`«${file.name}» es un PDF normal, no una copia de PlanMark`);
    const data = file.slice(m.at, m.at + m.len);
    if (data.size !== m.len) throw userError(`«${file.name}» está incompleto o dañado`);
    const name = String(file.name || 'copia').replace(/(-parte\d+de\d+)?\.pdf$/i, '.zip');
    if (!m.of) {
      if (!(await isZipStart(data))) throw userError(`«${file.name}» está incompleto o dañado`);
      out.push(new File([data], name, { type: 'application/zip' }));
      continue;
    }
    if (!groups.has(m.id)) groups.set(m.id, { of: m.of, name, parts: new Map() });
    groups.get(m.id).parts.set(m.n, data);
  }
  for (const g of groups.values()) {
    const missing = [];
    for (let n = 1; n <= g.of; n++) if (!g.parts.has(n)) missing.push(n);
    if (missing.length) {
      throw userError(`La copia va en ${g.of} partes y ${missing.length > 1 ? `faltan las partes ${missing.join(', ')}` : `falta la parte ${missing[0]}`}: elige las ${g.of} juntas`);
    }
    const zip = new Blob([...Array(g.of)].map((_, i) => g.parts.get(i + 1)), { type: 'application/zip' });
    if (!(await isZipStart(zip))) throw userError(`La copia «${g.name}» está dañada`);
    out.push(new File([zip], g.name, { type: 'application/zip' }));
  }
  return out;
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
