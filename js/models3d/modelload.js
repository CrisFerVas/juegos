// Carga de modelos 3D (separado del visor, nº 109): formatos, archivos comprimidos (.gz/.zip/.ifczip), three.js y el
// lector de IFC (web-ifc) bajo demanda, y la conversión de cada formato a mallas de three.js. El visor está en model3d.js.

// web-ifc 0.0.77 (script y wasm) va con la app en vendor/web-ifc (nº 94 y 110)
const IFC_BASE = new URL('../../vendor/web-ifc/', import.meta.url).href;
export const MODEL_EXT = ['glb', 'gltf', 'fbx', 'obj', 'ifc'];
export const FORMAT_LABEL = { glb: 'GLB', gltf: 'glTF', fbx: 'FBX', obj: 'OBJ', ifc: 'IFC' };
/** Formato por la extensión del nombre ('glb', 'ifc'...) o null si no es un modelo 3D. Vale con «.gz» y «.ifczip». */
export const modelFormat = (name = '') => {
  const n = String(name).toLowerCase().replace(/\.gz$/, '');
  if (n.endsWith('.ifczip')) return 'ifc';
  const ext = n.split('.').pop();
  return MODEL_EXT.includes(ext) ? ext : null;
};
/** Compresión del archivo por su nombre: 'gz' (gzip), 'zip' (.zip o .ifczip de Revit) o null. */
export const packOf = (name = '') => (/\.gz$/i.test(name) ? 'gz' : /\.(zip|ifczip)$/i.test(name) ? 'zip' : null);

// ---------- Archivos comprimidos (nº 89) ----------
// Se guardan comprimidos (ocupan mucho menos en el teléfono y en las copias) y se descomprimen al abrirlos con
// DecompressionStream del navegador (gzip y «deflate-raw», el método de los .zip). Sin zip64 (máx. 4 GB).
/** Entradas de un .zip leyendo su directorio central: [{ name, method, csize, usize, off }]. */
async function zipEntries(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) {
    eocd = i;
    break;
  }
  if (eocd < 0) throw new Error('El archivo .zip no es válido');
  const n = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const out = [];
  let p = 0;
  for (let k = 0; k < n && p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50; k++) {
    const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    out.push({
      name: new TextDecoder().decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl)), method: cd.getUint16(p + 10, true),
      csize: cd.getUint32(p + 20, true), usize: cd.getUint32(p + 24, true), off: cd.getUint32(p + 42, true),
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}
/** Primer modelo 3D dentro de un .zip (o null). */
export const zipModel = async (blob) => (await zipEntries(blob)).find((e) => !e.name.endsWith('/') && modelFormat(e.name) && !packOf(e.name)) || null;
/** Devuelve el archivo del modelo listo para leer (descomprimido si hace falta). */
export async function unpackModel(blob, pack) {
  if (!pack) return blob;
  if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador no puede descomprimir el archivo: descomprímelo antes de subirlo');
  const inflate = (b, fmt) => new Response(b.stream().pipeThrough(new DecompressionStream(fmt))).blob();
  if (pack === 'gz') return inflate(blob, 'gzip');
  const e = await zipModel(blob);
  if (!e) throw new Error('El .zip no contiene ningún modelo 3D (IFC, FBX, GLB u OBJ)');
  const head = new DataView(await blob.slice(e.off, e.off + 30).arrayBuffer());
  const start = e.off + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = blob.slice(start, start + e.csize);
  if (e.method === 0) return data;
  if (e.method === 8) return inflate(data, 'deflate-raw');
  throw new Error('El .zip usa una compresión que no se puede leer (guárdalo con «deflate»)');
}

// ---------- Librerías (bajo demanda) ----------
let libsP = null;
export function loadThree() {
  libsP ||= Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')]).then(([THREE, oc]) => ({ THREE, OrbitControls: oc.OrbitControls }));
  libsP.catch(() => (libsP = null));
  return libsP;
}

let ifcApiP = null;
/** Error al descargar las librerías del visor (red, sin conexión o bloqueo del sitio): no es un fallo de la app. */
class LibLoadError extends Error {
  constructor(what, cause) {
    super(`No se pudo cargar ${what}`);
    this.libLoad = true;
    this.cause = cause;
  }
}
async function initIfc(WebIFC, base) {
  const api = new WebIFC.IfcAPI();
  api.SetWasmPath(base, true);
  await api.Init(undefined, true); // un solo hilo: GitHub Pages no permite crossOriginIsolated
  return api;
}
function loadIfcApi() {
  ifcApiP ||= (async () => {
    let WebIFC;
    try {
      WebIFC = await import(`${IFC_BASE}web-ifc-api.js`);
    } catch (e) {
      throw new LibLoadError('el lector de IFC', e);
    }
    let api;
    try {
      api = await initIfc(WebIFC, IFC_BASE);
    } catch (e) {
      throw new LibLoadError('el lector de IFC', e);
    }
    api.W = WebIFC; // constantes de tipos IFC
    return api;
  })();
  ifcApiP.catch(() => (ifcApiP = null));
  return ifcApiP;
}
/** Mensaje para el usuario cuando no se pueden descargar las librerías del visor. */
export function libLoadMessage(what) {
  if (/claudeusercontent\.com|claude\.ai/.test(location.hostname)) {
    return `La vista previa de Claude no deja cargar ${what}. Abre el modelo en la app instalada o en GitHub Pages (crisfervas.github.io/juegos). Los modelos GLB, FBX y OBJ sí se ven aquí.`;
  }
  if (!navigator.onLine) return `Sin conexión: la primera vez se necesita internet para descargar ${what}.`;
  return `No se pudo descargar ${what}. Comprueba la conexión e inténtalo de nuevo.`;
}
/** Suelta el lector IFC: su memoria (cientos de MB con modelos grandes) no se puede reducir, solo liberar entera. */
export function releaseIfcApi() {
  ifcApiP = null;
}

/**
 * Lee de una vez los datos que muestra el panel de propiedades de todos los elementos con geometría (atributos,
 * materiales y conjuntos de propiedades y cantidades, también los de su tipo), recorriendo las relaciones del archivo
 * una sola vez. Así se puede cerrar el lector IFC y liberar su memoria. Cede el hilo a menudo (va en segundo plano).
 */
export async function extractIfcProps(api, modelID, elements, cancelled = () => false) {
  const W = api.W;
  const data = new Map();
  for (const id of elements.keys()) data.set(id, { attrs: {}, mats: [], psets: [] });
  let last = performance.now();
  const tick = async () => {
    if (performance.now() - last < 25) return false;
    await new Promise((r) => setTimeout(r, 0));
    last = performance.now();
    return cancelled();
  };
  const line = (id) => {
    try {
      return api.GetLine(modelID, id, false) || {};
    } catch {
      return {};
    }
  };
  const ids = (type) => {
    if (type == null) return [];
    const v = api.GetLineIDsWithType(modelID, type);
    const out = [];
    for (let i = 0; i < v.size(); i++) out.push(v.get(i));
    return out;
  };
  const refs = (x) => (Array.isArray(x) ? x : x ? [x] : []).map((r) => r?.value).filter((v) => v != null);
  // Atributos
  for (const [id, d] of data) {
    const l = line(id);
    d.attrs = { Name: ifcVal(l.Name), ObjectType: ifcVal(l.ObjectType), Tag: ifcVal(l.Tag), Description: ifcVal(l.Description), PredefinedType: ifcVal(l.PredefinedType), GlobalId: ifcVal(l.GlobalId) };
    if (await tick()) return null;
  }
  // Piso (planta que lo contiene, directamente o a través de un conjunto o un espacio) y sistemas (nº 239)
  const storeys = new Map(ids(W.IFCBUILDINGSTOREY).map((sid) => {
    const l = line(sid);
    return [sid, { name: ifcVal(l.Name) || ifcVal(l.LongName) || 'Piso', elev: Number(l.Elevation?.value) || 0 }];
  }));
  const parent = new Map();
  for (const [type, up, down] of [[W.IFCRELAGGREGATES, 'RelatingObject', 'RelatedObjects'], [W.IFCRELCONTAINEDINSPATIALSTRUCTURE, 'RelatingStructure', 'RelatedElements']]) {
    for (const rid of ids(type)) {
      const r = line(rid), to = refs(r[up])[0];
      for (const o of refs(r[down])) parent.set(o, to);
      if (await tick()) return null;
    }
  }
  for (const [id, d] of data) {
    let x = id;
    for (let k = 0; k < 20 && x != null && !storeys.has(x); k++) x = parent.get(x);
    d.storey = storeys.get(x) || null;
    d.systems = [];
  }
  for (const rid of ids(W.IFCRELASSIGNSTOGROUP)) {
    const r = line(rid);
    const name = ifcVal(line(refs(r.RelatingGroup)[0]).Name);
    if (name) for (const o of refs(r.RelatedObjects)) {
      const d = data.get(o);
      if (d && !d.systems.includes(name)) d.systems.push(name);
    }
    if (await tick()) return null;
  }
  // Conjuntos de propiedades (cada uno se lee una vez aunque lo compartan muchos elementos)
  const psetCache = new Map();
  const pset = (pid) => {
    if (!psetCache.has(pid)) {
      const ps = line(pid);
      const rows = refs(ps.HasProperties || ps.Quantities).map((rid) => {
        const p = line(rid);
        return [ifcVal(p.Name), ifcVal(p.NominalValue ?? p.LengthValue ?? p.AreaValue ?? p.VolumeValue ?? p.CountValue ?? p.WeightValue ?? p.TimeValue)];
      }).filter(([k, v]) => k && v !== '');
      psetCache.set(pid, rows.length ? { id: pid, title: ifcVal(ps.Name) || 'Propiedades', rows } : null);
    }
    return psetCache.get(pid);
  };
  const addPset = (elId, pid) => {
    const d = data.get(elId);
    const ps = d && pset(pid);
    if (ps && !d.psets.includes(ps)) d.psets.push(ps);
  };
  for (const rid of ids(W.IFCRELDEFINESBYPROPERTIES)) {
    const r = line(rid);
    const objs = refs(r.RelatedObjects).filter((o) => data.has(o));
    if (objs.length) for (const pid of refs(r.RelatingPropertyDefinition)) for (const o of objs) addPset(o, pid);
    if (await tick()) return null;
  }
  for (const rid of ids(W.IFCRELDEFINESBYTYPE)) {
    const r = line(rid);
    const objs = refs(r.RelatedObjects).filter((o) => data.has(o));
    if (!objs.length) continue;
    const t = line(refs(r.RelatingType)[0]);
    for (const pid of refs(t.HasPropertySets)) for (const o of objs) addPset(o, pid);
    if (await tick()) return null;
  }
  // Materiales (material simple, capas, listas y constituyentes)
  const matCache = new Map();
  const matNames = (mid, depth = 0) => {
    if (depth > 4) return [];
    if (matCache.has(mid)) return matCache.get(mid);
    const m = line(mid);
    let out = [];
    if (m.ForLayerSet) out = matNames(refs(m.ForLayerSet)[0], depth + 1);
    else if (m.MaterialLayers) out = refs(m.MaterialLayers).flatMap((l) => matNames(refs(line(l).Material)[0], depth + 1));
    else if (m.Materials) out = refs(m.Materials).flatMap((x) => matNames(x, depth + 1));
    else if (m.MaterialConstituents) out = refs(m.MaterialConstituents).flatMap((c) => matNames(refs(line(c).Material)[0], depth + 1));
    else if (m.ForProfileSet) out = matNames(refs(m.ForProfileSet)[0], depth + 1);
    else if (m.MaterialProfiles) out = refs(m.MaterialProfiles).flatMap((pp) => matNames(refs(line(pp).Material)[0], depth + 1));
    else if (m.Name) out = [ifcVal(m.Name)];
    matCache.set(mid, out);
    return out;
  };
  for (const rid of ids(W.IFCRELASSOCIATESMATERIAL)) {
    const r = line(rid);
    const objs = refs(r.RelatedObjects).filter((o) => data.has(o));
    if (!objs.length) continue;
    const names = matNames(refs(r.RelatingMaterial)[0]);
    for (const o of objs) {
      const d = data.get(o);
      for (const n of names) if (n && !d.mats.includes(n)) d.mats.push(n);
    }
    if (await tick()) return null;
  }
  return data;
}

// ---------- IFC ----------
const IFC_NAMES = {
  IFCWALL: 'Muros', IFCWALLSTANDARDCASE: 'Muros', IFCCURTAINWALL: 'Muros cortina', IFCSLAB: 'Losas y forjados', IFCROOF: 'Cubiertas',
  IFCBEAM: 'Vigas', IFCCOLUMN: 'Pilares', IFCMEMBER: 'Perfiles', IFCPLATE: 'Placas', IFCFOOTING: 'Cimentación', IFCPILE: 'Pilotes',
  IFCDOOR: 'Puertas', IFCWINDOW: 'Ventanas', IFCSTAIR: 'Escaleras', IFCSTAIRFLIGHT: 'Tramos de escalera', IFCRAMP: 'Rampas',
  IFCRAMPFLIGHT: 'Tramos de rampa', IFCRAILING: 'Barandillas', IFCCOVERING: 'Revestimientos y falsos techos',
  IFCFURNISHINGELEMENT: 'Mobiliario', IFCFURNITURE: 'Mobiliario', IFCBUILDINGELEMENTPROXY: 'Otros elementos', IFCSPACE: 'Espacios',
  IFCDUCTSEGMENT: 'Conductos', IFCDUCTFITTING: 'Accesorios de conductos', IFCAIRTERMINAL: 'Rejillas y difusores',
  IFCAIRTERMINALBOX: 'Cajas de terminal', IFCDAMPER: 'Compuertas', IFCFAN: 'Ventiladores', IFCUNITARYEQUIPMENT: 'Equipos',
  IFCAIRTOAIRHEATRECOVERY: 'Recuperadores', IFCCHILLER: 'Enfriadoras', IFCCOIL: 'Baterías', IFCPUMP: 'Bombas', IFCBOILER: 'Calderas',
  IFCPIPESEGMENT: 'Tuberías', IFCPIPEFITTING: 'Accesorios de tubería', IFCVALVE: 'Válvulas', IFCTANK: 'Depósitos',
  IFCSANITARYTERMINAL: 'Aparatos sanitarios', IFCFLOWSEGMENT: 'Tramos (conductos y tuberías)', IFCFLOWFITTING: 'Accesorios',
  IFCFLOWTERMINAL: 'Terminales', IFCFLOWCONTROLLER: 'Válvulas y compuertas', IFCFLOWMOVINGDEVICE: 'Bombas y ventiladores',
  IFCENERGYCONVERSIONDEVICE: 'Equipos de climatización', IFCFLOWSTORAGEDEVICE: 'Depósitos', IFCFLOWTREATMENTDEVICE: 'Filtros',
  IFCDISTRIBUTIONCONTROLELEMENT: 'Control', IFCCABLECARRIERSEGMENT: 'Bandejas de cables', IFCCABLECARRIERFITTING: 'Accesorios de bandeja',
  IFCCABLESEGMENT: 'Cables', IFCLIGHTFIXTURE: 'Luminarias', IFCLAMP: 'Lámparas', IFCOUTLET: 'Tomas', IFCSWITCHINGDEVICE: 'Mecanismos',
  IFCELECTRICAPPLIANCE: 'Aparatos eléctricos', IFCDISTRIBUTIONBOARD: 'Cuadros eléctricos', IFCFIRESUPPRESSIONTERMINAL: 'Rociadores',
  IFCALARM: 'Alarmas', IFCSENSOR: 'Sensores', IFCTRANSPORTELEMENT: 'Ascensores', IFCREINFORCINGBAR: 'Armaduras', IFCSITE: 'Terreno',
  IFCELECTRICDISTRIBUTIONBOARD: 'Cuadros eléctricos', IFCELECTRICGENERATOR: 'Grupos electrógenos', IFCCOOLINGTOWER: 'Torres de refrigeración',
  IFCGEOGRAPHICELEMENT: 'Vegetación y entorno',
};
export const ifcTypeLabel = (code) => IFC_NAMES[String(code || '').toUpperCase()] || code || 'Elementos';

/** Textos IFC codificados (\X2\00F3\X0\ = «ó», \X\E9, \S\i). */
function decodeIfc(s) {
  if (typeof s !== 'string') return s;
  return s
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, hex) => (hex.match(/.{4}/g) || []).map((h) => String.fromCharCode(parseInt(h, 16))).join(''))
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (_, c) => String.fromCharCode(c.charCodeAt(0) + 128));
}
export const ifcVal = (v) => {
  if (v == null) return '';
  if (typeof v === 'object' && 'value' in v) v = v.value;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000).replace('.', ',');
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (v === '.T.') return 'Sí';
  if (v === '.F.') return 'No';
  return decodeIfc(String(v));
};

/**
 * Lista numérica que crece por bloques (Float32Array/Uint32Array): con modelos de millones de triángulos, las listas
 * normales de JavaScript ocupan ~4 veces más memoria y el teléfono se queda sin ella al abrir el modelo.
 */
function grow(Type) {
  let a = new Type(4096);
  return {
    n: 0,
    /** Asegura sitio para `k` valores más; devuelve { a, i } para escribir a partir de la posición actual. */
    reserve(k) {
      if (this.n + k > a.length) {
        let cap = a.length;
        while (cap < this.n + k) cap *= 2;
        const b = new Type(cap);
        b.set(a.subarray(0, this.n));
        a = b;
      }
      return { a, i: this.n };
    },
    /** Copia ajustada al tamaño final (la de trabajo se libera). */
    done() {
      const out = a.slice(0, this.n);
      a = null;
      return out;
    },
  };
}

/**
 * Convierte un IFC en mallas de three.js. Para que un modelo con miles de elementos se mueva con fluidez en el móvil,
 * las geometrías se juntan por tipo y color (pocas mallas); cada malla guarda qué tramo de triángulos es de cada elemento
 * (para seleccionar, resaltar y ocultar elementos sueltos).
 */
async function parseIfc(THREE, buf) {
  const api = await loadIfcApi();
  const modelID = api.OpenModel(new Uint8Array(buf), { COORDINATE_TO_ORIGIN: true });
  const buckets = new Map();
  const elements = new Map(); // expressID -> { type, parts: [{ bucket, start, count }] }
  const m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), v = new THREE.Vector3();
  api.StreamAllMeshes(modelID, (flat) => {
    const id = flat.expressID;
    const type = api.GetNameFromTypeCode(api.GetLineType(modelID, id)) || '';
    const el = elements.get(id) || { type, parts: [] };
    elements.set(id, el);
    const placed = flat.geometries;
    for (let i = 0; i < placed.size(); i++) {
      const pg = placed.get(i);
      const geo = api.GetGeometry(modelID, pg.geometryExpressID);
      const verts = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
      const idx = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
      if (!idx.length) {
        // Pieza sin triángulos (Revit exporta algunas): no se dibuja ni debe contar como parte del elemento
        geo.delete();
        continue;
      }
      const c = pg.color;
      const key = `${type}|${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)},${c.w.toFixed(2)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { key, type, color: c, pos: grow(Float32Array), nor: grow(Float32Array), idx: grow(Uint32Array), ranges: [] }));
      m4.fromArray(pg.flatTransformation);
      n3.getNormalMatrix(m4);
      const base = b.pos.n / 3;
      const P = b.pos.reserve(verts.length / 2), Nn = b.nor.reserve(verts.length / 2);
      for (let k = 0; k < verts.length; k += 6) {
        v.set(verts[k], verts[k + 1], verts[k + 2]).applyMatrix4(m4);
        P.a[P.i++] = v.x; P.a[P.i++] = v.y; P.a[P.i++] = v.z;
        v.set(verts[k + 3], verts[k + 4], verts[k + 5]).applyMatrix3(n3).normalize();
        Nn.a[Nn.i++] = v.x; Nn.a[Nn.i++] = v.y; Nn.a[Nn.i++] = v.z;
      }
      b.pos.n = P.i;
      b.nor.n = Nn.i;
      const start = b.idx.n;
      const I = b.idx.reserve(idx.length);
      for (let k = 0; k < idx.length; k++) I.a[I.i++] = idx[k] + base;
      b.idx.n = I.i;
      b.ranges.push({ id, start, count: idx.length });
      el.parts.push({ bucket: b, start, count: idx.length });
      geo.delete();
    }
  });
  // El lector lleva el modelo cerca del origen y pone la altura en Y: `origin` es ese desplazamiento, para volver a los metros del archivo
  const origin = Array.from(api.GetCoordinationMatrix(modelID)).slice(12, 15);
  const root = new THREE.Group();
  root.name = 'IFC';
  const groups = new Map();
  for (const b of buckets.values()) {
    if (!b.idx.n) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(b.pos.done(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(b.nor.done(), 3));
    b.fullIndex = b.idx.done();
    g.setIndex(new THREE.BufferAttribute(b.fullIndex.slice(), 1));
    b.visRanges = b.ranges.map((r) => ({ ...r, vstart: r.start }));
    b.pos = b.nor = b.idx = null;
    const transparent = b.color.w < 0.99;
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(b.color.x, b.color.y, b.color.z), transparent, opacity: b.color.w, side: THREE.DoubleSide, depthWrite: !transparent });
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.ifcBucket = b;
    b.mesh = mesh;
    if (!groups.has(b.type)) {
      const grp = new THREE.Group();
      grp.userData.layerName = ifcTypeLabel(b.type);
      grp.userData.ifcType = b.type;
      groups.set(b.type, grp);
      root.add(grp);
    }
    groups.get(b.type).add(mesh);
  }
  // Por seguridad: solo cuentan las partes que acabaron en una malla dibujada
  for (const el of elements.values()) el.parts = el.parts.filter((p) => p.count && p.bucket.mesh);
  // Los espacios (habitaciones) tapan todo: empiezan ocultos
  for (const [type, grp] of groups) if (/^IFC(SPACE|OPENINGELEMENT)$/i.test(type)) grp.visible = false;
  for (const grp of groups.values()) grp.userData.count = new Set(grp.children.flatMap((m) => m.userData.ifcBucket.ranges.map((r) => r.id))).size;
  return { root, ifc: { api, modelID, elements, origin } };
}

/** Elemento IFC al que pertenece un triángulo tocado. */
export function ifcIdAt(bucket, faceIndex) {
  const at = faceIndex * 3;
  const rs = bucket.visRanges;
  let lo = 0, hi = rs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = rs[mid];
    if (at < r.vstart) hi = mid - 1;
    else if (at >= r.vstart + r.count) lo = mid + 1;
    else return r.id;
  }
  return null;
}

/** Rehace el índice de una malla IFC sin los elementos ocultos. */
export function rebuildIfcBucket(THREE, b, hidden) {
  const keep = b.ranges.filter((r) => !hidden.has(r.id));
  const total = keep.reduce((s, r) => s + r.count, 0);
  const out = new Uint32Array(total);
  let o = 0;
  b.visRanges = keep.map((r) => {
    out.set(b.fullIndex.subarray(r.start, r.start + r.count), o);
    const vr = { ...r, vstart: o };
    o += r.count;
    return vr;
  });
  b.mesh.geometry.setIndex(new THREE.BufferAttribute(out, 1));
  b.mesh.geometry.computeBoundingSphere();
  b.mesh.geometry.computeBoundingBox();
}

// ---------- Otros formatos ----------
export async function parseModel(THREE, format, buf) {
  if (format === 'ifc') return parseIfc(THREE, buf);
  let root;
  if (format === 'glb' || format === 'gltf') {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
    root = gltf.scene;
  } else if (format === 'fbx') {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    root = new FBXLoader().parse(buf, '');
  } else if (format === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    root = new OBJLoader().parse(new TextDecoder().decode(buf));
  } else throw new Error('Formato no admitido');
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (m) m.side = THREE.DoubleSide;
  });
  return { root };
}

/** Capas de un modelo que no es IFC: los hijos del primer nivel con más de un hijo. */
export function defaultLayers(root) {
  let node = root;
  while (node.children.length === 1 && !node.children[0].isMesh) node = node.children[0];
  return node.children.map((c, i) => {
    c.userData.layerName ||= nameOf(c) || `Objeto ${i + 1}`;
    let n = 0;
    c.traverse((o) => o.isMesh && n++);
    c.userData.count = n;
    return c;
  });
}

export const nameOf = (o) => (typeof o?.userData?.name === 'string' && o.userData.name) || o?.name || '';
export const fmtNum = (n) => (Math.round(n * 100) / 100).toLocaleString('es-ES', { maximumFractionDigits: 2 });
