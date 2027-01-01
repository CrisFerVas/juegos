// Tutoriales (nº 84 y 248): vídeos cortos de la propia app, con una mano dibujada, en Configuración › Tutoriales (nº 283:
// por grupos). Se graban con `npm run tutoriales`, que deja tutoriales/<id>.webm, su portada .webp y los textos de tutcues.js.
// No salen solos, salvo los de funciones en pruebas (`note`), que se abren la primera vez que se usan para avisar.
import { esc, trackOverlay } from './ui.js';
import { icon } from './icons.js';
import { TUT_CUES } from './tutcues.js';

const SEEN_KEY = 'obraplan.tutorialsSeen';

const ALL = [
  { id: 'proyecto', group: 'Planos', title: 'Crear un proyecto y subir planos' },
  { id: 'planos', group: 'Planos', title: 'Moverte por los planos' },
  { id: 'anotar', group: 'Planos', title: 'Dibujar y resaltar' },
  { id: 'medir', group: 'Planos', title: 'Medir' },
  { id: 'equipos', group: 'Planos', title: 'Equipos y tableros' },
  { id: 'metrar', group: 'Planos', title: 'Metrados (beta)', note: 'Función beta, en pruebas: comprueba las medidas importantes por otro medio.' },
  { id: 'fotos', group: 'Fotos', title: 'Fotos en el plano' },
  { id: 'editarfoto', group: 'Fotos', title: 'Anotar y medir en una foto' },
  { id: 'album', group: 'Fotos', title: 'Ver y descargar las fotos' },
  { id: 'tareas', group: 'Tareas, RFI y partes', title: 'Crear una tarea' },
  { id: 'seguimiento', group: 'Tareas, RFI y partes', title: 'Comentar y completar' },
  { id: 'rfi', group: 'Tareas, RFI y partes', title: 'Crear un RFI en el plano' },
  { id: 'responder', group: 'Tareas, RFI y partes', title: 'Responder y cerrar un RFI' },
  { id: 'informe', group: 'Tareas, RFI y partes', title: 'Informe en PDF o Word' },
  { id: 'partes', group: 'Tareas, RFI y partes', title: 'Partes con firma' },
  { id: 'modelos3d', group: 'Más', title: 'Modelo 3D' },
  { id: 'copias', group: 'Más', title: 'Copia de seguridad' },
  { id: 'pc', group: 'Más', title: 'PlanMark en el PC' },
  // Solo se abre desde su propia herramienta
  { id: 'recortar', title: 'Recortar resaltado', note: 'Función experimental: si algo no queda bien, usa Deshacer.', hidden: true },
];
export const TUTORIALS = ALL.filter((t) => !t.hidden && TUT_CUES[t.id]).map((t) => ({ ...t, secs: TUT_CUES[t.id].secs, wide: TUT_CUES[t.id].wide, cover: fileOf(t.id, 'webp') }));
export const TUTORIAL_GROUPS = [...new Set(TUTORIALS.map((t) => t.group))].map((name) => ({ name, items: TUTORIALS.filter((t) => t.group === name) }));

function fileOf(id, ext) {
  return new URL(`../../tutoriales/${id}.${ext}`, import.meta.url).href;
}

function seen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
  } catch {
    return [];
  }
}
export const tutorialSeen = (id) => seen().includes(id);
function markSeen(id) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seen(), id])]));
  } catch {
    /* sin almacenamiento */
  }
}

export function openTutorial(id) {
  const tut = ALL.find((t) => t.id === id);
  if (!tut || !TUT_CUES[id] || document.querySelector('.tut-wrap:not(.closing)')) return;
  const { cues, wide } = TUT_CUES[id];
  const wrap = document.createElement('div');
  wrap.className = 'tut-wrap';
  wrap.innerHTML = `
    <section class="tut-card${wide ? ' tut-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(tut.title)}">
      <header class="tut-head">
        <h2>${esc(tut.title)}</h2>
        <button type="button" class="icon-btn" data-tut="close" aria-label="Cerrar">${icon('close', 20)}</button>
      </header>
      <button type="button" class="tut-screen" data-tut="play" aria-label="Pausar o seguir">
        <video muted loop playsinline poster="${fileOf(id, 'webp')}"></video>
        <span class="tut-play">${icon('play', 28)}</span>
        <span class="tut-bar"><i></i></span>
      </button>
      <div class="tut-foot"><p class="tut-text" aria-live="polite">${esc(cues[0][1])}</p>${tut.note ? `<p class="tut-note">${esc(tut.note)}</p>` : ''}</div>
    </section>`;
  document.body.append(wrap);
  markSeen(id);
  const video = wrap.querySelector('video');
  const text = wrap.querySelector('.tut-text');
  const bar = wrap.querySelector('.tut-bar i');
  let url = null;
  const fail = () => {
    if (wrap.isConnected) text.textContent = 'No se pudo cargar el vídeo. La primera vez hace falta conexión.';
  };
  // Entero y no por trozos: así el service worker lo guarda y la próxima vez se ve sin conexión
  fetch(fileOf(id, 'webm'))
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('sin vídeo'))))
    .then((b) => {
      if (!wrap.isConnected) return;
      url = URL.createObjectURL(b);
      video.src = url;
      video.addEventListener('error', fail, { once: true });
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) wrap.classList.add('paused');
      else play();
    })
    .catch(fail);
  const play = () => {
    wrap.classList.remove('paused');
    video.play().catch(() => wrap.classList.add('paused'));
  };
  const tick = () => {
    if (!wrap.isConnected) return;
    const now = video.currentTime;
    if (video.duration) {
      bar.style.transform = `scaleX(${now / video.duration})`;
      const cue = cues.findLast((c) => c[0] <= now + 0.05) || cues[0];
      if (text.textContent !== cue[1]) text.textContent = cue[1];
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const close = () => {
    if (wrap.classList.contains('closing')) return;
    wrap.classList.add('closing');
    document.removeEventListener('keydown', onKey, true);
    video.pause();
    setTimeout(() => {
      wrap.remove();
      if (url) URL.revokeObjectURL(url);
    }, 100);
  };
  const toggle = () => {
    if (!url) return;
    if (video.paused) play();
    else {
      video.pause();
      wrap.classList.add('paused');
    }
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === ' ') toggle();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener('keydown', onKey, true);
  // Al tocar fuera se cierra, salvo el toque que lo abrió
  const born = performance.now();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) return performance.now() - born > 400 && close();
    const act = e.target.closest('[data-tut]')?.dataset.tut;
    if (act === 'close') close();
    else if (act === 'play') toggle();
  });
  trackOverlay(wrap, close);
}
