// Service worker: permite usar la app sin conexión (los datos ya viven en IndexedDB)
// y muestra los avisos de tareas pendientes (sincronización periódica en segundo plano).
importScripts('js/project/reminders-core.js');
const CACHE = 'obraplan-v303';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/icon-64.png',
  'icons/icon-192.png',
  'css/styles.css',
  'css/glass.css',
  'css/model3d.css',
  'vendor/pdfjs/pdf.min.mjs',
  'vendor/pdfjs/pdf.worker.min.mjs',
  'vendor/pdfjs/pdf.renderer.min.mjs',
  'vendor/pdfjs/wasm/openjpeg.wasm',
  'vendor/pdfjs/wasm/jbig2.wasm',
  'vendor/pdfjs/wasm/qcms_bg.wasm',
  'vendor/pdf-lib/pdf-lib.min.js',
  'js/app.js',
  'js/backup/backuppdf.js',
  'js/backup/backupstate.js',
  'js/backup/backupui.js',
  'js/backup/cloudbackup.js',
  'js/backup/delta.js',
  'js/backup/devicebackup.js',
  'js/backup/shareproject.js',
  'js/core/appicons.js',
  'js/core/db.js',
  'js/core/errorlog.js',
  'js/core/errors.js',
  'js/core/icons.js',
  'js/core/install.js',
  'js/core/perf.js',
  'js/core/prefs.js',
  'js/core/profile.js',
  'js/core/selectmenu.js',
  'js/core/sync.js',
  'js/core/theme.js',
  'js/core/tutcues.js',
  'js/core/tutorials.js',
  'js/core/ui.js',
  'js/core/xlsx.js',
  'js/core/zip.js',
  'js/media/camera.js',
  'js/media/media.js',
  'js/media/photoannotate.js',
  'js/media/photodownload.js',
  'js/media/photoeditor.js',
  'js/media/photostage.js',
  'js/media/photostamp.js',
  'js/media/signature.js',
  'js/media/video.js',
  'js/media/voicenote.js',
  'js/models3d/ifcgen.js',
  'js/models3d/measure3d.js',
  'js/models3d/model3d.js',
  'js/models3d/modelload.js',
  'js/models3d/modelsearch.js',
  'js/models3d/mousenav.js',
  'js/models3d/samplebuilding.js',
  'js/models3d/samplehouse.js',
  'js/models3d/sampleplans.js',
  'js/models3d/viewsettings.js',
  'js/plans/autolinks.js',
  'js/plans/compare.js',
  'js/plans/equipitems.js',
  'js/plans/equiplayer.js',
  'js/plans/equipment.js',
  'js/plans/exportplan.js',
  'js/plans/findtext.js',
  'js/plans/folders.js',
  'js/plans/hires.js',
  'js/plans/linkpins.js',
  'js/plans/loupe.js',
  'js/plans/markup.js',
  'js/plans/ocr.js',
  'js/plans/pdfregion.js',
  'js/plans/photopins.js',
  'js/plans/planscale.js',
  'js/plans/plantext.js',
  'js/plans/previewworker.js',
  'js/plans/runs.js',
  'js/plans/sharpworker.js',
  'js/plans/sheetname.js',
  'js/plans/sheetnav.js',
  'js/plans/sheetpins.js',
  'js/plans/sheetpreview.js',
  'js/plans/stylesliders.js',
  'js/plans/tiles.js',
  'js/plans/tileworker.js',
  'js/plans/viewercompare.js',
  'js/plans/viewerfocus.js',
  'js/plans/viewerhistory.js',
  'js/plans/viewerkeys.js',
  'js/plans/viewerruns.js',
  'js/plans/viewport.js',
  'js/project/forms.js',
  'js/project/invites.js',
  'js/project/modeldemo.js',
  'js/project/photoreport.js',
  'js/project/progresschart.js',
  'js/project/projectactions.js',
  'js/project/projectphotos.js',
  'js/project/reminders-core.js',
  'js/project/reminders.js',
  'js/project/reportdocx.js',
  'js/project/reportpdf.js',
  'js/project/rfireport.js',
  'js/project/rfis.js',
  'js/project/specs.js',
  'js/project/specsearch.js',
  'js/project/spectext.js',
  'js/project/specwords.js',
  'js/project/trashitems.js',
  'js/project/trashpreview.js',
  'js/views/account.js',
  'js/views/appsettings.js',
  'js/views/auth.js',
  'js/views/dashboard.js',
  'js/views/diagnostics.js',
  'js/views/equipcard.js',
  'js/views/equipdialogs.js',
  'js/views/equipexport.js',
  'js/views/equipment.js',
  'js/views/feedback.js',
  'js/views/formDetail.js',
  'js/views/forms.js',
  'js/views/homelists.js',
  'js/views/homeside.js',
  'js/views/metrados.js',
  'js/views/models.js',
  'js/views/photos.js',
  'js/views/plans.js',
  'js/views/projects.js',
  'js/views/receive.js',
  'js/views/rficard.js',
  'js/views/rfis.js',
  'js/views/scaledialogs.js',
  'js/views/settings.js',
  'js/views/sheetpicker.js',
  'js/views/specchat.js',
  'js/views/specreader.js',
  'js/views/specs.js',
  'js/views/taskDetail.js',
  'js/views/tasks.js',
  'js/views/team.js',
  'js/views/templateEditor.js',
  'js/views/trash.js',
  'js/views/viewer.js',
  'js/views/viewertpl.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('obraplan-v')).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Los archivos de la app (SHELL) salen siempre de la copia completa que se guardó al instalar esta versión (nº 266). Antes se pedían uno
// a uno a la red y se guardaban encima: si la cobertura fallaba a mitad de una actualización quedaban mezcladas dos versiones y la
// app no volvía a arrancar, tampoco sin conexión. La versión nueva llega entera (`install`) y la app se recarga para usarla.
const SHELL_URLS = new Set(SHELL.map((u) => new URL(u, self.location.href).href));
const fromShell = async (e, request, key) => (await (await caches.open(CACHE)).match(key)) || networkFirst(e, request);

// Lo demás (3D, OCR, tutoriales): red primero y caché como respaldo sin conexión.
self.addEventListener('fetch', (e) => {
  const { request } = e;
  // Archivo compartido a la app instalada (WhatsApp › Compartir › PlanMark, nº 128): se guarda y se abre «Recibir un proyecto»
  if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/recibir-archivo')) {
    e.respondWith(receiveShared(request));
    return;
  }
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // La API (datos y archivos de cada usuario) nunca se guarda en caché.
  if (url.pathname.includes('/api/')) return;
  const cacheable = url.origin === self.location.origin; // las librerías van en vendor/ (nº 110)
  if (!cacheable) return;
  const sameOrigin = url.origin === self.location.origin;
  // Manifiesto con los colores del tema elegido: en Android la barra de navegación de la app instalada
  // toma theme_color del manifiesto (se aplica cuando Chrome actualiza la app instalada).
  if (sameOrigin && url.pathname.endsWith('/manifest.webmanifest')) {
    e.respondWith(themedManifest(request));
    return;
  }
  const key = url.origin + url.pathname;
  if (SHELL_URLS.has(key)) {
    e.respondWith(fromShell(e, request, key));
    return;
  }
  e.respondWith(networkFirst(e, request));
});

// Con mala cobertura (red conectada pero sin avanzar) la app se quedaba en el logo esperando al servidor (nº 122):
// si la red no contesta en NET_TIMEOUT y hay copia guardada, se abre con la copia. Tras un tiempo agotado, durante
// SLOW_FOR se sirve la copia al momento (el arranque pide muchos archivos en cadena: esperar 3 s en cada uno serían
// 15 s); en cuanto el servidor vuelve a contestar se pregunta primero otra vez. La descarga sigue en segundo plano y
// deja la versión nueva guardada para la próxima vez. Sin copia, se espera a la red como antes.
const NET_TIMEOUT = 3000;
const SLOW_FOR = 30000;
const NET_GIVE_UP = 20000;
let slowUntil = 0;
function networkFirst(e, request) {
  const started = Date.now();
  // Sin cobertura real (red «conectada» que no contesta) las peticiones se quedaban colgadas para siempre y, tras
  // horas así, se acumulaban (nº 177): si en NET_GIVE_UP no llega ni la cabecera, se abandona.
  const ctrl = new AbortController();
  const giveUp = setTimeout(() => ctrl.abort(), NET_GIVE_UP);
  const net = fetch(request, { cache: 'no-cache', signal: ctrl.signal }).then((res) => {
    clearTimeout(giveUp);
    if (Date.now() - started < NET_TIMEOUT) slowUntil = 0; // la red vuelve a ir bien
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(request, copy));
    }
    return res;
  });
  e.waitUntil(net.then(() => {}, () => {}));
  const cached = () => caches.match(request).then((r) => r || (request.mode === 'navigate' ? caches.match('index.html') : undefined));
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      resolve(r);
    };
    net.then(finish, () => cached().then((r) => finish(r || Response.error())));
    const fallBack = () => {
      if (!done) cached().then((r) => r && finish(r));
    };
    if (Date.now() < slowUntil) fallBack();
    setTimeout(() => {
      if (done) return;
      slowUntil = Date.now() + SLOW_FOR;
      fallBack();
    }, NET_TIMEOUT);
  });
}

async function receiveShared(request) {
  try {
    const form = await request.formData();
    const file = form.getAll('file').find((f) => f && typeof f !== 'string');
    if (file) {
      const cache = await caches.open('obraplan-inbox');
      await cache.put('compartido', new Response(file, { headers: { 'Content-Type': file.type || 'application/zip', 'X-File-Name': encodeURIComponent(file.name || 'proyecto.zip') } }));
    }
  } catch {
    /* sin archivo: se abre igualmente la pantalla para elegirlo */
  }
  return Response.redirect(new URL('./#/recibir?inbox=1', self.registration.scope).href, 303);
}

async function themedManifest(request) {
  let res;
  try {
    res = await fetch(request, { cache: 'no-cache' });
    if (res.ok) caches.open(CACHE).then((c) => c.put(request, res.clone()));
  } catch {
    res = await caches.match(request);
  }
  if (!res) return Response.error();
  try {
    const manifest = await res.clone().json();
    const saved = await (await caches.open('obraplan-theme')).match('theme.json');
    if (saved) Object.assign(manifest, await saved.json());
    return new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/manifest+json' } });
  } catch {
    return res;
  }
}

// ---------- Avisos de tareas ----------
const BASE = new URL('./', self.location.href).href;

// Chrome (app instalada) despierta al service worker de vez en cuando para comprobar si toca avisar
self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'obraplan-reminders') e.waitUntil(self.ObraReminders.check(self.registration, BASE));
});

// Al tocar un aviso: abrir (o enfocar) la app en la tarea
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || BASE;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => c.url.startsWith(BASE));
      if (win) return win.focus().then((w) => (w || win).navigate(url)).catch(() => self.clients.openWindow(url));
      return self.clients.openWindow(url);
    })
  );
});
