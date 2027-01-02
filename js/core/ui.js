// Utilidades de interfaz: escape, modales, avisos, formato de fechas.
export { logError } from './errors.js';

/** Tamaño legible de un archivo: «850 KB», «12,5 MB», «1,2 GB». */
export const fmtSize = (n = 0) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824
  ? `${(n / 1048576).toLocaleString('es', { maximumFractionDigits: 1 })} MB` : `${(n / 1073741824).toLocaleString('es', { maximumFractionDigits: 2 })} GB`);

/** Nombre de archivo en ASCII (sin tildes ni símbolos): Chrome descarta los nombres de descarga con tildes o rayas largas. */
export const fileSafe = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
/** Nombre de descarga de un archivo del usuario: el suyo, sin tildes ni símbolos que Chrome rechace. */
export const fileSafeName = (name, other = 'documento') => {
  const ascii = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .()-]+/g, '-').trim();
  return /^[-\s.]*(\.\w+)?$/.test(ascii) ? `${other}${ascii.match(/\.\w+$/)?.[0] || ''}` : ascii;
};

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------- Notificaciones internas (tarjetas al estilo macOS) ----------
const TOAST_ICONS = {
  ok: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  error: '<path d="M12 7v6M12 16.5v.01"/>',
  info: '<path d="M12 11v6M12 7.5v.01"/>',
  warn: '<path d="M12 8v5M12 16.5v.01"/>',
  progress: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
};
const TOAST_TITLES = { ok: 'Listo', error: 'No se pudo completar', info: 'Aviso', warn: 'Atención', progress: 'En curso' };
const MAX_TOASTS = 4;
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function toastRoot() {
  let root = document.getElementById('toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    document.body.append(root);
  }
  root.setAttribute('aria-live', 'polite');
  return root;
}

/** Crea una tarjeta de aviso. Devuelve { el, set(type, msg, title), progress(frac|null), dismiss(ms) }. */
function makeToast(type, msg, { title, action } = {}) {
  const root = toastRoot();
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `
    <span class="toast-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"></svg></span>
    <div class="toast-text"><strong class="toast-title"></strong><span class="toast-msg"></span><div class="toast-bar" hidden><span></span></div></div>
    ${action ? `<button type="button" class="toast-action">${esc(action.label)}</button>` : ''}
    <span class="toast-timer" aria-hidden="true"></span>`;
  root.append(el);
  // Como mucho unas pocas a la vez: las más antiguas se van
  const all = [...root.querySelectorAll('.toast:not(.leaving)')];
  all.slice(0, Math.max(0, all.length - MAX_TOASTS)).forEach((t) => t._dismiss?.(0));

  let timer = null;
  const api = {
    el,
    set(t, m, ttl) {
      el.className = `toast toast-${t} ${el.classList.contains('show') ? 'show' : ''}`;
      el.querySelector('svg').innerHTML = TOAST_ICONS[t] || TOAST_ICONS.info;
      el.querySelector('.toast-title').textContent = ttl || TOAST_TITLES[t] || '';
      el.querySelector('.toast-msg').textContent = m || '';
      el.setAttribute('role', t === 'error' ? 'alert' : 'status');
      return api;
    },
    progress(frac) {
      const bar = el.querySelector('.toast-bar');
      bar.hidden = frac == null;
      bar.classList.toggle('indeterminate', frac === undefined || Number.isNaN(frac));
      if (frac != null && !Number.isNaN(frac)) bar.firstElementChild.style.width = `${Math.round(Math.min(1, Math.max(0, frac)) * 100)}%`;
      return api;
    },
    dismiss(ms = 0) {
      clearTimeout(timer);
      // Línea que marca el tiempo que le queda a la notificación
      const tm = el.querySelector('.toast-timer');
      if (ms > 0 && tm) {
        tm.style.animation = 'none';
        void tm.offsetWidth;
        tm.style.animation = `toast-timer ${ms}ms linear forwards`;
        el.classList.add('timed');
      }
      timer = setTimeout(() => {
        if (el.classList.contains('leaving')) return;
        el.classList.add('leaving');
        el.classList.remove('show');
        for (const [k, v] of activeToasts) if (v.el === el) activeToasts.delete(k);
        setTimeout(() => el.remove(), reduceMotion() ? 0 : 320);
      }, ms);
      return api;
    },
  };
  el._dismiss = api.dismiss;
  if (action) {
    const btn = el.querySelector('.toast-action');
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      api.dismiss(0);
      action.run?.();
    });
  }
  api.set(type, msg, title);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  // Tocar o deslizar hacia arriba / a un lado la cierra
  let sx = null, sy = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.toast-action')) return;
    sx = e.clientX;
    sy = e.clientY;
    el.setPointerCapture?.(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = Math.min(0, e.clientY - sy);
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    el.style.opacity = String(Math.max(0.2, 1 - (Math.abs(dx) + Math.abs(dy)) / 220));
  });
  const end = (e) => {
    if (sx == null) return;
    const moved = Math.abs(e.clientX - sx) + Math.abs(Math.min(0, e.clientY - sy));
    sx = sy = null;
    el.style.transform = '';
    el.style.opacity = '';
    if (moved > 60 || moved < 6) api.dismiss(0);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return api;
}

// Avisos que se muestran (nº 112, petición del usuario: «solo para actualizar la app, cuando borro algo y las tareas»):
// errores y advertencias (algo no se hizo), todo lo que sea borrar o la papelera, las actualizaciones y los avisos con un botón (Deshacer,
// Cancelar…). El resto de confirmaciones («Guardado», «Proyecto creado»…) ya no salen. Los avisos de tareas son
// notificaciones del sistema (reminders.js) y no pasan por aquí.
const DELETE_WORDS = /eliminad|papelera|borrad|vac[ií]a|quitad/i;
const UPDATE_KEYS = new Set(['update-check']);
const silent = { el: null, set() {}, dismiss() {}, close() {}, progress() { return silent; } };
export const toastAllowed = (msg, type, { title, action, key, important } = {}) =>
  type === 'error' || type === 'warn' || !!important || !!action || UPDATE_KEYS.has(key) || DELETE_WORDS.test(`${title || ''} ${msg ?? ''}`);

/**
 * Aviso breve. `type`: 'ok' | 'error' | 'info' | 'warn'. Opciones: { title, duration, action, key, important }.
 * Solo se muestra si `toastAllowed` (ver arriba); si no, devuelve un aviso vacío.
 */
export function toast(msg, type = 'ok', { title, duration, action, key, important } = {}) {
  if (!toastAllowed(msg, type, { title, action, key, important })) return silent;
  const ms = duration ?? (action ? 7000 : type === 'error' ? 5200 : 3200);
  // Sin repeticiones (nº 68): mientras se ve un aviso igual (o con la misma `key`), no se apila otro.
  // Si el texto es el mismo, el que está da un pequeño salto; si cambia (misma `key`), se actualiza ahí mismo.
  // Los avisos con botón (p. ej. «Deshacer») no se agrupan salvo con `key`: cada uno deshace algo distinto.
  const k = key ?? (action ? null : `${type}|${title || ''}|${msg}`);
  const prev = k != null && activeToasts.get(k);
  if (prev && prev.el.isConnected && !prev.el.classList.contains('leaving')) {
    const same = prev.el.querySelector('.toast-msg').textContent === String(msg ?? '') && prev.type === type;
    if (!same) {
      prev.set(type, msg, title);
      prev.type = type;
      prev.dismiss(ms);
    }
    prev.el.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.035)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    return prev;
  }
  const t = makeToast(type, msg, { title, action });
  t.type = type;
  if (k != null) activeToasts.set(k, t);
  t.dismiss(ms);
  return t;
}
const activeToasts = new Map();

/**
 * Efecto de «tirar a la papelera»: una copia del elemento se dobla como un papel y vuela hasta `target`
 * (el botón de la papelera), que da un pequeño salto. Devuelve una promesa al terminar.
 */
export async function throwToTrash(el, target) {
  if (!el || reduceMotion() || !el.animate) return;
  const r = el.getBoundingClientRect();
  if (!r.width) return;
  const clone = el.cloneNode(true);
  clone.classList.add('paper-clone');
  Object.assign(clone.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: 0, zIndex: 120, pointerEvents: 'none' });
  const crease = document.createElement('span');
  crease.className = 'paper-crease';
  clone.append(crease);
  document.body.append(clone);
  el.style.visibility = 'hidden';
  // 1) El papel se dobla: se inclina hacia atrás, se arruga por la mitad y se hace una bola
  const fold = clone.animate([
    { transform: 'perspective(700px) rotateX(0deg) scale(1)', borderRadius: '10px', filter: 'brightness(1)' },
    { transform: 'perspective(700px) rotateX(48deg) scale(.92, .62) rotateZ(-2deg)', borderRadius: '12px', filter: 'brightness(.86)', offset: 0.45 },
    { transform: 'perspective(700px) rotateX(76deg) scale(.5, .2) rotateZ(7deg)', borderRadius: '45%', filter: 'brightness(.72)' },
  ], { duration: 460, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
  crease.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, fill: 'forwards' });
  await fold.finished.catch(() => {});
  // 2) La bola vuela en arco hasta la papelera
  const t = target?.getBoundingClientRect();
  const dx = t ? t.left + t.width / 2 - (r.left + r.width / 2) : 0;
  const dy = t ? t.top + t.height / 2 - (r.top + r.height / 2) : -r.top - r.height;
  const fly = clone.animate([
    { transform: 'perspective(700px) rotateX(76deg) scale(.5, .2) rotateZ(7deg)', opacity: 1 },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 70}px) rotate(160deg) scale(.22)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) rotate(320deg) scale(.06)`, opacity: 0.2 },
  ], { duration: 560, easing: 'cubic-bezier(.45, .05, .55, .95)', fill: 'forwards' });
  await fly.finished.catch(() => {});
  clone.remove();
  target?.animate([
    { transform: 'scale(1) rotate(0)' }, { transform: 'scale(1.28) rotate(-10deg)' }, { transform: 'scale(.94) rotate(6deg)' }, { transform: 'scale(1) rotate(0)' },
  ], { duration: 480, easing: 'cubic-bezier(.34, 1.4, .64, 1)' });
}

/**
 * Aviso con barra de progreso para tareas largas (subir planos, preparar archivos...).
 * Devuelve { update(msg, frac), done(msg), fail(msg), close() }.
 */
// Trabajos en segundo plano con barra de avance (subir planos, OCR, copias…): mientras haya alguno, la app no se recarga sola
// para estrenar una versión nueva (nº 172; antes la recarga cortaba la subida de planos)
let busyJobs = 0;
export const appBusy = () => busyJobs > 0;
/** Hay un trazo sin terminar en el plano (línea múltiple, zona, recorrido, área…): volver a pintar la pantalla lo borraría (nº 266). */
export const drawingNow = () => !!document.querySelector('.markups-draft > *, .runs-draft > *');

export function progressToast(title, msg = '', { action } = {}) {
  const t = makeToast('progress', msg, { title, action }).progress(undefined);
  const noAction = () => t.el.querySelector('.toast-action')?.remove();
  busyJobs++;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    busyJobs--;
  };
  return {
    update(m, frac) {
      if (m != null) t.el.querySelector('.toast-msg').textContent = m;
      t.progress(frac == null ? undefined : frac);
    },
    done(m, ttl = 'Listo') {
      end();
      noAction();
      t.set('ok', m, ttl).progress(null).dismiss(3600);
    },
    fail(m, ttl) {
      end();
      noAction();
      t.set('error', m, ttl).progress(null).dismiss(6000);
    },
    close: () => {
      end();
      t.dismiss(0);
    },
  };
}

/**
 * Abre un modal. `body` es HTML. Si se pasa `onSubmit`, el cuerpo se envuelve en un <form>
 * y recibe un objeto con los valores del formulario. Devolver `false` mantiene el modal abierto.
 * `focus: false` no lo pone en ningún campo. `quiet`: en pantallas táctiles no pone el cursor en el primer campo (saldría el teclado sin haberlo pedido).
 */
export function modal({ title, body, submitLabel = 'Guardar', onSubmit, wide = false, sheet = false, full = false, quiet = false, focus = true, onOpen, onClose }) {
  const root = document.getElementById('modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal ${wide ? 'modal-wide' : ''} ${sheet ? 'modal-sheet' : ''} ${full ? 'modal-full' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <form class="modal-form" novalidate>
        <header class="modal-head">
          <h2>${esc(title)}</h2>
          <button type="button" class="icon-btn" data-close aria-label="Cerrar">✕</button>
        </header>
        <div class="modal-body">${body}</div>
        ${onSubmit ? `
        <footer class="modal-foot">
          <button type="button" class="btn" data-close>Cancelar</button>
          <button type="submit" class="btn btn-primary">${esc(submitLabel)}</button>
        </footer>` : ''}
      </form>
    </div>`;
  root.appendChild(wrap);
  // Cierre con animación (el elemento se quita al terminar; mientras tanto no responde a toques)
  const close = () => {
    if (wrap.classList.contains('closing')) return;
    wrap.classList.add('closing');
    wrap.inert = true;
    setTimeout(() => wrap.remove(), reduceMotion() ? 0 : 100);
    onClose?.(); // al cerrarla de cualquier forma: ✕, Cancelar, Atrás, fondo, Esc o tras guardar
  };
  trackOverlay(wrap, close);
  // En pantallas táctiles, el "clic" que sigue al toque que abrió el diálogo no debe cerrarlo
  const openedAt = performance.now();
  // …ni pulsar el botón que haya aparecido bajo el dedo (nº 234): solo valen los clics cuyo toque empezó dentro de la ventana
  // (`detail` 0 = teclado o código)
  let pressed = null;
  wrap.addEventListener('pointerdown', (e) => (pressed = e.target), true);
  wrap.addEventListener('click', (e) => {
    if (pressed || !e.detail) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    // Arrastrar desde dentro y soltar fuera (al seleccionar texto, p. ej.) no la cierra
    if (e.target === wrap && (!e.detail || pressed === wrap) && performance.now() - openedAt > 400) close();
  });
  const onKey = (e) => {
    if (e.key === 'Escape') {
      close();
      document.removeEventListener('keydown', onKey);
    }
  };
  document.addEventListener('keydown', onKey);
  const form = wrap.querySelector('form');
  let busy = false;
  let lastSubmit = -Infinity;
  // Algunos móviles descartan el clic del primer toque tras un trazo (p. ej. al firmar):
  // el botón principal también responde al levantar el dedo, sin ejecutarse dos veces.
  const submitBtn = form.querySelector('[type=submit]');
  let downOnSubmit = false;
  submitBtn?.addEventListener('pointerdown', () => (downOnSubmit = true));
  submitBtn?.addEventListener('pointerleave', () => (downOnSubmit = false));
  submitBtn?.addEventListener('pointerup', () => {
    if (downOnSubmit && !submitBtn.disabled) form.requestSubmit();
    downOnSubmit = false;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit || busy || performance.now() - lastSubmit < 500) return;
    const req = [...form.querySelectorAll('[required]')].find((i) => !i.value.trim());
    if (req) {
      req.focus();
      req.classList.add('invalid');
      return; // sin contar como envío: al completar el campo se puede enviar enseguida
    }
    lastSubmit = performance.now();
    const values = Object.fromEntries(new FormData(form).entries());
    busy = true;
    let res;
    try {
      res = await onSubmit(values, form);
    } finally {
      busy = false;
    }
    if (res !== false) close();
  });
  if (focus && (!quiet || !matchMedia('(pointer: coarse)').matches)) setTimeout(() => form.querySelector('input:not([type=hidden]),textarea,select')?.focus(), 30);
  onOpen?.(wrap, close);
  return { el: wrap, close };
}

export function confirmDialog(message, { okLabel = 'Eliminar', danger = true } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const m = modal({
      title: 'Confirmar',
      body: `<p>${esc(message)}</p>`,
      submitLabel: okLabel,
      onSubmit: () => {
        answered = true;
        resolve(true);
      },
    });
    if (danger) m.el.querySelector('[type=submit]').classList.add('btn-danger');
    const obs = new MutationObserver(() => {
      if (!m.el.isConnected) {
        obs.disconnect();
        if (!answered) resolve(false);
      }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

const dateFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return dateFmt.format(new Date(y, m - 1, d));
}
export const fmtDateTime = (ts) => (ts ? dateTimeFmt.format(new Date(ts)) : '');

export function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
}

export function avatar(member, size = 'sm') {
  if (!member) return `<span class="avatar avatar-${size} avatar-empty" title="Sin asignar">–</span>`;
  return `<span class="avatar avatar-${size}" title="${esc(member.name)}">${esc(initials(member.name))}</span>`;
}

export function download(filename, content, type = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); // una copia grande tarda en empezar a guardarse (nº 238)
}

export function pickFiles({ accept = '*/*', multiple = false, capture } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    if (capture) input.setAttribute('capture', capture);
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve([...input.files]);
      input.remove();
    });
    // Si se cierra la cámara o el selector sin elegir nada
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

export const MEMBER_COLORS = ['#0f766e', '#7c3aed', '#db2777', '#0369a1', '#b45309', '#15803d', '#be123c', '#4338ca', '#0e7490', '#a16207'];

let userOverride = null;
/** En modo servidor el nombre es el de la cuenta. */
export function setUserOverride(name) {
  userOverride = name;
}

export function userName() {
  if (userOverride) return userOverride;
  try {
    return localStorage.getItem('obraplan.user') || 'Yo';
  } catch {
    return 'Yo';
  }
}
export function setUserName(v) {
  try {
    localStorage.setItem('obraplan.user', v);
  } catch {
    /* almacenamiento no disponible */
  }
}
/** Datos de contacto de quien usa la app (nº 125), los mismos que la ficha de un colaborador del Equipo. */
export function userProfile() {
  let p = {};
  try {
    p = JSON.parse(localStorage.getItem('obraplan.profile')) || {};
  } catch {
    /* sin datos */
  }
  return { role: '', company: '', email: '', phone: '', color: '', inTeams: true, ...p };
}
export function setUserProfile(p) {
  try {
    localStorage.setItem('obraplan.profile', JSON.stringify(p));
  } catch {
    /* almacenamiento no disponible */
  }
}

const ICON_CAMERA = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.8"/></svg>';
const ICON_GALLERY = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/></svg>';
export const ICON_PHOTO_PIN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>';

const isImageFile = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
const isVideoFile = (f) => f.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|3gp|m4v)$/i.test(f.name);

/**
 * Menú para elegir el origen de las fotos: cámara del móvil o archivos del dispositivo.
 * Con `video: true` también se admiten vídeos (modo VÍDEO de la cámara y vídeos de la galería, nº 111).
 * Devuelve la lista de archivos elegidos (vacía si se cancela).
 */
export function choosePhotos({ title = 'Añadir fotos', video = false } = {}) {
  return new Promise((resolve) => {
    let chosen = false;
    const keep = (files) => files.filter((f) => isImageFile(f) || (video && isVideoFile(f)));
    const { el, close } = modal({
      title,
      sheet: true,
      body: `
        <div class="photo-source">
          <button type="button" class="source-btn" data-src="camera">
            ${ICON_CAMERA}<span><strong>Abrir cámara</strong><small>${video ? 'Hacer fotos o grabar un vídeo ahora' : 'Hacer una foto ahora'}</small></span>
          </button>
          <button type="button" class="source-btn" data-src="gallery">
            ${ICON_GALLERY}<span><strong>Subir desde el dispositivo</strong><small>Galería o archivos · ${video ? 'fotos y vídeos, varios a la vez' : 'puedes elegir varias'}</small></span>
          </button>
        </div>`,
    });
    const pick = (opts) => {
      chosen = true;
      // El selector debe abrirse dentro del mismo toque (requisito de los navegadores móviles)
      const p = pickFiles(opts);
      close();
      p.then((files) => resolve(keep(files)));
    };
    el.querySelector('[data-src=camera]').onclick = async () => {
      chosen = true;
      close();
      // 1) Cámara integrada (vista previa en directo). 2) Si está bloqueada, alternativas.
      const { openCamera } = await import('../media/camera.js');
      const shots = await openCamera({ video });
      if (shots) return resolve(shots);
      resolve(await cameraFallback(video));
    };
    el.querySelector('[data-src=gallery]').onclick = () => pick({ accept: video ? 'image/*,video/*' : 'image/*', multiple: true });
    const obs = new MutationObserver(() => {
      if (!el.isConnected) {
        obs.disconnect();
        if (!chosen) resolve([]);
      }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

/** Cuando la cámara integrada no está disponible: cámara del sistema o galería, con una explicación. */
function cameraFallback(video = false) {
  return new Promise((resolve) => {
    let chosen = false;
    const inClaude = /(^|\.)claude\.ai$/.test(location.hostname) || window.top !== window.self;
    const { el, close } = modal({
      title: 'No se pudo abrir la cámara',
      sheet: true,
      body: `
        <p class="muted small">${inClaude
          ? 'Esta vista previa (dentro de Claude) no permite usar la cámara directamente. Prueba una de estas opciones:'
          : 'El navegador no permitió usar la cámara (permiso denegado o no disponible). Prueba una de estas opciones:'}</p>
        <div class="photo-source">
          <button type="button" class="source-btn" data-src="system">
            ${ICON_CAMERA}<span><strong>Usar la cámara del teléfono</strong><small>Abre la app de cámara del sistema</small></span>
          </button>
          ${video ? `<button type="button" class="source-btn" data-src="system-video">
            ${ICON_CAMERA}<span><strong>Grabar un vídeo</strong><small>Con la app de cámara del sistema</small></span>
          </button>` : ''}
          <button type="button" class="source-btn" data-src="gallery">
            ${ICON_GALLERY}<span><strong>Elegir de la galería</strong><small>En el menú del sistema suele aparecer también «Hacer foto»</small></span>
          </button>
        </div>
        ${inClaude ? '<p class="muted small">Para usar la cámara integrada, abre la app desde su propia dirección web (por ejemplo, publicada en GitHub Pages).</p>' : '<p class="muted small">Si negaste el permiso, actívalo en los ajustes del navegador para este sitio.</p>'}`,
    });
    const pick = (opts) => {
      chosen = true;
      const p = pickFiles(opts);
      close();
      p.then((files) => resolve(files.filter((f) => isImageFile(f) || (video && isVideoFile(f)))));
    };
    el.querySelector('[data-src=system]').onclick = () => pick({ accept: 'image/*', capture: 'environment' });
    el.querySelector('[data-src=system-video]')?.addEventListener('click', () => pick({ accept: 'video/*', capture: 'environment' }));
    el.querySelector('[data-src=gallery]').onclick = () => pick({ accept: video ? 'image/*,video/*' : 'image/*', multiple: true });
    const obs = new MutationObserver(() => {
      if (!el.isConnected) {
        obs.disconnect();
        if (!chosen) resolve([]);
      }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

// ---------- Botón «Atrás» del móvil ----------
// Cada capa que se abre encima de la pantalla (diálogo, visor de fotos, cámara, editor, ficha de tarea)
// añade una entrada al historial con su identificador. Al pulsar Atrás (botón o gesto del sistema) se
// cierran las capas abiertas después de la entrada a la que se vuelve, en lugar de cambiar de pantalla.
// Si una capa se cierra desde la app, se retira su entrada; las entradas sobrantes se saltan solas.
const overlays = [];
let overlaySeq = Date.now(); // creciente también entre recargas (el historial las conserva)

/** Registra una capa: `close()` debe cerrarla. Se da por cerrada cuando `el` sale del documento. */
// ---------- Escuchas globales ligadas a un elemento (nº 177) ----------
// Una pantalla o capa que escucha en `document`/`window` (teclado, pantalla completa, OCR…) debe soltar la escucha
// al desaparecer: si no, su cierre (con el plano, las fotos de la cámara…) se queda en memoria para siempre. Antes se
// soltaban «al llegar la siguiente tecla», que en el móvil nunca llega: tras horas de uso la app iba cada vez más lenta.
// `listenWhile(ancla, destino, tipo, fn)` la suelta sola cuando `ancla` sale de la página (o al llamar a lo que devuelve).
const scoped = new Set();
let sweepObs = null;
let sweepTimer = 0;
function sweepListeners() {
  sweepTimer = 0;
  for (const it of scoped) if (!it.anchor.isConnected) it.off();
  if (!scoped.size && sweepObs) {
    sweepObs.disconnect();
    sweepObs = null;
  }
}
export function listenWhile(anchor, target, type, fn, opts) {
  // Hasta la siguiente revisión, una escucha cuya ancla ya salió no hace nada (p. ej. una tecla justo al reabrir la cámara)
  const run = (e) => (anchor.isConnected ? fn(e) : it.off());
  target.addEventListener(type, run, opts);
  const it = {
    anchor,
    off() {
      target.removeEventListener(type, run, opts);
      scoped.delete(it);
    },
  };
  scope(it);
  return it.off;
}
/** Ejecuta `fn` una vez cuando `anchor` sale de la página (para soltar lo que tenga guardado, nº 266). */
export function onGone(anchor, fn) {
  const it = {
    anchor,
    off() {
      scoped.delete(it);
      fn();
    },
  };
  scope(it);
}
function scope(it) {
  scoped.add(it);
  if (!sweepObs && typeof MutationObserver === 'function') {
    sweepObs = new MutationObserver(() => {
      if (!sweepTimer) sweepTimer = setTimeout(sweepListeners, 400);
    });
    sweepObs.observe(document.body, { childList: true, subtree: true });
  }
}
/** Escuchas ligadas que siguen activas (para las pruebas). */
export const listenerCount = () => scoped.size;

export function trackOverlay(el, close) {
  const entry = { el, close, id: ++overlaySeq, href: location.href, done: false };
  overlays.push(entry);
  try {
    history.pushState({ ...(history.state || {}), ovl: entry.id }, '', location.href);
  } catch {
    /* historial no disponible (p. ej. dentro de un marco restringido) */
  }
  return entry;
}

function releaseOverlay(entry, viaBack = false) {
  if (entry.done) return;
  entry.done = true;
  // Una capa que ya se estaba cerrando con animación cuenta al empezar (`closingLayer`), no al quitarse
  if (!entry.el.inert && !entry.el.classList.contains('closing')) closeSeq++;
  overlays.splice(overlays.indexOf(entry), 1);
  if (viaBack) return;
  // Cerrada desde la app: se quita su entrada si sigue siendo la actual (si entretanto se navegó
  // o se abrió otra capa, queda como sobrante y se salta al volver atrás).
  setTimeout(() => {
    if (location.href === entry.href && history.state?.ovl === entry.id) {
      // `history.back()` llega más tarde (popstate): las capas que se abran entretanto no son las que se quieren cerrar
      // (p. ej. el menú del + se cierra y enseguida se abre «Subir planos»: antes la ventana se cerraba sola)
      pendingBack = overlaySeq;
      const b = (backing = { href: location.href });
      setTimeout(() => backing === b && (backing = null), 1500);
      history.back();
    }
  }, 0);
}
// Si se cambia de pantalla mientras ese `history.back()` está en camino, el navegador lo aplica después y deshacía el cambio: se
// cerraba un menú, se abría un plano enseguida y se volvía a la pantalla de antes (nº 259). Se detecta y se vuelve a abrir.
let backing = null; // { href, undone }
window.addEventListener('hashchange', (e) => {
  if (!backing || e.newURL !== backing.href || e.oldURL === backing.href) return;
  e.stopImmediatePropagation(); // la pantalla de antes no se pinta (este módulo escucha antes que el enrutador)
  backing.undone = true;
  backing = null;
  location.href = e.oldURL; // no `forward()`: según el momento, la entrada perdida no es la siguiente
});
let pendingBack = null; // número de la última capa abierta cuando se pidió history.back() desde la app

window.addEventListener('popstate', (e) => {
  const at = e.state?.ovl || 0;
  const landed = backing?.href === location.href ? backing : null;
  // Ya llegó: el `hashchange` de un cambio deshecho viene justo detrás, antes de este temporizador
  if (landed) setTimeout(() => backing === landed && (backing = null), 0);
  if (pendingBack != null) {
    const since = pendingBack;
    pendingBack = null;
    const newer = overlays.filter((o) => o.id > since);
    if (newer.length) {
      // Se queda la capa nueva y su entrada pasa a ser la actual (Atrás la cerrará como a cualquier otra)
      try {
        history.replaceState({ ...(history.state || {}), ovl: newer[newer.length - 1].id }, '', location.href);
      } catch {
        /* historial no disponible */
      }
      for (const o of [...overlays].reverse()) {
        if (o.id <= at || o.id > since) continue;
        releaseOverlay(o, true);
        o.close();
      }
      return;
    }
  }
  // Se cierran las capas abiertas después de la entrada a la que se ha vuelto (de arriba abajo)
  for (const o of [...overlays].reverse()) {
    if (o.id <= at) break;
    releaseOverlay(o, true);
    o.close();
  }
  // Entrada de una capa que ya no está abierta: se sigue hacia atrás sin hacer nada visible
  if (at && !overlays.some((o) => o.id === at)) {
    if (landed) setTimeout(() => landed.undone || history.back(), 0);
    else history.back();
  }
});

// ---------- Toques que atraviesan una capa (nº 185) ----------
// Mientras una ventana se cierra (animación con `inert`), Chrome manda el toque a lo que hay debajo; y el toque que
// cierra una ventana o un menú (en su fondo o fuera de él) acababa en un «clic» sobre lo de debajo. Se descartan:
// - los toques encima de una ventana que se está cerrando (p. ej. el segundo de un doble toque en «Guardar»);
// - el «clic» de un toque durante el cual se cerró una capa, si termina fuera de las capas abiertas.
let closeSeq = 0;
let seqAtDown = 0;
let closingAtDown = false;
let blockTap = false;
let tapping = false; // el «clic» viene de un toque o del ratón (no de `el.click()` ni del teclado)
const inOpenLayer = (t) => t instanceof Node && overlays.some((o) => !o.el.inert && !o.el.classList.contains('closing') && o.el.contains(t));
const CLOSING = '#modal-root > .closing .modal, .drawer.closing, .app-menu-wrap.closing .app-menu, .sheet-picker-wrap.closing .sheet-picker';
const closingLayer = () => !!document.querySelector(`${CLOSING}, #modal-root > .closing, [inert]`);
/** ¿El punto cae encima de una ventana que se está cerrando? (p. ej. el segundo toque de un doble toque en «Guardar») */
const overClosing = (x, y) => [...document.querySelectorAll(CLOSING)].some((el) => {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
});
const exempt = (t) => t instanceof Element && !!t.closest('#toast-root');
window.addEventListener('pointerdown', (e) => {
  seqAtDown = closeSeq;
  closingAtDown = closingLayer();
  tapping = true;
  blockTap = !inOpenLayer(e.target) && !exempt(e.target) && overClosing(e.clientX, e.clientY);
  if (blockTap) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
for (const type of ['pointerup', 'mousedown', 'mouseup']) {
  window.addEventListener(type, (e) => {
    if (blockTap) e.stopPropagation();
  }, true);
}
window.addEventListener('click', (e) => {
  const through = tapping && (closeSeq !== seqAtDown || (!closingAtDown && closingLayer())) && !inOpenLayer(e.target) && !exempt(e.target);
  if (blockTap || through) {
    e.preventDefault();
    e.stopPropagation();
  }
  blockTap = false;
  tapping = false;
}, true);

new MutationObserver(() => {
  for (const o of [...overlays]) if (!o.el.isConnected) releaseOverlay(o);
}).observe(document.body, { childList: true, subtree: true });

/** Teléfono: pantalla táctil y lado menor < 600 px (barras del visor de planos y del 3D, que empiezan plegadas). */
export const isPhoneScreen = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
