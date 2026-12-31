// Lo que se añade a la página al grabar los tutoriales (nº 283): reloj lento, mano transparente y puntero del ratón.
// Son funciones que se ejecutan dentro de la página (addInitScript): no pueden usar nada de fuera.

/**
 * La app va `slow` veces más despacio (temporizadores, fotogramas y hora de los gestos) y el vídeo se acelera después lo mismo:
 * cada segundo del vídeo tiene así muchos más fotogramas de los que daría grabar en directo.
 */
export function slowClock(slow) {
  const now = performance.now.bind(performance), date = Date.now, start = date();
  performance.now = () => now() / slow;
  Date.now = () => Math.round(start + (date() - start) / slow);
  const raf = window.requestAnimationFrame.bind(window), later = window.setTimeout.bind(window), every = window.setInterval.bind(window);
  window.requestAnimationFrame = (fn) => raf(() => fn(performance.now())); // la hora que da el navegador no cuadra con esta
  window.setTimeout = (fn, ms = 0, ...a) => later(fn, ms * slow, ...a);
  window.setInterval = (fn, ms = 0, ...a) => every(fn, ms * slow, ...a);
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp').get;
  Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get() { return stamp.call(this) / slow; } });
}

/**
 * Postura de la mano según lo abierta que esté (`open`: 0 índice y pulgar casi juntos, 1 abierta y también la de señalar).
 * La palma no se mueve ni cambia de tamaño: los dedos giran desde su nudillo y el índice, al cerrarse, se dobla hacia la pantalla
 * (se ve algo más corto y arqueado). Medidas en el cuadro del icono; la usan el dibujo y los toques, que así siempre coinciden.
 */
export function handPose(open) {
  const mix = (a, b) => a + (b - a) * open;
  const finger = (base, len, deg, bend) => {
    const a = (deg * Math.PI) / 180, tip = [base[0] - len * Math.cos(a), base[1] - len * Math.sin(a)];
    const mid = [(base[0] + tip[0]) / 2 + bend * Math.sin(a) * 0.5, (base[1] + tip[1]) / 2 - bend * Math.cos(a)];
    return { base, tip, mid };
  };
  return { index: finger([215, 330], mix(222, 313), mix(41, 64.8), mix(52, 0)), thumb: finger([330, 425], mix(246, 252), mix(27, 3), mix(-24, 0)) };
}
export const HAND_SCALE = 0.27;

/** Mano transparente con forma de icono (la eligió el usuario, nº 283): señala con el índice y, al pellizcar, usa índice y pulgar. Sigue a los toques de verdad.
 * Necesita antes `window.__pose = handPose`. */
export function showHand() {
  if (location.protocol === 'about:') return;
  const dpr = devicePixelRatio;
  const cv = document.createElement('canvas'), solid = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none';
  const g = cv.getContext('2d'), h = solid.getContext('2d');
  // tip: punta del índice; open: postura (ver handPose); press: 0-1; rest: 0-1 apartada
  const s = { tip: [innerWidth + 60, innerHeight + 40], open: 1, press: 0, rest: 0 };
  let ripples = [], anims = [], drawing = false;
  const mix = (a, b, k) => a + (b - a) * k;
  const mixP = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k)];
  const ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);

  // Mano de icono (blanca, contorno oscuro). Medidas en un cuadro de 600 con la punta del índice en (82, 47)
  const K = window.__pose.scale, INK = '#2f3a3f';
  const INDEX_R = 38, THUMB_R = [42, 78];
  const FINGERS = [[[235, 162], [330, 370]], [[321, 138], [420, 350]], [[408, 113], [500, 315]]];
  const PALM = [[205, 290], [300, 230], [470, 220], [538, 318], [556, 385], [571, 414], [558, 432], [372, 528], [350, 534], [334, 524], [312, 494], [240, 420]];
  const GAPS = [[[186, 158], [225, 244]], [[275, 140], [311, 222]], [[362, 116], [397, 198]]];
  /** Dedo por tres puntos (curva suave), más ancho en la base si `r1` es mayor. */
  function limb(path, p, q, r0, r1 = r0, m = mixP(p, q, 0.5)) {
    const n = 48;
    for (let i = 0; i <= n; i++) {
      const u = i / n, v = 1 - u, r = mix(r0, r1, u);
      const [x, y] = [0, 1].map((k) => v * v * p[k] + 2 * v * u * (2 * m[k] - (p[k] + q[k]) / 2) + u * u * q[k]);
      path.moveTo(x + r, y);
      path.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  function paint() {
    const W = innerWidth, H = innerHeight;
    if (cv.width !== Math.round(W * dpr)) for (const c of [cv, solid]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    if (!cv.isConnected) document.documentElement.append(cv);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t = performance.now();
    ripples = ripples.filter((r) => t - r.t < 420);
    for (const r of ripples) {
      const k = (t - r.t) / 420;
      g.beginPath();
      g.arc(r.x, r.y, 12 + 24 * k, 0, 7);
      g.strokeStyle = `rgba(1,79,174,${0.75 * (1 - k)})`;
      g.lineWidth = 3;
      g.stroke();
    }
    const lift = 1 - s.press; // en el aire, la mano queda algo por debajo del punto y su sombra más lejos
    const away = [s.rest * 34, s.rest * 58];
    const T = [s.tip[0] + lift * 5 + away[0], s.tip[1] + lift * 9 + away[1]];
    const pose = window.__pose(s.open);
    const O = [T[0] - pose.index.tip[0] * K, T[1] - pose.index.tip[1] * K];
    const at = (p) => [O[0] + p[0] * K, O[1] + p[1] * K];
    const shape = new Path2D();
    limb(shape, at(pose.index.tip), at(pose.index.base), INDEX_R * K, INDEX_R * K, at(pose.index.mid));
    limb(shape, at(pose.thumb.tip), at(pose.thumb.base), THUMB_R[0] * K, THUMB_R[1] * K, at(pose.thumb.mid));
    for (const [p, q] of FINGERS) limb(shape, at(p), at(q), 43 * K);
    const palm = new Path2D();
    PALM.forEach((p, i) => palm[i ? 'lineTo' : 'moveTo'](...at(p)));
    palm.closePath();

    h.setTransform(1, 0, 0, 1, 0, 0);
    h.clearRect(0, 0, solid.width, solid.height);
    h.setTransform(dpr, 0, 0, dpr, 0, 0);
    h.lineJoin = h.lineCap = 'round';
    // Primero el contorno de todo y encima el relleno: queda una sola silueta
    h.strokeStyle = INK;
    h.lineWidth = 34 * K;
    h.stroke(shape);
    h.stroke(palm);
    h.fillStyle = '#fff';
    h.fill(shape);
    h.fill(palm);
    h.lineWidth = 17 * K;
    for (const [p, q] of GAPS) {
      h.beginPath();
      h.moveTo(...at(p));
      h.lineTo(...at(q));
      h.stroke();
    }

    g.setTransform(1, 0, 0, 1, 0, 0);
    // La sombra, solo alrededor: por debajo de la mano transparente la pondría gris
    g.globalAlpha = 1 - 0.5 * s.rest;
    g.shadowColor = 'rgba(1,20,60,.4)';
    g.shadowBlur = (5 + 10 * lift) * dpr;
    g.shadowOffsetX = (2 + 5 * lift) * dpr;
    g.shadowOffsetY = (3 + 7 * lift) * dpr;
    g.drawImage(solid, 0, 0);
    g.shadowColor = 'transparent';
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-out';
    g.drawImage(solid, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = mix(0.74, 0.4, s.rest);
    g.drawImage(solid, 0, 0);
    g.globalAlpha = 1;
  }
  const loop = () => {
    const t = performance.now();
    const live = anims;
    anims = [];
    for (const a of live) {
      const k = Math.min(1, (t - a.t) / a.ms);
      a.step(a.linear ? k : ease(k));
      if (k < 1) anims.push(a);
      else a.done?.();
    }
    paint();
    if (anims.length || ripples.length) requestAnimationFrame(loop);
    else drawing = false;
  };
  const wake = () => {
    if (drawing) return;
    drawing = true;
    requestAnimationFrame(loop);
  };
  const run = (key, ms, step) => new Promise((done) => {
    anims = anims.filter((a) => a.key !== key);
    anims.push({ key, t: performance.now(), ms, step, done });
    wake();
  });
  let resting = 0;
  const wakeUp = (ms) => {
    clearTimeout(resting);
    const r = s.rest;
    if (r) run('rest', ms, (k) => (s.rest = mix(r, 0, k)));
  };
  window.__hand = {
    /** Lleva la punta del índice a un punto con una curva suave, y la mano a esa postura mientras llega. */
    to(p, open, ms) {
      wakeUp(ms);
      const from = [...s.tip], was = s.open;
      const bow = Math.min(40, Math.hypot(p[0] - from[0], p[1] - from[1]) * 0.14);
      return run('move', ms, (k) => {
        s.tip = mixP(from, p, k);
        s.tip[1] += Math.sin(k * Math.PI) * bow;
        s.open = mix(was, open, k);
      });
    },
  };
  const press = (v) => { const a = s.press; run('press', v ? 60 : 110, (k) => (s.press = mix(a, v, k))); };
  const touch = (e) => {
    const down = e.type === 'touchstart', up = e.type === 'touchend' || e.type === 'touchcancel';
    const all = [...e.touches];
    if (down) {
      for (const c of e.changedTouches) ripples.push({ x: c.clientX, y: c.clientY, t: performance.now() });
      wakeUp(60);
      press(1);
    }
    if (up && !all.length) {
      press(0);
      clearTimeout(resting);
      resting = setTimeout(() => { const r = s.rest; run('rest', 420, (k) => (s.rest = mix(r, 1, k))); }, 420);
    }
    if (all.length === 1 && !up) { s.tip = [all[0].clientX, all[0].clientY]; }
    if (all.length > 1) {
      const [a, b] = all.sort((x, y) => x.identifier - y.identifier); // pulgar e índice
      const gap = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / K;
      let lo = 0, hi = 1;
      for (let i = 0; i < 20; i++) {
        const o = (lo + hi) / 2, { index, thumb } = window.__pose(o);
        if (Math.hypot(index.tip[0] - thumb.tip[0], index.tip[1] - thumb.tip[1]) < gap) lo = o;
        else hi = o;
      }
      s.open = lo;
      s.tip = [b.clientX, b.clientY];
    }
    wake();
  };
  for (const n of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) addEventListener(n, touch, { capture: true, passive: true });
}

/** Puntero del ratón y un aro al pulsar (escenas de PC). */
export function showMouse() {
  if (location.protocol === 'about:') return;
  const c = document.createElement('div');
  c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:28px;height:28px;filter:drop-shadow(0 2px 3px rgba(1,20,60,.45))';
  c.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M4 2v17l4.6-4.3 3 6.8 3-1.3-3-6.7h6.4z" fill="#fff" stroke="#012357" stroke-width="1.5"/></svg>';
  addEventListener('mousemove', (e) => {
    if (!c.isConnected) document.documentElement.append(c);
    c.style.transform = `translate(${e.clientX - 5}px,${e.clientY - 2}px)`;
  }, true);
  addEventListener('mousedown', (e) => {
    const d = document.createElement('div');
    d.style.cssText = `position:fixed;left:${e.clientX - 20}px;top:${e.clientY - 20}px;z-index:2147483646;width:40px;height:40px;border-radius:50%;box-sizing:border-box;pointer-events:none;border:3px solid #014fae`;
    document.documentElement.append(d);
    d.animate([{ transform: 'scale(.4)', opacity: 0.9 }, { transform: 'scale(1.2)', opacity: 0 }], 420).onfinish = () => d.remove();
  }, true);
}
