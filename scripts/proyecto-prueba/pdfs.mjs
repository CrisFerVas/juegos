// Planos de prueba en PDF (A1 apaisado, vectoriales y con texto buscable) para el proyecto ficticio.
import { createRequire } from 'node:module';
const { PDFDocument, StandardFonts, rgb, degrees } = createRequire(new URL('../../package.json', import.meta.url))('pdf-lib');
import fs from 'node:fs';

const OUT = process.argv[2] || new URL('./out/pdf', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const MM = 72 / 25.4;
const W = 841 * MM, H = 594 * MM; // A1 apaisado
const BLACK = rgb(0.1, 0.1, 0.12), GREY = rgb(0.55, 0.57, 0.6), LIGHT = rgb(0.85, 0.86, 0.88);
const DISC = {
  A: rgb(0.1, 0.1, 0.12), E: rgb(0.45, 0.25, 0.1), M: rgb(0.0, 0.42, 0.75), IE: rgb(0.8, 0.45, 0.0), IS: rgb(0.0, 0.55, 0.35),
};

// Edificio: 5 ejes en X (A–E) y 4 en Y (1–4); 36 × 24 m a 1:100 → 360 × 240 mm en el papel
const OX = 90 * MM, OY = 120 * MM, S = 10 * MM; // 1 m = 10 mm (1:100)
const AX = [0, 9, 18, 27, 36], AY = [0, 8, 16, 24];
const P = (x, y) => [OX + x * S, OY + y * S];

async function plan({ file, code, title, disc, variant = 0, rotate = 0, pages = 1, extra }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${code} ${title}`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let pg = 1; pg <= pages; pg++) {
    const page = pdf.addPage([W, H]);
    if (rotate) page.setRotation(degrees(rotate));
    const c = DISC[disc];
    const line = (x1, y1, x2, y2, t = 1, color = BLACK, dash) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color, dashArray: dash });
    const text = (s, x, y, size = 10, f = font, color = BLACK) => page.drawText(s, { x, y, size, font: f, color });
    const ctext = (s, x, y, size = 10, f = font, color = BLACK) => text(s, x - f.widthOfTextAtSize(s, size) / 2, y - size / 3, size, f, color);
    // Marco y cajetín
    page.drawRectangle({ x: 20 * MM, y: 20 * MM, width: W - 40 * MM, height: H - 40 * MM, borderColor: BLACK, borderWidth: 2 });
    const bx = W - 200 * MM, by = 20 * MM;
    page.drawRectangle({ x: bx, y: by, width: 180 * MM, height: 70 * MM, borderColor: BLACK, borderWidth: 1.5 });
    text('TORRE EMPRESARIAL MIRAFLORES (PRUEBA)', bx + 6 * MM, by + 58 * MM, 13, bold);
    text('Av. José Pardo 845, Miraflores, Lima', bx + 6 * MM, by + 51 * MM, 10);
    text(`${code}  ${title}${pages > 1 ? `  (hoja ${pg} de ${pages})` : ''}`, bx + 6 * MM, by + 38 * MM, 15, bold, c);
    text(`ESCALA 1:100   ·   FORMATO A1   ·   ${variant ? 'REVISIÓN B' : 'REVISIÓN A'}`, bx + 6 * MM, by + 26 * MM, 10);
    text('Proyecto de prueba generado para PlanMark. No válido para construcción.', bx + 6 * MM, by + 14 * MM, 8, font, GREY);
    text('Dibujó: Equipo de pruebas · Revisó: Jefatura de proyecto', bx + 6 * MM, by + 7 * MM, 8, font, GREY);
    // Ejes
    for (const [i, x] of AX.entries()) {
      const [px] = P(x, 0);
      line(px, OY - 18 * MM, px, OY + 24 * S + 18 * MM, 0.5, GREY, [6, 4]);
      page.drawCircle({ x: px, y: OY + 24 * S + 24 * MM, size: 5 * MM, borderColor: GREY, borderWidth: 1 });
      ctext('ABCDE'[i], px, OY + 24 * S + 24 * MM, 12, bold, GREY);
    }
    for (const [i, y] of AY.entries()) {
      const [, py] = P(0, y);
      line(OX - 18 * MM, py, OX + 36 * S + 18 * MM, py, 0.5, GREY, [6, 4]);
      page.drawCircle({ x: OX - 24 * MM, y: py, size: 5 * MM, borderColor: GREY, borderWidth: 1 });
      ctext(String(i + 1), OX - 24 * MM, py, 12, bold, GREY);
    }
    // Cotas generales
    text('36,00 m', OX + 18 * S - 8 * MM, OY - 30 * MM, 10, bold, GREY);
    text('24,00 m', OX + 36 * S + 30 * MM, OY + 12 * S, 10, bold, GREY);
    // Muros (arquitectura de base en gris para las especialidades)
    const wall = disc === 'A' ? 3 : 1.2, wc = disc === 'A' ? BLACK : LIGHT;
    const walls = [
      [0, 0, 36, 0], [36, 0, 36, 24], [36, 24, 0, 24], [0, 24, 0, 0],
      [9, 0, 9, 16], [18, 0, 18, 8], [27, 0, 27, 24], [0, 16, 27, 16], [18, 8, 27, 8],
      [variant ? 13 : 14, 16, variant ? 13 : 14, 24], [27, 12, 36, 12],
    ];
    for (const [x1, y1, x2, y2] of walls) line(...P(x1, y1), ...P(x2, y2), wall, wc);
    // Columnas
    for (const x of AX) for (const y of AY) {
      const [px, py] = P(x, y);
      page.drawRectangle({ x: px - 3 * MM, y: py - 3 * MM, width: 6 * MM, height: 6 * MM, color: disc === 'E' ? c : disc === 'A' ? BLACK : LIGHT });
    }
    // Ambientes
    const rooms = [
      ['RECEPCIÓN', 4.5, 8], ['SALA DE REUNIONES', 13.5, 4], ['OFICINA GERENCIA', 22.5, 4], ['OFICINA ABIERTA', 13.5, 12],
      ['ARCHIVO', 22.5, 12], ['SS.HH. VARONES', 6.5, 20], ['SS.HH. DAMAS', 20.5, 20], ['CUARTO TÉCNICO', 31.5, 6], ['SALA DE MÁQUINAS', 31.5, 18],
    ];
    for (const [n, x, y] of rooms) ctext(n, ...P(x, y), 11, disc === 'A' ? bold : font, disc === 'A' ? BLACK : GREY);
    if (variant && disc === 'A') ctext('DEPÓSITO (NUEVO)', ...P(10.5, 21), 10, bold, rgb(0.8, 0.1, 0.1));
    extra?.({ page, line, text, ctext, c, bold, font, pg });
  }
  fs.writeFileSync(`${OUT}/${file}`, await pdf.save());
}

const equip = (ctx, name, x, y, w = 2.4, h = 1.4) => {
  const [px, py] = P(x, y);
  ctx.page.drawRectangle({ x: px - (w * S) / 2, y: py - (h * S) / 2, width: w * S, height: h * S, borderColor: ctx.c, borderWidth: 1.6, color: rgb(1, 1, 1) });
  ctx.ctext(name, px, py, 9, ctx.bold, ctx.c);
};

await plan({ file: 'A-101 Planta sotano.pdf', code: 'A-101', title: 'PLANTA SÓTANO', disc: 'A', extra: (k) => {
  for (let i = 0; i < 8; i++) k.page.drawRectangle({ x: P(1 + i * 3, 1)[0], y: P(0, 1)[1], width: 2.5 * S, height: 5 * S, borderColor: GREY, borderWidth: 0.8 });
  k.ctext('ESTACIONAMIENTO E-01 A E-08', ...P(12, 7), 10, k.bold);
} });
await plan({ file: 'A-102 Planta baja.pdf', code: 'A-102', title: 'PLANTA BAJA', disc: 'A' });
await plan({ file: 'A-103 Planta tipica rev A.pdf', code: 'A-103', title: 'PLANTA TÍPICA', disc: 'A' });
await plan({ file: 'A-103 Planta tipica rev B.pdf', code: 'A-103', title: 'PLANTA TÍPICA', disc: 'A', variant: 1 });
await plan({ file: 'E-201 Cimentacion.pdf', code: 'E-201', title: 'CIMENTACIÓN', disc: 'E', extra: (k) => {
  for (const x of AX) for (const y of AY) { const [px, py] = P(x, y); k.page.drawRectangle({ x: px - 9 * MM, y: py - 9 * MM, width: 18 * MM, height: 18 * MM, borderColor: k.c, borderWidth: 1 }); }
  k.ctext('ZAPATA Z-1 1,80 x 1,80 m', ...P(4.5, 1.5), 9, k.bold, k.c); k.ctext('VIGA DE CIMENTACIÓN VC-1 0,40 x 0,80', ...P(18, 12), 9, k.bold, k.c);
} });
await plan({ file: 'E-202 Losa nivel 1 (girado).pdf', code: 'E-202', title: 'LOSA ALIGERADA NIVEL 1', disc: 'E', rotate: 90, extra: (k) => {
  for (let x = 1; x < 36; x += 1.5) k.line(...P(x, 0.4), ...P(x, 7.6), 0.4, k.c);
  k.ctext('LOSA ALIGERADA e = 0,20 m', ...P(13.5, 12), 11, k.bold, k.c); k.ctext('VIGA V-101 0,30 x 0,60', ...P(18, 16.6), 9, k.bold, k.c);
} });
const hvac = (k) => {
  // Ducto principal y ramales
  const duct = (x1, y1, x2, y2, label) => {
    k.line(...P(x1, y1), ...P(x2, y2), 9, k.c);
    k.line(...P(x1, y1), ...P(x2, y2), 6.5, rgb(1, 1, 1));
    if (label) k.ctext(label, (P(x1, y1)[0] + P(x2, y2)[0]) / 2, (P(x1, y1)[1] + P(x2, y2)[1]) / 2 + 7 * MM, 8, k.bold, k.c);
  };
  duct(31.5, 18, 31.5, 12, 'DUCTO 600x300'); duct(31.5, 12, 4, 12, 'DUCTO 500x250'); duct(13.5, 12, 13.5, 4, 'DUCTO 300x200'); duct(22.5, 12, 22.5, 4, 'DUCTO 300x200');
  equip(k, k.pg === 2 ? 'UMA-02' : 'UMA-01', 31.5, 19.5, 3.2, 2); equip(k, 'VEX-02', 33, 6, 2, 1.4);
  for (const [x, y] of [[4, 12], [9, 12], [13.5, 4], [22.5, 4], [18, 12]]) { const [px, py] = P(x, y); k.page.drawRectangle({ x: px - 6, y: py - 6, width: 12, height: 12, borderColor: k.c, borderWidth: 1.2 }); }
  k.ctext('DIFUSOR D-1 (5 und.)', ...P(9, 13.5), 8, k.font, k.c);
};
await plan({ file: 'M-301 Ventilacion sotano.pdf', code: 'M-301', title: 'VENTILACIÓN SÓTANO', disc: 'M', extra: hvac });
await plan({ file: 'M-302 Climatizacion planta tipica (2 hojas).pdf', code: 'M-302', title: 'CLIMATIZACIÓN PLANTA TÍPICA', disc: 'M', pages: 2, extra: hvac });
await plan({ file: 'IE-401 Alumbrado y tomacorrientes.pdf', code: 'IE-401', title: 'ALUMBRADO Y TOMACORRIENTES', disc: 'IE', extra: (k) => {
  for (let x = 2; x < 36; x += 4) for (let y = 2; y < 24; y += 4) { const [px, py] = P(x, y); k.page.drawCircle({ x: px, y: py, size: 2.4 * MM, borderColor: k.c, borderWidth: 1.2 }); }
  equip(k, 'TABLERO TG-1', 31.5, 4, 2.6, 1.2); equip(k, 'TD-01', 13.5, 15, 1.8, 1);
  k.ctext('CIRCUITO C-1 ALUMBRADO', ...P(13.5, 9.5), 8, k.bold, k.c);
} });
await plan({ file: 'IS-501 Agua fria y caliente.pdf', code: 'IS-501', title: 'AGUA FRÍA Y CALIENTE', disc: 'IS', extra: (k) => {
  k.line(...P(36, 22), ...P(2, 22), 2, k.c); k.line(...P(6.5, 22), ...P(6.5, 17), 2, k.c); k.line(...P(20.5, 22), ...P(20.5, 17), 2, k.c);
  k.line(...P(36, 21), ...P(3, 21), 2, rgb(0.85, 0.15, 0.15), [8, 4]);
  equip(k, 'TERMA T-01', 33, 21, 2, 1.2); k.ctext('TUBERÍA PVC Ø 3/4"', ...P(14, 22.8), 8, k.bold, k.c);
} });
await plan({ file: 'A-104 Azotea (anulado).pdf', code: 'A-104', title: 'AZOTEA (ANULADO)', disc: 'A' });
// Ficha técnica (adjunto)
{
  const pdf = await PDFDocument.create();
  const f = await pdf.embedFont(StandardFonts.HelveticaBold), r = await pdf.embedFont(StandardFonts.Helvetica);
  const p = pdf.addPage([595, 842]);
  p.drawText('FICHA TÉCNICA · UMA-01', { x: 50, y: 780, size: 20, font: f });
  ['Caudal: 12 000 m3/h', 'Presión estática: 450 Pa', 'Motor: 7,5 kW · 380 V', 'Filtros: G4 + F7', 'Peso: 980 kg'].forEach((t, i) => p.drawText(t, { x: 50, y: 730 - i * 24, size: 13, font: r }));
  fs.writeFileSync(`${OUT}/Ficha tecnica UMA-01.pdf`, await pdf.save());
}
console.log(fs.readdirSync(OUT));
