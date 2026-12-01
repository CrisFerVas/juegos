// Comparar versiones en el visor de planos (nº 7): barra, superposición/cortina y botones (sacado de viewer.js).
// La comparación en sí (dibujo de la diferencia y la cortina) está en compare.js.
import { toast } from '../core/ui.js';
import { createCompare } from './compare.js';

/**
 * `leaveDraw()` sale del modo de dibujo y quita la selección; `onClose()` vuelve a mostrar las anotaciones;
 * `markup` y `pdfLayer` son la capa de anotaciones y el redibujado nítido del PDF.
 */
export function bindViewerCompare({ view, sheet, versions, stage, canvas, state, markup, pdfLayer, showHint, leaveDraw, onClose }) {
  const compareBar = view.querySelector('#compare-bar');
  const compare = createCompare({ sheet, stage, container: canvas, getState: () => state });
  let mode = 'overlay';
  async function open(versionNumber) {
    const v = versions.find((x) => x.version === Number(versionNumber)) || versions[0];
    if (!v || !compareBar) return;
    leaveDraw();
    compareBar.classList.remove('hidden');
    compareBar.querySelector('#compare-version').value = v.version;
    compareBar.querySelectorAll('[data-cmode]').forEach((b) => b.classList.toggle('active', b.dataset.cmode === mode));
    compareBar.querySelector('#compare-legend').classList.toggle('hidden', mode !== 'overlay');
    view.querySelector('#compare-btn')?.classList.add('btn-active');
    stage.classList.add('comparing');
    markup.setVisible(false);
    // En la cortina la versión actual sigue redibujándose nítida; en la superposición la sustituye la diferencia
    pdfLayer.setEnabled(mode !== 'overlay');
    showHint(mode === 'overlay' ? 'Preparando la comparación...' : '');
    try {
      await compare.show(v, mode);
      if (compare.aspectMismatch(v) > 0.015) toast('Las versiones tienen distinto tamaño de hoja: la comparación puede no coincidir exactamente', 'error');
      showHint(mode === 'curtain' ? 'Arrastra la cortina ⇔ para ver una versión u otra' : '');
    } catch (err) {
      toast(err.message || 'No se pudo comparar', 'error');
      close();
    }
  }
  function close() {
    if (!compareBar) return;
    compare.close();
    compareBar.classList.add('hidden');
    view.querySelector('#compare-btn')?.classList.remove('btn-active');
    stage.classList.remove('comparing');
    onClose();
    pdfLayer.setEnabled(true);
    showHint('');
  }
  if (compareBar) {
    const toggle = () => (compare.active() ? close() : open(versions[0].version));
    view.querySelector('#compare-btn').onclick = toggle;
    view.querySelector('#version-chip').onclick = toggle;
    compareBar.addEventListener('pointerdown', (e) => e.stopPropagation());
    compareBar.querySelector('#compare-version').onchange = (e) => open(e.target.value);
    compareBar.querySelectorAll('[data-cmode]').forEach((b) =>
      (b.onclick = () => {
        mode = b.dataset.cmode;
        open(compareBar.querySelector('#compare-version').value);
      })
    );
    compareBar.querySelector('#compare-close').onclick = close;
  }
  // Pasar a anotar, crear una tarea o hacer fotos cierra la comparación
  const leave = () => compare.active() && close();
  for (const id of ['#markup-mode', '#add-mode', '#photo-mode']) view.querySelector(id)?.addEventListener('click', leave, true);
  return { open, close, active: () => compare.active(), update: () => compare.update() };
}
