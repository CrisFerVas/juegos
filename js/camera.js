// Cámara integrada en la app: vista previa en directo, disparo, cambio de cámara y varias fotos seguidas.
// Usa getUserMedia (requiere https). Si el navegador o el entorno la bloquean, devuelve null
// para que se ofrezca la cámara del sistema o la galería.

import { esc, trackOverlay } from './ui.js';

export const cameraSupported = () => !!(navigator.mediaDevices?.getUserMedia && window.isSecureContext);

// Cámara elegida y resolución máxima de cada cámara del teléfono (se detecta una vez y se recuerda)
const CAM_KEY = 'obraplan.cameraId';
const FLASH_KEY = 'obraplan.flashMode';

// Flash: apagado, al disparar o siempre encendido (linterna)
const bolt = '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z"/>';
const flashIcon = (d) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const FLASH_MODES = [
  { id: 'off', label: 'Flash apagado', icon: flashIcon(`${bolt}<path d="M3 3l18 18"/>`) },
  { id: 'flash', label: 'Flash al hacer la foto', icon: flashIcon(bolt.replace('<path', '<path fill="currentColor"')) },
  { id: 'torch', label: 'Flash siempre encendido (linterna)', icon: flashIcon('<path d="M8 2h8v4l-2 4v11a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V10L8 6z"/><path d="M8 6h8M12 14v2"/><path d="M3.5 4.5L5 6M20.5 4.5L19 6M2 10h2M20 10h2" stroke-width="1.6"/>') },
];
const CAPS_KEY = 'obraplan.cameraCaps';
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
 * Abre la cámara a pantalla completa.
 * Devuelve un array de File (vacío si se cancela) o null si no se pudo acceder a la cámara.
 */
const TRASH_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';

export async function openCamera() {
  if (!cameraSupported()) return null;
  let facing = 'environment';
  let deviceId = load(CAM_KEY, null); // cámara elegida en el menú de resolución
  let stream;
  let capture = null; // ImageCapture: foto a la resolución máxima del sensor (Chrome en Android)
  let photoSize = null; // { width, height } máximos para takePhoto
  let currentId = null; // cámara que se está usando
  // Zoom: el de la propia cámara (Chrome en Android) o, si no lo ofrece, zoom digital (recorte)
  const zoom = { hw: false, min: 1, max: 8, value: 1 };
  // Flash: qué ofrece la cámara actual (la frontal normalmente no tiene)
  const flash = { mode: load(FLASH_KEY, 'off'), torch: false, fill: false };
  const start = async () => {
    stream?.getTracks().forEach((t) => t.stop());
    // Vídeo 4:3 (formato del sensor) a la mayor resolución que dé la cámara: se usa si no hay ImageCapture
    const size = { width: { ideal: 4096 }, height: { ideal: 3072 } };
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId }, ...size } : { facingMode: { ideal: facing }, ...size },
        audio: false,
      });
    } catch (err) {
      if (!deviceId) throw err;
      deviceId = null; // la cámara guardada ya no existe: se usa la trasera por defecto
      save(CAM_KEY, null);
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, ...size }, audio: false });
    }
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
    if ('ImageCapture' in window) {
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
  const shots = [];

  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'camera';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Cámara');
    el.innerHTML = `
      <video class="camera-video" autoplay playsinline muted></video>
      <div class="camera-flash"></div>
      <div class="camera-top">
        <button type="button" class="camera-btn" data-cam="close" aria-label="Cerrar la cámara">✕</button>
        <button type="button" class="camera-count" data-cam="res" aria-live="polite" aria-haspopup="true" title="Elegir cámara y resolución"></button>
        ${cams.length > 1 ? `<button type="button" class="camera-btn" data-cam="flip" aria-label="Cambiar de cámara">⟲</button>` : '<span></span>'}
      </div>
      <div class="camera-flashbar" role="radiogroup" aria-label="Flash">
        ${FLASH_MODES.map((m) => `<button type="button" class="camera-flash-btn" role="radio" data-flash="${m.id}" aria-label="${m.label}" title="${m.label}">${m.icon}</button>`).join('')}
      </div>
      <div class="camera-menu hidden" role="menu" aria-label="Cámaras y resolución"></div>
      <button type="button" class="camera-zoom" data-cam="zoom" aria-label="Zoom de la cámara">1×</button>
      <div class="camera-strip" aria-label="Fotos hechas"></div>
      <div class="camera-bottom">
        <button type="button" class="camera-last" data-cam="last" aria-label="Ver las fotos hechas" hidden></button>
        <button type="button" class="camera-shutter" data-cam="shot" aria-label="Hacer foto"><span></span></button>
        <button type="button" class="camera-done" data-cam="done" disabled>Listo</button>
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
    // Atrás del móvil: cierra la cámara conservando las fotos ya hechas
    trackOverlay(el, () => finish(shots.map((s) => s.file)));
    const video = el.querySelector('video');
    video.srcObject = stream;
    video.addEventListener('loadedmetadata', () => refresh());

    const finish = (files) => {
      setTorch(false);
      stream?.getTracks().forEach((t) => t.stop());
      if (viewport && viewportBefore != null) viewport.setAttribute('content', viewportBefore);
      el.remove();
      resolve(files);
    };
    /** Resolución con la que se harán las fotos, p. ej. «12 Mpx». */
    let lastShot = null; // tamaño real de la última foto (el dato más fiable)
    /** Resolución de la cámara actual: la mayor entre la de foto, la máxima de vídeo y la de la última foto. */
    const currentRes = () => {
      const vc = stream?.getVideoTracks()[0]?.getCapabilities?.() || {};
      const opts = [[photoSize?.width, photoSize?.height], [vc.width?.max, vc.height?.max], [video.videoWidth, video.videoHeight], [lastShot?.w, lastShot?.h]];
      return opts.filter(([a, b]) => a && b).sort((a, b) => b[0] * b[1] - a[0] * a[1])[0] || [0, 0];
    };
    const resolution = () => {
      const [rw, rh] = currentRes();
      const area = rw * rh;
      if (!area) return '';
      const mp = area / 1e6;
      return `${mp >= 10 ? Math.round(mp) : mp.toLocaleString('es', { maximumFractionDigits: 1 })} Mpx`;
    };
    const refresh = () => {
      const n = shots.length;
      el.querySelector('.camera-count').textContent = [n ? `${n} foto${n > 1 ? 's' : ''}` : '', resolution()].filter(Boolean).join(' · ') + ' ▾';
      const done = el.querySelector('[data-cam=done]');
      done.disabled = !n;
      done.textContent = n ? `Listo (${n})` : 'Listo';
      // Tira de miniaturas (todas las fotos, la última a la derecha) y última foto junto al disparador
      const strip = el.querySelector('.camera-strip');
      strip.innerHTML = shots
        .map((s, i) => `<button type="button" class="camera-thumb${i === n - 1 && s.fresh ? ' fresh' : ''}" data-shot="${i}" aria-label="Ver la foto ${i + 1}"><img src="${esc(s.url)}" alt="" /></button>`)
        .join('');
      strip.classList.toggle('on', n > 0);
      strip.scrollLeft = strip.scrollWidth;
      shots.forEach((s) => (s.fresh = false));
      const last = el.querySelector('[data-cam=last]');
      last.hidden = !n;
      last.innerHTML = n ? `<img src="${esc(shots[n - 1].url)}" alt="" /><span>${n}</span>` : '';
    };

    // ---------- Vista previa de las fotos hechas (pasar, borrar, volver a la cámara) ----------
    const openPreview = (start) => {
      if (!shots.length) return;
      let i = Math.min(start, shots.length - 1);
      const pv = document.createElement('div');
      pv.className = 'camera-preview';
      pv.setAttribute('role', 'dialog');
      pv.setAttribute('aria-label', 'Fotos hechas');
      const paint = () => {
        pv.innerHTML = `
          <div class="camera-preview-top">
            <button type="button" class="camera-btn" data-pv="back" aria-label="Volver a la cámara">✕</button>
            <span>${i + 1} / ${shots.length}</span>
            <button type="button" class="camera-btn camera-del" data-pv="del" aria-label="Eliminar esta foto">${TRASH_ICON}</button>
          </div>
          <div class="camera-preview-img">
            ${shots.length > 1 ? '<button type="button" class="camera-nav prev" data-pv="prev" aria-label="Foto anterior">‹</button>' : ''}
            <img src="${esc(shots[i].url)}" alt="Foto ${i + 1}" />
            ${shots.length > 1 ? '<button type="button" class="camera-nav next" data-pv="next" aria-label="Foto siguiente">›</button>' : ''}
          </div>
          <div class="camera-strip on">${shots.map((s, k) => `<button type="button" class="camera-thumb${k === i ? ' sel' : ''}" data-pvshot="${k}" aria-label="Foto ${k + 1}"><img src="${esc(s.url)}" alt="" /></button>`).join('')}</div>
          <div class="camera-preview-bottom">
            <button type="button" class="camera-pill" data-pv="back">Seguir haciendo fotos</button>
            <button type="button" class="camera-done" data-pv="done">Listo (${shots.length})</button>
          </div>`;
        pv.querySelector('.camera-thumb.sel')?.scrollIntoView({ inline: 'center', block: 'nearest' });
      };
      const close = () => pv.remove();
      pv.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pv], [data-pvshot]');
        if (!b) return;
        if (b.dataset.pvshot != null) i = Number(b.dataset.pvshot);
        else if (b.dataset.pv === 'back') return close();
        else if (b.dataset.pv === 'done') return close(), finish(shots.map((s) => s.file));
        else if (b.dataset.pv === 'prev') i = (i - 1 + shots.length) % shots.length;
        else if (b.dataset.pv === 'next') i = (i + 1) % shots.length;
        else if (b.dataset.pv === 'del') {
          const [gone] = shots.splice(i, 1);
          URL.revokeObjectURL(gone.url);
          refresh();
          if (!shots.length) return close();
          i = Math.min(i, shots.length - 1);
        }
        paint();
      });
      // Deslizar para pasar de foto
      let sx = null;
      pv.addEventListener('pointerdown', (e) => (sx = e.target.closest('.camera-preview-img') ? e.clientX : null));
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
    el.querySelector('.camera-strip').addEventListener('click', (e) => {
      const b = e.target.closest('[data-shot]');
      if (b) openPreview(Number(b.dataset.shot));
    });
    el.querySelector('[data-cam=last]').addEventListener('click', () => openPreview(shots.length - 1));

    // ---------- Zoom (pellizco o botón 1× / 2× / 5×) ----------
    const zoomBtn = el.querySelector('[data-cam=zoom]');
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
    const factor = () => zoom.value / (zoom.min || 1);
    const setZoom = (v) => {
      zoom.value = Math.min(zoom.max, Math.max(zoom.min, v));
      if (zoom.hw) {
        wanted = zoom.value;
        pushHwZoom();
        video.style.transform = '';
      } else video.style.transform = zoom.value > 1 ? `scale(${zoom.value})` : '';
      const f = factor();
      zoomBtn.textContent = `${f < 10 && Math.abs(f - Math.round(f)) > 0.05 ? f.toLocaleString('es', { maximumFractionDigits: 1 }) : Math.round(f)}×`;
      zoomBtn.classList.toggle('on', f > 1.05);
    };
    setZoom(zoom.value);

    // ---------- Flash ----------
    const flashBtns = el.querySelectorAll('[data-flash]');
    const toast = (msg) => {
      let t = el.querySelector('.camera-note');
      if (!t) {
        t = document.createElement('div');
        t.className = 'camera-note';
        el.append(t);
      }
      t.textContent = msg;
      t.classList.add('on');
      clearTimeout(t._h);
      t._h = setTimeout(() => t.classList.remove('on'), 2600);
    };
    const hasFlash = () => flash.torch || flash.fill;
    const syncFlash = () => {
      flashBtns.forEach((b) => {
        const on = b.dataset.flash === flash.mode;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
        b.classList.toggle('na', b.dataset.flash !== 'off' && !hasFlash());
      });
    };
    flashBtns.forEach((b) =>
      b.addEventListener('click', async () => {
        const mode = b.dataset.flash;
        if (mode !== 'off' && !hasFlash()) {
          toast(facing === 'user' ? 'La cámara frontal no tiene flash' : 'Esta cámara no permite usar el flash desde el navegador');
          return;
        }
        if (mode === 'torch' && !flash.torch) {
          toast('Esta cámara no permite dejar el flash encendido');
          return;
        }
        flash.mode = mode;
        save(FLASH_KEY, mode);
        await setTorch(mode === 'torch');
        syncFlash();
        toast(FLASH_MODES.find((m) => m.id === mode).label);
      })
    );
    syncFlash();
    zoomBtn.addEventListener('click', () => {
      const f = factor(), m = zoom.min || 1;
      const presets = [1, 2, 5].filter((p) => p * m <= zoom.max + 1e-6);
      const next = presets.find((p) => p > f + 0.05) ?? 1;
      setZoom(next * m);
    });
    // Pellizco con dos dedos sobre la imagen
    const fingers = new Map();
    let pinch = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zoom.value };
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch || fingers.size < 2) return;
      const [a, b] = [...fingers.values()];
      setZoom(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
    });
    const lift = (e) => {
      fingers.delete(e.pointerId);
      if (fingers.size < 2) pinch = null;
    };
    el.addEventListener('pointerup', lift);
    el.addEventListener('pointercancel', lift);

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

    let busy = false;
    const shutter = el.querySelector('[data-cam=shot]');
    /** Foto a máxima resolución: ImageCapture (sensor completo) o, si no, un fotograma del vídeo. */
    const takeBlob = async () => {
      // Flash al disparar sin flash de foto en el navegador: se enciende la linterna un momento
      // (deja que la cámara ajuste la exposición) y se apaga después de la foto.
      const torchPulse = flash.mode === 'flash' && !(capture && flash.fill) && flash.torch;
      if (torchPulse && (await setTorch(true))) await new Promise((r) => setTimeout(r, 700));
      try {
        return await takeRaw();
      } finally {
        if (torchPulse) await setTorch(false);
        else if (flash.mode === 'torch') await setTorch(true); // algunas cámaras la apagan al hacer la foto
      }
    };
    const takeRaw = async () => {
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
      if (!video.videoWidth) return null;
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
      c.width = c.height = 0;
      return blob;
    };

    shutter.onclick = async () => {
      if (busy || !video.videoWidth) return;
      busy = true;
      shutter.classList.add('busy');
      const flash = el.querySelector('.camera-flash');
      flash.classList.remove('on');
      void flash.offsetWidth;
      flash.classList.add('on');
      navigator.vibrate?.(20);
      let blob = null;
      try {
        blob = await takeBlob();
        if (blob) blob = await cropDigital(blob);
      } finally {
        busy = false;
        shutter.classList.remove('busy');
      }
      if (!blob) return;
      const file = new File([blob], `foto-${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`, { type: 'image/jpeg' });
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
    el.querySelector('[data-cam=done]').onclick = () => finish(shots.map((s) => s.file));
    el.querySelector('[data-cam=close]').onclick = () => finish([]);
    const restart = async () => {
      try {
        await start();
      } catch {
        return false;
      }
      video.srcObject = stream;
      lastShot = null;
      setZoom(zoom.value);
      syncFlash();
      refresh();
      return true;
    };
    el.querySelector('[data-cam=flip]')?.addEventListener('click', async () => {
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
    /** Resolución de la cámara actual: la de foto (ImageCapture) o la máxima de vídeo. */
    const noteCurrent = (caps) => {
      if (!currentId) return;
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
      menu.innerHTML = `<p class="camera-menu-title">Cámara y resolución máxima</p>` + list.map((x) => {
        const on = x.d.deviceId === currentId;
        const res = x.info?.w ? `${mpx(x.info.w, x.info.h)} · ${x.info.w}×${x.info.h}` : 'resolución desconocida';
        return `<button type="button" role="menuitemradio" aria-checked="${on}" class="camera-menu-item ${on ? 'on' : ''}" data-dev="${esc(x.d.deviceId)}">
          <span>${esc(nameOf(x))}</span><small>${esc(res)}</small>${on ? '<b aria-hidden="true">✓</b>' : ''}</button>`;
      }).join('') + (cams.length < 2 ? '<p class="camera-menu-note">El navegador solo muestra esta cámara del teléfono.</p>' : '');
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
    refresh();
  });
}
