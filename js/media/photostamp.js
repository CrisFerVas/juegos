// Sello en las fotos de la cámara (nº 134, simplificado en el nº 136 a petición del usuario): la fecha y la hora se imprimen
// solas abajo a la izquierda de cada foto hecha con la cámara de la app, como prueba ante el cliente o en un reclamo. No hay
// vista previa en la cámara. Las fotos de la galería no se sellan (su fecha no sería la de la foto) ni los vídeos.
// Se activa o desactiva con el botón del sello de la cámara o en ⚙ › Fotos y cámara (por defecto, activado).

const KEY = 'obraplan.photoStamp';
const DEFAULTS = { on: true };

export function stampSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    return { on: typeof saved.on === 'boolean' ? saved.on : DEFAULTS.on };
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

const pad = (n) => String(n).padStart(2, '0');
/** Texto del sello: «30/11/2026 18:15». */
export const stampText = (d = new Date()) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Imprime la fecha y la hora abajo a la izquierda de una foto (JPEG, misma resolución). Si no se puede, devuelve la original. */
async function stampPhoto(blob, at = new Date()) {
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
  const text = stampText(at);
  const size = Math.max(14, Math.round(Math.min(w, h) * 0.034));
  const margin = Math.round(size * 0.9);
  g.font = `700 ${size}px system-ui, -apple-system, Roboto, sans-serif`;
  g.textBaseline = 'alphabetic';
  // Fondo oscuro suave detrás del texto, para que se lea sobre cualquier foto
  const tw = g.measureText(text).width;
  const px = Math.round(size * 0.45), py = Math.round(size * 0.3);
  const bx = margin - px, by = h - margin - size - py, bw = tw + px * 2, bh = size + py * 2 + Math.round(size * 0.2);
  g.fillStyle = 'rgba(0,0,0,.42)';
  g.beginPath();
  g.roundRect ? g.roundRect(bx, by, bw, bh, Math.round(size * 0.3)) : g.rect(bx, by, bw, bh);
  g.fill();
  g.shadowColor = 'rgba(0,0,0,.55)';
  g.shadowBlur = Math.round(size * 0.15);
  g.fillStyle = '#ffffff';
  g.fillText(text, margin, h - margin);
  const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  c.width = c.height = 0; // suelta ya la memoria del lienzo (nº 177)
  return out || blob;
}

/** Sella una foto recién hecha con la cámara, si el sello está activado. */
export const maybeStamp = (blob) => (stampSettings().on ? stampPhoto(blob, new Date()) : blob);
