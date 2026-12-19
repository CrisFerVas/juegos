/*
 * MODO PRUEBA DE PALETAS (nº 218) · archivo aislado y desechable.
 * Selector flotante (abajo a la derecha, plegable): Original · Obsidian · Nordic · Emerald.
 *   - Original (por defecto): no toca nada; el diseño y el tema elegido en ⚙ › Apariencia quedan como estaban.
 *   - Otra paleta: <html data-theme="obsidian|nordic|emerald"> (estilos en css/theme-preview.css).
 *   - La elección se guarda en localStorage «preview_theme».
 * La app usa también data-theme para claro/oscuro («light»/«dark»): se guarda ese valor y se devuelve al volver a Original,
 * y si la app lo cambia mientras hay una paleta de prueba puesta, se apunta como el nuevo original y la paleta se mantiene.
 *
 * QUITAR EL MODO PRUEBA:
 *   1. Borrar css/theme-preview.css, js/core/theme-preview.js y tests/e2e/themepreview.test.mjs.
 *   2. Quitar de index.html las dos líneas marcadas «MODO PRUEBA DE PALETAS».
 *   3. npm run release (regenera la lista de sw.js), añadir la novedad y npm test.
 *   (En el navegador, localStorage «preview_theme» se puede dejar: ya nada lo lee.)
 *
 * Script clásico cargado en <head>: aplica la paleta guardada antes de pintar (sin parpadeo) y crea la barra al cargar.
 */
(function () {
  var KEY = 'preview_theme';
  var THEMES = [
    { id: 'original', name: 'Original', dot: 'conic-gradient(#1f6fe5 0 50%, #2a2c30 0)' },
    { id: 'obsidian', name: 'Obsidian', dot: '#6366F1', bar: '#161B22' },
    { id: 'nordic', name: 'Nordic', dot: '#2563EB', bar: '#FFFFFF' },
    { id: 'emerald', name: 'Emerald', dot: '#10B981', bar: '#181E1C' },
  ];
  var root = document.documentElement;
  var meta = document.querySelector('meta[name=theme-color]');
  var byId = function (id) { return THEMES.filter(function (t) { return t.id === id; })[0]; };
  var read = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var write = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };

  var current = byId(read(KEY)) ? read(KEY) : 'original';
  var original = { theme: root.getAttribute('data-theme'), bar: meta && meta.getAttribute('content') };
  var applying = false;

  function apply(id) {
    var t = byId(id) || THEMES[0];
    current = t.id;
    applying = true;
    if (t.id === 'original') {
      if (original.theme == null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', original.theme);
      if (meta && original.bar) meta.setAttribute('content', original.bar);
    } else {
      root.setAttribute('data-theme', t.id);
      if (meta) meta.setAttribute('content', t.bar);
    }
    applying = false;
    write(KEY, t.id === 'original' ? null : t.id);
    paint();
  }

  // La app pone data-theme (claro/oscuro) y la barra de estado al arrancar y al cambiar el tema: con una paleta de prueba
  // activa, ese valor pasa a ser el «original» que se devolverá, y la paleta se vuelve a poner.
  new MutationObserver(function () {
    if (applying || current === 'original') {
      if (!applying) original.theme = root.getAttribute('data-theme');
      return;
    }
    var now = root.getAttribute('data-theme');
    if (now === current) return;
    original.theme = now;
    apply(current);
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (meta) {
    new MutationObserver(function () {
      if (applying) return;
      var now = meta.getAttribute('content');
      if (current === 'original') { original.bar = now; return; }
      var t = byId(current);
      if (now !== t.bar) {
        original.bar = now;
        applying = true;
        meta.setAttribute('content', t.bar);
        applying = false;
      }
    }).observe(meta, { attributes: true, attributeFilter: ['content'] });
  }

  // ---------- Barra flotante ----------
  var bar = null;
  function paint() {
    if (!bar) return;
    var buttons = bar.querySelectorAll('.tpv-opt');
    for (var i = 0; i < buttons.length; i++) buttons[i].setAttribute('aria-pressed', String(buttons[i].dataset.id === current));
    bar.querySelector('.tpv-toggle .tpv-dot').style.background = byId(current).dot;
  }
  function build() {
    bar = document.createElement('div');
    bar.className = 'tpv';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Prueba de paletas de colores');
    var collapsed = read('preview_theme_bar') !== 'open';
    if (collapsed) bar.classList.add('collapsed');
    var html = '<button type="button" class="tpv-toggle" title="Prueba de paletas" aria-expanded="' + !collapsed + '"><span class="tpv-dot"></span></button>';
    for (var i = 0; i < THEMES.length; i++) {
      var t = THEMES[i];
      html += '<button type="button" class="tpv-opt" data-id="' + t.id + '" aria-pressed="false"><span class="tpv-dot" style="background:' + t.dot + '"></span>' + t.name + '</button>';
    }
    bar.innerHTML = html;
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      e.stopPropagation();
      if (b.classList.contains('tpv-toggle')) {
        var open = bar.classList.toggle('collapsed') === false;
        b.setAttribute('aria-expanded', String(open));
        write('preview_theme_bar', open ? 'open' : null);
      } else apply(b.dataset.id);
    });
    // Que los toques en la barra no lleguen a la app (p. ej. al visor de planos que hay debajo)
    ['pointerdown', 'pointerup', 'touchstart', 'mousedown'].forEach(function (ev) {
      bar.addEventListener(ev, function (e) { e.stopPropagation(); });
    });
    document.body.appendChild(bar);
    paint();
  }

  if (current !== 'original') apply(current);
  if (document.body) build();
  else document.addEventListener('DOMContentLoaded', build);
})();
