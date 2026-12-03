// Pasar de un plano al siguiente o al anterior (nº 160; desde la v184, de todo el proyecto, nº 179): deslizando con el dedo
// en el visor (con el plano sin ampliar) o con ← → / Re Pág · Av Pág en PC. El orden es el de la lista de Planos: en cada
// carpeta, primero sus subcarpetas y luego sus planos (por nombre); al final, los planos sin carpeta. Las páginas de un
// documento van seguidas, en su orden.
import { childFolders, sheetsIn } from './folders.js';
import { fileUrl } from '../core/db.js';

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

// ---------- Deslizar como un carrusel y puntitos de posición (nº 165) ----------
// El plano sigue al dedo y el vecino asoma al lado (su imagen, ajustada igual que la abrirá el visor). Al soltar, según la
// distancia y la velocidad, termina de pasar (y se abre el vecino sin otra animación: ya está en su sitio) o vuelve con muelle.

const GAP = 28; // separación entre un plano y el siguiente mientras se desliza
const MAX_DOTS = 9;
const PASS_MS = 250; // duración de la animación al pasar de plano (elegida por el usuario, nº 168)

/** Puntitos: uno por plano del proyecto (con muchos, una ventana de 9 que se encoge en los bordes, como iOS). */
export function dotsHTML(n, i) {
  if (n < 2) return '';
  const start = n <= MAX_DOTS ? 0 : Math.min(Math.max(0, i - (MAX_DOTS >> 1)), n - MAX_DOTS);
  const end = Math.min(n, start + MAX_DOTS);
  let html = '';
  for (let k = start; k < end; k++) {
    const edge = (k === start && start > 0) || (k === end - 1 && end < n) ? ' sm' : (k === start + 1 && start > 0) || (k === end - 2 && end < n) ? ' md' : '';
    html += `<button type="button" class="sd-dot${k === i ? ' on' : ''}${edge}" data-dot="${k}" aria-label="Plano ${k + 1} de ${n}"${k === i ? ' aria-current="true"' : ''}></button>`;
  }
  return html;
}

/**
 * Controla el deslizamiento entre planos del visor. `begin/move/end` con la posición X del dedo; `go(índice)` para el teclado y
 * los puntitos; `cancel()` si entra un segundo dedo. `dots` = contenedor de los puntitos (se actualiza al pasar).
 */
export function createSheetSwipe({ ctx, sheet, canvas, stage, dots, onEdge }) {
  const list = projectSequence(ctx);
  const i = list.findIndex((s) => s.id === sheet.id);
  const urls = new Map(); // id del plano → { full, thumb }
  const loadUrls = (s) => {
    if (!s || urls.has(s.id)) return;
    urls.set(s.id, {});
    Promise.all([fileUrl(s.fileId), s.thumbId ? fileUrl(s.thumbId) : '']).then(([full, thumb]) => urls.set(s.id, { full, thumb })).catch(() => {});
  };
  loadUrls(list[i - 1]);
  loadUrls(list[i + 1]);
  if (dots) {
    dots.innerHTML = dotsHTML(list.length, i);
    dots.hidden = list.length < 2;
  }

  let settling = null, peek = null, peekIdx = -1, startX = 0, dx = 0, samples = [], busy = false, active = false;
  const cw = () => canvas.getBoundingClientRect().width;

  const dropPeek = () => {
    peek?.remove();
    peek = null;
    peekIdx = -1;
  };
  // Vecino ajustado a la pantalla como lo hará `fit()` del visor (95 %, centrado)
  const showPeek = (idx) => {
    if (idx === peekIdx) return;
    dropPeek();
    const s = list[idx];
    if (!s) return;
    loadUrls(s);
    const r = canvas.getBoundingClientRect();
    const k = Math.min(r.width / s.width, r.height / s.height) * 0.95;
    const w = s.width * k, h = s.height * k;
    peek = document.createElement('div');
    peek.className = 'sheet-peek';
    peek.setAttribute('aria-hidden', 'true');
    Object.assign(peek.style, { left: `${(r.width - w) / 2}px`, top: `${(r.height - h) / 2}px`, width: `${w}px`, height: `${h}px` });
    const set = () => {
      const u = urls.get(s.id) || {};
      if (u.thumb) peek.style.backgroundImage = `url("${u.thumb}")`;
      if (u.full && !peek.firstChild) peek.innerHTML = `<img src="${u.full}" alt="" draggable="false" decoding="async" />`;
      return u.full;
    };
    if (!set()) fileUrl(s.fileId).then((full) => {
      if (peek && peekIdx === idx) urls.set(s.id, { ...urls.get(s.id), full }), set();
    });
    peekIdx = idx;
    stage.after(peek);
  };
  const place = (x, dir) => {
    stage.style.translate = `${x}px 0`;
    if (peek) peek.style.translate = `${x + dir * (cw() + GAP)}px 0`;
  };
  // `upTo` = fracción del tiempo tras la que se resuelve: al pasar de plano se abre el siguiente un poco antes del final, cuando
  // con la curva de frenada ya está prácticamente en su sitio (se ahorra la espera sin que se note el salto)
  const animate = (x, dir, ms, ease, upTo = 1) =>
    new Promise((res) => {
      const t = `translate ${ms}ms ${ease}`;
      stage.style.transition = t;
      if (peek) peek.style.transition = t;
      place(x, dir);
      setTimeout(res, ms * upTo + (upTo < 1 ? 0 : 20));
    });
  const reset = () => {
    stage.style.transition = stage.style.translate = '';
    dropPeek();
    busy = active = false;
  };
  const markDot = (idx) => {
    if (dots) dots.innerHTML = dotsHTML(list.length, idx);
  };
  let committing = false, epoch = 0;
  const commit = async (idx, dir, ms) => {
    busy = committing = true;
    markDot(idx);
    await animate(-dir * (cw() + GAP), dir, ms, 'cubic-bezier(.1,.75,.2,1)', 0.8);
    // El vecino ya está donde lo pondrá el visor: se abre sin transición de pantalla
    goToSheet(ctx, list[idx]);
  };

  return {
    available: list.length > 1,
    isBusy: () => committing,
    begin(x, t = performance.now()) {
      if (committing) return;
      // Se vuelve a coger mientras regresa con el muelle: sigue desde donde está
      const now = parseFloat(getComputedStyle(stage).translate) || 0;
      epoch++;
      settling = null;
      busy = false;
      stage.style.transition = '';
      if (peek) peek.style.transition = '';
      active = true;
      startX = x - now;
      dx = 0;
      samples = [{ x, t }];
    },
    move(x, now = performance.now()) {
      if (!active || busy) return;
      dx = x - startX;
      samples.push({ x, t: now });
      while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
      const dir = dx < 0 ? 1 : -1;
      const idx = i + dir;
      if (list[idx]) {
        showPeek(idx);
        place(dx, dir);
      } else {
        // Primer o último plano: se resiste (como una goma)
        dropPeek();
        const w = cw();
        place((dx * 0.35) / (1 + Math.abs(dx) / w), dir);
      }
    },
    async end(x, t) {
      if (!active || busy) return;
      this.move(x, t);
      active = false;
      const first = samples[0], last = samples[samples.length - 1];
      const v = last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0; // px/ms
      const dir = dx < 0 ? 1 : -1;
      const idx = i + dir;
      const w = cw();
      const flick = Math.abs(v) > 0.35 && Math.sign(v) === Math.sign(dx) && Math.abs(dx) > 24;
      if (list[idx] && (Math.abs(dx) > w * 0.28 || flick)) {
        return commit(idx, dir, PASS_MS);
      }
      busy = true;
      if (!list[idx] && Math.abs(dx) > 50) onEdge?.(dir);
      const my = ++epoch;
      settling = animate(0, dir, 300, 'cubic-bezier(.25,1.25,.5,1)').then(() => {
        if (my !== epoch) return; // se volvió a coger antes de terminar
        reset();
        settling = null;
      });
      return settling;
    },
    cancel() {
      if (!active || busy) return;
      reset();
    },
    /** Teclado (dir = ±1) o un puntito (índice exacto). */
    async go({ dir, index }) {
      if (settling) await settling; // tecla pulsada mientras vuelve del borde: se hace después
      if (busy) return;
      const idx = index ?? i + dir;
      const d = idx > i ? 1 : -1;
      if (idx === i) return;
      if (!list[idx]) {
        onEdge?.(d);
        busy = true;
        const my = ++epoch;
        settling = (async () => {
          await animate(-d * 36, d, 140, 'ease-out');
          if (my === epoch) await animate(0, d, 280, 'cubic-bezier(.25,1.25,.5,1)');
          if (my !== epoch) return;
          reset();
          settling = null;
        })();
        return settling;
      }
      showPeek(idx);
      place(0, d);
      await new Promise((r) => requestAnimationFrame(r)); // que la imagen del vecino empiece a pintarse en su sitio
      commit(idx, d, PASS_MS);
    },
  };
}

/** Abre otro plano de la carpeta sin transición de pantalla (el deslizamiento ya lo llevó a su sitio). */
export function goToSheet(ctx, target) {
  document.documentElement.dataset.navNext = 'sheet';
  const back = new URLSearchParams(location.hash.split('?')[1] || '').get('back');
  location.replace(`#/p/${ctx.project.id}/plans/${target.id}${back ? `?back=${encodeURIComponent(back)}` : ''}`);
}
