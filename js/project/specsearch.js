// Preguntar a los documentos de Especificaciones (nº 289): busca y cita, no redacta. De la pregunta se quedan las palabras con
// contenido, se buscan con sus variantes (plurales, familia de palabras, sinónimos de obra en español e inglés y erratas) y se ordenan
// los párrafos con BM25, premiando los que las tienen todas. Todo en el dispositivo y sin conexión.

import { fold } from '../plans/plantext.js';

const STOP = new Set(`a al algo algun alguna algunas alguno algunos ante antes aqui asi aun cada como con contra cual cuales cuando cuanta cuantas cuanto cuantos de debe deben deberia
del desde donde dos e el ella ellas ellos en entre era es esa esas ese eso esos esta estan estas este esto estos fue fueron ha haber hace hacer han hasta hay la las le les lo los mas me mi
muy necesita necesito ni no nos o os otra otro para pero por porque pues que quien quienes se sea sean segun ser si sin sobre solo son su sus tal tambien tan tanto te tener tiene tienen
todo todos tu u un una unas uno unos va van y ya yo dice dicen dime indica indican explica quiero saber puedo puede pueden favor documento documentos proyecto lleva llevan usar usa pasa pasaria ocurre
hola gracias the of and to in is for on with what which`.split(/\s+/));

/** Palabras que en obra se usan una por otra. Cada línea es un grupo; los documentos pueden estar en español o en inglés. */
const SYNONYMS = `ducto conducto duct
tablero cuadro gabinete panel switchboard
tuberia tubo caneria pipe piping
espesor grosor thickness
altura elevacion cota nivel height level
aislamiento aislante insulation
soporte colgador soporteria sujecion support hanger
cable conductor wire cabling
plazo duracion tiempo cronograma schedule deadline
prueba probar ensayo ensayar test protocolo testing
norma codigo estandar normativa standard code
pintura recubrimiento revestimiento painting coating
caudal flujo flow airflow
ruido acustico sonoro noise
humo humos smoke
incendio fuego fire
compuerta damper
ventilador extractor inyector fan
perno tornillo bolt
peso carga weight load
plano dibujo drawing
proteccion proteger protection
sello sellante sellado sealing sealant
distancia separacion holgura clearance distance
inspeccion revision verificacion inspection
mantenimiento maintenance
proveedor fabricante suministrador supplier manufacturer vendor
anclaje fijacion anclar anchor
concreto hormigon concrete
tomacorriente enchufe outlet socket
interruptor breaker disyuntor
tierra earthing grounding
presion pressure
temperatura temperature
velocidad speed velocity
garantia warranty
soldadura soldar welding
acero steel
material materiales materials
ancho anchura width
largo longitud length
diametro diameter
potencia power
tension voltaje voltage
agua water
aire air
entrega entregable deliverable submittal
aprobacion aprobar approval
responsable encargado responsible
color colour`.split('\n').map((l) => l.split(' '));

/** Cantidades: si se pregunta por una, valen más los párrafos con números. */
const AMOUNT = /cuant|espesor|grosor|altura|presion|temperatura|caudal|velocidad|distancia|separacion|diametro|potencia|tension|plazo|dimension|medida|ancho|largo|longitud|peso|nivel|porcentaje|minim|maxim/;

/** Raíz sencilla: sin plural ni vocal final («ductos» y «ducto», «espesores» y «espesor»). */
function stem(w) {
  if (w.length < 4 || /\d/.test(w)) return w;
  let s = w.replace(/ces$/, 'z').replace(/([lrndjzy])es$/, '$1').replace(/s$/, '');
  if (s.length > 4) s = s.replace(/[aeo]$/, '');
  return s;
}
/** Familia: «aislamiento», «aislante», «aislar» y «aislado» → «aisl». */
function family(w) {
  const r = w.replace(/s$/, '').replace(/(amiento|imiento|aciones?|iciones?|acion|icion|adora?|edora?|idora?|antes?|entes?|ados?|adas?|idos?|idas?|aran?|eran?|iran?|an|en|ar|er|ir)$/, '');
  return r.length >= 4 && r !== w ? r : '';
}
/** Palabras de un texto: las normales y los códigos y medidas enteros además de sus partes («ML2-VE-01», «1,5»). */
function words(text) {
  const out = [];
  for (const w of fold(text).match(/[a-z0-9]+(?:[.,\-/][a-z0-9]+)*/g) || []) {
    if (/[.,\-/]/.test(w)) {
      out.push(/^\d+,\d+$/.test(w) ? w.replace(',', '.') : w);
      if (/^[\d.,]+$/.test(w)) continue;
      out.push(...w.split(/[.,\-/]/).filter(Boolean).map(stem));
    } else out.push(stem(w));
  }
  return out;
}

const SYN = new Map(); // raíz → raíces de su grupo
for (const g of SYNONYMS) {
  const all = g.map(stem);
  for (const s of all) SYN.set(s, all);
}

/** ¿A una letra de distancia (cambiada, de más, de menos o dos cruzadas)? */
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  const x = a.length - i - j, y = b.length - i - j;
  return (x <= 1 && y <= 1) || (x === 2 && y === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
}

/** Índice de búsqueda. `docs`: [{ spec, passages }]. Por tandas, para no parar la pantalla con documentos de miles de páginas. */
export async function buildIndex(docs) {
  const items = [];
  const df = new Map();
  const families = new Map();
  let since = performance.now();
  for (const { spec, passages } of docs) {
    const name = new Set(words(`${spec.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ')} ${spec.folder || ''}`));
    for (const [k, x] of passages.entries()) {
      if (k % 20 === 0 && performance.now() - since > 12) {
        await new Promise((r) => setTimeout(r));
        since = performance.now();
      }
      const tf = new Map();
      const list = words(x.t);
      for (const w of list) tf.set(w, (tf.get(w) || 0) + 1);
      for (const w of words(x.h || '')) tf.set(w, (tf.get(w) || 0) + 1.5); // el título del apartado dice de qué trata
      for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1);
      items.push({ spec, k, x, tf, list, name, len: list.length, digits: /\d/.test(x.t) });
    }
  }
  for (const w of df.keys()) {
    const f = family(w);
    if (f) families.set(f, [...(families.get(f) || []), w]);
  }
  return { items, df, families, avg: items.reduce((a, i) => a + i.len, 0) / (items.length || 1), names: new Set(items.flatMap((i) => [...i.name])) };
}

/** Variantes de una palabra que están en los documentos: Map(raíz → cuánto vale). */
function variants(index, raw) {
  const w = stem(raw);
  const out = new Map();
  const add = (x, v) => index.df.has(x) && v > (out.get(x) || 0) && out.set(x, v);
  add(raw.replace(',', '.'), 1);
  add(w, 1);
  for (const s of SYN.get(w) || []) add(s, 0.8);
  for (const root of new Set([family(raw), family(w)])) {
    if (!root) continue;
    add(root, 0.6);
    for (const s of SYN.get(root) || []) add(s, 0.6);
    for (const x of index.families.get(root) || []) add(x, 0.6);
  }
  if (w.length >= 5) for (const x of index.df.keys()) if (x.length > w.length && x.startsWith(w)) add(x, 0.6);
  if (!out.size && w.length >= 5 && !/\d/.test(w)) for (const x of index.df.keys()) if (near(w, x)) add(x, 0.7);
  return out;
}

/** Palabras con contenido de una pregunta. */
function terms(question) {
  const list = (fold(question).match(/[a-z0-9]+(?:[.,\-/][a-z0-9]+)*/g) || []).filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w)));
  return [...new Map(list.map((w) => [stem(w), w])).values()];
}

/**
 * Responde a una pregunta: { hits: [{ spec, k, x, marks }], missing: [palabras que no salen en ningún documento], sure }.
 * `previous`: la pregunta anterior, para «¿y en los tableros?».
 */
export function ask(index, question, previous = '') {
  const fresh = terms(question);
  // «¿Y los soportes?»: lo nuevo manda; lo anterior solo ayuda a elegir
  const list = [...new Set([...fresh, ...(previous && fresh.length && /^[¿\s]*y\b/i.test(question) ? terms(previous) : [])])];
  const N = index.items.length;
  if (!list.length || !N) return { hits: [], missing: [], sure: false, empty: !list.length };
  const q = list.map((raw) => {
    const found = variants(index, raw);
    const n = Math.max(0, ...[...found.keys()].map((x) => index.df.get(x)));
    const inName = index.names.has(stem(raw)); // «según el EDI…»
    const isNew = fresh.includes(raw);
    return { raw, found, inName, isNew, idf: Math.log(1 + (N - n + 0.5) / (n + 0.5)) * (isNew ? 1 : 0.2) };
  });
  const missing = q.filter((t) => !t.found.size && !t.inName).map((t) => t.raw);
  const total = q.reduce((a, t) => a + (t.isNew ? t.idf : 0), 0);
  const amount = AMOUNT.test(fold(question));
  const scored = [];
  for (const it of index.items) {
    let score = 0, covered = 0, body = false;
    const at = [];
    for (const t of q) {
      let tf = 0;
      for (const [x, v] of t.found) if (it.tf.has(x)) tf += v * it.tf.get(x);
      const named = t.inName && it.name.has(stem(t.raw));
      if (tf) {
        body = true;
        score += t.idf * ((tf * 2.2) / (tf + 1.2 * (0.5 + (0.5 * it.len) / index.avg)));
        at.push(it.list.findIndex((x) => t.found.has(x)));
      } else if (named) score += t.idf * 0.5;
      if (t.isNew && (tf || named)) covered += t.idf;
    }
    if (!body) continue;
    const cov = covered / total;
    const near2 = at.filter((i) => i >= 0);
    if (near2.length > 1 && Math.max(...near2) - Math.min(...near2) < 12) score *= 1.15; // juntas en la misma frase
    if (amount && it.digits) score *= 1.15;
    scored.push({ it, cov, score: score * (0.25 + 0.75 * cov * cov) });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0]?.score || 0;
  const marks = new Set(q.flatMap((t) => [...t.found.keys()]));
  const seen = new Set();
  const hits = [];
  for (const s of scored) {
    if (hits.length >= 8 || s.score < best * 0.35) break;
    const key = fold(s.it.x.t).replace(/\W+/g, '').slice(0, 160); // el mismo párrafo repetido en otro sitio
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ spec: s.it.spec, k: s.it.k, x: s.it.x, marks });
  }
  return { hits, missing, sure: !!scored.length && scored[0].cov >= 0.6 };
}

/** Parte un texto en trozos { t, on }: `on` = palabra que coincide con la pregunta. */
export function highlight(text, marks) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/[\p{L}\d]+(?:[.,\-/][\p{L}\d]+)*/gu)) {
    if (!words(m[0]).some((w) => marks.has(w))) continue;
    if (m.index > last) out.push({ t: text.slice(last, m.index), on: false });
    out.push({ t: m[0], on: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last), on: false });
  return out;
}

/** La parte del párrafo que mejor responde, de unas `max` letras y sin cortar palabras. */
export function excerpt(text, marks, max) {
  const rows = text.split('\n');
  if (rows.length > 2 && rows.filter((r) => r.includes(' · ')).length > rows.length * 0.6) {
    // Tabla: la cabecera y las filas que coinciden
    const count = (r) => new Set(highlight(r, marks).filter((p) => p.on).map((p) => fold(p.t))).size;
    const top = Math.max(...rows.slice(1).map(count));
    const body = rows.slice(1).filter((r) => count(r) === top);
    return [rows[0], ...body.slice(0, 4), ...(body.length > 4 ? ['…'] : [])].join('\n');
  }
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max * 1.25) return t;
  const pos = [];
  let at = 0;
  for (const part of highlight(t, marks)) {
    if (part.on) pos.push([at, fold(part.t)]);
    at += part.t.length;
  }
  let from = 0, best = -1;
  for (const [p] of pos) {
    const n = new Set(pos.filter(([x]) => x >= p && x < p + max * 0.8).map(([, w]) => w)).size;
    if (n > best) [best, from] = [n, p];
  }
  // Desde el principio de su frase, si queda cerca
  const dot = Math.max(t.lastIndexOf('. ', from), t.lastIndexOf('; ', from));
  from = dot > 0 && from - dot < max * 0.5 ? dot + 2 : from < max * 0.4 ? 0 : t.indexOf(' ', Math.max(0, from - 60)) + 1;
  let to = from + max >= t.length ? t.length : t.lastIndexOf(' ', from + max);
  if (to <= from) to = Math.min(t.length, from + max);
  return `${from ? '…' : ''}${t.slice(from, to)}${to < t.length ? '…' : ''}`;
}
