// Aspecto de la app (nº 227): «Marino y plata» en claro y en oscuro. Manda lo elegido en ⚙ › Apariencia; hasta que se elige,
// el dispositivo. Los colores están en css/styles.css (:root y [data-theme="dark"]); `data-theme` lo pone index.html antes de
// pintar (la misma regla que `currentTheme`) para que no haya destellos.

const KEY = 'obraplan.apariencia';
/** Colores del manifiesto: la barra del sistema es siempre el azul de los encabezados. */
const BACKGROUND = { light: '#ffffff', dark: '#0c0c10' };
const BAR = '#171a4a';
/** Claves de los temas de versiones anteriores (modo, tema elegido y su hoja de variables). */
const OLD_KEYS = ['obraplan.theme', 'obraplan.themeConfig', 'obraplan.themeVars'];

const device = matchMedia('(prefers-color-scheme: dark)');
let listening = false;

/** Tema que se ve: 'light' o 'dark'. */
export function currentTheme() {
  let chosen = null;
  try {
    chosen = localStorage.getItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
  return chosen === 'light' || chosen === 'dark' ? chosen : device.matches ? 'dark' : 'light';
}

/** Elige el tema ('light' o 'dark') y lo aplica al momento. */
export function setTheme(theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* sin almacenamiento */
  }
  applyTheme();
}

export function applyTheme() {
  const theme = currentTheme();
  document.documentElement.dataset.theme = theme;
  try {
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin almacenamiento */
  }
  saveForManifest(theme);
  if (!listening) device.addEventListener?.('change', applyTheme);
  listening = true;
}

/**
 * En Android, la barra de navegación inferior de la app instalada toma el color del manifiesto (theme_color),
 * no de la página. El service worker sirve el manifiesto con los colores guardados aquí (Cache API, que sí
 * puede leer) y Chrome aplica el cambio cuando actualiza la app instalada.
 */
function saveForManifest(theme) {
  if (!('caches' in window)) return;
  const body = JSON.stringify({ theme_color: BAR, background_color: BACKGROUND[theme] });
  caches.open('obraplan-theme').then((c) => c.put(new Request('theme.json'), new Response(body, { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
}
