// Cámara integrada en la app (rediseño nº 111): visor a pantalla completa con controles de cristal, modos FOTO y VÍDEO,
// zoom con pastillas (0,5× si la cámara lo permite, 1×, 2×, 5×) o pellizco, flash, cuadrícula, cambio de cámara,
// varias fotos y vídeos seguidos con miniaturas y vista previa. Usa getUserMedia (requiere https). Si el navegador o el
// entorno la bloquean, devuelve null para que se ofrezca la cámara del sistema o la galería.

import { esc, trackOverlay } from './ui.js';
import { recordMime } from './video.js';
import { maybeStamp, warmPosition, stampSettings, setStampSettings, stampLines, liveStampInfo } from './photostamp.js';
import { photoQuality, setPhotoQuality } from './media.js';

export const cameraSupported = () => !!(navigator.mediaDevices?.getUserMedia && window.isSecureContext);

// Cámara elegida y resolución máxima de cada cámara del teléfono (se detecta una vez y se recuerda)
const CAM_KEY = 'obraplan.cameraId';
const FLASH_KEY = 'obraplan.flashMode';
const GRID_KEY = 'obraplan.cameraGrid';
const CAPS_KEY = 'obraplan.cameraCaps';
const MAX_VIDEO_S = 10 * 60; // los vídeos de obra se cortan a los 10 minutos (≈ 190 MB a 720p)
const VIDEO_BPS = 2_500_000;

const svg = (d, s = 24) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const bolt = '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z"/>';
// Flash: apagado, al disparar o siempre encendido (linterna). Se usa también en ⚙ › Fotos y cámara.
export const FLASH_MODES = [
  { id: 'off', label: 'Flash apagado', icon: svg(`${bolt}<path d="M3 3l18 18"/>`) },
  { id: 'flash', label: 'Flash al hacer la foto', icon: svg(bolt.replace('<path', '<path fill="currentColor"')) },
  { id: 'torch', label: 'Flash siempre encendido (linterna)', icon: svg('<path d="M8 2h8v4l-2 4v11a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V10L8 6z"/><path d="M8 6h8M12 14v2"/><path d="M3.5 4.5L5 6M20.5 4.5L19 6M2 10h2M20 10h2" stroke-width="1.6"/>') },
];
const ICON = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', 22),
  flip: svg('<path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2"/><path d="M20 4v4h-4M4 20v-4h4"/>', 26),
  grid: svg('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18" stroke-width="1.5"/>', 22),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', 22),
  micOff: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.4 2.3M12 18v3M3 3l18 18"/>', 22),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>', 22),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7"/>', 18),
  chevron: svg('<path d="M6 9l6 6 6-6"/>', 14),
  // Sello: tampón de goma
  stamp: svg('<path d="M9.5 4.5a2.5 2.5 0 0 1 5 0c0 1.6-1 2.6-1 4.5v1.5h4A2.5 2.5 0 0 1 20 13v2H4v-2a2.5 2.5 0 0 1 2.5-2.5h4V9c0-1.9-1-2.9-1-4.5z"/><path d="M5 18.5h14"/>', 22),
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', 22),
};

const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* sin almacenamiento */
  }
};
const mpx = (w, h) => {
  const mp = (w * h) / 1e6;
  return `${mp >= 10 ? Math.round(mp) : mp.toLocaleString('es', { maximumFractionDigits: 1 })} Mpx`;
};
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
/** Orientación de una cámara: por lo detectado o por su nombre. */
const facingOf = (dev, info) => info?.facing || (/front|frontal|user|selfie/i.test(dev.label) ? 'user' : /back|rear|trasera|environment/i.test(dev.label) ? 'environment' : '');

/** Abre una cámara un instante para leer su resolución máxima de foto. */
async function probeCamera(deviceId) {
  const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId }, width: { ideal: 4096 }, height: { ideal: 3072 } }, audio: false });
  const track = s.getVideoTracks()[0];
  const set = track.getSettings?.() || {};
  const vc = track.getCapabilities?.() || {};
  let w = vc.width?.max || set.width || 0, h = vc.height?.max || set.height || 0;
  if ('ImageCapture' in window) {
    try {
      const pc = await new window.ImageCapture(track).getPhotoCapabilities();
      if (pc?.imageWidth?.max * pc?.imageHeight?.max > w * h) [w, h] = [pc.imageWidth.max, pc.imageHeight.max];
    } catch {
      /* sin datos de foto */
    }
  }
  s.getTracks().forEach((t) => t.stop());
  return { facing: set.facingMode || '', w, h };
}

/**
 * Abre la cámara a pantalla completa. Con `video: true` se puede pasar al modo VÍDEO.
 * Devuelve un array de File (fotos JPEG y vídeos MP4/WebM; vacío si se cancela) o null si no se pudo acceder a la cámara.
 */
export async function openCamera({ video: allowVideo = false } = {}) {
  if (!cameraSupported()) return null;
  warmPosition(); // si el sello lleva GPS, la ubicación se pide ya para tenerla al hacer la foto
  const canRecord = allowVideo && typeof MediaRecorder !== 'undefined' && !!recordMime();
  let mode = 'photo';
  let facing = 'environment';
  let deviceId = load(CAM_KEY, null); // cámara elegida en el menú de resolución
  let stream;
  let capture = null; // ImageCapture: foto a la resolución máxima del sensor (Chrome en Android)
  let photoSize = null; // { width, height } máximos para takePhoto
  let currentId = null; // cámara que se está usando
  let audioOn = load('obraplan.cameraMic', true);
  let hasAudio = false;
  // Zoom: el de la propia cámara (Chrome en Android) o, si no lo ofrece, zoom digital (recorte; solo en fotos)
  const zoom = { hw: false, min: 1, max: 8, value: 1 };
  // Flash: qué ofrece la cámara actual (la frontal normalmente no tiene)
  const flash = { mode: load(FLASH_KEY, 'off'), torch: false, fill: false };

  const start = async () => {
    stream?.getTracks().forEach((t) => t.stop());
    // Foto: 4:3 (formato del sensor) a la mayor resolución. Vídeo: 720p a 30 fps (lo que se guarda en obra) y sonido.
    const size = mode === 'video'
      ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }
      : { width: { ideal: 4096 }, height: { ideal: 3072 } };
    const constraints = (id) => ({ video: id ? { deviceId: { exact: id }, ...size } : { facingMode: { ideal: facing }, ...size }, audio: mode === 'video' && audioOn });
    const open = async (id) => {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints(id));
      } catch (err) {
        if (mode !== 'video' || !audioOn) throw err;
        // Sin permiso de micrófono: vídeo sin sonido
        return navigator.mediaDevices.getUserMedia({ ...constraints(id), audio: false });
      }
    };
    try {
      stream = await open(deviceId);
    } catch (err) {
      if (!deviceId) throw err;
      deviceId = null; // la cámara guardada ya no existe: se usa la trasera por defecto
      save(CAM_KEY, null);
      stream = await open(null);
    }
    hasAudio = stream.getAudioTracks().length > 0;
    const track = stream.getVideoTracks()[0];
    const st = track.getSettings?.() || {};
    if (st.facingMode) facing = st.facingMode;
    currentId = st.deviceId || deviceId;
    capture = null;
    photoSize = null;
    const zc = track.getCapabilities?.().zoom;
    if (zc && zc.max > zc.min) Object.assign(zoom, { hw: true, min: zc.min, max: zc.max, value: track.getSettings?.().zoom || zc.min });
    else Object.assign(zoom, { hw: false, min: 1, max: 8, value: 1 });
    flash.torch = !!track.getCapabilities?.().torch;
    flash.fill = false;
    if (mode === 'photo' && 'ImageCapture' in window) {
      try {
        capture = new window.ImageCapture(track);
        const caps = await capture.getPhotoCapabilities();
        if (caps?.imageWidth?.max && caps?.imageHeight?.max) photoSize = { width: caps.imageWidth.max, height: caps.imageHeight.max };
        flash.fill = (caps?.fillLightMode || []).includes('flash');
      } catch {
        capture = null;
      }
    }
    await setTorch(flash.mode === 'torch');
  };
  /** Enciende o apaga la linterna (si la cámara la tiene). */
  async function setTorch(on) {
    const track = stream?.getVideoTracks()[0];
    if (!track || !flash.torch) return false;
    try {
      await track.applyConstraints({ advanced: [{ torch: on }] });
      return true;
    } catch {
      return false;
    }
  }
  try {
    await start();
  } catch {
    return null; // permiso denegado o cámara bloqueada por el entorno
  }

  let cams = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
  const shots = []; // { file, url (imagen o portada), video?, videoUrl?, duration? }

  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'camera';
    el.dataset.mode = mode;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Cámara');
    el.innerHTML = `
      <video class="camera-video" autoplay playsinline muted></video>
      <div class="camera-grid" aria-hidden="true"></div>
      <div class="camera-stamp" aria-hidden="true"><div class="camera-stamp-band"></div></div>
      <div class="camera-flash"></div>
      <div class="camera-top">
        <button type="button" class="camera-btn" data-cam="close" aria-label="Cerrar la cámara">${ICON.close}</button>
        <div class="camera-top-mid">
          <button type="button" class="camera-chip" data-cam="res" aria-live="polite" aria-haspopup="true" title="Elegir cámara y resolución"></button>
          <span class="camera-rec" role="timer" aria-live="off"><i></i><b>00:00</b></span>
        </div>
        <button type="button" class="camera-done" data-cam="done" disabled>Listo</button>
      </div>
      <div class="camera-side" role="toolbar" aria-label="Ajustes de la cámara">
        <button type="button" class="camera-tool" data-cam="flash"></button>
        <button type="button" class="camera-tool" data-cam="grid" aria-label="Cuadrícula" title="Cuadrícula">${ICON.grid}</button>
        <button type="button" class="camera-tool" data-cam="stamp" title="Sello con fecha, proyecto y GPS">${ICON.stamp}</button>
        <button type="button" class="camera-tool" data-cam="settings" aria-label="Ajustes de la cámara" title="Ajustes de la cámara">${ICON.settings}</button>
        ${canRecord ? `<button type="button" class="camera-tool" data-cam="mic"></button>` : ''}
      </div>
      <div class="camera-menu hidden" role="menu" aria-label="Cámaras y resolución"></div>
      <div class="camera-note" role="status"></div>
      <div class="camera-dock">
        <div class="camera-strip" aria-label="Fotos y vídeos hechos"></div>
        <div class="camera-zooms" role="group" aria-label="Zoom"></div>
        ${canRecord ? `<div class="camera-modes" role="tablist" aria-label="Modo">
          <button type="button" role="tab" data-mode="photo" aria-selected="true">Foto</button>
          <button type="button" role="tab" data-mode="video" aria-selected="false">Vídeo</button>
        </div>` : ''}
        <div class="camera-bottom">
          <button type="button" class="camera-last" data-cam="last" aria-label="Ver lo que has hecho" hidden></button>
          <button type="button" class="camera-shutter" data-cam="shot" aria-label="Hacer foto"><span></span></button>
          <button type="button" class="camera-btn camera-flip" data-cam="flip" aria-label="Cambiar de cámara" ${cams.length > 1 ? '' : 'hidden'}>${ICON.flip}</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    // Mientras la cámara está abierta, el pellizco no debe ampliar la página (el botón de disparar
    // quedaría fuera de la pantalla): se bloquea el zoom de la página y se restablece al cerrar.
    const viewport = document.querySelector('meta[name=viewport]');
    const viewportBefore = viewport?.getAttribute('content');
    viewport?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover');
    const stopPageZoom = (e) => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', stopPageZoom, { passive: false });
    el.addEventListener('gesturestart', stopPageZoom); // Safari
    // Atrás del móvil: cierra la cámara conservando lo ya hecho (y el vídeo que se esté grabando)
    trackOverlay(el, () => stopRecording().then(() => finish(files())));
    const video = el.querySelector('video');
    video.srcObject = stream;
    video.addEventListener('loadedmetadata', () => {
      refresh();
      fitGrid();
    });
    // La cuadrícula se ajusta a la imagen visible (la vista previa conserva su proporción, con bandas negras)
    const grid = el.querySelector('.camera-grid');
    const fitGrid = () => {
      const W = el.clientWidth, H = el.clientHeight, vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh || !W || !H) return;
      // Con el sello (nº 135): la imagen ocupa solo el hueco entre la barra de arriba y los controles de abajo, para que el
      // sello se vea al pie de la imagen, donde saldrá en la foto, sin que lo tapen los botones. En horizontal los controles
      // van a los lados y la imagen ocupa todo el alto.
      let top = 0, AH = H;
      const elR = el.getBoundingClientRect();
      const dock = el.querySelector('.camera-dock').getBoundingClientRect();
      if (el.classList.contains('show-stamp') && mode === 'photo' && dock.width >= W * 0.6) {
        const strip = el.querySelector('.camera-dock > .camera-strip');
        const first = strip.classList.contains('on') ? strip : el.querySelector('.camera-zooms:not(:empty)') || el.querySelector('.camera-modes') || el.querySelector('.camera-bottom');
        const bottom = first.getBoundingClientRect().top - elR.top - 10 - (strip.classList.contains('on') ? 0 : 66); // hueco para las miniaturas
        top = el.querySelector('.camera-top').getBoundingClientRect().bottom - elR.top;
        AH = Math.max(140, bottom - top);
      }
      Object.assign(video.style, { top: `${top}px`, height: `${AH}px`, bottom: 'auto' });
      const k = Math.min(W / vw, AH / vh), w = vw * k, h = vh * k;
      const box = { left: `${(W - w) / 2}px`, top: `${top + (AH - h) / 2}px`, width: `${w}px`, height: `${h}px`, right: 'auto', bottom: 'auto' };
      Object.assign(grid.style, box);
      // El sello de la vista previa, en la imagen y con el mismo tamaño relativo que tendrá en la foto (nº 134)
      Object.assign(stampEl.style, box);
      stampEl.style.setProperty('--stamp-base', `${Math.max(9, Math.min(w, h) * 0.032)}px`);
    };
    const stampEl = el.querySelector('.camera-stamp');
    const gridRO = new ResizeObserver(fitGrid);
    gridRO.observe(el);
    const files = () => shots.map((s) => s.file);

    const finish = (out) => {
      clearInterval(stampTimer);
      if (recorder?.state === 'recording') recorder.stop();
      setTorch(false);
      stream?.getTracks().forEach((t) => t.stop());
      releaseWake();
      gridRO.disconnect();
      if (viewport && viewportBefore != null) viewport.setAttribute('content', viewportBefore);
      // Las direcciones de las miniaturas ya no hacen falta (los archivos se devuelven enteros)
      shots.forEach((s) => {
        URL.revokeObjectURL(s.url);
        if (s.videoUrl) URL.revokeObjectURL(s.videoUrl);
      });
      el.remove();
      resolve(out);
    };

    // ---------- Aviso breve dentro de la cámara ----------
    const note = (msg) => {
      const t = el.querySelector('.camera-note');
      t.textContent = msg;
      t.classList.add('on');
      clearTimeout(t._h);
      t._h = setTimeout(() => t.classList.remove('on'), 2400);
    };

    /** Resolución de la cámara actual: la mayor entre la de foto, la máxima de vídeo y la de la última foto. */
    let lastShot = null; // tamaño real de la última foto (el dato más fiable)
    const currentRes = () => {
      const vc = stream?.getVideoTracks()[0]?.getCapabilities?.() || {};
      const opts = [[photoSize?.width, photoSize?.height], [vc.width?.max, vc.height?.max], [video.videoWidth, video.videoHeight], [lastShot?.w, lastShot?.h]];
      return opts.filter(([a, b]) => a && b).sort((a, b) => b[0] * b[1] - a[0] * a[1])[0] || [0, 0];
    };
    const chipText = () => {
      if (mode === 'video') {
        const h = Math.min(video.videoWidth || 0, video.videoHeight || 0);
        return h ? `${h >= 1000 ? '1080p' : h >= 700 ? '720p' : `${h}p`} · 30 fps` : 'Vídeo';
      }
      const [w, h] = currentRes();
      return w ? mpx(w, h) : 'Foto';
    };

    const refresh = () => {
      const n = shots.length;
      el.querySelector('.camera-chip').innerHTML = `${esc(chipText())} ${ICON.chevron}`;
      const done = el.querySelector('[data-cam=done]');
      done.disabled = !n;
      done.innerHTML = n ? `${ICON.check}<span>Listo</span><b>${n}</b>` : '<span>Listo</span>';
      // Tira de miniaturas (la última a la derecha) y última captura junto al disparador
      const strip = el.querySelector('.camera-dock > .camera-strip');
      strip.innerHTML = shots
        .map((s, i) => `<button type="button" class="camera-thumb${s.video ? ' is-video' : ''}${i === n - 1 && s.fresh ? ' fresh' : ''}" data-shot="${i}" aria-label="${s.video ? 'Vídeo' : 'Foto'} ${i + 1}"><img src="${esc(s.url)}" alt="" />${s.video ? `<small>${clock(s.duration || 0)}</small>` : ''}</button>`)
        .join('');
      strip.classList.toggle('on', n > 0);
      strip.scrollLeft = strip.scrollWidth;
      shots.forEach((s) => (s.fresh = false));
      const last = el.querySelector('[data-cam=last]');
      fitGrid(); // al aparecer la tira de miniaturas cambia el hueco de la imagen
      last.hidden = !n;
      last.innerHTML = n ? `<img src="${esc(shots[n - 1].url)}" alt="" /><span>${n}</span>` : '';
    };

    // ---------- Vista previa de lo hecho (pasar, borrar, volver a la cámara) ----------
    const openPreview = (first) => {
      if (!shots.length) return;
      let i = Math.min(first, shots.length - 1);
      const pv = document.createElement('div');
      pv.className = 'camera-preview';
      pv.setAttribute('role', 'dialog');
      pv.setAttribute('aria-label', 'Fotos y vídeos hechos');
      const paint = () => {
        const s = shots[i];
        pv.innerHTML = `
          <div class="camera-preview-top">
            <button type="button" class="camera-btn" data-pv="back" aria-label="Volver a la cámara">${ICON.close}</button>
            <span>${i + 1} / ${shots.length}</span>
            <button type="button" class="camera-btn camera-del" data-pv="del" aria-label="Eliminar">${ICON.trash}</button>
          </div>
          <div class="camera-preview-img">
            ${shots.length > 1 ? '<button type="button" class="camera-nav prev" data-pv="prev" aria-label="Anterior">‹</button>' : ''}
            ${s.video ? `<video src="${esc(s.videoUrl)}" poster="${esc(s.url)}" controls playsinline></video>` : `<img src="${esc(s.url)}" alt="Foto ${i + 1}" />`}
            ${shots.length > 1 ? '<button type="button" class="camera-nav next" data-pv="next" aria-label="Siguiente">›</button>' : ''}
          </div>
          <div class="camera-strip on">${shots.map((x, k) => `<button type="button" class="camera-thumb${k === i ? ' sel' : ''}${x.video ? ' is-video' : ''}" data-pvshot="${k}" aria-label="${x.video ? 'Vídeo' : 'Foto'} ${k + 1}"><img src="${esc(x.url)}" alt="" />${x.video ? `<small>${clock(x.duration || 0)}</small>` : ''}</button>`).join('')}</div>
          <div class="camera-preview-bottom">
            <button type="button" class="camera-pill" data-pv="back">Seguir</button>
            <button type="button" class="camera-done" data-pv="done">${ICON.check}<span>Listo</span><b>${shots.length}</b></button>
          </div>`;
        pv.querySelector('.camera-thumb.sel')?.scrollIntoView({ inline: 'center', block: 'nearest' });
      };
      const close = () => pv.remove();
      pv.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pv], [data-pvshot]');
        if (!b) return;
        if (b.dataset.pvshot != null) i = Number(b.dataset.pvshot);
        else if (b.dataset.pv === 'back') return close();
        else if (b.dataset.pv === 'done') return close(), finish(files());
        else if (b.dataset.pv === 'prev') i = (i - 1 + shots.length) % shots.length;
        else if (b.dataset.pv === 'next') i = (i + 1) % shots.length;
        else if (b.dataset.pv === 'del') {
          const [gone] = shots.splice(i, 1);
          URL.revokeObjectURL(gone.url);
          if (gone.videoUrl) URL.revokeObjectURL(gone.videoUrl);
          refresh();
          if (!shots.length) return close();
          i = Math.min(i, shots.length - 1);
        }
        paint();
      });
      // Deslizar para pasar
      let sx = null;
      pv.addEventListener('pointerdown', (e) => (sx = e.target.closest('.camera-preview-img') && !e.target.closest('video') ? e.clientX : null));
      pv.addEventListener('pointerup', (e) => {
        if (sx == null || shots.length < 2) return;
        const dx = e.clientX - sx;
        sx = null;
        if (Math.abs(dx) < 50) return;
        i = (i + (dx < 0 ? 1 : -1) + shots.length) % shots.length;
        paint();
      });
      paint();
      el.append(pv);
      trackOverlay(pv, close); // Atrás del móvil: vuelve a la cámara
    };
    el.querySelector('.camera-dock > .camera-strip').addEventListener('click', (e) => {
      const b = e.target.closest('[data-shot]');
      if (b) openPreview(Number(b.dataset.shot));
    });
    el.querySelector('[data-cam=last]').addEventListener('click', () => openPreview(shots.length - 1));

    // ---------- Zoom: pastillas 0,5× / 1× / 2× / 5× (las que permita la cámara) y pellizco ----------
    const zooms = el.querySelector('.camera-zooms');
    let applying = false;
    let wanted = null;
    const pushHwZoom = async () => {
      if (applying) return;
      applying = true;
      while (wanted != null) {
        const v = wanted;
        wanted = null;
        try {
          await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: v }] });
        } catch {
          /* la cámara rechazó el valor */
        }
      }
      applying = false;
    };
    // Factor que se muestra = zoom de la cámara (1× = normal; si su mínimo es menor, hay gran angular: 0,5×)
    const shown = () => zoom.value;
    const fmtZoom = (f) => `${f < 10 && Math.abs(f - Math.round(f)) > 0.05 ? f.toLocaleString('es', { maximumFractionDigits: 1 }) : Math.round(f)}×`;
    const presets = () => {
      const digital = !zoom.hw;
      if (digital && mode === 'video') return []; // el zoom digital no se graba en el vídeo
      return [zoom.min < 0.9 ? Math.max(zoom.min, 0.5) : null, 1, 2, 5].filter((p) => p != null && p >= zoom.min - 1e-6 && p <= zoom.max + 1e-6);
    };
    const paintZooms = () => {
      const list = presets();
      const f = shown();
      // La pastilla activa es la más cercana por debajo del zoom actual, y muestra el valor exacto
      const active = list.filter((p) => p <= f + 0.05).pop() ?? list[0];
      zooms.innerHTML = list.map((p) => `<button type="button" data-zoom="${p}" class="${p === active ? 'on' : ''}" aria-pressed="${p === active}" aria-label="Zoom ${fmtZoom(p)}">${p === active ? fmtZoom(f) : fmtZoom(p).replace('×', '')}</button>`).join('');
      zooms.hidden = list.length < 2;
    };
    const setZoom = (v) => {
      zoom.value = Math.min(zoom.max, Math.max(zoom.min, v));
      if (zoom.hw) {
        wanted = zoom.value;
        pushHwZoom();
        video.style.transform = '';
      } else video.style.transform = zoom.value > 1 && mode === 'photo' ? `scale(${zoom.value})` : '';
      paintZooms();
    };
    zooms.addEventListener('click', (e) => {
      const b = e.target.closest('[data-zoom]');
      if (b) setZoom(Number(b.dataset.zoom));
    });
    setZoom(zoom.value);
    // Pellizco con dos dedos sobre la imagen
    const fingers = new Map();
    let pinch = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, .camera-menu')) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zoom.value };
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch || fingers.size < 2 || (!zoom.hw && mode === 'video')) return;
      const [a, b] = [...fingers.values()];
      setZoom(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
    });
    const lift = (e) => {
      fingers.delete(e.pointerId);
      if (fingers.size < 2) pinch = null;
    };
    el.addEventListener('pointerup', lift);
    el.addEventListener('pointercancel', lift);

    // ---------- Flash (un botón que cambia de modo), cuadrícula y micrófono ----------
    const flashBtn = el.querySelector('[data-cam=flash]');
    const hasFlash = () => flash.torch || flash.fill;
    const flashModes = () => (mode === 'video' ? ['off', 'torch'] : ['off', 'flash', 'torch']);
    const paintFlash = () => {
      if (mode === 'video' && flash.mode === 'flash') flash.mode = 'off';
      const m = FLASH_MODES.find((x) => x.id === flash.mode) || FLASH_MODES[0];
      flashBtn.innerHTML = m.icon;
      flashBtn.setAttribute('aria-label', m.label);
      flashBtn.title = m.label;
      flashBtn.classList.toggle('on', flash.mode !== 'off');
      flashBtn.classList.toggle('na', !hasFlash());
    };
    flashBtn.addEventListener('click', async () => {
      if (!hasFlash()) return note(facing === 'user' ? 'La cámara frontal no tiene flash' : 'Esta cámara no permite usar el flash desde el navegador');
      const list = flashModes().filter((id) => id !== 'torch' || flash.torch).filter((id) => id !== 'flash' || hasFlash());
      flash.mode = list[(list.indexOf(flash.mode) + 1) % list.length];
      if (mode === 'photo') save(FLASH_KEY, flash.mode);
      await setTorch(flash.mode === 'torch');
      paintFlash();
      note(FLASH_MODES.find((x) => x.id === flash.mode).label);
    });
    const gridBtn = el.querySelector('[data-cam=grid]');
    const paintGrid = () => {
      const on = !!load(GRID_KEY, false);
      el.classList.toggle('show-grid', on);
      gridBtn.classList.toggle('on', on);
      gridBtn.setAttribute('aria-pressed', String(on));
    };
    gridBtn.addEventListener('click', () => {
      save(GRID_KEY, !load(GRID_KEY, false));
      paintGrid();
    });
    paintGrid();

    // ---------- Sello: vista previa en directo, botón para activarlo y ajustes (nº 134) ----------
    const stampBtn = el.querySelector('[data-cam=stamp]');
    let stampTimer = null;
    const drawLiveStamp = () => {
      const info = liveStampInfo();
      const lines = stampLines(info);
      if (info.gpsWaiting) lines.push('Buscando ubicación GPS…');
      el.querySelector('.camera-stamp-band').innerHTML = lines.map((t, i) => `<span class="${i ? '' : 'first'}">${esc(t)}</span>`).join('');
    };
    const paintStamp = () => {
      const on = stampSettings().on;
      el.classList.toggle('show-stamp', on);
      stampBtn.classList.toggle('on', on);
      stampBtn.setAttribute('aria-pressed', String(on));
      stampBtn.setAttribute('aria-label', on ? 'Sello activado' : 'Sello desactivado');
      clearInterval(stampTimer);
      fitGrid();
      if (on) {
        warmPosition();
        drawLiveStamp();
        stampTimer = setInterval(drawLiveStamp, 1000);
      }
    };
    stampBtn.addEventListener('click', () => {
      const on = !stampSettings().on;
      setStampSettings({ on });
      paintStamp();
      note(on ? 'Sello activado: fecha y hora en las fotos' : 'Sello desactivado');
    });
    paintStamp();
    el.querySelector('[data-cam=settings]').addEventListener('click', () => openCameraSettings());
    /** Ajustes de la cámara dentro de la misma cámara (sin perder lo hecho) y acceso a ⚙ › Fotos y cámara. */
    const openCameraSettings = () => {
      if (el.querySelector('.camera-settings')) return;
      const s = stampSettings();
      const q = photoQuality();
      const panel = document.createElement('div');
      panel.className = 'camera-settings';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Ajustes de la cámara');
      panel.innerHTML = `
        <div class="camera-settings-card">
          <header><strong>Ajustes de la cámara</strong><button type="button" class="camera-btn" data-cs="close" aria-label="Cerrar los ajustes">${ICON.close}</button></header>
          <label class="cs-row"><span><b>Sello en las fotos</b><small>Fecha y hora impresas en la foto</small></span><input type="checkbox" class="cs-switch" data-cs="on" ${s.on ? 'checked' : ''} /></label>
          <div class="cs-sub${s.on ? '' : ' off'}">
            <label class="cs-row"><span>Nombre del proyecto</span><input type="checkbox" class="cs-switch" data-cs="project" ${s.project ? 'checked' : ''} /></label>
            <label class="cs-row"><span>Mi nombre</span><input type="checkbox" class="cs-switch" data-cs="author" ${s.author ? 'checked' : ''} /></label>
            <label class="cs-row"><span>Ubicación GPS</span><input type="checkbox" class="cs-switch" data-cs="gps" ${s.gps ? 'checked' : ''} /></label>
          </div>
          <div class="cs-row cs-quality"><span><b>Calidad de las fotos</b><small>${q === 'original' ? 'Tal como sale de la cámara' : 'Reducidas a 2560 px, ocupan menos'}</small></span>
            <div class="cs-seg" role="group" aria-label="Calidad de las fotos">
              <button type="button" data-q="original" class="${q === 'original' ? 'on' : ''}">Original</button>
              <button type="button" data-q="optimized" class="${q === 'optimized' ? 'on' : ''}">Optimizada</button>
            </div></div>
          <button type="button" class="cs-more" data-cs="more">${ICON.settings}<span>Todos los ajustes de Fotos y cámara</span>${ICON.chevron}</button>
          <p class="cs-note">${shots.length ? 'Lo que ya hiciste se guarda al ir a los ajustes.' : 'Se cerrará la cámara.'}</p>
        </div>`;
      el.appendChild(panel);
      const closePanel = () => panel.remove();
      trackOverlay(panel, closePanel);
      panel.addEventListener('click', (e) => {
        if (e.target === panel || e.target.closest('[data-cs=close]')) return closePanel();
        const qb = e.target.closest('[data-q]');
        if (qb) {
          setPhotoQuality(qb.dataset.q);
          panel.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('on', b === qb));
          panel.querySelector('.cs-quality small').textContent = qb.dataset.q === 'original' ? 'Tal como sale de la cámara' : 'Reducidas a 2560 px, ocupan menos';
        }
        if (e.target.closest('[data-cs=more]')) {
          closePanel();
          // Se cierra la cámara conservando lo hecho (como «Listo») y se abre ⚙ › Fotos y cámara
          stopRecording().then(() => {
            finish(files());
            setTimeout(() => (location.hash = '#/config/fotos'), 60);
          });
        }
      });
      panel.addEventListener('change', (e) => {
        const k = e.target.dataset.cs;
        if (!k) return;
        setStampSettings({ [k]: e.target.checked });
        if (k === 'on') panel.querySelector('.cs-sub').classList.toggle('off', !e.target.checked);
        paintStamp();
      });
    };
    const micBtn = el.querySelector('[data-cam=mic]');
    const paintMic = () => {
      if (!micBtn) return;
      const on = audioOn && (hasAudio || mode !== 'video');
      micBtn.innerHTML = on ? ICON.mic : ICON.micOff;
      micBtn.setAttribute('aria-label', on ? 'Sonido activado' : 'Sin sonido');
      micBtn.title = micBtn.getAttribute('aria-label');
      micBtn.classList.toggle('off', !on);
    };
    micBtn?.addEventListener('click', async () => {
      if (recording()) return;
      audioOn = !audioOn;
      save('obraplan.cameraMic', audioOn);
      if (mode === 'video') await restart();
      paintMic();
      note(audioOn ? (hasAudio || mode !== 'video' ? 'El vídeo se graba con sonido' : 'No hay permiso para el micrófono') : 'El vídeo se grabará sin sonido');
    });

    // ---------- Foto ----------
    /** Zoom digital: recorta el centro de la foto según el zoom de la vista previa. */
    const cropDigital = async (blob) => {
      if (zoom.hw || zoom.value <= 1.01) return blob;
      try {
        const bmp = await createImageBitmap(blob);
        const w = Math.round(bmp.width / zoom.value), h = Math.round(bmp.height / zoom.value);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, w, h);
        bmp.close();
        const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
        c.width = c.height = 0;
        return out || blob;
      } catch {
        return blob;
      }
    };
    /** Fotograma actual de la vista previa (también es la portada de los vídeos). */
    const frameBlob = async (max = 0, quality = 0.95) => {
      if (!video.videoWidth) return null;
      const k = max ? Math.min(1, max / Math.max(video.videoWidth, video.videoHeight)) : 1;
      const c = document.createElement('canvas');
      c.width = Math.round(video.videoWidth * k);
      c.height = Math.round(video.videoHeight * k);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
      c.width = c.height = 0;
      return blob;
    };
    /** Foto a máxima resolución: ImageCapture (sensor completo) o, si no, un fotograma del vídeo. */
    const takeBlob = async () => {
      // Flash al disparar sin flash de foto en el navegador: se enciende la linterna un momento
      // (deja que la cámara ajuste la exposición) y se apaga después de la foto.
      const torchPulse = flash.mode === 'flash' && !(capture && flash.fill) && flash.torch;
      if (torchPulse && (await setTorch(true))) await new Promise((r) => setTimeout(r, 700));
      try {
        if (capture) {
          try {
            const settings = photoSize ? { imageWidth: photoSize.width, imageHeight: photoSize.height } : {};
            if (flash.fill && flash.mode !== 'torch') settings.fillLightMode = flash.mode === 'flash' ? 'flash' : 'off';
            const blob = await capture.takePhoto(settings).catch(() => capture.takePhoto());
            if (blob?.size) return blob;
          } catch {
            /* se usa el fotograma del vídeo */
          }
        }
        return await frameBlob();
      } finally {
        if (torchPulse) await setTorch(false);
        else if (flash.mode === 'torch') await setTorch(true); // algunas cámaras la apagan al hacer la foto
      }
    };
    let busy = false;
    const shutter = el.querySelector('[data-cam=shot]');
    const takePhoto = async () => {
      if (busy || !video.videoWidth) return;
      busy = true;
      shutter.classList.add('busy');
      const fx = el.querySelector('.camera-flash');
      fx.classList.remove('on');
      void fx.offsetWidth;
      fx.classList.add('on');
      navigator.vibrate?.(20);
      let blob = null;
      try {
        blob = await takeBlob();
        if (blob) blob = await cropDigital(blob);
        if (blob) blob = await maybeStamp(blob); // sello con fecha, proyecto y GPS (nº 134)
      } finally {
        busy = false;
        shutter.classList.remove('busy');
      }
      if (!blob) return;
      const file = new File([blob], `foto-${stamp()}.jpg`, { type: 'image/jpeg' });
      shots.push({ file, url: URL.createObjectURL(blob), fresh: true });
      refresh();
      createImageBitmap(blob)
        .then((bmp) => {
          lastShot = { w: bmp.width, h: bmp.height };
          bmp.close();
          refresh();
        })
        .catch(() => {});
    };

    // ---------- Vídeo ----------
    let recorder = null;
    let recStart = 0;
    let recTimer = 0;
    let wake = null;
    let stopped = null; // promesa que se resuelve cuando el vídeo grabado ya está en `shots`
    const recording = () => recorder?.state === 'recording';
    const releaseWake = () => {
      wake?.release?.().catch(() => {});
      wake = null;
    };
    const startRecording = async () => {
      if (recording() || !video.videoWidth) return;
      const mime = recordMime();
      try {
        recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: VIDEO_BPS, audioBitsPerSecond: 96_000 });
      } catch {
        return note('Este navegador no puede grabar vídeo');
      }
      const chunks = [];
      const poster = frameBlob(640, 0.82); // portada: el primer fotograma
      recorder.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
      stopped = new Promise((done) => {
        recorder.onstop = async () => {
          clearInterval(recTimer);
          releaseWake();
          el.classList.remove('recording');
          shutter.setAttribute('aria-label', 'Grabar vídeo');
          const duration = (performance.now() - recStart) / 1000;
          const type = (recorder.mimeType || mime).split(';')[0];
          const blob = new Blob(chunks, { type });
          if (blob.size) {
            const file = new File([blob], `video-${stamp()}.${type.includes('webm') ? 'webm' : 'mp4'}`, { type });
            const cover = (await poster.catch(() => null)) || blob;
            shots.push({ file, url: URL.createObjectURL(cover), video: true, videoUrl: URL.createObjectURL(blob), duration, fresh: true });
          }
          refresh();
          done();
        };
      });
      recorder.start(1000);
      recStart = performance.now();
      el.classList.add('recording');
      shutter.setAttribute('aria-label', 'Detener la grabación');
      navigator.vibrate?.(30);
      const tick = () => {
        const s = (performance.now() - recStart) / 1000;
        el.querySelector('.camera-rec b').textContent = clock(s);
        if (s >= MAX_VIDEO_S) {
          note('Límite de 10 minutos: se guarda el vídeo');
          stopRecording();
        }
      };
      tick();
      recTimer = setInterval(tick, 250);
      try {
        wake = await navigator.wakeLock?.request('screen');
      } catch {
        /* sin bloqueo de pantalla */
      }
    };
    const stopRecording = async () => {
      if (!recording()) return stopped;
      navigator.vibrate?.(30);
      recorder.stop();
      return stopped;
    };

    shutter.addEventListener('click', () => {
      if (mode === 'photo') return takePhoto();
      return recording() ? stopRecording() : startRecording();
    });
    el.querySelector('[data-cam=done]').addEventListener('click', async () => {
      await stopRecording();
      finish(files());
    });
    el.querySelector('[data-cam=close]').addEventListener('click', async () => {
      if (recording()) {
        await stopRecording(); // ✕ durante una grabación: se para y se queda en la cámara
        return note('Grabación detenida');
      }
      finish([]);
    });

    const restart = async () => {
      try {
        await start();
      } catch {
        return false;
      }
      video.srcObject = stream;
      lastShot = null;
      setZoom(zoom.hw ? Math.max(zoom.min, Math.min(1, zoom.max)) : 1);
      paintFlash();
      paintMic();
      refresh();
      return true;
    };

    // ---------- Modo FOTO / VÍDEO ----------
    const setMode = async (m) => {
      if (m === mode || recording()) return;
      mode = m;
      el.dataset.mode = m;
      el.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
      shutter.setAttribute('aria-label', m === 'video' ? 'Grabar vídeo' : 'Hacer foto');
      el.classList.add('switching');
      await restart();
      fitGrid(); // en vídeo no hay sello: la imagen vuelve a ocupar toda la pantalla
      setTimeout(() => el.classList.remove('switching'), 120);
    };
    el.querySelectorAll('.camera-modes [data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
    // Deslizar en horizontal sobre la imagen también cambia de modo (como en las cámaras de los teléfonos)
    if (canRecord) {
      let sw = null;
      video.addEventListener('pointerdown', (e) => (sw = { x: e.clientX, y: e.clientY, t: performance.now() }));
      video.addEventListener('pointerup', (e) => {
        if (!sw || fingers.size) return (sw = null);
        const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2 && performance.now() - sw.t < 600) setMode(dx < 0 ? 'video' : 'photo');
        sw = null;
      });
    }

    el.querySelector('[data-cam=flip]')?.addEventListener('click', async (e) => {
      if (recording()) return;
      e.currentTarget.classList.remove('spin');
      void e.currentTarget.offsetWidth;
      e.currentTarget.classList.add('spin');
      facing = facing === 'environment' ? 'user' : 'environment';
      // La mejor cámara conocida del otro lado (o la que elija el navegador)
      const caps = load(CAPS_KEY, {});
      const other = cams
        .filter((d) => facingOf(d, caps[d.deviceId]) === facing)
        .sort((a, b) => (caps[b.deviceId]?.w * caps[b.deviceId]?.h || 0) - (caps[a.deviceId]?.w * caps[a.deviceId]?.h || 0))[0];
      deviceId = other?.deviceId || null;
      save(CAM_KEY, deviceId);
      await restart();
    });

    // ---------- Menú: cámaras del teléfono y su resolución máxima ----------
    const menu = el.querySelector('.camera-menu');
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());
    const closeMenu = () => menu.classList.add('hidden');
    el.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('[data-cam=res]')) closeMenu();
    });
    const noteCurrent = (caps) => {
      if (!currentId || mode !== 'photo') return;
      const [w, h] = currentRes();
      if (w && h) caps[currentId] = { ...caps[currentId], facing, w, h };
    };
    const renderMenu = (caps) => {
      const list = cams.map((d) => ({ d, info: caps[d.deviceId], facing: facingOf(d, caps[d.deviceId]) }));
      list.sort((a, b) => (a.facing === 'user') - (b.facing === 'user') || (b.info?.w * b.info?.h || 0) - (a.info?.w * a.info?.h || 0));
      let back = 0;
      const nameOf = (x) => {
        if (x.facing === 'user') return 'Cámara frontal';
        if (x.facing === 'environment') return ++back === 1 ? 'Cámara trasera principal' : `Cámara trasera ${back}`;
        return x.d.label || 'Cámara';
      };
      menu.innerHTML = `<p class="camera-menu-title">Cámara y resolución máxima de foto</p>` + list.map((x) => {
        const on = x.d.deviceId === currentId;
        const res = x.info?.w ? `${mpx(x.info.w, x.info.h)} · ${x.info.w}×${x.info.h}` : 'resolución desconocida';
        return `<button type="button" role="menuitemradio" aria-checked="${on}" class="camera-menu-item ${on ? 'on' : ''}" data-dev="${esc(x.d.deviceId)}">
          <span>${esc(nameOf(x))}</span><small>${esc(res)}</small>${on ? `<b aria-hidden="true">${ICON.check}</b>` : ''}</button>`;
      }).join('') + (cams.length < 2 ? '<p class="camera-menu-note">El navegador solo muestra esta cámara del teléfono.</p>' : '')
        + (mode === 'video' ? '<p class="camera-menu-note">Los vídeos se graban en 720p a 30 fps (≈ 19 MB por minuto).</p>' : '');
      menu.querySelectorAll('[data-dev]').forEach((b) =>
        b.addEventListener('click', async () => {
          closeMenu();
          if (b.dataset.dev === currentId) return;
          const prev = deviceId;
          deviceId = b.dataset.dev;
          save(CAM_KEY, deviceId);
          if (!(await restart())) {
            deviceId = prev;
            await restart();
          }
        })
      );
    };
    el.querySelector('[data-cam=res]').addEventListener('click', async () => {
      if (recording()) return;
      if (!menu.classList.contains('hidden')) return closeMenu();
      // Los nombres de las cámaras solo se conocen tras dar permiso: se vuelven a pedir ahora
      cams = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput' && d.deviceId);
      const caps = load(CAPS_KEY, {});
      noteCurrent(caps);
      const unknown = cams.filter((d) => !caps[d.deviceId]?.w && d.deviceId !== currentId);
      menu.classList.remove('hidden');
      if (unknown.length) {
        // Hay que abrir cada cámara un momento (el teléfono no deja abrir dos a la vez)
        menu.innerHTML = '<p class="camera-menu-title">Detectando las cámaras del teléfono…</p>';
        stream?.getTracks().forEach((t) => t.stop());
        for (const d of unknown) {
          try {
            caps[d.deviceId] = await probeCamera(d.deviceId);
          } catch {
            /* cámara no disponible */
          }
        }
        await restart();
      }
      noteCurrent(caps);
      save(CAPS_KEY, caps);
      renderMenu(caps);
    });

    // Teclado (PC): Espacio / Intro dispara o graba, Esc cierra, F flash, G cuadrícula
    const onKey = (e) => {
      if (!el.isConnected) return document.removeEventListener('keydown', onKey);
      if (el.querySelector('.camera-preview') || e.target.closest?.('input, textarea')) return;
      if ((e.key === ' ' || e.key === 'Enter') && !e.target.closest?.('button')) {
        e.preventDefault();
        shutter.click();
      } else if (e.key === 'Escape') el.querySelector('[data-cam=close]').click();
      else if (e.key.toLowerCase() === 'f') flashBtn.click();
      else if (e.key.toLowerCase() === 'g') gridBtn.click();
      else if (e.key.toLowerCase() === 's') stampBtn.click();
    };
    document.addEventListener('keydown', onKey);

    paintFlash();
    paintMic();
    refresh();
  });
}
