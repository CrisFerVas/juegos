// Aspecto de la app (nº 227): claro u oscuro y las combinaciones de colores de cada uno (nº 292 y 295). Manda lo elegido en ⚙ › Apariencia; hasta que se elige,
// el tema del dispositivo y su primera combinación. Los colores están al principio de css/styles.css (:root, [data-colors] y [data-theme]) y de css/glass.css.
// index.html pone los dos atributos antes de pintar (un nombre que ya no exista se ve como la primera) para que no haya destellos.

const KEY = 'obraplan.apariencia';
const COLORS_KEY = { light: 'obraplan.colores', dark: 'obraplan.coloresOscuro' };
/**
 * Combinaciones de colores de cada tema (nº 292, 295, 296, 302 y 303); la primera, por defecto. `bar` es la de los encabezados (`--bar`) y de la barra
 * del sistema; `side`, `bg` y `dot` (menú, fondo y botones) pintan la muestra de Apariencia.
 */
export const COLORS = {
  light: {
    vivo: { label: 'Azul vivo', bar: '#0152f0', side: '#ffffff', bg: '#ffffff', dot: '#0152f0' },
    profundo: { label: 'Azul marino', bar: '#040681', side: '#040668', bg: '#ffffff', dot: '#0152f0' },
    'ciruela-claro': { label: 'Ciruela', bar: '#453a54', side: '#ffffff', bg: '#efe4f5', dot: '#f27a4b' },
    'aurora-claro': { label: 'Aurora', bar: '#3b1f63', side: '#ffffff', bg: '#f5bfd6', dot: '#ffb52e' },
    'onix-claro': { label: 'Ónix', bar: '#0a0b0c', side: '#ffffff', bg: '#f1f2f4', dot: '#111315' },
  },
  dark: {
    noche: { label: 'Azul noche', bar: '#040681', side: '#070838', bg: '#05062e', dot: '#0152f0' },
    ciruela: { label: 'Ciruela', bar: '#2d2639', side: '#211b2d', bg: '#15111f', dot: '#f27a4b' },
    aurora: { label: 'Aurora', bar: '#1a1733', side: '#15122b', bg: '#6a1f4c', dot: '#ffb52e' },
    onix: { label: 'Ónix', bar: '#050506', side: '#050506', bg: '#000000', dot: '#d5dae0' },
  },
};
/** Fondo de la pantalla de arranque de la app instalada. */
const BACKGROUND = { vivo: '#ffffff', profundo: '#ffffff', 'ciruela-claro': '#f8f5fa', 'aurora-claro': '#f8f4fc', 'onix-claro': '#f1f2f4', noche: '#05062e', ciruela: '#15111f', aurora: '#1a0d33', onix: '#000000' };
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

/** Combinación de colores elegida para un tema (el que se ve): una clave de COLORS[theme]; la primera si no hay o es una de las que se quitaron. */
export function currentColors(theme = currentTheme()) {
  let chosen = null;
  try {
    chosen = localStorage.getItem(COLORS_KEY[theme]);
  } catch {
    /* sin almacenamiento */
  }
  return Object.hasOwn(COLORS[theme], chosen) ? chosen : Object.keys(COLORS[theme])[0];
}

/** Elige el tema ('light' o 'dark') o los colores de uno de ellos y lo aplica al momento. */
export const setTheme = (theme) => choose(KEY, theme);
export const setColors = (colors) => choose(COLORS_KEY[Object.hasOwn(COLORS.dark, colors) ? 'dark' : 'light'], colors);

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
  const { bar } = COLORS[theme][colors];
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
  try {
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin almacenamiento */
  }
  saveForManifest({ theme_color: bar, background_color: BACKGROUND[colors] });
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
