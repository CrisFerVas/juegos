// Navegación con ratón al estilo Navisworks en el visor 3D (nº 95-96; sacado de model3d.js). El táctil lo lleva OrbitControls.
// Devuelve el punto de giro (`pivot`) y `setPivot`, que también usan la selección y Esc.
import { toast } from '../core/ui.js';

export function createMouseNav({ THREE, camera, controls, stage, canvas, pivotMark, requestRender, pickAt, setRay, raycaster, closePop, fit, getSize, stopAnim, isPrecise }) {
  // ---------- Ratón al estilo Navisworks ----------
  // Rueda = acercar/alejar (hacia el punto de giro elegido o, si no hay, hacia el cursor) · botón central = mover ·
  // Mayús + central o botón izquierdo = girar alrededor del punto de giro · botón derecho = mover · doble clic central = ajustar
  const UP = new THREE.Vector3(0, 1, 0);
  let pivot = null; // punto de giro y de zoom elegido con un clic del ratón
  function setPivot(p) {
    pivot = p ? p.clone() : null;
  }
  const forward = () => camera.getWorldDirection(new THREE.Vector3());
  const depthOf = (p) => p.clone().sub(camera.position).dot(forward());
  /** OrbitControls mira a su «target»: se deja sobre la línea de vista, a la profundidad del punto de referencia. */
  const syncTarget = (ref) => {
    const d = Math.max(depthOf(ref), getSize() * 1e-3);
    controls.target.copy(camera.position).addScaledVector(forward(), d);
  };
  const orbitBy = (dx, dy) => {
    const c = pivot || controls.target.clone();
    const h = stage.clientHeight || 1;
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const elev = Math.asin(THREE.MathUtils.clamp(forward().y, -1, 1));
    const lim = Math.PI / 2 - 0.01; // sin pasar por la vertical (el modelo no se da la vuelta)
    const pitch = THREE.MathUtils.clamp(elev - (2 * Math.PI * dy) / h, -lim, lim) - elev;
    const q = new THREE.Quaternion().setFromAxisAngle(right, pitch).premultiply(new THREE.Quaternion().setFromAxisAngle(UP, (-2 * Math.PI * dx) / h));
    camera.position.sub(c).applyQuaternion(q).add(c);
    camera.quaternion.premultiply(q);
    syncTarget(c);
    requestRender();
  };
  let panDepth = 1;
  const panBy = (dx, dy) => {
    const k = (2 * panDepth * Math.tan((camera.fov * Math.PI) / 360)) / (stage.clientHeight || 1);
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const move = right.multiplyScalar(-dx * k).addScaledVector(up, dy * k);
    camera.position.add(move);
    controls.target.add(move);
    requestRender();
  };
  /** Punto bajo el cursor: el del modelo o, si no hay nada, el de la línea del cursor a la profundidad del «target». */
  const pointUnder = (x, y) => {
    const hit = pickAt(x, y);
    if (hit) return hit.hit.point.clone();
    setRay(x, y);
    const d = Math.max(depthOf(controls.target), getSize() * 1e-3);
    const dir = raycaster.ray.direction;
    return camera.position.clone().addScaledVector(dir, d / Math.max(dir.dot(forward()), 1e-3));
  };
  let wheelRef = null, wheelAt = { t: -Infinity, x: 0, y: 0 };
  const zoomAt = (x, y, deltaY) => {
    const now = performance.now();
    // En una tanda seguida de la rueda el punto no cambia (y no se busca en el modelo en cada paso)
    if (pivot) wheelRef = pivot;
    else if (!wheelRef || now - wheelAt.t > 250 || Math.hypot(x - wheelAt.x, y - wheelAt.y) > 4) wheelRef = pointUnder(x, y);
    wheelAt = { t: now, x, y };
    const steps = THREE.MathUtils.clamp(deltaY / 100, -4, 4);
    const k = Math.pow(0.85, -steps); // < 1 acerca, > 1 aleja
    const p = wheelRef;
    if (k < 1 && camera.position.distanceTo(p) * k < getSize() * 2e-4) return;
    if (k > 1 && camera.position.distanceTo(p) * k > getSize() * 50) return;
    camera.position.sub(p).multiplyScalar(k).add(p);
    controls.target.sub(p).multiplyScalar(k).add(p);
    requestRender();
  };
  stage.addEventListener('wheel', (e) => {
    if (!e.target.closest('canvas')) return;
    e.preventDefault();
    e.stopPropagation(); // OrbitControls no recibe la rueda (escucha en el lienzo)
    stopAnim();
    closePop();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    zoomAt(e.clientX, e.clientY, dy);
  }, { capture: true, passive: false });

  let mdrag = null, lastMiddle = -Infinity;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || isPrecise()) return;
    if (e.button === 1) {
      e.preventDefault(); // sin el desplazamiento automático del navegador
      if (e.ctrlKey) return startPivotPick(e); // Ctrl (+ Mayús) + central: elegir el punto de giro, como en Navisworks
      const now = performance.now();
      if (now - lastMiddle < 350) {
        lastMiddle = -Infinity;
        return fit();
      }
      lastMiddle = now;
    }
    const mode = e.button === 1 ? (e.shiftKey ? 'orbit' : 'pan') : e.button === 2 ? 'pan' : e.button === 0 ? (e.shiftKey ? 'pan' : 'orbit') : null;
    if (!mode) return;
    stopAnim();
    if (mode === 'pan') panDepth = Math.max(depthOf(pointUnder(e.clientX, e.clientY)), getSize() * 1e-3);
    mdrag = { mode, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, started: false };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* el puntero ya no existe */
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!mdrag || e.pointerId !== mdrag.id) return;
    if (!mdrag.started) {
      if (Math.hypot(e.clientX - mdrag.x0, e.clientY - mdrag.y0) < 3) return;
      mdrag.started = true;
      controls.dispatchEvent({ type: 'start' }); // calidad básica: menos resolución mientras se mueve
      canvas.classList.add(mdrag.mode === 'pan' ? 'm3d-panning' : 'm3d-orbiting');
      if (mdrag.mode === 'orbit') {
        clearTimeout(pivotHide);
        pivotMark.position.copy(pivot || controls.target);
        pivotMark.visible = true;
      }
    }
    const dx = e.clientX - mdrag.x, dy = e.clientY - mdrag.y;
    mdrag.x = e.clientX;
    mdrag.y = e.clientY;
    if (mdrag.mode === 'orbit') orbitBy(dx, dy);
    else panBy(dx, dy);
  });
  // Ctrl + Mayús + botón central (Navisworks; también vale solo Ctrl): la esfera verde sigue al modelo bajo el cursor y,
  // al soltar, ese punto pasa a ser el punto de giro y de zoom
  let pivotPick = null, pickQueued = false, pivotHide = 0;
  function startPivotPick(e) {
    stopAnim();
    clearTimeout(pivotHide);
    pivotPick = { id: e.pointerId, x: e.clientX, y: e.clientY, point: null };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* el puntero ya no existe */
    }
    canvas.classList.add('m3d-picking');
    updatePivotPick();
  }
  function updatePivotPick() {
    pickQueued = false;
    if (!pivotPick) return;
    const hit = pickAt(pivotPick.x, pivotPick.y);
    pivotPick.point = hit ? hit.hit.point.clone() : null;
    pivotMark.visible = !!hit;
    if (hit) pivotMark.position.copy(hit.hit.point);
    requestRender();
  }
  canvas.addEventListener('pointermove', (e) => {
    if (!pivotPick || e.pointerId !== pivotPick.id) return;
    pivotPick.x = e.clientX;
    pivotPick.y = e.clientY;
    if (!pickQueued) {
      pickQueued = true;
      requestAnimationFrame(updatePivotPick); // una búsqueda por fotograma
    }
  });
  const endPivotPick = (e) => {
    if (!pivotPick || e.pointerId !== pivotPick.id) return;
    if (e.type === 'pointerup') {
      pivotPick.x = e.clientX;
      pivotPick.y = e.clientY;
      updatePivotPick();
      if (pivotPick.point) setPivot(pivotPick.point);
      else toast('Suelta sobre el modelo para fijar el punto de giro', 'info', { key: 'm3d-pivot', duration: 2200 });
    }
    pivotPick = null;
    canvas.classList.remove('m3d-picking');
    // La esfera se deja ver un momento en su sitio nuevo
    pivotHide = setTimeout(() => {
      if (mdrag?.mode === 'orbit') return;
      pivotMark.visible = false;
      requestRender();
    }, e.type === 'pointerup' && pivot ? 700 : 0);
  };
  canvas.addEventListener('pointerup', endPivotPick);
  canvas.addEventListener('pointercancel', endPivotPick);

  const endMouseDrag = (e) => {
    if (!mdrag || e.pointerId !== mdrag.id) return;
    if (mdrag.started) controls.dispatchEvent({ type: 'end' });
    canvas.classList.remove('m3d-panning', 'm3d-orbiting');
    mdrag = null;
    if (pivotMark.visible) {
      pivotMark.visible = false;
      requestRender();
    }
  };
  canvas.addEventListener('pointerup', endMouseDrag);
  canvas.addEventListener('pointercancel', endMouseDrag);
  canvas.addEventListener('auxclick', (e) => e.preventDefault());

  return { pivot: () => pivot, setPivot };
}
