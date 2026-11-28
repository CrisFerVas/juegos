// Temas de la app (por dispositivo): modo claro/oscuro/sistema + tema de color (predefinido o personalizado).
// Se aplican como variables CSS en <html>. Las variables calculadas se guardan también en localStorage
// (obraplan.themeVars) para que index.html las ponga antes de pintar y no haya destellos.

const KEY = 'obraplan.themeConfig';
const VARS_KEY = 'obraplan.themeVars';
const MODE_KEY = 'obraplan.theme'; // compatibilidad con la versión anterior (solo modo)

export const MODES = [{ id: 'dark', label: 'Oscuro' }, { id: 'light', label: 'Claro' }, { id: 'system', label: 'Como el sistema' }];

/** Temas predefinidos: color principal, barras y (opcional) fondo propio. */
export const PRESETS = [
  { id: 'default', name: 'Predeterminado', accent: '#3f8cff', bar: '#2b2e33' },
  { id: 'obra', name: 'Obra', accent: '#f97316', bar: '#2d2620' },
  { id: 'bosque', name: 'Bosque', accent: '#22c55e', bar: '#1f2a24' },
  { id: 'turquesa', name: 'Turquesa', accent: '#14b8a6', bar: '#1d2b2b' },
  { id: 'violeta', name: 'Violeta', accent: '#8b5cf6', bar: '#28243a' },
  { id: 'rojo', name: 'Rojo', accent: '#ef4444', bar: '#2e2222' },
  { id: 'medianoche', name: 'Medianoche', accent: '#38bdf8', bar: '#0b1222', bg: '#0f172a' },
  { id: 'grafito', name: 'Grafito', accent: '#e5e7eb', bar: '#111214', bg: '#18181b' },
  { id: 'arena', name: 'Arena', accent: '#b45309', bar: '#3b3127', bg: '#f4eee4' },
];
export const DEFAULT_CUSTOM = { accent: '#3f8cff', bar: '#2b2e33', bg: '' };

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

export function getThemeConfig() {
  const cfg = read(KEY, null);
  let mode = 'dark';
  try {
    mode = localStorage.getItem(MODE_KEY) || 'dark';
  } catch {
    /* sin almacenamiento */
  }
  return { mode, preset: 'default', custom: { ...DEFAULT_CUSTOM }, ...(cfg || {}), ...(cfg?.mode ? {} : { mode }) };
}

export function saveThemeConfig(patch) {
  const cfg = { ...getThemeConfig(), ...patch };
  write(KEY, cfg);
  try {
    localStorage.setItem(MODE_KEY, cfg.mode); // lo lee el script de index.html
  } catch {
    /* sin almacenamiento */
  }
  applyTheme(cfg);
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

/** Variables CSS de un tema (sin las del modo claro/oscuro base, que pone la hoja de estilos). */
export function themeVars(cfg = getThemeConfig()) {
  const p = cfg.preset === 'custom' ? { ...DEFAULT_CUSTOM, ...cfg.custom } : PRESETS.find((x) => x.id === cfg.preset) || PRESETS[0];
  const accent = p.accent || PRESETS[0].accent;
  const bar = p.bar || PRESETS[0].bar;
  const vars = {
    '--accent': accent,
    '--accent-hover': luminance(accent) > 0.45 ? mix(accent, '#000', 12) : mix(accent, '#fff', 14),
    '--on-accent': onColor(accent),
    '--bar': bar,
    '--bar-text': onColor(bar),
    '--glass-bar': alpha(bar, 0.82),
  };
  let scheme = null; // con fondo propio, el esquema (claro/oscuro) lo decide el color del fondo
  if (p.bg) {
    const dark = luminance(p.bg) < 0.35;
    scheme = dark ? 'dark' : 'light';
    Object.assign(vars, dark ? {
      '--bg': p.bg,
      '--surface': mix(p.bg, '#fff', 6),
      '--surface-2': mix(p.bg, '#fff', 11),
      '--border': mix(p.bg, '#fff', 16),
      '--text': '#eceef1',
      '--muted': '#a6acb5',
      '--glass': `color-mix(in srgb, ${mix(p.bg, '#fff', 8)} 74%, transparent)`,
    } : {
      '--bg': p.bg,
      '--surface': mix(p.bg, '#fff', 70),
      '--surface-2': mix(p.bg, '#000', 4),
      '--border': mix(p.bg, '#000', 12),
      '--text': '#1b1d21',
      '--muted': '#5f6670',
      '--glass': `color-mix(in srgb, ${mix(p.bg, '#fff', 75)} 74%, transparent)`,
    });
  }
  vars['--accent-soft'] = `color-mix(in srgb, var(--accent) 22%, var(--surface))`;
  return { vars, scheme };
}

/** Aplica el modo y el tema a la página. */
export function applyTheme(cfg = getThemeConfig()) {
  const root = document.documentElement;
  const { vars, scheme } = themeVars(cfg);
  const mode = scheme || cfg.mode;
  if (mode === 'system') delete root.dataset.theme;
  else root.dataset.theme = mode;
  // Se quitan las variables anteriores y se ponen las nuevas
  for (const k of [...root.style]) if (k.startsWith('--')) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', vars['--bar']);
  write(VARS_KEY, { vars, theme: mode === 'system' ? null : mode });
  saveForManifest(vars['--bar']);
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
