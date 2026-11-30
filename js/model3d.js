// Visor de modelos 3D (nº 86): formatos abiertos que exportan Navisworks (FBX), Revit (IFC) y otros programas (GLB/glTF,
// OBJ). Navisworks guarda sus .nwd/.nwc en un formato cerrado: hay que exportarlos antes (Archivo › Exportar › FBX).
// three.js 0.170 y web-ifc 0.0.77 se descargan de jsDelivr solo al abrir el primer modelo (el SW los guarda para usarlos
// sin conexión). Todo ocurre en el teléfono: el archivo no sale del dispositivo.
//
// Vista: girar (1 dedo / botón izquierdo), desplazar (2 dedos / botón derecho), zoom (pellizco / rueda, hacia el punto),
// doble toque = centrar el giro en ese punto, toque = seleccionar un elemento (nombre, tipo y propiedades).
// Herramientas: ajustar, vistas (3D, planta, alzados, vistas guardadas, eje vertical), capas, plano de corte.

import { esc, toast, trackOverlay, modal, confirmDialog, logError, fmtSize } from './ui.js';
import { icon } from './icons.js';
import { db, uid, fileBlob, saveFile } from './db.js';
import { createMeasure, UNITS } from './measure3d.js';
import { maybeTutorial } from './tutorials.js';
import {
  FORMAT_LABEL, modelFormat, packOf, unpackModel, loadThree, libLoadMessage, releaseIfcApi, extractIfcProps,
  ifcTypeLabel, ifcVal, ifcIdAt, rebuildIfcBucket, parseModel, defaultLayers, nameOf, fmtNum,
} from './modelload.js';

// ---------- Calidad de imagen (nº 88) ----------
// Básico: para teléfonos sencillos (resolución 1×, materiales simples, baja aún más la resolución mientras se mueve).
// Medio: bordes suavizados y hasta 1,5× de resolución. Alto: resolución completa de la pantalla (hasta 3×), sombras y
// aristas dibujadas. «Automática» elige según la memoria, los núcleos y la tarjeta gráfica del dispositivo.
export const QUALITY = {
  basic: { label: 'Básico', ratio: 1, moveRatio: 0.6, aa: false, cheap: true, desc: 'Para teléfonos sencillos: menos resolución y movimiento fluido.' },
  medium: { label: 'Medio', ratio: 1.5, moveRatio: 1, aa: true, desc: 'Equilibrado: bordes suaves y buena resolución.' },
  high: { label: 'Alto', ratio: 3, moveRatio: null, aa: true, shadows: true, edges: true, desc: 'Máximo detalle: resolución completa, sombras y aristas. Para gama alta y PC.' },
};
const LS_QUALITY = 'obraplan.m3dQuality';
export function qualityPref() {
  try {
    const v = localStorage.getItem(LS_QUALITY);
    return QUALITY[v] ? v : 'auto';
  } catch {
    return 'auto';
  }
}
export function setQualityPref(v) {
  try {
    localStorage.setItem(LS_QUALITY, v);
  } catch {
    /* sin almacenamiento */
  }
}
/** Nivel recomendado para este dispositivo (memoria, núcleos y, si se conoce, la tarjeta gráfica). */
export function autoQuality(gpu = '') {
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  // Gráficas de gama de entrada conocidas (Mali antiguas, Adreno 3xx-5xx y 60x/61x, PowerVR antiguas)
  if (/Mali-(4|T6|T7|G3|G5[12])|Adreno \(TM\) [345]\d\d|Adreno \(TM\) 6[01]\d|PowerVR (SGX|Rogue GE)/i.test(gpu)) return 'basic';
  if (mem <= 3 || cores <= 4) return 'basic';
  if (mem >= 8 && cores >= 8) return 'high';
  return 'medium';
}

const STD_VIEWS = [
  { id: 'iso', label: 'Vista 3D', dir: [1, 0.8, 1] },
  { id: 'top', label: 'Planta (desde arriba)', dir: [0, 1, 0.0001] },
  { id: 'front', label: 'Alzado frontal', dir: [0, 0, 1] },
  { id: 'back', label: 'Alzado posterior', dir: [0, 0, -1] },
  { id: 'left', label: 'Alzado izquierdo', dir: [-1, 0, 0] },
  { id: 'right', label: 'Alzado derecho', dir: [1, 0, 0] },
];

/**
 * Abre el visor 3D a pantalla completa.
 * - `model`: documento del almacén `models` ({ id, name, format, fileId, size, views, upZ, thumbId }) o
 * - `blob` + `name`: un archivo suelto (p. ej. un adjunto del plano), sin vistas guardadas.
 * `canEdit`: permite guardar vistas y el eje vertical. Devuelve una promesa que se resuelve al cerrarlo.
 */
export function openModelViewer({ model = null, blob = null, name = '', canEdit = false, onChange } = {}) {
  const title = model?.name || name || 'Modelo 3D';
  const format = model?.format || modelFormat(name);
  const wrap = document.createElement('div');
  wrap.className = 'm3d';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', `Modelo 3D ${title}`);
  wrap.innerHTML = `
    <header class="m3d-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Cerrar el modelo">${icon('back')}</button>
      <div class="m3d-title"><strong>${esc(title)}</strong><small>${esc(FORMAT_LABEL[format] || '')}${model?.size ? ` · ${fmtSize(model.size)}` : ''}${model?.pack ? ' comprimido' : ''}</small></div>
      <button type="button" class="icon-btn" data-act="immersive" title="Ver solo el modelo (pantalla completa)" aria-label="Ver solo el modelo a pantalla completa">${icon('focus')}</button>
      <button type="button" class="icon-btn" data-act="help" aria-label="Cómo moverse por el modelo">${icon('info')}</button>
    </header>
    <button type="button" class="m3d-exit-immersive" data-act="immersive-off" title="Salir de la pantalla completa" aria-label="Salir de la pantalla completa">${icon('unfocus')}</button>
    <div class="m3d-stage">
      <div class="m3d-loading"><span class="m3d-spin"></span><span class="m3d-msg">Preparando el visor 3D...</span></div>
    </div>
    <nav class="m3d-rail" aria-label="Herramientas del modelo">
      <div class="m3d-rail-tools">
      <button type="button" class="m3d-tool" data-act="fit" title="Ajustar (F)" aria-label="Ajustar el modelo a la pantalla">${icon('fit')}</button>
      <button type="button" class="m3d-tool" data-pop="views" title="Vistas" aria-label="Vistas">${icon('views')}</button>
      <button type="button" class="m3d-tool" data-pop="layers" title="Capas" aria-label="Capas">${icon('layers')}</button>
      <button type="button" class="m3d-tool" data-pop="section" title="Plano de corte" aria-label="Plano de corte">${icon('section')}</button>
      <button type="button" class="m3d-tool" data-act="measure" title="Medir (M)" aria-label="Medir">${icon('ruler')}</button>
      <button type="button" class="m3d-tool" data-act="panel" title="Panel de propiedades (I)" aria-label="Panel de propiedades" aria-pressed="false">${icon('sidepanel')}</button>
      </div>
      <button type="button" class="m3d-tool m3d-rail-toggle" data-act="rail-toggle" aria-label="Plegar o desplegar las herramientas" aria-expanded="true">${icon('chevronDown')}</button>
    </nav>
    <div class="m3d-pop hidden" role="dialog"></div>
    <aside class="m3d-info hidden" aria-label="Propiedades">
      <div class="m3d-dock-grip" aria-hidden="true"></div>
      <div class="m3d-dock-head"><strong>Propiedades</strong>
        <button type="button" class="icon-btn icon-btn-sm m3d-info-x" data-info="panel-off" title="Ocultar el panel (I)" aria-label="Ocultar el panel de propiedades">✕</button></div>
      <div class="m3d-info-body" aria-live="polite"></div>
    </aside>
    <div class="m3d-hint hidden"></div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('m3d-open');

  // Teléfono (nº 101): la barra va abajo a la derecha como en los planos, empieza siempre plegada y se despliega hacia arriba
  const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
  if (isPhone) wrap.classList.add('phone');
  const railEl = wrap.querySelector('.m3d-rail');
  const railToggle = wrap.querySelector('[data-act=rail-toggle]');
  const setRailCollapsed = (c) => {
    railEl.classList.toggle('collapsed', c);
    railToggle.innerHTML = icon(c ? 'chevronUp' : 'chevronDown');
    railToggle.setAttribute('aria-expanded', String(!c));
    railToggle.title = c ? 'Mostrar las herramientas' : 'Plegar las herramientas';
  };
  try {
    if (isPhone && localStorage.getItem('obraplan.railPhoneOpen') !== '1') setRailCollapsed(true);
  } catch {
    /* sin almacenamiento */
  }
  railToggle.addEventListener('click', () => {
    const c = !railEl.classList.contains('collapsed');
    if (c) closePop();
    setRailCollapsed(c);
  });

  const stage = wrap.querySelector('.m3d-stage');
  const pop = wrap.querySelector('.m3d-pop');
  const info = wrap.querySelector('.m3d-info');
  const msg = (t) => (wrap.querySelector('.m3d-msg').textContent = t);
  let closed = false;
  let done;
  const finished = new Promise((r) => (done = r));
  let cleanup = () => {};

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    setImmersive(false);
    document.removeEventListener('fullscreenchange', onFullscreen);
    try {
      cleanup();
    } catch (e) {
      logError('Visor 3D: cerrar')(e);
    }
    document.body.classList.remove('m3d-open');
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 180);
    done();
  };
  trackOverlay(wrap, close);
  wrap.querySelector('[data-act=close]').addEventListener('click', close);

  // Teclado (PC): Esc cierra el menú/selección/visor; F ajusta
  let api = null;
  function onKey(e) {
    if (e.target.closest?.('input, textarea, select') || document.querySelector('.modal-backdrop, .tut-wrap')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (api?.measure.key(e)) return;
    if (api && (e.key === 'm' || e.key === 'M')) return api.toggleMeasure();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!pop.classList.contains('hidden')) return closePop();
      if (api?.cancelFacePick()) return;
      if (api?.selected()) return api.select(null);
      if (api?.pivot()) return api.clearPivot(); // primero se quita el punto de giro; un segundo Esc cierra
      if (immersive) return setImmersive(false);
      close();
    } else if (api && (e.key === 'f' || e.key === 'F')) {
      api.fit();
    } else if (api && (e.key === 'i' || e.key === 'I')) {
      api.togglePanel();
    }
  }
  document.addEventListener('keydown', onKey);

  // Solo el modelo (nº 113): sin la barra de título y, si el navegador lo permite, a pantalla completa (sin las barras del
  // teléfono). Quedan el 3D, sus herramientas y el panel de detalles. Se sale con el botón de la esquina, Esc o Atrás.
  let immersive = false;
  let ownFullscreen = false;
  function setImmersive(on) {
    if (on === immersive) return;
    immersive = on;
    wrap.classList.toggle('immersive', on);
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => (ownFullscreen = true)).catch(() => {});
    } else if (!on && ownFullscreen && document.fullscreenElement) {
      ownFullscreen = false;
      document.exitFullscreen?.().catch(() => {});
    }
  }
  function onFullscreen() {
    // Si el sistema sale de la pantalla completa (gesto Atrás, Esc), se vuelve a la vista normal
    if (!document.fullscreenElement && ownFullscreen) {
      ownFullscreen = false;
      setImmersive(false);
    }
  }
  document.addEventListener('fullscreenchange', onFullscreen);
  wrap.querySelector('[data-act=immersive]').addEventListener('click', () => setImmersive(true));
  wrap.querySelector('[data-act=immersive-off]').addEventListener('click', () => setImmersive(false));

  const closePop = () => {
    pop.classList.add('hidden');
    wrap.querySelectorAll('[data-pop]').forEach((b) => b.classList.remove('active'));
  };

  wrap.querySelector('[data-act=help]').addEventListener('click', () => showHelp());

  (async () => {
    let libs;
    try {
      libs = await loadThree();
    } catch (e) {
      // Fallo de red o bloqueo del sitio al descargar three.js: no es un error de la app.
      msg(libLoadMessage('el visor 3D'));
      wrap.querySelector('.m3d-spin')?.remove();
      return;
    }
    if (closed) return;
    msg('Leyendo el archivo...');
    let file = blob || (model ? await fileBlob(model.fileId) : null);
    const pack = model ? model.pack : packOf(name);
    if (file && pack) {
      msg('Descomprimiendo el modelo...');
      try {
        file = await unpackModel(file, pack);
      } catch (e) {
        logError('Visor 3D: descomprimir')(e);
        msg(e?.message || 'No se pudo descomprimir el modelo.');
        wrap.querySelector('.m3d-spin')?.remove();
        return;
      }
    }
    if (!file) {
      msg('El archivo del modelo no está disponible en este dispositivo.');
      wrap.querySelector('.m3d-spin')?.remove();
      return;
    }
    const buf = await file.arrayBuffer();
    if (closed) return;
    msg(format === 'ifc' ? 'Abriendo el IFC (la primera vez descarga el lector, ~1,5 MB)...' : 'Abriendo el modelo...');
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    let parsed;
    try {
      parsed = await parseModel(libs.THREE, format, buf);
    } catch (e) {
      if (e?.libLoad) {
        msg(libLoadMessage('el lector de IFC'));
        wrap.querySelector('.m3d-spin')?.remove();
        return;
      }
      logError('Visor 3D: abrir modelo')(e);
      msg(format === 'gltf'
        ? 'No se pudo abrir el glTF. Si usa archivos aparte (.bin, texturas), expórtalo como GLB (un solo archivo).'
        : `No se pudo abrir el modelo: ${e?.message || e}`);
      wrap.querySelector('.m3d-spin')?.remove();
      return;
    }
    if (closed) {
      parsed.ifc?.api?.CloseModel(parsed.ifc.modelID);
      return;
    }
    api = mountScene(libs, parsed);
    wrap.querySelector('.m3d-loading').remove();
    if (model && !model.thumbId && canEdit) api.saveThumb().catch(logError('Visor 3D: miniatura'));
    if (!localStorage.getItem('obraplan.m3dHint')) showHint();
  })();

  function showHint() {
    const touch = matchMedia('(pointer: coarse)').matches;
    const h = wrap.querySelector('.m3d-hint');
    h.innerHTML = touch
      ? '<strong>1 dedo</strong> girar · <strong>2 dedos</strong> mover y zoom · <strong>toque</strong> elegir · <strong>doble toque</strong> centrar'
      : '<strong>Rueda</strong> zoom · <strong>botón central</strong> mover · <strong>Mayús + central</strong> o <strong>arrastrar</strong> girar · <strong>clic</strong> elegir y girar alrededor';
    h.classList.remove('hidden');
    setTimeout(() => h.classList.add('hidden'), 6000);
    h.addEventListener('click', () => h.classList.add('hidden'));
    try {
      localStorage.setItem('obraplan.m3dHint', '1');
    } catch {
      /* sin almacenamiento */
    }
  }

  function showHelp() {
    modal({
      title: 'Moverse por el modelo',
      sheet: true,
      body: `
        <ul class="m3d-help">
          <li><strong>Girar</strong>: arrastra con un dedo. Ratón: <strong>Mayús + botón central</strong> (como Navisworks) o arrastrar con el izquierdo.</li>
          <li><strong>Mover</strong>: arrastra con dos dedos. Ratón: <strong>botón central</strong> (o el derecho).</li>
          <li><strong>Acercar</strong>: pellizca. Ratón: <strong>rueda</strong>, hacia el punto elegido o, si no hay, hacia el cursor.</li>
          <li><strong>Punto de giro</strong>: con el ratón, un clic en un elemento lo elige: se gira y se acerca alrededor de ese punto
            (punto verde). También <strong>Ctrl + Mayús + botón central</strong> (como Navisworks): arrastra hasta un punto del modelo y suelta
            para fijarlo sin elegir el elemento. Clic en el vacío o Esc lo quita. Doble clic con el botón central: ajustar todo.</li>
          <li><strong>Centrar</strong>: doble toque (o doble clic) sobre un elemento.</li>
          <li><strong>Elegir</strong>: un toque muestra el nombre, el tipo y las propiedades; puedes ocultarlo o aislarlo.</li>
          <li><strong>Panel de propiedades</strong>: el botón ▯ de la barra (tecla I) lo muestra a un lado, sin tapar el modelo, o lo apaga.
            En PC se ensancha arrastrando su borde.</li>
          <li><strong>Corte</strong>: secciona el modelo en planta o en alzado para ver el interior. Con <strong>Cara</strong> tocas (o haces clic en) una cara del modelo y el corte sale desde ella, paralelo; la barra lo desplaza.</li>
        </ul>
        <p class="muted small">Formatos: FBX (Navisworks: Archivo › Exportar › FBX), IFC (Revit: Archivo › Exportar › IFC), GLB y OBJ.
        Los archivos .nwd/.nwc de Navisworks son cerrados y no se pueden abrir directamente.</p>`,
    });
  }

  // ---------- Escena ----------
  function mountScene({ THREE, OrbitControls }, { root, ifc }) {
    // El suavizado de bordes se decide al crear el lienzo (no se puede cambiar después): según la calidad al abrir
    const startPref = qualityPref();
    const renderer = new THREE.WebGLRenderer({ antialias: startPref === 'auto' ? autoQuality() !== 'basic' : QUALITY[startPref].aa, alpha: true });
    let gpu = '';
    try {
      const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    } catch {
      /* sin información de la tarjeta gráfica */
    }
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(Math.min(dpr, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    stage.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 1000);
    // Luz de cielo + sol + contraluz: cada cara del modelo con un tono distinto (se leen las aristas sin dibujarlas)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x5d6470, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(0.5, 1, 0.75);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.7);
    fill.position.set(-0.8, 0.3, -0.6);
    scene.add(fill);
    const holder = new THREE.Group(); // gira el modelo si su eje vertical es Z
    holder.add(root);
    scene.add(holder);
    // Punto de giro (como la esfera verde de Navisworks): se ve mientras se gira con el ratón
    const pivotMark = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0x2fd27a, depthTest: false, transparent: true, opacity: 0.9 }));
    pivotMark.renderOrder = 999;
    pivotMark.visible = false;
    scene.add(pivotMark);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    // Con ratón la navegación es propia, al estilo Navisworks (ver «Ratón» más abajo); el táctil sigue con OrbitControls
    controls.mouseButtons = { LEFT: null, MIDDLE: null, RIGHT: null };

    let upZ = !!model?.upZ;
    holder.rotation.x = upZ ? -Math.PI / 2 : 0;

    // Render bajo demanda (no se dibuja si nada cambia: ahorra batería)
    let queued = false;
    let measureTool = null;
    const render = () => {
      queued = false;
      if (closed || renderer.getContext().isContextLost()) return; // ya cerrado (o el sistema retiró el contexto)
      const dist = camera.position.distanceTo(controls.target);
      camera.near = Math.max(size * 1e-5, dist * 0.002);
      camera.far = dist + size * 6;
      camera.updateProjectionMatrix();
      if (pivotMark.visible) pivotMark.scale.setScalar(camera.position.distanceTo(pivotMark.position) * 0.011);
      renderer.render(scene, camera);
      measureTool?.afterRender(); // cotas y lupa: justo después de dibujar (la lupa copia el lienzo)
    };
    const requestRender = () => {
      if (queued || closed) return;
      queued = true;
      requestAnimationFrame(render);
    };
    controls.addEventListener('change', requestRender);

    const resize = () => {
      const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      requestRender();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);

    // Tamaño y centro del modelo
    const box = new THREE.Box3();
    let size = 1;
    const measure = () => {
      holder.updateMatrixWorld(true);
      box.makeEmpty();
      root.traverseVisible((o) => {
        if (!o.isMesh || o.userData.isHighlight) return;
        const g = o.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        if (g.index && !g.index.count) return;
        box.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld));
      });
      if (box.isEmpty()) box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
      size = box.getSize(new THREE.Vector3()).length() || 1;
    };
    measure();

    // Movimiento suave de la cámara
    let anim = 0;
    const flyTo = (pos, target, ms = 420) => {
      cancelAnimationFrame(anim);
      const p0 = camera.position.clone(), t0 = controls.target.clone();
      const start = performance.now();
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const step = (now) => {
        const k = reduce ? 1 : Math.min(1, (now - start) / ms);
        const e = 1 - Math.pow(1 - k, 3);
        camera.position.lerpVectors(p0, pos, e);
        controls.target.lerpVectors(t0, target, e);
        controls.update();
        render();
        if (k < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    };
    const viewFrom = (dir, animate = true) => {
      measure();
      const center = box.getCenter(new THREE.Vector3());
      const radius = size / 2;
      const fov = (camera.fov * Math.PI) / 180;
      // Distancia de partida: la esfera que envuelve el modelo cabe seguro (pero en edificios alargados sobra mucho espacio)
      const hfov = 2 * Math.atan(Math.tan(fov / 2) * camera.aspect);
      let dist = radius / Math.sin(Math.min(fov, hfov) / 2);
      const d = new THREE.Vector3(...dir).normalize();
      // Ajuste fino: se acerca hasta que el modelo (una muestra de sus vértices; las esquinas de la caja sobran mucho en
      // edificios que no son un bloque) ocupa ~80 % de la pantalla. Vale para móvil y PC.
      const cam = camera.clone();
      const corners = fitSample();
      for (let k = 0; k < 4; k++) {
        cam.position.copy(center).addScaledVector(d, dist);
        cam.lookAt(center);
        cam.near = dist * 0.01;
        cam.far = dist + size * 2;
        cam.updateMatrixWorld();
        cam.updateProjectionMatrix();
        let m = 0;
        for (const c of corners) {
          const p = c.clone().project(cam);
          m = Math.max(m, Math.abs(p.x), Math.abs(p.y));
        }
        if (!(m > 0) || m > 0.995) break;
        dist = Math.max(dist * Math.min(1, m / 0.8 + 0.02), radius * 0.4);
      }
      const pos = center.clone().addScaledVector(d, dist);
      if (animate) flyTo(pos, center);
      else {
        camera.position.copy(pos);
        controls.target.copy(center);
        controls.update();
        requestRender();
      }
    };
    /** Hasta ~6.000 vértices repartidos por todo lo visible, en coordenadas del mundo. */
    function fitSample() {
      const meshes = [];
      let total = 0;
      root.traverseVisible((o) => {
        if (!o.isMesh || o.userData.isHighlight) return;
        const n = o.geometry.index ? o.geometry.index.count : o.geometry.getAttribute('position').count;
        if (!n) return;
        meshes.push([o, n]);
        total += n;
      });
      const step = Math.max(1, Math.floor(total / 6000));
      const out = [];
      for (const [o, n] of meshes) {
        o.updateMatrixWorld();
        const pos = o.geometry.getAttribute('position'), idx = o.geometry.index;
        for (let k = 0; k < n; k += step) out.push(new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(k) : k).applyMatrix4(o.matrixWorld));
      }
      if (!out.length) for (let i = 0; i < 8; i++) out.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
      return out;
    }
    const fit = () => {
      const dir = camera.position.clone().sub(controls.target);
      viewFrom(dir.lengthSq() > 0 ? dir.toArray() : STD_VIEWS[0].dir);
    };

    // ---------- Selección ----------
    const raycaster = new THREE.Raycaster();
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthTest: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const hlMeshes = [];
    const hiddenIfc = new Set(); // elementos IFC ocultos
    const hiddenObjs = new Set(); // mallas ocultas (otros formatos)
    let sel = null; // { key, kind: 'ifc'|'obj', id?, obj? }
    let pivot = null; // punto de giro y de zoom elegido con un clic del ratón
    let lastTap = { t: -Infinity, x: 0, y: 0 }; // para reconocer el doble toque

    const visibleChain = (o) => {
      for (let x = o; x; x = x.parent) if (!x.visible) return false;
      return true;
    };
    const setRay = (clientX, clientY) => {
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
    };
    const pickAt = (clientX, clientY) => {
      setRay(clientX, clientY);
      const hits = raycaster.intersectObject(root, true);
      for (const h of hits) {
        if (!h.object.isMesh || h.object.userData.isHighlight || !visibleChain(h.object)) continue;
        if (clip.on && clipPlane.distanceToPoint(h.point) < 0) continue; // parte cortada
        const b = h.object.userData.ifcBucket;
        if (b) {
          const id = ifcIdAt(b, h.faceIndex);
          if (id == null || hiddenIfc.has(id)) continue;
          return { hit: h, sel: { kind: 'ifc', id, key: `ifc:${id}` } };
        }
        return { hit: h, sel: { kind: 'obj', obj: h.object, key: h.object.uuid } };
      }
      return null;
    };

    const clearHighlight = () => {
      for (const m of hlMeshes.splice(0)) {
        m.parent?.remove(m);
        if (m.userData.ownGeometry) m.geometry.dispose();
      }
    };
    const highlight = (s) => {
      clearHighlight();
      if (s) hlMeshes.push(...buildHighlight(s, hlMat));
    };
    /** Mallas de resalte de un elemento (comparten la geometría; en IFC solo sus triángulos). */
    const buildHighlight = (s, mat) => {
      const out = [];
      if (s.kind === 'obj') {
        const m = new THREE.Mesh(s.obj.geometry, mat);
        m.userData.isHighlight = true;
        s.obj.add(m);
        return [m];
      }
      const byBucket = new Map();
      for (const p of ifc.elements.get(s.id)?.parts || []) {
        if (!byBucket.has(p.bucket)) byBucket.set(p.bucket, []);
        byBucket.get(p.bucket).push(p);
      }
      for (const [b, parts] of byBucket) {
        const n = parts.reduce((t, p) => t + p.count, 0);
        const idx = new Uint32Array(n);
        let o = 0;
        for (const p of parts) {
          idx.set(b.fullIndex.subarray(p.start, p.start + p.count), o);
          o += p.count;
        }
        const g = new THREE.BufferGeometry();
        const pos = b.mesh.geometry.getAttribute('position');
        g.setAttribute('position', pos);
        g.setIndex(new THREE.BufferAttribute(idx, 1));
        // La caja de la geometría compartida sería la de toda la malla: se calcula solo con los vértices del elemento
        const bb = new THREE.Box3(), v = new THREE.Vector3();
        for (let k = 0; k < idx.length; k++) bb.expandByPoint(v.fromBufferAttribute(pos, idx[k]));
        g.boundingBox = bb;
        g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
        const m = new THREE.Mesh(g, mat);
        m.userData.isHighlight = true;
        m.userData.ownGeometry = true;
        b.mesh.parent.add(m);
        out.push(m);
      }
      return out;
    };

    const objPath = (o) => {
      const names = [];
      for (let x = o.parent; x && x !== root; x = x.parent) if (nameOf(x)) names.unshift(nameOf(x));
      return names.join(' › ');
    };
    const objSize = (objs) => {
      const bb = new THREE.Box3();
      for (const o of objs) {
        o.updateMatrixWorld(true);
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        bb.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
      }
      const s = bb.getSize(new THREE.Vector3());
      return `${fmtNum(s.x)} × ${fmtNum(s.y)} × ${fmtNum(s.z)}${ifc ? ' m' : ''}`;
    };

    /** Propiedades leídas en el momento del lector IFC (mientras no se han extraído todas en segundo plano). */
    async function liveIfcInfo(id) {
      const { api: ia, modelID } = ifc;
      ifc.busy = (ifc.busy || 0) + 1; // mientras tanto no se cierra el lector
      try {
        const l = ia.GetLine(modelID, id, false) || {};
        const d = { attrs: { Name: ifcVal(l.Name), ObjectType: ifcVal(l.ObjectType), Tag: ifcVal(l.Tag), Description: ifcVal(l.Description), PredefinedType: ifcVal(l.PredefinedType), GlobalId: ifcVal(l.GlobalId) }, mats: [], psets: [] };
        try {
          // Materiales y propiedades del elemento y de su tipo (la API los da por separado)
          const mats = [...(await ia.properties.getMaterialsProperties(modelID, id, true)), ...(await ia.properties.getMaterialsProperties(modelID, id, true, true).catch(() => []))];
          d.mats = [...new Set(mats.map((m) => ifcVal(m?.Name)).filter(Boolean))];
        } catch {
          /* sin materiales */
        }
        try {
          const own = await ia.properties.getPropertySets(modelID, id, true);
          const fromType = await ia.properties.getPropertySets(modelID, id, true, true).catch(() => []);
          const seen = new Set();
          for (const ps of [...(own || []), ...(fromType || [])]) {
            if (!ps || seen.has(ps.expressID)) continue;
            seen.add(ps.expressID);
            const rows = (ps.HasProperties || ps.Quantities || [])
              .map((p) => [ifcVal(p?.Name), ifcVal(p?.NominalValue ?? p?.LengthValue ?? p?.AreaValue ?? p?.VolumeValue ?? p?.CountValue ?? p?.WeightValue ?? p?.TimeValue)])
              .filter(([k, v]) => k && v !== '');
            if (rows.length) d.psets.push({ title: ifcVal(ps.Name) || 'Propiedades', rows });
          }
        } catch (e) {
          logError('Visor 3D: propiedades IFC')(e);
        }
        return d;
      } finally {
        ifc.busy--;
      }
    }

    async function describe(s) {
      if (s.kind === 'obj') {
        const o = s.obj;
        const rows = [['Nombre', nameOf(o) || '(sin nombre)']];
        const path = objPath(o);
        if (path) rows.push(['Dentro de', path]);
        const mats = [].concat(o.material).map((m) => m?.name).filter(Boolean);
        if (mats.length) rows.push(['Material', mats.join(', ')]);
        rows.push(['Tamaño', objSize([o])]);
        for (const [k, v] of Object.entries(o.userData || {})) if (v != null && typeof v !== 'object' && !/^(layerName|count|name)$/.test(k)) rows.push([k, String(v)]);
        return { title: nameOf(o) || nameOf(o.parent) || 'Elemento', subtitle: path.split(' › ').pop() || '', sections: [{ title: '', rows }] };
      }
      const type = ifc.elements.get(s.id)?.type || '';
      const d = ifc.props?.get(s.id) || (await liveIfcInfo(s.id));
      const a = d.attrs;
      const base = [
        ['Nombre', a.Name],
        ['Tipo', a.ObjectType],
        ['Material', d.mats.join(', ')],
        ['Categoría IFC', `${ifcTypeLabel(type)} (${type})`],
        ['Marca', a.Tag],
        ['Descripción', a.Description],
        ['Tipo predefinido', a.PredefinedType],
        ['GlobalId', a.GlobalId],
        ['Tamaño', objSize(hlMeshes)],
      ].filter(([, v]) => v);
      const sections = [{ title: '', rows: base }, ...d.psets.map((p) => ({ title: p.title, rows: p.rows }))];
      return { title: a.Name || ifcTypeLabel(type), subtitle: ifcTypeLabel(type), sections };
    }

    let selToken = 0;
    const infoBody = info.querySelector('.m3d-info-body');
    const EMPTY_INFO = `<p class="m3d-info-empty">${matchMedia('(pointer: coarse)').matches ? 'Toca' : 'Haz clic en'} un elemento para ver sus propiedades.</p>`;
    async function select(s) {
      sel = s;
      highlight(s);
      requestRender();
      const tok = ++selToken;
      wrap.classList.toggle('has-sel', !!s);
      // ✕ del panel: con un elemento elegido cierra sus detalles (quita la selección); sin él, apaga el panel (nº 104)
      const x = info.querySelector('.m3d-info-x');
      x.dataset.info = s ? 'close' : 'panel-off';
      x.title = s ? 'Cerrar los detalles (Esc)' : 'Ocultar el panel (I)';
      x.setAttribute('aria-label', s ? 'Cerrar los detalles del elemento' : 'Ocultar el panel de propiedades');
      if (!s) {
        setPivot(null);
        infoBody.innerHTML = EMPTY_INFO;
        return;
      }
      if (!panelOn) return; // panel apagado: solo se resalta
      infoBody.innerHTML = '<p class="muted small">Leyendo propiedades...</p>';
      const d = await describe(s);
      if (tok !== selToken) return;
      infoBody.innerHTML = `
        <div class="m3d-info-head">
          <div><strong>${esc(d.title)}</strong>${d.subtitle ? `<small>${esc(d.subtitle)}</small>` : ''}</div>
        </div>
        <div class="m3d-props">
          ${d.sections.map((sec) => `
            ${sec.title ? `<h4>${esc(sec.title)}</h4>` : ''}
            <dl>${sec.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`).join('')}
        </div>
        <div class="m3d-info-actions">
          <button type="button" class="btn btn-sm" data-info="focus">Centrar</button>
          <button type="button" class="btn btn-sm" data-info="hide">Ocultar</button>
          <button type="button" class="btn btn-sm" data-info="isolate">Aislar</button>
          ${hiddenIfc.size || hiddenObjs.size ? '<button type="button" class="btn btn-sm" data-info="showall" aria-label="Mostrar todo"><span class="lbl-long">Mostrar todo</span><span class="lbl-short">Todo</span></button>' : ''}
        </div>`;
    }

    // Panel de propiedades fijo a un lado (no tapa el modelo: el 3D se estrecha); se enciende y apaga
    const PANEL_KEY = 'obraplan.m3dPanel', DOCK_W_KEY = 'obraplan.m3dDockW';
    let panelOn = localStorage.getItem(PANEL_KEY) !== '0';
    const panelBtn = wrap.querySelector('[data-act=panel]');
    const savedW = Number(localStorage.getItem(DOCK_W_KEY));
    if (savedW) wrap.style.setProperty('--dock-w', `${savedW}px`);
    function setPanel(on, save = true) {
      panelOn = on;
      wrap.classList.toggle('docked', on);
      info.classList.toggle('hidden', !on);
      panelBtn.classList.toggle('active', on);
      panelBtn.setAttribute('aria-pressed', String(on));
      if (save) {
        try {
          localStorage.setItem(PANEL_KEY, on ? '1' : '0');
        } catch {
          /* sin almacenamiento */
        }
      }
      if (on) select(sel);
    }
    const togglePanel = () => {
      setPanel(!panelOn);
      toast(panelOn ? 'Panel de propiedades encendido' : 'Panel de propiedades apagado: al elegir un elemento solo se resalta', 'info', { key: 'm3d-panel', duration: 2200 });
    };
    panelBtn.addEventListener('click', togglePanel);
    infoBody.innerHTML = EMPTY_INFO;
    setPanel(panelOn, false);
    // Ancho del panel: arrastrando su borde (PC)
    wrap.querySelector('.m3d-dock-grip').addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const grip = e.currentTarget;
      grip.setPointerCapture(e.pointerId);
      grip.classList.add('dragging');
      const right = wrap.getBoundingClientRect().right;
      let w = 0;
      const move = (ev) => {
        w = Math.round(Math.min(Math.max(right - ev.clientX, 260), Math.min(640, wrap.clientWidth * 0.6)));
        wrap.style.setProperty('--dock-w', `${w}px`);
      };
      const up = () => {
        grip.classList.remove('dragging');
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        if (w) {
          try {
            localStorage.setItem(DOCK_W_KEY, String(w));
          } catch {
            /* sin almacenamiento */
          }
        }
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    info.addEventListener('click', (e) => {
      lastTap.t = -Infinity; // el siguiente toque en el modelo no cuenta como doble toque
      const act = e.target.closest('[data-info]')?.dataset.info;
      if (!act) return;
      if (act === 'panel-off') togglePanel();
      else if (act === 'close') select(null);
      else if (act === 'focus') focusOn(hlMeshes);
      else if (act === 'hide') {
        hideSel([sel]);
        select(null);
        toast('Elemento oculto', 'info', { key: 'm3d-hide', action: { label: 'Mostrar todo', run: showAll } });
      } else if (act === 'isolate') isolate(sel);
      else if (act === 'showall') showAll();
    });

    const meshesOf = () => {
      const out = [];
      root.traverse((o) => o.isMesh && !o.userData.isHighlight && out.push(o));
      return out;
    };
    function applyIfcHidden() {
      const touched = new Set();
      for (const el of ifc.elements.values()) for (const p of el.parts) touched.add(p.bucket);
      for (const b of touched) if (b.mesh) {
        rebuildIfcBucket(THREE, b, hiddenIfc);
        if (b.mesh.userData.edges) addEdges(b.mesh); // las aristas de lo oculto también se van
      }
    }
    function hideSel(list) {
      for (const s of list) {
        if (s.kind === 'ifc') hiddenIfc.add(s.id);
        else {
          s.obj.visible = false;
          hiddenObjs.add(s.obj);
        }
      }
      if (ifc) applyIfcHidden();
      requestRender();
    }
    function isolate(s) {
      if (s.kind === 'ifc') {
        for (const id of ifc.elements.keys()) if (id !== s.id) hiddenIfc.add(id);
        applyIfcHidden();
      } else {
        for (const m of meshesOf()) if (m !== s.obj) {
          m.visible = false;
          hiddenObjs.add(m);
        }
        // Los grupos que contienen la malla deben verse
        for (let x = s.obj; x; x = x.parent) x.visible = true;
      }
      select(s);
      focusOn(hlMeshes);
      toast('Elemento aislado', 'info', { key: 'm3d-hide', action: { label: 'Mostrar todo', run: showAll } });
    }
    function showAll() {
      hiddenIfc.clear();
      for (const o of hiddenObjs) o.visible = true;
      hiddenObjs.clear();
      if (ifc) applyIfcHidden();
      if (sel) select(sel);
      requestRender();
    }
    function focusOn(objs) {
      const bb = new THREE.Box3();
      for (const o of objs) {
        o.updateMatrixWorld(true);
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        bb.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
      }
      if (bb.isEmpty()) return;
      const c = bb.getCenter(new THREE.Vector3());
      const r = Math.max(bb.getSize(new THREE.Vector3()).length() / 2, size * 0.01);
      const dir = camera.position.clone().sub(controls.target).normalize();
      const fov = (camera.fov * Math.PI) / 180;
      flyTo(c.clone().addScaledVector(dir, (r / Math.sin(Math.min(fov, fov * camera.aspect) / 2)) * 1.3), c);
    }

    // Toque = elegir; doble toque = centrar el giro en ese punto
    const canvas = renderer.domElement;
    let down = null;
    let touches = 0;
    // Medir con el dedo: mantener pulsado sin moverse → retícula por encima del dedo con lupa (se coloca al soltar)
    let pressTimer = 0, precise = false;
    const endPrecise = (commit) => {
      clearTimeout(pressTimer);
      if (!precise) return false;
      precise = false;
      controls.enabled = true;
      measureTool.preciseEnd(commit);
      return true;
    };
    canvas.addEventListener('pointerdown', (e) => {
      touches++;
      closePop();
      down = touches === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
      clearTimeout(pressTimer);
      if (measureTool.active() && e.pointerType === 'touch' && touches === 1) {
        pressTimer = setTimeout(() => {
          if (!down || touches !== 1) return;
          precise = true;
          controls.enabled = false; // el dedo ya no gira el modelo: mueve la retícula
          navigator.vibrate?.(12);
          measureTool.preciseMove(down.x, down.y);
        }, 380);
      } else if (touches > 1) endPrecise(false);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (precise) return measureTool.preciseMove(e.clientX, e.clientY);
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) clearTimeout(pressTimer);
      if (measureTool.active() && e.pointerType !== 'touch' && !e.buttons) measureTool.hover(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointerleave', () => measureTool.active() && measureTool.leave());
    const endPointer = (e) => {
      touches = Math.max(0, touches - 1);
      if (endPrecise(e.type !== 'pointercancel')) return (down = null);
      if (!down || e.type === 'pointercancel') return (down = null);
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const long = performance.now() - down.t > 600;
      down = null;
      if (moved > 8 || long || e.button > 0) return;
      if (facePick) return pickFace(e.clientX, e.clientY);
      if (measureTool.active()) return measureTool.tap(e.clientX, e.clientY);
      const now = performance.now();
      const dbl = now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
      lastTap = { t: now, x: e.clientX, y: e.clientY };
      const hit = pickAt(e.clientX, e.clientY);
      if (dbl) {
        if (hit) {
          const offset = camera.position.clone().sub(controls.target);
          flyTo(hit.hit.point.clone().add(offset.multiplyScalar(0.6)), hit.hit.point.clone());
        }
        return;
      }
      // Con ratón, el clic en un elemento lo elige y fija el punto de giro y de zoom (otro clic en él: nuevo punto)
      const mouse = e.pointerType === 'mouse';
      const next = hit ? (!mouse && sel?.key === hit.sel.key ? null : hit.sel) : null;
      select(next);
      if (next && mouse) setPivot(hit.hit.point);
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---------- Ratón al estilo Navisworks ----------
    // Rueda = acercar/alejar (hacia el punto de giro elegido o, si no hay, hacia el cursor) · botón central = mover ·
    // Mayús + central o botón izquierdo = girar alrededor del punto de giro · botón derecho = mover · doble clic central = ajustar
    const UP = new THREE.Vector3(0, 1, 0);
    function setPivot(p) {
      pivot = p ? p.clone() : null;
    }
    const forward = () => camera.getWorldDirection(new THREE.Vector3());
    const depthOf = (p) => p.clone().sub(camera.position).dot(forward());
    /** OrbitControls mira a su «target»: se deja sobre la línea de vista, a la profundidad del punto de referencia. */
    const syncTarget = (ref) => {
      const d = Math.max(depthOf(ref), size * 1e-3);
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
      const d = Math.max(depthOf(controls.target), size * 1e-3);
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
      if (k < 1 && camera.position.distanceTo(p) * k < size * 2e-4) return;
      if (k > 1 && camera.position.distanceTo(p) * k > size * 50) return;
      camera.position.sub(p).multiplyScalar(k).add(p);
      controls.target.sub(p).multiplyScalar(k).add(p);
      requestRender();
    };
    stage.addEventListener('wheel', (e) => {
      if (!e.target.closest('canvas')) return;
      e.preventDefault();
      e.stopPropagation(); // OrbitControls no recibe la rueda (escucha en el lienzo)
      cancelAnimationFrame(anim);
      closePop();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      zoomAt(e.clientX, e.clientY, dy);
    }, { capture: true, passive: false });

    let mdrag = null, lastMiddle = -Infinity;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || precise) return;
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
      cancelAnimationFrame(anim);
      if (mode === 'pan') panDepth = Math.max(depthOf(pointUnder(e.clientX, e.clientY)), size * 1e-3);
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
      cancelAnimationFrame(anim);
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

    // ---------- Plano de corte ----------
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    const clip = { on: false, axis: 'y', value: 0.5, flip: false };
    const AXES = { y: { label: 'Horizontal (planta)', v: [0, 1, 0] }, x: { label: 'Vertical X', v: [1, 0, 0] }, z: { label: 'Vertical Z', v: [0, 0, 1] } };
    const applyClip = () => {
      if (!clip.on) {
        renderer.clippingPlanes = [];
        requestRender();
        return;
      }
      measure();
      const n = clip.axis === 'face' && clip.n ? new THREE.Vector3(...clip.n) : new THREE.Vector3(...AXES[clip.axis === 'face' ? 'y' : clip.axis].v);
      const [lo, hi] = spanOn(n);
      const at = lo + (hi - lo) * clip.value;
      // Se ve lo que queda por debajo / detrás del plano (o lo contrario con «Invertir»)
      const normal = clip.flip ? n : n.clone().negate();
      clipPlane.normal.copy(normal);
      clipPlane.constant = clip.flip ? -at : at;
      renderer.clippingPlanes = [clipPlane];
      requestRender();
    };

    /** Extensión del modelo a lo largo de una dirección (las 8 esquinas de la caja proyectadas). */
    function spanOn(n) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 8; i++) {
        const d = (i & 1 ? box.max.x : box.min.x) * n.x + (i & 2 ? box.max.y : box.min.y) * n.y + (i & 4 ? box.max.z : box.min.z) * n.z;
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      return hi - lo < 1e-9 ? [lo - 0.5, hi + 0.5] : [lo, hi];
    }
    // Corte desde una cara (nº 100): se toca/hace clic en una cara y el plano se pone sobre ella, paralelo; se quita lo que
    // queda delante de la cara (del lado que se ve) y la barra lo desplaza en paralelo
    let facePick = false, faceToast = null;
    function startFacePick() {
      closePop();
      if (measureTool.active()) toggleMeasure();
      facePick = true;
      canvas.classList.add('m3d-picking');
      const touch = matchMedia('(pointer: coarse)').matches;
      faceToast = toast(`${touch ? 'Toca' : 'Haz clic en'} una cara del modelo para cortar desde ella`, 'info', {
        key: 'm3d-face', duration: 8000, action: { label: 'Cancelar', run: () => cancelFacePick() },
      });
    }
    function cancelFacePick() {
      if (!facePick) return false;
      facePick = false;
      canvas.classList.remove('m3d-picking');
      faceToast?.dismiss(0);
      faceToast = null;
      return true;
    }
    function pickFace(x, y) {
      const hit = pickAt(x, y);
      if (!hit?.hit.face) {
        faceToast = toast('Ahí no hay ninguna cara: toca sobre el modelo', 'warn', { key: 'm3d-face', duration: 8000, action: { label: 'Cancelar', run: () => cancelFacePick() } });
        return;
      }
      cancelFacePick();
      const h = hit.hit;
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
      if (n.dot(camera.position.clone().sub(h.point)) < 0) n.negate(); // la cara que se ve (las mallas son de dos caras)
      measure();
      const [lo, hi] = spanOn(n);
      // Un pelo por delante de la cara: la cara elegida se sigue viendo
      const at = h.point.dot(n) + (hi - lo) * 1e-4;
      Object.assign(clip, { on: true, axis: 'face', n: n.toArray(), value: Math.min(1, Math.max(0, (at - lo) / (hi - lo))), flip: false });
      applyClip();
      toast('Corte en la cara elegida: ajústalo con la barra del menú de corte', 'ok', { key: 'm3d-face-ok', duration: 3000 });
      const btn = wrap.querySelector('[data-pop=section]');
      openPop('section', btn);
    }

    // ---------- Menús ----------
    const views = () => (model?.views || []);
    const openPop = (kind, btn) => {
      const wasOpen = !pop.classList.contains('hidden') && pop.dataset.kind === kind;
      closePop();
      if (wasOpen) return;
      pop.dataset.kind = kind;
      btn.classList.add('active');
      drawPop(kind);
      pop.classList.remove('hidden');
    };
    function drawPop(kind) {
      if (kind === 'views') {
        pop.innerHTML = `
          <h3 class="pop-title">Vistas</h3>
          ${STD_VIEWS.map((v) => `<button type="button" class="m3d-row" data-view="${v.id}">${esc(v.label)}</button>`).join('')}
          ${views().length ? '<h3 class="pop-title">Guardadas</h3>' : ''}
          ${views().map((v) => `<div class="m3d-row-wrap"><button type="button" class="m3d-row" data-saved="${esc(v.id)}">${esc(v.name)}</button>${canEdit ? `<button type="button" class="icon-btn icon-btn-sm" data-delview="${esc(v.id)}" aria-label="Eliminar la vista ${esc(v.name)}">✕</button>` : ''}</div>`).join('')}
          ${model && canEdit ? '<button type="button" class="m3d-row m3d-add" data-saveview>＋ Guardar la vista actual</button>' : ''}
          <h3 class="pop-title">Eje vertical del modelo</h3>
          <div class="seg-toggle m3d-seg"><button type="button" data-up="y" class="${upZ ? '' : 'active'}">Y arriba</button><button type="button" data-up="z" class="${upZ ? 'active' : ''}">Z arriba</button></div>
          <p class="muted small">Si el modelo sale tumbado, cambia el eje.</p>
          <h3 class="pop-title">Calidad de imagen</h3>
          <div class="seg-toggle m3d-seg m3d-quality">${Object.entries(QUALITY).map(([k, q]) => `<button type="button" data-quality="${k}" class="${quality.level === k ? 'active' : ''}">${q.label}</button>`).join('')}</div>
          <label class="m3d-switch m3d-qauto"><input type="checkbox" data-qauto ${quality.pref === 'auto' ? 'checked' : ''} /> <span>Automática <small class="muted">(recomendada aquí: ${QUALITY[quality.auto].label})</small></span></label>
          <p class="muted small">${esc(QUALITY[quality.level].desc)}${QUALITY[quality.level].aa && !renderer.getContextAttributes()?.antialias ? ' Los bordes suaves se activan al volver a abrir el modelo.' : ''}</p>`;
      } else if (kind === 'layers') {
        const layers = ifc ? root.children : defaultLayers(root);
        pop.innerHTML = `
          <h3 class="pop-title">Capas <small>(${layers.length})</small></h3>
          <div class="m3d-layer-actions"><button type="button" class="btn btn-sm" data-layers="all">Mostrar todas</button><button type="button" class="btn btn-sm" data-layers="none">Ocultar todas</button></div>
          <div class="m3d-layers">
            ${layers.map((l, i) => `
              <label class="m3d-layer"><input type="checkbox" data-layer="${i}" ${l.visible ? 'checked' : ''} />
                <span>${esc(l.userData.layerName || l.name || `Capa ${i + 1}`)}</span><small>${l.userData.count || ''}</small></label>`).join('')}
          </div>
          ${hiddenIfc.size || hiddenObjs.size ? '<button type="button" class="m3d-row" data-showall>Mostrar los elementos ocultos</button>' : ''}`;
        pop._layers = layers;
      } else if (kind === 'section') {
        pop.innerHTML = `
          <h3 class="pop-title">Plano de corte</h3>
          <label class="m3d-switch"><input type="checkbox" data-clip-on ${clip.on ? 'checked' : ''} /> <span>Cortar el modelo</span></label>
          <div class="seg-toggle m3d-seg">${Object.entries(AXES).map(([k, a]) => `<button type="button" data-axis="${k}" class="${clip.axis === k ? 'active' : ''}">${k === 'y' ? 'Planta' : `Alzado ${k.toUpperCase()}`}</button>`).join('')}<button type="button" data-face-pick class="${clip.axis === 'face' ? 'active' : ''}" title="Cortar desde una cara del modelo">Cara</button></div>
          <input type="range" min="0" max="1000" value="${Math.round(clip.value * 1000)}" data-clip-val aria-label="Posición del corte" />
          <button type="button" class="m3d-row" data-clip-flip>⇅ Ver el otro lado</button>
          ${clip.axis === 'face' ? '<button type="button" class="m3d-row" data-face-pick>◎ Elegir otra cara</button>' : ''}
          <p class="muted small">${clip.axis === 'face'
            ? 'Desde la cara elegida: mueve la barra para desplazar el corte en paralelo a ella.'
            : `${esc(AXES[clip.axis].label)}: mueve la barra para recorrer el modelo. Con <b>Cara</b> eliges una cara del modelo y el corte sale desde ella.`}</p>`;
      }
    }
    wrap.querySelectorAll('[data-pop]').forEach((b) => b.addEventListener('click', () => openPop(b.dataset.pop, b)));
    wrap.querySelector('[data-act=fit]').addEventListener('click', () => {
      closePop();
      fit();
    });
    pop.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.view) {
        viewFrom(STD_VIEWS.find((v) => v.id === t.dataset.view).dir);
        closePop();
      } else if (t.dataset.saved) {
        const v = views().find((x) => x.id === t.dataset.saved);
        if (!v) return;
        if (v.clip) Object.assign(clip, v.clip);
        else clip.on = false;
        applyClip();
        measureTool.restore(v.measures || []);
        flyTo(new THREE.Vector3(...v.pos), new THREE.Vector3(...v.target));
        closePop();
      } else if (t.dataset.delview) {
        if (!(await confirmDialog('¿Eliminar esta vista guardada?'))) return;
        model.views = views().filter((x) => x.id !== t.dataset.delview);
        await db.put('models', model);
        onChange?.();
        drawPop('views');
      } else if ('saveview' in t.dataset) {
        closePop();
        modal({
          title: 'Guardar la vista',
          sheet: true,
          body: '<label class="field"><span>Nombre *</span><input name="name" required maxlength="60" placeholder="p. ej. Sala de máquinas" /></label><p class="muted small">Guarda la posición de la cámara, el corte y las mediciones.</p>',
          submitLabel: 'Guardar',
          onSubmit: async (v) => {
            const measures = measureTool.serialize();
            model.views = [...views(), { id: uid(), name: v.name.trim(), pos: camera.position.toArray(), target: controls.target.toArray(), clip: clip.on ? { ...clip } : null, ...(measures.length ? { measures } : {}) }];
            await db.put('models', model);
            onChange?.();
            toast(`Vista «${v.name.trim()}» guardada`);
          },
        });
      } else if (t.dataset.up) {
        upZ = t.dataset.up === 'z';
        holder.rotation.x = upZ ? -Math.PI / 2 : 0;
        if (model && canEdit && !!model.upZ !== upZ) {
          model.upZ = upZ;
          await db.put('models', model);
          onChange?.();
        }
        viewFrom(STD_VIEWS[0].dir);
        applyClip();
        applyQuality(quality.level);
        drawPop('views');
      } else if (t.dataset.quality) {
        quality.pref = t.dataset.quality;
        setQualityPref(quality.pref);
        applyQuality(t.dataset.quality);
        drawPop('views');
      } else if (t.dataset.layers) {
        for (const l of pop._layers) l.visible = t.dataset.layers === 'all';
        requestRender();
        drawPop('layers');
      } else if ('showall' in t.dataset) {
        showAll();
        drawPop('layers');
      } else if (t.dataset.axis) {
        clip.axis = t.dataset.axis;
        clip.on = true;
        applyClip();
        drawPop('section');
      } else if ('facePick' in t.dataset) {
        startFacePick();
      } else if ('clipFlip' in t.dataset) {
        clip.flip = !clip.flip;
        clip.on = true;
        applyClip();
        drawPop('section');
      }
    });
    pop.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.layer != null) {
        pop._layers[+t.dataset.layer].visible = t.checked;
        if (sel && !t.checked) select(null);
        requestRender();
      } else if ('clipOn' in t.dataset) {
        clip.on = t.checked;
        applyClip();
      } else if ('qauto' in t.dataset) {
        quality.pref = t.checked ? 'auto' : quality.level;
        setQualityPref(quality.pref);
        applyQuality(t.checked ? quality.auto : quality.level);
        drawPop('views');
      }
    });
    pop.addEventListener('input', (e) => {
      if (!('clipVal' in e.target.dataset)) return;
      clip.value = +e.target.value / 1000;
      if (!clip.on) {
        clip.on = true;
        pop.querySelector('[data-clip-on]').checked = true;
      }
      applyClip();
    });

    // ---------- Mediciones (measure3d.js) ----------
    const vtmp = new THREE.Vector3();
    const coordInv = ifc ? new THREE.Matrix4().fromArray(ifc.api.GetCoordinationMatrix(ifc.modelID)).invert() : null;
    const markMat = new THREE.MeshBasicMaterial({ color: 0x1fb6ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    let markMeshes = [];
    const worldTri = (o, ia, ib, ic) => {
      const pos = o.geometry.getAttribute('position');
      return [ia, ib, ic].map((i) => vtmp.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).toArray());
    };
    /** Triángulos (índices de vértices) donde buscar vecinos: los del elemento IFC o los de la malla. */
    const triSource = (o, faceIndex) => {
      const b = o.userData.ifcBucket;
      if (b) {
        const id = ifcIdAt(b, faceIndex);
        const parts = (ifc.elements.get(id)?.parts || []).filter((p) => p.bucket === b);
        return { n: parts.reduce((t, p) => t + p.count / 3, 0), each(cb) {
          for (const p of parts) for (let k = p.start; k < p.start + p.count; k += 3) cb(b.fullIndex[k], b.fullIndex[k + 1], b.fullIndex[k + 2]);
        } };
      }
      const g = o.geometry, idx = g.index, n = (idx ? idx.count : g.getAttribute('position').count) / 3;
      return { n, each(cb) {
        for (let t = 0; t < n; t++) cb(idx ? idx.getX(t * 3) : t * 3, idx ? idx.getX(t * 3 + 1) : t * 3 + 1, idx ? idx.getX(t * 3 + 2) : t * 3 + 2);
      } };
    };
    const edgeCache = new Map();
    const featureEdgesLocal = (o, face, faceIndex) => {
      const key = `${o.uuid}:${face.a}:${face.b}:${face.c}`;
      if (edgeCache.has(key)) return edgeCache.get(key);
      const pos = o.geometry.getAttribute('position');
      const P = (i) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const same = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 < 1e-12;
      const nrm = (a, b, c) => {
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...n) || 1;
        return n.map((x) => x / l);
      };
      const T = [P(face.a), P(face.b), P(face.c)];
      const nH = nrm(...T);
      const edges = [[T[0], T[1]], [T[1], T[2]], [T[2], T[0]]];
      const src = triSource(o, faceIndex);
      let out = edges;
      if (src.n < 80000) {
        const flat = edges.map(() => false); // arista entre dos triángulos de la misma cara plana → no es arista real
        src.each((ia, ib, ic) => {
          const V = [P(ia), P(ib), P(ic)];
          if (V.every((v, i) => same(v, T[i]))) return;
          edges.forEach(([a, b], e) => {
            if (flat[e]) return;
            const hasA = V.some((v) => same(v, a)), hasB = V.some((v) => same(v, b));
            if (hasA && hasB) {
              const n = nrm(...V);
              if (Math.abs(n[0] * nH[0] + n[1] * nH[1] + n[2] * nH[2]) > 0.985) flat[e] = true;
            }
          });
        });
        out = edges.filter((_, e) => !flat[e]);
      }
      edgeCache.set(key, out);
      return out;
    };
    const elementName = (s) => (s.kind === 'ifc'
      ? (ifc.props ? ifc.props.get(s.id)?.attrs.Name : ifcVal(ifc.api.GetLine(ifc.modelID, s.id, false)?.Name)) || ifcTypeLabel(ifc.elements.get(s.id)?.type)
      : nameOf(s.obj) || 'Objeto');
    measureTool = createMeasure({
      THREE, stage, canvas, camera, requestRender,
      pick(cx, cy) {
        setRay(cx, cy);
        for (const h of raycaster.intersectObject(root, true)) {
          if (!h.object.isMesh || h.object.userData.isHighlight || !visibleChain(h.object)) continue;
          if (clip.on && clipPlane.distanceToPoint(h.point) < 0) continue;
          const b = h.object.userData.ifcBucket;
          let s;
          if (b) {
            const id = ifcIdAt(b, h.faceIndex);
            if (id == null || hiddenIfc.has(id)) continue;
            s = { kind: 'ifc', id, key: `ifc:${id}` };
          } else s = { kind: 'obj', obj: h.object, key: h.object.uuid };
          const o = h.object;
          o.updateMatrixWorld();
          const n = h.face.normal.clone().transformDirection(o.matrixWorld).toArray();
          return { point: h.point.toArray(), normal: n, tri: worldTri(o, h.face.a, h.face.b, h.face.c), object: o, face: h.face, faceIndex: h.faceIndex, sel: s };
        }
        return null;
      },
      ray(cx, cy) {
        setRay(cx, cy);
        const o = raycaster.ray.origin;
        return [o.toArray(), o.clone().addScaledVector(raycaster.ray.direction, size * 20).toArray()];
      },
      featureEdges(hit) {
        return featureEdgesLocal(hit.object, hit.face, hit.faceIndex).map(([a, b]) => [
          vtmp.set(...a).applyMatrix4(hit.object.matrixWorld).toArray(), vtmp.set(...b).applyMatrix4(hit.object.matrixWorld).toArray()]);
      },
      trianglesOf(s) {
        const out = [];
        const v = new THREE.Vector3();
        const pushTri = (o, pos, ia, ib, ic) => {
          for (const i of [ia, ib, ic]) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            out.push(v.x, v.y, v.z);
          }
        };
        if (s.kind === 'ifc') {
          for (const p of ifc.elements.get(s.id)?.parts || []) {
            const o = p.bucket.mesh, pos = o.geometry.getAttribute('position'), fi = p.bucket.fullIndex;
            o.updateMatrixWorld();
            for (let k = p.start; k < p.start + p.count; k += 3) pushTri(o, pos, fi[k], fi[k + 1], fi[k + 2]);
          }
        } else {
          const o = s.obj, pos = o.geometry.getAttribute('position');
          o.updateMatrixWorld();
          triSource(o, 0).each((a, b, c) => pushTri(o, pos, a, b, c));
        }
        return new Float64Array(out);
      },
      mark(sels) {
        for (const m of markMeshes) {
          m.parent?.remove(m);
          if (m.userData.ownGeometry) m.geometry.dispose();
        }
        markMeshes = sels.flatMap((x) => buildHighlight(x, markMat));
        requestRender();
      },
      nameOf: elementName,
      toNative: (p) => holder.worldToLocal(vtmp.set(...p)).toArray(),
      fromNative: (p) => holder.localToWorld(vtmp.set(...p)).toArray(),
      // Coordenadas «de obra»: X, Y en planta y Z hacia arriba (en IFC, las del archivo original)
      toDisplay(p) {
        const n = holder.worldToLocal(vtmp.set(...p));
        if (coordInv) n.applyMatrix4(coordInv);
        return upZ ? [n.x, n.y, n.z] : [n.x, -n.z, n.y];
      },
      axisDir(axis) {
        const d = upZ ? { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis] : { x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] }[axis];
        return vtmp.set(...d).transformDirection(holder.matrixWorld).toArray();
      },
      units: () => ({ factor: ifc ? 1 : UNITS[model?.unit || 'm']?.f || 1, model: ifc ? 'm' : model?.unit || 'm', editable: !ifc }),
      async setModelUnit(u) {
        if (!model) return;
        model.unit = u;
        if (canEdit) {
          await db.put('models', model);
          onChange?.();
        }
      },
      onExit: () => {
        wrap.querySelector('[data-act=measure]').classList.remove('active');
        wrap.classList.remove('measuring');
      },
    });
    const toggleMeasure = () => {
      closePop();
      if (measureTool.active()) return measureTool.stop();
      select(null);
      wrap.querySelector('[data-act=measure]').classList.add('active');
      wrap.classList.add('measuring');
      measureTool.start();
      maybeTutorial('medir3d');
    };
    wrap.querySelector('[data-act=measure]').addEventListener('click', toggleMeasure);

    // ---------- Calidad de imagen ----------
    const quality = { pref: startPref, auto: autoQuality(gpu), level: 'medium' };
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x1c2027, transparent: true, opacity: 0.38 });
    let edgesOk = null; // null = sin calcular; false = modelo demasiado grande
    const modelMeshes = () => {
      const out = [];
      root.traverse((o) => o.isMesh && !o.userData.isHighlight && out.push(o));
      return out;
    };
    function addEdges(o) {
      const old = o.userData.edges;
      if (old) {
        o.remove(old);
        old.geometry.dispose();
      }
      const l = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), edgeMat);
      l.raycast = () => {}; // las aristas no se tocan ni se miden
      l.userData.isHighlight = true;
      l.visible = !!QUALITY[quality.level].edges;
      o.add(l);
      o.userData.edges = l;
    }
    function ensureEdges() {
      if (edgesOk !== null) return edgesOk;
      const meshes = modelMeshes();
      const tris = meshes.reduce((t, o) => t + (o.geometry.index ? o.geometry.index.count : o.geometry.getAttribute('position').count) / 3, 0);
      edgesOk = tris <= 1500000;
      if (!edgesOk) toast('El modelo es muy grande: en calidad alta se dibuja sin aristas para no saturar el teléfono', 'info', { key: 'm3d-edges' });
      else for (const o of meshes) addEdges(o);
      return edgesOk;
    }
    /** Materiales sencillos (Lambert) en calidad básica; los originales vuelven al subir de nivel. */
    function cheapMaterials(on) {
      for (const o of modelMeshes()) {
        if (on && !o.userData.origMat) {
          const mats = [].concat(o.material);
          if (!mats.some((m) => m && (m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshPhysicalMaterial))) continue;
          o.userData.origMat = o.material;
          const conv = mats.map((m) => (m?.isMeshLambertMaterial || !m ? m : new THREE.MeshLambertMaterial({
            name: m.name, color: m.color, map: m.map || null, transparent: m.transparent, opacity: m.opacity, side: m.side, vertexColors: m.vertexColors, alphaTest: m.alphaTest,
          })));
          o.material = Array.isArray(o.material) ? conv : conv[0];
        } else if (!on && o.userData.origMat) {
          for (const m of [].concat(o.material)) if (m && !(Array.isArray(o.userData.origMat) ? o.userData.origMat : [o.userData.origMat]).includes(m)) m.dispose();
          o.material = o.userData.origMat;
          delete o.userData.origMat;
        }
      }
    }
    function setShadows(on) {
      renderer.shadowMap.enabled = on;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      sun.castShadow = on;
      if (on) {
        measure();
        const c = box.getCenter(new THREE.Vector3()), r = size / 2;
        sun.position.copy(c).addScaledVector(new THREE.Vector3(0.5, 1, 0.75).normalize(), r * 2);
        sun.target.position.copy(c);
        if (!sun.target.parent) scene.add(sun.target);
        const cam = sun.shadow.camera;
        Object.assign(cam, { left: -r, right: r, top: r, bottom: -r, near: r * 0.05, far: r * 4.5 });
        cam.updateProjectionMatrix();
        const big = Math.min(4096, renderer.capabilities.maxTextureSize || 2048);
        sun.shadow.mapSize.set(dpr > 1.5 ? Math.min(big, 4096) : 2048, dpr > 1.5 ? Math.min(big, 4096) : 2048);
        sun.shadow.bias = -0.0004;
        sun.shadow.normalBias = r * 0.0015;
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      for (const o of modelMeshes()) {
        const mats = [].concat(o.material);
        o.castShadow = on && !mats.every((m) => m?.transparent && m.opacity < 0.9); // el vidrio no da sombra
        o.receiveShadow = on;
        for (const m of mats) if (m) m.needsUpdate = true;
      }
    }
    function applyQuality(level) {
      const Q = QUALITY[level] || QUALITY.medium;
      quality.level = level;
      renderer.setPixelRatio(Math.min(dpr, Q.ratio));
      cheapMaterials(!!Q.cheap);
      setShadows(!!Q.shadows);
      if (Q.edges) ensureEdges();
      for (const o of modelMeshes()) if (o.userData.edges) o.userData.edges.visible = !!Q.edges;
      // Texturas: filtrado anisótropo en alto (se ven nítidas en ángulo)
      const aniso = Q.edges ? renderer.capabilities.getMaxAnisotropy() : 1;
      for (const o of modelMeshes()) for (const m of [].concat(o.material)) if (m?.map && m.map.anisotropy !== aniso) {
        m.map.anisotropy = aniso;
        m.map.needsUpdate = true;
      }
      resize();
    }
    // Mientras se mueve el modelo, en básico se baja la resolución (más fluido) y al soltar vuelve
    let moving = false;
    controls.addEventListener('start', () => {
      const Q = QUALITY[quality.level];
      if (!Q.moveRatio || Q.moveRatio >= Math.min(dpr, Q.ratio)) return;
      moving = true;
      renderer.setPixelRatio(Q.moveRatio);
      resize();
    });
    controls.addEventListener('end', () => {
      if (!moving) return;
      moving = false;
      renderer.setPixelRatio(Math.min(dpr, QUALITY[quality.level].ratio));
      resize();
    });
    applyQuality(startPref === 'auto' ? quality.auto : startPref);

    // IFC: en segundo plano se leen todas las propiedades y después se cierra el lector para liberar su memoria
    if (ifc) {
      setTimeout(async () => {
        if (closed || !ifc.api) return; // el visor se cerró antes de empezar
        try {
          const props = await extractIfcProps(ifc.api, ifc.modelID, ifc.elements, () => closed);
          if (!props || closed) return;
          ifc.props = props;
          while (ifc.busy > 0) await new Promise((r) => setTimeout(r, 50));
          if (closed) return;
          ifc.api.CloseModel(ifc.modelID);
          ifc.api = null;
          releaseIfcApi();
        } catch (e) {
          logError('Visor 3D: leer propiedades IFC')(e);
        }
      }, 400);
    }

    resize();
    viewFrom(STD_VIEWS[0].dir, false);

    cleanup = () => {
      cancelAnimationFrame(anim);
      clearTimeout(pressTimer);
      measureTool.dispose();
      ro.disconnect();
      controls.dispose();
      clearHighlight();
      hlMat.dispose();
      edgeMat.dispose();
      root.traverse((o) => o.userData.edges?.geometry.dispose());
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry?.dispose();
        for (const m of [].concat(o.material)) {
          if (!m) continue;
          for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
          m.dispose();
        }
      });
      renderer.dispose();
      renderer.forceContextLoss?.();
      if (ifc?.api) {
        ifc.api.CloseModel(ifc.modelID);
        ifc.api = null;
      }
    };

    return {
      fit,
      select,
      selected: () => sel,
      togglePanel,
      pivot: () => pivot,
      clearPivot: () => setPivot(null),
      cancelFacePick,
      measure: measureTool,
      toggleMeasure,
      async saveThumb() {
        await new Promise((r) => setTimeout(r, 120));
        if (closed) return;
        // Se dibuja aparte en 16:10 con la vista 3D completa y luego se deja la cámara como estaba
        const W = 480, H = 300;
        const keep = { pos: camera.position.clone(), target: controls.target.clone(), aspect: camera.aspect };
        const sizeNow = renderer.getSize(new THREE.Vector2());
        renderer.setSize(W, H, false);
        camera.aspect = W / H;
        viewFrom(STD_VIEWS[0].dir, false);
        render();
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const g = c.getContext('2d');
        const bg = g.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#f3f5f9');
        bg.addColorStop(1, '#d9dee7');
        g.fillStyle = bg;
        g.fillRect(0, 0, W, H);
        const src = renderer.domElement;
        const s = Math.max(W / src.width, H / src.height);
        g.drawImage(src, (W - src.width * s) / 2, (H - src.height * s) / 2, src.width * s, src.height * s);
        renderer.setSize(sizeNow.x, sizeNow.y, false);
        camera.aspect = keep.aspect;
        camera.position.copy(keep.pos);
        controls.target.copy(keep.target);
        controls.update();
        render();
        const thumb = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
        if (!thumb) return;
        model.thumbId = await saveFile(model.projectId, thumb, 'miniatura-3d.jpg');
        await db.put('models', model);
        onChange?.();
      },
      // Para las pruebas
      _debug: { scene, camera, controls, pickAt, pivot: () => pivot, root, ifc, clip, hiddenIfc, holder, viewFrom, render, flyTo,
        bbox: () => (measure(), [box.min.toArray(), box.max.toArray()]),
        quality: () => ({
          ...quality, ratio: renderer.getPixelRatio(), shadows: renderer.shadowMap.enabled, aa: !!renderer.getContextAttributes()?.antialias,
          edges: modelMeshes().filter((o) => o.userData.edges?.visible).length,
          lambert: modelMeshes().filter((o) => [].concat(o.material).every((m) => m?.isMeshLambertMaterial)).length, meshes: modelMeshes().length,
        }),
        /** Punto en pantalla de unas coordenadas «de obra» (X, Y, Z arriba). */
        screenOf(d) {
          const n = upZ ? new THREE.Vector3(...d) : new THREE.Vector3(d[0], d[2], -d[1]);
          if (coordInv) n.applyMatrix4(coordInv.clone().invert());
          const w = holder.localToWorld(n).project(camera);
          const r = canvas.getBoundingClientRect();
          return { x: r.left + ((w.x + 1) / 2) * r.width, y: r.top + ((1 - w.y) / 2) * r.height };
        },
        /** Lleva la cámara a mirar un punto «de obra» desde una dirección (para las pruebas). */
        look(d, dir, distance) {
          const n = upZ ? new THREE.Vector3(...d) : new THREE.Vector3(d[0], d[2], -d[1]);
          if (coordInv) n.applyMatrix4(coordInv.clone().invert());
          const t = holder.localToWorld(n);
          const dv = upZ ? new THREE.Vector3(...dir) : new THREE.Vector3(dir[0], dir[2], -dir[1]);
          camera.position.copy(t).addScaledVector(dv.normalize(), distance);
          controls.target.copy(t);
          controls.update();
          render();
        },
      },
    };
  }

  wrap._m3d = () => api;
  return finished;
}
