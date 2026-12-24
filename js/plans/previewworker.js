// Reduce la imagen de un plano a lo justo para verla entera en pantalla, fuera del hilo principal (nº 243): descodificar y
// reducir 16 Mpx en la página la dejaba parada justo al deslizar. Calidad
// media: es la que usa el navegador con la imagen del visor (con la alta las líneas se veían más pálidas y se notaba el cambio).
// Después devuelve la misma vista ya comprimida (`view`), para guardarla y abrir el plano al instante la próxima vez (nº 256).
self.onmessage = async ({ data: { id, blob, width, height } }) => {
  try {
    const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' });
    let copy = null;
    if (self.OffscreenCanvas) {
      copy = new OffscreenCanvas(width, height);
      copy.getContext('2d').drawImage(bitmap, 0, 0);
    }
    self.postMessage({ id, bitmap }, [bitmap]);
    const view = await copy?.convertToBlob({ type: 'image/webp', quality: 0.92 }).catch(() => null);
    if (view) self.postMessage({ id, view });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
