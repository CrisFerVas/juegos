// Preguntar a los documentos de Especificaciones (nº 289 y 290): busca y cita, no redacta. Todo en el dispositivo y sin conexión.
// 1. De la pregunta se sacan los conceptos (palabras con contenido) y qué medida espera («¿qué voltaje…?» → voltios).
// 2. Cada concepto se busca con sus variantes: plural, familia («aislante», «aislamiento»), sinónimos de obra en español e inglés, las siglas que el
//    propio documento define («UMA: unidad manejadora de aire») y erratas.
// 3. Los párrafos se ordenan con BM25 (texto, título del apartado y de los que lo contienen), y los mejores se releen frase a frase: gana el
//    que reúne los conceptos en una misma frase, juntos como en la pregunta y con la medida esperada.
// Las mejoras se miden con el examen de `tests/fixtures/specexam.mjs`.

import { fold, STOP, WEAK, SYNONYMS, NAMED, expects, measures } from './specwords.js';

/** Raíz sencilla: sin plural ni vocal final («ductos» y «ducto», «espesores» y «espesor»). */
function stem(w) {
  if (w.length < 4 || /\d/.test(w)) return w;
  let s = w.replace(/ces$/, 'z').replace(/([lrndjzy])es$/, '$1').replace(/s$/, '');
  if (s.length > 4) s = s.replace(/[aeo]$/, '');
  return s;
}
const ENDINGS = /(izaciones|adura|aduras|ajes?|ezas?|izacion|amientos?|imientos?|aciones|iciones|acion|icion|adoras?|edoras?|idoras?|adore?s?|edore?s?|idore?s?|antes?|entes?|izaran?|izados?|izadas?|izar|ados?|adas?|idos?|idas?|aran?|eran?|iran?|ando|iendo|aron|ieron|ables?|ibles?|ias?|an|en|ar|er|ir)$/;
/** Familia: «aislamiento», «aislante», «aislarán» y «aislado» → «aisl». */
function rootOf(w) {
  if (w.length < 4 || /\d/.test(w)) return w;
  const r = w.replace(ENDINGS, '');
  const root = r === w || r.length < 3 ? stem(w).replace(/[aeo]$/, '') : r.replace(/[aeo]$/, '');
  return root.replace(/ue(?=[^aeiou])/, 'o').replace(/ie(?=[^aeiou])/, 'e'); // «sueldan» y «soldar», «cierre» y «cerrar»
}

const WORD = /[a-z0-9]+(?:[.,\-/][a-z0-9]+)*/g;
/** Palabras de un texto ya sin tildes: [[raíz, palabra]]. Los códigos y medidas, enteros además de sus partes («ML2-VE-01», «1,5»). */
function words(folded) {
  const out = [];
  for (const w of folded.match(WORD) || []) {
    if (/[.,\-/]/.test(w)) {
      out.push([/^\d+,\d+$/.test(w) ? w.replace(',', '.') : w, w]);
      if (/^[\d.,]+$/.test(w)) continue;
      for (const x of w.split(/[.,\-/]/)) if (x) out.push([stem(x), x]);
    } else if (/^\d+[a-z]+$/.test(w)) {
      out.push([w, w], [w.match(/^\d+/)[0], w]); // «25mm» también es «25»
    } else out.push([stem(w), w]);
  }
  return out;
}

const SYN = new Map(); // primera raíz → [[grupo, su forma]]
for (const g of SYNONYMS) {
  const forms = g.map((f) => f.map(stem));
  for (const f of forms) SYN.set(f[0], [...(SYN.get(f[0]) || []), [forms, f]]);
}

/** Distancia entre dos palabras (letras cambiadas, de más, de menos o cruzadas), o 9 si es mayor que `max`. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return 9;
  let before = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (before && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return 9;
    [before, prev] = [prev, row];
  }
  return prev[b.length];
}

/** Siglas que define el propio texto: «UMA: unidad manejadora de aire» o «centro de control de motores (CCM)». */
function acronyms(text, into) {
  const add = (abbr, phrase) => {
    const list = (fold(phrase).match(/[a-z]+/g) || []).filter((w) => !STOP.has(w));
    const initials = list.map((w) => w[0]).join('');
    if (list.length < 2 || initials[0] !== fold(abbr)[0]) return;
    // Lo justo: tantas palabras como letras; se aceptan siglas de otro idioma si la definición viene con «:» o «=»
    into.set(stem(fold(abbr)), list.slice(0, Math.max(2, abbr.length)).map(stem));
  };
  for (const m of text.matchAll(/(?<![\p{L}\d])([A-Z]{2,6})\s?[:=]\s+(\p{L}[\p{L} ]{6,70})/gu)) add(m[1], m[2]);
  for (const m of text.matchAll(/((?:\p{L}+ ){2,8})\(([A-Z]{2,6})\)/gu)) {
    const all = m[1].trim().split(' ');
    let n = m[2].length, from = all.length;
    while (from > 0 && n > 0) if (!STOP.has(fold(all[--from]))) n--;
    add(m[2], all.slice(from).join(' '));
  }
}

/** Índice de búsqueda. `docs`: [{ spec, passages }]. Por tandas, para no parar la pantalla con documentos de miles de páginas. */
export async function buildIndex(docs) {
  const items = [];
  const posts = new Map(); // raíz → Map(párrafo → peso)
  const roots = new Map(); // familia → raíces
  const short = new Map(); // siglas
  const known = new Map(); // palabra → raíz, con su familia ya apuntada
  const names = new Map();
  let since = performance.now();
  const learn = ([s, w]) => {
    if (known.has(w)) return;
    known.set(w, s);
    if (STOP.has(w)) return; // «los» no es familia de «losa»
    const r = rootOf(w);
    if (!roots.has(r)) roots.set(r, new Set());
    roots.get(r).add(s);
  };
  for (const { spec, passages } of docs) {
    const name = new Set(words(fold(`${spec.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ')} ${spec.folder || ''}`)).map(([s]) => s));
    for (const s of name) names.set(s, true);
    for (const [k, x] of passages.entries()) {
      if (k % 20 === 0 && performance.now() - since > 12) {
        await new Promise((r) => setTimeout(r));
        since = performance.now();
      }
      const i = items.length;
      const body = words(fold(x.t));
      const head = words(fold(x.h));
      const put = ([s], v) => {
        if (!posts.has(s)) posts.set(s, new Map());
        const m = posts.get(s);
        m.set(i, (m.get(i) || 0) + v);
      };
      for (const w of body) learn(w), put(w, 1);
      for (const w of head) learn(w), put(w, 1.5); // el título del apartado dice de qué trata
      for (const w of words(fold(x.c))) learn(w), put(w, 0.4); // y los de los apartados que lo contienen, un poco
      if (/[A-Z]{2}/.test(x.t)) acronyms(x.t, short);
      items.push({ spec, k, x, list: body.map(([s]) => s), head: head.map(([s]) => s), name, len: body.length });
    }
  }
  return { items, posts, roots, short, names, avg: items.reduce((a, i) => a + i.len, 0) / (items.length || 1) };
}

/** Maneras de decir un concepto que están en los documentos: [{ f: [raíces], v: cuánto vale }]. */
function variants(index, raw) {
  const w = stem(raw);
  const out = new Map();
  const add = (f, v) => {
    const key = f.join(' ');
    if (f.every((s) => index.posts.has(s)) && v > (out.get(key)?.v || 0)) out.set(key, { f, v });
  };
  add([raw.replace(',', '.')], 1);
  add([w], 1);
  if (/\d/.test(raw)) return [...out.values()]; // un código o una medida es ese y no otro
  const root = rootOf(raw);
  for (const s of index.roots.get(root) || []) add([s], 0.75);
  for (const [forms, own] of SYN.get(w) || []) if (own.length === 1) for (const f of forms) {
    add(f, 0.85);
    if (f.length === 1) for (const s of index.roots.get(rootOf(f[0])) || []) add([s], 0.65);
  }
  if (index.short.has(w)) add(index.short.get(w), 0.95);
  if (!out.size && w.length >= 4) {
    for (const s of index.posts.keys()) if (s.length > w.length && w.length >= 5 && s.startsWith(w)) add([s], 0.6);
    const max = w.length >= 9 ? 2 : 1;
    let best = max;
    const close = [];
    if (!out.size) for (const s of index.posts.keys()) {
      if (s[0] !== w[0] || s.length < 4 || /\d/.test(s)) continue;
      const d = distance(w, s, max);
      if (d <= best) {
        if (d < best) close.length = 0;
        best = d;
        close.push(s);
      }
    }
    for (const s of close) add([s], 0.7);
  }
  return [...out.values()];
}

/** Conceptos de una pregunta: [{ raw, weak }]. Las expresiones conocidas («pozo a tierra», «as built») son uno solo. */
function terms(question) {
  const all = fold(question).match(WORD) || [];
  const out = [];
  for (let i = 0; i < all.length; i++) {
    const phrase = (SYN.get(stem(all[i])) || []).map(([forms, own]) => {
      if (own.length < 2) return null;
      let at = i, n = 1;
      while (n < own.length && at + 1 < all.length && (stem(all[at + 1]) === own[n] || STOP.has(all[at + 1]))) if (stem(all[++at]) === own[n]) n++;
      return n === own.length ? { at, forms, n } : null;
    }).filter(Boolean).sort((a, b) => b.n - a.n)[0];
    if (phrase) {
      out.push({ raw: all.slice(i, phrase.at + 1).join(' '), forms: phrase.forms, weak: false });
      i = phrase.at;
    } else if (!STOP.has(all[i]) && (all[i].length > 1 || /\d/.test(all[i]))) out.push({ raw: all[i], weak: WEAK.has(all[i]) });
  }
  return [...new Map(out.map((t) => [stem(t.raw), t])).values()];
}

/** Dónde está una forma en una lista de raíces, con pocas palabras en medio; -1 si no está. */
function find(list, f, from = 0) {
  for (let i = list.indexOf(f[0], from); i >= 0; i = list.indexOf(f[0], i + 1)) {
    if (f.length === 1) return i;
    const near = list.slice(i, i + f.length * 2 + 2);
    if (f.every((s) => near.includes(s))) return i;
  }
  return -1;
}

/** Medidas que contestan. `counted`: con «¿cuántas copias?» vale «tres copias», no cualquier número. */
function found(text, kinds, counted) {
  const all = measures(text, kinds);
  if (kinds[0] !== 'numero' || !counted) return all;
  return all.filter(([, b]) => words(fold(text.slice(b, b + 40))).slice(0, 2).some(([s]) => s === counted));
}

/** ¿La frase dice qué es `raw`? «CCM: …», «… (CCM)», «un CCM es…» */
function defines(sentence, raw) {
  const t = fold(sentence);
  return [`${raw}:`, `${raw} =`, `(${raw})`, `${raw} es `, `${raw} son `, `${raw} se define`].some((x) => t.startsWith(x) || t.includes(`. ${x}`) || (x[0] === '(' ? t.includes(x) : t.includes(` ${x}`)));
}

/** Frases de un párrafo: [[inicio, fin]]. En un PDF el salto de línea no separa frases; en una tabla o una lista, sí. */
function sentences(t) {
  const out = [];
  let from = 0;
  const cut = /(?<=[.;?!])\s+(?=["«(¿]?[A-ZÁÉÍÓÚÑ\d])|\n(?=\s*(?:[-–•*]|[a-z]\)|\d+[.)]\s))/g;
  const marks = t.includes(' · ') ? [...t.matchAll(/\n/g)] : [...t.matchAll(cut)];
  for (const m of marks) {
    if (m.index > from) out.push([from, m.index]);
    from = m.index + m[0].length;
  }
  if (from < t.length) out.push([from, t.length]);
  return out;
}

/**
 * Responde a una pregunta: { hits: [{ spec, k, x, key, marks }], missing: [palabras que no salen en ningún documento], sure }.
 * `key`: la frase que responde. `marks`: lo que hay que señalar (`highlight`, `excerpt`).
 * `previous`: la pregunta anterior, para «¿y en los tableros?».
 */
export function ask(index, question, previous = '') {
  const fresh = terms(question);
  const N = index.items.length;
  if (!fresh.length || !N) return { hits: [], missing: [], sure: false, empty: !fresh.length };
  // «¿Y los soportes?»: lo nuevo manda; lo anterior solo ayuda a elegir
  const follow = previous && /^[¿\s]*(y|e)\b/i.test(question);
  const old = follow ? terms(previous).filter((t) => !fresh.some((f) => stem(f.raw) === stem(t.raw))) : [];
  const only = fresh.every((t) => t.weak); // «equipos»: si no hay más, es lo que se busca
  const want = expects(question);
  if (!want.kinds.length && follow) want.kinds = expects(previous).kinds;

  const q = [...fresh, ...old].map((t, n) => {
    const forms = t.forms ? t.forms.filter((f) => f.every((s) => index.posts.has(s))).map((f) => ({ f, v: 0.9 })) : variants(index, t.raw);
    // Cuánto pesa cada párrafo en este concepto
    const tf = new Map();
    for (const { f, v } of forms) {
      const [first, ...rest] = f.map((s) => index.posts.get(s));
      for (const [i, w] of first) {
        if (rest.some((m) => !m.has(i))) continue;
        if (rest.length && find(index.items[i].list, f) < 0 && find(index.items[i].head, f) < 0) continue;
        tf.set(i, (tf.get(i) || 0) + v * w);
      }
    }
    const isNew = n < fresh.length;
    const inName = index.names.has(stem(t.raw)); // «según el EDI…»
    const weight = (isNew ? 1 : 0.2) * (t.weak && !only ? 0.2 : 1);
    return { ...t, forms, tf, isNew, inName, kinds: !NAMED.test(t.raw) && want.of.get(t.raw),
      // Una palabra que no está en ningún sitio resta seguridad, pero no tanta como para tapar lo demás
      idf: Math.log(1 + (N - tf.size + 0.5) / (tf.size + 0.5)) * weight * (tf.size || inName ? 1 : 0.6) };
  });
  const missing = q.filter((t) => t.isNew && !t.weak && !t.tf.size && !t.inName && !t.kinds).map((t) => t.raw);
  const total = q.reduce((a, t) => a + (t.isNew ? t.idf : 0), 0) || 1;

  // Primera vuelta: BM25 por párrafos
  const first = new Map();
  for (const t of q) for (const [i, tf] of t.tf) {
    const norm = 1.2 * (0.45 + (0.55 * index.items[i].len) / index.avg);
    first.set(i, (first.get(i) || 0) + (t.idf * tf * 2.2) / (tf + norm));
  }
  const top = [...first].map(([i, s]) => {
    let cov = 0;
    for (const t of q) if (t.isNew && (t.tf.has(i) || (t.inName && index.items[i].name.has(stem(t.raw))))) cov += t.idf;
    return { i, s, cov: cov / total };
  }).sort((a, b) => b.s * (0.3 + b.cov) - a.s * (0.3 + a.cov)).slice(0, 80);

  // Segunda vuelta: los mejores, frase a frase
  const counted = want.count && stem(want.count);
  const answers = (text) => found(text, want.kinds, counted).length > 0 || (!counted && / · \d/.test(text)); // en una tabla, la unidad suele ir en la cabecera o falta
  const scored = top.map(({ i, s: words1 }) => {
    let s = words1;
    const it = index.items[i];
    const text = it.x.t;
    const has = q.map((t) => t.tf.has(i) || (t.inName && it.name.has(stem(t.raw))));
    const inHead = q.map((t) => t.forms.some(({ f }) => find(it.head, f) >= 0));
    let best = null;
    const parts = sentences(text);
    for (const [a, b] of parts) {
      const list = words(fold(text.slice(a, b))).map(([x]) => x);
      const value = answers(text.slice(a, b));
      const at = q.map((t) => {
        let p = -1, v = 0;
        for (const form of t.forms) {
          const x = find(list, form.f);
          if (x >= 0 && form.v > v) [p, v] = [x, form.v];
        }
        return { p, v };
      });
      let own = 0;
      q.forEach((t, n) => {
        // La medida esperada vale por su palabra: «a 480 V» contesta «¿qué voltaje?»
        const v = Math.max(at[n].v, t.kinds && value ? 0.9 : 0);
        own += t.idf * (v || (inHead[n] ? 0.45 : 0));
      });
      // Juntas y en el mismo orden que en la pregunta: «agua helada», «bomba contra incendios»
      let pairs = 0;
      for (let n = 1; n < fresh.length; n++) if (at[n].p >= 0 && at[n - 1].p >= 0 && Math.abs(at[n].p - at[n - 1].p) <= 3) pairs++;
      let extra = pairs * 0.08;
      q.forEach((t, n) => {
        if (at[n].p < 0) return;
        if (want.focus.includes(t.raw) && /\d/.test(list[at[n].p + 1] || '')) extra += 0.25; // «qué refrigerante» → «refrigerante R-410A»
        if (want.define && !t.weak && defines(text.slice(a, b), t.raw)) extra += 0.6;
      });
      const score = (own / total) * (!want.kinds.length ? 1 : value ? 1.35 : want.kinds[0] === 'numero' ? 0.9 : 0.7) + extra;
      if (!best || score > best.score) best = { score, value, a, b };
    }
    // La frase de al lado trae un concepto que falta: «sensores de monóxido… Con 100 ppm, la alarma»
    const beside = best && !text.includes(' · ') && best.b - best.a < 260 && parts.find(([a, b]) => (a >= best.b && a - best.b < 3) && q.some((t) => {
      const inside = (x, y) => t.forms.some(({ f }) => find(words(fold(text.slice(x, y))).map(([w]) => w), f) >= 0);
      return t.isNew && !t.weak && !inside(best.a, best.b) && inside(a, b);
    }));
    if (beside) best.b = beside[1];
    // El dato está en la frase siguiente: «Los ventiladores serán axiales. Cada uno moverá 60 m³/s»
    const next = best && want.kinds.length && !best.value && !text.includes(' · ') && parts.find(([a]) => a >= best.b);
    if (next && answers(text.slice(...next))) best.b = next[1];
    let cov = 0, topic = 0, topics = 0;
    const anywhere = !best?.value && want.kinds.length ? answers(text) : best?.value;
    q.forEach((t, n) => {
      if (t.isNew && (has[n] || (t.kinds && anywhere))) cov += t.idf;
    });
    cov /= total;
    // De lo que se pregunta, sin contar la medida: «color de las puertas» no lo contesta el color de otra cosa
    q.forEach((t, n) => {
      if (!t.isNew || t.weak || want.of.has(t.raw)) return;
      topics += t.idf;
      if (has[n]) topic += t.idf;
    });
    // Nombra la medida sin darla, o la da sin nombrarla
    for (const t of q) if (t.kinds) s = t.tf.has(i) ? s * (anywhere ? 1 : 0.6) : s + (anywhere ? t.idf : 0);
    return { it, best, cov, anywhere, topic: topics ? topic / topics : 1, score: s * (0.2 + 0.8 * cov * cov) * (0.3 + (best?.score || 0)) };
  }).sort((x, y) => y.score - x.score);

  const max = scored[0]?.score || 0;
  const vocabulary = new Set(q.flatMap((t) => t.forms.flatMap(({ f }) => f)));
  const seen = new Set();
  const hits = [];
  for (const { it, best, score } of scored) {
    if (hits.length >= 8 || score < max * 0.35) break;
    const same = fold(it.x.t).replace(/\W+/g, '').slice(0, 160); // el mismo párrafo repetido en otro sitio
    if (seen.has(same)) continue;
    seen.add(same);
    hits.push({ spec: it.spec, k: it.k, x: it.x, key: it.x.t.slice(best.a, best.b), marks: { words: vocabulary, kinds: want.kinds[0] === 'numero' && !counted ? [] : want.kinds, counted, a: best.a, b: best.b } });
  }
  // Si se pregunta por una medida concreta y el párrafo no trae ninguna, no es la respuesta
  const empty = (want.count || (want.of.size > 0 && /\b(cuant|cual|que\b)/.test(fold(question)))) && !scored[0]?.anywhere;
  const sure = !!scored.length && !empty && scored[0].topic >= 0.5 && (scored[0].cov >= (missing.length ? 0.7 : 0.5) && scored[0].best.score >= 0.42);
  return { hits, missing, sure };
}

/**
 * Parte un texto en trozos { t, on, key }: `on` = lo que se señala (palabras de la pregunta y, en la frase que responde, la medida);
 * `key` = la frase que responde.
 */
export function highlight(text, marks) {
  const on = [];
  for (const m of text.matchAll(/[\p{L}\d]+(?:[.,\-/][\p{L}\d]+)*/gu)) if (words(fold(m[0])).some(([w]) => marks.words.has(w)) && !STOP.has(fold(m[0]))) on.push([m.index, m.index + m[0].length]);
  for (const [a, b] of found(text.slice(marks.a, marks.b), marks.kinds, marks.counted)) on.push([marks.a + a, marks.a + b]);
  const cuts = [...new Set([0, text.length, marks.a, marks.b, ...on.flat()])].filter((x) => x >= 0 && x <= text.length).sort((x, y) => x - y);
  const out = [];
  for (let n = 1; n < cuts.length; n++) {
    const [a, b] = [cuts[n - 1], cuts[n]];
    const part = { t: text.slice(a, b), on: on.some(([x, y]) => x <= a && y >= b), key: a >= marks.a && b <= marks.b };
    const last = out.at(-1);
    if (last && last.on === part.on && last.key === part.key) last.t += part.t;
    else out.push(part);
  }
  return out;
}

/** Lo que se enseña de un párrafo, de unas `max` letras: la frase que responde y lo que quepa alrededor. Devuelve trozos como `highlight`. */
export function excerpt(text, marks, max) {
  const table = text.includes(' · ');
  const all = highlight(text, marks).map((p) => (table ? p : { ...p, t: p.t.replace(/\s/g, ' ') })); // los saltos de línea del PDF no cuentan
  const dots = { t: '…', on: false, key: false };
  if (table) {
    // Tabla: la cabecera y la fila que responde
    const head = text.indexOf('\n');
    if (head < 0 || marks.a <= head) return clip(all, 0, max * 2);
    return [...clip(all, 0, head + 1), ...clip(all, marks.a, marks.b)];
  }
  if (text.length <= max * 1.25) return all;
  let [a, b] = [marks.a, marks.b];
  for (const [x, y] of sentences(text)) if (x >= b && y - a <= max) b = y; // lo que sigue suele completar la respuesta
  for (const [x, y] of sentences(text).reverse()) if (y <= a && b - x <= max) a = x;
  if (b - a > max * 1.6) b = text.lastIndexOf(' ', a + max * 1.6);
  return [...(a ? [dots] : []), ...clip(all, a, b), ...(b < text.length ? [dots] : [])];
}
function clip(parts, a, b) {
  const out = [];
  let at = 0;
  for (const p of parts) {
    const t = p.t.slice(Math.max(0, a - at), Math.max(0, b - at));
    if (t) out.push({ ...p, t });
    at += p.t.length;
  }
  return out;
}
