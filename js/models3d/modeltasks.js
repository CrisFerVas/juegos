// Tareas ancladas en el modelo 3D (nº 239). La tarea lleva `modelId` y `modelPin`: { p: [x, y, z], el, name, cam: [posición, objetivo], clip, site }
// (`site`: el mismo punto en metros del IFC, para llevarlo a los planos, nº 240; coordenadas del propio modelo, así valen aunque se cambie su eje vertical). `el`: número del elemento en el archivo.
// Pines numerados con el color de su estado, lista del modelo, crear tocando un punto, y volver al sitio con la misma vista.
import { esc, toast, logError } from '../core/ui.js';
import { statusOf, isOverdue } from '../core/db.js';

const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const hasPin = (t) => isPoint(t?.modelPin?.p);

/**
 * `tasks`: puente con el proyecto { list(), create(preset), open(id), move(id, pin), canEdit }. `view`: lo que ofrece el visor
 * { toScreen(p) → { x, y } | null, goTo(pin), complete(tarea), pinAt(clientX, clientY) → { pin, storey } | null, onPlacing(activo) }.
 */
export function createModelTasks({ stage, tasks, view }) {
  const layer = document.createElement('div');
  layer.className = 'm3d-pins';
  stage.appendChild(layer);
  let list = [];
  let pins = [];
  let active = null;
  let shown = true;
  let all = false; // también las verificadas
  let placing = null; // { move: id | null }
  let hint = null;

  const visible = () => list.filter((t) => hasPin(t) && (all || t.status !== 'verified' || t.id === active));
  function draw() {
    layer.innerHTML = shown ? visible().map((t) => `<button type="button" class="m3d-pin${t.id === active ? ' active' : ''}${isOverdue(t) ? ' overdue' : ''}" data-id="${esc(t.id)}" style="--c:${statusOf(t.status).color}" aria-label="Tarea ${Number(t.number)}: ${esc(t.title)}" title="${esc(t.title)}">${Number(t.number)}</button>`).join('') : '';
    pins = [...layer.children].map((el) => ({ el, p: list.find((t) => t.id === el.dataset.id).modelPin.p }));
    place();
  }
  /** Coloca los pines en su punto (tras cada dibujo del modelo). */
  function place() {
    for (const { el, p } of pins) {
      const s = view.toScreen(p);
      el.style.display = s ? '' : 'none';
      if (s) el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    }
  }
  async function refresh() {
    list = (await tasks.list()).map(view.complete).sort((a, b) => b.number - a.number);
    draw();
  }
  function focus(id) {
    const t = list.find((x) => x.id === id);
    if (!t) return;
    active = id;
    draw();
    if (hasPin(t)) view.goTo(t.modelPin);
  }

  layer.addEventListener('click', (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (!id) return;
    active = id;
    draw();
    tasks.open(id);
  });

  async function create({ pin, storey }) {
    const t = await tasks.create({ modelPin: pin, storey, suggest: { location: storey || '' } });
    if (!t) return;
    active = t.id;
    await refresh();
  }
  const ask = () => {
    hint = toast(`${matchMedia('(pointer: coarse)').matches ? 'Toca' : 'Haz clic en'} el punto del modelo ${placing.move ? 'donde va la tarea' : 'de la nueva tarea'}`, 'info', {
      key: 'm3d-task', duration: 12000, important: true, action: { label: 'Cancelar', run: cancel },
    });
  };
  function start(move = null) {
    placing = { move };
    view.onPlacing(true);
    ask();
  }
  function cancel() {
    if (!placing) return false;
    placing = null;
    hint?.dismiss(0);
    view.onPlacing(false);
    return true;
  }
  /** Toque en el modelo mientras se coloca una tarea. */
  async function tap(x, y) {
    const at = view.pinAt(x, y);
    if (!at) return ask();
    const { move } = placing;
    cancel();
    if (!move) return create(at);
    await tasks.move(move, at.pin, at.storey).catch(logError('Visor 3D: mover tarea'));
    await refresh();
    active = move;
    draw();
    toast('Tarea colocada en el modelo', 'ok', { important: true });
  }

  return {
    refresh, place, focus, create, start, cancel, tap,
    placing: () => !!placing,
    popHTML() {
      const rows = list.filter((t) => all || t.status !== 'verified');
      const done = list.filter((t) => t.status === 'verified').length;
      return `<h3 class="pop-title">Tareas en el modelo <small>(${rows.length})</small></h3>
        ${tasks.canEdit ? '<button type="button" class="m3d-row m3d-add" data-newtask>＋ Nueva tarea en un punto</button>' : ''}
        ${rows.map((t) => `<button type="button" class="m3d-row m3d-task" data-task="${esc(t.id)}"><i style="--c:${statusOf(t.status).color}">${Number(t.number)}</i><span>${esc(t.title)}<small>${esc([statusOf(t.status).label, t.modelPin?.name].filter(Boolean).join(' · '))}</small></span></button>`).join('') || '<p class="muted small m3d-more">Aún no hay tareas en este modelo.</p>'}
        ${list.length ? `<label class="m3d-switch"><input type="checkbox" data-pins ${shown ? 'checked' : ''} /> <span>Mostrar en el modelo</span></label>` : ''}
        ${done ? `<label class="m3d-switch"><input type="checkbox" data-verified ${all ? 'checked' : ''} /> <span>Incluir las verificadas (${done})</span></label>` : ''}`;
    },
    setShown(v) {
      shown = v;
      draw();
    },
    setAll(v) {
      all = v;
      draw();
    },
  };
}
