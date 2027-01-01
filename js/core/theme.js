// Aspecto de la app (nº 227): claro u oscuro y dos combinaciones de colores (nº 292). Manda lo elegido en ⚙ › Apariencia; hasta que se elige,
// el tema del dispositivo y el azul vivo. Los colores están al principio de css/styles.css (:root, [data-colors] y [data-theme]) y de css/glass.css.
// index.html pone los dos atributos antes de pintar (un nombre que ya no exista se ve como «vivo») para que no haya destellos.

const KEY = 'obraplan.apariencia';
const COLORS_KEY = 'obraplan.colores';
/** Combinaciones de colores (nº 292): `bar` es la de los encabezados (`--bar`) y de la barra del sistema; `side`, la del menú. La primera, por defecto. */
export const COLORS = {
  vivo: { label: 'Azul vivo', bar: '#0152f0', side: '#ffffff' },
  profundo: { label: 'Azul marino', bar: '#040681', side: '#040668' },
};
const DARK_BAR = '#040681'; // en oscuro, la misma en las dos
/** Fondo de cada tema. */
const BACKGROUND = { light: '#ffffff', dark: '#05062e' };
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

/** Combinación de colores: una clave de COLORS ('vivo' por defecto, también si guardaba una de las que se quitaron). */
export function currentColors() {
  try {
    const chosen = localStorage.getItem(COLORS_KEY);
    return Object.hasOwn(COLORS, chosen) ? chosen : 'vivo';
  } catch {
    return 'vivo';
  }
}

/** Elige el tema ('light' o 'dark') o los colores (una clave de COLORS) y lo aplica al momento. */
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
  const bar = theme === 'dark' ? DARK_BAR : COLORS[colors].bar;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
  try {
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin almacenamiento */
  }
  saveForManifest({ theme_color: bar, background_color: BACKGROUND[theme] });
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
