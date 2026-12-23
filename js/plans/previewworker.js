// Reduce la imagen de un plano al tamaño exacto en que se ve en pantalla, fuera del hilo principal (nº 243): descodificar y
// reducir 16 Mpx en la página la dejaba parada justo al deslizar. Calidad
// media: es la que usa el navegador con la imagen del visor (con la alta las líneas se veían más pálidas y se notaba el cambio).
self.onmessage = async ({ data: { id, blob, width, height } }) => {
  try {
    const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' });
    self.postMessage({ id, bitmap }, [bitmap]);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
