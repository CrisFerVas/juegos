// Barra del visor plegable (nº 98-99) y modo «ver solo el plano» (nº 56 en escritorio, nº 120 en teléfono y tableta).
// Sacado de viewer.js. `state` es el del visor (`listOpen`, `mode`); `drawPins` y `fit` repintan y ajustan el plano.
import { icon } from '../core/icons.js';
import { isPhoneScreen, listenWhile } from '../core/ui.js';

const FOCUS_KEY = 'obraplan.viewerFocus';
const store = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sin almacenamiento */
  }
};
const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // sin almacenamiento
  }
};


export function bindViewerRail(view) {
  const viewRail = view.querySelector('#view-rail');
  const railToggle = view.querySelector('#rail-toggle');
  const setRailCollapsed = (c, save = true) => {
    viewRail.classList.toggle('collapsed', c);
    railToggle.innerHTML = icon(c ? 'chevronUp' : 'chevronDown');
    railToggle.setAttribute('aria-expanded', String(!c));
    railToggle.title = c ? 'Mostrar las herramientas' : 'Plegar la barra';
    if (save) store('obraplan.railCollapsed', c ? '1' : '0');
  };
  // En el teléfono la barra se abre siempre plegada (deja ver el plano entero); en PC y tableta se recuerda como se dejó.
  // `obraplan.railPhoneOpen = '1'` la deja abierta también en el teléfono (lo usan las pruebas).
  if (isPhoneScreen() ? read('obraplan.railPhoneOpen') !== '1' : read('obraplan.railCollapsed') === '1') setRailCollapsed(true, false);
  railToggle.onclick = () => setRailCollapsed(!viewRail.classList.contains('collapsed'));
  for (const el of [viewRail, view.querySelector('#version-chip'), view.querySelector('.page-nav')]) el?.addEventListener('pointerdown', (e) => e.stopPropagation());
}

export function bindViewerFocus({ view, state, drawPins, fit }) {
  // ---------- Escritorio: oculta el menú lateral y la lista de tareas ----------
  const shell = view.closest('.shell');
  const focusBtn = view.querySelector('#focus-toggle');
  let listBeforeFocus = state.listOpen;
  const setFocus = (on, { remember = true, animate = true } = {}) => {
    if (!shell) return;
    shell.classList.toggle('viewer-focus', on);
    if (!animate) shell.classList.add('no-anim');
    focusBtn.setAttribute('aria-pressed', String(on));
    focusBtn.innerHTML = icon(on ? 'unfocus' : 'focus');
    focusBtn.title = on ? 'Mostrar los menús (F o Esc)' : 'Ver solo el plano (F)';
    if (on) {
      listBeforeFocus = state.listOpen;
      state.listOpen = false;
    } else state.listOpen = listBeforeFocus;
    drawPins();
    // Cuando el lienzo termina de cambiar de tamaño, el plano se ajusta al nuevo espacio
    setTimeout(() => {
      shell.classList.remove('no-anim');
      fit();
    }, animate ? 440 : 30);
    if (remember) store(FOCUS_KEY, on ? '1' : '');
  };
  const isDesk = () => matchMedia('(min-width: 901px)').matches;
  // ---------- Teléfono y tableta: sin la barra de arriba y a pantalla completa (sin las barras de Android) ----------
  // Se sale con el botón de la esquina, Atrás o si el sistema sale de la pantalla completa.
  const viewerEl = view.querySelector('.viewer');
  let ownFullscreen = false;
  const setFull = (on) => {
    viewerEl.classList.toggle('viewer-full', on);
    focusBtn.setAttribute('aria-pressed', String(on));
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => (ownFullscreen = true)).catch(() => {});
    } else if (!on && ownFullscreen && document.fullscreenElement) {
      ownFullscreen = false;
      document.exitFullscreen?.().catch(() => {});
    }
    setTimeout(fit, 260);
  };
  const onFullscreen = () => {
    if (!document.fullscreenElement && ownFullscreen) {
      ownFullscreen = false;
      if (viewerEl.classList.contains('viewer-full')) setFull(false);
    }
  };
  // Las escuchas se sueltan solas al salir de este plano (nº 177; antes se miraba #view, que nunca sale de la página)
  listenWhile(viewerEl, document, 'fullscreenchange', onFullscreen);
  // Al cambiar de pantalla (el visor se sustituye algo después del cambio de dirección), se sale de la pantalla completa
  const leaveFull = () =>
    setTimeout(() => {
      if (!viewerEl.isConnected && ownFullscreen && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    }, 700);
  listenWhile(viewerEl, window, 'hashchange', leaveFull);
  const exitBtn = view.querySelector('#exit-full');
  exitBtn.onclick = () => setFull(false);
  exitBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  focusBtn.onclick = () => (isDesk() ? setFocus(!shell?.classList.contains('viewer-focus')) : setFull(!viewerEl.classList.contains('viewer-full')));
  if (isDesk() && read(FOCUS_KEY) === '1') setFocus(true, { remember: false, animate: false });
  // Teclado (PC): F alterna, Esc sale en modo normal
  const focusKeys = (e) => {
    if (!isDesk() || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('#modal-root > *, .drawer')) return;
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      setFocus(!shell?.classList.contains('viewer-focus'));
    } else if (e.key === 'Escape' && shell?.classList.contains('viewer-focus') && state.mode === 'view') setFocus(false);
  };
  listenWhile(viewerEl, document, 'keydown', focusKeys);
}
