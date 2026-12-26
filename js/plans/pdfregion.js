// Dibujar solo lo que se ve de un plano PDF (nº 257). Un plano de climatización son cientos de miles de trazos: una sola vez se anota
// qué parte de la hoja ocupa cada uno (`recordedBBoxes` de pdf.js, 4 bytes por trazo) y después solo se dibujan los de la zona
// visible. Sin nada del navegador que falte en un worker: lo usan la página (hires.js) y sharpworker.js.

/** Anota la zona de cada trazo dibujando la hoja en pequeño en `canvas(ancho, alto)`. Queda en `page.recordedBBoxes`. Devuelve la tarea de dibujo. */
export function recordMap(page, canvas) {
  const vp1 = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 1000 / Math.max(vp1.width, vp1.height) });
  return page.render({ canvas: canvas(Math.ceil(viewport.width), Math.ceil(viewport.height)), viewport, recordOperations: true });
}

const pipe = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer();
/** El mapa comprimido, para guardarlo en el dispositivo (`v`: versión de pdf.js, que podría numerar los trazos de otro modo). null si no se puede. */
export async function packMap(buffer, v) {
  if (!buffer?.byteLength || typeof CompressionStream !== 'function') return null;
  return pipe(buffer, new CompressionStream('gzip')).then((gz) => ({ v, n: buffer.byteLength, gz }), () => null);
}
/** El mapa guardado, o null si falta, es de otra versión de pdf.js o está dañado (se vuelve a hacer). */
export async function unpackMap(map, v) {
  if (map?.v !== v || !map.gz) return null;
  const buffer = await pipe(map.gz, new DecompressionStream('gzip')).catch(() => null);
  return buffer?.byteLength && buffer.byteLength === map.n ? buffer : null;
}

/**
 * Filtro para `page.render`: solo los trazos que tocan la zona [x0, y0, x1, y1] (0-1 de la hoja). `buffer`: el mapa; cada trazo son
 * cuatro bytes (izquierda, arriba, derecha, abajo, en 1/256 de la hoja). undefined si aún no hay mapa.
 */
export function boxFilter(buffer, x0, y0, x1, y1) {
  if (!buffer) return undefined;
  const b = new Uint8Array(buffer);
  // un paso de margen para los trazos finos del borde
  const left = x0 * 256 - 1, top = y0 * 256 - 1, right = x1 * 256 + 1, bottom = y1 * 256 + 1;
  return (i) => {
    const o = i * 4;
    if (b[o] > b[o + 2]) return false; // no pinta nada
    return b[o] <= right && b[o + 2] + 1 >= left && b[o + 1] <= bottom && b[o + 3] + 1 >= top;
  };
}
