// Códigos QR en SVG (verificación en dos pasos). La librería va en vendor/ y funciona sin conexión.
/** Código QR (SVG) de un texto. La librería va en vendor/ (funciona sin conexión). */
export async function qrSvg(text, alt) {
  const { default: qrcode } = await import(new URL('../../vendor/qrcode/qrcode.mjs', import.meta.url).href);
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt });
}
