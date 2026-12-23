// Planos del edificio de ejemplo (nº 240): una planta por piso, en un PDF vectorial A2 a escala 1:75, dibujada con los mismos elementos que
// el modelo 3D (samplebuilding.js). Corte a 1,20 m: muros y pilares rellenos, mobiliario fino e instalaciones de techo en color.
import { cross } from './ifcgen.js';

const PT = 72 / 25.4; // puntos por milímetro
const PAGE = [594 * PT, 420 * PT]; // A2 apaisado
export const PLAN_SCALE = 75;
const K = (1000 / PLAN_SCALE) * PT; // puntos por metro
const CUT = 1.2;

/** Contorno en planta de un sólido (envolvente convexa de sus vértices) y sus alturas. */
function outline(s) {
  let pts = [];
  if (s.cyl) {
    const d = s.p1.map((v, i) => v - s.p0[i]), len = Math.hypot(...d);
    const w = d.map((v) => v / len);
    const a = cross(w, Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]), al = Math.hypot(...a);
    const u = a.map((v) => v / al), v = cross(w, u);
    for (const p of [s.p0, s.p1]) for (let i = 0; i < 16; i++) {
      const t = (i / 16) * 2 * Math.PI;
      pts.push(p.map((c, k) => c + s.r * (Math.cos(t) * u[k] + Math.sin(t) * v[k])));
    }
  } else {
    const w = cross(s.u, s.v);
    for (const [a, b] of s.pts) for (const h of [0, s.depth]) pts.push(s.o.map((c, k) => c + a * s.u[k] + b * s.v[k] + h * w[k]));
  }
  const zs = pts.map((p) => p[2]);
  pts = [...new Map(pts.map((p) => [`${p[0].toFixed(4)},${p[1].toFixed(4)}`, p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && (out.at(-1)[0] - out.at(-2)[0]) * (p[1] - out.at(-2)[1]) - (out.at(-1)[1] - out.at(-2)[1]) * (p[0] - out.at(-2)[0]) <= 1e-9) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return { hull: [...half(pts), ...half([...pts].reverse())], z: [Math.min(...zs), Math.max(...zs)] };
}

/** Recorta un polígono convexo a un rectángulo (lo que sigue fuera de la hoja: muros y rampa del sótano). */
function clip(pts, [x0, y0, x1, y1]) {
  for (const [k, lim, sign] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const out = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length], a = (p[k] - lim) * sign, b = (q[k] - lim) * sign;
      if (a >= 0) out.push(p);
      if (a >= 0 !== b >= 0) out.push(p.map((v, j) => v + ((q[j] - v) * a) / (a - b)));
    });
    pts = out;
  }
  return pts;
}

// Capas de abajo arriba: relleno, trazo y grosor (pt). `legend`: nombre en la leyenda
const LAYERS = [
  { id: 'slab', line: '#9aa3ad', w: 0.5 },
  { id: 'furniture', line: '#aeb6bf', w: 0.4, fill: '#ffffff', legend: 'Mobiliario' },
  { id: 'stairs', line: '#6b7480', w: 0.5, fill: '#ffffff' },
  { id: 'plant', line: '#6f9a6a', w: 0.5, fill: '#eaf3e8' },
  { id: 'glass', line: '#4b6f8f', w: 0.6, fill: '#dbe9f3', legend: 'Fachada y mamparas' },
  { id: 'cut', line: '#1c232b', w: 0.9, fill: '#5a636d', legend: 'Muros y pilares' },
  { id: 'equipment', line: '#33404d', w: 0.8, fill: '#e4e8ec', legend: 'Equipos' },
  { id: 'pipe', line: '#c62828', w: 0.7, fill: '#c62828', legend: 'Contra incendios' },
  { id: 'water', line: '#00796b', w: 0.7, fill: '#80cbc4', legend: 'Agua' },
  { id: 'return', line: '#558b2f', w: 0.8, fill: '#dcedc8', legend: 'Ducto de retorno' },
  { id: 'supply', line: '#1565c0', w: 0.9, fill: '#d6e6f8', legend: 'Ducto de impulsión' },
  { id: 'vav', line: '#0d3c78', w: 0.9, fill: '#90b8e6', legend: 'Caja VAV' },
  { id: 'terminal', line: '#1565c0', w: 0.7, fill: '#ffffff', legend: 'Difusores y rejillas' },
  { id: 'tray', line: '#e08600', w: 0.7, fill: '#ffe3b3', legend: 'Bandeja eléctrica' },
  { id: 'light', line: '#a08a2c', w: 0.5, fill: '#fff8d6', legend: 'Luminarias' },
];
const BY_IFC = {
  IFCFURNITURE: 'furniture', IFCBUILDINGELEMENTPROXY: 'furniture', IFCSTAIR: 'stairs', IFCRAILING: 'stairs', IFCRAMP: 'stairs', IFCTRANSPORTELEMENT: 'stairs',
  IFCGEOGRAPHICELEMENT: 'plant', IFCCURTAINWALL: 'glass', IFCDOOR: 'glass', IFCWALL: 'cut', IFCCOLUMN: 'cut', IFCDUCTSEGMENT: 'supply', IFCAIRTERMINALBOX: 'vav',
  IFCAIRTERMINAL: 'terminal', IFCCABLECARRIERSEGMENT: 'tray', IFCLIGHTFIXTURE: 'light', IFCFIRESUPPRESSIONTERMINAL: 'pipe',
};
function layerOf(e) {
  if (e.ifc === 'IFCSLAB') return /^Forjado/.test(e.name) ? 'slab' : '';
  if (e.ifc === 'IFCWALL' && /Mampara/.test(e.name)) return 'glass';
  if (e.ifc === 'IFCDUCTSEGMENT' && /retorno/i.test(e.name)) return 'return';
  if (e.ifc === 'IFCPIPESEGMENT') return /incendios/.test(e.group) ? 'pipe' : 'water';
  return BY_IFC[e.ifc] || (/TANK|PUMP|EQUIPMENT|CHILLER|TOWER|GENERATOR|BOARD/.test(e.ifc) ? 'equipment' : '');
}
/** Rótulo de un elemento en el plano: equipos, cajas y sección de los ductos. */
function labelOf(e) {
  if (e.ifc === 'IFCDUCTSEGMENT') return (/\d+ × \d+/.exec(e.type) || [''])[0].replace(/ /g, '');
  if (['IFCAIRTERMINALBOX', 'IFCUNITARYEQUIPMENT', 'IFCCHILLER', 'IFCCOOLINGTOWER'].includes(e.ifc)) return (/[A-Z]+-\d+/.exec(e.name) || [''])[0];
  return { IFCELECTRICGENERATOR: 'Grupo electrógeno', IFCELECTRICDISTRIBUTIONBOARD: 'CE', IFCTANK: e.name.replace('Depósito de agua', 'Agua'), IFCPUMP: e.storey === 'Sótano 1' ? 'Bombas contra incendios' : '' }[e.ifc] || '';
}

/**
 * PDF con una página por piso. `building` = { elements, levels: [{ name, z, h }], gx, gy }. Devuelve { blob, plans: [{ name, storey, z, m }] }
 * en el orden de las páginas.
 */
export async function buildingPlansPdf(PDFLib, { elements, levels, gx, gy }) {
  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
  const color = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = color('#1c232b'), soft = color('#6b7480'), navy = color('#0a2351');
  const [PW, PH] = PAGE, STRIP = 92; // cajetín abajo
  const W = gx.at(-1), D = gy.at(-1);
  const ox = (PW - W * K) / 2, oy = STRIP + (PH - STRIP - D * K) / 2 - 10; // origen del edificio (pt, desde abajo a la izquierda)
  const px = (x) => ox + x * K, py = (y) => oy + y * K;
  const items = elements.map((e) => ({ e, layer: layerOf(e), parts: (e.parts || [{ s: e.solid }]).map((p) => outline(p.s)) })).filter((i) => i.layer);
  const plans = [];

  levels.forEach((lv, n) => {
    const page = pdf.addPage(PAGE);
    const text = (t, x, y, size, { f = font, c = ink, center = false, rotate = 0 } = {}) => {
      const w = f.widthOfTextAtSize(t, size);
      page.drawText(t, { x: center && !rotate ? x - w / 2 : center ? x + size * 0.35 : x, y: rotate && center ? y - w / 2 : center ? y - size * 0.35 : y, size, font: f, color: c, rotate: degrees(rotate) });
    };
    const line = (x0, y0, x1, y1, w = 0.4, c = soft, dash) => page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: w, color: c, ...(dash ? { dashArray: dash } : {}) });
    const top = lv.z + lv.h, cut = lv.z + CUT;
    const paths = Object.fromEntries(LAYERS.map((l) => [l.id, []]));
    const labels = [];
    for (const { e, layer, parts } of items) {
      const own = e.storey === lv.name;
      for (const { hull, z } of parts) {
        // Lo de este piso y lo que lo atraviesa (montantes, ascensores)
        if (!(own ? z[1] > lv.z - 0.5 && z[0] < top : z[0] < cut && z[1] > cut && layer !== 'cut' && layer !== 'glass')) continue;
        const pts = clip(hull.map((p) => [px(p[0]), py(p[1])]), [30, STRIP + 10, PW - 30, PH - 30]);
        if (pts.length < 3) continue;
        paths[layer].push(`M${pts.map(([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`).join('L')}Z`); // drawSvgPath lleva la Y hacia abajo
      }
      const text = own && labelOf(e);
      if (text) {
        const xs = parts[0].hull.map((p) => p[0]), ys = parts[0].hull.map((p) => p[1]);
        const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
        labels.push([text, (Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2, h > w * 1.5 ? 90 : 0]);
      }
    }
    // Ejes y cotas
    gx.forEach((x, i) => {
      line(px(x), py(0) - 40, px(x), py(D) + 40, 0.35, soft, [10, 3, 2, 3]);
      page.drawCircle({ x: px(x), y: py(D) + 51, size: 11, borderColor: ink, borderWidth: 0.8 });
      text(String.fromCharCode(65 + i), px(x), py(D) + 51, 11, { f: bold, center: true });
      if (i) text((x - gx[i - 1]).toFixed(2).replace('.', ','), (px(x) + px(gx[i - 1])) / 2, py(0) - 31, 8, { center: true });
      line(px(x) - 3, py(0) - 41, px(x) + 3, py(0) - 35, 0.8, ink);
    });
    line(px(0), py(0) - 38, px(W), py(0) - 38, 0.5, ink);
    gy.forEach((y, i) => {
      line(px(0) - 40, py(y), px(W) + 40, py(y), 0.35, soft, [10, 3, 2, 3]);
      page.drawCircle({ x: px(0) - 51, y: py(y), size: 11, borderColor: ink, borderWidth: 0.8 });
      text(String(i + 1), px(0) - 51, py(y), 11, { f: bold, center: true });
      if (i) text((y - gy[i - 1]).toFixed(2).replace('.', ','), px(W) + 31, (py(y) + py(gy[i - 1])) / 2, 8, { center: true, rotate: 90 });
      line(px(W) + 35, py(y) - 3, px(W) + 41, py(y) + 3, 0.8, ink);
    });
    line(px(W) + 38, py(0), px(W) + 38, py(D), 0.5, ink);
    for (const l of LAYERS) if (paths[l.id].length) {
      page.drawSvgPath(paths[l.id].join(''), { x: 0, y: 0, borderColor: color(l.line), borderWidth: l.w, ...(l.fill ? { color: color(l.fill) } : {}) });
    }
    for (const [t, x, y, rotate] of labels) {
      const w = bold.widthOfTextAtSize(t, 7) + 4;
      page.drawRectangle({ x: px(x) - (rotate ? 4.5 : w / 2), y: py(y) - (rotate ? w / 2 : 4.5), width: rotate ? 9 : w, height: rotate ? w : 9, color: rgb(1, 1, 1), opacity: 0.85 });
      text(t, px(x), py(y), 7, { f: bold, center: true, rotate, c: navy });
    }
    // Marco, leyenda y cajetín
    page.drawRectangle({ x: 20, y: 20, width: PW - 40, height: PH - 40, borderColor: ink, borderWidth: 1.2 });
    line(20, STRIP, PW - 20, STRIP, 1.2, ink);
    const code = n ? `IM-${String(n - 1).padStart(2, '0')}` : 'IM-S1';
    const used = LAYERS.filter((l) => l.legend && paths[l.id].length);
    used.forEach((l, i) => {
      const x = 36 + Math.floor(i / 3) * 150, y = STRIP - 24 - (i % 3) * 18;
      page.drawRectangle({ x, y, width: 18, height: 9, color: color(l.fill), borderColor: color(l.line), borderWidth: 0.8 });
      text(l.legend, x + 25, y + 1, 9);
    });
    const bx = PW - 640;
    line(bx, 20, bx, STRIP, 0.8, ink);
    line(PW - 150, 20, PW - 150, STRIP, 0.8, ink);
    text('TORRE MIRADOR (EJEMPLO)', bx + 14, STRIP - 20, 10, { f: bold, c: soft });
    text(`${lv.name.toUpperCase()} · PLANTA GENERAL E INSTALACIONES`, bx + 14, STRIP - 41, 15, { f: bold });
    text(`Escala 1:${PLAN_SCALE} (A2) · Nivel ${lv.z < 0 ? '-' : '+'}${Math.abs(lv.z).toFixed(2).replace('.', ',')} m · Generado del modelo 3D`, bx + 14, STRIP - 59, 9, { c: soft });
    text(code, PW - 85, 56, 24, { f: bold, center: true, c: navy });
    plans.push({
      name: `${code} ${lv.name}`, storey: lv.name, z: [lv.z, top],
      m: [K / PW, ox / PW, -K / PH, 1 - oy / PH],
    });
  });
  return { blob: new Blob([await pdf.save()], { type: 'application/pdf' }), plans };
}
