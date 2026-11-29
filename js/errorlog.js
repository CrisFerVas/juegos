// Registro de errores en el dispositivo (script clásico, se carga ANTES que la app).
// Guarda los últimos errores en localStorage para verlos en ⚙ › Diagnóstico y copiarlos en un informe.
// Si la app no llega a arrancar (p. ej. un módulo con un error de sintaxis), muestra una pantalla de rescate
// con el error y un botón para copiarlo, en vez de dejar la pantalla en blanco.
(function () {
  var KEY = 'obraplan.errorLog';
  var MAX = 60;
  // Ruido conocido del navegador que no indica un fallo de la app
  var IGNORE = /ResizeObserver loop|Script error\.?$|AbortError|The play\(\) request was interrupted/;
  var listeners = [];

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]');
    } catch (e) {
      return [];
    }
  }

  function write(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
    } catch (e) {
      /* sin espacio o sin localStorage: el registro es opcional */
    }
  }

  function text(v, max) {
    var s = v == null ? '' : String(v);
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  /** Registra un error. `where`: contexto legible («Copia en Drive», «Arranque»...). */
  function log(where, err, extra) {
    var msg = err && err.message ? err.message : typeof err === 'string' ? err : err && err.name ? err.name : String(err);
    if (IGNORE.test(msg)) return null;
    var entry = {
      at: Date.now(),
      where: text(where || 'App', 80),
      msg: text(msg, 500),
      stack: text(err && err.stack, 1500),
      hash: text(location.hash, 120),
    };
    if (extra) entry.extra = text(extra, 300);
    var list = read();
    // Mismo error repetido seguido: se cuenta en vez de llenar el registro
    var last = list[list.length - 1];
    if (last && last.msg === entry.msg && last.where === entry.where && entry.at - last.at < 60000) {
      last.count = (last.count || 1) + 1;
      last.at = entry.at;
    } else list.push(entry);
    write(list);
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](entry);
      } catch (e) {
        /* un oyente no debe romper el registro */
      }
    }
    return entry;
  }

  window.addEventListener('error', function (e) {
    // Error al cargar un recurso (script, hoja de estilos): llega sin `error` y con `target`
    if (e.target && e.target !== window && (e.target.src || e.target.href)) {
      log('Carga de recurso', 'No se pudo cargar ' + (e.target.src || e.target.href));
      return;
    }
    log('Error no controlado', e.error || e.message, e.filename ? e.filename.replace(location.origin, '') + ':' + e.lineno + ':' + e.colno : '');
  }, true);

  window.addEventListener('unhandledrejection', function (e) {
    log('Promesa sin controlar', e.reason);
  });

  /** Texto del informe para copiar y enviar. */
  function report(info) {
    var lines = ['Informe de ObraPlan · ' + new Date().toLocaleString('es-ES')];
    for (var k in info || {}) lines.push(k + ': ' + info[k]);
    lines.push('Navegador: ' + navigator.userAgent, '');
    var list = read();
    if (!list.length) lines.push('Sin errores registrados.');
    for (var i = list.length - 1; i >= 0; i--) {
      var x = list[i];
      lines.push('— ' + new Date(x.at).toLocaleString('es-ES') + ' · ' + x.where + (x.count > 1 ? ' (×' + x.count + ')' : '') + (x.hash ? ' · ' + x.hash : ''));
      lines.push('  ' + x.msg + (x.extra ? ' [' + x.extra + ']' : ''));
      if (x.stack) lines.push('  ' + x.stack.split('\n').slice(0, 6).join('\n  '));
    }
    return lines.join('\n');
  }

  self.ObraErrors = {
    log: log,
    list: read,
    clear: function () {
      write([]);
    },
    report: report,
    onError: function (fn) {
      listeners.push(fn);
    },
  };

  // Pantalla de rescate si la app no arranca: app.js marca `obraplan-booted` al empezar.
  function rescue() {
    if (window.__obraplanBooted) return;
    var app = document.getElementById('app');
    if (!app || app.children.length) return;
    var list = read();
    var last = list[list.length - 1];
    app.innerHTML =
      '<div style="max-width:560px;margin:40px auto;padding:20px;font:15px/1.5 system-ui,sans-serif">' +
      '<h2 style="margin-top:0">La app no ha podido arrancar</h2>' +
      '<p>Tus datos <strong>no se han borrado</strong>: siguen guardados en este dispositivo.</p>' +
      '<p>Prueba a recargar. Si sigue igual, copia el informe y envíalo para que se pueda corregir.</p>' +
      (last ? '<pre style="white-space:pre-wrap;background:rgba(127,127,127,.15);padding:10px;border-radius:8px;font-size:12px" id="rescue-msg"></pre>' : '') +
      '<p><button id="rescue-reload" style="padding:10px 16px">Recargar</button> ' +
      '<button id="rescue-copy" style="padding:10px 16px">Copiar informe</button></p></div>';
    if (last) document.getElementById('rescue-msg').textContent = last.where + ': ' + last.msg + (last.extra ? '\n' + last.extra : '');
    document.getElementById('rescue-reload').onclick = function () {
      location.reload();
    };
    document.getElementById('rescue-copy').onclick = function () {
      var t = report({ Estado: 'La app no arrancó' });
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(
        function () {
          alert('Informe copiado');
        },
        function () {
          prompt('Copia este informe:', t);
        }
      );
    };
  }
  window.addEventListener('load', function () {
    setTimeout(rescue, 6000);
  });
})();
