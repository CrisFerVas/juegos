// Documentos de prueba para Especificaciones (nº 289): se crean dentro de la página, con las librerías de la app.
export async function specFiles() {
  const { PDFDocument, StandardFonts, rgb } = await (await import('/js/plans/exportplan.js')).loadPdfLib();
  const { storeZip } = await import('/js/core/zip.js');
  const { buildXlsx } = await import('/js/core/xlsx.js');
  const pdf = async (pages, { scan = null } = {}) => {
    const d = await PDFDocument.create();
    const font = await d.embedFont(StandardFonts.Helvetica);
    for (const [i, lines] of pages.entries()) {
      const p = d.addPage([595, 842]);
      if (scan && i === scan) { // una página escaneada: solo la imagen del texto
        const c = Object.assign(document.createElement('canvas'), { width: 1240, height: 1754 });
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 1240, 1754);
        g.fillStyle = '#000';
        g.font = '34px Arial, sans-serif';
        lines.forEach((t, k) => g.fillText(t, 120, 200 + k * 60));
        const png = await new Promise((r) => c.toBlob(r, 'image/png'));
        p.drawImage(await d.embedPng(await png.arrayBuffer()), { x: 0, y: 0, width: 595, height: 842 });
        continue;
      }
      p.drawText('PROYECTO LINEA 2 - ESPECIFICACION PARTICULAR', { x: 50, y: 810, size: 8, font });
      p.drawText(`Pagina ${i + 1} de ${pages.length}`, { x: 480, y: 30, size: 8, font });
      lines.forEach((t, k) => p.drawText(t, { x: 50, y: 760 - k * 18, size: 11, font, color: rgb(0, 0, 0) }));
    }
    return d.save();
  };
  const filler = (n) => [`${n}.1 Generalidades`, 'El contratista presentará la documentación solicitada por la supervisión antes de iniciar los trabajos', 'y mantendrá un registro actualizado en obra durante toda la ejecución del contrato.'];
  const edi = await pdf([
    ['INDICE', '5.3 Aislamiento de ductos ................ 3', '6.2 Pruebas de estanqueidad ............. 4'],
    filler(4),
    ['5.3 Aislamiento de ductos', 'Los ductos de impulsión llevarán aislamiento de lana de vidrio con un espesor mínimo de 25 mm y', 'barrera de vapor de aluminio. En exteriores el espesor será de 50 mm.', '',
      '5.4 Soportes', 'Los colgadores se fijarán a la losa con una separación máxima de 2,4 m entre ellos.'],
    ['6.2 Pruebas de estanqueidad', 'Cada tramo de ducto se probará a una presión de 1,5 veces la de trabajo durante 30 minutos, con una', 'fuga admisible del 3 %. El protocolo lo firmará la supervisión.'],
    ['7.1 Ruido', 'El nivel sonoro maximo en anden sera de 65 decibeles', 'medido a un metro de la rejilla.'],
    filler(8),
  ], { scan: 4 });
  const xml = (body) => `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  const par = (t, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${t}</w:t></w:r></w:p>`;
  const row = (...c) => `<w:tr>${c.map((t) => `<w:tc>${par(t)}</w:tc>`).join('')}</w:tr>`;
  const docx = storeZip([{ name: 'word/document.xml', data: xml(par('Garantías', 'Heading1') + par('La garantía de los ventiladores será de 24 meses desde la recepción.') + par('Pintura', 'Ttulo1')
    + `<w:tbl>${row('Elemento', 'Color', 'Micras')}${row('Tuberías contra incendio', 'Rojo RAL 3000', '120')}${row('Soportes', 'Gris', '80')}</w:tbl>`) }]);
  const xlsx = await buildXlsx([{ name: 'Ventiladores', columns: [{ header: 'Equipo' }, { header: 'Caudal' }, { header: 'Entrega' }], rows: [['VE-01', 12500, new Date(2027, 2, 15)], ['VE-02', 9800, new Date(2027, 3, 1)], ['VI-07', 4300, null]] }]);
  const b64 = async (x) => {
    const u = new Uint8Array(x instanceof Blob ? await x.arrayBuffer() : x);
    let s = '';
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(s);
  };
  return Promise.all([['EDI Línea 2.pdf', edi], ['Memoria de ventilación.docx', docx], ['Equipos.xlsx', xlsx], ['Detalle.dwg', new Blob(['AC1032'])]].map(async ([name, x]) => ({ name, data: await b64(x) })));
}
