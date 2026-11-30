// Casa de ejemplo en 3D (nº 87): una vivienda de dos plantas para probar el visor de modelos (capas, propiedades, corte,
// vistas y mediciones). Se genera aquí mismo, sin archivos binarios en el repositorio: el mismo modelo sale como IFC4
// (con propiedades y cantidades en español, como lo exportaría Revit) y como GLB (como un FBX/GLB de Navisworks).
// Sin dependencias ni DOM. Es el modelo de ejemplo de la app (nº 110; de la v97 a la v115 lo fue Snowdon Towers, de
// Autodesk, que no se puede llevar en una app pública) y lo usan las pruebas de mediciones.
//
// Unidades: metros. Ejes de obra: X hacia el este, Y hacia el norte, Z hacia arriba (el GLB se pasa a «Y arriba»).
// Medidas conocidas para comprobar las mediciones:
//   · muro exterior: 0,25 m de espesor; altura de planta baja 2,80 m; la casa mide 10 × 8 m.
//   · conducto de impulsión (cara superior z = 2,70) ↔ forjado (cara inferior z = 2,80): 0,10 m.
//   · sofá (cara sur y = 0,60) ↔ muro sur (cara interior y = 0,25): 0,35 m.

// ---------- Geometría ----------
// Sólido = prisma: polígono convexo en el plano (u, v) que parte de `o`, extruido `depth` a lo largo de w = u × v.
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const X = [1, 0, 0], Y = [0, 1, 0];
/** Caja alineada con los ejes, de (x0, y0, z0) a (x1, y1, z1). */
const box = (x0, y0, z0, x1, y1, z1) => ({ o: [x0, y0, z0], u: X, v: Y, pts: [[0, 0], [x1 - x0, 0], [x1 - x0, y1 - y0], [0, y1 - y0]], depth: z1 - z0, aabb: [x0, y0, z0, x1, y1, z1] });
/** Prisma general. */
const prism = (o, u, v, pts, depth) => ({ o, u, v, pts, depth });
/** Cilindro de p0 a p1 (tuberías). */
const cyl = (p0, p1, r) => ({ cyl: true, p0, p1, r });

/** Caja menos huecos (todos alineados con los ejes): se trocea en celdas y se quitan las que caen dentro de un hueco. */
function carve(b, holes) {
  const [x0, y0, z0, x1, y1, z1] = b.aabb;
  const hs = holes.map((h) => h.aabb);
  const cuts = (lo, hi, k) => [...new Set([lo, hi, ...hs.flatMap((h) => [h[k], h[k + 3]]).filter((c) => c > lo && c < hi)])].sort((a, c) => a - c);
  const xs = cuts(x0, x1, 0), ys = cuts(y0, y1, 1), zs = cuts(z0, z1, 2);
  const out = [];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      // Se juntan en vertical las celdas seguidas que quedan (menos piezas)
      let start = null;
      for (let k = 0; k <= zs.length - 1; k++) {
        const inside = k < zs.length - 1 && !hs.some((h) => {
          const c = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2];
          return c[0] > h[0] && c[0] < h[3] && c[1] > h[1] && c[1] < h[4] && c[2] > h[2] && c[2] < h[5];
        });
        if (inside && start == null) start = zs[k];
        if (!inside && start != null) {
          out.push(box(xs[i], ys[j], start, xs[i + 1], ys[j + 1], zs[k]));
          start = null;
        }
      }
    }
  }
  return out;
}

// ---------- La casa ----------
const C = {
  hormigon: [0.72, 0.72, 0.7, 1], muroExt: [0.93, 0.9, 0.84, 1], muroInt: [0.97, 0.97, 0.95, 1], forjado: [0.78, 0.78, 0.76, 1],
  teja: [0.66, 0.3, 0.22, 1], madera: [0.6, 0.42, 0.26, 1], marco: [0.25, 0.27, 0.3, 1], vidrio: [0.62, 0.8, 0.92, 0.35],
  sofa: [0.35, 0.45, 0.6, 1], mueble: [0.82, 0.78, 0.7, 1], encimera: [0.3, 0.3, 0.32, 1], conducto: [0.75, 0.78, 0.82, 1],
  difusor: [0.95, 0.95, 0.95, 1], aguaFria: [0.2, 0.45, 0.85, 1], desague: [0.45, 0.45, 0.45, 1], equipo: [0.9, 0.9, 0.88, 1],
  barandilla: [0.2, 0.2, 0.22, 1], cama: [0.85, 0.85, 0.9, 1],
};
const PB = 'Planta baja', P1 = 'Planta primera', CIM = 'Cimentación', CUB = 'Cubierta';
const H1 = 2.8, F = 0.2, Z1 = H1 + F, H2 = 2.6, ZTOP = Z1 + H2; // alturas
const T = 0.25, TI = 0.12; // espesores de muro exterior e interior
const SLOPE = Math.PI / 6, OVER = 0.4;

function buildHouse() {
  const els = [];
  let n = 0;
  const add = (e) => {
    e.key = `${e.ifc}-${++n}`;
    els.push(e);
    return e;
  };
  const obra = (estado = 'Ejecutado') => ({ Fase: 'Estructura y cerramientos', Estado: estado, Responsable: 'Constructora (ejemplo)' });

  // Cimentación
  add({ ifc: 'IFCFOOTING', pre: 'STRIP_FOOTING', name: 'Losa de cimentación', type: 'Losa armada HA-25 40 cm', storey: CIM, group: 'Cimentación', mat: 'Hormigón HA-25',
    parts: [{ s: box(-0.2, -0.2, -0.4, 10.2, 8.2, 0), c: C.hormigon }],
    psets: { 'Propiedades de la cimentación': { Espesor: 0.4, Hormigón: 'HA-25/B/20/IIa', Acero: 'B 500 S' }, 'Datos de obra': { ...obra(), Fase: 'Cimentación' } } });

  // Muros: [nombre, caja, huecos (cajas), exterior?, planta]
  const walls = [];
  const wall = (name, b, holes, ext, storey) => walls.push({ name, b, holes, ext, storey });
  const zA = [0, H1], zB = [Z1, ZTOP];
  for (const [storey, [za, zb]] of [[PB, zA], [P1, zB]]) {
    const w = (x0, x1, z0 = za + 0.9, z1 = za + 2.1) => [x0, x1, z0, z1];
    const s = storey === PB;
    // Huecos en coordenadas del muro: [desde, hasta, z0, z1]
    const south = s ? [w(1.5, 3), [4.5, 5.5, za, za + 2.1], w(7, 8.5)] : [w(1.5, 3), w(7, 8.5)];
    const north = s ? [w(2, 3.5), w(6.5, 8, za + 1.1), [8.6, 9.5, za, za + 2.1]] : [w(2, 3.5), w(6.5, 8)];
    const east = [w(1.5, 3), w(5, 6.5)];
    const west = [w(6.6, 7.4, za + 1.1)];
    const hx = (y0, y1, list) => list.map(([a, b2, z0, z1]) => box(a, y0 - 0.01, z0, b2, y1 + 0.01, z1));
    const hy = (x0, x1, list) => list.map(([a, b2, z0, z1]) => box(x0 - 0.01, a, z0, x1 + 0.01, b2, z1));
    wall(`Muro exterior sur · ${storey}`, box(0, 0, za, 10, T, zb), hx(0, T, south), true, storey);
    wall(`Muro exterior norte · ${storey}`, box(0, 8 - T, za, 10, 8, zb), hx(8 - T, 8, north), true, storey);
    wall(`Muro exterior oeste · ${storey}`, box(0, T, za, T, 8 - T, zb), hy(0, T, west), true, storey);
    wall(`Muro exterior este · ${storey}`, box(10 - T, T, za, 10, 8 - T, zb), hy(10 - T, 10, east), true, storey);
    const dz = [za, za + 2.1];
    if (s) {
      wall('Tabique salón-cocina · Planta baja', box(5.94, T, za, 6.06, 8 - T, zb), hy(5.94, 6.06, [[1.5, 2.4, ...dz], [5, 5.9, ...dz]]), false, storey);
      wall('Tabique cocina-despacho · Planta baja', box(6.06, 3.94, za, 10 - T, 4.06, zb), hx(3.94, 4.06, [[7.5, 8.4, ...dz]]), false, storey);
    } else {
      wall('Tabique dormitorios · Planta primera', box(5.94, T, za, 6.06, 8 - T, zb), hy(5.94, 6.06, [[3.5, 4.4, ...dz]]), false, storey);
      wall('Tabique pasillo · Planta primera', box(1.6, 3.94, za, 5.94, 4.06, zb), hx(3.94, 4.06, [[3, 3.9, ...dz]]), false, storey);
    }
  }
  for (const wl of walls) {
    const [x0, y0, z0, x1, y1, z1] = wl.b.aabb;
    const len = Math.max(x1 - x0, y1 - y0), thick = Math.min(x1 - x0, y1 - y0), h = z1 - z0;
    const holesArea = wl.holes.reduce((a, hb) => a + Math.max(hb.aabb[3] - hb.aabb[0], hb.aabb[4] - hb.aabb[1]) * (hb.aabb[5] - hb.aabb[2]), 0);
    add({ ifc: 'IFCWALL', pre: 'STANDARD', name: wl.name, type: wl.ext ? 'Muro exterior ladrillo 25 cm' : 'Tabique cerámico 12 cm', storey: wl.storey, group: 'Muros',
      mat: wl.ext ? 'Ladrillo perforado + aislamiento' : 'Ladrillo hueco doble', solid: wl.b, holes: wl.holes, c: wl.ext ? C.muroExt : C.muroInt,
      psets: {
        'Propiedades del muro': { Exterior: wl.ext, Portante: wl.ext, Espesor: thick, 'Resistencia al fuego': wl.ext ? 'EI 120' : 'EI 60', 'Transmitancia térmica U (W/m²K)': wl.ext ? 0.38 : 1.9 },
        'Datos de obra': obra(wl.storey === P1 ? 'En ejecución' : 'Ejecutado'),
      },
      qty: { Longitud: len, Altura: h, Espesor: thick, 'Área neta': len * h - holesArea, 'Volumen neto': (len * h - holesArea) * thick } });
  }

  // Forjado con el hueco de la escalera, cubierta a dos aguas y hastiales
  const stairHole = box(T, 1.9, H1 - 0.01, 1.5, 6.4, Z1 + 0.01);
  add({ ifc: 'IFCSLAB', pre: 'FLOOR', name: 'Forjado planta primera', type: 'Losa maciza 20 cm', storey: PB, group: 'Forjados', mat: 'Hormigón HA-25',
    solid: box(0, 0, H1, 10, 8, Z1), holes: [stairHole], c: C.forjado,
    psets: { 'Propiedades del forjado': { Espesor: F, 'Sobrecarga de uso (kN/m²)': 2, 'Resistencia al fuego': 'REI 90' }, 'Datos de obra': obra() },
    qty: { Área: 80 - 1.25 * 4.5, Espesor: F, Volumen: (80 - 1.25 * 4.5) * F } });
  const t = Math.tan(SLOPE), cs = Math.cos(SLOPE), sn = Math.sin(SLOPE);
  const L = (4 + OVER) / cs, zEave = ZTOP - OVER * t;
  add({ ifc: 'IFCROOF', pre: 'GABLE_ROOF', name: 'Cubierta a dos aguas', type: 'Cubierta inclinada de teja 30°', storey: CUB, group: 'Cubierta', mat: 'Teja cerámica',
    parts: [
      { s: prism([-OVER, -OVER, zEave], X, [0, cs, sn], [[0, 0], [10 + 2 * OVER, 0], [10 + 2 * OVER, L], [0, L]], 0.2), c: C.teja },
      { s: prism([10 + OVER, 8 + OVER, zEave], [-1, 0, 0], [0, -cs, sn], [[0, 0], [10 + 2 * OVER, 0], [10 + 2 * OVER, L], [0, L]], 0.2), c: C.teja },
    ],
    psets: { 'Propiedades de la cubierta': { Pendiente: '30°', Acabado: 'Teja mixta', Aislamiento: 'XPS 10 cm' }, 'Datos de obra': obra('Pendiente') },
    qty: { Área: 2 * (10 + 2 * OVER) * L } });
  const ridge = 4 * t;
  for (const [x0, name] of [[0, 'oeste'], [10 - T, 'este']]) {
    add({ ifc: 'IFCWALL', pre: 'STANDARD', name: `Hastial ${name}`, type: 'Muro exterior ladrillo 25 cm', storey: CUB, group: 'Muros', mat: 'Ladrillo perforado + aislamiento',
      parts: [{ s: prism([x0, 0, ZTOP], Y, [0, 0, 1], [[0, 0], [8, 0], [4, ridge]], T), c: C.muroExt }],
      // u = Y y v = Z → w = u × v = X: el triángulo se extruye hacia el este
      psets: { 'Propiedades del muro': { Exterior: true, Portante: false, Espesor: T }, 'Datos de obra': obra('Pendiente') } });
  }

  // Escalera (16 contrahuellas de 18,75 cm y 15 huellas de 28 cm) y barandilla del hueco
  const rise = Z1 / 16, run = 0.28;
  add({ ifc: 'IFCSTAIR', pre: 'STRAIGHT_RUN_STAIR', name: 'Escalera principal', type: 'Escalera de un tramo de hormigón', storey: PB, group: 'Escalera', mat: 'Hormigón + peldaño de madera',
    parts: Array.from({ length: 15 }, (_, i) => ({ s: box(0.4, 2 + i * run, 0, 1.4, 2 + (i + 1) * run, (i + 1) * rise), c: i % 2 ? C.hormigon : C.mueble })),
    psets: { 'Propiedades de la escalera': { Contrahuellas: 16, 'Altura de contrahuella': rise, 'Huella': run, Ancho: 1 }, 'Datos de obra': obra() } });
  add({ ifc: 'IFCRAILING', pre: 'GUARDRAIL', name: 'Barandilla del hueco de escalera', type: 'Barandilla de acero 90 cm', storey: P1, group: 'Escalera', mat: 'Acero lacado',
    parts: [{ s: box(1.5, 1.9, Z1, 1.55, 6.4, Z1 + 0.9), c: C.barandilla }],
    psets: { 'Propiedades de la barandilla': { Altura: 0.9 } } });

  // Puertas y ventanas (dentro de sus huecos)
  const door = (name, b, w) => add({ ifc: 'IFCDOOR', pre: 'DOOR', name, type: `Puerta de madera ${Math.round(w * 100)} × 210`, storey: b.aabb[2] >= Z1 - 0.01 ? P1 : PB, group: 'Puertas', mat: 'Madera de roble',
    parts: [{ s: b, c: C.madera }], ow: w, oh: 2.08, psets: { 'Propiedades de la puerta': { Ancho: w, Alto: 2.1, 'Resistencia al fuego': 'Sin requisito' } } });
  door('Puerta de entrada', box(4.55, 0.105, 0, 5.45, 0.145, 2.08), 0.9);
  door('Puerta trasera (cocina)', box(8.65, 7.855, 0, 9.45, 7.895, 2.08), 0.8);
  door('Puerta salón → despacho', box(5.98, 1.55, 0, 6.02, 2.35, 2.08), 0.8);
  door('Puerta salón → cocina', box(5.98, 5.05, 0, 6.02, 5.85, 2.08), 0.8);
  door('Puerta despacho → cocina', box(7.55, 3.98, 0, 8.35, 4.02, 2.08), 0.8);
  door('Puerta dormitorio principal', box(5.98, 3.55, Z1, 6.02, 4.35, Z1 + 2.08), 0.8);
  door('Puerta dormitorio 2', box(3.05, 3.98, Z1, 3.85, 4.02, Z1 + 2.08), 0.8);
  let win = 0;
  const windowAt = (axis, fixed, a, b2, z0, z1) => {
    // Marco de 5 cm alrededor y vidrio en el centro del muro
    const th = 0.06, f = 0.05, c0 = fixed + T / 2 - th / 2, c1 = c0 + th;
    const bx = (s0, s1, zz0, zz1, y0 = c0, y1 = c1) => (axis === 'x' ? box(s0, y0, zz0, s1, y1, zz1) : box(y0, s0, zz0, y1, s1, zz1));
    const w = b2 - a;
    add({ ifc: 'IFCWINDOW', pre: 'WINDOW', name: `Ventana V-${String(++win).padStart(2, '0')}`, type: `Ventana de aluminio ${Math.round(w * 100)} × ${Math.round((z1 - z0) * 100)}`,
      storey: z0 >= Z1 ? P1 : PB, group: 'Ventanas', mat: 'Aluminio con RPT + vidrio 4/16/4', ow: w, oh: z1 - z0,
      parts: [
        { s: bx(a, b2, z0, z0 + f), c: C.marco }, { s: bx(a, b2, z1 - f, z1), c: C.marco },
        { s: bx(a, a + f, z0 + f, z1 - f), c: C.marco }, { s: bx(b2 - f, b2, z0 + f, z1 - f), c: C.marco },
        { s: bx(a + f, b2 - f, z0 + f, z1 - f, c0 + 0.025, c1 - 0.025), c: C.vidrio },
      ],
      psets: { 'Propiedades de la ventana': { Ancho: w, Alto: z1 - z0, Vidrio: '4/16/4 bajo emisivo', 'Transmitancia U (W/m²K)': 1.6 } } });
  };
  for (const za of [0, Z1]) {
    const s = za === 0;
    windowAt('x', 0, 1.5, 3, za + 0.9, za + 2.1);
    windowAt('x', 0, 7, 8.5, za + 0.9, za + 2.1);
    windowAt('x', 8 - T, 2, 3.5, za + 0.9, za + 2.1);
    windowAt('x', 8 - T, 6.5, 8, za + (s ? 1.1 : 0.9), za + 2.1);
    windowAt('y', 10 - T, 1.5, 3, za + 0.9, za + 2.1);
    windowAt('y', 10 - T, 5, 6.5, za + 0.9, za + 2.1);
    windowAt('y', 0, 6.6, 7.4, za + 1.1, za + 2.1);
  }

  // Mobiliario
  const furn = (name, type, storey, parts, props = {}) => add({ ifc: 'IFCFURNITURE', pre: 'NOTDEFINED', name, type, storey, group: 'Mobiliario', mat: props.Material || '', parts,
    psets: { 'Propiedades del mueble': { Fabricante: 'Genérico', ...props } } });
  furn('Sofá de 3 plazas', 'Sofá 220 × 90', PB, [{ s: box(1.8, 0.6, 0, 4, 1.5, 0.45), c: C.sofa }, { s: box(1.8, 0.6, 0.45, 4, 0.8, 0.85), c: C.sofa }], { Material: 'Tela' });
  const table = (x0, y0, x1, y1, z, name, type, storey) => {
    const l = 0.06, parts = [{ s: box(x0, y0, z + 0.72, x1, y1, z + 0.76), c: C.madera }];
    for (const [lx, ly] of [[x0, y0], [x1 - l, y0], [x0, y1 - l], [x1 - l, y1 - l]]) parts.push({ s: box(lx, ly, z, lx + l, ly + l, z + 0.72), c: C.madera });
    furn(name, type, storey, parts, { Material: 'Madera' });
  };
  table(2.5, 5.2, 4.1, 6.1, 0, 'Mesa de comedor', 'Mesa 160 × 90', PB);
  table(8.2, 0.4, 9.6, 1.1, 0, 'Escritorio', 'Escritorio 140 × 70', PB);
  furn('Encimera de cocina', 'Mueble bajo con encimera 60 cm', PB, [{ s: box(6.1, 7.15, 0, 8.4, 8 - T, 0.86), c: C.mueble }, { s: box(6.1, 7.12, 0.86, 8.4, 8 - T, 0.9), c: C.encimera }], { Material: 'Melamina + cuarzo' });
  furn('Cama doble', 'Cama 160 × 200', P1, [{ s: box(7, 0.6, Z1, 8.6, 2.6, Z1 + 0.5), c: C.cama }, { s: box(7, 0.4, Z1, 8.6, 0.6, Z1 + 1), c: C.madera }], { Material: 'Madera y textil' });

  // Climatización: unidad interior, conducto de impulsión (atraviesa el tabique: una interferencia para revisar), difusores
  // y unidad exterior en la fachada este
  add({ ifc: 'IFCUNITARYEQUIPMENT', pre: 'SPLITSYSTEM', name: 'Unidad interior de conductos', type: 'Split de conductos 7,1 kW', storey: PB, group: 'Climatización', mat: 'Acero galvanizado',
    parts: [{ s: box(8.6, 3, 2.3, 9.6, 3.85, 2.7), c: C.equipo }],
    psets: { 'Propiedades del equipo': { 'Potencia frigorífica (kW)': 7.1, 'Potencia calorífica (kW)': 8, Refrigerante: 'R-32', 'Nivel sonoro (dBA)': 34 } } });
  add({ ifc: 'IFCDUCTSEGMENT', pre: 'RIGIDSEGMENT', name: 'Conducto de impulsión', type: 'Conducto rectangular 400 × 250', storey: PB, group: 'Climatización', mat: 'Chapa galvanizada',
    parts: [{ s: box(1.6, 3.3, 2.45, 8.6, 3.7, 2.7), c: C.conducto }],
    psets: { 'Propiedades del conducto': { Sección: '400 × 250 mm', 'Caudal (m³/h)': 1200, Sistema: 'Impulsión', Aislamiento: 'Manta de lana mineral 25 mm' }, 'Datos de obra': obra('Pendiente') },
    qty: { Longitud: 7 } });
  for (const [i, x] of [3, 5, 7.5].entries()) {
    add({ ifc: 'IFCAIRTERMINAL', pre: 'DIFFUSER', name: `Difusor D-${i + 1}`, type: 'Difusor rotacional 600 × 600', storey: PB, group: 'Climatización', mat: 'Aluminio',
      parts: [{ s: box(x - 0.3, 3.2, 2.4, x + 0.3, 3.8, 2.45), c: C.difusor }], psets: { 'Propiedades del difusor': { 'Caudal (m³/h)': 400, Tipo: 'Rotacional' } } });
  }
  add({ ifc: 'IFCUNITARYEQUIPMENT', pre: 'SPLITSYSTEM', name: 'Unidad exterior', type: 'Bomba de calor 7,1 kW', storey: PB, group: 'Climatización', mat: 'Acero lacado',
    parts: [{ s: box(10.1, 3.1, 0.3, 10.45, 4.0, 1.0), c: C.equipo }],
    psets: { 'Propiedades del equipo': { 'Potencia frigorífica (kW)': 7.1, Refrigerante: 'R-32', 'Nivel sonoro (dBA)': 52 } } });

  // Fontanería y saneamiento
  const pipe = (name, type, p0, p1, r, c, props) => add({ ifc: 'IFCPIPESEGMENT', pre: 'RIGIDSEGMENT', name, type, storey: PB, group: 'Fontanería', mat: props.Material,
    parts: [{ s: cyl(p0, p1, r), c }], psets: { 'Propiedades de la tubería': { 'Diámetro exterior (mm)': r * 2000, ...props } },
    qty: { Longitud: Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) } });
  pipe('Montante de agua fría', 'Tubería PEX 25 mm', [9.55, 7.6, 0], [9.55, 7.6, 2.7], 0.0125, C.aguaFria, { Material: 'PEX', Sistema: 'Agua fría' });
  pipe('Distribución de agua fría (cocina)', 'Tubería PEX 25 mm', [6.2, 7.6, 0.5], [9.55, 7.6, 0.5], 0.0125, C.aguaFria, { Material: 'PEX', Sistema: 'Agua fría' });
  pipe('Desagüe de la cocina', 'Tubería PVC 110 mm', [7, 7.5, 0.1], [9.9, 7.5, 0.1], 0.055, C.desague, { Material: 'PVC', Sistema: 'Saneamiento' });
  return els;
}

// ---------- IFC ----------
const fmt = (v) => {
  const r = Math.round(v * 1e6) / 1e6;
  const s = String(r);
  return s.includes('.') || s.includes('e') ? s : `${s}.`;
};
const ifcStr = (s) => `'${String(s).replace(/'/g, "''").replace(/[^\x20-\x7e]+/g, (m) => `\\X2\\${[...m].map((ch) => ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('')}\\X0\\`)}'`;
const GUID_CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
function guid(n) {
  let s = '';
  let x = (n * 2654435761 + 12345) >>> 0;
  for (let i = 0; i < 22; i++) {
    s += GUID_CH[(i === 0 ? 0 : (x >>> (i % 26)) + n * 7 + i * 13) % 64];
    x = (x * 1103515245 + 12345) >>> 0;
  }
  return `'${s.slice(0, 1)}${n.toString(36).padStart(5, '0')}${s.slice(6)}'`;
}

/** Texto IFC4 de la casa. */
export function houseIfc() {
  const lines = [];
  let id = 0, g = 0;
  const L = (txt) => {
    lines.push(`#${++id}=${txt};`);
    return `#${id}`;
  };
  const G = () => guid(++g);
  const pt = (p) => L(`IFCCARTESIANPOINT((${p.map(fmt).join(',')}))`);
  const dir = (d) => L(`IFCDIRECTION((${d.map(fmt).join(',')}))`);
  const origin = pt([0, 0, 0]), zAxis = dir([0, 0, 1]), xAxis = dir([1, 0, 0]);
  const world = L(`IFCAXIS2PLACEMENT3D(${origin},${zAxis},${xAxis})`);
  const ctx = L(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`);
  const units = L(`IFCUNITASSIGNMENT((${[L("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)"), L("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)"), L("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)"), L("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)")].join(',')}))`);
  const project = L(`IFCPROJECT(${G()},$,${ifcStr('Casa de ejemplo PlanMark')},${ifcStr('Vivienda unifamiliar de dos plantas para probar el visor 3D')},$,$,$,(${ctx}),${units})`);
  const place = (rel) => L(`IFCLOCALPLACEMENT(${rel || '$'},${world})`);
  const sitePl = place(), site = L(`IFCSITE(${G()},$,${ifcStr('Parcela')},$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = place(sitePl), bld = L(`IFCBUILDING(${G()},$,${ifcStr('Vivienda unifamiliar')},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  L(`IFCRELAGGREGATES(${G()},$,$,$,${project},(${site}))`);
  L(`IFCRELAGGREGATES(${G()},$,$,$,${site},(${bld}))`);
  const storeys = {};
  for (const [name, elev] of [[CIM, -0.4], [PB, 0], [P1, Z1], [CUB, ZTOP]]) {
    const pl = place(bldPl);
    storeys[name] = { id: L(`IFCBUILDINGSTOREY(${G()},$,${ifcStr(name)},$,$,${pl},$,$,.ELEMENT.,${fmt(elev)})`), pl, items: [] };
  }
  L(`IFCRELAGGREGATES(${G()},$,$,$,${bld},(${Object.values(storeys).map((s) => s.id).join(',')}))`);

  const styleCache = new Map();
  const style = (c) => {
    const k = c.join(',');
    if (!styleCache.has(k)) {
      const rgb = L(`IFCCOLOURRGB($,${fmt(c[0])},${fmt(c[1])},${fmt(c[2])})`);
      const shading = L(`IFCSURFACESTYLESHADING(${rgb},${fmt(1 - c[3])})`);
      styleCache.set(k, L(`IFCSURFACESTYLE($,.BOTH.,(${shading}))`));
    }
    return styleCache.get(k);
  };
  const solid = (s) => {
    if (s.cyl) {
      const d = [s.p1[0] - s.p0[0], s.p1[1] - s.p0[1], s.p1[2] - s.p0[2]];
      const len = Math.hypot(...d);
      const w = d.map((v) => v / len);
      const ref = Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
      const u = cross(cross(w, ref), w);
      const prof = L(`IFCCIRCLEPROFILEDEF(.AREA.,$,${L(`IFCAXIS2PLACEMENT2D(${pt([0, 0])},$)`)},${fmt(s.r)})`);
      return L(`IFCEXTRUDEDAREASOLID(${prof},${L(`IFCAXIS2PLACEMENT3D(${pt(s.p0)},${dir(w)},${dir(u)})`)},${zAxis},${fmt(len)})`);
    }
    const w = cross(s.u, s.v);
    const poly = L(`IFCPOLYLINE((${[...s.pts, s.pts[0]].map((p) => pt(p)).join(',')}))`);
    const prof = L(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${poly})`);
    return L(`IFCEXTRUDEDAREASOLID(${prof},${L(`IFCAXIS2PLACEMENT3D(${pt(s.o)},${dir(w)},${dir(s.u)})`)},${zAxis},${fmt(s.depth)})`);
  };
  const shape = (items) => L(`IFCPRODUCTDEFINITIONSHAPE($,$,(${L(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${items.join(',')}))`)}))`);
  const val = (v) => (typeof v === 'boolean' ? `IFCBOOLEAN(${v ? '.T.' : '.F.'})` : typeof v === 'number' ? (Number.isInteger(v) ? `IFCINTEGER(${v})` : `IFCREAL(${fmt(v)})`) : `IFCLABEL(${ifcStr(v)})`);
  const mats = new Map();

  for (const e of buildHouse()) {
    const parts = e.parts || [{ s: e.solid, c: e.c }];
    const items = parts.map((p) => {
      const it = solid(p.s);
      L(`IFCSTYLEDITEM(${it},(${style(p.c)}),$)`);
      return it;
    });
    const st = storeys[e.storey];
    const pl = place(st.pl);
    const head = `${G()},$,${ifcStr(e.name)},$,${ifcStr(e.type)},${pl},${shape(items)},${ifcStr(e.key)}`;
    const el = ['IFCDOOR', 'IFCWINDOW'].includes(e.ifc)
      ? L(`${e.ifc}(${head},${fmt(e.oh)},${fmt(e.ow)},.${e.pre}.,${e.ifc === 'IFCDOOR' ? '.SINGLE_SWING_LEFT.' : '.SINGLE_PANEL.'},$)`)
      : L(`${e.ifc}(${head},.${e.pre}.)`);
    st.items.push(el);
    for (const h of e.holes || []) {
      const it = solid(h);
      const op = L(`IFCOPENINGELEMENT(${G()},$,${ifcStr('Hueco')},$,$,${place(pl)},${shape([it])},$,.OPENING.)`);
      L(`IFCRELVOIDSELEMENT(${G()},$,$,$,${el},${op})`);
    }
    if (e.mat) {
      if (!mats.has(e.mat)) mats.set(e.mat, { id: L(`IFCMATERIAL(${ifcStr(e.mat)},$,$)`), els: [] });
      mats.get(e.mat).els.push(el);
    }
    for (const [pname, props] of Object.entries(e.psets || {})) {
      const ps = Object.entries(props).map(([k, v]) => L(`IFCPROPERTYSINGLEVALUE(${ifcStr(k)},$,${val(v)},$)`));
      L(`IFCRELDEFINESBYPROPERTIES(${G()},$,$,$,(${el}),${L(`IFCPROPERTYSET(${G()},$,${ifcStr(pname)},$,(${ps.join(',')}))`)})`);
    }
    if (e.qty) {
      const qs = Object.entries(e.qty).map(([k, v]) => {
        const kind = /Área/.test(k) ? 'AREA' : /Volumen/.test(k) ? 'VOLUME' : 'LENGTH';
        return L(`IFCQUANTITY${kind}(${ifcStr(k)},$,$,${fmt(v)},$)`);
      });
      L(`IFCRELDEFINESBYPROPERTIES(${G()},$,$,$,(${el}),${L(`IFCELEMENTQUANTITY(${G()},$,${ifcStr('Cantidades')},$,$,(${qs.join(',')}))`)})`);
    }
  }
  for (const st of Object.values(storeys)) if (st.items.length) L(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G()},$,$,$,(${st.items.join(',')}),${st.id})`);
  for (const m of mats.values()) L(`IFCRELASSOCIATESMATERIAL(${G()},$,$,$,(${m.els.join(',')}),${m.id})`);
  return [
    'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');",
    "FILE_NAME('casa-ejemplo.ifc','2026-01-01T00:00:00',('PlanMark'),('PlanMark'),'PlanMark','PlanMark','');",
    "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n');
}

// ---------- GLB ----------
/** Triángulos de un sólido (caras planas con su normal), en ejes de obra. */
function triangulate(s, out) {
  const push = (a, b, c, n) => {
    const base = out.pos.length / 3;
    for (const p of [a, b, c]) out.pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < 3; i++) out.nor.push(n[0], n[1], n[2]);
    out.idx.push(base, base + 1, base + 2);
  };
  const quad = (a, b, c, d, n) => {
    push(a, b, c, n);
    push(a, c, d, n);
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  };
  if (s.cyl) {
    const d = sub(s.p1, s.p0), w = norm(d);
    const ref = Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const u = norm(cross(w, ref)), v = cross(w, u), N = 16;
    const ring = (p, k) => {
      const a = (k / N) * Math.PI * 2;
      return [0, 1, 2].map((i) => p[i] + (u[i] * Math.cos(a) + v[i] * Math.sin(a)) * s.r);
    };
    for (let k = 0; k < N; k++) {
      const a0 = ring(s.p0, k), a1 = ring(s.p0, k + 1), b0 = ring(s.p1, k), b1 = ring(s.p1, k + 1);
      const mid = (k + 0.5) / N * Math.PI * 2;
      const n = [0, 1, 2].map((i) => u[i] * Math.cos(mid) + v[i] * Math.sin(mid));
      quad(a0, a1, b1, b0, n);
      push(s.p0, a1, a0, w.map((x) => -x));
      push(s.p1, b0, b1, w);
    }
    return;
  }
  const w = cross(s.u, s.v);
  const P = (p, h) => [0, 1, 2].map((i) => s.o[i] + s.u[i] * p[0] + s.v[i] * p[1] + w[i] * h);
  const bottom = s.pts.map((p) => P(p, 0)), top = s.pts.map((p) => P(p, s.depth));
  for (let i = 1; i < s.pts.length - 1; i++) {
    push(bottom[0], bottom[i + 1], bottom[i], w.map((x) => -x));
    push(top[0], top[i], top[i + 1], w);
  }
  for (let i = 0; i < s.pts.length; i++) {
    const j = (i + 1) % s.pts.length;
    quad(bottom[i], bottom[j], top[j], top[i], norm(cross(sub(bottom[j], bottom[i]), w)));
  }
}

/** GLB de la casa (Y arriba, como lo exportan Navisworks y la mayoría de programas). Devuelve Uint8Array. */
export function houseGlb() {
  const groups = new Map();
  const materials = [], matIdx = new Map();
  const nodes = [{ name: 'Casa de ejemplo', children: [] }];
  const meshes = [], accessors = [], views = [], chunks = [];
  let offset = 0;
  const addView = (arr, target) => {
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes, new Uint8Array(pad));
    offset += bytes.length + pad;
    return views.length - 1;
  };
  const toY = (pos) => {
    const out = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      out[i] = pos[i];
      out[i + 1] = pos[i + 2];
      out[i + 2] = -pos[i + 1];
    }
    return out;
  };
  for (const e of buildHouse()) {
    if (!groups.has(e.group)) {
      nodes.push({ name: e.group, children: [] });
      groups.set(e.group, nodes.length - 1);
      nodes[0].children.push(nodes.length - 1);
    }
    const parts = e.parts || carve(e.solid, e.holes || []).map((s) => ({ s, c: e.c }));
    const byColor = new Map();
    for (const p of parts) {
      const k = p.c.join(',');
      if (!byColor.has(k)) byColor.set(k, { c: p.c, pos: [], nor: [], idx: [] });
      triangulate(p.s, byColor.get(k));
    }
    const primitives = [];
    for (const { c, pos, nor, idx } of byColor.values()) {
      const k = c.join(',');
      if (!matIdx.has(k)) {
        matIdx.set(k, materials.length);
        materials.push({ name: '', pbrMetallicRoughness: { baseColorFactor: c, metallicFactor: 0, roughnessFactor: 0.9 }, ...(c[3] < 1 ? { alphaMode: 'BLEND', doubleSided: true } : {}) });
      }
      const p = toY(pos), n = toY(nor);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], p[i + a]);
        max[a] = Math.max(max[a], p[i + a]);
      }
      accessors.push({ bufferView: addView(p, 34962), componentType: 5126, count: p.length / 3, type: 'VEC3', min, max });
      accessors.push({ bufferView: addView(n, 34962), componentType: 5126, count: n.length / 3, type: 'VEC3' });
      accessors.push({ bufferView: addView(new Uint32Array(idx), 34963), componentType: 5125, count: idx.length, type: 'SCALAR' });
      const a = accessors.length;
      primitives.push({ attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: matIdx.get(k) });
    }
    meshes.push({ name: e.name, primitives });
    // Propiedades como «extras» (three.js las deja en userData): las verá el panel de propiedades
    const extras = { Tipo: e.type, Planta: e.storey, Categoría: e.group, ...(e.mat ? { Material: e.mat } : {}) };
    for (const props of Object.values(e.psets || {})) for (const [k, v] of Object.entries(props)) extras[k] = typeof v === 'boolean' ? (v ? 'Sí' : 'No') : v;
    nodes.push({ name: e.name, mesh: meshes.length - 1, extras });
    nodes[groups.get(e.group)].children.push(nodes.length - 1);
  }
  materials.forEach((m, i) => (m.name = `Material ${i + 1}`));
  const json = {
    asset: { version: '2.0', generator: 'PlanMark · casa de ejemplo' },
    scene: 0, scenes: [{ name: 'Casa de ejemplo', nodes: [0] }], nodes, meshes, materials, accessors, bufferViews: views,
    buffers: [{ byteLength: offset }],
  };
  const enc = new TextEncoder();
  let js = enc.encode(JSON.stringify(json));
  const jsPad = (4 - (js.length % 4)) % 4;
  const total = 12 + 8 + js.length + jsPad + 8 + offset;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, js.length + jsPad, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(js, 20);
  out.fill(0x20, 20 + js.length, 20 + js.length + jsPad);
  let o = 20 + js.length + jsPad;
  dv.setUint32(o, offset, true);
  dv.setUint32(o + 4, 0x004e4942, true);
  o += 8;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
