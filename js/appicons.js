// Iconos de colores de la Configuración de la app (baldosa redondeada con degradado y dibujo blanco).
// Uso: appIcon('perfil', 40). El color de los detalles es el tono oscuro de la baldosa (currentColor).

const W = '#fff';
const GLYPHS = {
  perfil: `
    <circle cx="12" cy="8.6" r="4" fill="${W}"/>
    <path d="M4.3 21c.5-4.2 3.7-6.7 7.7-6.7s7.2 2.5 7.7 6.7z" fill="${W}"/>
    <path d="M9.8 14.6 12 17.3l2.2-2.7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  apariencia: `
    <path d="M11.5 3C6.8 3 3 6.6 3 11.2s3.8 8.3 8.4 8.3c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.1 0-.9.7-1.6 1.6-1.6h1.6c2.6 0 4.6-2 4.6-4.6C20 6.1 16.2 3 11.5 3z" fill="${W}"/>
    <circle cx="7" cy="11" r="1.5" fill="#ef4444"/><circle cx="8.6" cy="7.2" r="1.5" fill="#f59e0b"/>
    <circle cx="12.8" cy="6.2" r="1.5" fill="#22c55e"/><circle cx="16.4" cy="8.6" r="1.5" fill="#3b82f6"/>
    <path d="M22 3.5 15.6 12" stroke="${W}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M15.1 11.4c-1.2-.3-2.5.5-2.7 1.8-.1.9-.5 1.5-1.2 1.9 2 .6 4.1-.1 4.6-1.9z" fill="#f59e0b" stroke="${W}" stroke-width=".8"/>`,
  fotos: `
    <path d="M8.4 6.8 9.8 4.6h4.4l1.4 2.2z" fill="${W}"/>
    <rect x="2.8" y="6.6" width="18.4" height="13.4" rx="3.2" fill="${W}"/>
    <circle cx="12" cy="13.3" r="4.3" fill="currentColor"/>
    <circle cx="12" cy="13.3" r="2.4" fill="#dbeafe"/>
    <circle cx="11.2" cy="12.5" r=".8" fill="${W}"/>
    <circle cx="18.2" cy="9.4" r=".95" fill="currentColor"/>`,
  avisos: `
    <path d="M12 2.8c.8 0 1.4.6 1.4 1.4v.6A6.2 6.2 0 0 1 18.2 11v3.7l1.6 2.3c.4.6 0 1.4-.7 1.4H4.9c-.7 0-1.1-.8-.7-1.4l1.6-2.3V11a6.2 6.2 0 0 1 4.8-6.2v-.6c0-.8.6-1.4 1.4-1.4z" fill="${W}"/>
    <path d="M9.6 19.6a2.4 2.4 0 0 0 4.8 0z" fill="${W}"/>`,
  copia: `
    <path d="M6.8 19.2a4.6 4.6 0 0 1-.7-9.1 6.2 6.2 0 0 1 11.9 1.4 3.9 3.9 0 0 1-.4 7.7z" fill="${W}"/>
    <path d="M12 17.2v-6.3M9.3 13.4 12 10.7l2.7 2.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  almacenamiento: `
    <path d="M4.8 6c0-1.5 3.2-2.7 7.2-2.7s7.2 1.2 7.2 2.7v12c0 1.5-3.2 2.7-7.2 2.7S4.8 19.5 4.8 18z" fill="${W}"/>
    <path d="M4.8 6c0 1.5 3.2 2.7 7.2 2.7s7.2-1.2 7.2-2.7M4.8 10.4c0 1.5 3.2 2.7 7.2 2.7s7.2-1.2 7.2-2.7M4.8 14.6c0 1.5 3.2 2.7 7.2 2.7s7.2-1.2 7.2-2.7" fill="none" stroke="currentColor" stroke-width="1.4"/>`,
  diagnostico: `
    <rect x="4.2" y="4.6" width="12.6" height="16.2" rx="2.2" fill="${W}"/>
    <rect x="7.5" y="2.8" width="6" height="3.6" rx="1.1" fill="#fecaca" stroke="${W}" stroke-width="1"/>
    <path d="M6.3 13.2h2l1.2-2.6 1.7 4.8 1.4-3.4.9 1.2h1.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="17.8" cy="17.8" r="4.4" fill="#b91c1c" stroke="${W}" stroke-width="1.3"/>
    <path d="M17.8 15.6v2.6" stroke="${W}" stroke-width="1.6" stroke-linecap="round"/><circle cx="17.8" cy="20.1" r=".9" fill="${W}"/>`,
  acerca: `
    <circle cx="12" cy="12" r="8.8" fill="${W}"/>
    <circle cx="12" cy="7.9" r="1.4" fill="currentColor"/>
    <rect x="10.8" y="10.4" width="2.4" height="7" rx="1.2" fill="currentColor"/>`,
  tutoriales: `
    <path d="M3 6.2c2.6-1.3 5.6-1.2 8.2.4v13c-2.6-1.6-5.6-1.7-8.2-.4z" fill="${W}"/>
    <path d="M21 6.2c-2.6-1.3-5.6-1.2-8.2.4v13c2.6-1.6 5.6-1.7 8.2-.4z" fill="${W}" opacity=".85"/>
    <circle cx="17.6" cy="5.2" r="3.4" fill="#fde047" stroke="${W}" stroke-width="1"/>
    <path d="M17.6 3.6v2.1M17.6 6.9v.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,
  novedades: `
    <path d="M12 2.6l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 15l-5 2.8 1.2-5.6L4 8.4l5.6-.6z" fill="${W}"/>
    <circle cx="19" cy="18.6" r="3.6" fill="#22c55e" stroke="${W}" stroke-width="1.2"/>
    <path d="M17.4 18.6l1.1 1.1 2-2.1" fill="none" stroke="${W}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  comentarios: `
    <path d="M5 3.8h14a2.4 2.4 0 0 1 2.4 2.4v8.4a2.4 2.4 0 0 1-2.4 2.4h-7.4L6.6 21v-4H5a2.4 2.4 0 0 1-2.4-2.4V6.2A2.4 2.4 0 0 1 5 3.8z" fill="${W}"/>
    <circle cx="8" cy="10.4" r="1.3" fill="currentColor"/><circle cx="12" cy="10.4" r="1.3" fill="currentColor"/><circle cx="16" cy="10.4" r="1.3" fill="currentColor"/>`,
  restablecer: `
    <path d="M5.6 9A7.2 7.2 0 1 1 5 13.4" fill="none" stroke="${W}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M3.4 4.6 4.1 10.4 9.5 8.3z" fill="${W}" stroke="${W}" stroke-width="1" stroke-linejoin="round"/>`,
};

/** Colores de cada baldosa: [claro (arriba), oscuro (abajo)]. */
const COLORS = {
  perfil: ['#a191ff', '#5b4fd6'],
  apariencia: ['#8a8ff8', '#4f46e5'],
  fotos: ['#8fd0ff', '#3b9ef5'],
  avisos: ['#ffc85a', '#f59a0b'],
  copia: ['#62b2ff', '#1d6fe0'],
  almacenamiento: ['#3fcfc0', '#0e8c82'],
  diagnostico: ['#ff7a59', '#d9361f'],
  acerca: ['#35588f', '#142c58'],
  tutoriales: ['#6ee7b7', '#059669'],
  novedades: ['#fcd34d', '#d97706'],
  comentarios: ['#7dd3fc', '#0284c7'],
  restablecer: ['#ff958c', '#ee4d45'],
};

export function appIcon(id, size = 40) {
  const [c1, c2] = COLORS[id] || COLORS.acerca;
  return `<span class="app-ico" style="--ico-size:${size}px;--c1:${c1};--c2:${c2}" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="${Math.round(size * 0.66)}" height="${Math.round(size * 0.66)}">${GLYPHS[id] || GLYPHS.acerca}</svg></span>`;
}
