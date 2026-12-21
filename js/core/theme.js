// Aspecto de la app (nº 227-228): claro u oscuro y, a prueba, dos combinaciones de colores del icono. Manda lo elegido en
// ⚙ › Apariencia; hasta que se elige, el dispositivo. Los colores están en css/styles.css (:root, [data-theme] y [data-colors]);
// index.html pone los dos atributos antes de pintar (las mismas reglas que aquí) para que no haya destellos.

const KEY = 'obraplan.apariencia';
const COLORS_KEY = 'obraplan.colores';
/** Barra del sistema (el azul de los encabezados, `--bar`) y fondo de cada tema. */
const BAR = { marino: '#012357', azul: '#023e96' };
const BACKGROUND = { light: '#ffffff', dark: '#080d17' };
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

/** Combinación de colores: 'marino' (por defecto) o 'azul'. */
export function currentColors() {
  try {
    return localStorage.getItem(COLORS_KEY) === 'azul' ? 'azul' : 'marino';
  } catch {
    return 'marino';
  }
}

/** Elige el tema ('light' o 'dark') o los colores ('marino' o 'azul') y lo aplica al momento. */
export const setTheme = (theme) => choose(KEY, theme);
export const setColors = (colors) => choose(COLORS_KEY, colors);

function choose(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sin almacenamiento */
  }
  applyTheme();
}

export function applyTheme() {
  const theme = currentTheme();
  const colors = currentColors();
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.colors = colors;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', BAR[colors]);
  try {
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin almacenamiento */
  }
  saveForManifest({ theme_color: BAR[colors], background_color: BACKGROUND[theme] });
  if (!listening) device.addEventListener?.('change', applyTheme);
  listening = true;
}

/**
 * En Android, la barra de navegación inferior de la app instalada toma el color del manifiesto (theme_color),
 * no de la página. El service worker sirve el manifiesto con los colores guardados aquí (Cache API, que sí
 * puede leer) y Chrome aplica el cambio cuando actualiza la app instalada.
 */
function saveForManifest(bars) {
  if (!('caches' in window)) return;
  const body = JSON.stringify(bars);
  caches.open('obraplan-theme').then((c) => c.put(new Request('theme.json'), new Response(body, { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
}
