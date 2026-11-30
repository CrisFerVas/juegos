// Sello en las fotos de la cámara (nº 134): fecha y hora, proyecto, autor y, si se permite, la ubicación GPS, impresos en
// una franja abajo de la foto, como prueba ante el cliente o en un reclamo. Solo en las fotos hechas con la cámara de la
// app (las de la galería no se sellan: su fecha no sería la de la foto). Ajuste por persona: ⚙ › Fotos y cámara.
import { userName } from './ui.js';

const KEY = 'obraplan.photoStamp';
const DEFAULTS = { on: false, gps: true, project: true, author: true };

export function stampSettings() {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY)) || {}) };
  } catch {
    return { ...DEFAULTS };
  }
}
export function setStampSettings(patch) {
  const next = { ...stampSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* sin almacenamiento */
  }
  return next;
}

// Proyecto abierto (lo pone app.js al entrar en un proyecto): la cámara no sabe en qué proyecto se usa
let projectName = '';
export const setStampProject = (name) => (projectName = name || '');

// ---------- Ubicación ----------
let lastPos = null;
let pending = null;
/** Pide la ubicación en segundo plano (al abrir la cámara), para tenerla lista al hacer la foto. */
export function warmPosition() {
  const s = stampSettings();
  if (!s.on || !s.gps || !navigator.geolocation || pending) return;
  pending = new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve((lastPos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() })),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }).finally(() => (pending = null));
}
/** Última ubicación conocida (de los últimos 5 minutos), esperando como mucho `wait` ms si se está pidiendo. */
async function position(wait = 1500) {
  if (pending) await Promise.race([pending, new Promise((r) => setTimeout(r, wait))]);
  return lastPos && Date.now() - lastPos.at < 300000 ? lastPos : null;
}

const pad = (n) => String(n).padStart(2, '0');
const when = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const deg = (v, pos, neg) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? pos : neg}`;

/** Líneas del sello (la primera, la fecha, va más grande). */
export function stampLines({ at = new Date(), project = '', author = '', pos = null } = {}) {
  const lines = [when(at)];
  const who = [project, author].filter(Boolean).join(' · ');
  if (who) lines.push(who);
  if (pos) lines.push(`${deg(pos.lat, 'N', 'S')}, ${deg(pos.lon, 'E', 'O')}${pos.acc ? ` (±${Math.round(pos.acc)} m)` : ''}`);
  return lines;
}

/** Dibuja el sello en una foto (JPEG). Devuelve la foto nueva o la original si no se pudo. */
export async function stampPhoto(blob, info = {}) {
  let bmp;
  try {
    bmp = await createImageBitmap(blob);
  } catch {
    return blob;
  }
  const { width: w, height: h } = bmp;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.drawImage(bmp, 0, 0);
  bmp.close?.();
  const lines = stampLines(info);
  const base = Math.max(14, Math.round(Math.min(w, h) * 0.032));
  const sizes = lines.map((_, i) => (i === 0 ? base : Math.round(base * 0.78)));
  const gap = Math.round(base * 0.35);
  const padX = Math.round(base * 0.8);
  const padY = Math.round(base * 0.6);
  const band = sizes.reduce((a, s) => a + s, 0) + gap * (lines.length - 1) + padY * 2;
  // Franja oscura con degradado hacia arriba, para que se lea sobre cualquier foto
  const grad = g.createLinearGradient(0, h - band * 1.5, 0, h);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.33, 'rgba(0,0,0,.55)');
  grad.addColorStop(1, 'rgba(0,0,0,.72)');
  g.fillStyle = grad;
  g.fillRect(0, h - band * 1.5, w, band * 1.5);
  g.textBaseline = 'top';
  g.shadowColor = 'rgba(0,0,0,.6)';
  g.shadowBlur = Math.round(base * 0.2);
  let y = h - band + padY;
  lines.forEach((t, i) => {
    g.font = `${i === 0 ? 700 : 500} ${sizes[i]}px system-ui, -apple-system, Roboto, sans-serif`;
    g.fillStyle = i === 0 ? '#ffffff' : 'rgba(255,255,255,.92)';
    g.fillText(t, padX, y, w - padX * 2);
    y += sizes[i] + gap;
  });
  const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  return out || blob;
}

/** Lo que llevaría el sello ahora mismo (para la vista previa en directo de la cámara). */
export function liveStampInfo() {
  const s = stampSettings();
  return {
    at: new Date(),
    project: s.project ? projectName : '',
    author: s.author && userName() !== 'Yo' ? userName() : '',
    pos: s.gps && lastPos && Date.now() - lastPos.at < 300000 ? lastPos : null,
    gpsWaiting: s.gps && !lastPos && !!pending,
  };
}

/** Sella una foto recién hecha con la cámara, si el sello está activado. */
export async function maybeStamp(blob) {
  const s = stampSettings();
  if (!s.on) return blob;
  return stampPhoto(blob, {
    at: new Date(),
    project: s.project ? projectName : '',
    author: s.author && userName() !== 'Yo' ? userName() : '',
    pos: s.gps ? await position() : null,
  });
}
