// Mediciones en el visor 3D (nº 87), al estilo de Navisworks:
//   punto a punto, punto a varios puntos, acumulado, ángulo, área, distancia mínima entre dos objetos y coordenadas.
// Imán a vértices y aristas reales (no a las diagonales de los triángulos), bloqueos (X, Y, Z, perpendicular o paralelo a
// la superficie del primer punto), unidades y ΔX/ΔY/ΔZ. Con el dedo: un toque coloca el punto; mantener pulsado muestra
// una retícula por encima del dedo con lupa para afinar (al soltar se coloca). Con ratón: el imán se ve al pasar.
// Las cotas se dibujan en una capa SVG encima del lienzo (grosor y texto constantes en pantalla).
//
// `createMeasure(env)` recibe del visor: THREE, stage, canvas, camera, requestRender, pick(x, y) → impacto con triángulo,
// featureEdges(hit), trianglesOf(sel), mark(sels) (resalta los objetos de la distancia mínima), toDisplay/toNative/
// fromNative, units ({ model, factor }), onChange.

import { esc, toast } from './ui.js';
import { icon } from './icons.js';

export const MEASURE_TOOLS = [
  { id: 'p2p', label: 'Distancia', key: '1', hint: 'Toca dos puntos' },
  { id: 'p2m', label: 'Varios puntos', key: '2', hint: 'Toca el punto de origen y luego cada destino' },
  { id: 'accum', label: 'Acumulado', key: '3', hint: 'Toca los puntos del recorrido; Terminar para cerrar' },
  { id: 'angle', label: 'Ángulo', key: '4', hint: 'Toca un punto, el vértice del ángulo y otro punto' },
  { id: 'area', label: 'Área', key: '5', hint: 'Toca los vértices del contorno; Terminar para cerrar' },
  { id: 'min', label: 'Distancia mínima', key: '6', hint: 'Toca un objeto y después el otro' },
  { id: 'coord', label: 'Coordenadas', key: '7', hint: 'Toca un punto' },
];
const LOCKS = [
  { id: '', label: 'Libre' }, { id: 'x', label: 'X' }, { id: 'y', label: 'Y' }, { id: 'z', label: 'Z' },
  { id: 'perp', label: '⟂ Superficie' }, { id: 'par', label: '∥ Superficie' },
];
// Unidades de presentación (metros por unidad)
export const UNITS = { m: { f: 1, label: 'm', dec: 3 }, cm: { f: 0.01, label: 'cm', dec: 1 }, mm: { f: 0.001, label: 'mm', dec: 0 }, ft: { f: 0.3048, label: 'ft', dec: 3 }, in: { f: 0.0254, label: 'in', dec: 2 } };
const LS_UNIT = 'obraplan.m3dUnit';
const LS_SNAP = 'obraplan.m3dSnap';
const lsGet = (k, d) => {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* sin almacenamiento */
  }
};

// ---------- Geometría (números sueltos: rápido con miles de triángulos) ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const dist = (a, b) => len(sub(a, b));
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Punto del triángulo abc más cercano a p (Ericson, «Real-Time Collision Detection» 5.1.5). */
export function closestOnTri(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, mul(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const den = 1 / (va + vb + vc);
  return add(a, add(mul(ab, vb * den), mul(ac, vc * den)));
}

/** Puntos más cercanos entre los segmentos p1q1 y p2q2 (Ericson 5.1.9). */
export function closestSegSeg(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) return [p1, p2];
  if (a <= 1e-12) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= 1e-12) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den !== 0 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  return [add(p1, mul(d1, s)), add(p2, mul(d2, t))];
}

/** Punto donde el segmento pq corta el triángulo abc, o null. */
function segTri(p, q, a, b, c) {
  const d = sub(q, p), e1 = sub(b, a), e2 = sub(c, a);
  const h = crs(d, e2), det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return null;
  const inv = 1 / det, s = sub(p, a), u = dot(s, h) * inv;
  if (u < 0 || u > 1) return null;
  const qv = crs(s, e1), v = dot(d, qv) * inv;
  if (v < 0 || u + v > 1) return null;
  const t = dot(e2, qv) * inv;
  return t >= 0 && t <= 1 ? add(p, mul(d, t)) : null;
}

const triAt = (T, i) => [[T[i], T[i + 1], T[i + 2]], [T[i + 3], T[i + 4], T[i + 5]], [T[i + 6], T[i + 7], T[i + 8]]];

/** Distancia entre dos triángulos y sus puntos más cercanos. */
function triTri(A, B) {
  for (let i = 0; i < 3; i++) {
    const x = segTri(A[i], A[(i + 1) % 3], B[0], B[1], B[2]) || segTri(B[i], B[(i + 1) % 3], A[0], A[1], A[2]);
    if (x) return { d: 0, pa: x, pb: x };
  }
  let best = { d: Infinity };
  const take = (pa, pb) => {
    const d = dist(pa, pb);
    if (d < best.d) best = { d, pa, pb };
  };
  for (const p of A) take(p, closestOnTri(p, B[0], B[1], B[2]));
  for (const p of B) take(closestOnTri(p, A[0], A[1], A[2]), p);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const [pa, pb] = closestSegSeg(A[i], A[(i + 1) % 3], B[j], B[(j + 1) % 3]);
    take(pa, pb);
  }
  return best;
}

/**
 * Distancia mínima entre dos mallas (triángulos en coordenadas del mundo, 9 números por triángulo). Barrido ordenado
 * por X con poda por cajas: solo se comparan los pares de triángulos que pueden mejorar el resultado. Cede el hilo de
 * vez en cuando para no bloquear la pantalla con modelos grandes.
 */
export async function meshDistance(TA, TB, { onProgress, cancelled = () => false } = {}) {
  const boxes = (T) => {
    const n = T.length / 9, out = new Float64Array(n * 6);
    for (let k = 0; k < n; k++) {
      const i = k * 9;
      out[k * 6] = Math.min(T[i], T[i + 3], T[i + 6]); out[k * 6 + 1] = Math.min(T[i + 1], T[i + 4], T[i + 7]); out[k * 6 + 2] = Math.min(T[i + 2], T[i + 5], T[i + 8]);
      out[k * 6 + 3] = Math.max(T[i], T[i + 3], T[i + 6]); out[k * 6 + 4] = Math.max(T[i + 1], T[i + 4], T[i + 7]); out[k * 6 + 5] = Math.max(T[i + 2], T[i + 5], T[i + 8]);
    }
    return out;
  };
  const bA = boxes(TA), bB = boxes(TB);
  const nA = TA.length / 9, nB = TB.length / 9;
  if (!nA || !nB) return null;
  const orderB = Array.from({ length: nB }, (_, k) => k).sort((p, q) => bB[p * 6] - bB[q * 6]);
  const minX = orderB.map((k) => bB[k * 6]);
  // Cota inicial: los vértices más cercanos de una muestra
  let best = { d: Infinity };
  const step = Math.max(1, Math.floor(nA / 40)), stepB = Math.max(1, Math.floor(nB / 40));
  for (let a = 0; a < nA; a += step) for (let b = 0; b < nB; b += stepB) {
    const pa = [TA[a * 9], TA[a * 9 + 1], TA[a * 9 + 2]], pb = [TB[b * 9], TB[b * 9 + 1], TB[b * 9 + 2]];
    const d = dist(pa, pb);
    if (d < best.d) best = { d, pa, pb };
  }
  const boxGap = (a, b) => {
    let s = 0;
    for (let k = 0; k < 3; k++) {
      const g = Math.max(bB[b * 6 + k] - bA[a * 6 + k + 3], bA[a * 6 + k] - bB[b * 6 + k + 3], 0);
      s += g * g;
    }
    return Math.sqrt(s);
  };
  let last = performance.now();
  for (let a = 0; a < nA; a++) {
    if (best.d === 0) break;
    const hi = bA[a * 6 + 3] + best.d; // B está ordenado por su X mínima: a partir de aquí ya no puede acercarse
    for (let j = 0; j < nB; j++) {
      const b = orderB[j];
      if (minX[j] > hi) break;
      if (bB[b * 6 + 3] < bA[a * 6] - best.d) continue;
      if (boxGap(a, b) >= best.d) continue;
      const r = triTri(triAt(TA, a * 9), triAt(TB, b * 9));
      if (r.d < best.d) best = r;
    }
    if (performance.now() - last > 40) {
      onProgress?.(a / nA);
      await new Promise((res) => setTimeout(res, 0));
      if (cancelled()) return null;
      last = performance.now();
    }
  }
  return best;
}

/** Área de un polígono 3D (método de Newell) y su normal. */
export function polygonArea(pts) {
  let n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) n = add(n, crs(pts[i], pts[(i + 1) % pts.length]));
  return len(n) / 2;
}

// ---------- Herramienta ----------
export function createMeasure(env) {
  const { THREE, stage, canvas, camera, requestRender } = env;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'm3d-svg');
  stage.appendChild(svg);
  const loupe = document.createElement('canvas');
  loupe.className = 'm3d-loupe hidden';
  loupe.width = loupe.height = 260;
  stage.appendChild(loupe);
  const panel = document.createElement('div');
  panel.className = 'm3d-measure hidden';
  stage.parentElement.appendChild(panel);

  const st = {
    active: false,
    tool: 'p2p',
    lock: '',
    snap: lsGet(LS_SNAP, '1') !== '0',
    unit: UNITS[lsGet(LS_UNIT, 'm')] ? lsGet(LS_UNIT, 'm') : 'm',
    list: [], // mediciones terminadas o en curso: { id, tool, pts: [nativo], normal?, objs?, done }
    cur: null, // la que se está haciendo
    hover: null, // { p, kind } punto bajo el ratón o la retícula
    precise: null, // { x, y } retícula con el dedo
    busy: false,
  };
  let seq = 0;
  const unitF = () => env.units().factor; // metros por unidad del modelo
  const U = () => UNITS[st.unit];
  // Redondeo previo: «-0,000» se muestra como «0,000»
  const num = (v, dec) => (Math.round(v * 10 ** dec) / 10 ** dec || 0).toLocaleString('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const fmtLen = (d) => `${num(d * unitF() / U().f, U().dec)} ${U().label}`;
  const fmtArea = (a) => `${(a * unitF() ** 2 / U().f ** 2).toLocaleString('es-ES', { maximumFractionDigits: Math.max(2, U().dec) })} ${U().label}²`;
  const fmtCoord = (v) => num(v * unitF() / U().f, U().dec);
  const fmtDeg = (a) => `${a.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°`;

  // Puntos guardados en coordenadas del modelo (siguen al modelo si se cambia el eje vertical)
  const W = (p) => env.fromNative(p); // → mundo [x, y, z]
  const N = (p) => env.toNative(p);

  // ---------- Imán ----------
  const v3 = new THREE.Vector3();
  const toScreen = (p) => {
    v3.set(p[0], p[1], p[2]).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: ((v3.x + 1) / 2) * r.width, y: ((1 - v3.y) / 2) * r.height, behind: v3.z > 1 || v3.z < -1, left: r.left, top: r.top };
  };
  const touchMode = () => matchMedia('(pointer: coarse)').matches;
  function snapAt(cx, cy) {
    const hit = env.pick(cx, cy);
    if (!hit) return null;
    const p = hit.point;
    const out = { p, kind: 'surface', normal: hit.normal, sel: hit.sel };
    if (!st.snap) return out;
    const r = canvas.getBoundingClientRect();
    const sx = cx - r.left, sy = cy - r.top;
    const R = touchMode() ? 26 : 14;
    let best = R;
    for (const v of hit.tri) {
      const s = toScreen(v);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d < best) {
        best = d;
        out.p = v;
        out.kind = 'vertex';
      }
    }
    if (out.kind === 'vertex') return out;
    // Aristas reales del triángulo tocado (las diagonales de una cara plana no cuentan)
    let bestE = touchMode() ? 18 : 10;
    for (const [a, b] of env.featureEdges(hit)) {
      const sa = toScreen(a), sb = toScreen(b);
      const dx = sb.x - sa.x, dy = sb.y - sa.y, l2 = dx * dx + dy * dy || 1;
      const t = clamp01(((sx - sa.x) * dx + (sy - sa.y) * dy) / l2);
      const d = Math.hypot(sa.x + dx * t - sx, sa.y + dy * t - sy);
      if (d < bestE) {
        // Punto 3D de la arista más cercano al rayo de la vista (corrige la perspectiva)
        const ray = env.ray(cx, cy);
        const [, q] = closestSegSeg(ray[0], ray[1], a, b);
        bestE = d;
        out.p = q;
        out.kind = 'edge';
      }
    }
    return out;
  }

  /** Aplica el bloqueo de eje o de superficie respecto al punto anterior. */
  function constrain(p) {
    const m = st.cur;
    if (!st.lock || !m || !m.pts.length || ['coord', 'min', 'area', 'angle'].includes(m.tool)) return p;
    const q = W(m.tool === 'p2m' ? m.pts[0] : m.pts[m.pts.length - 1]);
    const n0 = m.normal;
    if (st.lock === 'par' && n0) return sub(p, mul(n0, dot(sub(p, q), n0)));
    const dir = st.lock === 'perp' ? n0 : env.axisDir(st.lock);
    if (!dir) return p;
    return add(q, mul(dir, dot(sub(p, q), dir)));
  }

  // ---------- Resultados ----------
  function stats(m) {
    const P = m.pts.map(W);
    const D = (a, b) => {
      const da = env.toDisplay(a), db = env.toDisplay(b);
      return [db[0] - da[0], db[1] - da[1], db[2] - da[2]];
    };
    switch (m.tool) {
      case 'p2p':
        return P.length === 2 ? { value: fmtLen(dist(P[0], P[1])), deltas: D(P[0], P[1]) } : null;
      case 'p2m':
        return P.length >= 2 ? { value: P.slice(1).map((p) => fmtLen(dist(P[0], p))).join(' · '), deltas: D(P[0], P[P.length - 1]), last: fmtLen(dist(P[0], P[P.length - 1])) } : null;
      case 'accum': {
        if (P.length < 2) return null;
        let t = 0;
        for (let i = 1; i < P.length; i++) t += dist(P[i - 1], P[i]);
        return { value: fmtLen(t), sub: `${P.length - 1} tramo${P.length > 2 ? 's' : ''}` };
      }
      case 'angle': {
        if (P.length < 3) return null;
        const a = sub(P[0], P[1]), b = sub(P[2], P[1]);
        return { value: fmtDeg((Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b) || 1)))) * 180) / Math.PI) };
      }
      case 'area':
        return P.length >= 3 ? { value: fmtArea(polygonArea(P)), sub: `Perímetro ${fmtLen(P.reduce((s, p, i) => s + dist(p, P[(i + 1) % P.length]), 0))}` } : null;
      case 'min':
        return P.length === 2 ? { value: m.d === 0 ? `0 ${U().label} · interferencia` : fmtLen(dist(P[0], P[1])), deltas: D(P[0], P[1]), sub: m.objs?.join(' ↔ ') } : null;
      case 'coord': {
        if (!P.length) return null;
        const c = env.toDisplay(P[0]);
        return { value: `X ${fmtCoord(c[0])} · Y ${fmtCoord(c[1])} · Z ${fmtCoord(c[2])}`, coord: true };
      }
    }
    return null;
  }

  // ---------- Dibujo (capa SVG) ----------
  const COL = { line: '#ff6a00', x: '#e5484d', y: '#30a46c', z: '#3e63dd', ghost: '#ff6a00' };
  function draw() {
    const r = canvas.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    const parts = [];
    const S = (p) => toScreen(p);
    const line = (a, b, color = COL.line, dash = '', w = 2.5) => {
      const A = S(a), B = S(b);
      if (A.behind || B.behind) return;
      parts.push(`<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" class="m3d-halo" stroke-width="${w + 3}"/><line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="${color}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`);
    };
    const dot2 = (p, color = COL.line) => {
      const A = S(p);
      if (!A.behind) parts.push(`<circle cx="${A.x}" cy="${A.y}" r="4.5" fill="#fff" stroke="${color}" stroke-width="2.5"/>`);
    };
    const label = (p, text, cls = '') => {
      const A = S(p);
      if (A.behind) return;
      const w = text.length * 6.9 + 14;
      const x = Math.min(Math.max(A.x, w / 2 + 4), r.width - w / 2 - 4), y = Math.max(A.y, 28); // dentro de la pantalla
      parts.push(`<g class="m3d-tag ${cls}" transform="translate(${x},${y})"><rect x="${-w / 2}" y="-24" width="${w}" height="20" rx="10"/><text y="-10" text-anchor="middle">${esc(text)}</text></g>`);
    };
    const mid = (a, b) => mul(add(a, b), 0.5);
    for (const m of st.list) {
      const P = m.pts.map(W);
      const isCur = m === st.cur;
      if (m.tool === 'p2p' || m.tool === 'min') {
        if (P.length === 2) {
          // Componentes ΔX ΔY ΔZ en la medición activa (como Navisworks)
          if (isCur || m === st.list[st.list.length - 1]) {
            const ax = [env.axisDir('x'), env.axisDir('y'), env.axisDir('z')];
            const d = sub(P[1], P[0]);
            let c = P[0];
            ax.forEach((a, i) => {
              const n = add(c, mul(a, dot(d, a)));
              if (dist(c, n) > 1e-9) line(c, n, [COL.x, COL.y, COL.z][i], '5 4', 1.6);
              c = n;
            });
          }
          line(P[0], P[1]);
          label(mid(P[0], P[1]), stats(m).value.split(' · ')[0], m.d === 0 ? 'm3d-tag-bad' : '');
        }
        P.forEach((p) => dot2(p));
      } else if (m.tool === 'p2m') {
        for (let i = 1; i < P.length; i++) {
          line(P[0], P[i]);
          label(mid(P[0], P[i]), fmtLen(dist(P[0], P[i])));
        }
        P.forEach((p) => dot2(p));
      } else if (m.tool === 'accum' || m.tool === 'angle') {
        for (let i = 1; i < P.length; i++) line(P[i - 1], P[i]);
        if (m.tool === 'accum') for (let i = 1; i < P.length; i++) label(mid(P[i - 1], P[i]), fmtLen(dist(P[i - 1], P[i])), 'm3d-tag-sm');
        P.forEach((p) => dot2(p));
        const s = stats(m);
        if (s) label(P[P.length - (m.tool === 'angle' ? 2 : 1)], m.tool === 'accum' ? `Total ${s.value}` : s.value, 'm3d-tag-main');
      } else if (m.tool === 'area') {
        const scr = P.map(S);
        if (scr.length >= 3 && !scr.some((x) => x.behind)) parts.push(`<polygon points="${scr.map((s) => `${s.x},${s.y}`).join(' ')}" class="m3d-area"/>`);
        for (let i = 1; i < P.length; i++) line(P[i - 1], P[i]);
        if (P.length >= 3 && m.done) line(P[P.length - 1], P[0]);
        P.forEach((p) => dot2(p));
        const s = stats(m);
        if (s) label(P.reduce((a, p) => add(a, mul(p, 1 / P.length)), [0, 0, 0]), s.value, 'm3d-tag-main');
      } else if (m.tool === 'coord' && P.length) {
        dot2(P[0], COL.z);
        const c = env.toDisplay(P[0]);
        label(P[0], `${fmtCoord(c[0])} ; ${fmtCoord(c[1])} ; ${fmtCoord(c[2])}`);
      }
    }
    // Vista previa hasta el puntero / la retícula
    if (st.active && st.hover) {
      const h = st.hover;
      const m = st.cur;
      if (m && m.pts.length && !['coord', 'min'].includes(m.tool) && !m.done) {
        const from = W(m.tool === 'p2m' ? m.pts[0] : m.pts[m.pts.length - 1]);
        line(from, h.p, COL.ghost, '6 5', 2);
        label(mul(add(from, h.p), 0.5), fmtLen(dist(from, h.p)), 'm3d-tag-ghost');
      }
      const A = S(h.p);
      if (!A.behind) {
        parts.push(h.kind === 'vertex' ? `<rect x="${A.x - 7}" y="${A.y - 7}" width="14" height="14" class="m3d-snap"/>`
          : h.kind === 'edge' ? `<path d="M${A.x} ${A.y - 9} L${A.x + 8} ${A.y + 6} L${A.x - 8} ${A.y + 6} Z" class="m3d-snap"/>`
          : `<circle cx="${A.x}" cy="${A.y}" r="6" class="m3d-snap"/>`);
      }
    }
    if (st.precise) {
      const { x, y } = st.precise;
      parts.push(`<g class="m3d-reticle" transform="translate(${x},${y})"><circle r="16"/><path d="M-26 0H-8M8 0H26M0 -26V-8M0 8V26"/></g>`);
    }
    svg.innerHTML = parts.join('');
  }

  /** Lupa con el dedo: copia ampliada del lienzo alrededor de la retícula (justo después de dibujar). */
  function drawLoupe() {
    if (!st.precise) return loupe.classList.add('hidden');
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width; // píxeles reales por píxel CSS
    const Z = 2.5, S = loupe.width, src = S / Z / 2;
    const g = loupe.getContext('2d');
    g.clearRect(0, 0, S, S);
    g.fillStyle = '#e9edf3';
    g.fillRect(0, 0, S, S);
    try {
      g.drawImage(canvas, (st.precise.x - src / 2) * k, (st.precise.y - src / 2) * k, src * k, src * k, 0, 0, S, S);
    } catch {
      /* lienzo no disponible */
    }
    g.strokeStyle = '#ff6a00';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(S / 2 - 24, S / 2); g.lineTo(S / 2 - 8, S / 2); g.moveTo(S / 2 + 8, S / 2); g.lineTo(S / 2 + 24, S / 2);
    g.moveTo(S / 2, S / 2 - 24); g.lineTo(S / 2, S / 2 - 8); g.moveTo(S / 2, S / 2 + 8); g.lineTo(S / 2, S / 2 + 24);
    g.stroke();
    if (st.hover) {
      g.fillStyle = st.hover.kind === 'vertex' ? '#ff6a00' : st.hover.kind === 'edge' ? '#3e63dd' : 'rgba(0,0,0,.35)';
      g.beginPath();
      g.arc(S / 2, S / 2, 5, 0, Math.PI * 2);
      g.fill();
    }
    // La lupa va arriba a la izquierda de la retícula (o a la derecha si no cabe)
    const size = 130;
    let lx = st.precise.x - size - 24, ly = st.precise.y - size - 24;
    if (lx < 8) lx = st.precise.x + 24;
    if (ly < 8) ly = st.precise.y + 40;
    loupe.style.transform = `translate(${lx}px, ${ly}px)`;
    loupe.classList.remove('hidden');
  }

  // ---------- Panel ----------
  const current = () => st.cur || st.list[st.list.length - 1] || null;
  function drawPanel() {
    if (!st.active) return panel.classList.add('hidden');
    panel.classList.remove('hidden');
    const tool = MEASURE_TOOLS.find((t) => t.id === st.tool);
    const m = current();
    const s = m ? stats(m) : null;
    const lockable = ['p2p', 'p2m', 'accum'].includes(st.tool);
    const multi = st.cur && ['p2m', 'accum', 'area'].includes(st.cur.tool) && !st.cur.done;
    const deltas = s?.deltas ? `<div class="m3d-deltas"><span class="dx">ΔX ${fmtLen(Math.abs(s.deltas[0]))}</span><span class="dy">ΔY ${fmtLen(Math.abs(s.deltas[1]))}</span><span class="dz">ΔZ ${fmtLen(Math.abs(s.deltas[2]))}</span></div>` : '';
    panel.innerHTML = `
      <div class="m3d-mtools" role="toolbar" aria-label="Herramientas de medición">
        ${MEASURE_TOOLS.map((t) => `<button type="button" class="m3d-chip ${t.id === st.tool ? 'active' : ''}" data-mtool="${t.id}" title="${esc(t.label)} (${t.key})">${esc(t.label)}</button>`).join('')}
      </div>
      <div class="m3d-mresult">
        ${s ? `<strong class="m3d-mvalue">${esc(s.value)}</strong>${s.sub ? `<small>${esc(s.sub)}</small>` : ''}${deltas}`
          : `<span class="muted">${st.busy ? 'Calculando la distancia mínima...' : esc(tool.hint)}</span>`}
      </div>
      <div class="m3d-mactions">
        ${multi ? `<button type="button" class="btn btn-sm btn-primary" data-mact="finish">Terminar</button>` : ''}
        ${st.cur?.pts.length && !st.cur.done ? `<button type="button" class="btn btn-sm" data-mact="undo">${icon('undo', 16)} Punto</button>` : ''}
        ${st.list.length ? `<button type="button" class="btn btn-sm" data-mact="clear" title="Borrar todas las mediciones (Supr)">Borrar (${st.list.filter((x) => x.pts.length).length})</button>` : ''}
        <button type="button" class="btn btn-sm" data-mact="exit">Salir</button>
      </div>
      <div class="m3d-mopts">
        ${lockable ? `<div class="m3d-locks" role="group" aria-label="Bloqueo">${LOCKS.map((l) => `<button type="button" class="m3d-chip m3d-chip-sm ${st.lock === l.id ? 'active' : ''}" data-lock="${l.id}">${esc(l.label)}</button>`).join('')}</div>` : ''}
        <label class="m3d-opt"><input type="checkbox" data-snap ${st.snap ? 'checked' : ''}/> Imán</label>
        ${env.units().editable ? `<label class="m3d-opt" title="Unidad en la que se exportó el modelo">Modelo en <select data-munit>${Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${k === env.units().model ? 'selected' : ''}>${u.label}</option>`).join('')}</select></label>` : ''}
        <label class="m3d-opt">Mostrar en <select data-unit>${Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${k === st.unit ? 'selected' : ''}>${u.label}</option>`).join('')}</select></label>
      </div>`;
  }
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mtool) setTool(b.dataset.mtool);
    else if (b.dataset.lock != null) {
      st.lock = st.lock === b.dataset.lock ? '' : b.dataset.lock;
      changed();
    } else if (b.dataset.mact === 'finish') finish();
    else if (b.dataset.mact === 'undo') undoPoint();
    else if (b.dataset.mact === 'clear') clear();
    else if (b.dataset.mact === 'exit') api.stop();
  });
  panel.addEventListener('change', (e) => {
    if ('snap' in e.target.dataset) {
      st.snap = e.target.checked;
      lsSet(LS_SNAP, st.snap ? '1' : '0');
    } else if ('unit' in e.target.dataset) {
      st.unit = e.target.value;
      lsSet(LS_UNIT, st.unit);
    } else if ('munit' in e.target.dataset) {
      env.setModelUnit(e.target.value);
    }
    changed();
  });

  function changed() {
    drawPanel();
    requestRender();
    env.onChange?.();
  }
  function setTool(id) {
    discardOpen();
    st.tool = id;
    st.cur = null;
    env.mark([]);
    changed();
  }
  /** Una medición a medias que aún no vale (un solo punto, área con 2...) se descarta. */
  function discardOpen() {
    if (!st.cur) return;
    const m = st.cur;
    const need = { p2p: 2, p2m: 2, accum: 2, angle: 3, area: 3, min: 2, coord: 1 }[m.tool];
    if (m.pts.length < need) st.list = st.list.filter((x) => x !== m);
    else m.done = true;
    st.cur = null;
  }
  function finish() {
    if (!st.cur) return;
    if (st.cur.tool === 'area' && st.cur.pts.length < 3) return toast('Toca al menos 3 puntos para medir un área', 'info', { key: 'm3d-area' });
    st.cur.done = true;
    st.cur = null;
    changed();
  }
  function undoPoint() {
    const m = st.cur;
    if (!m) return;
    m.pts.pop();
    if (!m.pts.length) {
      st.list = st.list.filter((x) => x !== m);
      st.cur = null;
    }
    changed();
  }
  function clear() {
    st.list = [];
    st.cur = null;
    env.mark([]);
    changed();
  }

  /** Coloca un punto (o elige un objeto) en la posición de pantalla. */
  async function place(cx, cy) {
    if (st.busy) return;
    const h = snapAt(cx, cy);
    if (!h) return toast('Toca sobre el modelo', 'info', { key: 'm3d-miss' });
    if (st.tool === 'min') return pickObject(h);
    if (!st.cur || st.cur.done) {
      // Las herramientas de 2 o 3 puntos empiezan otra medición; las demás siguen la que hay
      st.cur = { id: `m${++seq}`, tool: st.tool, pts: [], done: false, normal: h.normal };
      st.list.push(st.cur);
    }
    const m = st.cur;
    const p = constrain(h.p);
    m.pts.push(N(p));
    if (m.pts.length === 1) m.normal = h.normal;
    const need = { p2p: 2, angle: 3, coord: 1 }[m.tool];
    if (need && m.pts.length >= need) {
      m.done = true;
      st.cur = null;
    } else if (m.tool === 'area' && m.pts.length >= 4) {
      // Tocar cerca del primer punto cierra el contorno
      const a = toScreen(W(m.pts[0])), b = toScreen(p);
      if (Math.hypot(a.x - b.x, a.y - b.y) < 18) {
        m.pts.pop();
        m.done = true;
        st.cur = null;
      }
    }
    changed();
  }

  async function pickObject(h) {
    if (!h.sel) return;
    if (!st.cur || st.cur.done) {
      st.cur = { id: `m${++seq}`, tool: 'min', pts: [], objs: [], sels: [h.sel], done: false };
      env.mark([h.sel]);
      changed();
      return;
    }
    const m = st.cur;
    const [a] = m.sels;
    if (a.key === h.sel.key) return toast('Elige otro objeto distinto', 'info', { key: 'm3d-min' });
    m.sels.push(h.sel);
    env.mark(m.sels);
    st.busy = true;
    changed();
    const tokenList = st.list;
    let r = null;
    try {
      r = await meshDistance(env.trianglesOf(a), env.trianglesOf(h.sel), { cancelled: () => !st.active || st.list !== tokenList });
    } finally {
      st.busy = false;
    }
    if (!r || !isFinite(r.d)) {
      st.cur = null;
      env.mark([]);
      changed();
      return toast('No se pudo calcular la distancia', 'error');
    }
    m.pts = [N(r.pa), N(r.pb)];
    m.d = r.d < 1e-9 ? 0 : r.d;
    m.objs = [env.nameOf(a), env.nameOf(h.sel)];
    m.done = true;
    st.list.push(m);
    st.cur = null;
    changed();
  }

  // ---------- Entrada (llamada por el visor) ----------
  let hoverQueued = false, lastMove = null;
  function hoverAt(cx, cy) {
    lastMove = [cx, cy];
    if (hoverQueued) return;
    hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false;
      if (!st.active || !lastMove) return;
      const h = snapAt(...lastMove);
      st.hover = h ? { ...h, p: st.cur && !st.cur.done ? constrain(h.p) : h.p } : null;
      requestRender();
    });
  }

  const api = {
    active: () => st.active,
    state: st,
    start(tool) {
      st.active = true;
      if (tool) st.tool = tool;
      changed();
    },
    stop() {
      discardOpen();
      st.active = false;
      st.hover = null;
      st.precise = null;
      env.mark([]);
      changed();
      env.onExit?.();
    },
    /** Clic o toque corto. */
    tap: (cx, cy) => place(cx, cy),
    /** Ratón moviéndose sin botón: imán en vivo. */
    hover: (cx, cy) => hoverAt(cx, cy),
    leave() {
      st.hover = null;
      requestRender();
    },
    /** Retícula con el dedo (mantener pulsado): el punto queda 80 px por encima del dedo. */
    preciseMove(cx, cy) {
      const r = canvas.getBoundingClientRect();
      st.precise = { x: cx - r.left, y: Math.max(4, cy - r.top - 80) };
      hoverAt(st.precise.x + r.left, st.precise.y + r.top);
    },
    preciseEnd(commit) {
      const p = st.precise;
      st.precise = null;
      loupe.classList.add('hidden');
      if (commit && p) {
        const r = canvas.getBoundingClientRect();
        place(p.x + r.left, p.y + r.top);
      } else requestRender();
    },
    afterRender() {
      draw();
      drawLoupe();
    },
    key(e) {
      if (!st.active) return false;
      const k = e.key.toLowerCase();
      const t = MEASURE_TOOLS.find((x) => x.key === e.key);
      if (t) setTool(t.id);
      else if (e.key === 'Enter') finish();
      else if (e.key === 'Backspace') undoPoint();
      else if (e.key === 'Delete') clear();
      else if (e.key === 'Escape') {
        if (st.cur && !st.cur.done) {
          st.list = st.list.filter((x) => x !== st.cur);
          st.cur = null;
          env.mark([]);
          changed();
        } else api.stop();
      } else if (['x', 'y', 'z'].includes(k)) {
        st.lock = st.lock === k ? '' : k;
        changed();
      } else if (k === 'p') {
        st.lock = st.lock === 'perp' ? '' : 'perp';
        changed();
      } else if (k === 'l') {
        st.lock = st.lock === 'par' ? '' : 'par';
        changed();
      } else if (k === 's') {
        st.snap = !st.snap;
        lsSet(LS_SNAP, st.snap ? '1' : '0');
        changed();
      } else return false;
      e.preventDefault();
      return true;
    },
    /** Mediciones terminadas, para guardarlas con una vista. */
    serialize: () => st.list.filter((m) => m.done && m.pts.length).map(({ tool, pts, d, objs }) => ({ tool, pts, ...(d != null ? { d } : {}), ...(objs ? { objs } : {}) })),
    restore(list = []) {
      st.list = list.map((m) => ({ ...m, id: `m${++seq}`, done: true }));
      st.cur = null;
      changed();
    },
    count: () => st.list.filter((m) => m.pts.length).length,
    /** Para las pruebas: valor numérico (en metros) de la última medición. */
    lastValue() {
      const m = st.list[st.list.length - 1];
      if (!m) return null;
      const P = m.pts.map(W);
      if (m.tool === 'min' || m.tool === 'p2p') return dist(P[0], P[1]) * unitF();
      if (m.tool === 'area') return polygonArea(P) * unitF() ** 2;
      return null;
    },
    dispose() {
      svg.remove();
      loupe.remove();
      panel.remove();
    },
  };
  return api;
}
