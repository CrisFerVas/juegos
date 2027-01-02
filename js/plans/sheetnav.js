// Pasar de un plano al siguiente o al anterior (nº 160; desde la v184, de todo el proyecto, nº 179): deslizando con el dedo
// en el visor (con el plano sin ampliar) o con ← → / Re Pág · Av Pág en PC. El orden es el de la lista de Planos: en cada
// carpeta, primero sus subcarpetas y luego sus planos (por nombre); al final, los planos sin carpeta. Las páginas de un
// documento van seguidas, en su orden.
import { childFolders, sheetsIn } from './folders.js';
import { fileUrl } from '../core/db.js';
import { listenWhile } from '../core/ui.js';
import { fitBox, sheetPreview, setArrival } from './sheetpreview.js';

/** Planos de una lista con las páginas de cada documento juntas y en orden. */
function withDocPages(ctx, sheets) {
  const out = [];
  const seenDocs = new Set();
  for (const s of sheets) {
    if (!s.docId) out.push(s);
    else if (!seenDocs.has(s.docId)) {
      seenDocs.add(s.docId);
      out.push(...ctx.sheets.filter((x) => x.docId === s.docId).sort((a, b) => (a.docPage || 0) - (b.docPage || 0)));
    }
  }
  return out;
}

/** Todos los planos del proyecto, en el orden de la lista de Planos. */
export function projectSequence(ctx) {
  const out = [];
  const walk = (path) => {
    if (path) childFolders(ctx, path).forEach(walk);
    out.push(...withDocPages(ctx, sheetsIn(ctx, path)));
  };
  childFolders(ctx, '').forEach(walk);
  walk('');
  // Por seguridad: un plano que no haya salido (p. ej. ruta rara) va al final
  const seen = new Set(out.map((s) => s.id));
  out.push(...withDocPages(ctx, ctx.sheets.filter((s) => !seen.has(s.id))));
  return out;
}

// ---------- Deslizar como un carrusel (nº 165; rehecho en el nº 243) ----------
// Una fila de planos: el del visor (`stage`) y sus vecinos ya colocados a los lados (`.sheet-peek`, con su vista ligera). El dedo
// mueve la fila; al soltar, sigue con la misma velocidad hasta el plano que toca. La animación la hace el compositor, así que nada
// de lo que ocupe a la página la frena. En cualquier momento se puede volver a coger o pasar a otro plano: el visor del plano nuevo
// se monta solo cuando la fila está quieta y sin dedos encima, y en el mismo sitio, sin que se note.

const GAP = 28; // separación entre un plano y el siguiente
const FLICK = 0.3; // px/ms a partir de los que un gesto corto ya pasa de plano

/**
 * Controla el deslizamiento entre planos del visor. `begin/move/end` con la posición X del dedo; `go(dir)` para el teclado y los
 * botones; `cancel()` si entra un segundo dedo. `overlay(sheet)` da las anotaciones y pines de un vecino (elemento o null);
 * `onTarget(sheet)` avisa del plano al que se va.
 */
export function createSheetSwipe({ ctx, sheet, canvas, stage, overlay, onEdge, onTarget }) {
  const list = projectSequence(ctx);
  const home = list.findIndex((s) => s.id === sheet.id); // el del visor
  let cw = canvas.clientWidth, ch = canvas.clientHeight;
  const slides = new Map(); // índice → { el, ghost }
  const down = new Set(); // dedos sobre el plano
  let x = 0; // posición de la fila (0 = el plano del visor centrado)
  let target = home; // plano al que se va
  let dragging = false, moving = false, mounting = false;
  let anims = [], turn = 0;
  let grabX = 0, grabRow = 0, from = home, samples = [];

  const step = () => cw + GAP;
  const restAt = (k) => (home - k) * step();
  const offset = (k) => (k - home) * step();

  // ---------- Vecinos ----------
  const layout = (k, el) => {
    const b = fitBox(list[k], cw, ch);
    Object.assign(el.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    el.style.translate = `${x + offset(k)}px 0`;
    el.firstElementChild.style.transform = `scale(${b.k})`;
    return b;
  };
  const paint = (k, slide) => {
    const p = sheetPreview(list[k], cw, ch);
    // Si llega con el visor ya cerrado no se coloca: el lienzo sigue en la caché y retendría el visor entero (nº 295)
    const show = () => p.canvas && canvas.isConnected && slides.get(k) === slide && slide.paper.after(p.canvas);
    if (p.canvas) show();
    else p.promise.then(show);
  };
  const addSlide = (k) => {
    if (k === home || !list[k] || slides.has(k)) return;
    const s = list[k];
    const el = document.createElement('div');
    el.className = 'sheet-peek';
    el.inert = true;
    el.setAttribute('aria-hidden', 'true');
    // La hoja, con el tamaño y la escala que tendrá en el visor: así la sombra es la misma
    const paper = document.createElement('div');
    paper.className = 'sheet-paper';
    Object.assign(paper.style, { width: `${s.width}px`, height: `${s.height}px` });
    el.append(paper);
    const slide = { el, paper, ghost: null };
    slides.set(k, slide);
    layout(k, el);
    paint(k, slide);
    if (s.thumbId) fileUrl(s.thumbId).then((u) => u && (paper.style.backgroundImage = `url("${u}")`)).catch(() => {});
    stage.after(el);
  };
  const addGhost = async (k) => {
    const slide = slides.get(k);
    if (!slide || slide.ghost || !overlay) return;
    const ghost = await overlay(list[k]);
    if (!ghost || slides.get(k) !== slide || slide.ghost) return;
    slide.ghost = ghost;
    ghost.style.transform = `scale(${fitBox(list[k], cw, ch).k})`;
    slide.el.append(ghost);
  };
  const dropFar = () => {
    for (const [k, s] of slides) {
      if (Math.abs(k - target) <= 1 || Math.abs(k - home) <= 1) continue;
      s.el.remove();
      slides.delete(k);
    }
  };
  const around = (k) => {
    addSlide(k - 1);
    addSlide(k + 1);
  };
  // Con el plano recién abierto ya en pantalla, se preparan los de al lado: el primer gesto los encuentra listos
  let prepTimer = 0;
  const prepare = (ms) => {
    clearTimeout(prepTimer);
    prepTimer = setTimeout(async () => {
      if (!canvas.isConnected || !cw || target !== home) return;
      if (dragging || moving) return prepare(200);
      around(home);
      sheetPreview(sheet, cw, ch); // la propia, para cuando se vuelva a este
      for (const k of [home + 1, home - 1]) await addGhost(k).catch(() => {});
    }, ms);
  };

  // ---------- Movimiento ----------
  const place = (nx) => {
    x = nx;
    stage.style.translate = x ? `${x}px 0` : '';
    for (const [k, s] of slides) s.el.style.translate = `${x + offset(k)}px 0`;
  };
  /** Detiene la fila donde esté en este instante. */
  const freeze = () => {
    turn++;
    if (!moving) return;
    const now = parseFloat(getComputedStyle(stage).translate) || 0;
    anims.forEach((a) => a.cancel());
    anims = [];
    moving = false;
    place(now);
  };
  /** Lleva la fila hasta `to` saliendo a la velocidad `v` (px/ms) que traía. Devuelve si llegó (o la cogieron antes). */
  const glide = async (to, v = 0) => {
    freeze();
    const my = turn;
    const start = x, dist = Math.abs(to - start);
    if (dist < 0.5) {
      place(to);
      return true;
    }
    const speed = Math.max(0, v * Math.sign(to - start));
    let ms = 170 + 110 * Math.min(1, dist / step());
    if (speed) ms = Math.min(ms, Math.max(150, (2.4 * dist) / speed));
    // La curva empieza con la pendiente de esa velocidad y frena suave, sin rebote
    const y1 = Math.min(1, Math.max(0.3, (0.25 * speed * ms) / dist));
    const opts = { duration: ms, easing: `cubic-bezier(.25,${y1.toFixed(3)},.3,1)` };
    const run = (el, off) => el.animate([{ translate: `${start + off}px 0` }, { translate: `${to + off}px 0` }], opts);
    moving = true;
    anims = [run(stage, 0), ...[...slides].map(([k, s]) => run(s.el, offset(k)))];
    place(to); // donde queda al terminar la animación
    await anims[0].finished.catch(() => {});
    if (my !== turn) return false;
    anims = [];
    moving = false;
    return true;
  };
  const aim = (k) => {
    if (k === target) return;
    target = k;
    onTarget?.(list[k]);
  };
  /** Va al plano `k` y, cuando llega y no hay dedos encima, lo abre. */
  const travel = async (k, v) => {
    aim(k);
    addSlide(k);
    dropFar();
    if (k !== home) around(k); // por si se sigue pasando
    if (await glide(restAt(k), v)) settle();
  };
  const settle = () => {
    if (moving || dragging || mounting || down.size || !canvas.isConnected) return;
    if (target === home) return prepare(150);
    const slide = slides.get(target);
    mounting = true;
    setArrival({ sheetId: list[target].id, canvas: slide?.el.querySelector('canvas') || null, ghost: slide?.ghost || null });
    goToSheet(ctx, list[target]);
  };
  canvas.addEventListener('pointerdown', (e) => down.add(e.pointerId), true);
  for (const ev of ['pointerup', 'pointercancel']) {
    listenWhile(canvas, window, ev, (e) => {
      if (down.delete(e.pointerId)) setTimeout(settle); // después de que el visor atienda el gesto
    }, true);
  }
  // Memoria gráfica vaciada: las vistas de los vecinos se vuelven a hacer (nº 264)
  listenWhile(canvas, window, 'obraplan:gpu', () => {
    for (const [k, s] of slides) {
      s.el.querySelectorAll(':scope > canvas').forEach((c) => c.remove());
      paint(k, s);
    }
  });
  // Giro del teléfono o cambio de tamaño: todo se recoloca al nuevo tamaño
  new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!canvas.isConnected || (w === cw && h === ch)) return;
    cw = w;
    ch = h;
    if (!w || !h) return;
    freeze();
    dragging = false;
    for (const [k, s] of slides) {
      const b = layout(k, s.el);
      if (s.ghost) s.ghost.style.transform = `scale(${b.k})`;
      paint(k, s);
    }
    place(restAt(target));
    settle();
  }).observe(canvas);
  if (list.length > 1) prepare(350);

  return {
    available: list.length > 1 && home >= 0,
    /** Plano anterior (dir = -1) o siguiente (dir = 1) del proyecto, o null en los extremos. */
    neighbor: (dir) => (home < 0 ? null : list[home + dir] || null),
    /** En pantalla hay (o va a haber) otro plano que el del visor: lo que se toque no es de este. */
    isBusy: () => target !== home,
    isMoving: () => dragging || moving || mounting || down.size > 0,
    begin(px, t = performance.now()) {
      if (mounting) return;
      freeze();
      dragging = true;
      from = target;
      grabX = px;
      grabRow = x;
      samples = [{ x: px, t }];
      around(from);
      // Se cogió en marcha: también los que aún se ven al pasar
      addSlide(from);
    },
    move(px, t = performance.now()) {
      if (!dragging) return;
      samples.push({ x: px, t });
      while (samples.length > 2 && t - samples[0].t > 80) samples.shift();
      let nx = grabRow + px - grabX;
      // Antes del primero o después del último: se resiste, como una goma
      const max = restAt(0), min = restAt(list.length - 1);
      const over = nx > max ? nx - max : nx < min ? nx - min : 0;
      if (over) nx = nx - over + (over * 0.35) / (1 + Math.abs(over) / cw);
      place(nx);
    },
    end(px, t) {
      if (!dragging) return;
      this.move(px, t);
      dragging = false;
      const first = samples[0], last = samples[samples.length - 1];
      const v = last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
      const moved = px - grabX;
      const dir = moved < 0 ? 1 : -1;
      let k = from;
      if (Math.abs(v) > FLICK && Math.abs(moved) > 16) k = Math.sign(v) === Math.sign(moved) ? from + dir : from;
      else if (Math.abs(moved) > cw * 0.28) k = from + dir;
      if (!list[k]) {
        if (Math.abs(moved) > 50) onEdge?.(dir);
        k = from;
      }
      return travel(k, v);
    },
    /** Vuelve al plano del que partió (segundo dedo o gesto interrumpido por el sistema). */
    cancel() {
      if (!dragging) return;
      dragging = false;
      return travel(from, 0);
    },
    /** Teclado y botones ‹ › (dir = ±1). Se puede repetir sin esperar a que termine. */
    async go(dir) {
      if (dragging || mounting) return;
      if (list[target + dir]) return travel(target + dir, 0);
      onEdge?.(dir);
      if (moving) return;
      if (await glide(x - dir * 28, 0)) return travel(target, 0);
    },
  };
}

/** Abre otro plano sin transición de pantalla (el deslizamiento ya lo llevó a su sitio). */
function goToSheet(ctx, target) {
  document.documentElement.dataset.navNext = 'sheet';
  const back = new URLSearchParams(location.hash.split('?')[1] || '').get('back');
  location.replace(`#/p/${ctx.project.id}/plans/${target.id}${back ? `?back=${encodeURIComponent(back)}` : ''}`);
}
