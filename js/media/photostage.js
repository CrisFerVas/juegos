// Etiqueta «Antes» o «Después» de las fotos de tareas y equipos (nº 281): `photoStages` = { <id de la foto>: 'before' | 'after' }.
// En el informe fotográfico, las de una tarea salen en dos columnas.

export const STAGE_NAMES = { before: 'Antes', after: 'Después' };

/** Etiqueta de una foto, o ''. Puede venir de otro dispositivo o de una copia: solo valen esos dos valores. */
export function photoStage(doc, id) {
  const s = doc?.photoStages?.[id];
  return s === 'before' || s === 'after' ? s : '';
}

/** Etiqueta sobre la miniatura. */
export function stageTag(doc, id) {
  const s = photoStage(doc, id);
  return s ? `<span class="photo-stage-tag is-${s}">${STAGE_NAMES[s]}</span>` : '';
}

/** Botones Antes / Después bajo la foto (o solo la etiqueta, si no se puede editar). `onPick(photoStages, etiqueta)` guarda. */
export function mountStagePick(box, doc, id, editable, onPick) {
  if (!editable) {
    const s = photoStage(doc, id);
    box.innerHTML = s ? `<div class="pv-stage-pick"><span class="photo-stage-pill is-${s}">${STAGE_NAMES[s]}</span></div>` : '';
    return;
  }
  const paint = (now) => {
    box.innerHTML = `<div class="pv-stage-pick" role="group" aria-label="Etiqueta Antes o Después">${Object.entries(STAGE_NAMES).map(([s, name]) =>
      `<button type="button" class="btn${now === s ? ` is-${s}` : ''}" data-set-stage="${s}" aria-pressed="${now === s}">${now === s ? '✓ ' : ''}${name}</button>`).join('')}</div>`;
    box.querySelectorAll('[data-set-stage]').forEach((b) => b.addEventListener('click', () => {
      const next = now === b.dataset.setStage ? '' : b.dataset.setStage; // el mismo otra vez la quita
      const stages = { ...(doc.photoStages || {}) };
      if (next) stages[id] = next;
      else delete stages[id];
      paint(next);
      onPick(stages, next);
    }));
  };
  paint(photoStage(doc, id));
}
