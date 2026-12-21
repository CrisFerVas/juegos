// Aspecto de la app (nº 225): un solo tema (Grafito) en claro y en oscuro, siempre según el dispositivo. Los colores están
// en :root de css/styles.css (@media prefers-color-scheme), así que no hay nada que aplicar antes de pintar. Aquí solo se
// limpian los restos de los temas anteriores y se guarda el color de las barras del sistema para el manifiesto.

const BARS = { light: { theme_color: '#ffffff', background_color: '#f4f4f4' }, dark: { theme_color: '#1f1f1f', background_color: '#161616' } };
/** Claves de los temas de versiones anteriores (modo, tema elegido y su hoja de variables). */
const OLD_KEYS = ['obraplan.theme', 'obraplan.themeConfig', 'obraplan.themeVars'];

let listening = false;

export function applyTheme() {
  delete document.documentElement.dataset.theme;
  document.getElementById('theme-vars')?.remove();
  try {
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin almacenamiento */
  }
  const dark = matchMedia('(prefers-color-scheme: dark)');
  saveForManifest(dark.matches);
  if (!listening) dark.addEventListener?.('change', (e) => saveForManifest(e.matches));
  listening = true;
}

/**
 * En Android, la barra de navegación inferior de la app instalada toma el color del manifiesto (theme_color),
 * no de la página. El service worker sirve el manifiesto con los colores guardados aquí (Cache API, que sí
 * puede leer) y Chrome aplica el cambio cuando actualiza la app instalada.
 */
function saveForManifest(dark) {
  if (!('caches' in window)) return;
  const body = JSON.stringify(BARS[dark ? 'dark' : 'light']);
  caches.open('obraplan-theme').then((c) => c.put(new Request('theme.json'), new Response(body, { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
}
