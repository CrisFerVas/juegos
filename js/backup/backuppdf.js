// Leer las copias de seguridad que van dentro de un PDF (nº 223-224). Hasta la v304 la app las creaba para poder compartirlas; ya no se
// comparte nada (nº 299), pero las que el usuario tenga guardadas se siguen restaurando.
//
// La 3.ª línea del PDF dice dónde empieza el .zip y cuánto mide (`%PlanMark-backup zip=… len=…`); si la copia va en varias partes, también
// cuál es (`part=1/5 id=…`), y se restauran eligiéndolas juntas.

const MARK = /%PlanMark-backup zip=(\d+) len=(\d+)(?: part=(\d+)\/(\d+) id=(\w+))?/;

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
 * De las copias en PDF de PlanMark saca el .zip que llevan dentro (como File); un .zip queda igual. Un PDF cualquiera (un plano) da un
 * error «esperado» (del usuario, no de la app). Las partes de una copia partida (nº 224) se unen en un solo .zip. Si falta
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
