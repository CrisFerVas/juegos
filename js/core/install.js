// Instalación como app (PWA): captura el evento beforeinstallprompt de Chrome/Edge,
// detecta si ya está instalada (modo standalone) y muestra instrucciones claras en iOS Safari u otros navegadores.
import { modal, toast } from './ui.js';

let deferred = null;
let installed = false;
const listeners = new Set();

const notify = () => {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* sin impacto en otros oyentes */
    }
  }
};

/** True si la app se está ejecutando instalada (pantalla completa / ventana propia). */
export function isInstalled() {
  if (installed) return true;
  try {
    return (
      matchMedia('(display-mode: standalone)').matches ||
      matchMedia('(display-mode: window-controls-overlay)').matches ||
      navigator.standalone === true
    );
  } catch {
    return false;
  }
}

/** ¿Ofrecer la instalación? No si ya lo está, ni dentro de la app de Android o de otra página (la vista previa), donde no se puede. */
export const canOfferInstall = () => !isInstalled() && !window.PlanMarkAndroid && window.self === window.top;

/** True en iPhone o iPad (Safari no dispara beforeinstallprompt). */
function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Escucha cambios de disponibilidad o instalación. Devuelve función para cancelar. */
export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Registra los eventos del navegador al arrancar la app. */
export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    toast('PlanMark instalada en tu dispositivo', 'ok', { important: true });
    notify();
  });
}

/** Lanza la instalación nativa si está disponible, o muestra pasos breves según el dispositivo. */
export async function triggerInstall() {
  if (isInstalled()) {
    toast('PlanMark ya está instalada en este dispositivo');
    return 'installed';
  }
  if (deferred) {
    const prompt = deferred;
    deferred = null;
    notify();
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') {
      installed = true;
      notify();
    }
    return outcome;
  }
  if (isIOS()) {
    modal({
      title: 'Instalar PlanMark en iPhone / iPad',
      body: `
        <p class="small">Para instalarla como app en pantalla completa desde Safari:</p>
        <ol class="install-steps">
          <li>Toca el botón <strong>Compartir</strong> (cuadrado con flecha hacia arriba) en la barra inferior.</li>
          <li>Desliza y elige <strong>«Añadir a pantalla de inicio»</strong>.</li>
          <li>Pulsa <strong>«Añadir»</strong> arriba a la derecha.</li>
        </ol>`,
    });
    return 'ios-guide';
  }
  modal({
    title: 'Instalar PlanMark',
    body: `
      <p class="small">Se instala desde el menú del navegador, sin pasar por una tienda:</p>
      <ol class="install-steps">
        <li><strong>En Android (Chrome / Edge):</strong> abre el menú <strong>⋮</strong> arriba a la derecha y toca <strong>«Instalar aplicación»</strong> o <strong>«Añadir a pantalla de inicio»</strong>.</li>
        <li><strong>En PC (Chrome / Edge):</strong> pulsa el icono de <strong>instalar</strong> al final de la barra de direcciones o en el menú del navegador.</li>
      </ol>
      <p class="muted small">Si no aparece esa opción, abre esta página con Chrome o Edge.</p>`,
  });
  return 'manual-guide';
}
