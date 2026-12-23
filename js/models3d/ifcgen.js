// Generador de modelos IFC4 sencillos (nº 139): sólidos extruidos (cajas, prismas, cilindros), huecos, colores, materiales,
// conjuntos de propiedades y cantidades en español. Lo usan los modelos de ejemplo hechos por código: la vivienda de las
// pruebas de mediciones (samplehouse.js) y el edificio de oficinas de ejemplo de la app (samplebuilding.js). Sin dependencias.

// ---------- Geometría ----------
// Sólido = prisma: polígono convexo en el plano (u, v) que parte de `o`, extruido `depth` a lo largo de w = u × v.
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const X = [1, 0, 0];
export const Y = [0, 1, 0];
/** Caja alineada con los ejes, de (x0, y0, z0) a (x1, y1, z1). */
export const box = (x0, y0, z0, x1, y1, z1) => ({ o: [x0, y0, z0], u: X, v: Y, pts: [[0, 0], [x1 - x0, 0], [x1 - x0, y1 - y0], [0, y1 - y0]], depth: z1 - z0, aabb: [x0, y0, z0, x1, y1, z1] });
/** Prisma general. */
export const prism = (o, u, v, pts, depth) => ({ o, u, v, pts, depth });
/** Cilindro de p0 a p1 (tuberías). */
export const cyl = (p0, p1, r) => ({ cyl: true, p0, p1, r });

/** Caja menos huecos (todos alineados con los ejes): se trocea en celdas y se quitan las que caen dentro de un hueco. */
export function carve(b, holes) {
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

/**
 * Texto IFC4 a partir de una lista de elementos `{ ifc, pre, name, type, storey, mat, parts | solid + holes + c, psets, qty,
 * ow/oh (puertas y ventanas) }`. `meta` = { project: [nombre, descripción], site, building, storeys: [[nombre, cota]], file }.
 * Los conjuntos de propiedades iguales se comparten entre elementos (el archivo pesa mucho menos en modelos grandes).
 */
export function writeIfc(elements, meta) {
  const lines = [];
  let id = 0, g = 0;
  const L = (txt) => {
    lines.push(`#${++id}=${txt};`);
    return `#${id}`;
  };
  const G = () => guid(++g);
  // Puntos y direcciones repetidos se escriben una sola vez (en modelos grandes el archivo pesa casi la mitad)
  const shared = new Map();
  const once = (txt) => shared.get(txt) || (shared.set(txt, L(txt)), shared.get(txt));
  const pt = (p) => once(`IFCCARTESIANPOINT((${p.map(fmt).join(',')}))`);
  const dir = (d) => once(`IFCDIRECTION((${d.map(fmt).join(',')}))`);
  const origin = pt([0, 0, 0]), zAxis = dir([0, 0, 1]), xAxis = dir([1, 0, 0]);
  const world = L(`IFCAXIS2PLACEMENT3D(${origin},${zAxis},${xAxis})`);
  const ctx = L(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`);
  const units = L(`IFCUNITASSIGNMENT((${[L("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)"), L("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)"), L("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)"), L("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)")].join(',')}))`);
  const project = L(`IFCPROJECT(${G()},$,${ifcStr(meta.project[0])},${ifcStr(meta.project[1] || '')},$,$,$,(${ctx}),${units})`);
  const place = (rel) => L(`IFCLOCALPLACEMENT(${rel || '$'},${world})`);
  const sitePl = place(), site = L(`IFCSITE(${G()},$,${ifcStr(meta.site || 'Parcela')},$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = place(sitePl), bld = L(`IFCBUILDING(${G()},$,${ifcStr(meta.building)},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  L(`IFCRELAGGREGATES(${G()},$,$,$,${project},(${site}))`);
  L(`IFCRELAGGREGATES(${G()},$,$,$,${site},(${bld}))`);
  const storeys = {};
  for (const [name, elev] of meta.storeys) {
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

  const psetCache = new Map();
  const systems = new Map(); // sistema o partida (`group`) → elementos
  for (const e of elements) {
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
    e.line = Number(el.slice(1)); // su número en el archivo (expressID): lo usan las tareas de ejemplo (nº 240)
    if (e.group) systems.has(e.group) ? systems.get(e.group).push(el) : systems.set(e.group, [el]);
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
      const key = `${pname}|${JSON.stringify(props)}`;
      if (!psetCache.has(key)) {
        const ps = Object.entries(props).map(([k, v]) => L(`IFCPROPERTYSINGLEVALUE(${ifcStr(k)},$,${val(v)},$)`));
        psetCache.set(key, { id: L(`IFCPROPERTYSET(${G()},$,${ifcStr(pname)},$,(${ps.join(',')}))`), els: [] });
      }
      psetCache.get(key).els.push(el);
    }
    if (e.qty) {
      const qs = Object.entries(e.qty).map(([k, v]) => {
        const kind = /Área/.test(k) ? 'AREA' : /Volumen/.test(k) ? 'VOLUME' : 'LENGTH';
        return L(`IFCQUANTITY${kind}(${ifcStr(k)},$,$,${fmt(v)},$)`);
      });
      L(`IFCRELDEFINESBYPROPERTIES(${G()},$,$,$,(${el}),${L(`IFCELEMENTQUANTITY(${G()},$,${ifcStr('Cantidades')},$,$,(${qs.join(',')}))`)})`);
    }
  }
  for (const p of psetCache.values()) L(`IFCRELDEFINESBYPROPERTIES(${G()},$,$,$,(${p.els.join(',')}),${p.id})`);
  for (const st of Object.values(storeys)) if (st.items.length) L(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G()},$,$,$,(${st.items.join(',')}),${st.id})`);
  for (const [name, els] of systems) L(`IFCRELASSIGNSTOGROUP(${G()},$,$,$,(${els.join(',')}),$,${L(`IFCSYSTEM(${G()},$,${ifcStr(name)},$,$)`)})`);
  for (const m of mats.values()) L(`IFCRELASSOCIATESMATERIAL(${G()},$,$,$,(${m.els.join(',')}),${m.id})`);
  return [
    'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');",
    `FILE_NAME('${meta.file}','2026-01-01T00:00:00',('PlanMark'),('PlanMark'),'PlanMark','PlanMark','');`,
    "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n');
}

