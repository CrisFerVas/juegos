// ZIP sin compresión (método «store»), común a la copia de seguridad (backup/devicebackup.js), a las fotos de los equipos
// (views/equipment.js), que lo montan con trozos de Blob (`blobZip`), y a los libros de Excel (.xlsx, zip de XML; core/xlsx.js).

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 de unos bytes en memoria. */
function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Fecha y hora en el formato de MS-DOS que usan las cabeceras del zip. */
function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const enc = new TextEncoder();

/** Zip pequeño en memoria: `entries` = [{ name, data: texto | Uint8Array }]. Devuelve un Blob. */
export function storeZip(entries, type = 'application/zip') {
  const { time, date } = dosTime(new Date());
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const name = enc.encode(e.name);
    const crc = crc32Bytes(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nombres en UTF-8
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(cd.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, p) => a + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type });
}

/** CRC-32 de un Blob leyéndolo por partes. */
async function crc32Blob(blob, onChunk) {
  let crc = 0xffffffff;
  const reader = blob.stream().getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    for (let i = 0; i < value.length; i++) crc = CRC_TABLE[(crc ^ value[i]) & 0xff] ^ (crc >>> 8);
    onChunk?.(value.length);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Zip de archivos grandes sin cargarlos en memoria: `entries` = [{ name, blob }] (las carpetas van en el nombre, «A/B/c.jpg»).
 * `onProgress(i, total, fracción)`. Límite 4 GB (sin zip64). Devuelve un Blob hecho de trozos de los originales.
 */
export async function blobZip(entries, onProgress = () => {}) {
  const total = entries.reduce((a, e) => a + e.blob.size, 0) || 1;
  if (total > 3.9 * 1024 ** 3) throw new Error('El archivo supera 4 GB');
  const { time, date } = dosTime(new Date());
  const parts = [];
  const central = [];
  let offset = 0;
  let done = 0;
  for (const [i, e] of entries.entries()) {
    onProgress(i, entries.length, done / total);
    const crc = await crc32Blob(e.blob, (n) => (done += n));
    const name = enc.encode(e.name);
    const size = e.blob.size;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nombres en UTF-8
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, e.blob);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(cd.buffer, name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((a, p) => a + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  onProgress(entries.length, entries.length, 1);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

// ---------- Leer un .zip (modelos 3D, .docx y .xlsx) ----------
/** Entradas de un .zip leyendo su directorio central: [{ name, method, csize, usize, off }]. */
export async function zipEntries(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) {
    eocd = i;
    break;
  }
  if (eocd < 0) throw new Error('El archivo .zip no es válido');
  const n = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const out = [];
  let p = 0;
  for (let k = 0; k < n && p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50; k++) {
    const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    out.push({
      name: new TextDecoder().decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl)), method: cd.getUint16(p + 10, true),
      csize: cd.getUint32(p + 20, true), usize: cd.getUint32(p + 24, true), off: cd.getUint32(p + 42, true),
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}
/** Contenido de una entrada de `zipEntries`, descomprimido. */
export async function zipEntryBlob(blob, e) {
  const head = new DataView(await blob.slice(e.off, e.off + 30).arrayBuffer());
  const start = e.off + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = blob.slice(start, start + e.csize);
  if (e.method === 0) return data;
  if (e.method === 8) return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  throw new Error('El .zip usa una compresión que no se puede leer (guárdalo con «deflate»)');
}
