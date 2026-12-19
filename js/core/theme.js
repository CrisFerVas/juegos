// Temas de la app (por dispositivo y sincronizados con la cuenta): modo Claro / Oscuro / Como el sistema
// + uno de 6 temas (nº 219: Laguna, Aurora, Señal, Terracota, Lavanda, Cobre), cada uno con versión clara y oscura
// y un degradado propio (--grad: fondo de inicio, portadas, barras de progreso y botones principales).
// Se aplican con una hoja <style id="theme-vars"> que define las variables para claro y oscuro (así «Como el
// sistema» cambia solo cuando el teléfono cambia). El CSS se guarda en localStorage (obraplan.themeVars) para que
// index.html lo ponga antes de pintar y no haya destellos.

const KEY = 'obraplan.themeConfig';
const VARS_KEY = 'obraplan.themeVars';
const MODE_KEY = 'obraplan.theme'; // también lo lee el script de index.html

export const MODES = [{ id: 'light', label: 'Claro' }, { id: 'dark', label: 'Oscuro' }, { id: 'system', label: 'Como el sistema' }];

/**
 * Temas elegidos por el usuario (nº 219, presentación «Seis temas con carácter»). Por esquema: fondo, tarjetas,
 * superficie elevada, borde, barras, texto, texto secundario, color principal, texto sobre el color principal y
 * degradado [inicio, fin]. Contraste comprobado en los 12: texto ≥ 14:1, secundario ≥ 6:1, color principal como texto
 * y texto sobre el color principal o el degradado ≥ 4,5:1 (por eso en los oscuros el texto sobre el acento es oscuro).
 */
export const THEMES = [
  {
    id: 'laguna', name: 'Laguna', desc: 'Verde azulado: aire, agua y orden',
    light: { bg: '#F1F8F7', surface: '#FFFFFF', elevated: '#E3F1EF', border: '#CDE3E0', bar: '#FFFFFF', text: '#0B2A2A', muted: '#47605F', accent: '#0F766E', onAccent: '#FFFFFF', grad: ['#0F766E', '#0E7490'] },
    dark: { bg: '#071817', surface: '#0D2221', elevated: '#142E2C', border: '#1F403D', bar: '#0D2221', text: '#E6F4F2', muted: '#93B3AF', accent: '#2DD4BF', onAccent: '#042F2B', grad: ['#2DD4BF', '#38BDF8'] },
  },
  {
    id: 'aurora', name: 'Aurora', desc: 'Azul noche con destello violeta',
    light: { bg: '#F4F5FD', surface: '#FFFFFF', elevated: '#ECEEFB', border: '#D9DDF3', bar: '#FFFFFF', text: '#12163A', muted: '#565C85', accent: '#6D28D9', onAccent: '#FFFFFF', grad: ['#7C3AED', '#2563EB'] },
    dark: { bg: '#0B1020', surface: '#121933', elevated: '#1B2445', border: '#2A3560', bar: '#121933', text: '#EEF1FF', muted: '#A3ACD6', accent: '#A78BFA', onAccent: '#140A33', grad: ['#A78BFA', '#60A5FA'] },
  },
  {
    id: 'senal', name: 'Señal', desc: 'Grafito y amarillo de seguridad',
    light: { bg: '#F7F7F4', surface: '#FFFFFF', elevated: '#EFEFEA', border: '#DEDED6', bar: '#18191B', text: '#18191B', muted: '#5C5F66', accent: '#A16207', onAccent: '#FFFFFF', grad: ['#A16207', '#C2410C'] },
    dark: { bg: '#111214', surface: '#1A1C1F', elevated: '#24272B', border: '#33373D', bar: '#1A1C1F', text: '#F5F5F2', muted: '#A8ABB0', accent: '#FACC15', onAccent: '#1A1500', grad: ['#FACC15', '#FB923C'] },
  },
  {
    id: 'terracota', name: 'Terracota', desc: 'Ladrillo, arena y luz de mañana',
    light: { bg: '#FAF6F1', surface: '#FFFDFA', elevated: '#F2EBE2', border: '#E6DBCE', bar: '#FFFDFA', text: '#2B1D14', muted: '#6B5A4E', accent: '#C2410C', onAccent: '#FFFFFF', grad: ['#C2410C', '#B45309'] },
    dark: { bg: '#15100C', surface: '#1F1813', elevated: '#2A211A', border: '#3B2F26', bar: '#1F1813', text: '#F7EEE6', muted: '#B9A797', accent: '#F0845A', onAccent: '#2A0F05', grad: ['#F0845A', '#E8A04A'] },
  },
  {
    id: 'lavanda', name: 'Lavanda', desc: 'Violeta y frambuesa, fresco',
    light: { bg: '#F6F4FF', surface: '#FFFFFF', elevated: '#EEEAFE', border: '#DDD6FE', bar: '#FFFFFF', text: '#1E1537', muted: '#5B5279', accent: '#7C3AED', onAccent: '#FFFFFF', grad: ['#7C3AED', '#DB2777'] },
    dark: { bg: '#120D1F', surface: '#1B142D', elevated: '#261C3D', border: '#372A55', bar: '#1B142D', text: '#F3EEFF', muted: '#B3A8D1', accent: '#C4A5FF', onAccent: '#1E0B3D', grad: ['#B794FF', '#F48FC4'] },
  },
  {
    id: 'cobre', name: 'Cobre', desc: 'Espresso, cobre y oro viejo',
    light: { bg: '#FAF5EF', surface: '#FFFFFF', elevated: '#F3EADF', border: '#E5D7C6', bar: '#2A1F18', text: '#2A1F18', muted: '#6E5D50', accent: '#A4501F', onAccent: '#FFFFFF', grad: ['#A4501F', '#8A5A12'] },
    dark: { bg: '#14100D', surface: '#1D1814', elevated: '#28211B', border: '#3A3028', bar: '#1D1814', text: '#F6EEE6', muted: '#B8A595', accent: '#E8834A', onAccent: '#2A1406', grad: ['#E8834A', '#E9C46A'] },
  },
];
// Al instalar la app: «Como el sistema» con Laguna (nº 219). Los temas que ya no existen (Sistema, Azul Acero,
// Naranja Obra, Verde Esmeralda y los anteriores) pasan también a Laguna.
const DEFAULT = { mode: 'system', preset: 'laguna' };

const read = (k, d) => {
  try {
    const v = localStorage.getItem(k);
    return v == null ? d : JSON.parse(v);
  } catch {
    return d;
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* sin almacenamiento */
  }
};

const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

export function getThemeConfig() {
  const cfg = read(KEY, null) || {};
  let mode = null;
  try {
    mode = localStorage.getItem(MODE_KEY);
  } catch {
    /* sin almacenamiento */
  }
  mode = MODES.some((m) => m.id === cfg.mode) ? cfg.mode : MODES.some((m) => m.id === mode) ? mode : DEFAULT.mode;
  const preset = THEMES.some((t) => t.id === cfg.preset) ? cfg.preset : DEFAULT.preset;
  return { mode, preset };
}

export function saveThemeConfig(patch) {
  const cfg = { ...getThemeConfig(), ...patch };
  write(KEY, { mode: cfg.mode, preset: cfg.preset });
  try {
    localStorage.setItem(MODE_KEY, cfg.mode);
  } catch {
    /* sin almacenamiento */
  }
  // Cambio de tema con fundido suave de toda la pantalla (como al cambiar de aspecto en macOS)
  const root = document.documentElement;
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.dataset.nav = 'theme';
    const t = document.startViewTransition(() => applyTheme(cfg));
    t.finished.catch(() => {}).finally(() => {
      if (root.dataset.nav === 'theme') delete root.dataset.nav;
    });
    t.ready.catch(() => {});
  } else applyTheme(cfg);
  return cfg;
}

// ---------- Cálculo de colores ----------
function rgb(hex) {
  const h = String(hex || '').replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) || 0);
}
/** Luminancia relativa (0 negro – 1 blanco). */
function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const mix = (a, b, pct) => `color-mix(in srgb, ${a} ${100 - pct}%, ${b} ${pct}%)`;
const alpha = (hex, a) => `rgba(${rgb(hex).join(', ')}, ${a})`;
/** Texto legible sobre un color: oscuro sobre colores claros, blanco sobre oscuros. */
const onColor = (hex) => (luminance(hex) > 0.45 ? '#15181d' : '#ffffff');

/** Variables CSS completas de un tema en un esquema (claro u oscuro). */
function schemeVars(theme, scheme) {
  const p = theme[scheme];
  const dark = scheme === 'dark';
  const [g1, g2] = p.grad;
  return {
    '--bg': p.bg,
    '--surface': p.surface,
    '--surface-2': p.elevated,
    '--border': p.border,
    '--text': p.text,
    '--muted': p.muted,
    '--accent': p.accent,
    '--accent-hover': dark ? mix(p.accent, '#fff', 14) : mix(p.accent, '#000', 12),
    '--accent-soft': mix(p.surface, p.accent, dark ? 24 : 14),
    '--on-accent': p.onAccent,
    '--bar': p.bar,
    '--bar-text': onColor(p.bar),
    '--glass': `color-mix(in srgb, ${p.surface} 74%, transparent)`,
    '--glass-bar': alpha(p.bar, 0.84),
    '--glass-border': dark ? 'rgba(255, 255, 255, .08)' : 'rgba(0, 0, 0, .08)',
    // Profundidad (nº 63): en oscuro, el fondo se oscurece hacia los bordes y las tarjetas llevan luz arriba
    '--bg-edge': dark ? mix(p.bg, '#000', 65) : p.bg,
    '--card-top': dark ? mix(p.surface, '#fff', 6) : p.surface,
    '--card-shadow': dark
      ? 'inset 0 1px 0 rgba(255, 255, 255, .07), 0 1px 2px rgba(0, 0, 0, .5), 0 12px 28px -10px rgba(0, 0, 0, .75)'
      : 'var(--shadow-3d, var(--shadow))',
    '--grad-a': g1,
    '--grad-b': g2,
    '--grad': dark ? `linear-gradient(135deg, ${g1}, ${g2})` : `linear-gradient(135deg, ${mix(g1, g2, 55)}, ${g2})`,
    'color-scheme': scheme,
  };
}

const block = (sel, vars) => `${sel}{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';')}}`;

/**
 * Hoja de estilos del tema. Selectores con `html` delante para ganar a los de styles.css
 * (que también definen claro/oscuro) aunque esta hoja vaya antes.
 */
function themeCSS(cfg = getThemeConfig()) {
  const t = themeById(cfg.preset);
  const light = schemeVars(t, 'light');
  const dark = schemeVars(t, 'dark');
  return [
    block('html:root', light),
    `@media (prefers-color-scheme: dark){${block('html:root:not([data-theme="light"])', dark)}}`,
    block('html:root[data-theme="dark"]', dark),
  ].join('\n');
}

/** Esquema que se ve ahora (con «Como el sistema», el del teléfono). */
export const effectiveScheme = (mode) =>
  mode === 'light' || mode === 'dark' ? mode : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

let systemListener = null;

/** Aplica el modo y el tema a la página. */
export function applyTheme(cfg = getThemeConfig()) {
  const root = document.documentElement;
  if (cfg.mode === 'system') delete root.dataset.theme;
  else root.dataset.theme = cfg.mode;
  // Variables en línea de versiones anteriores (temas por color): se quitan
  for (const k of [...root.style]) if (k.startsWith('--')) root.style.removeProperty(k);
  let el = document.getElementById('theme-vars');
  if (!el) {
    el = document.createElement('style');
    el.id = 'theme-vars';
    document.head.append(el);
  }
  const css = themeCSS(cfg);
  el.textContent = css;
  const t = themeById(cfg.preset);
  const bars = { light: t.light.bar, dark: t.dark.bar };
  write(VARS_KEY, { css, theme: cfg.mode === 'system' ? null : cfg.mode, bars });
  const paintBars = () => {
    const bar = bars[effectiveScheme(cfg.mode)];
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
    saveForManifest(bar);
  };
  paintBars();
  // «Como el sistema»: si el teléfono cambia de claro a oscuro, la barra de estado también
  const mq = matchMedia('(prefers-color-scheme: dark)');
  if (systemListener) mq.removeEventListener?.('change', systemListener);
  systemListener = cfg.mode === 'system' ? paintBars : null;
  if (systemListener) mq.addEventListener?.('change', systemListener);
}

/**
 * En Android, la barra de navegación inferior de la app instalada toma el color del manifiesto (theme_color),
 * no de la página. El service worker sirve el manifiesto con los colores guardados aquí (Cache API, que sí
 * puede leer) y Chrome aplica el cambio cuando actualiza la app instalada.
 */
function saveForManifest(bar) {
  if (!('caches' in window)) return;
  requestAnimationFrame(() => {
    const toHex = (c) => {
      const m = String(c).match(/\d+(\.\d+)?/g);
      return m && m.length >= 3 ? '#' + m.slice(0, 3).map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('') : null;
    };
    const bg = toHex(getComputedStyle(document.body || document.documentElement).backgroundColor) || '#1c1d20';
    const body = JSON.stringify({ theme_color: bar, background_color: bg });
    caches.open('obraplan-theme').then((c) => c.put(new Request('theme.json'), new Response(body, { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
  });
}
