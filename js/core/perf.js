// La app se adapta a la potencia del dispositivo (nº 260). No se fía del modelo ni de la memoria: mide los fotogramas mientras se
// desplaza una lista o se mueve un plano y, si el aparato no llega, baja de nivel; si va sobrado mucho tiempo, vuelve a subir.
// 0 = completo · 1 = ligero · 2 = mínimo. El nivel solo cambia lo que se hace MIENTRAS algo se mueve (afinado a mitad del
// pellizco, márgenes, animaciones de entrada): con la pantalla quieta los planos tienen siempre la misma calidad.

const KEY = 'obraplan.perf'; // por dispositivo: { level, need, fixed? } (`fixed`: no medir, para las pruebas)
const END_MS = 160; // sin movimiento durante este tiempo: el gesto ha terminado
const MIN_FRAMES = 15;
const SLOW_FRAME = 27; // ms: se perdió al menos un fotograma de 60 Hz
const GOOD_UP = 20; // gestos fluidos seguidos para volver a subir (el doble cada vez que haya que bajar otra vez)

export const LEVELS = ['Completo', 'Ligero', 'Mínimo'];

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {}; // sin almacenamiento o valor dañado
  }
})();
/** Punto de partida mientras no se ha medido nada: con poca memoria o pocos núcleos, el ligero. */
const guess = () => ((navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4 ? 1 : 0);
let level = [0, 1, 2].includes(saved.level) ? saved.level : guess();
let need = saved.need >= GOOD_UP ? saved.need : GOOD_UP;
let bad = 0, good = 0;

/** Nivel actual: 0 completo, 1 ligero, 2 mínimo. */
export const perfLevel = () => level;

function setLevel(n) {
  level = n;
  bad = good = 0;
  document.documentElement.dataset.perf = String(n);
  try {
    localStorage.setItem(KEY, JSON.stringify({ level, need }));
  } catch {
    /* sin almacenamiento: vale para esta sesión */
  }
}

/** Resultado de un gesto: tiempos entre fotogramas (ms). Exportada para las pruebas. */
export function judge(frames) {
  if (saved.fixed || frames.length < MIN_FRAMES) return;
  const slow = frames.filter((ms) => ms > SLOW_FRAME).length / frames.length;
  if (slow > 0.2) {
    good = 0;
    if (++bad >= 2 && level < 2) {
      need = Math.min(need * 2, 640);
      setLevel(level + 1);
    }
  } else if (slow < 0.05) {
    bad = 0;
    if (++good >= need && level > 0) setLevel(level - 1);
  }
}

let lastMove = -Infinity, lastTouch = -Infinity, raf = 0, prev = 0, frames = [], gestures = 0, sample = false;
function tick(now) {
  if (prev) frames.push(now - prev);
  prev = now;
  if (performance.now() - lastMove < END_MS) {
    raf = requestAnimationFrame(tick);
    return;
  }
  const list = frames.slice(1, -8); // sin el arranque ni la espera del final
  raf = prev = 0;
  frames = [];
  if (document.visibilityState === 'visible') judge(list);
}
/** Algo se está moviendo en pantalla (lista, plano): se miden sus fotogramas. */
export function moving() {
  const now = performance.now();
  // Medir también cuesta (obliga a un fotograma completo): los primeros gestos de la sesión y después uno de cada seis
  if (now - lastMove > END_MS) sample = !saved.fixed && (++gestures <= 6 || gestures % 6 === 0);
  lastMove = lastTouch = now;
  if (sample) raf ||= requestAnimationFrame(tick);
}

/** Espera a que nadie toque la pantalla (los trabajos en segundo plano no compiten con el dedo), como mucho `max` ms. */
export async function whenCalm(quiet = 800, max = 60000) {
  const end = performance.now() + max;
  for (;;) {
    const left = quiet - (performance.now() - lastTouch);
    if (left <= 0 || performance.now() > end) return;
    await new Promise((r) => setTimeout(r, Math.max(50, left)));
  }
}

export function startPerf() {
  document.documentElement.dataset.perf = String(level);
  const opts = { capture: true, passive: true };
  document.addEventListener('scroll', moving, opts);
  for (const ev of ['pointerdown', 'touchmove', 'wheel']) document.addEventListener(ev, () => (lastTouch = performance.now()), opts);
}
