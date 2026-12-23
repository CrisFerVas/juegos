// Edificio de oficinas de ejemplo en 3D (nº 139): modelo grande y completo para enseñar lo que aguanta el visor. Sustituye a
// la vivienda como ejemplo de la app (la vivienda queda para las pruebas de mediciones, samplehouse.js). Se genera aquí
// mismo como IFC4 (ifcgen.js), con propiedades, cantidades y materiales en español, sin descargar nada.
//
// «Torre Mirador» (ejemplo): sótano de aparcamiento con rampa, planta baja de doble altura con vestíbulo, 7 plantas de
// oficinas y cubierta técnica. Estructura de hormigón (retícula 7,20 × 5,50 m), núcleo con 2 ascensores y escalera, muro
// cortina, y las instalaciones completas: climatización (2 UMA en cubierta, enfriadoras, torre de refrigeración, montantes,
// conductos principales y ramales, cajas VAV, difusores y rejillas), agua helada, protección contra incendios (montante,
// ramales y rociadores), bandejas eléctricas, luminarias, cuadros, grupo electrógeno y depósitos. Unos 2.500 elementos.
//
// Unidades: metros. X hacia el este, Y hacia el norte, Z hacia arriba. Huella de la torre: 36 × 22 m.
import { X, box, prism, cyl, writeIfc } from './ifcgen.js';

// ---------- Datos generales ----------
const W = 36, D = 22; // huella
const GX = [0, 7.2, 14.4, 21.6, 28.8, 36]; // ejes de pilares (X)
const GY = [0, 5.5, 11, 16.5, 22]; // ejes de pilares (Y)
const CORE = { x0: 14.4, x1: 21.6, y0: 8, y1: 14 }; // núcleo de comunicaciones
const SHAFT = { x0: 13.3, x1: 14.4, y0: 8.3, y1: 13.7 }; // patinillo de instalaciones (al oeste del núcleo)
const TS = 0.3; // espesor de forjado
const OFFICE_FLOORS = 7, H_PB = 4.5, H = 3.6, H_SOT = 3.6;
const LEVELS = [
  { name: 'Sótano 1', z: -H_SOT, h: H_SOT },
  { name: 'Planta baja', z: 0, h: H_PB },
  ...Array.from({ length: OFFICE_FLOORS }, (_, i) => ({ name: `Planta ${i + 1}`, z: H_PB + i * H, h: H })),
];
const ZROOF = H_PB + OFFICE_FLOORS * H; // cara superior del forjado de cubierta (29,70)
const ROOF = 'Cubierta';

const C = {
  hormigon: [0.74, 0.74, 0.72, 1], hormigonOsc: [0.6, 0.6, 0.58, 1], forjado: [0.8, 0.8, 0.78, 1], nucleo: [0.68, 0.69, 0.7, 1],
  vidrio: [0.55, 0.72, 0.85, 0.32], montante: [0.22, 0.24, 0.27, 1], antepecho: [0.2, 0.27, 0.36, 1], acero: [0.35, 0.37, 0.4, 1],
  conducto: [0.78, 0.8, 0.83, 1], retorno: [0.62, 0.7, 0.62, 1], difusor: [0.96, 0.96, 0.96, 1], vav: [0.7, 0.72, 0.6, 1],
  rociador: [0.85, 0.15, 0.12, 1], aguaHelada: [0.15, 0.45, 0.8, 1], aguaRetorno: [0.1, 0.65, 0.55, 1], bandeja: [0.95, 0.68, 0.12, 1],
  luminaria: [0.98, 0.98, 0.92, 1], equipo: [0.88, 0.89, 0.9, 1], equipoOsc: [0.45, 0.47, 0.5, 1], madera: [0.62, 0.45, 0.3, 1],
  mesa: [0.9, 0.88, 0.84, 1], silla: [0.15, 0.16, 0.18, 1], ascensor: [0.7, 0.72, 0.75, 1], peldano: [0.85, 0.83, 0.78, 1],
  barandilla: [0.2, 0.2, 0.22, 1], asfalto: [0.3, 0.3, 0.32, 1], acera: [0.82, 0.8, 0.75, 1], tronco: [0.4, 0.28, 0.18, 1],
  copa: [0.3, 0.55, 0.28, 1], tabiqueVidrio: [0.75, 0.85, 0.9, 0.3], cuadro: [0.55, 0.6, 0.65, 1], deposito: [0.3, 0.5, 0.75, 1],
  coches: [[0.75, 0.1, 0.1, 1], [0.15, 0.25, 0.55, 1], [0.85, 0.85, 0.86, 1], [0.12, 0.12, 0.13, 1], [0.55, 0.57, 0.6, 1]],
};

function buildOffice() {
  const els = [];
  let n = 0;
  const add = (e) => {
    e.key = `${e.ifc}-${++n}`;
    els.push(e);
    return e;
  };
  const obra = (fase, estado = 'Ejecutado') => ({ Fase: fase, Estado: estado, Responsable: 'Constructora (ejemplo)' });
  const inCore = (x, y, m = 0) => x > CORE.x0 - m && x < CORE.x1 + m && y > CORE.y0 - m && y < CORE.y1 + m;

  // ---------- Urbanización ----------
  add({ ifc: 'IFCSLAB', pre: 'BASESLAB', name: 'Calzada', type: 'Firme de asfalto', storey: 'Planta baja', group: 'Urbanización', mat: 'Mezcla bituminosa',
    parts: [{ s: box(-12, -14, -0.35, 52, -6, -0.2), c: C.asfalto }], psets: { 'Datos de obra': obra('Urbanización', 'Pendiente') } });
  add({ ifc: 'IFCSLAB', pre: 'BASESLAB', name: 'Acera y plaza de acceso', type: 'Pavimento de losas de hormigón', storey: 'Planta baja', group: 'Urbanización', mat: 'Losa de hormigón prefabricada',
    parts: [{ s: box(-12, -6, -0.3, 52, -0.05, -0.15), c: C.acera }, { s: box(-12, -0.05, -0.3, -0.4, 30, -0.15), c: C.acera }, { s: box(44.4, -0.05, -0.3, 52, 30, -0.15), c: C.acera }],
    psets: { 'Datos de obra': obra('Urbanización', 'Pendiente') } });
  for (let i = 0; i < 9; i++) {
    const x = -8 + i * 7;
    add({ ifc: 'IFCGEOGRAPHICELEMENT', pre: 'NOTDEFINED', name: `Árbol A-${String(i + 1).padStart(2, '0')}`, type: 'Jacarandá (Jacaranda mimosifolia)', storey: 'Planta baja', group: 'Vegetación',
      parts: [{ s: cyl([x, -3.5, -0.15], [x, -3.5, 2.4], 0.14), c: C.tronco }, { s: cyl([x, -3.5, 2.2], [x, -3.5, 5.2], 1.6), c: C.copa }],
      psets: { 'Propiedades del árbol': { Especie: 'Jacaranda mimosifolia', 'Altura (m)': 5.2, 'Perímetro de tronco (cm)': 88 } } });
  }

  // ---------- Sótano: losa, muros de contención, rampa ----------
  const zS = -H_SOT;
  add({ ifc: 'IFCFOOTING', pre: 'FOOTING_BEAM', name: 'Losa de cimentación', type: 'Losa armada HA-30 60 cm', storey: 'Sótano 1', group: 'Cimentación', mat: 'Hormigón HA-30',
    parts: [{ s: box(-0.3, -0.3, zS - 0.6, 44.3, D + 0.3, zS), c: C.hormigonOsc }],
    psets: { 'Propiedades de la cimentación': { Espesor: 0.6, Hormigón: 'HA-30/B/20/IIa', Acero: 'B 500 SD', 'Tensión admisible (kN/m²)': 250 }, 'Datos de obra': obra('Cimentación') },
    qty: { Área: 44.6 * 22.6, Volumen: 44.6 * 22.6 * 0.6 } });
  const retain = (name, b) => add({ ifc: 'IFCWALL', pre: 'STANDARD', name, type: 'Muro de contención HA-30 30 cm', storey: 'Sótano 1', group: 'Muros', mat: 'Hormigón HA-30', solid: b, c: C.hormigonOsc,
    psets: { 'Propiedades del muro': { Exterior: true, Portante: true, Espesor: 0.3, Impermeabilización: 'Lámina bituminosa + drenaje' }, 'Datos de obra': obra('Estructura') } });
  retain('Muro de contención sur', box(-0.3, -0.3, zS, 44.3, 0, -0.3));
  retain('Muro de contención norte', box(-0.3, D, zS, 44.3, D + 0.3, -0.3));
  retain('Muro de contención oeste', box(-0.3, 0, zS, 0, D, -0.3));
  retain('Muro de contención este', box(44, 0, zS, 44.3, D, -0.3));
  // Rampa de vehículos en la ampliación este del sótano (de la calle, al sur, baja hacia el norte)
  const rampLen = 16, rampSlope = Math.atan2(H_SOT, rampLen);
  add({ ifc: 'IFCRAMP', pre: 'STRAIGHT_RUN_RAMP', name: 'Rampa de acceso al aparcamiento', type: 'Rampa de hormigón 16 %', storey: 'Sótano 1', group: 'Rampas', mat: 'Hormigón HA-30 fratasado',
    parts: [{ s: prism([37.5, 2, 0], X, [0, Math.cos(rampSlope), -Math.sin(rampSlope)], [[0, 0], [5.5, 0], [5.5, Math.hypot(rampLen, H_SOT)], [0, Math.hypot(rampLen, H_SOT)]], 0.3), c: C.hormigon }],
    psets: { 'Propiedades de la rampa': { 'Pendiente (%)': Math.round((H_SOT / rampLen) * 100), Ancho: 5.5, Longitud: rampLen, Acabado: 'Ruleteado antideslizante' }, 'Datos de obra': obra('Estructura') } });
  // Vehículos de referencia
  for (let i = 0; i < 9; i++) {
    for (const row of [0, 1]) {
      const x = 1.2 + i * 2.6, y = row ? 16.95 : 0.75, c = C.coches[(i * 3 + row) % C.coches.length];
      add({ ifc: 'IFCBUILDINGELEMENTPROXY', pre: 'ELEMENT', name: `Vehículo P-${row ? 'N' : 'S'}${String(i + 1).padStart(2, '0')}`, type: 'Vehículo de referencia (turismo)', storey: 'Sótano 1', group: 'Aparcamiento',
        parts: [{ s: box(x, y, zS + 0.15, x + 1.8, y + 4.2, zS + 0.85), c }, { s: box(x + 0.15, y + 1.0, zS + 0.85, x + 1.65, y + 3.2, zS + 1.45), c: [0.15, 0.18, 0.22, 0.8] }],
        psets: { 'Plaza de aparcamiento': { Plaza: `${row ? 'N' : 'S'}-${String(i + 1).padStart(2, '0')}`, Dimensiones: '2,50 × 5,00 m', Tipo: 'Turismo' } } });
    }
  }
  // Sala de instalaciones del sótano: depósitos, grupo de presión contra incendios, grupo electrógeno y cuadro general
  add({ ifc: 'IFCTANK', pre: 'STORAGE', name: 'Depósito de agua contra incendios', type: 'Depósito modular de acero 60 m³', storey: 'Sótano 1', group: 'Protección contra incendios', mat: 'Acero galvanizado',
    parts: [{ s: box(29.2, 12, zS, 35.5, 21.5, zS + 2.6), c: C.rociador }], psets: { 'Propiedades del depósito': { 'Capacidad (m³)': 60, Uso: 'Reserva de incendios', Norma: 'UNE 23500' } } });
  add({ ifc: 'IFCPUMP', pre: 'SPLITCASE', name: 'Grupo de presión contra incendios', type: 'Grupo de bombeo eléctrica + diésel + jockey', storey: 'Sótano 1', group: 'Protección contra incendios', mat: 'Fundición',
    parts: [{ s: box(25.5, 18.5, zS, 28.6, 21.4, zS + 1.4), c: C.rociador }], psets: { 'Propiedades de la bomba': { 'Caudal (m³/h)': 72, 'Altura (mca)': 85, 'Potencia (kW)': 30 } } });
  add({ ifc: 'IFCTANK', pre: 'STORAGE', name: 'Depósito de agua potable', type: 'Depósito de poliéster 20 m³', storey: 'Sótano 1', group: 'Fontanería', mat: 'Poliéster reforzado',
    parts: [{ s: cyl([31.5, 3.5, zS], [31.5, 3.5, zS + 2.8], 1.5), c: C.deposito }], psets: { 'Propiedades del depósito': { 'Capacidad (m³)': 20, Uso: 'Agua de consumo' } } });
  add({ ifc: 'IFCELECTRICGENERATOR', pre: 'ENGINEGENERATOR', name: 'Grupo electrógeno', type: 'Grupo diésel 400 kVA insonorizado', storey: 'Sótano 1', group: 'Electricidad', mat: 'Chapa de acero',
    parts: [{ s: box(29.2, 6, zS, 34.2, 8.2, zS + 2.2), c: C.equipoOsc }], psets: { 'Propiedades del equipo': { 'Potencia (kVA)': 400, Combustible: 'Gasóleo', 'Autonomía (h)': 8 } } });
  add({ ifc: 'IFCELECTRICDISTRIBUTIONBOARD', pre: 'SWITCHBOARD', name: 'Cuadro general de baja tensión', type: 'Cuadro de distribución 2500 A', storey: 'Sótano 1', group: 'Electricidad', mat: 'Chapa de acero',
    parts: [{ s: box(22.2, 8.4, zS, 26.2, 9.2, zS + 2.2), c: C.cuadro }], psets: { 'Propiedades del cuadro': { 'Intensidad nominal (A)': 2500, Tensión: '400 V', 'Grado de protección': 'IP31' } } });

  // ---------- Forjados (con huecos de ascensores, escalera y patinillo) ----------
  const holes = [box(14.7, 8.3, -50, 18.2, 10.5, 50), box(18.5, 8.3, -50, 21.3, 13.7, 50), box(SHAFT.x0 + 0.05, SHAFT.y0, -50, SHAFT.x1 - 0.05, SHAFT.y1, 50)];
  const slabHoles = (z0, z1) => holes.map((h) => box(h.aabb[0], h.aabb[1], z0 - 0.01, h.aabb[3], h.aabb[4], z1 + 0.01));
  const slabArea = W * D - holes.reduce((a, h) => a + (h.aabb[3] - h.aabb[0]) * (h.aabb[4] - h.aabb[1]), 0);
  // Sótano: solera; forjado de planta baja (techo del aparcamiento, con la ampliación este salvo la rampa)
  add({ ifc: 'IFCSLAB', pre: 'FLOOR', name: 'Forjado de planta baja', type: 'Losa maciza HA-30 30 cm', storey: 'Planta baja', group: 'Forjados', mat: 'Hormigón HA-30',
    solid: box(-0.3, -0.3, -TS, 44.3, D + 0.3, 0), holes: [...slabHoles(-TS, 0), box(37.49, 1.99, -TS - 0.01, 43.01, 18.01, 0.01)], c: C.forjado,
    psets: { 'Propiedades del forjado': { Espesor: TS, 'Sobrecarga de uso (kN/m²)': 5, 'Resistencia al fuego': 'REI 120' }, 'Datos de obra': obra('Estructura') },
    qty: { Área: 44.6 * 22.6 - 5.5 * 16, Espesor: TS } });
  for (const [i, lv] of LEVELS.entries()) {
    if (i < 2) continue;
    add({ ifc: 'IFCSLAB', pre: 'FLOOR', name: `Forjado de ${lv.name.toLowerCase()}`, type: 'Losa postesada HA-35 30 cm', storey: lv.name, group: 'Forjados', mat: 'Hormigón HA-35',
      solid: box(0, 0, lv.z - TS, W, D, lv.z), holes: slabHoles(lv.z - TS, lv.z), c: C.forjado,
      psets: { 'Propiedades del forjado': { Espesor: TS, 'Sobrecarga de uso (kN/m²)': 3, 'Resistencia al fuego': 'REI 90', Postesado: true }, 'Datos de obra': obra('Estructura', i > 6 ? 'En ejecución' : 'Ejecutado') },
      qty: { Área: slabArea, Espesor: TS, Volumen: slabArea * TS } });
  }
  add({ ifc: 'IFCSLAB', pre: 'ROOF', name: 'Forjado de cubierta', type: 'Losa HA-35 30 cm + cubierta invertida', storey: ROOF, group: 'Forjados', mat: 'Hormigón HA-35',
    solid: box(0, 0, ZROOF - TS, W, D, ZROOF), holes: slabHoles(ZROOF - TS, ZROOF).slice(1), c: C.forjado, // salida de la escalera a la cubierta y patinillo
    psets: { 'Propiedades del forjado': { Espesor: TS, Cubierta: 'Invertida transitable', Aislamiento: 'XPS 12 cm' }, 'Datos de obra': obra('Estructura', 'Pendiente') },
    qty: { Área: W * D, Espesor: TS } });
  // Peto de cubierta
  for (const [name, b] of [['sur', box(0, 0, ZROOF, W, 0.2, ZROOF + 1.1)], ['norte', box(0, D - 0.2, ZROOF, W, D, ZROOF + 1.1)], ['oeste', box(0, 0.2, ZROOF, 0.2, D - 0.2, ZROOF + 1.1)], ['este', box(W - 0.2, 0.2, ZROOF, W, D - 0.2, ZROOF + 1.1)]]) {
    add({ ifc: 'IFCWALL', pre: 'PARAPET', name: `Peto de cubierta ${name}`, type: 'Peto de hormigón 20 cm', storey: ROOF, group: 'Muros', mat: 'Hormigón HA-30', solid: b, c: C.hormigon,
      psets: { 'Propiedades del muro': { Exterior: true, Altura: 1.1, Espesor: 0.2 } } });
  }

  // ---------- Pilares y vigas ----------
  const colX = GX.map((x) => Math.min(W - 0.3, Math.max(0.3, x)));
  const colY = GY.map((y) => Math.min(D - 0.3, Math.max(0.3, y)));
  for (const lv of LEVELS) {
    const top = lv.z + lv.h - TS;
    const sec = lv.z < 0 ? 0.7 : lv.z < 15 ? 0.6 : 0.5;
    for (const [ix, x] of colX.entries()) {
      for (const [iy, y] of colY.entries()) {
        if (inCore(x, y, 0.1)) continue;
        add({ ifc: 'IFCCOLUMN', pre: 'COLUMN', name: `Pilar ${String.fromCharCode(65 + ix)}${iy + 1} · ${lv.name}`, type: `Pilar HA-35 ${Math.round(sec * 100)} × ${Math.round(sec * 100)}`, storey: lv.name, group: 'Pilares', mat: 'Hormigón HA-35',
          solid: box(x - sec / 2, y - sec / 2, lv.z, x + sec / 2, y + sec / 2, top), c: C.hormigon,
          psets: { 'Propiedades del pilar': { Sección: `${Math.round(sec * 100)} × ${Math.round(sec * 100)} cm`, Eje: `${String.fromCharCode(65 + ix)}-${iy + 1}`, Armado: sec >= 0.6 ? '12Ø20' : '8Ø20', 'Resistencia al fuego': 'R 120' }, 'Datos de obra': obra('Estructura') },
          qty: { Longitud: top - lv.z, Volumen: sec * sec * (top - lv.z) } });
      }
    }
  }
  // Vigas de borde y de cuelgue bajo cada forjado (planta baja, plantas y cubierta), sin atravesar el núcleo
  const beamLevels = [{ z: 0, storey: 'Planta baja' }, ...LEVELS.slice(2).map((l) => ({ z: l.z, storey: l.name })), { z: ZROOF, storey: ROOF }];
  for (const bl of beamLevels) {
    const zt = bl.z - TS, zb = zt - 0.45;
    const beam = (name, b, len) => add({ ifc: 'IFCBEAM', pre: 'BEAM', name: `${name} · ${bl.storey}`, type: 'Viga de cuelgue HA-35 40 × 45', storey: bl.storey, group: 'Vigas', mat: 'Hormigón HA-35',
      solid: b, c: C.hormigon, psets: { 'Propiedades de la viga': { Sección: '40 × 45 cm', Canto: 0.45, 'Resistencia al fuego': 'R 120' }, 'Datos de obra': obra('Estructura') }, qty: { Longitud: len } });
    for (const [iy, y] of colY.entries()) {
      for (let k = 0; k < colX.length - 1; k++) {
        const x0 = colX[k], x1 = colX[k + 1], ym = y;
        if (inCore((x0 + x1) / 2, ym, 0.3)) continue;
        beam(`Viga eje ${iy + 1} (${String.fromCharCode(65 + k)}-${String.fromCharCode(66 + k)})`, box(x0, ym - 0.2, zb, x1, ym + 0.2, zt), x1 - x0);
      }
    }
    for (const [ix, x] of colX.entries()) {
      for (let k = 0; k < colY.length - 1; k++) {
        const y0 = colY[k], y1 = colY[k + 1];
        if (inCore(x, (y0 + y1) / 2, 0.3)) continue;
        beam(`Viga eje ${String.fromCharCode(65 + ix)} (${k + 1}-${k + 2})`, box(x - 0.2, y0, zb, x + 0.2, y1, zt), y1 - y0);
      }
    }
  }

  // ---------- Núcleo: muros, ascensores y escalera ----------
  for (const lv of LEVELS) {
    const z0 = lv.z, z1 = lv.z + lv.h - TS;
    const dz = (h) => [z0, z0 + h];
    const core = (name, b, hs = []) => add({ ifc: 'IFCWALL', pre: 'SHEAR', name: `${name} · ${lv.name}`, type: 'Muro de núcleo HA-35 30 cm', storey: lv.name, group: 'Núcleo', mat: 'Hormigón HA-35',
      solid: b, holes: hs, c: C.nucleo, psets: { 'Propiedades del muro': { Portante: true, Exterior: false, Espesor: 0.3, 'Resistencia al fuego': 'EI 120' }, 'Datos de obra': obra('Estructura') } });
    const [a, b] = dz(2.4);
    core('Muro de núcleo sur', box(CORE.x0, CORE.y0, z0, CORE.x1, CORE.y0 + 0.3, z1));
    core('Muro de núcleo norte', box(CORE.x0, CORE.y1 - 0.3, z0, CORE.x1, CORE.y1, z1), [box(15.4, CORE.y1 - 0.31, a, 17.6, CORE.y1 + 0.01, b), box(19.2, CORE.y1 - 0.31, a, 20.6, CORE.y1 + 0.01, z0 + 2.1)]);
    core('Muro de núcleo oeste', box(CORE.x0, CORE.y0 + 0.3, z0, CORE.x0 + 0.3, CORE.y1 - 0.3, z1));
    core('Muro de núcleo este', box(CORE.x1 - 0.3, CORE.y0 + 0.3, z0, CORE.x1, CORE.y1 - 0.3, z1));
    core('Muro de ascensores', box(CORE.x0 + 0.3, 10.5, z0, 18.2, 10.8, z1), [box(14.95, 10.49, z0, 16.05, 10.81, z0 + 2.2), box(16.85, 10.49, z0, 17.95, 10.81, z0 + 2.2)]);
    core('Muro entre ascensores', box(16.3, CORE.y0 + 0.3, z0, 16.6, 10.5, z1));
    core('Muro de escalera', box(18.2, CORE.y0 + 0.3, z0, 18.5, CORE.y1 - 0.3, z1), [box(18.19, 12, z0, 18.51, 13, z0 + 2.1)]);
    // Escalera de dos tramos con meseta intermedia
    const half = lv.h / 2, risers = Math.round(half / 0.18), rise = half / risers, run = 0.28;
    const parts = [];
    for (let i = 0; i < risers; i++) parts.push({ s: box(18.6, 9.5 + i * run, z0, 19.8, 9.5 + (i + 1) * run, z0 + (i + 1) * rise), c: i % 2 ? C.hormigon : C.peldano });
    const yTop = 9.5 + risers * run;
    parts.push({ s: box(18.6, yTop, z0 + half - 0.2, 21.3, 13.7, z0 + half), c: C.hormigon });
    for (let i = 0; i < risers; i++) parts.push({ s: box(20.1, yTop - (i + 1) * run, z0 + half, 21.3, yTop - i * run, z0 + half + (i + 1) * rise), c: i % 2 ? C.hormigon : C.peldano });
    parts.push({ s: box(18.6, 8.3, z0 - 0.2, 21.3, 9.5, z0), c: C.hormigon });
    add({ ifc: 'IFCSTAIR', pre: 'HALF_TURN_STAIR', name: `Escalera protegida · ${lv.name}`, type: 'Escalera de hormigón de dos tramos', storey: lv.name, group: 'Escaleras', mat: 'Hormigón + peldaño de granito',
      parts, psets: { 'Propiedades de la escalera': { 'Contrahuellas por tramo': risers, 'Altura de contrahuella': Math.round(rise * 1000) / 1000, Huella: run, Ancho: 1.2, Evacuación: 'Escalera protegida' } } });
    add({ ifc: 'IFCRAILING', pre: 'HANDRAIL', name: `Pasamanos de escalera · ${lv.name}`, type: 'Pasamanos de acero inoxidable', storey: lv.name, group: 'Escaleras', mat: 'Acero inoxidable',
      parts: [{ s: box(19.92, 9.5, z0 + 0.9, 19.98, yTop, z0 + half + 0.95), c: C.barandilla }], psets: { 'Propiedades de la barandilla': { Altura: 0.9 } } });
  }
  // Ascensores (cabinas a distintas alturas) y sus guías
  const lift = (name, x0, x1, z) => add({ ifc: 'IFCTRANSPORTELEMENT', pre: 'ELEVATOR', name, type: 'Ascensor eléctrico sin cuarto de máquinas 1000 kg', storey: 'Sótano 1', group: 'Ascensores', mat: 'Acero inoxidable',
    parts: [{ s: box(x0, 8.4, z, x1, 10.35, z + 2.4), c: C.ascensor }, { s: box(x0 + 0.05, 8.32, -H_SOT, x0 + 0.12, 8.38, ZROOF), c: C.acero }, { s: box(x1 - 0.12, 8.32, -H_SOT, x1 - 0.05, 8.38, ZROOF), c: C.acero }],
    psets: { 'Propiedades del ascensor': { 'Carga (kg)': 1000, Personas: 13, 'Velocidad (m/s)': 1.6, Paradas: LEVELS.length } } });
  lift('Ascensor 1', 14.8, 16.2, 0.02);
  lift('Ascensor 2', 16.7, 18.1, LEVELS[5].z + 0.02);

  // ---------- Fachada: muro cortina por planta y orientación ----------
  const facade = (lv) => {
    const z0 = lv.z, z1 = lv.z + lv.h, spand = lv.name === 'Planta baja' ? 0 : 0.9;
    const sides = [
      { name: 'sur', len: W, at: (s0, s1, za, zb, d0, d1) => box(s0, -d1, za, s1, -d0, zb), mod: 1.8 },
      { name: 'norte', len: W, at: (s0, s1, za, zb, d0, d1) => box(s0, D + d0, za, s1, D + d1, zb), mod: 1.8 },
      { name: 'oeste', len: D, at: (s0, s1, za, zb, d0, d1) => box(-d1, s0, za, -d0, s1, zb), mod: 2.2 },
      { name: 'este', len: D, at: (s0, s1, za, zb, d0, d1) => box(W + d0, s0, za, W + d1, s1, zb), mod: 2.2 },
    ];
    for (const sd of sides) {
      const parts = [];
      const nMod = Math.round(sd.len / sd.mod);
      const m = sd.len / nMod;
      for (let k = 0; k <= nMod; k++) parts.push({ s: sd.at(k * m - 0.03, k * m + 0.03, z0, z1, 0.02, 0.2), c: C.montante });
      parts.push({ s: sd.at(0, sd.len, z1 - 0.06, z1, 0.02, 0.2), c: C.montante });
      if (spand) parts.push({ s: sd.at(0, sd.len, z0 + spand - 0.04, z0 + spand + 0.04, 0.02, 0.2), c: C.montante });
      for (let k = 0; k < nMod; k++) {
        const s0 = k * m + 0.03, s1 = (k + 1) * m - 0.03;
        // Entrada principal en la fachada sur de la planta baja: hueco para las puertas
        if (lv.name === 'Planta baja' && sd.name === 'sur' && s0 > 15.9 && s1 < 20.2) continue;
        if (spand) parts.push({ s: sd.at(s0, s1, z0, z0 + spand - 0.04, 0.08, 0.12), c: C.antepecho });
        parts.push({ s: sd.at(s0, s1, z0 + (spand ? spand + 0.04 : 0), z1 - 0.06, 0.09, 0.11), c: C.vidrio });
      }
      add({ ifc: 'IFCCURTAINWALL', pre: 'NOTDEFINED', name: `Muro cortina ${sd.name} · ${lv.name}`, type: `Muro cortina de aluminio, módulo ${String(Math.round(m * 100) / 100).replace('.', ',')} m`, storey: lv.name, group: 'Fachada',
        mat: 'Aluminio anodizado + vidrio 6+6/16/8 bajo emisivo', parts,
        psets: { 'Propiedades del muro cortina': { Módulo: Math.round(m * 100) / 100, Vidrio: 'Laminado 6+6 / cámara 16 argón / 8 templado', 'Transmitancia U (W/m²K)': 1.3, 'Factor solar g': 0.32 }, 'Datos de obra': obra('Fachada', lv.z > 15 ? 'En ejecución' : 'Ejecutado') },
        qty: { Longitud: sd.len, Altura: z1 - z0, Área: sd.len * (z1 - z0) } });
    }
  };
  for (const lv of LEVELS.slice(1)) facade(lv);
  add({ ifc: 'IFCDOOR', pre: 'DOOR', name: 'Puerta principal de acceso', type: 'Puerta automática de vidrio de 2 hojas 360 × 300', storey: 'Planta baja', group: 'Puertas', mat: 'Vidrio templado + acero inoxidable',
    parts: [{ s: box(16.2, -0.15, 0, 19.8, -0.08, 3), c: C.vidrio }, { s: box(16.2, -0.18, 3, 19.8, -0.05, 3.15), c: C.acero }], ow: 3.6, oh: 3,
    psets: { 'Propiedades de la puerta': { Ancho: 3.6, Alto: 3, Apertura: 'Corredera automática', Evacuación: true } } });
  add({ ifc: 'IFCSLAB', pre: 'ROOF', name: 'Marquesina de acceso', type: 'Marquesina de vidrio sobre estructura de acero', storey: 'Planta baja', group: 'Fachada', mat: 'Vidrio laminado + acero',
    parts: [{ s: box(13, -4.5, 3.9, 23, -0.2, 4.0), c: C.vidrio }, { s: box(13, -4.5, 4.0, 23, -4.35, 4.25), c: C.acero }, { s: cyl([13.4, -4.1, -0.15], [13.4, -4.1, 3.9], 0.12), c: C.acero }, { s: cyl([22.6, -4.1, -0.15], [22.6, -4.1, 3.9], 0.12), c: C.acero }],
    psets: { 'Datos de obra': obra('Fachada', 'Pendiente') } });

  // ---------- Planta baja: vestíbulo ----------
  add({ ifc: 'IFCFURNITURE', pre: 'NOTDEFINED', name: 'Mostrador de recepción', type: 'Mostrador curvo 6 m', storey: 'Planta baja', group: 'Mobiliario', mat: 'Corian + madera de nogal',
    parts: [{ s: box(15.5, 4.2, 0, 20.5, 4.9, 1.1), c: C.madera }, { s: box(15.4, 4.1, 1.1, 20.6, 5.0, 1.15), c: C.mesa }], psets: { 'Propiedades del mueble': { Fabricante: 'Genérico', Material: 'Corian' } } });

  // ---------- Plantas de oficinas: tabiques de salas, mobiliario, instalaciones ----------
  for (const [li, lv] of LEVELS.entries()) {
    if (li < 2) continue;
    const z0 = lv.z, zc = z0 + lv.h - TS; // cara inferior del forjado de arriba
    // Dos salas de reuniones con mamparas de vidrio en la esquina noreste
    const glassWall = (name, b, hs) => add({ ifc: 'IFCWALL', pre: 'PARTITIONING', name: `${name} · ${lv.name}`, type: 'Mampara de vidrio 10 mm', storey: lv.name, group: 'Tabiques', mat: 'Vidrio templado + aluminio',
      solid: b, holes: hs, c: C.tabiqueVidrio, psets: { 'Propiedades del muro': { Exterior: false, Portante: false, Espesor: 0.1, 'Aislamiento acústico (dB)': 42 } } });
    glassWall('Mampara salas de reuniones (sur)', box(29.2, 15.6, z0, W - 0.25, 15.7, z0 + 2.3), [box(30, 15.59, z0, 31, 15.71, z0 + 2.2), box(33.6, 15.59, z0, 34.6, 15.71, z0 + 2.2)]);
    glassWall('Mampara entre salas de reuniones', box(32.55, 15.7, z0, 32.65, D - 0.25, z0 + 2.3), []);
    glassWall('Mampara salas de reuniones (oeste)', box(29.1, 15.6, z0, 29.2, D - 0.25, z0 + 2.3), []);
    for (const [i, x] of [30, 33.6].entries()) {
      add({ ifc: 'IFCDOOR', pre: 'DOOR', name: `Puerta sala de reuniones ${i + 1} · ${lv.name}`, type: 'Puerta de vidrio 100 × 220', storey: lv.name, group: 'Puertas', mat: 'Vidrio templado',
        parts: [{ s: box(x, 15.62, z0, x + 1, 15.68, z0 + 2.2), c: C.tabiqueVidrio }], ow: 1, oh: 2.2, psets: { 'Propiedades de la puerta': { Ancho: 1, Alto: 2.2 } } });
      const tx = i ? 33.4 : 29.7;
      add({ ifc: 'IFCFURNITURE', pre: 'TABLE', name: `Mesa de reuniones ${i + 1} · ${lv.name}`, type: 'Mesa de reuniones 240 × 110', storey: lv.name, group: 'Mobiliario', mat: 'Madera de roble',
        parts: [{ s: box(tx, 17.6, z0 + 0.72, tx + 2.4, 18.7, z0 + 0.76), c: C.madera }, { s: box(tx + 1.1, 18.05, z0, tx + 1.3, 18.25, z0 + 0.72), c: C.acero }],
        psets: { 'Propiedades del mueble': { Fabricante: 'Genérico', Plazas: 8 } } });
    }
    // Puestos de trabajo (en las plantas 1 a 3): islas de 4 mesas con sillas
    if (li <= 4) {
      for (const [ix, x] of [1.6, 5.2, 8.8, 22.4, 25.8].entries()) {
        for (const [iy, y] of [1.2, 7.4, 13.0, 18.2].entries()) {
          const parts = [{ s: box(x, y, z0 + 0.72, x + 3.2, y + 1.6, z0 + 0.75), c: C.mesa }];
          for (const [lx, ly] of [[x + 0.05, y + 0.05], [x + 3.1, y + 0.05], [x + 0.05, y + 1.5], [x + 3.1, y + 1.5]]) parts.push({ s: box(lx, ly, z0, lx + 0.05, ly + 0.05, z0 + 0.72), c: C.acero });
          for (const [cx, cy] of [[x + 0.4, y - 0.5], [x + 2.2, y - 0.5], [x + 0.4, y + 1.7], [x + 2.2, y + 1.7]]) parts.push({ s: box(cx, cy, z0 + 0.42, cx + 0.5, cy + 0.5, z0 + 0.48), c: C.silla }, { s: box(cx, cy + (cy < y ? 0 : 0.45), z0 + 0.48, cx + 0.5, cy + (cy < y ? 0.05 : 0.5), z0 + 1.05), c: C.silla });
          add({ ifc: 'IFCFURNITURE', pre: 'DESK', name: `Isla de puestos ${String.fromCharCode(65 + ix)}${iy + 1} · ${lv.name}`, type: 'Bench de 4 puestos 320 × 160', storey: lv.name, group: 'Mobiliario', mat: 'Melamina + acero',
            parts, psets: { 'Propiedades del mueble': { Fabricante: 'Genérico', Puestos: 4 } } });
        }
      }
    }

    // --- Climatización ---
    const zd0 = zc - 0.45 - 0.05 - 0.45, zd1 = zd0 + 0.45; // conducto principal bajo las vigas (cara superior 5 cm por debajo)
    const duct = (name, b, sec, flow, sys = 'Impulsión', c = C.conducto) => add({ ifc: 'IFCDUCTSEGMENT', pre: 'RIGIDSEGMENT', name: `${name} · ${lv.name}`, type: `Conducto rectangular ${sec}`, storey: lv.name, group: 'Climatización',
      mat: 'Chapa galvanizada + lana mineral 25 mm', solid: b, c,
      psets: { 'Propiedades del conducto': { Sección: `${sec} mm`, 'Caudal (m³/h)': flow, Sistema: sys, 'Velocidad (m/s)': sys === 'Impulsión' ? 6.5 : 4.5, Aislamiento: 'Manta de lana mineral 25 mm' }, 'Datos de obra': obra('Instalaciones', li > 5 ? 'Pendiente' : 'Ejecutado') },
      qty: { Longitud: Math.max(b.aabb[3] - b.aabb[0], b.aabb[4] - b.aabb[1]) } });
    duct('Conducto principal de impulsión oeste', box(1.5, 9.8, zd0, SHAFT.x0, 10.6, zd1), '800 × 450', 9600);
    duct('Conducto de impulsión (salida del patinillo)', box(13.5, SHAFT.y1, zd0, 14.3, 15.4, zd1), '800 × 450', 12000);
    duct('Conducto principal de impulsión norte-este', box(13.5, 14.6, zd0, 34.5, 15.4, zd1), '800 × 450', 12000);
    duct('Conducto principal de retorno', box(1.5, 12.1, zd0 + 0.05, SHAFT.x0, 12.7, zd1 - 0.05), '600 × 350', 8000, 'Retorno', C.retorno);
    const zr0 = zd0 + 0.08, zr1 = zd1 - 0.08; // ramales algo más bajos que el principal
    const branches = [[3.6, 1.6, 20.4], [10.8, 1.6, 20.4], [18, 15.4, 20.4], [25.2, 1.6, 20.4], [32.4, 1.6, 14.6]];
    for (const [bi, [x, y0, y1]] of branches.entries()) {
      duct(`Ramal de impulsión R${bi + 1}`, box(x - 0.25, y0, zr0, x + 0.25, y1, zr1), '500 × 290', 2400);
      // Caja VAV junto al principal y difusores cada 3 m
      const yv = x === 18 ? 16 : x === 32.4 ? 13.6 : x < 14 ? 13 : 12;
      add({ ifc: 'IFCAIRTERMINALBOX', pre: 'VARIABLEFLOWPRESSUREINDEPENDANT', name: `Caja VAV-${bi + 1} · ${lv.name}`, type: 'Caja de caudal variable 2500 m³/h', storey: lv.name, group: 'Climatización', mat: 'Chapa galvanizada',
        parts: [{ s: box(x - 0.35, yv, zr0 - 0.05, x + 0.35, yv + 0.9, zr1 + 0.02), c: C.vav }],
        psets: { 'Propiedades de la caja': { 'Caudal máximo (m³/h)': 2500, 'Caudal mínimo (m³/h)': 750, Control: 'BACnet', Zona: `Z${li - 1}.${bi + 1}` } } });
      for (let y = y0 + 1.2; y < y1 - 0.6; y += 3) {
        if (inCore(x, y, 0.5) || Math.abs(y - yv - 0.45) < 0.9) continue;
        add({ ifc: 'IFCAIRTERMINAL', pre: 'DIFFUSER', name: `Difusor D-${li - 1}${String(bi + 1)}${String(Math.round(y)).padStart(2, '0')}`, type: 'Difusor rotacional 600 × 600', storey: lv.name, group: 'Climatización', mat: 'Acero lacado blanco',
          parts: [{ s: box(x - 0.3, y - 0.3, zr0 - 0.25, x + 0.3, y + 0.3, zr0 - 0.2), c: C.difusor }, { s: box(x - 0.15, y - 0.15, zr0 - 0.2, x + 0.15, y + 0.15, zr0), c: C.conducto }],
          psets: { 'Propiedades del difusor': { 'Caudal (m³/h)': 400, Tipo: 'Rotacional', 'Nivel sonoro (dBA)': 30 } } });
      }
    }
    for (const [gi, x] of [4.5, 9, 26, 31].entries()) {
      add({ ifc: 'IFCAIRTERMINAL', pre: 'GRILLE', name: `Rejilla de retorno RR-${li - 1}${gi + 1}`, type: 'Rejilla de retorno 600 × 300', storey: lv.name, group: 'Climatización', mat: 'Aluminio',
        parts: [{ s: box(x - 0.3, x < 20 ? 12.25 : 16.6, zd0 - 0.05, x + 0.3, x < 20 ? 12.55 : 16.9, zd0), c: C.retorno }],
        psets: { 'Propiedades de la rejilla': { 'Caudal (m³/h)': 1200, Tipo: 'Lamas fijas' } } });
    }

    // --- Protección contra incendios: ramales y rociadores ---
    const zs = zc - 0.52; // colectores y ramales bajo las vigas (2 cm) y sobre los ramales de conductos (1 cm)
    const pipe = (name, p0, p1, r, c, props, group = 'Protección contra incendios') => add({ ifc: 'IFCPIPESEGMENT', pre: 'RIGIDSEGMENT', name: `${name} · ${lv.name}`, type: `Tubería ${props.Material} DN${Math.round(r * 2000)}`,
      storey: lv.name, group, mat: props.Material, parts: [{ s: cyl(p0, p1, r), c }],
      psets: { 'Propiedades de la tubería': { 'Diámetro nominal': `DN${Math.round(r * 2000)}`, ...props } }, qty: { Longitud: Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) } });
    pipe('Colector de rociadores sur', [1, 7.2, zs], [35, 7.2, zs], 0.05, C.rociador, { Material: 'Acero negro', Sistema: 'Rociadores', 'Presión de trabajo (bar)': 12 });
    pipe('Colector de rociadores norte', [1, 18.6, zs], [35, 18.6, zs], 0.05, C.rociador, { Material: 'Acero negro', Sistema: 'Rociadores', 'Presión de trabajo (bar)': 12 });
    pipe('Conexión al montante de incendios', [13.85, 9, zs], [13.85, 7.2, zs], 0.05, C.rociador, { Material: 'Acero negro', Sistema: 'Rociadores' });
    for (let k = 0; k < 10; k++) {
      const x = 1.8 + k * 3.6;
      for (const [y0, y1] of [[1, 7.2], [7.2, 10.4], [15.6, 18.6], [18.6, 21]]) {
        if (inCore(x, (y0 + y1) / 2, 0.6) || (x > SHAFT.x0 - 0.5 && x < CORE.x1 + 0.5 && y0 > 7 && y1 < 15)) continue;
        pipe(`Ramal de rociadores ${k + 1}`, [x, y0, zs], [x, y1, zs], 0.0165, C.rociador, { Material: 'Acero negro', Sistema: 'Rociadores' });
        for (let y = y0 + 1.5; y < y1; y += 3) {
          if (inCore(x, y, 0.4)) continue;
          add({ ifc: 'IFCFIRESUPPRESSIONTERMINAL', pre: 'SPRINKLER', name: `Rociador R-${li - 1}.${k + 1}.${Math.round(y)}`, type: 'Rociador colgante K80 68 °C', storey: lv.name, group: 'Protección contra incendios', mat: 'Latón',
            parts: [{ s: cyl([x, y, zs], [x, y, zs - 0.12], 0.012), c: C.rociador }, { s: cyl([x, y, zs - 0.12], [x, y, zs - 0.13], 0.035), c: C.acero }],
            psets: { 'Propiedades del rociador': { 'Factor K': 80, 'Temperatura de disparo (°C)': 68, Respuesta: 'Rápida', Orientación: 'Colgante' } } });
        }
      }
    }

    // --- Electricidad: bandejas y luminarias ---
    const zt = zd0 - 0.12;
    const tray = (name, b) => add({ ifc: 'IFCCABLECARRIERSEGMENT', pre: 'CABLETRAYSEGMENT', name: `${name} · ${lv.name}`, type: 'Bandeja perforada 300 × 60', storey: lv.name, group: 'Electricidad', mat: 'Acero galvanizado',
      solid: b, c: C.bandeja, psets: { 'Propiedades de la bandeja': { Ancho: 0.3, Alto: 0.06, Uso: 'Fuerza y datos', Separador: true } }, qty: { Longitud: Math.max(b.aabb[3] - b.aabb[0], b.aabb[4] - b.aabb[1]) } });
    tray('Bandeja eléctrica oeste', box(1.2, 9.1, zt - 0.06, SHAFT.x0, 9.4, zt));
    tray('Bandeja eléctrica norte', box(14.8, 15.6, zt - 0.06, 35, 15.9, zt));
    add({ ifc: 'IFCELECTRICDISTRIBUTIONBOARD', pre: 'DISTRIBUTIONBOARD', name: `Cuadro secundario de planta · ${lv.name}`, type: 'Cuadro de planta 250 A', storey: lv.name, group: 'Electricidad', mat: 'Chapa de acero',
      parts: [{ s: box(21.7, 9, z0, 22.0, 10.4, z0 + 2), c: C.cuadro }], psets: { 'Propiedades del cuadro': { 'Intensidad nominal (A)': 250, Circuitos: 36 } } });
    for (let ix = 0; ix < 10; ix++) {
      for (let iy = 0; iy < 6; iy++) {
        const x = 1.2 + ix * 3.6, y = 2.7 + iy * 3.6;
        if (inCore(x, y, 0.8) || (x > SHAFT.x0 - 0.8 && x < CORE.x1 && y > 7.4 && y < 14.6) || (x > 29 && y > 15.2)) continue;
        add({ ifc: 'IFCLIGHTFIXTURE', pre: 'POINTSOURCE', name: `Luminaria L-${li - 1}.${ix + 1}.${iy + 1}`, type: 'Luminaria LED suspendida 1200 × 300 40 W', storey: lv.name, group: 'Iluminación', mat: 'Aluminio + difusor opal',
          parts: [{ s: box(x - 0.6, y - 0.15, zd0 - 0.3, x + 0.6, y + 0.15, zd0 - 0.24), c: C.luminaria }, { s: cyl([x, y, zd0 - 0.24], [x, y, zc], 0.004), c: C.acero }],
          psets: { 'Propiedades de la luminaria': { 'Potencia (W)': 40, 'Flujo (lm)': 5200, 'Temperatura de color (K)': 4000, Regulación: 'DALI' } } });
      }
    }
  }

  // ---------- Montantes del patinillo (del sótano a la cubierta) ----------
  const zTop = ZROOF + 0.6;
  add({ ifc: 'IFCDUCTSEGMENT', pre: 'RIGIDSEGMENT', name: 'Montante de impulsión', type: 'Conducto rectangular 1000 × 500', storey: 'Planta baja', group: 'Climatización', mat: 'Chapa galvanizada + lana mineral 25 mm',
    solid: box(13.4, 12.2, H_PB - 1, 14.3, 13.6, zTop), c: C.conducto, psets: { 'Propiedades del conducto': { Sección: '1000 × 500 mm', 'Caudal (m³/h)': 84000, Sistema: 'Impulsión' } }, qty: { Longitud: zTop - H_PB + 1 } });
  add({ ifc: 'IFCDUCTSEGMENT', pre: 'RIGIDSEGMENT', name: 'Montante de retorno', type: 'Conducto rectangular 800 × 500', storey: 'Planta baja', group: 'Climatización', mat: 'Chapa galvanizada',
    solid: box(13.4, 10.6, H_PB - 1, 14.3, 11.8, zTop), c: C.retorno, psets: { 'Propiedades del conducto': { Sección: '800 × 500 mm', 'Caudal (m³/h)': 70000, Sistema: 'Retorno' } }, qty: { Longitud: zTop - H_PB + 1 } });
  const riser = (name, x, y, r, c, props, group, from = -H_SOT + 0.3) => add({ ifc: 'IFCPIPESEGMENT', pre: 'RIGIDSEGMENT', name, type: `Montante ${props.Material} DN${Math.round(r * 2000)}`, storey: 'Sótano 1', group,
    mat: props.Material, parts: [{ s: cyl([x, y, from], [x, y, zTop], r), c }], psets: { 'Propiedades de la tubería': { 'Diámetro nominal': `DN${Math.round(r * 2000)}`, ...props } }, qty: { Longitud: zTop - from } });
  riser('Montante de incendios', 13.85, 9.0, 0.075, C.rociador, { Material: 'Acero negro', Sistema: 'Rociadores', 'Presión de prueba (bar)': 15 }, 'Protección contra incendios');
  riser('Montante de agua helada (impulsión)', 13.65, 9.7, 0.0625, C.aguaHelada, { Material: 'Acero negro aislado', Sistema: 'Agua helada 7 °C' }, 'Agua helada', 2);
  riser('Montante de agua helada (retorno)', 14.05, 9.7, 0.0625, C.aguaRetorno, { Material: 'Acero negro aislado', Sistema: 'Agua helada 12 °C' }, 'Agua helada', 2);
  riser('Montante de agua fría', 13.65, 10.25, 0.032, C.deposito, { Material: 'Polipropileno PP-R', Sistema: 'Agua de consumo' }, 'Fontanería');

  // ---------- Cubierta técnica ----------
  const ahu = (name, x0, y0) => add({ ifc: 'IFCUNITARYEQUIPMENT', pre: 'AIRHANDLER', name, type: 'Unidad de tratamiento de aire 42 000 m³/h', storey: ROOF, group: 'Climatización', mat: 'Panel sándwich de acero',
    parts: [{ s: box(x0, y0, ZROOF + 0.2, x0 + 9, y0 + 2.6, ZROOF + 2.6), c: C.equipo }, { s: box(x0 - 0.2, y0, ZROOF, x0 + 9.2, y0 + 2.6, ZROOF + 0.2), c: C.acero },
      { s: box(x0 + 0.3, y0 - 0.05, ZROOF + 0.6, x0 + 1.8, y0, ZROOF + 2.2), c: C.equipoOsc }, { s: box(x0 + 7.2, y0 + 2.6, ZROOF + 0.6, x0 + 8.7, y0 + 2.65, ZROOF + 2.2), c: C.equipoOsc }],
    psets: { 'Propiedades del equipo': { 'Caudal de impulsión (m³/h)': 42000, 'Recuperador de calor': 'Rotativo, eficiencia 78 %', Filtros: 'ePM1 55 % + ePM10 50 %', 'Potencia frigorífica (kW)': 260, 'Nivel sonoro (dBA)': 68 }, 'Datos de obra': obra('Instalaciones', 'Pendiente') } });
  ahu('UMA-01', 2, 9.5);
  ahu('UMA-02', 2, 13.2);
  add({ ifc: 'IFCDUCTSEGMENT', pre: 'RIGIDSEGMENT', name: 'Conducto de impulsión de las UMA', type: 'Conducto rectangular 1000 × 500', storey: ROOF, group: 'Climatización', mat: 'Chapa galvanizada + aislamiento exterior',
    solid: box(11.2, 12.2, ZROOF + 0.6, 14.3, 13.6, ZROOF + 1.1), c: C.conducto, psets: { 'Propiedades del conducto': { Sección: '1000 × 500 mm', 'Caudal (m³/h)': 84000, Sistema: 'Impulsión' } }, qty: { Longitud: 3.1 } });
  add({ ifc: 'IFCDUCTSEGMENT', pre: 'RIGIDSEGMENT', name: 'Conducto de retorno de las UMA', type: 'Conducto rectangular 800 × 500', storey: ROOF, group: 'Climatización', mat: 'Chapa galvanizada + aislamiento exterior',
    solid: box(11.2, 10.6, ZROOF + 0.6, 14.3, 11.8, ZROOF + 1.1), c: C.retorno, psets: { 'Propiedades del conducto': { Sección: '800 × 500 mm', 'Caudal (m³/h)': 70000, Sistema: 'Retorno' } }, qty: { Longitud: 3.1 } });
  const chiller = (name, x0) => add({ ifc: 'IFCCHILLER', pre: 'AIRCOOLED', name, type: 'Enfriadora aire-agua 350 kW, R-1234ze', storey: ROOF, group: 'Agua helada', mat: 'Acero lacado',
    parts: [{ s: box(x0, 2, ZROOF + 0.2, x0 + 2.3, 7.8, ZROOF + 2.4), c: C.equipo }, { s: box(x0 - 0.1, 2, ZROOF, x0 + 2.4, 7.8, ZROOF + 0.2), c: C.acero },
      ...[3, 4.9, 6.8].map((y) => ({ s: cyl([x0 + 1.15, y, ZROOF + 2.4], [x0 + 1.15, y, ZROOF + 2.55], 0.75), c: C.equipoOsc }))],
    psets: { 'Propiedades del equipo': { 'Potencia frigorífica (kW)': 350, EER: 3.2, Refrigerante: 'R-1234ze', 'Nivel sonoro (dBA)': 78 }, 'Datos de obra': obra('Instalaciones', 'Pendiente') } });
  chiller('Enfriadora EF-01', 22);
  chiller('Enfriadora EF-02', 25.5);
  add({ ifc: 'IFCCOOLINGTOWER', pre: 'MECHANICALINDUCEDDRAFT', name: 'Torre de refrigeración TR-01', type: 'Torre de circuito cerrado 400 kW', storey: ROOF, group: 'Agua helada', mat: 'Acero galvanizado',
    parts: [{ s: box(30, 14, ZROOF, 34, 18, ZROOF + 3.5), c: C.equipo }, { s: cyl([32, 16, ZROOF + 3.5], [32, 16, ZROOF + 4.1], 1.6), c: C.equipoOsc }],
    psets: { 'Propiedades del equipo': { 'Potencia disipada (kW)': 400, 'Caudal de agua (m³/h)': 68 } } });
  for (const [i, x] of [22.5, 24, 25.5, 27].entries()) {
    add({ ifc: 'IFCPUMP', pre: 'ENDSUCTION', name: `Bomba de agua helada B-0${i + 1}`, type: 'Bomba en línea 30 m³/h', storey: ROOF, group: 'Agua helada', mat: 'Fundición',
      parts: [{ s: box(x, 9.5, ZROOF, x + 0.9, 10.4, ZROOF + 0.3), c: C.acero }, { s: cyl([x + 0.45, 9.95, ZROOF + 0.3], [x + 0.45, 9.95, ZROOF + 1], 0.25), c: C.aguaHelada }],
      psets: { 'Propiedades de la bomba': { 'Caudal (m³/h)': 30, 'Altura (mca)': 22, 'Potencia (kW)': 4, Variador: true } } });
  }
  const zp = ZROOF + 0.6;
  const roofPipe = (name, pts, r, c, sys) => {
    for (let i = 0; i < pts.length - 1; i++) {
      add({ ifc: 'IFCPIPESEGMENT', pre: 'RIGIDSEGMENT', name: `${name} (${i + 1})`, type: `Tubería acero DN${Math.round(r * 2000)}`, storey: ROOF, group: 'Agua helada', mat: 'Acero negro aislado',
        parts: [{ s: cyl(pts[i], pts[i + 1], r), c }], psets: { 'Propiedades de la tubería': { 'Diámetro nominal': `DN${Math.round(r * 2000)}`, Sistema: sys, Aislamiento: 'Coquilla elastomérica 32 mm' } },
        qty: { Longitud: Math.hypot(...[0, 1, 2].map((k) => pts[i + 1][k] - pts[i][k])) } });
    }
  };
  roofPipe('Colector de agua helada (impulsión)', [[13.65, 9.7, zTop], [13.65, 8.6, zTop], [23.2, 8.6, zTop], [23.2, 8.6, zp]], 0.0625, C.aguaHelada, 'Agua helada 7 °C');
  roofPipe('Colector de agua helada (retorno)', [[14.05, 9.7, zTop + 0.25], [14.05, 8.2, zTop + 0.25], [26.7, 8.2, zTop + 0.25], [26.7, 8.2, zp]], 0.0625, C.aguaRetorno, 'Agua helada 12 °C');
  roofPipe('Agua helada a las UMA', [[13.65, 8.6, zTop], [11.6, 8.6, zTop], [11.6, 9.6, zTop]], 0.05, C.aguaHelada, 'Agua helada 7 °C');
  // Interferencia a propósito para revisar con «distancia mínima»: el ramal de condensación pasa a través de la viga
  add({ ifc: 'IFCPIPESEGMENT', pre: 'RIGIDSEGMENT', name: 'Desagüe de condensados (interferencia con viga)', type: 'Tubería PVC DN40', storey: 'Planta 3', group: 'Fontanería', mat: 'PVC',
    parts: [{ s: cyl([7.2 - 1.2, 3, LEVELS[4].z + H - TS - 0.3], [7.2 + 1.2, 3, LEVELS[4].z + H - TS - 0.3], 0.02), c: [0.45, 0.45, 0.45, 1] }],
    psets: { 'Propiedades de la tubería': { 'Diámetro nominal': 'DN40', Sistema: 'Condensados', Observaciones: 'Atraviesa la viga del eje B: revisar' }, 'Datos de obra': obra('Instalaciones', 'Pendiente de revisar') } });
  return els;
}

/** Datos del edificio para dibujar sus planos y situar las tareas del proyecto de ejemplo (nº 242). */
export function buildingData() {
  return {
    elements: buildOffice(), gx: GX, gy: GY, levels: [...LEVELS, { name: ROOF, z: ZROOF, h: 4 }],
    /** Centro de la primera pieza de un elemento (cajas y tubos). */
    centerOf(e) {
      const s = e.parts?.[0].s || e.solid;
      const [a, b] = s.cyl ? [s.p0, s.p1] : [s.aabb.slice(0, 3), s.aabb.slice(3)];
      return a.map((v, i) => (v + b[i]) / 2);
    },
  };
}

/** Texto IFC4 del edificio de oficinas de ejemplo. */
export function buildingIfc(elements = buildOffice()) {
  return writeIfc(elements, {
    project: ['Torre Mirador (ejemplo PlanMark)', 'Edificio de oficinas de 7 plantas con sótano, para probar el visor 3D'],
    site: 'Parcela', building: 'Torre Mirador', file: 'torre-mirador-ejemplo.ifc',
    storeys: [...LEVELS.map((l) => [l.name, l.z]), [ROOF, ZROOF]],
  });
}
