// Temas de la app (por dispositivo y sincronizados con la cuenta): modo Claro / Oscuro / Como el sistema
// + uno de 4 temas (Sistema, Azul Acero, Naranja Obra, Verde Esmeralda), cada uno con versión clara y oscura
// y un degradado propio (--grad: fondo de inicio, portadas, barras de progreso y botones principales).
// Se aplican con una hoja <style id="theme-vars"> que define las variables para claro y oscuro (así «Como el
// sistema» cambia solo cuando el teléfono cambia). El CSS se guarda en localStorage (obraplan.themeVars) para que
// index.html lo ponga antes de pintar y no haya destellos.

const KEY = 'obraplan.themeConfig';
const VARS_KEY = 'obraplan.themeVars';
const MODE_KEY = 'obraplan.theme'; // también lo lee el script de index.html

export const MODES = [{ id: 'light', label: 'Claro' }, { id: 'dark', label: 'Oscuro' }, { id: 'system', label: 'Como el sistema' }];

/**
 * Paleta aprobada por el usuario (v51). Por esquema: fondo, tarjetas, barras, texto, texto secundario,
 * color principal y degradado [inicio, fin].
 */
export const THEMES = [
  {
    id: 'sistema', name: 'Sistema', desc: 'Neutro, como los ajustes del teléfono',
    light: { bg: '#F2F2F7', surface: '#FFFFFF', bar: '#F9F9FB', text: '#1C1C1E', muted: '#6C6C72', accent: '#007AFF', grad: ['#8E8E93', '#3A3A3C'] },
    dark: { bg: '#000000', surface: '#202023', bar: '#161618', text: '#F2F2F7', muted: '#98989F', accent: '#0A84FF', grad: ['#636366', '#2C2C2E'] },
  },
  {
    id: 'acero', name: 'Azul Acero', desc: 'Plano técnico y estructura metálica',
    light: { bg: '#EEF3FB', surface: '#FFFFFF', bar: '#0F1E3D', text: '#0F172A', muted: '#5B6B82', accent: '#2563EB', grad: ['#3B82F6', '#1E3A8A'] },
    dark: { bg: '#060A15', surface: '#17223A', bar: '#0B1530', text: '#E6ECF5', muted: '#8C9AB0', accent: '#3B82F6', grad: ['#2F6FE0', '#172E6E'] },
  },
  {
    id: 'obra', name: 'Naranja Obra', desc: 'Naranja de seguridad de obra',
    light: { bg: '#FBF6F1', surface: '#FFFFFF', bar: '#23170F', text: '#1F1712', muted: '#7A6A5E', accent: '#EA580C', grad: ['#FB923C', '#C2410C'] },
    dark: { bg: '#0B0806', surface: '#271F18', bar: '#1A120C', text: '#F3ECE6', muted: '#A8998C', accent: '#FB7A2A', grad: ['#E8741F', '#9A330A'] },
  },
  {
    id: 'esmeralda', name: 'Verde Esmeralda', desc: 'Verde de obra conforme, tranquilo',
    light: { bg: '#F0F7F4', surface: '#FFFFFF', bar: '#0E211B', text: '#0F1F1A', muted: '#5A7068', accent: '#059669', grad: ['#34D399', '#047857'] },
    dark: { bg: '#050D0A', surface: '#172821', bar: '#0B1A15', text: '#E4F1EC', muted: '#8AA59B', accent: '#10B981', grad: ['#16A374', '#065F46'] },
  },
];
const DEFAULT = { mode: 'system', preset: 'sistema' };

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

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

export function getThemeConfig() {
  const cfg = read(KEY, null) || {};
  let mode = null;
  try {
    mode = localStorage.getItem(MODE_KEY);
  } catch {
    /* sin almacenamiento */
  }
  mode = MODES.some((m) => m.id === cfg.mode) ? cfg.mode : MODES.some((m) => m.id === mode) ? mode : DEFAULT.mode;
  // Los temas anteriores (Grafito, Bosque, Personalizado...) pasan a «Sistema»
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
export function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const mix = (a, b, pct) => `color-mix(in srgb, ${a} ${100 - pct}%, ${b} ${pct}%)`;
const alpha = (hex, a) => `rgba(${rgb(hex).join(', ')}, ${a})`;
/** Texto legible sobre un color: oscuro sobre colores claros, blanco sobre oscuros. */
export const onColor = (hex) => (luminance(hex) > 0.45 ? '#15181d' : '#ffffff');

/** Variables CSS completas de un tema en un esquema (claro u oscuro). */
export function schemeVars(theme, scheme) {
  const p = theme[scheme];
  const dark = scheme === 'dark';
  const [g1, g2] = p.grad;
  return {
    '--bg': p.bg,
    '--surface': p.surface,
    '--surface-2': dark ? mix(p.surface, '#fff', 7) : mix(p.bg, p.text, 4),
    '--border': dark ? mix(p.surface, '#fff', 13) : mix(p.bg, p.text, 11),
    '--text': p.text,
    '--muted': p.muted,
    '--accent': p.accent,
    '--accent-hover': dark ? mix(p.accent, '#fff', 14) : mix(p.accent, '#000', 12),
    '--accent-soft': mix(p.surface, p.accent, dark ? 24 : 14),
    '--on-accent': '#ffffff',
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
    // Pantalla de inicio en oscuro: el degradado del tema hundido hacia el fondo, con viñeta y tarjetas que flotan
    // En claro, el lado claro del degradado se oscurece un poco para que el texto blanco encima se lea (nº 85)
    '--home-a': dark ? mix(g1, p.bg, 58) : mix(g1, g2, 55),
    '--home-b': dark ? mix(g2, '#000', 62) : g2,
    '--home-vignette': dark ? 'rgba(0, 0, 0, .55)' : 'transparent',
    '--home-card-shadow': dark
      ? 'inset 0 1px 0 rgba(255, 255, 255, .08), 0 2px 4px rgba(0, 0, 0, .35), 0 18px 40px -12px rgba(0, 0, 0, .8)'
      : '0 6px 22px rgba(0, 0, 0, .22)',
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
export function themeCSS(cfg = getThemeConfig()) {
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
