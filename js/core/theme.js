// Aspecto de la app (nº 227-228): claro u oscuro y, a prueba, siete combinaciones de colores (nº 285). Manda lo elegido en
// ⚙ › Apariencia; hasta que se elige, el dispositivo. Los colores están en css/styles.css (:root, [data-theme] y «azul») y css/themes.css (las demás);
// index.html pone los dos atributos antes de pintar (las mismas reglas que aquí; un nombre que no exista se ve como «marino») para que no haya destellos.

const KEY = 'obraplan.apariencia';
const COLORS_KEY = 'obraplan.colores';
/** Combinaciones de colores: `bar` es la de los encabezados (`--bar`) y de la barra del sistema; `fab`, la del botón «+». */
export const COLORS = {
  marino: { label: 'Marino', bar: '#012357', fab: '#eec14f' },
  azul: { label: 'Azul', bar: '#023e96', fab: '#d9480f' },
  grafito: { label: 'Grafito', bar: '#24282d', fab: '#ee8a3c' },
  bosque: { label: 'Bosque', bar: '#15382e', fab: '#dcb457' },
  petroleo: { label: 'Petróleo', bar: '#0e3a45', fab: '#e39257' },
  acero: { label: 'Acero', bar: '#33475b', fab: '#a9d6ee' },
  cobre: { label: 'Cobre', bar: '#3b2a25', fab: '#e2a35c' },
};
/** Fondo de cada tema. */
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

/** Combinación de colores: una clave de COLORS ('marino' por defecto). */
export function currentColors() {
  try {
    const chosen = localStorage.getItem(COLORS_KEY);
    return Object.hasOwn(COLORS, chosen) ? chosen : 'marino';
  } catch {
    return 'marino';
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
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', COLORS[colors].bar);
  try {
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin almacenamiento */
  }
  saveForManifest({ theme_color: COLORS[colors].bar, background_color: BACKGROUND[theme] });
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
