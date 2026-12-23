// Buscar elementos en el modelo 3D (nº 239): por nombre, tipo, marca, medidas, piso, sistema o cualquier propiedad, y un árbol por
// piso, sistema y tipo para resaltarlos (atenuando lo demás) o verlos solos. Los datos los da el visor (`getEntries`), cada elemento:
//   { sel, name, type, sub, storey: { name, elev } | null, systems: [], text, psets: [{ rows }] }
import { esc } from '../core/ui.js';
import { icon } from '../core/icons.js';

const MAX_ROWS = 150; // filas de una vez: listas de miles bloquearían el teléfono

/** Texto comparable: sin tildes, en minúsculas y con las medidas pegadas («600 × 400» = «600x400»). */
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/×/g, 'x').replace(/(\d)\s*x\s*(?=\d)/g, '$1x');
const tight = (s) => s.replace(/[\s\-_.·/]+/g, '');

// Otras formas de llamar en obra a cada tipo (en Perú y en España)
const ALIAS = {
  Pilares: 'columnas', Conductos: 'ductos', 'Accesorios de conductos': 'ductos codos', 'Cuadros eléctricos': 'tableros', Rociadores: 'sprinklers aspersores',
  Compuertas: 'dampers', Enfriadoras: 'chillers', 'Torres de refrigeración': 'torres de enfriamiento', 'Revestimientos y falsos techos': 'cielo raso',
  'Tomas': 'tomacorrientes', Mecanismos: 'interruptores', 'Cimentación': 'zapatas', 'Grupos electrógenos': 'generadores', 'Bandejas de cables': 'bandejas electricas', 'Depósitos': 'tanques cisternas',
};

const hayOf = (e) => (e.hay ??= norm(`${e.name} ${e.type} ${ALIAS[e.type] || ''} ${e.text || ''} ${e.storey?.name || ''} ${e.systems.join(' ')}`) + ` ${tight(norm(e.name))} ${tight(norm(e.text))}`);
/** ¿Está la palabra? Un número suelto debe ser ese número: «planta 3» no encuentra «300» ni «R3». */
const matcher = (w) => {
  if (/^\d+$/.test(w)) {
    const re = new RegExp(`(?:^|[^a-z0-9]|\\dx)${w}(?!\\d)`);
    return (t) => re.test(t);
  }
  return (t) => t.includes(w) || (/\d/.test(w) && t.includes(tight(w)));
};

/** Elementos que cumplen todas las palabras, los que lo llevan en el nombre primero. `inProps`: solo aparecían en sus propiedades. */
function searchEntries(entries, query) {
  const q = norm(query).trim();
  if (!q) return { list: [], inProps: false };
  const tests = q.split(/\s+/).map(matcher);
  let list = entries.filter((e) => tests.every((t) => t(hayOf(e))));
  const inProps = !list.length;
  if (inProps) {
    const cache = new Map(); // muchos elementos comparten el mismo conjunto de propiedades
    const textOf = (ps) => {
      if (!cache.has(ps)) cache.set(ps, norm(ps.rows.map((r) => r.join(' ')).join(' ')));
      return cache.get(ps);
    };
    list = entries.filter((e) => {
      const t = `${hayOf(e)} ${(e.psets || []).map(textOf).join(' ')}`;
      return tests.every((x) => x(t));
    });
  }
  const rank = (e) => {
    const n = norm(e.name);
    return n.startsWith(q) ? 0 : n.includes(q) ? 1 : tests.every((t) => t(n)) ? 2 : 3;
  };
  const ranked = list.map((e) => [rank(e), e]);
  ranked.sort((a, b) => a[0] - b[0] || byName(a[1], b[1]));
  return { list: ranked.map((x) => x[1]), inProps };
}
const collator = new Intl.Collator('es', { numeric: true });
const byName = (a, b) => collator.compare(a.name, b.name);

const MODES = { storey: 'Pisos', system: 'Sistemas', type: 'Tipos', layer: 'Capas' };
/** Grupos de un modo: [{ name, list }]. Los pisos, de abajo arriba. */
function groupBy(entries, mode) {
  const m = new Map();
  const add = (name, e, order = 0) => {
    if (!m.has(name)) m.set(name, { name, list: [], order });
    m.get(name).list.push(e);
  };
  for (const e of entries) {
    if (mode === 'storey') add(e.storey?.name || 'Sin piso', e, e.storey ? Number(e.storey.elev) || 0 : Infinity);
    else if (mode === 'system') for (const s of e.systems.length ? e.systems : ['Sin sistema']) add(s, e, e.systems.length ? 0 : 1);
    else add((mode === 'layer' ? e.layer : e.type) || 'Otros', e);
  }
  return [...m.values()].sort((a, b) => (a.order === b.order ? 0 : a.order - b.order) || collator.compare(a.name, b.name));
}

/**
 * Panel de búsqueda. `getEntries()` → promesa con los elementos; `show(list, focusAll)` resalta y encuadra; `isolate(list, label)` deja solo
 * esos; `clear()` quita el resalte. Devuelve { open, close, isOpen }.
 */
export function createModelSearch({ wrap, compactOnPick, getEntries, show, isolate, clear, onToggle }) {
  const el = document.createElement('section');
  el.className = 'm3d-search hidden';
  el.setAttribute('aria-label', 'Buscar en el modelo');
  el.innerHTML = `
    <div class="m3d-search-bar">${icon('search', 18)}
      <input type="search" placeholder="Nombre, medida, piso..." aria-label="Buscar en el modelo" autocomplete="off" enterkeyhint="search" />
      <button type="button" class="icon-btn icon-btn-sm" data-s="close" aria-label="Cerrar la búsqueda">✕</button></div>
    <div class="m3d-search-nav hidden">
      <button type="button" class="icon-btn icon-btn-sm" data-s="prev" aria-label="Anterior">${icon('back', 18)}</button>
      <span class="m3d-search-now" aria-live="polite"></span>
      <button type="button" class="icon-btn icon-btn-sm m3d-search-next" data-s="next" aria-label="Siguiente">${icon('back', 18)}</button>
      <button type="button" class="btn btn-sm m3d-search-list" data-s="list">Lista</button></div>
    <div class="m3d-search-body"></div>`;
  wrap.appendChild(el);
  const input = el.querySelector('input'), body = el.querySelector('.m3d-search-body'), nav = el.querySelector('.m3d-search-nav');
  let entries = null, modes = [], mode = '', list = [], at = -1, timer = 0;
  let rows = []; // listas que hay detrás de cada botón pintado
  const openGroups = new Set();

  const ref = (l) => rows.push(l) - 1;
  const itemHTML = (l, i) => {
    const e = l[i];
    return `<button type="button" class="m3d-row m3d-item${l === list && i === at ? ' active' : ''}" data-item="${i}" data-ref="${ref(l)}"><span>${esc(e.name)}</span><small>${esc([e.type !== e.name && e.type, e.storey?.name, e.layer].filter(Boolean).join(' · '))}</small></button>`;
  };
  const itemsHTML = (l) => l.slice(0, MAX_ROWS).map((_, i) => itemHTML(l, i)).join('') + (l.length > MAX_ROWS ? `<p class="muted small m3d-more">Se muestran ${MAX_ROWS} de ${l.length}. Escribe algo más para afinar.</p>` : '');
  const actsHTML = (l, name) => `<button type="button" class="m3d-chip m3d-chip-sm" data-show="${ref(l)}" aria-label="Ver ${esc(name)}">Ver</button><button type="button" class="m3d-chip m3d-chip-sm" data-only="${ref(l)}" data-name="${esc(name)}" aria-label="Aislar ${esc(name)}">Aislar</button>`;
  const groupHTML = (g, key, level) => {
    const open = openGroups.has(key);
    let inner = '';
    if (open) {
      const subs = level === 0 && (mode === 'storey' || mode === 'system') ? groupBy(g.list, 'type') : null;
      inner = `<div class="m3d-sub">${subs ? subs.map((s) => groupHTML(s, `${key}|${s.name}`, 1)).join('') : itemsHTML((g.list = [...g.list].sort(byName)))}</div>`;
    }
    return `<div class="m3d-group"><div class="m3d-ghead"><button type="button" class="m3d-gname" data-group="${esc(key)}" aria-expanded="${open}">${icon(open ? 'chevronDown' : 'chevronRight', 16)}<span>${esc(g.name)}</span><small>${g.list.length}</small></button>${actsHTML(g.list, g.name)}</div>${inner}</div>`;
  };

  function draw() {
    if (!entries) return;
    rows = [];
    const q = input.value.trim();
    if (q) {
      body.innerHTML = list.length
        ? `<div class="m3d-ghead m3d-rhead"><strong>${list.length} elemento${list.length === 1 ? '' : 's'}</strong>${actsHTML(list, 'los resultados')}</div>${itemsHTML(list)}`
        : `<p class="m3d-info-empty">No hay ningún elemento con «${esc(q)}».</p>`;
    } else {
      body.innerHTML = `${modes.length > 1 ? `<div class="seg-toggle m3d-seg">${modes.map((m) => `<button type="button" data-mode="${m}" class="${m === mode ? 'active' : ''}">${MODES[m]}</button>`).join('')}</div>` : ''}
        ${groupBy(entries, mode).map((g) => groupHTML(g, `${mode}|${g.name}`, 0)).join('') || '<p class="m3d-info-empty">El modelo no tiene elementos con nombre.</p>'}`;
    }
  }
  const drawNav = () => {
    nav.classList.toggle('hidden', at < 0 && !el.classList.contains('compact'));
    el.classList.toggle('single', list.length < 2 || at < 0);
    nav.querySelector('.m3d-search-now').innerHTML = at >= 0 ? `<b>${esc(list[at].name)}</b> <small>${at + 1} de ${list.length}</small>` : esc(nav.dataset.label || '');
  };
  const compact = (on) => el.classList.toggle('compact', on && compactOnPick);

  function run() {
    list = searchEntries(entries || [], input.value).list;
    at = -1;
    compact(false);
    draw();
    drawNav();
    body.scrollTop = 0;
  }
  function pick(l, i, keepList = false) {
    list = l;
    at = i;
    if (compactOnPick) input.blur(); // se va el teclado y se ve el modelo
    compact(compactOnPick);
    show([list[at]]);
    if (!keepList || input.value.trim()) {
      const top = body.scrollTop;
      draw();
      body.scrollTop = top;
      body.querySelector('.m3d-item.active')?.scrollIntoView({ block: 'nearest' });
    }
    drawNav();
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 120);
  });
  input.addEventListener('focus', () => {
    compact(false);
    drawNav();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(timer);
      if (at < 0) run();
      if (list.length && input.value.trim()) pick(list, at < 0 ? 0 : (at + (e.shiftKey ? list.length - 1 : 1)) % list.length);
    }
  });
  el.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.s === 'close') close();
    else if (d.s === 'list') {
      compact(false);
      drawNav();
    } else if (d.s) pick(list, (at + (d.s === 'next' ? 1 : list.length - 1)) % list.length, true);
    else if (d.mode) {
      mode = d.mode;
      draw();
    } else if (d.group) {
      if (!openGroups.delete(d.group)) openGroups.add(d.group);
      const top = body.scrollTop;
      draw();
      body.scrollTop = top;
    } else if (d.item) pick(rows[d.ref], Number(d.item), true);
    else if (d.show || d.only) {
      const l = rows[d.show ?? d.only];
      const name = t.closest('.m3d-ghead').querySelector('span, strong').textContent;
      at = -1;
      nav.dataset.label = `${name}${d.show && !input.value.trim() ? ` · ${l.length}` : ''}`;
      if (compactOnPick) input.blur();
      compact(compactOnPick);
      drawNav();
      if (d.show) show(l);
      else isolate(l);
    }
  });

  async function open() {
    if (!el.classList.contains('hidden')) return input.focus();
    el.classList.remove('hidden');
    onToggle(true);
    input.focus();
    if (entries) return;
    body.innerHTML = '<p class="m3d-info-empty">Leyendo los elementos del modelo...</p>';
    entries = await getEntries();
    modes = entries.some((e) => e.layer) ? ['layer'] : [entries.some((e) => e.storey) && 'storey', entries.some((e) => e.systems.length) && 'system', 'type'].filter(Boolean);
    mode = modes[0];
    run(); // puede haber escrito mientras tanto
  }
  function close() {
    if (el.classList.contains('hidden')) return false;
    clearTimeout(timer);
    el.classList.add('hidden');
    compact(false);
    at = -1;
    drawNav();
    onToggle(false);
    clear();
    return true;
  }
  return { open, close, isOpen: () => !el.classList.contains('hidden') };
}
