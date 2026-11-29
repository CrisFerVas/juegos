// Efectos visuales de escritorio (ratón): las tarjetas se inclinan en 3D siguiendo el puntero y llevan un reflejo
// de luz que se mueve con él. Solo con ratón (hover + puntero fino) y sin «reducir movimiento». Un único oyente
// delegado en el documento: sirve para tarjetas que se pintan después (cada pantalla nueva).
export const TILT_SELECTOR = '.project-card, .sheet-card, .kpi, .home-stat';
const MAX_DEG = 6; // inclinación máxima

export function startDesktopFx() {
  const ok = () => matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current = null;
  let frame = 0;
  let last = null;

  const reset = (el) => {
    if (!el) return;
    el.classList.remove('fx-tilting');
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
    el.style.removeProperty('--mx');
    el.style.removeProperty('--my');
  };

  const update = () => {
    frame = 0;
    if (!current || !last) return;
    const r = current.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (last.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (last.clientY - r.top) / r.height));
    // Las tarjetas anchas se inclinan menos (no marea en las de todo el ancho)
    const k = Math.min(1, 360 / Math.max(r.width, 1));
    current.style.setProperty('--ry', `${((px - 0.5) * 2 * MAX_DEG * k).toFixed(2)}deg`);
    current.style.setProperty('--rx', `${(-(py - 0.5) * 2 * MAX_DEG * k).toFixed(2)}deg`);
    current.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    current.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
  };

  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !ok()) return;
    const el = e.target.closest?.(TILT_SELECTOR) || null;
    if (el !== current) {
      reset(current);
      current = el;
      current?.classList.add('fx-tilting');
    }
    last = e;
    if (current && !frame) frame = requestAnimationFrame(update);
  }, { passive: true });
  document.addEventListener('pointerleave', () => {
    reset(current);
    current = null;
  });
  // Al hacer clic la tarjeta «se hunde» un poco (respuesta física)
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && current && current.contains(e.target)) current.classList.add('fx-press');
  });
  document.addEventListener('pointerup', () => document.querySelectorAll('.fx-press').forEach((el) => el.classList.remove('fx-press')));
}
