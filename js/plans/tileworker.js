// Descomprime una vez la imagen completa de un plano, fuera de la página, y entrega los cuadros que se le piden (nº 262, tiles.js).
let full = null;
self.onmessage = async ({ data: { blob, tile } }) => {
  try {
    if (blob) {
      full = await createImageBitmap(blob);
      self.postMessage({ width: full.width, height: full.height });
    } else if (full) {
      const bitmap = await createImageBitmap(full, tile.x, tile.y, tile.w, tile.h);
      self.postMessage({ key: tile.key, bitmap }, [bitmap]);
    }
  } catch (err) {
    self.postMessage({ key: tile?.key, error: String(err?.message || err) });
  }
};
