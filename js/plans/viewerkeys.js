// Atajos de teclado del visor de planos (nº 77), para PC o tablet con teclado; en el móvil táctil no hacen nada.
// Separado de viewer.js en la auditoría (nº 80). No actúan si se escribe en un campo o hay un diálogo abierto.
//   Ctrl+F buscar texto · Intro/F3 y Mayús+Intro siguiente/anterior · Esc cerrar la búsqueda
//   Ctrl+Z deshacer · Ctrl+Y o Ctrl+Mayús+Z rehacer
//   Anotación seleccionada: Supr/Retroceso eliminar · Ctrl+D copiar · Esc soltar
//   Línea múltiple, zona, recorrido o área a medias: Intro terminar · Retroceso quitar el último tramo

import { listenWhile } from '../core/ui.js';

export function bindViewerKeys({ view, anchor, markup, finder, isDrawing, redo, syncMarkupBar }) {
  const onKey = (e) => {
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('#modal-root > *, .drawer, .sheet-picker-wrap')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const run = (fn) => { e.preventDefault(); fn(); };
    const click = (sel) => view.querySelector(sel)?.click();
    if (mod && k === 'f' && view.querySelector('#find-text')) return run(() => click('#find-text'));
    if (finder.active() && (e.key === 'Enter' || e.key === 'F3')) return run(() => finder.next(e.shiftKey ? -1 : 1));
    if (finder.active() && e.key === 'Escape') return run(finder.close);
    if (mod && k === 'z' && !e.shiftKey) return run(() => click(isDrawing() ? '#markup-undo' : '#hist-undo'));
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) return run(redo);
    if (markup.selected()) {
      if (e.key === 'Delete' || e.key === 'Backspace') return run(() => click('#sel-delete'));
      if (mod && k === 'd') return run(() => click('#sel-copy'));
      if (e.key === 'Escape') return run(() => markup.deselect());
      return;
    }
    if (isDrawing() && markup.multiPending()) {
      if (e.key === 'Enter') return run(() => click('#markup-finish'));
      if (e.key === 'Backspace') return run(() => { markup.popVertex(); syncMarkupBar(); });
    }
  };
  // `anchor` = el lienzo de este plano (#view nunca sale de la página): al salir del plano se suelta (nº 177)
  listenWhile(anchor, document, 'keydown', onKey);
}
