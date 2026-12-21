// Iconos de línea de la Configuración de la app, en un recuadro gris (nº 225). Uso: appIcon('perfil', 40).
import { icon } from './icons.js';

const NAMES = {
  perfil: 'account', apariencia: 'palette', fotos: 'camera', avisos: 'bell', copia: 'upload', almacenamiento: 'layers', diagnostico: 'alert',
  acerca: 'info', tutoriales: 'help', novedades: 'star', comentarios: 'comment', restablecer: 'undo',
};

export function appIcon(id, size = 40) {
  return `<span class="app-ico" style="--ico-size:${size}px" aria-hidden="true">${icon(NAMES[id] || 'info', Math.round(size * 0.55))}</span>`;
}
