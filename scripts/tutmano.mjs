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

/** Mano transparente con forma de icono (la eligió el usuario, nº 283): señala con el índice y, al pellizcar, usa índice y pulgar. Sigue a los toques de verdad. */
export function showHand() {
  if (location.protocol === 'about:') return;
  const dpr = devicePixelRatio;
  const cv = document.createElement('canvas'), solid = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none';
  const g = cv.getContext('2d'), h = solid.getContext('2d');
  // tip: punta del índice; thumb: punta del pulgar (solo al pellizcar); two: 0 señala · 1 pellizca; press: 0-1; rest: 0-1 apartada
  const s = { tip: [innerWidth + 60, innerHeight + 40], thumb: [innerWidth, innerHeight + 100], two: 0, press: 0, rest: 0 };
  let ripples = [], anims = [], drawing = false;
  const mix = (a, b, k) => a + (b - a) * k;
  const mixP = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k)];
  const ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);

  // Mano de icono (blanca, contorno oscuro). Medidas en un cuadro de 600 con la punta del índice en (82, 47)
  const K = 0.27, INK = '#2f3a3f';
  const INDEX = [[82, 47], [215, 330], 38], THUMB = [[78, 412], [330, 425], 42, 78];
  const FINGERS = [[[235, 162], [330, 370]], [[321, 138], [420, 350]], [[408, 113], [500, 315]]];
  const PALM = [[205, 290], [300, 230], [470, 220], [538, 318], [556, 385], [571, 414], [558, 432], [372, 528], [350, 534], [334, 524], [312, 494], [240, 420]];
  const GAPS = [[[186, 158], [225, 244]], [[275, 140], [311, 222]], [[362, 116], [397, 198]]];
  /** Dedo de un punto a otro, más ancho en la base si `r1` es mayor. */
  function limb(path, p, q, r0, r1 = r0) {
    const n = 48;
    for (let i = 0; i <= n; i++) {
      const u = i / n, r = mix(r0, r1, u), x = mix(p[0], q[0], u), y = mix(p[1], q[1], u);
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
    const P = [s.thumb[0] + lift * 3 + away[0], s.thumb[1] + lift * 9 + away[1]];
    // Con un dedo, la mano cuelga de la punta del índice. Con dos, la palma se acerca al separarlos y se aleja al juntarlos,
    // para que los dedos midan siempre casi lo mismo
    const gap = Math.max(1, Math.hypot(T[0] - P[0], T[1] - P[1]));
    const side = [(P[1] - T[1]) / gap, (T[0] - P[0]) / gap]; // hacia la palma
    const far = Math.sqrt(Math.max(30 ** 2, 74 ** 2 - (gap / 2 - 18) ** 2));
    const turn = s.two * 0.42;
    const cos = Math.cos(turn) * K, sin = Math.sin(turn) * K;
    const spin = (p) => [p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos];
    const root = spin([265, 375]); // entre la base del índice y la del pulgar
    const O = mixP([T[0] - INDEX[0][0] * K, T[1] - INDEX[0][1] * K],
      [(T[0] + P[0]) / 2 + side[0] * far - root[0], (T[1] + P[1]) / 2 + side[1] * far - root[1]], s.two);
    const at = (p) => { const q = spin(p); return [O[0] + q[0], O[1] + q[1]]; };
    const shape = new Path2D();
    limb(shape, T, at(INDEX[1]), INDEX[2] * K);
    limb(shape, mixP(at(THUMB[0]), P, s.two), at(THUMB[1]), mix(THUMB[2], INDEX[2] + 2, s.two) * K, mix(THUMB[3], 62, s.two) * K);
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
    /** Lleva la mano a un punto (o a dos, para pellizcar) con una curva suave, como quien va a tocar. */
    to(p, q, ms) {
      wakeUp(ms);
      const from = [...s.tip], th = [...s.thumb], two = s.two;
      const bow = Math.min(40, Math.hypot(p[0] - from[0], p[1] - from[1]) * 0.14);
      if (!two && q) { th[0] = from[0] - 1; th[1] = from[1] + 98; }
      return run('move', ms, (k) => {
        s.tip = mixP(from, p, k);
        s.tip[1] += Math.sin(k * Math.PI) * bow;
        if (q) s.thumb = mixP(th, q, k);
        s.two = mix(two, q ? 1 : 0, k);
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
      const [a, b] = all.sort((x, y) => x.identifier - y.identifier);
      s.thumb = [a.clientX, a.clientY];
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
