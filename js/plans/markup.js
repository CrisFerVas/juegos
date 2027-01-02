// Anotaciones libres sobre los planos: lápiz, rotulador, líneas, flechas, formas, nubes de revisión y texto.
// Cada anotación es un documento independiente (almacén "markups"), con coordenadas normalizadas (0-1)
// respecto al plano, así que se sincronizan con el equipo y sobreviven a nuevas versiones del plano.

import { db, uid } from '../core/db.js';
import { esc, modal, userName, toast } from '../core/ui.js';

const NS = 'http://www.w3.org/2000/svg';

export const MARKUP_COLORS = [
  { c: '#e11d48', n: 'Rojo' }, { c: '#f97316', n: 'Naranja' }, { c: '#facc15', n: 'Amarillo' },
  { c: '#16a34a', n: 'Verde' }, { c: '#06b6d4', n: 'Turquesa' }, { c: '#2563eb', n: 'Azul' },
  { c: '#7c3aed', n: 'Violeta' }, { c: '#db2777', n: 'Rosa' }, { c: '#111827', n: 'Negro' }, { c: '#ffffff', n: 'Blanco' },
];
/** Opacidad de un resaltado (rotulador o zona): la que eligió el usuario con «Atenuación» o la de siempre (nº 297). */
export function inkOpacity(m) {
  const v = Number(m.opacity);
  return v > 0 && v <= 1 ? v : m.type === 'zone' ? 0.35 : 0.38;
}
/** Opacidad del borde de una zona resaltada: algo más marcado que su interior. */
export const zoneEdge = (m) => Math.min(1, Math.round((inkOpacity(m) + 0.2) * 1e3) / 1e3);

const ic = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const MARKUP_TOOLS = [
  { id: 'hand', n: 'Mover el plano', i: ic('<path d="M7 11V6a1.5 1.5 0 0 1 3 0v5M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V11M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7L3.5 15a1.5 1.5 0 0 1 2.5-1.7L7 15"/>') },
  { id: 'pen', n: 'Lápiz', i: ic('<path d="M4 20l4-1L19 8a2.1 2.1 0 0 0-3-3L5 16z"/><path d="M14 7l3 3"/>') },
  { id: 'marker', n: 'Rotulador fluorescente', i: ic('<path d="M9 15l-5 5h6l2-2"/><path d="M9 15l3 3 8.5-8.5a2.1 2.1 0 0 0-3-3z"/>') },
  { id: 'line', n: 'Línea', i: ic('<path d="M5 19L19 5"/>') },
  { id: 'polyline', n: 'Línea múltiple (cada trazo sigue desde el final del anterior)', i: ic('<path d="M3 18l5-9 6 6 7-11"/><circle cx="8" cy="9" r="1.4" fill="currentColor"/><circle cx="14" cy="15" r="1.4" fill="currentColor"/>') },
  { id: 'arrow', n: 'Flecha', i: ic('<path d="M5 19L19 5M10 5h9v9"/>') },
  { id: 'rect', n: 'Rectángulo', i: ic('<rect x="4" y="6" width="16" height="12" rx="1"/>') },
  { id: 'ellipse', n: 'Elipse', i: ic('<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>') },
  { id: 'cloud', n: 'Nube de revisión', i: ic('<path d="M7 18a3 3 0 0 1-1-5.8A4 4 0 0 1 13.5 9a3.5 3.5 0 0 1 5.5 3.5A2.8 2.8 0 0 1 18 18z"/>') },
  { id: 'measure', n: 'Medir distancia', i: ic('<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>') },
  { id: 'path', n: 'Medir recorrido (toca varios puntos)', i: ic('<path d="M4 19l5-8 5 4 6-10"/><circle cx="4" cy="19" r="1.5"/><circle cx="9" cy="11" r="1.5"/><circle cx="14" cy="15" r="1.5"/><circle cx="20" cy="5" r="1.5"/>') },
  { id: 'area', n: 'Medir área (toca los vértices)', i: ic('<path d="M5 18l2-12 11 3 1 9z"/><path d="M9 14h6" stroke-dasharray="2 2"/>') },
  { id: 'calibrate', n: 'Calibrar escala con una cota conocida', i: ic('<path d="M3 12h18M3 9v6M21 9v6"/><path d="M9 6l2 2 4-4"/>') },
  { id: 'dim', n: 'Medida: marca de un punto a otro y escribe cuánto mide', i: ic('<path d="M7 17L17 7M7 12.5V17h4.5M12.5 7H17v4.5"/><path d="M2.5 15.5l6 6M15.5 2.5l6 6"/>') },
  { id: 'text', n: 'Texto', i: ic('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>') },
  { id: 'clip', n: 'Recortar resaltado (experimental)', i: ic('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>') },
  { id: 'zone', n: 'Resaltar zona (traza el contorno en tramos y ciérralo sobre el primer punto)', i: ic('<path d="M4 17l3-11 10 2 3 9z" fill="currentColor" fill-opacity=".3"/><circle cx="4" cy="17" r="2" fill="currentColor"/>') },
  { id: 'eraser', n: 'Borrador (toca o arrastra sobre una anotación)', i: ic('<path d="M8 20h12M4.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H7.5z"/><path d="M9 11l5 5"/>') },
];

const round = (v) => Math.round(v * 1e5) / 1e5;

const nf2 = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatLength = (m) => (m == null ? 'sin escala' : `${nf2.format(m)} m`);
export const formatArea = (m2) => (m2 == null ? 'sin escala' : `${nf2.format(m2)} m²`);
/** Contorno de nube de revisión alrededor de un rectángulo (arcos hacia fuera, sentido horario). */
function cloudPath(x0, y0, x1, y1, sw) {
  const w = x1 - x0, h = y1 - y0;
  const target = Math.max(sw * 6, Math.min(w, h) / 6, 4);
  const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  let d = `M${x0} ${y0}`;
  for (let s = 0; s < 4; s++) {
    const [ax, ay] = pts[s], [bx, by] = pts[s + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / (target * 2)));
    const r = len / n / 2;
    for (let i = 1; i <= n; i++) d += ` A${r} ${r} 0 0 1 ${ax + ((bx - ax) * i) / n} ${ay + ((by - ay) * i) / n}`;
  }
  return d;
}

/** Trazo suavizado con curvas cuadráticas entre puntos medios. */
function smoothPath(pts) {
  if (pts.length === 1) return `M${pts[0][0]} ${pts[0][1]} l0.01 0`;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    d += ` Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${last[0]} ${last[1]}`;
}

export function createMarkupLayer({ ctx, sheet, stage, getScale, getCalibration = () => null, onCalibrate = () => {}, onRecord = () => {}, onColorShown = () => {}, store = 'obraplan.markup' }) {
  const W = sheet.width, H = sheet.height;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'markups');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.innerHTML = '<g class="markups-saved"></g><g class="markups-draft"></g><g class="markups-sel"></g><g class="markups-clipwin"></g>';
  stage.insertBefore(svg, stage.querySelector('.pins'));
  const [savedG, draftG, selG, clipG] = svg.children;

  let items = [];
  let draft = null;
  // Colores de anotación ocultos (filtro de capas del visor, nº 65): no se dibujan ni se pueden tocar
  let hiddenColors = new Set();
  const colorKey = (c) => String(c || '').toLowerCase();
  const shown = (m) => !hiddenColors.has(colorKey(m.color));
  const undoStack = [];
  const redoStack = [];
  /** Nueva acción: se puede deshacer y ya no se puede rehacer lo deshecho antes. */
  const record = (entry) => {
    undoStack.push(entry);
    redoStack.length = 0;
    onRecord(); // p. ej. el visor lleva un historial común con sus propias acciones
  };
  const settings = { tool: 'pen', color: MARKUP_COLORS[0].c, width: 4 }; // grosor en px de pantalla; `marker`, `letter` y `fade`: rotulador, letra y atenuación (nº 297)
  try {
    Object.assign(settings, JSON.parse(localStorage.getItem(store) || '{}'));
  } catch {
    /* sin almacenamiento */
  }
  const saveSettings = () => {
    try {
      localStorage.setItem(store, JSON.stringify(settings));
    } catch {
      /* sin almacenamiento */
    }
  };

  const px = ([x, y]) => [x * W, y * H];

  // ---------- Medición ----------
  /** Metros por píxel del plano según la calibración actual (o null). */
  const metersPerPx = () => {
    const c = getCalibration();
    return c?.metersPerWidth ? c.metersPerWidth / W : null;
  };
  function lengthOf(points, closed = false) {
    const k = metersPerPx();
    if (!k) return null;
    const pts = points.map(px);
    let sum = 0;
    for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (closed && pts.length > 2) sum += Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]);
    return sum * k;
  }
  function areaOf(points) {
    const k = metersPerPx();
    if (!k || points.length < 3) return null;
    const pts = points.map(px);
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      a += x1 * y2 - x2 * y1;
    }
    return (Math.abs(a) / 2) * k * k;
  }
  /** Etiqueta con fondo para las medidas. */
  function label(x, y, text, color, fs) {
    const w = text.length * fs * 0.58 + fs * 0.8, h = fs * 1.45;
    return `<g class="measure-label"><rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${h / 4}" fill="#fff" fill-opacity="0.92" stroke="${color}" stroke-width="${fs * 0.08}"/>
      <text x="${x}" y="${y + fs * 0.35}" font-size="${fs}" text-anchor="middle" fill="${color === '#ffffff' ? '#111827' : color}" font-family="system-ui, sans-serif" font-weight="700">${esc(text)}</text></g>`;
  }

  // ---------- Medida escrita por el usuario, para fotos (nº 274) ----------
  /** Dónde va la descripción de una medida: junto a la mitad de la flecha, girada con ella, siempre legible y en los renglones que hagan falta para no salirse de la foto. */
  function dimLabel(m, [ax, ay], [bx, by], sw) {
    const fs = (m.fontSize || 0.02) * W;
    let deg = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
    if (deg > 80) deg -= 180; // las verticales se leen de abajo arriba, como en un plano
    else if (deg <= -100) deg += 180;
    const rad = (deg * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad), lh = fs * 1.2;
    const longest = Math.max(6, Math.min((m.text || '').length, Math.floor(Math.hypot(W, H) / (fs * 0.6))));
    let best = null;
    // Junto a la flecha, a un lado o al otro, con los renglones más largos que quepan; si no cabe de ninguna forma, lo que menos se salga y
    // empujado hacia dentro de la foto
    for (const side of [1, -1]) {
      for (let max = longest; max >= 6; ) {
        const lines = wrapWords(m.text || '', max);
        const letters = Math.max(...lines.map((l) => l.length));
        const off = (sw / 2 + fs * 0.75 + ((lines.length - 1) * lh) / 2) * side;
        const x = (ax + bx) / 2 + sin * off, y = (ay + by) / 2 - cos * off;
        const long = letters * fs * 0.3, thick = (lines.length * lh) / 2;
        const ex = Math.abs(cos) * long + Math.abs(sin) * thick, ey = Math.abs(sin) * long + Math.abs(cos) * thick;
        const over = Math.max(0, ex - x, x + ex - W) + Math.max(0, ey - y, y + ey - H);
        if (!best || over < best.over - 0.01) best = { x, y, deg, fs, lh, lines, over, ex, ey };
        if (!over) break;
        max = Math.min(max, letters) - 1;
      }
      if (!best.over) break;
    }
    const inside = (c, e, size) => (2 * e > size ? size / 2 : Math.max(e, Math.min(size - e, c)));
    return { ...best, x: inside(best.x, best.ex, W), y: inside(best.y, best.ey, H) };
  }
  /** Reparte un texto en renglones de como mucho `max` letras; una palabra más larga se parte. */
  function wrapWords(text, max) {
    const lines = [''];
    for (let word of text.split(' ')) {
      if (lines.at(-1) && lines.at(-1).length + 1 + word.length <= max) {
        lines[lines.length - 1] += ` ${word}`;
        continue;
      }
      if (lines.at(-1)) lines.push('');
      while (word.length > max) {
        lines[lines.length - 1] = word.slice(0, max);
        word = word.slice(max);
        lines.push('');
      }
      lines[lines.length - 1] = word;
    }
    return lines;
  }
  /** Flecha de doble punta con topes en los extremos y su medida. */
  function dimSVG(m, a, b, sw, color) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    const L = Math.min(Math.max(sw * 4.5, 6), len * 0.45), half = L * 0.45, cap = Math.max(half * 1.3, sw * 1.5);
    const head = ([x, y], k) => `<path d="M${x} ${y} L${x + k * ux * L - uy * half} ${y + k * uy * L + ux * half} L${x + k * ux * L + uy * half} ${y + k * uy * L - ux * half} Z" fill="${color}"/>`;
    const stop = ([x, y]) => `<path d="M${x - uy * cap} ${y + ux * cap} L${x + uy * cap} ${y - ux * cap}" stroke="${color}" stroke-width="${sw * 0.7}" stroke-linecap="round"/>`;
    const k = L * 0.8;
    let out = `<path d="M${a[0] + ux * k} ${a[1] + uy * k} L${b[0] - ux * k} ${b[1] - uy * k}" stroke="${color}" stroke-width="${sw}"/>${head(a, 1)}${head(b, -1)}${stop(a)}${stop(b)}`;
    if (m.text) {
      const t = dimLabel(m, a, b, sw);
      out += `<text transform="rotate(${t.deg} ${t.x} ${t.y})" font-size="${t.fs}" text-anchor="middle" fill="${color}" font-family="system-ui, sans-serif" font-weight="700"
        stroke="${['#ffffff', '#facc15'].includes(m.color) ? '#111827' : '#ffffff'}" stroke-width="${t.fs * 0.18}" paint-order="stroke" stroke-linejoin="round">${t.lines.map((line, i) => `<tspan x="${t.x}" y="${t.y + (i - (t.lines.length - 1) / 2) * t.lh}" dy="0.35em">${esc(line)}</tspan>`).join('')}</text>`;
    }
    return out;
  }

  function shapeSVG(m) {
    const sw = m.width * W;
    const color = esc(m.color);
    const pts = m.points.map(px);
    const common = `stroke="${color}" stroke-width="${sw}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    let inner = '';
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const box = () => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    switch (m.type) {
      case 'pen':
        inner = `<path d="${smoothPath(pts)}" ${common}/>`;
        break;
      case 'marker':
        inner = `<path d="${smoothPath(pts)}" stroke="${color}" stroke-width="${sw}" stroke-opacity="${inkOpacity(m)}" fill="none" stroke-linecap="square" stroke-linejoin="round"/>`;
        break;
      case 'line':
        inner = `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" ${common}/>`;
        break;
      case 'zone': {
        // Resaltar zona (nº 72): el interior del contorno cerrado, como el rotulador fluorescente
        const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
        if (!m.draft) {
          inner = `<path d="${d} Z" fill="${color}" fill-opacity="${inkOpacity(m)}" stroke="${color}" stroke-opacity="${zoneEdge(m)}" stroke-width="${sw * 0.5}" stroke-linejoin="round"/>`;
          break;
        }
        // A medias: contorno, vértices y el primer punto grande (ahí se cierra); cerca de él, vista previa del relleno
        const r0 = 11 / getScale();
        inner = (m.snap ? `<path d="${d} Z" fill="${color}" fill-opacity="${inkOpacity(m) * 0.7}"/>` : '')
          + `<path d="${d}" ${common}/>`
          + pts.slice(1, -1).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${Math.max(sw * 0.9, 2)}" fill="#fff" stroke="${color}" stroke-width="${Math.max(sw * 0.4, 1)}"/>`).join('')
          + `<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${m.snap ? r0 * 1.35 : r0}" fill="${m.snap ? color : '#fff'}" fill-opacity="${m.snap ? 0.9 : 0.85}" stroke="${color}" stroke-width="${r0 * 0.28}"/>`;
        break;
      }
      case 'polyline':
        // Línea múltiple (nº 71): tramos rectos unidos; mientras se dibuja se marcan los vértices
        inner = `<path d="${pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')}" ${common}/>`;
        if (m.draft) inner += pts.slice(0, -1).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${Math.max(sw * 0.9, 2)}" fill="#fff" stroke="${color}" stroke-width="${Math.max(sw * 0.4, 1)}"/>`).join('');
        break;
      case 'arrow': {
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const L = Math.max(sw * 4.5, 6);
        const h1 = [b[0] - L * Math.cos(ang - 0.45), b[1] - L * Math.sin(ang - 0.45)];
        const h2 = [b[0] - L * Math.cos(ang + 0.45), b[1] - L * Math.sin(ang + 0.45)];
        const tail = [b[0] - L * 0.7 * Math.cos(ang), b[1] - L * 0.7 * Math.sin(ang)];
        inner = `<line x1="${a[0]}" y1="${a[1]}" x2="${tail[0]}" y2="${tail[1]}" ${common}/>
          <path d="M${b[0]} ${b[1]} L${h1[0]} ${h1[1]} L${h2[0]} ${h2[1]} Z" fill="${color}" stroke="${color}" stroke-width="${sw * 0.5}" stroke-linejoin="round"/>`;
        break;
      }
      case 'rect': {
        const [x0, y0, x1, y1] = box();
        inner = `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" ${common}/>`;
        break;
      }
      case 'ellipse': {
        const [x0, y0, x1, y1] = box();
        inner = `<ellipse cx="${(x0 + x1) / 2}" cy="${(y0 + y1) / 2}" rx="${(x1 - x0) / 2}" ry="${(y1 - y0) / 2}" ${common}/>`;
        break;
      }
      case 'cloud': {
        const [x0, y0, x1, y1] = box();
        inner = `<path d="${cloudPath(x0, y0, x1, y1, sw)}" ${common}/>`;
        break;
      }
      case 'measure':
      case 'calibrate': {
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const t = Math.max(sw * 3, 4);
        const nx = -Math.sin(ang) * t, ny = Math.cos(ang) * t;
        const fs = (m.fontSize || 0.006) * W;
        inner = `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" ${common}${m.type === 'calibrate' ? ` stroke-dasharray="${sw * 3} ${sw * 2}"` : ''}/>
          <line x1="${a[0] - nx}" y1="${a[1] - ny}" x2="${a[0] + nx}" y2="${a[1] + ny}" ${common}/>
          <line x1="${b[0] - nx}" y1="${b[1] - ny}" x2="${b[0] + nx}" y2="${b[1] + ny}" ${common}/>`;
        if (m.type === 'measure') inner += label((a[0] + b[0]) / 2 - nx * 2.2, (a[1] + b[1]) / 2 - ny * 2.2, formatLength(lengthOf([m.points[0], m.points.at(-1)])), m.color, fs);
        break;
      }
      case 'dim':
        inner = dimSVG(m, a, b, sw, color);
        break;
      case 'path':
      case 'area': {
        const fs = (m.fontSize || 0.006) * W;
        const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ') + (m.type === 'area' && !m.draft ? ' Z' : '');
        inner = `<path d="${d}" ${common.replace('fill="none"', m.type === 'area' ? `fill="${color}" fill-opacity="0.15"` : 'fill="none"')}/>`;
        inner += pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${Math.max(sw * 1.2, 2)}" fill="${color}"/>`).join('');
        if (pts.length >= 2) {
          if (m.type === 'path') {
            const [x1, y1] = pts.at(-2), [x2, y2] = pts.at(-1);
            inner += label((x1 + x2) / 2, (y1 + y2) / 2 - fs * 1.2, formatLength(lengthOf(m.points)), m.color, fs);
          } else if (pts.length >= 3) {
            const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
            inner += label(cx, cy, formatArea(areaOf(m.points)), m.color, fs);
          }
        }
        break;
      }
      case 'text': {
        const fs = m.fontSize * W;
        const lines = String(m.text || '').split('\n');
        inner = `<text x="${a[0]}" y="${a[1]}" font-size="${fs}" fill="${color}" font-family="system-ui, sans-serif" font-weight="700"
          stroke="${m.color === '#ffffff' ? '#111827' : '#ffffff'}" stroke-width="${fs * 0.18}" paint-order="stroke" stroke-linejoin="round">${lines
          .map((l, i) => `<tspan x="${a[0]}" dy="${i === 0 ? 0 : fs * 1.2}">${esc(l) || ' '}</tspan>`)
          .join('')}</text>`;
        break;
      }
    }
    return `<g data-markup="${esc(m.id || 'draft')}">${wrapClip(m, inner)}</g>`;
  }

  // ---------- Recortes (herramienta «Recortar resaltado») ----------
  // m.clip = { keep: [x0, y0, x1, y1] | null, cuts: [[x0, y0, x1, y1], ...] } en coordenadas 0-1:
  // se ve solo lo que queda dentro de `keep` y fuera de cada `cut`. El trazo original no se modifica.
  // Trazos que se pueden recortar (no textos ni mediciones, cuyo valor dejaría de verse)
  const CLIPPABLE = ['marker', 'zone', 'pen', 'line', 'polyline', 'arrow', 'rect', 'ellipse', 'cloud'];
  let clipSeq = 0;
  const rectPx = ([x0, y0, x1, y1]) => [x0 * W, y0 * H, x1 * W, y1 * H];
  function wrapClip(m, inner) {
    const c = m.clip;
    if (!c || (!c.keep && !c.cuts?.length)) return inner;
    let defs = '', open = '', close = '';
    const id = () => `mkclip-${++clipSeq}`;
    if (c.keep) {
      const [x0, y0, x1, y1] = rectPx(c.keep);
      const k = id();
      defs += `<clipPath id="${k}" clipPathUnits="userSpaceOnUse"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/></clipPath>`;
      open += `<g clip-path="url(#${k})">`;
      close += '</g>';
    }
    for (const cut of c.cuts || []) {
      // Todo el plano menos el recuadro (regla par-impar): cada recorte anidado quita su zona
      const [x0, y0, x1, y1] = rectPx(cut);
      const k = id();
      defs += `<clipPath id="${k}" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" d="M${-W} ${-H}H${2 * W}V${2 * H}H${-W}Z M${x0} ${y0}H${x1}V${y1}H${x0}Z"/></clipPath>`;
      open += `<g clip-path="url(#${k})">`;
      close += '</g>';
    }
    return `<defs>${defs}</defs>${open}${inner}${close}`;
  }
  /** ¿El punto (px) se ve, según los recortes de la anotación? */
  function visibleAt(m, x, y, tol = 0) {
    const c = m.clip;
    if (!c) return true;
    if (c.keep) {
      const [x0, y0, x1, y1] = rectPx(c.keep);
      if (x < x0 - tol || x > x1 + tol || y < y0 - tol || y > y1 + tol) return false;
    }
    for (const cut of c.cuts || []) {
      const [x0, y0, x1, y1] = rectPx(cut);
      if (x > x0 + tol && x < x1 - tol && y > y0 + tol && y < y1 - tol) return false;
    }
    return true;
  }

  function render() {
    savedG.innerHTML = items.filter(shown).map(shapeSVG).join('');
    draftG.innerHTML = draft ? shapeSVG(draft) : '';
    renderSelection();
  }

  /** `docs`: las anotaciones del proyecto si ya se leyeron (leerlas todas cuesta con muchas, nº 243). */
  async function load(docs = null) {
    if (edit || styling) return; // no interrumpir una edición en curso
    items = (docs || (await db.byProject('markups', ctx.project.id))).filter((m) => m.sheetId === sheet.id && !['photo', 'link', 'attach', 'run'].includes(m.type)).sort((a, b) => a.createdAt - b.createdAt);
    if (sel) {
      sel = items.find((m) => m.id === sel.id) || null;
      if (!sel) onSelect(null);
    }
    render();
  }

  /** Quién y cuándo modificó por última vez una anotación (nº 119; se ve al seleccionarla). */
  function stampEdit(m) {
    m.editedBy = userName();
    m.editedAt = Date.now();
  }

  async function persist(m) {
    const doc = {
      id: uid(),
      projectId: ctx.project.id,
      sheetId: sheet.id,
      ...m,
      points: m.points.map(([x, y]) => [round(x), round(y)]),
      author: userName(),
      createdAt: Date.now(),
    };
    await db.put('markups', doc);
    items.push(doc);
    // Si se dibuja con un color oculto, se vuelve a mostrar (si no, la anotación desaparecería al terminarla)
    if (!shown(doc)) {
      hiddenColors.delete(colorKey(doc.color));
      onColorShown(colorKey(doc.color));
    }
    render();
    return doc;
  }

  // ---------- Dibujo ----------
  // Lo que no se ha tocado con su deslizador sigue saliendo del grosor general, como siempre
  const markerSize = () => settings.marker || settings.width * 4;
  const letterSize = () => settings.letter || settings.width * 4 + 6;
  const strokeWidth = () => (settings.tool === 'marker' ? markerSize() : settings.width) / getScale() / W;
  /** Opacidad elegida para lo siguiente que se resalte. */
  const ink = (t) => (settings.fade != null && ['marker', 'zone'].includes(t) ? { opacity: round(1 - settings.fade) } : {});

  // Línea múltiple y zona resaltada: se dibujan en tramos encadenados
  const CHAIN = ['polyline', 'zone'];
  /** ¿El último vértice de la zona está sobre el primero? (a menos de 24 px en pantalla) */
  const nearFirst = (d) => {
    if (d.points.length < 4) return false;
    const [fx, fy] = d.points[0], [lx, ly] = d.points.at(-1);
    return Math.hypot((fx - lx) * W, (fy - ly) * H) * getScale() < 24;
  };
  // Nada se dibuja ni se mueve fuera del plano (nº 69): los puntos se ajustan al borde de la hoja
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const clampP = (p) => ({ x: clamp01(p.x), y: clamp01(p.y) });
  function start(p) {
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return false;
    const t = settings.tool;
    if (CHAIN.includes(t)) {
      // Cada trazo nuevo sale del final del anterior: se añade un vértice que sigue al dedo
      if (draft?.type === t) draft.points.push([p.x, p.y]);
      else draft = { type: t, color: settings.color, width: strokeWidth(), ...ink(t), points: [[p.x, p.y], [p.x, p.y]], draft: true };
      draftG.innerHTML = shapeSVG(draft);
      return true;
    }
    if (!['pen', 'marker', 'line', 'arrow', 'rect', 'ellipse', 'cloud', 'measure', 'calibrate', 'dim'].includes(t)) return false;
    draft = { type: t, color: settings.color, width: strokeWidth(), ...ink(t), points: [[p.x, p.y], [p.x, p.y]] };
    if (t === 'measure' || t === 'dim') draft.fontSize = labelSize();
    if (t === 'calibrate') draft.color = '#0f766e';
    if (t === 'pen' || t === 'marker') draft.points = [[p.x, p.y]];
    render();
    return true;
  }
  function move(p) {
    if (!draft) return;
    p = clampP(p);
    if (draft.type === 'pen' || draft.type === 'marker') {
      const [lx, ly] = draft.points[draft.points.length - 1];
      const minStep = 1.5 / getScale();
      if (Math.hypot((p.x - lx) * W, (p.y - ly) * H) < minStep) return;
      draft.points.push([p.x, p.y]);
    } else {
      draft.points[draft.points.length - 1] = [p.x, p.y]; // en la línea múltiple, el último vértice
      if (draft.type === 'zone') draft.snap = nearFirst(draft);
    }
    draftG.innerHTML = shapeSVG(draft);
  }
  async function end() {
    if (CHAIN.includes(draft?.type)) {
      // No se guarda hasta «Terminar» (o, la zona, hasta cerrarla); un toque sin arrastrar no añade un tramo
      const pts = draft.points;
      if (draft.type === 'zone' && nearFirst(draft)) return closeZone();
      const [x0, y0] = pts.at(-2), [x1, y1] = pts.at(-1);
      if (Math.hypot((x1 - x0) * W, (y1 - y0) * H) * getScale() < 4) pts.pop();
      if (pts.length < 2) draft = null;
      draftG.innerHTML = draft ? shapeSVG(draft) : '';
      return;
    }
    const d = draft;
    draft = null;
    draftG.innerHTML = '';
    if (!d) return;
    if (!['pen', 'marker'].includes(d.type)) {
      const [[x0, y0], [x1, y1]] = d.points;
      if (Math.hypot((x1 - x0) * W, (y1 - y0) * H) * getScale() < (d.type === 'dim' ? 12 : 4)) return; // gesto demasiado corto
    }
    if (d.type === 'calibrate') return onCalibrate(d.points);
    const saved = persist(d).then((doc) => {
      record({ op: 'add', doc });
      return doc;
    });
    if (d.type === 'dim') askDim(saved, true); // sin esperar a que se guarde: el teclado del teléfono solo sale dentro del gesto (nº 276)
    await saved;
  }
  function cancel() {
    // Línea múltiple a medias (p. ej. al poner el segundo dedo para hacer zoom): solo se quita el tramo en curso
    if (CHAIN.includes(draft?.type) && draft.points.length > 2) {
      draft.points.pop();
      draftG.innerHTML = shapeSVG(draft);
      return;
    }
    draft = null;
    draftG.innerHTML = '';
  }

  // Recorridos y áreas: se construyen punto a punto con toques
  const labelSize = () => (Math.min(settings.width, 8) * 2.5 + 11) / getScale() / W;
  function addVertex(p) {
    p = clampP(p);
    const t = settings.tool;
    if (!draft || draft.type !== t) draft = { type: t, color: settings.color, width: strokeWidth(), fontSize: labelSize(), points: [], draft: true };
    // En un área, tocar cerca del primer punto la cierra
    if (t === 'area' && draft.points.length >= 3) {
      const [fx, fy] = px(draft.points[0]);
      if (Math.hypot(fx - p.x * W, fy - p.y * H) * getScale() < 18) return finishMulti();
    }
    draft.points.push([p.x, p.y]);
    draftG.innerHTML = shapeSVG(draft);
    return draft.points.length;
  }
  const multiPending = () => (draft && ['path', 'area', ...CHAIN].includes(draft.type) ? draft.points.length : 0);
  /** Cierra la zona a medias y la guarda resaltada (el último vértice, si está sobre el primero, se une a él). */
  async function closeZone(d = draft) {
    if (d === draft) {
      draft = null;
      draftG.innerHTML = '';
    }
    const pts = d.points.slice();
    if (pts.length >= 4 && nearFirst({ points: pts })) pts.pop();
    if (pts.length < 3) {
      toast('Una zona necesita al menos 3 puntos', 'warn', { key: 'zone' });
      return 0;
    }
    const { draft: _, snap, ...rest } = d;
    const doc = await persist({ ...rest, points: pts });
    record({ op: 'add', doc });
    return 0;
  }
  /** Quita el último punto de un recorrido, área o línea múltiple a medias. Devuelve true si había alguno. */
  function popVertex() {
    if (!multiPending()) return false;
    draft.points.pop();
    if (draft.points.length < (CHAIN.includes(draft.type) ? 2 : 1)) draft = null;
    else if (draft.type === 'zone') draft.snap = false;
    draftG.innerHTML = draft ? shapeSVG(draft) : '';
    return true;
  }
  async function finishMulti({ fromButton = false } = {}) {
    if (draft?.type === 'zone') {
      // Una zona sin cerrar no se resalta: se avisa (con la opción de cerrarla con un tramo recto)
      const d = draft;
      const enough = d.points.length >= 3;
      const msg = enough ? 'Termina el último trazo sobre el primer punto (◯) para resaltar el interior' : 'Traza al menos 3 puntos y ciérralos sobre el primero';
      if (fromButton) {
        toast(msg, 'warn', { key: 'zone', title: 'La zona no está cerrada', duration: 6000, action: enough ? { label: 'Cerrar y resaltar', run: () => closeZone(d) } : undefined });
        return d.points.length;
      }
      draft = null;
      draftG.innerHTML = '';
      if (enough) toast('No se resaltó porque la zona quedó abierta', 'warn', { key: 'zone', title: 'Zona sin cerrar', duration: 7000, action: { label: 'Cerrar y resaltar', run: () => closeZone(d) } });
      return 0;
    }
    const d = draft;
    draft = null;
    draftG.innerHTML = '';
    if (!d || d.points.length < (d.type === 'area' ? 3 : 2)) return 0;
    delete d.draft;
    const doc = await persist(d);
    record({ op: 'add', doc });
    return 0;
  }

  function addText(p) {
    const fontSize = letterSize() / getScale() / W;
    modal({
      title: 'Añadir texto',
      body: `<label class="field"><span>Texto</span><textarea id="markup-text" name="text" rows="3" required placeholder="Escribe la anotación"></textarea></label>`,
      submitLabel: 'Añadir',
      onSubmit: async (v) => {
        const text = v.text.trim();
        if (!text) return false;
        const doc = await persist({ type: 'text', color: settings.color, width: 0, fontSize: round(fontSize), text, points: [[p.x, p.y]] });
        record({ op: 'add', doc });
      },
    });
  }

  /** Cambia el texto de una anotación ya guardada; `fresh`: aún forma parte de crearla (se deshace junto con ella). */
  async function setTextOf(m, text, fresh = false) {
    if ((m.text || '') === text) return;
    const before = structuredClone(m);
    m.text = text;
    if (!fresh) {
      stampEdit(m);
      record({ op: 'edit', before });
    }
    render();
    await db.put('markups', m);
    if (sel) onSelect(sel);
  }
  /** Pide la descripción de una medida: texto libre del usuario (nº 276), no se calcula. Vacío = solo la flecha. `m`: la medida o la promesa de guardarla. */
  function askDim(m, fresh = false) {
    modal({
      title: m.text ? 'Cambiar descripción' : 'Agregar descripción',
      body: `<textarea id="dim-value" name="value" rows="2" maxlength="200" autocomplete="off" enterkeyhint="done" aria-label="Descripción" placeholder="Ej. 4.80 m">${esc(m.text || '')}</textarea>`,
      submitLabel: 'Confirmar',
      onOpen: (wrap) => {
        const field = wrap.querySelector('#dim-value');
        field.focus();
        field.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' || e.isComposing) return;
          e.preventDefault();
          field.form.requestSubmit();
        });
      },
      onSubmit: async (v) => setTextOf(await m, v.value.trim().replace(/\s+/g, ' '), fresh),
    });
  }
  /** Vuelve a escribir un texto o una medida. */
  function editText(m) {
    if (m.type === 'dim') return askDim(m);
    modal({
      title: 'Cambiar texto',
      body: `<label class="field"><span>Texto</span><textarea id="markup-text" name="text" rows="3" required>${esc(m.text)}</textarea></label>`,
      onSubmit: (v) => setTextOf(m, v.text.trim()),
    });
  }

  // ---------- Borrado ----------
  const distSeg = (px0, py0, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px0 - ax) * dx + (py0 - ay) * dy) / l2)) : 0;
    return Math.hypot(px0 - (ax + t * dx), py0 - (ay + t * dy));
  };
  function outline(m) {
    const pts = m.points.map(px);
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const [x0, y0, x1, y1] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    switch (m.type) {
      case 'rect':
      case 'cloud':
        return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
      case 'ellipse':
        return Array.from({ length: 49 }, (_, i) => {
          const t = (i / 48) * Math.PI * 2;
          return [(x0 + x1) / 2 + ((x1 - x0) / 2) * Math.cos(t), (y0 + y1) / 2 + ((y1 - y0) / 2) * Math.sin(t)];
        });
      case 'area':
      case 'zone':
        return [...pts, pts[0]];
      default:
        return pts.length === 1 ? [pts[0], pts[0]] : pts;
    }
  }
  function hit(m, x, y, tol) {
    if (m.type === 'text') {
      const [x0, y0, x1, y1] = bbox(m);
      return x >= x0 - tol && x <= x1 + tol && y >= y0 - tol && y <= y1 + tol;
    }
    if (m.type === 'dim' && m.text) {
      const t = dimLabel(m, px(m.points[0]), px(m.points.at(-1)), m.width * W);
      const rad = (-t.deg * Math.PI) / 180, dx = x - t.x, dy = y - t.y;
      const along = dx * Math.cos(rad) - dy * Math.sin(rad), across = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(along) <= Math.max(...t.lines.map((l) => l.length)) * t.fs * 0.3 + tol && Math.abs(across) <= (t.lines.length * t.lh) / 2 + tol) return true;
    }
    if (!visibleAt(m, x, y, tol)) return false; // zona recortada
    const o = outline(m);
    const t = tol + (m.width * W) / 2;
    for (let i = 0; i < o.length - 1; i++) if (distSeg(x, y, o[i][0], o[i][1], o[i + 1][0], o[i + 1][1]) <= t) return true;
    return false;
  }
  async function eraseAt(p) {
    const x = p.x * W, y = p.y * H;
    const tol = 10 / getScale();
    for (let i = items.length - 1; i >= 0; i--) {
      if (!shown(items[i]) || !hit(items[i], x, y, tol)) continue;
      const [doc] = items.splice(i, 1);
      if (sel?.id === doc.id) deselect();
      render();
      await db.del('markups', doc.id);
      record({ op: 'del', doc });
      return true;
    }
    return false;
  }

  /** Aplica una entrada del historial y devuelve la contraria (para rehacer o volver a deshacer). */
  async function applyHistory(entry) {
    if (entry.op === 'batch') {
      // Varias anotaciones a la vez (p. ej. un recorte): se deshacen en orden inverso
      const inverses = [];
      for (const e of [...entry.entries].reverse()) {
        const inv = await applyHistory(e);
        if (inv) inverses.push(inv);
      }
      return { op: 'batch', entries: inverses };
    }
    if (entry.op === 'edit') {
      const item = items.find((m) => m.id === entry.before.id);
      if (!item) return null;
      const after = structuredClone(item);
      for (const k of Object.keys(item)) if (!(k in entry.before)) delete item[k]; // p. ej. un recorte añadido
      Object.assign(item, structuredClone(entry.before));
      await db.put('markups', item);
      render();
      if (sel === item) onSelect(sel);
      return { op: 'edit', before: after };
    }
    if (entry.op === 'add') {
      // Quitar una anotación añadida
      const doc = items.find((m) => m.id === entry.doc.id) || entry.doc;
      if (sel?.id === doc.id) deselect();
      items = items.filter((m) => m.id !== doc.id);
      render();
      await db.del('markups', doc.id);
      return { op: 'del', doc };
    }
    // Volver a poner una anotación borrada. Un documento borrado no se puede recuperar con el mismo
    // identificador: se vuelve a crear y el historial pasa a referirse al nuevo.
    const { id, _rev, ...rest } = entry.doc;
    const restored = await persist(rest);
    const remap = (u) => {
      if (u.op === 'batch') u.entries.forEach(remap);
      else if (u.op === 'edit' && u.before.id === id) u.before.id = restored.id;
      else if ((u.op === 'add' || u.op === 'del') && u.doc.id === id) u.doc = { ...u.doc, id: restored.id };
    };
    [...undoStack, ...redoStack].forEach(remap);
    return { op: 'add', doc: restored };
  }

  async function undo() {
    const last = undoStack.pop();
    if (!last) return false;
    const inverse = await applyHistory(last);
    if (inverse) redoStack.push(inverse);
    return true;
  }

  /** Rehacer: vuelve a aplicar lo último que se deshizo. */
  async function redo() {
    const next = redoStack.pop();
    if (!next) return false;
    const inverse = await applyHistory(next);
    if (inverse) undoStack.push(inverse);
    return true;
  }

  // ---------- Selección, mover y redimensionar ----------
  let sel = null; // anotación seleccionada (objeto de `items`)
  let edit = null; // { handle, start, orig, box }
  let onSelect = () => {};

  /** Caja de la anotación en píxeles del plano: [x0, y0, x1, y1]. */
  function bbox(m) {
    if (m.type === 'text') {
      // Medida real del texto ya dibujado; si aún no existe, una estimación
      const el = m.id && savedG.querySelector(`[data-markup="${CSS.escape(m.id)}"] text`);
      if (el) {
        try {
          const b = el.getBBox();
          if (b.width) return [b.x, b.y, b.x + b.width, b.y + b.height];
        } catch {
          /* elemento oculto */
        }
      }
      const fs = m.fontSize * W;
      const lines = String(m.text).split('\n');
      const [ax, ay] = px(m.points[0]);
      return [ax, ay - fs * 0.9, ax + Math.max(...lines.map((l) => l.length)) * fs * 0.62, ay + (lines.length - 1) * fs * 1.2 + fs * 0.3];
    }
    const pts = m.points.map(px);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    if (m.clip?.keep) {
      const [x0, y0, x1, y1] = rectPx(m.clip.keep);
      const r = [Math.max(b[0], x0), Math.max(b[1], y0), Math.min(b[2], x1), Math.min(b[3], y1)];
      if (r[2] > r[0] && r[3] > r[1]) return r;
    }
    return b;
  }
  const isSegment = (m) => m.type === 'line' || ['arrow', 'measure', 'dim'].includes(m.type);
  function handles(m) {
    if (isSegment(m)) return [['p0', px(m.points[0])], ['p1', px(m.points[m.points.length - 1])]];
    const [x0, y0, x1, y1] = bbox(m);
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const all = [['nw', [x0, y0]], ['n', [mx, y0]], ['ne', [x1, y0]], ['e', [x1, my]], ['se', [x1, y1]], ['s', [mx, y1]], ['sw', [x0, y1]], ['w', [x0, my]]];
    return m.type === 'text' ? all.filter(([h]) => h.length === 2) : all;
  }

  function renderSelection() {
    if (!sel) {
      selG.innerHTML = '';
      return;
    }
    const k = 1 / getScale();
    let out = '';
    if (!isSegment(sel)) {
      const [x0, y0, x1, y1] = bbox(sel);
      const pad = 6 * k;
      out += `<rect x="${x0 - pad}" y="${y0 - pad}" width="${x1 - x0 + pad * 2}" height="${y1 - y0 + pad * 2}" fill="rgba(15,118,110,.06)"
        stroke="#0f766e" stroke-width="${1.5 * k}" stroke-dasharray="${6 * k} ${4 * k}"/>`;
    }
    for (const [, [x, y]] of handles(sel)) {
      out += `<circle cx="${x}" cy="${y}" r="${7 * k}" fill="#fff" stroke="#0f766e" stroke-width="${2.5 * k}"/>`;
    }
    selG.innerHTML = out;
  }

  /** Anotación bajo un punto (la de más arriba), o null. */
  function hitTest(p) {
    const x = p.x * W, y = p.y * H;
    const tol = 12 / getScale();
    for (let i = items.length - 1; i >= 0; i--) {
      const m = items[i];
      if (!shown(m)) continue;
      if (hit(m, x, y, tol)) return m;
      // Las figuras cerradas también se pueden coger por dentro
      if (['rect', 'ellipse', 'cloud', 'area', 'zone'].includes(m.type)) {
        const [x0, y0, x1, y1] = bbox(m);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return m;
      }
    }
    return null;
  }

  function select(m) {
    commitStyle();
    sel = m;
    renderSelection();
    onSelect(sel);
  }
  function deselect() {
    if (!sel) return;
    commitStyle();
    sel = null;
    edit = null;
    renderSelection();
    onSelect(null);
  }

  /** ¿Qué parte de la selección hay bajo el punto? Un tirador, 'move' o null. */
  function pickSelection(p) {
    if (!sel) return null;
    const x = p.x * W, y = p.y * H;
    const tol = 16 / getScale();
    for (const [h, [hx, hy]] of handles(sel)) if (Math.hypot(x - hx, y - hy) <= tol) return h;
    if (isSegment(sel)) return hit(sel, x, y, tol) ? 'move' : null;
    const [x0, y0, x1, y1] = bbox(sel);
    return x >= x0 - tol && x <= x1 + tol && y >= y0 - tol && y <= y1 + tol ? 'move' : null;
  }

  function beginEdit(handle, p) {
    if (!sel) return;
    edit = { handle, start: [p.x * W, p.y * H], orig: structuredClone(sel), box: bbox(sel), changed: false };
  }

  function editTo(p) {
    if (!edit || !sel) return;
    const { handle, start, orig, box } = edit;
    p = clampP(p);
    const x = p.x * W, y = p.y * H;
    let dx = x - start[0], dy = y - start[1];
    if (handle === 'move') {
      // Al mover, la anotación entera se queda dentro de la hoja
      const xs = orig.points.map((q) => q[0] * W), ys = orig.points.map((q) => q[1] * H);
      dx = Math.min(Math.max(dx, -Math.min(...xs)), W - Math.max(...xs));
      dy = Math.min(Math.max(dy, -Math.min(...ys)), H - Math.max(...ys));
    }
    edit.changed = edit.changed || Math.hypot(dx, dy) > 0.5;
    const norm = ([px0, py0]) => [px0 / W, py0 / H];
    // Los recortes acompañan a la anotación al moverla o cambiar su tamaño
    const mapClip = (f) => {
      if (!orig.clip) return;
      const mr = (r) => {
        const [a, b] = f([r[0] * W, r[1] * H]), [c, d] = f([r[2] * W, r[3] * H]);
        return [Math.min(a, c) / W, Math.min(b, d) / H, Math.max(a, c) / W, Math.max(b, d) / H];
      };
      sel.clip = { keep: orig.clip.keep ? mr(orig.clip.keep) : null, cuts: (orig.clip.cuts || []).map(mr) };
    };
    if (handle === 'move') {
      sel.points = orig.points.map(([qx, qy]) => [qx + dx / W, qy + dy / H]);
      mapClip(([a, b]) => [a + dx, b + dy]);
    } else if (handle === 'p0' || handle === 'p1') {
      sel.points = orig.points.map((q) => [...q]);
      sel.points[handle === 'p0' ? 0 : sel.points.length - 1] = norm([x, y]);
    } else {
      let [x0, y0, x1, y1] = box;
      if (handle.includes('w')) x0 += dx;
      if (handle.includes('e')) x1 += dx;
      if (handle.includes('n')) y0 += dy;
      if (handle.includes('s')) y1 += dy;
      if (orig.type === 'text') {
        // El texto se escala de forma proporcional desde la esquina opuesta
        const k = Math.max(0.15, (y1 - y0) / (box[3] - box[1]));
        sel.fontSize = orig.fontSize * k;
        const newH = (box[3] - box[1]) * k, newW = (box[2] - box[0]) * k;
        const left = handle.includes('w') ? box[2] - newW : box[0];
        const top = handle.includes('n') ? box[3] - newH : box[1];
        // El punto de anclaje (línea base) guarda la misma proporción respecto a la caja
        const [ax, ay] = px(orig.points[0]);
        sel.points = [norm([left + (ax - box[0]) * k, top + (ay - box[1]) * k])];
      } else {
        const bw = box[2] - box[0], bh = box[3] - box[1];
        const f = ([ox, oy]) => [bw ? x0 + ((ox - box[0]) / bw) * (x1 - x0) : ox + (x0 - box[0]), bh ? y0 + ((oy - box[1]) / bh) * (y1 - y0) : oy + (y0 - box[1])];
        sel.points = orig.points.map(([qx, qy]) => norm(f([qx * W, qy * H])));
        mapClip(f);
      }
    }
    savedG.innerHTML = items.filter(shown).map(shapeSVG).join('');
    renderSelection();
  }

  async function endEdit() {
    const e = edit;
    edit = null;
    if (!e || !sel || !e.changed) return;
    sel.points = sel.points.map(([qx, qy]) => [round(qx), round(qy)]);
    if (sel.fontSize) sel.fontSize = round(sel.fontSize);
    if (sel.clip) sel.clip = { keep: sel.clip.keep?.map(round) || null, cuts: (sel.clip.cuts || []).map((r) => r.map(round)) };
    stampEdit(sel);
    await db.put('markups', sel);
    record({ op: 'edit', before: e.orig });
    render();
    onSelect(sel); // actualiza «Modificada por…»
  }

  async function recolorSelected(color) {
    commitStyle();
    if (!sel || sel.color === color) return;
    const before = structuredClone(sel);
    sel.color = color;
    stampEdit(sel);
    render(); // se ve al instante; después se guarda
    record({ op: 'edit', before });
    onSelect(sel);
    await db.put('markups', sel);
  }

  // ---------- Grosor, letra y atenuación (nº 297; deslizadores en stylesliders.js) ----------
  let styling = null; // cómo era la anotación antes de empezar a deslizar
  let seenScale = 0;
  let onZoomed = () => {};
  const LIMITS = { line: [1, 40], marker: [4, 120], letter: [6, 120], fade: [0, 0.95] };
  /** Qué se puede cambiar, y cuánto vale ahora, en la anotación seleccionada o en lo siguiente que se dibuje. Tamaños en px de pantalla. */
  function styles() {
    const type = sel?.type || settings.tool;
    const k = getScale() * W;
    const row = (key, n, v, [min, max]) => ({ key, n, v, min, max });
    const letter = () => row('letter', 'Tamaño de letra', sel ? sel.fontSize * k : letterSize(), LIMITS.letter);
    if (type === 'text') return [letter()];
    const marker = type === 'marker';
    const out = [row('width', 'Grosor', sel ? sel.width * k : marker ? markerSize() : settings.width, marker ? LIMITS.marker : LIMITS.line)];
    if (marker || type === 'zone') out.push(row('fade', 'Atenuación', sel ? 1 - inkOpacity(sel) : settings.fade ?? 1 - inkOpacity({ type }), LIMITS.fade));
    if (sel?.fontSize && (type !== 'dim' || sel.text)) out.push(letter());
    return out;
  }
  /** Zoom con el que se muestran los tamaños de la selección (lo que se va a dibujar no depende de él). */
  const styleScale = () => (sel ? getScale() : 0);
  /** Mientras se desliza: se ve al instante; se guarda una sola vez al soltar (`commitStyle`). */
  function setStyle(key, v) {
    if (!sel) {
      if (key === 'width' && settings.tool === 'marker') settings.marker = v;
      else settings[key] = v;
      return;
    }
    styling ||= structuredClone(sel);
    const k = getScale() * W;
    if (key === 'fade') sel.opacity = round(1 - v);
    else sel[key === 'letter' ? 'fontSize' : 'width'] = Math.max(1e-5, round(v / k));
    const el = savedG.querySelector(`[data-markup="${CSS.escape(sel.id)}"]`);
    if (el) el.outerHTML = shapeSVG(sel); // solo la que cambia, no todas
    renderSelection();
  }
  async function commitStyle() {
    if (!sel) return saveSettings();
    if (!styling) return;
    const before = styling, doc = sel;
    styling = null;
    stampEdit(doc);
    record({ op: 'edit', before });
    onSelect(doc);
    await db.put('markups', doc);
  }

  async function deleteSelected() {
    if (!sel) return;
    const doc = sel;
    deselect();
    items = items.filter((m) => m.id !== doc.id);
    render();
    await db.del('markups', doc.id);
    record({ op: 'del', doc });
  }

  /**
   * Copia la anotación seleccionada (nº 73): la copia aparece un poco desplazada, queda seleccionada para
   * arrastrarla a su sitio y se puede volver a copiar. Se deshace como cualquier anotación nueva.
   */
  async function duplicateSelected() {
    if (!sel) return null;
    const src = sel;
    const xs = src.points.map((q) => q[0]), ys = src.points.map((q) => q[1]);
    const step = 28 / getScale();
    // Desplazamiento hacia abajo a la derecha; si se saldría de la hoja, hacia el otro lado
    const off = (min, max, size) => {
      const d = step / size;
      return max + d <= 1 ? d : min - d >= 0 ? -d : 0;
    };
    const dx = off(Math.min(...xs), Math.max(...xs), W), dy = off(Math.min(...ys), Math.max(...ys), H);
    const { id, createdAt, author, updatedAt, _rev, editedBy, editedAt, ...rest } = structuredClone(src);
    rest.points = rest.points.map(([x, y]) => [x + dx, y + dy]);
    if (rest.clip) {
      const mv = (r) => [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
      rest.clip = { keep: rest.clip.keep ? mv(rest.clip.keep) : null, cuts: (rest.clip.cuts || []).map(mv) };
    }
    deselect();
    const doc = await persist(rest);
    record({ op: 'add', doc });
    select(doc);
    return doc;
  }

  // ---------- Recuadro de recorte ----------
  let win = null; // [x0, y0, x1, y1] en píxeles del plano
  let winEdit = null;
  function renderClipWin() {
    if (!win) {
      clipG.innerHTML = '';
      return;
    }
    const k = 1 / getScale();
    const [x0, y0, x1, y1] = win;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const handlesAt = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [mx, y0], [x1, my], [mx, y1], [x0, my]];
    clipG.innerHTML = `
      <path d="M${-W} ${-H}H${2 * W}V${2 * H}H${-W}Z M${x0} ${y0}H${x1}V${y1}H${x0}Z" fill="rgba(15,23,42,.30)" fill-rule="evenodd"/>
      <rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="rgba(255,255,255,.04)" stroke="#f59e0b" stroke-width="${2.5 * k}" stroke-dasharray="${9 * k} ${6 * k}"/>
      ${handlesAt.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${(i < 4 ? 9 : 7) * k}" fill="#fff" stroke="#f59e0b" stroke-width="${2.5 * k}"/>`).join('')}`;
  }
  const WIN_PARTS = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];
  function clipPick(p) {
    if (!win) return null;
    const x = p.x * W, y = p.y * H;
    const tol = 22 / getScale();
    const [x0, y0, x1, y1] = win;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [mx, y0], [x1, my], [mx, y1], [x0, my]];
    let best = null, bd = tol;
    pts.forEach(([hx, hy], i) => {
      const d = Math.hypot(x - hx, y - hy);
      if (d <= bd) [best, bd] = [WIN_PARTS[i], d];
    });
    if (best) return best;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 ? 'move' : null;
  }
  function clipDrag(p) {
    if (!winEdit) return;
    const x = p.x * W, y = p.y * H;
    const dx = x - winEdit.start[0], dy = y - winEdit.start[1];
    let [x0, y0, x1, y1] = winEdit.orig;
    const part = winEdit.part;
    if (part === 'move') [x0, x1, y0, y1] = [x0 + dx, x1 + dx, y0 + dy, y1 + dy];
    else {
      if (part.includes('w')) x0 += dx;
      if (part.includes('e')) x1 += dx;
      if (part.includes('n')) y0 += dy;
      if (part.includes('s')) y1 += dy;
    }
    const min = 6 / getScale();
    win = [Math.min(x0, x1 - min), Math.min(y0, y1 - min), Math.max(x1, x0 + min), Math.max(y1, y0 + min)];
    renderClipWin();
  }
  /** Caja del trazo completo (sin recortes), con su grosor. */
  function rawBox(m) {
    const pts = m.points.map(px);
    const half = ((m.width || 0) * W) / 2;
    return [Math.min(...pts.map((q) => q[0])) - half, Math.min(...pts.map((q) => q[1])) - half, Math.max(...pts.map((q) => q[0])) + half, Math.max(...pts.map((q) => q[1])) + half];
  }
  /**
   * Aplica el recuadro a los resaltados (rotulador y lápiz) que toca.
   * mode 'cut': borra lo que queda dentro; 'keep': deja solo lo que queda dentro. Devuelve cuántos cambió.
   */
  async function clipApply(mode) {
    if (!win) return 0;
    const [wx0, wy0, wx1, wy1] = win;
    const rn = [round(wx0 / W), round(wy0 / H), round(wx1 / W), round(wy1 / H)];
    const entries = [];
    if (sel) deselect();
    for (const m of [...items]) {
      if (!CLIPPABLE.includes(m.type)) continue;
      const [bx0, by0, bx1, by1] = rawBox(m);
      if (bx1 < wx0 || bx0 > wx1 || by1 < wy0 || by0 > wy1) continue; // no toca el recuadro
      const inside = bx0 >= wx0 && bx1 <= wx1 && by0 >= wy0 && by1 <= wy1;
      if (mode === 'keep' && inside) continue; // ya está todo dentro
      if (mode === 'cut' && inside) {
        items = items.filter((x) => x !== m);
        await db.del('markups', m.id);
        entries.push({ op: 'del', doc: m });
        continue;
      }
      const before = structuredClone(m);
      const clip = { keep: m.clip?.keep || null, cuts: [...(m.clip?.cuts || [])] };
      if (mode === 'cut') clip.cuts.push(rn);
      else clip.keep = clip.keep ? [Math.max(clip.keep[0], rn[0]), Math.max(clip.keep[1], rn[1]), Math.min(clip.keep[2], rn[2]), Math.min(clip.keep[3], rn[3])] : rn;
      m.clip = clip;
      stampEdit(m);
      await db.put('markups', m);
      entries.push({ op: 'edit', before });
    }
    render();
    if (entries.length) record({ op: 'batch', entries });
    return entries.length;
  }

  return {
    clipStart: (r) => {
      win = [r[0] * W, r[1] * H, r[2] * W, r[3] * H];
      renderClipWin();
    },
    clipCancel: () => {
      win = null;
      winEdit = null;
      renderClipWin();
    },
    clipActive: () => !!win,
    clipPick,
    clipBegin: (part, p) => (winEdit = { part, start: [p.x * W, p.y * H], orig: [...win] }),
    clipDrag,
    clipEnd: () => (winEdit = null),
    clipApply,
    refreshClipWin: renderClipWin,
    hitTest, select, deselect, pickSelection, beginEdit, editTo, endEdit, recolorSelected, styles, styleScale, setStyle, commitStyle, editText, deleteSelected, duplicateSelected,
    selected: () => sel,
    isEditing: () => !!edit,
    /** Tras mover o ampliar: los tiradores, y los deslizadores, que van en píxeles de pantalla. */
    refreshSelection() {
      renderSelection();
      if (sel && getScale() !== seenScale) {
        seenScale = getScale();
        onZoomed();
      }
    },
    onSelectionZoom: (fn) => (onZoomed = fn),
    onSelectionChange: (fn) => (onSelect = fn),
    settings,
    setTool: (t) => { settings.tool = t; saveSettings(); },
    setColor: (c) => { settings.color = c; saveSettings(); },
    setVisible: (v) => svg.classList.toggle('hidden', !v),
    /** Oculta las anotaciones de estos colores (lista de colores en hex). */
    setHiddenColors(list) {
      hiddenColors = new Set((list || []).map(colorKey));
      if (sel && !shown(sel)) deselect();
      render();
    },
    /** Colores usados en las anotaciones de este plano, con cuántas hay de cada uno. */
    colorsInUse() {
      const n = new Map();
      for (const m of items) if (m.color) n.set(colorKey(m.color), (n.get(colorKey(m.color)) || 0) + 1);
      return n;
    },
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    clearRedo: () => (redoStack.length = 0),
    count: () => items.length,
    load, start, move, end, cancel, addText, eraseAt, undo, redo, addVertex, finishMulti, multiPending, popVertex, render,
    lengthOf, areaOf,
  };
}
