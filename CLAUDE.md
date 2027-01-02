# PlanMark (antes ObraPlan) · memoria del proyecto

Resumen de todo lo necesario para retomar el trabajo. Documentación de uso en `README.md`.

> **Instrucciones para Claude**: este archivo es la guía del proyecto. Léelo antes de trabajar y sigue sus
> convenciones. Al terminar cada funcionalidad o decisión importante, añade su entrada numerada en `docs/historial.md` y
> actualiza aquí lo que cambie (estado, pendientes, reglas, trampas) en el mismo commit. Aquí va solo lo vigente: el detalle
> de cada cambio (causas, pruebas, medidas) va en el historial.

## Qué es
**PlanMark** (se llamó ObraPlan hasta la v60; las claves internas siguen siendo `obraplan*`, ver nº 60).
App web de gestión de obra (inspirada en Fieldwire, con nombre y diseño propios): planos con tareas
ancladas, anotaciones, mediciones, comparación de versiones, fotos en obra, partes e inspecciones.
**Orientada a móvil y tablet.** Todo el texto de la interfaz y del código está en **español**.

## Enlaces y repositorio
- Repo: `CrisFerVas/juegos` (público por decisión del usuario), rama de trabajo `claude/fieldwire-like-app-xgfr2a`.
  No hay PR abierto; no crear uno salvo que se pida.
- Versión que usa el usuario en su teléfono: GitHub Pages → https://crisfervas.github.io/juegos/ (modo local).
- Vista previa en Claude (privada): https://claude.ai/artifact/1enTFTXQkwnJtrfGPyiqzp
  (allí la cámara integrada, las descargas y la impresión están bloqueadas por la plataforma).

## Arquitectura
- **Frontend sin compilación**: HTML + CSS + módulos ES (`index.html`, `css/styles.css`, `js/`). PWA con `sw.js`.
- **Carpetas de `js/`** (nº 140; cada módulo nuevo va en la de su área, no en `js/` suelto):
  `app.js` (entrada y enrutador) · `core/` (datos, sincronización, interfaz, iconos, temas, preferencias, errores,
  tutoriales: lo que usa toda la app; **no importa de las demás carpetas**, salvo la carga diferida de la cámara en `ui.js`) · `plans/` (visor de
  planos: anotaciones, PDF nítido, comparación, fotos/enlaces/equipos en el plano, carpetas, texto, OCR, exportar) · `media/` (PDF →
  imagen, cámara, sello, fotos, vídeo, firma) · `models3d/` (visor 3D, formatos, mediciones, ajustes de calidad, ejemplos) ·
  `backup/` (copias de seguridad) · `project/` (papelera, acciones del proyecto, partes, avisos, gráfico) · `views/` (pantallas).
  Rutas a `vendor/` con `new URL('../../vendor/…', import.meta.url)`. `npm run check` también falla con importaciones y
  exportaciones sin usar.
- **Documentación**: `CLAUDE.md` (esta guía, lo vigente), `docs/historial.md` (registro numerado nº 1-…), `README.md` (uso),
  `docs/prompt-obraplan.txt` (especificación para otras IA), `docs/prompt-auditoria.md` (auditoría repetible de seguridad y código, nº 237),
  `docs/prompt-auditoria-completa.md` (auditoría de todo el funcionamiento, nº 253; ejecutada en el nº 255: informe en
  `docs/PlanMark-auditoria-completa-2026-12.pdf`, se regenera con `node scripts/auditoria-pdf.mjs auditoria-completa-2026-12 v259`; las generales, nº 266: `auditoria-general-2026-12` y nº 291: `auditoria-general-2027-01`, la última).
- **Seguridad** (nº 267): `docs/seguridad/` (controles y su estado, servidor, incidentes, datos personales). **PlanMark no está certificada** en ISO 27001/27701 ni SOC 2: no decir lo contrario en ningún sitio.
  Al cambiar un control, actualizar su tabla.
- **Dos modos** (`js/core/sync.js` decide al arrancar):
  - *Local*: sin servidor (GitHub Pages, vista previa). Datos solo en IndexedDB del navegador.
  - *Equipo*: si responde `api/health`, pide login; sincroniza con el servidor.
- **Servidor** (`server/`): Node ≥ 22.5, sin dependencias, SQLite integrado (`node:sqlite`).
  `npm start` (PORT, HOST, DATA_DIR=./data; TRUST_PROXY = número de proxies delante, CORS_ORIGINS, BACKUP_QUOTA_GB, nº 209; SNAPSHOT_DAYS, nº 211;
  IP_LIMIT, API_LIMIT, USER_LIMIT, nº 217: límite de peticiones por sesión, no por IP, y cola de contraseñas con 503 si se llena; SMTP_URL, MAIL_FROM y APP_URL, nº 251: correos;
  MIN_FREE_GB, PROJECT_QUOTA_GB, nº 267),
  `npm run test:server` (84 tests: `hardening.test.js`, `api.test.js`, `account.test.js`, `invites.test.js`, `robust.test.js`, `backup.test.js`, `security.test.js`, `roles.test.js`, `resume.test.js`), `npm run carga -- 200 100`
  (prueba de carga, también en la CI), `node scripts/carga1000.mjs 1000 5` + `node scripts/carga1000-informe.mjs` (prueba de 1000 usuarios con
  la app real en 3 teléfonos e informe PDF `docs/PlanMark-prueba-1000-usuarios.pdf`, nº 216; ~9 min; con escalones `1000,2500,…,15000 3`
  → `docs/PlanMark-prueba-15000-usuarios.pdf`, nº 217), **pruebas k6** en `pruebas/k6/` (`npm run pruebas:k6`, flujo de GitHub «Prueba
  de carga (k6)», `npm run admin -- prueba-carga crear|borrar`; instrucciones en `pruebas/k6/LEEME.md`, nº 217), `npm run admin -- reset-password <email>` / `users` / `actividad` / `quitar-dos-pasos` (`server/admin.js`). `Dockerfile` (probado en el nº 267) y
  `despliegue/` (Compose + Caddy con HTTPS); `npm run start:seguro` = permisos de Node al mínimo; pasos en `docs/seguridad/servidor.md`. **Publicar** (nº 269): `docs/publicar.md`, `despliegue/instalar.sh` y `actualizar.sh`; CUENTAS (registro cerrado), RESPONSABLE, CONTACTO, DOMICILIO, PAIS_DATOS (`server/legal.js`), ANDROID_PAQUETE y ANDROID_HUELLA. **Copia en la nube** (nº 209): `/api/backups` (lista, `check`, `files/:id`, guardar, restaurar,
  borrar); datos.json comprimido en la tabla `backups`, archivos en `DATA_DIR/backups/<usuario>/` una vez por id; admite copias de solo
  cambios (`obraplan-delta`, `applyDelta`) y guarda la versión completa; conserva las 10 últimas y una por día del último mes (nº 210).
- **Datos** (`js/core/db.js`, IndexedDB versión 10). Almacenes sincronizados:
  `projects, members, sheets, tasks, files, markups, forms, templates, folders, models, equipment, quantities, rfis, specs`. Internos: `outbox`, `meta`.
  `quantities` (partidas) y los markups `type: 'run'` (recorridos con su avance) son de los metrados (beta, nº 234).
  Al añadir un almacén: subir `VERSION` en `js/core/db.js`, añadirlo a `STORES`, a `SYNCED_STORES`
  en `server/store.js`, a exportar/importar en `db.js` y, si hace falta, a `sw.js`.
- **Sincronización**: local primero. Cada `db.put/del` crea una entrada en `outbox`; `syncNow()` envía a
  `POST /api/sync` con cursores por proyecto. Gana la versión más reciente (`_rev`); en tareas se fusionan
  comentarios e historial. El servidor renumera tareas y partes con número repetido.
  Archivos aparte: `PUT/GET /api/files/:id` (máx. 8 GB desde la v208, guardado en streaming); los de más de 2 MB, por bloques que se reanudan (`/part`, nº 281).
- **Roles**: admin / miembro / seguidor (solo lectura, clase CSS `.readonly .write{display:none}`). El rol lo fija quien invita (correo + rol, por proyecto)
  y nadie puede cambiar el suyo (nº 251). El propietario (quien crea el proyecto, `isOwner`) es intocable y el único que puede eliminarlo (nº 252).
- **Autoría de tareas**: solo quien crea una tarea puede modificarla o borrarla (`createdById`; ver nº 44); su estado lo
  pueden cambiar también el responsable y el administrador (nº 82). Borrar del todo una que ya está en la papelera, también el
  administrador (`canPurgeTask`, nº 291).

## Proceso de trabajo (obligatorio, nº 47)
- **Definición de «terminado»**: `npm run release` (sube `CACHE`, regenera la lista `SHELL` de `sw.js`, versión `0.NN.0` en
  `package.json` y aquí) → `npm test` en verde (= `check` + `test:server` + `test:e2e`) → prueba e2e nueva si la función es
  importante → entrada nueva en `docs/historial.md` y actualizar este archivo → commit + push → vista previa.
  **No editar `CACHE` ni `SHELL` a mano.**
- `npm run check` (`scripts/check.mjs`, sin dependencias): sintaxis de todos los .js, que cada `import { x } from './y.js'`
  exista y exporte `x` (un fallo así deja la app en blanco en el teléfono), nombres usados sin importar, importaciones sin usar, exportaciones que ningún
  otro archivo usa, `SHELL` = archivos reales, versión coherente entre `sw.js`, `package.json` y CLAUDE.md,
  lo que carga `index.html` y el manifiesto.
- **Publicar la vista previa**: Artifact con `file_path` `index.html` (misma URL) y en `files` los archivos cambiados (`null` los
  borrados). Si se rechaza por archivos «no leídos», comparar su sha256 con `git show HEAD~1:<archivo>`, leerlos con
  `read` + `paths` y volver a publicar.
- Pruebas e2e en `tests/e2e/*.test.mjs` (node:test + Playwright 1.63.0, devDependency; `.npmrc` con `omit=optional` para no
  instalar `canvas`): `helpers.mjs` sirve la app con un servidor estático propio, emula Pixel 7 (`newPhone`; con
  `{ desktop: true }` PC 1440×900), **bloquea** los CDN (todo va en `vendor/`) y `expectNoErrors` falla si hubo errores de JS
  **o** entradas en el registro de errores. Un archivo por área: `app` (pantallas, ventanas, avisos), `viewer` (visor y
  anotaciones), `camera`, `equipment`, `ocr`, `model3d`, `measure3d`, `plansmove`, `projectmenu`, `noshare`, `feedback`, `offline`, `twostep`,
  `metrados`, `memory`, `diagnostics`, `cloudbackup`, `devicebackup`, `photoreport`, `planscale`, `security`, `restoreany`, `modelsearch`, `demoproject`, `swipe`, `overflow`, `invites` y `teamsync` (con el servidor de equipo), `roundtrip` (copias de ida y vuelta), `correctness`, `openplan`, `sharpzoom`, `projectnav`, `photoeditor`, `photos`, `photowindow`, `fieldtools`, `homepc`, `rfis`, `specs`, `specsearch`. Las pruebas de una función se hacen en teléfono **y** en PC.
  Total actual: 84 pruebas del servidor + 274 e2e. Desde la v153 los archivos e2e corren **3 a la vez**
  (`--test-concurrency=3`, ~3 min en total con `npm test`; antes ~6,5 min): cada archivo tiene su propio servidor y navegador,
  así que una prueba nueva no debe depender de otro archivo. Si un archivo crece mucho, partirlo por tema (como `viewer.test.mjs`).
- CI: `.github/workflows/ci.yml` (Node 22, `npm ci`, `playwright install --with-deps chromium`, check + servidor + e2e) y `seguridad.yml` (CodeQL y librerías). Las acciones van fijadas
  por su huella, con la versión en un comentario.

## Reglas del código (resumen de lo aprendido; detalle en el historial)
- **Servidor con muchos usuarios** (nº 209): nada síncrono que tarde (contraseñas con `scrypt` asíncrono, nunca `*Sync` de
  crypto/zlib en una petición); archivos con `pipeline` (subidas cortadas y errores de lectura sin colgar ni tumbar el servidor);
  respuestas grandes por páginas (`/sync` envía como mucho 2000 documentos y `more: true`); cada consulta nueva con su índice
  (comprobar con `EXPLAIN QUERY PLAN`); contadores en memoria con limpieza; probar con `npm run carga`.
- **Seguridad** (nº 237): la CSP de `index.html` bloquea scripts en línea, `onclick="…"`, `eval` y scripts de otras webs (un dominio nuevo hay que
  añadirlo ahí; al cambiar el importmap, `npm run check` da la huella). Todo dato de fuera entra por `db.put`/`applyRemote` (`cleanCodes`). En el servidor:
  comprobar una ruta **después** de resolverla, contraseñas siempre con `guardedVerify`, emails en registros con `maskEmail`,
  hechos de seguridad con `audit()` (sin secretos) y avisos con `notify()` (nº 267). Lo que venga de la dirección (`params.get`) también lleva `esc()`; un campo nuevo que se pinte sin `esc()` (números) va en `CODE_KEY`. En pruebas,
  `waitForFunction` con funciones, no con texto.
- **Lo que se guarda en `meta` de un archivo o proyecto** se borra con él: un archivo, en `forgetFile`; un proyecto, en `deleteProject` y `removeProjectLocal` (nº 291). El borrado automático nunca intenta lo que el
  servidor rechazaría.
- **Fechas** (nº 255): el día de hoy o de una fecha, con `todayISO()`/`dayISO(at)` de `db.js`, nunca `toISOString().slice(0, 10)` (de noche en Perú da el día siguiente).
- **Sincronización** (nº 255): el proyecto se envía antes que sus archivos y datos; un archivo solo se da por rechazado con los códigos de `REFUSED` (lo demás se
  reintenta); al restaurar copias, `db.put(…, { restore: true })`, o el servidor lo vuelve a borrar.
- **Escuchas globales** (`document`/`window`) de una pantalla o capa: siempre con `listenWhile(ancla, …)` de `ui.js` (se sueltan
  solas al salir el ancla; antes cada plano y cada cámara quedaban retenidos en memoria, nº 177).
- **Service worker** (nº 266): los archivos de `SHELL` salen siempre de la caché de su versión, nunca de la red, para no mezclar versiones: un cambio de código no se ve en una app
  instalada hasta `npm run release`. Un tipo de archivo nuevo hay que añadirlo a `MIME` de `server/app.js`.
- **Memoria** (nº 266): una caché que guarde lienzos o cierres de un visor debe soltarlos con `onGone(ancla, fn)`, o retiene el visor entero. Lo que llegue tarde (tras un `await`) no se coloca si el visor ya no está (`isConnected`, nº 295). En las pruebas de memoria, sin `waitForSelector`: retiene el elemento. Lo que vuelva a pintar la pantalla o recargue
  la app sin pedirlo el usuario debe esperar a `drawingNow()`.
- **Capas que tapan la pantalla**: registrarlas con `trackOverlay` (Atrás las cierra; `modal()` ya lo hace). Los toques que
  atraviesan una ventana que se cierra, o el toque que la abre, los filtra `ui.js` (nº 185 y 234): no añadir márgenes de tiempo fijos.
- **Avisos**: `toast()` solo muestra errores, advertencias, los que tienen botón y los de borrar (nº 112); uno nuevo que deba
  verse siempre lleva `important: true`. Trabajos largos con `progressToast` (cuenta como «app ocupada»: no se recarga encima).
- **Vidrio en capas (nº 273, aprobado por el usuario)**: las reglas, arriba de `css/glass.css`. Fondo suave → tarjetas (`--card`, sin desenfoque) → barras (`--bar-glass`) → lo que flota (`--glass`). `backdrop-filter` solo con `var(--blur)` y
  solo en esas barras y ventanas; **nunca sobre el plano o el 3D**, ni en listas. Botones, campos y avisos, opacos (`--surface`). Una tarjeta o ventana nueva se añade a su lista de ese archivo.
- **Tamaños de texto (nº 273)**: solo `--fs-display/title/body/small/label` (28, 20, 16, 14, 12); `npm run check` rechaza otros. Sobre el plano, en px.
- **Aspecto (nº 225, 227 y 292)**: nada de degradados (salvo el fondo de la app), brillos, sombras de color ni emojis en la interfaz
  (círculos solo en puntos, pines y avatares). Sombras solo con `--shadow-sm`/`--shadow-lg` y las de `glass.css`.
  Color vivo solo para estados de tareas y equipos y lo vencido. Todo encabezado va en `--bar`
  con texto `--bar-text`; sobre él, los bordes y el foco en `--bar-line` (`--fill` es el mismo azul y no se vería): sin raya de color debajo, tampoco en los botones (nº 232) (bloque nº 227 al final de `styles.css`: añadir ahí los nuevos); lo que flota sobre
  el plano, en `--surface`/`--text`. Oscuro: `:root[data-theme="dark"]`, nunca `@media (prefers-color-scheme)` (se puede elegir al revés del dispositivo).
- **Esquinas** (nº 231): `--radius-sm` (etiquetas), `--radius` (botones, campos, filas), `--radius-lg` (tarjetas, 16 px), `--radius-xl` (ventanas y
  menús); nunca un radio fijo. Tarjetas con borde fino `--border`: el usuario rechazó los bordes marcados (nº 229), no volver a proponerlos.
- **Textos largos** (nº 246): nunca `white-space: nowrap` en una frase si no lleva también recorte con «…»; los textos del usuario pueden no tener
  espacios (`overflow-wrap: anywhere` y `min-width: 0` en su caja). Una pantalla nueva se añade a `overflow.test.mjs`.
- **Rapidez** (nº 231): nada puede bloquear los toques. Entradas ≤ 0,15 s, cierres 0,1 s (el `setTimeout` que quita la capa, igual que su CSS),
  sin transición al pulsar ni apariciones escalonadas, y **sin View Transitions** (congela la pantalla y pierde toques).
- **`:hover` de tarjetas** solo dentro de `@media (hover: hover) and (pointer: fine)` (en táctil se queda pegado, nº 230).
- **Colores**: siempre variables de `:root`: texto `--text`/`--muted`; sobre `--accent` → `--on-accent`; sobre `--danger` → `--on-danger`
  (en oscuro el acento es claro: nunca `#fff` fijo).
- **PDF abiertos** (`plans/hires.js`): usar `withDoc(fileId, fn)` para cualquier lectura o dibujo de un PDF; la caché cierra
  solo los que nadie usa (nº 206).
- **Abrir un plano** (nº 256): primero la vista ligera guardada (`sheetpreview.js`, `view:v1:<fileId>` en `meta`, mitad/cuarta parte… exacta de la imagen: a otro
  tamaño se ve borrosa al cambiarla) y después la imagen de 16 Mpx. `route()` no vacía la pantalla hasta tenerla (`prepareOpen`). No bajar la calidad al subir.
  El visor nunca espera a leer un archivo para pintarse (se quedaba negro, nº 264); los lienzos nuevos del plano van sin `alpha: false` y se rehacen con el evento `obraplan:gpu`.
- **Nitidez al ampliar** (nº 257): al dibujar una zona de un PDF, `mapPage(page)` una vez y `operationsFilter: regionFilter(…)` (solo lo visible, no la hoja
  entera); el lienzo anterior no se quita hasta que el nuevo está puesto (`swap`). Abrir con `openPdf` y cerrar con `doc.loadingTask.destroy()` (pdf.js 6).
- **Quién dibuja el PDF** (nº 268): `sharpworker.js` lee y dibuja en su hilo, sin esperar a que se suelte la pantalla; `hires.js` solo coloca el resultado y dibuja desde la página si el hilo falla. Al subir un plano, guardar su
  mapa con `storeMap(pdfFileId, hoja)`. Nada de `document` ni `window` en `pdfregion.js` (lo usan los dos).
- **Pellizco sin tirones** (nº 258): en los planos PDF la imagen de 16 Mpx no se pinta (`.stage.lite`): fondo de media resolución (`.sheet-base`) + cuadros de la imagen
  completa (`tiles.js`) + dibujo nítido del PDF, **solo con la pantalla sin tocar** (se corta al volver a tocar, nº 262): no volver a dibujar el PDF durante un gesto. Medir la fluidez con la gráfica activada y densidad 2,8 (las e2e usan densidad 1 y no ven estos fallos; argumentos en el nº 258).
- **Dispositivos menos potentes** (nº 260): `core/perf.js` mide los fotogramas y elige nivel (`perfLevel()` 0-2; se ve en ⚙ › Diagnóstico). El nivel solo cambia lo que
  pasa **mientras** algo se mueve, nunca la calidad del plano quieto. En los gestos del visor, `applySoon` (una vez por fotograma) y medir antes de escribir; todo
  trabajo pesado de fondo espera a `whenCalm()`. Lo que se añada encima del plano debe entrar en `.stage.zooming` o en `layOut` (capas congeladas al ampliar, en todos los dispositivos, nº 261-262). Sin `content-visibility` ni `decoding="async"` en las listas (medido: se desplazan peor).
- **Zoom del plano**: animarlo con `requestAnimationFrame` (`fitAnimated`), nunca con transición CSS del `transform` de `.stage`
  (nº 190). Al crear el visor, `fit()` antes de cualquier `await` (nº 166). Mínimo 85 % del ajuste y posición sujeta en `apply()` (`hold`, nº 263).
- **Desplegables**: los `<select>` usan el menú propio (`selectmenu.js`); `data-native` para el del sistema.
- **Textos del usuario** (nombres, estados, categorías) siempre con `esc()` al pintarlos.
- **Descargas**: nombres de archivo en ASCII (`safeName`/`fileSafe`).
- **Datos**: no cambiar las claves internas `obraplan*` (se perderían los datos del usuario, nº 60); un almacén o campo que se
  deja de usar se conserva y se ignora.
- **CSS**: los bloques nuevos van al final de `styles.css` (estilos del 3D en `css/model3d.css`) con su «nº N»; al quitar una
  función, quitar también sus reglas (revisar clases sin uso).

## Módulos clave
| Archivo | Función |
| --- | --- |
| `js/app.js` | Enrutador por hash `#/p/:id/<sección>/...`, menú, estado de sincronización |
| `js/media/media.js` | PDF → imagen base PNG (≤16 Mpx, límite iOS) + PDF original; fotos en calidad original o 2560 px (`photoQuality`) |
| `js/plans/hires.js` | Redibujado nítido de la zona visible desde el PDF al hacer zoom |
| `js/plans/sharpworker.js`, `pdfregion.js` | Hilo que lee y dibuja los PDF, y mapa de qué trazos hay en cada parte (guardado en `meta`, nº 268) |
| `js/plans/tiles.js`, `tileworker.js` | Imagen completa del plano en cuadros de 768 px para ampliar y mover sin dibujar el PDF (nº 262) |
| `js/plans/markup.js` | Anotaciones (svg, coords normalizadas 0-1), selección por pulsación larga, mediciones |
| `js/plans/stylesliders.js` | Deslizadores de grosor, letra y atenuación de las anotaciones, en planos y fotos (nº 297); qué se puede cambiar lo dice `styles()` de `markup.js` |
| `js/plans/compare.js` | Comparar versiones: superposición rojo/azul/gris y cortina, nítida con zoom |
| `js/plans/photopins.js` | Fotos colocadas en el plano (markups `type:'photo'`) y visor de fotos |
| `js/media/photoannotate.js` | Ver y ampliar fotos con sus anotaciones (markups con `sheetId = 'photo:<fileId>'`); `flattenAnnotatedPhoto` = foto con anotaciones en JPEG |
| `js/media/mediawindow.js` | Ventana de fotos y vídeos de toda la app (nº 301): `openMediaWindow(ctx, { ids, index, describe })`. Un sitio nuevo que enseñe fotos la usa, no un `modal()` propio. Teléfono 90 % pegada a la foto, PC ficha al 85 %, horizontal completa; solo crece al pasar de foto |
| `js/media/photoeditor.js` | Editor de una foto (nº 274): barra a la derecha y medida con descripción libre, sin unidades ni «¿Cuánto mide?» (markup `dim`, nº 276); su herramienta se guarda aparte de la de los planos; con la barra plegada solo se mueve y amplía la foto (nº 275) |
| `js/views/photos.js`, `js/project/projectphotos.js`, `js/media/photodownload.js` | Fotos de todo el proyecto por carpeta y plano (nº 279) y descarga de fotos (una o .zip) que usan todos los visores. Un sitio nuevo donde se guarden fotos se añade en `projectPhotos` |
| `js/media/photostage.js` | Etiqueta Antes/Después de las fotos de tareas y equipos (`photoStages`, nº 281) |
| `js/core/install.js` | Botón «Instalar app» (inicio y ⚙ › Acerca de, nº 281) |
| `js/media/camera.js` | Cámara integrada (getUserMedia): modos Foto/Vídeo, zoom, flash, cuadrícula (nº 111), casilla «Original» solo para fotos (nº 300; los vídeos, siempre a 720p y 30 fps por decisión del usuario); alternativa si está bloqueada |
| `js/project/forms.js`, `views/forms.js`, `views/formDetail.js`, `views/templateEditor.js` | Partes e inspecciones |
| `js/project/rfis.js`, `rfireport.js`, `js/views/rfis.js`, `rficard.js` | RFI (nº 286 y 288: crear y asignar, con documento, o subir el ya aprobado): datos y permisos, PDF y Excel, pantalla `#/p/:id/rfis` y ficha (también desde su pin). Responde quien edita; solo su autor o un administrador lo cambia, cierra o elimina |
| `js/project/specs.js`, `spectext.js`, `specsearch.js`, `specwords.js`, `js/views/specs.js`, `specchat.js`, `specreader.js` | Especificaciones del proyecto (nº 289): documentos, su texto por párrafos (solo en el dispositivo, `spectext:v1:` en `meta`), chat que busca y cita **sin redactar ni inventar**, y lector que abre la cita marcada. Vocabulario y medidas en `specwords.js`. **Cualquier cambio del buscador se mide con el examen** (`tests/fixtures/specexam.mjs`, `node --test tests/e2e/specsearch.test.mjs`), y una pregunta suya que falle se añade ahí con texto inventado (nº 290) |
| `js/media/signature.js` | Firma con el dedo |
| `js/plans/exportplan.js` | Descarga de planos en PDF con anotaciones/mediciones/tareas en vectorial (pdf-lib 1.17.1, cdnjs) |
| `js/plans/folders.js` | Carpetas y subcarpetas de planos (rutas `A/B/C` en `sheet.folder`; vacías en el almacén `folders`) |
| `js/project/reminders-core.js` | Reglas y horario de avisos de tareas; script clásico (`self.ObraReminders`) usado por la app y por `sw.js` (`importScripts`) |
| `js/project/reminders.js` | Avisos en la app: permiso, ajustes, comprobación cada minuto, sincronización periódica |
| `js/plans/loupe.js` | Lupa al dibujar con el dedo (imagen + lienzo nítido del PDF + anotaciones en vivo con `<use>`) |
| `js/views/auth.js`, `js/views/account.js` | Acceso (login/registro/recuperar, invitación) y «Mi cuenta» (`#/account`) |
| `js/views/viewer.js` | Visor de planos: gestos/pellizco, pines, modos view/add/place/draw/photo (plantilla en `viewertpl.js`, selector en `sheetpicker.js`, búsqueda en `findtext.js`, teclado en `viewerkeys.js`; desde la v153 también `plans/viewport.js` zoom y coordenadas, `viewerhistory.js` deshacer/rehacer, `viewerfocus.js` barra plegable y «solo el plano», `viewercompare.js` comparar, `autolinks.js` `mountAutoLinks`) |
| `js/project/invites.js`, `server/mail.js` | Invitar a un proyecto (correo + rol, nº 251), invitaciones recibidas en el inicio; envío SMTP y textos de los correos |
| `server/twofactor.js`, `passwords.js`, `hardening.js` | Dos pasos (TOTP y secreto cifrado), contraseñas fáciles, permisos y avisos al arrancar (nº 267) |
| `js/core/icons.js` | Iconos SVG de línea por nombre (`icon('pin')`) para menú, barras y visor |
| `js/plans/linkpins.js` | Enlaces a otros planos (`type:'link'`) y archivos adjuntos (`type:'attach'`) en el plano |
| `js/media/video.js` | Reducir videos a 720p / 30 fps (canvas + MediaRecorder) |
| `js/backup/backupui.js`, `js/backup/backupstate.js` | ⚙ › Copia de seguridad con solo dos opciones, en este dispositivo y en el servidor («En proceso», `serverOpen`; nº 247), y programación de las copias automáticas (nº 210); `backupstate.js`: su estado guardado |
| `js/backup/cloudbackup.js` | Copia en la nube en el servidor de PlanMark (nº 209): conectar (misma sesión en modo equipo, o dirección + cuenta en modo local, CORS), solo archivos nuevos (`/backups/check`) y solo los cambios de datos (nº 210), lista, restaurar y borrar; su tarjeta y la programación en `backupui.js` |
| `js/backup/devicebackup.js`, `js/backup/delta.js` | Copia en el dispositivo acumulativa (nº 210): carpeta espejo `PlanMark-copia` o serie en Descargas (completa + .zip de cambios); restaurar varios .zip o una carpeta. `delta.js`: huellas por fila y destino y copias de solo cambios (`diffSnapshot`, `applyDelta`) |
| `js/views/appsettings.js`, `js/core/prefs.js` | Configuración de la app (`#/config/<sección>`, menú ⚙) y preferencias del usuario (sincronizar, restablecer) |
| `js/views/trash.js`, `js/project/trashitems.js`, `js/project/trashpreview.js` | Papelera del proyecto (`#/p/:id/trash`): planos, tareas, fotos, adjuntos, enlaces y modelos; vista previa, restaurar, eliminar definitivamente, vaciar, caducidad 30 días |
| `js/core/errorlog.js` | Registro de errores (script clásico, antes que la app): `self.ObraErrors` (`log/list/clear/report/onError`), localStorage `obraplan.errorLog` (60), pantalla de rescate |
| `js/core/errors.js`, `js/views/diagnostics.js` | `logError('Contexto')` para `.catch`; ⚙ › Diagnóstico (estado, errores, «Copiar informe») y `lastBackupAt()` |
| `js/project/progresschart.js` | Gráfico «Avance de la obra» del Panel (curva, pendientes, ritmo, categorías; tabla) |
| `js/plans/plantext.js` | Índice del texto de los PDF (posición de cada palabra) y búsqueda en los planos (nº 70) |
| `js/plans/planscale.js` | Qué escala usa cada plano: la suya → la general del proyecto → ninguna (nº 233 y 236) |
| `js/views/scaledialogs.js` | Escala general del proyecto (`project.planScale`, tarjeta de Ajustes) y propia de cada plano (nº 233). Para medir usar siempre `calibrationOf(sheet, project, paperMm)` de `planscale.js`, nunca `sheet.calibration` directamente |
| `js/plans/runs.js`, `js/plans/viewerruns.js`, `js/views/metrados.js` | Metrados (beta, nº 201 y 234): partidas, recorridos y avance pintado (datos y capa en `runs.js`; modos `run`/`runpaint`/`rununpaint`/`runedit` —distancia, nº 277— y barra en `viewerruns.js`) y pantalla `#/p/:id/metrados` con Excel |
| `js/plans/autolinks.js` | Citas a otros planos dentro del dibujo («VER A-501») → zonas que abren ese plano (nº 132) |
| `js/plans/equipment.js`, `js/plans/equipitems.js`, `js/views/equipment.js` | Equipos y, aparte, Tableros (`#/p/:id/boards`, nº 200), agregados a mano en el plano («+ Agregar») con categorías: configuración y guardado (`plans/equipment.js`), datos de la lista (`equipitems.js`) y pantalla (`views/equipment.js`); ventanas en `views/equipdialogs.js`, ficha en `views/equipcard.js`, Excel y fotos en `views/equipexport.js`, etiquetas del visor en `plans/equiplayer.js` (nº 141, 181, 205) |
| `js/plans/ocr.js` | OCR del texto dibujado como líneas (Tesseract en `vendor/tesseract`): franjas, trozos en 2 orientaciones y varios lectores en paralelo (nº 142-143) |
| `js/core/zip.js`, `js/core/xlsx.js` | Zip «store» común (copias, fotos de equipos y Excel; `blobZip` para archivos grandes) y libros de Excel .xlsx sin librerías: `buildXlsx(hojas)` (nº 164) |
| `js/plans/sheetnav.js`, `sheetpreview.js`, `previewworker.js`, `sheetpins.js`, `sheetname.js` | Plano siguiente/anterior del proyecto: carrusel al deslizar, ← → (`createSheetSwipe`), vista ligera de los vecinos y paso al visor nuevo sin que se note (`mountArrival`), pines comunes (nº 243) y el nombre del plano, que está fuera de `.viewer` y no se rehace (nº 244) |
| `js/media/photostamp.js` | Fecha y hora impresas abajo a la izquierda en las fotos de la cámara (nº 136) |
| `js/core/tutorials.js`, `js/core/tutcues.js`, `tutoriales/` | Tutoriales en vídeo (nº 248): catálogo y reproductor (`openTutorial`). Se graban con `npm run tutoriales` (`scripts/tutoriales.mjs`, necesita ffmpeg); volver a grabar el que quede viejo al cambiar una pantalla. 19 por grupos (nº 283 y 287: pidió al menos 12, realistas y con la mano de icono blanca que él mandó haciendo los gestos: no cambiarla ni deformarla, la postura sale de `handPose` (nº 284); la mano y la cámara lenta, en `scripts/tutmano.mjs`) |
| `js/models3d/model3d.js`, `js/models3d/modelload.js`, `js/views/models.js` | Visor 3D (`model3d.js`), carga de formatos/comprimidos/IFC con three.js + web-ifc bajo demanda (`modelload.js`, nº 109) y sección «Modelos 3D» (nº 86) |
| `js/models3d/modelsearch.js` | Buscador del visor 3D con árbol por pisos, sistemas y tipos (nº 239) |
| `js/project/modeldemo.js`, `js/models3d/sampleplans.js` | Proyecto de ejemplo «Torre Mirador» (`createDemoProject`): modelo 3D, un plano PDF por piso dibujado con sus elementos y tareas (nº 242). Las pruebas usan otro más pequeño (`loadDemo`) |
| `js/models3d/mousenav.js`, `css/model3d.css` | Ratón al estilo Navisworks del visor 3D (nº 95-96) y los estilos del visor 3D (se cargan tras `styles.css`; nº 147) |
| `js/models3d/measure3d.js` | Mediciones 3D al estilo Navisworks (nº 87); la casa de prueba está en `tests/e2e/fixtures/samplehouse.mjs` (nº 91) |
| `js/views/homeside.js`, `homelists.js` | Inicio en PC (nº 282): menú lateral, cifras y «Para atender»; listas de tareas y fotos de todos los proyectos (`#/tareas/…`, `#/fotos`). Se oculta en el teléfono |
| `js/views/feedback.js` | Enviar comentarios (nº 110). El apartado «Novedades» se quitó a petición del usuario (nº 250): no volver a ponerlo |
| `js/models3d/samplehouse.js` | Vivienda 3D generada por código (IFC/GLB) para las pruebas de mediciones (medidas conocidas) |
| `js/models3d/ifcgen.js`, `js/models3d/samplebuilding.js` | Generador IFC4 común y edificio de oficinas «Torre Mirador», modelo de ejemplo de la app (nº 139) |
| `vendor/`, `scripts/vendor.mjs` | Librerías externas copiadas de `node_modules` (`npm run vendor`): pdf.js, pdf-lib, three.js, web-ifc, qrcode, tesseract.js |
| `android/play/`, `scripts/android-play.mjs` | App de Play Store (TWA que abre la web publicada, nº 269) |
| `android/`, `scripts/android.mjs` | App Android de demostración: WebView con la web dentro (assets), cámara, archivos y descargas (`npm run android`, nº 118) |
| `js/backup/backuppdf.js`, `js/core/qr.js` | Leer las copias en PDF de antes de la v305 (`unwrapBackups`; ya no se crean, nº 299) · QR de los dos pasos |
| `js/project/photoreport.js`, `reportpdf.js`, `reportdocx.js` | Informe fotográfico (Tareas › Informe, nº 212): ventana y preparación (fotos anotadas reducidas, recortes del plano), PDF con pdf-lib y Word .docx sin librerías |
| `js/media/voicenote.js` | Notas de voz en los comentarios de las tareas (`audioId`, `dur`; grabar y reproducir, nº 212) |
| `js/core/selectmenu.js` | Desplegables con el diseño de la app en lugar del selector del sistema (`startSelectMenus`, nº 198) |
| `css/glass.css` | Escala tipográfica y vidrio en capas de toda la app (nº 273); se carga la última |
| `js/core/perf.js` | Potencia del dispositivo (nº 260): `perfLevel`, `whenCalm`, `moving` |
| `js/core/theme.js` | Aspecto (nº 227): `currentTheme`, `setTheme` (⚙ › Apariencia: Claro u Oscuro; sin elegir, el dispositivo), `COLORS`, `currentColors`/`setColors` (por tema: cinco en claro y cuatro en oscuro, nº 292, 295, 296, 302 y 303), limpieza de los temas antiguos y color del manifiesto; `index.html` repite la regla antes de pintar |

## Historial

El registro numerado de todo lo hecho (nº 1-303, con detalles, causas y pruebas) está en **`docs/historial.md`**. Los «nº N»
de este archivo y del código remiten a él. Al terminar una funcionalidad, añadir ahí su entrada con el número siguiente
(próximo: **nº 304**) y, si cambia la forma de trabajar, actualizar también este archivo.

## Estado actual (para retomar)
- Última versión publicada: **v309** (`CACHE` en `sw.js`; Ónix también en claro, nº 303; Ónix, color nuevo del tema oscuro, nº 302; ventana de fotos y vídeos nueva, nº 301; peso de fotos y vídeos en los visores y casilla «Original» en la cámara, nº 300; sin envíos fuera de la app, nº 299; aviso de RFI, nº 298; deslizadores de grosor, letra y atenuación, nº 297; Ciruela y Aurora también en claro, nº 296; colores Ciruela y Aurora para el tema oscuro, nº 295; tutoriales con los colores nuevos, nº 294; barra de Planos sin «Nueva carpeta», nº 293; dos combinaciones de colores, Azul vivo y Azul marino, nº 292; auditoría general, nº 291; buscador de especificaciones más preciso, nº 290; especificaciones del proyecto con chat que cita, nº 289; RFI con documento o ya aprobado, nº 288; tutoriales de RFI, nº 287; RFI, nº 286; cinco combinaciones de colores más, nº 285; tutoriales nuevos con mano, nº 283; inicio en PC con menú lateral, nº 282; cambios de Antigravity revisados y aplicados, nº 281; icono de descarga en cada miniatura de Fotos, nº 280; fotos de todo el proyecto, nº 279; ficha de un recorrido más sencilla y avance del color de su línea, nº 278; cambiar la distancia de un recorrido de metrado, nº 277; descripción libre en la medida de una foto, nº 276; editor de fotos con barra a la derecha y medida escrita a mano, nº 274; escala tipográfica y vidrio en capas, nº 273; vuelta al aspecto de la v276, nº 272; menú del proyecto por grupos, nº 270; servidor listo para publicarse y app de Play Store, nº 269; máxima resolución mucho antes, nº 268; refuerzo de seguridad, nº 267; auditoría general, nº 266; equipos y metrados llegan con el plano al deslizar, nº 265; el plano ya no empieza en negro, nº 264; alejar solo un poco y plano centrado y fijo, nº 263; al ampliar, cuadros de la imagen y el PDF solo en reposo, nº 262; ampliar sin redibujar anotaciones y pines en dispositivos justos, nº 261; la app se adapta a la potencia del dispositivo, nº 260; abrir un plano al cerrarse un menú ya no se deshace, nº 259; pellizco sin tirones, nº 258; nitidez al ampliar ~20 veces más rápida, nº 257; planos que se abren al instante, nº 256; auditoría completa, nº 255; propietario del proyecto e invitados en el Equipo, nº 252; invitaciones por correo con rol y confirmación del correo, nº 251; tutoriales en vídeo, nº 248, y su botón en el inicio, nº 249; sin apartado de Novedades, nº 250; copia de seguridad con dos opciones, nº 247; textos largos que se salían, nº 246; sin destello al ampliar, nº 245; nombre y barras quietos al pasar de plano, nº 244; deslizar entre planos sin paradas, nº 243; la Torre Mirador como proyecto de ejemplo y su 3D solo ahí, nº 242; tareas dentro del modelo 3D quitadas, nº 241; buscador del modelo 3D, nº 239; restaurar copias en cualquier formato, nº 238; auditoría de seguridad, nº 237; escala solo manual, nº 236; icono de wincha para Metrados, nº 235; metrados de vuelta como beta, nº 234; escala general de los planos en Ajustes del proyecto, nº 233; encabezados y botones en azul liso, nº 232; respuesta inmediata al tocar y esquinas redondeadas, nº 231; dos combinaciones de colores del icono a prueba en ⚙ › Apariencia, nº 228; copia compartida en partes de menos de 50 MB, nº 224; copia en un solo archivo compartible (PDF), nº 223; estados de Equipos en desplegable, nº 221; visor 3D sin WebGL explicado, nº 220), rama `claude/fieldwire-like-app-xgfr2a` subida y vista previa
  actualizada. El usuario usa GitHub Pages en Android (modo local, sin servidor; todos sus datos en IndexedDB del teléfono).
- **RFI (nº 286 y 288)**: ya los está probando en su teléfono; desde la v305 el PDF solo se descarga.
- **Especificaciones (nº 289)**: pendiente de que las pruebe con su EDI real (si una pregunta no encuentra algo que sí está, pedirle la pregunta y el párrafo) y de cuánto tarda en su teléfono un documento escaneado. Redactar respuestas con IA: solo con servidor e internet, y si lo pide.
- **Inicio en PC (nº 282)**: el usuario eligió la propuesta 1 de cinco «para ver cómo queda»: pendiente de que lo confirme. En el teléfono no cambia nada.
- **Repositorio de Antigravity (nº 281)**: el usuario edita también una copia en `CrisFerVas/PLANMARK-Antigravity` (solo lectura aquí). Lo de sus v286-v295 (hasta `684c79a`) ya está revisado: la próxima vez, comparar desde ese commit.
- **Nada sale de la app (nº 299)**: el usuario quiere que la información se quede en las cuentas: **sin `navigator.share`, WhatsApp ni enlaces con copias** (lo comprueba `noshare.test.mjs`): no volver a proponerlo. Las descargas siguen hasta que haya
  servidor; propuesto limitarlas entonces por rol (pendiente de que lo decida).
- **Modelo 3D (nº 241)**: el usuario probó las tareas ancladas en el modelo (nº 239-240) y las quitó por poco útiles: **no volver a proponerlas**.
  El edificio de ejemplo y sus planos solo van en el proyecto de ejemplo (nº 242), nunca se ofrecen en otros proyectos. Queda el buscador con pisos y sistemas (nº 239). En sus datos pueden quedar `task.modelId`/`modelPin` y `sheet.fromModel`: se ignoran.
- **Restaurar en otro teléfono (nº 238)**: al usuario no le leyó la copia; arreglado lo encontrado, pendiente de que confirme (si falla, pedirle el
  nombre del archivo y el mensaje). Los selectores de copias van sin `accept`.
- **Escala (nº 236)**: solo la pone el usuario; leerla del plano se hizo (nº 222) y pidió quitarlo: no volver a proponerlo.
- **Seguridad (nº 267)**: pendiente de que el usuario active en GitHub los avisos privados, Dependabot alerts y Secret Protection (pasos en `docs/seguridad/README.md`) y los dos pasos de su cuenta, y de que
  decida sobre las copias cifradas y el PIN de la app.
- **Publicar el servidor (nº 269)**: todo preparado; falta que el usuario contrate servidor, dominio y correo (`docs/publicar.md`) y decida el nombre (existe «Vynoriq PlanMark»). Después: probar el certificado, el correo y la
  app de Play Store en su teléfono, y `serverOpen()`.
- **Prueba con amigos (28/12/2026)**: por ahora el usuario **solo** quiere alquilar el servidor para probar con unos amigos: DigitalOcean + dirección gratuita de DuckDNS, sin correo, dominio ni Play Store
  (`docs/publicar.md` › «Solo para probar con unos amigos»). No insistir con el nombre ni la tienda hasta que lo pida.
- **Rediseño con foto y vidrio (nº 271-272)**: lo probó y no le gustó: no volver a proponer la foto de portada ni el inicio y el Panel reordenados. La escala tipográfica y el vidrio
  en capas sí le gustaron y están en toda la app (nº 273): pendiente de que confirme si va fluido en el Motorola y el Samsung. En sus datos pueden quedar `project.coverId` y «Portada.jpg»: se ignoran.
- **Menú del proyecto (nº 270)**: por grupos (`NAV_GROUPS` en `app.js`), con sus colores propios (`--side*`, nº 292). La sección de miembros se llama **Personas**, no «Equipo».
- **Auditorías (nº 255, 266 y 291)**: hechas y corregidas. Falta que el usuario haga las 8 comprobaciones del último informe en su teléfono.
- **Planes (nº 254)**: presentación editable en https://claude.ai/artifact/95veBwz8denomi6XBHVg75 (privada, sin costos internos). Personal, Obra, Equipo y Empresa, en `docs/planes.md`. Nombres aprobados; precios por confirmar; nada aplicado en la app.
- **Metrados (beta, nº 234)**: el usuario los pidió de vuelta tras quitarlos en la v209 (nº 203). Pendiente de que los pruebe en obra; cuando
  los dé por buenos, quitar `.beta-tag`, la `note` del tutorial `metrar` y la línea de la pantalla.
- **Escala general (nº 233)**: pendiente de confirmar con sus planos reales que, midiendo entre dos columnas en uno, los demás miden bien.
- **Colores (nº 292, 295, 296, 302 y 303)**: cada tema tiene los suyos y recuerda el elegido. Claro: **Azul vivo** (`vivo`, por defecto, menú blanco), **Azul marino** (`profundo`), **Ciruela** (`ciruela-claro`), **Aurora** (`aurora-claro`, nº 296) y **Ónix** (`onix-claro`, nº 303: blanco y plata con encabezado negro opaco). Oscuro: **Azul noche** (`noche`, por defecto), **Ciruela** y **Aurora**
  (de dos capturas suyas) y **Ónix** (`onix`, nº 302: negro puro con bordes y botones plata; solo los dos Ónix llevan bordes marcados). Las siete de antes (nº 285) se quitaron: no volver a ofrecerlas. Un color nuevo de la interfaz va en variables, nunca fijo; sobre `--btn`, `--on-btn`.
- **Capacidad (nº 217)**: en local, un solo proceso aguanta 10 000 usuarios a la vez sin degradarse (sync p95 4 ms, CPU 50 % de un núcleo)
  y con 15 000 muestra los primeros síntomas (p95 151 ms, picos de CPU del 88 %). La prueba que vale es contra un **servidor de pruebas**
  publicado con k6 desde 4 máquinas de GitHub (pasos en `pruebas/k6/LEEME.md`): proponerla cuando se publique el servidor. Si hiciera
  falta más de ~10 000 a la vez: varios procesos (o PostgreSQL).
- **Copias automáticas y acumulativas (nº 210)**: sin ventana diaria; la primera copia es completa y las siguientes solo llevan los cambios.
  En Android (sin elegir carpeta) son .zip en Descargas: completa + cambios numerados, y se restauran eligiéndolos juntos. Pendiente de
  confirmar en su teléfono: que Chrome deje descargar la copia sola sin pedir permiso (en Chromium sí) y que entienda los archivos de cambios.
- **Copia en la nube (nº 209)**: hecha y probada (servidor en otra dirección, teléfono y PC), pero el usuario no podrá usarla hasta
  **publicar el servidor** (con HTTPS, `TRUST_PROXY=1` y `CORS_ORIGINS=https://crisfervas.github.io` o su dominio). Hecho en el
  nº 211: tokens de sesión con hash (sin cerrar sesiones) y copia diaria de la base de datos (`server/snapshot.js`, `DATA_DIR/snapshots`,
  7 días). Los archivos de `DATA_DIR/files` y `DATA_DIR/backups` siguen necesitando la copia del disco del alojamiento.
- **Copia de seguridad (nº 247)**: solo dos opciones porque el usuario se perdía con tantas: **no añadir más** botones ni ajustes ahí. Google Drive,
  quitado (código en `7252551`). Al publicar el servidor: que `serverOpen()` devuelva `true` y quitar la etiqueta «En proceso».
- **Ventana de fotos (nº 301)**: tamaños y diseño elegidos por el usuario; pendiente de que confirme en su teléfono.
- **Medida en fotos (nº 276)**: pendiente de que confirme que el teclado sale solo al terminar la flecha.
- **Pendiente de confirmar en su teléfono** (en las pruebas solo se pudo simular): flash de la cámara, grabación y
  reducción de videos (formato que genera Chrome), «Elegir carpeta» de la copia en el dispositivo, bloqueo del zoom de
  página en menús, y que con la v44+ abrir una tarea ya no muestra el menú lateral (su vídeo era de la v43).
  Desde la v54: miniaturas/vista previa de la cámara, efectos 3D al tocar y transiciones (v62: fluidez al hacer scroll),
  y que la instalación funcione en el otro Android (v53, iconos PNG). De la v63 a la v78 (hechas a partir de sus capturas,
  probadas en Chromium simulado): profundidad de los temas oscuros, filtro por color, selector de planos de cristal, visor
  en horizontal, avisos sin repetir, dibujo solo dentro de la hoja, búsqueda de texto en PDF reales (sus planos A0 pueden
  tener miles de textos: confirmar que la 1.ª búsqueda no tarda demasiado), línea múltiple, resaltar zona, copiar, Panel
  nuevo y transparencia de los menús.
- **Pendiente de confirmar en su teléfono (v131–v144)**: verificación en dos pasos y «Por verificar»; citas a otros planos con
  sus PDF reales (sus nombres deben empezar por el código); fecha y hora en las fotos (tamaño y legibilidad en fotos reales de
  12 Mpx); cámara con «Listo» abajo y cambiar de cámara arriba; y cuánto tarda la «Torre Mirador» en crearse y abrirse en su
  Samsung (en el contenedor ~0,2 s y ~1,3 s).
- **Pendiente de confirmar en su teléfono (v146–v170)**: el **tiempo real del OCR** en su Samsung con un A1/A0 (en el contenedor
  ~25 s con 3 lectores; en el teléfono, minutos) y si se calienta o se queda sin memoria; que el OCR automático al subir acierte
  qué planos lo necesitan (`needsOcr`) y que la cola continúe al volver a abrir la app; deslizar entre planos (con A0 grandes el
  vecino puede tardar en verse nítido); tocar para enfocar en la cámara (si Chrome acepta `pointsOfInterest`); abrir el .xlsx
  de Equipos en Excel/Google Sheets del teléfono.
- **Pendiente de confirmar en su teléfono (3D, v86–v98)**: qué calidad elige «Automática» en su Samsung y si «Alto» va
  fluido; si conserva Snowdon Towers (ya no se ofrece desde la v116), cuánto tarda en abrirlo (30 MB, 2,4 M triángulos) y si
  el teléfono aguanta la memoria (~0,5 GB abierto, ~1 GB de pico); la retícula con lupa al mantener pulsado para medir y si el panel de
  medición tapa demasiado; el informe de errores que envió (v95, «reading 'subarray'») quedó resuelto en la v96.
  Datos de su teléfono (⚙ › Diagnóstico, 29/11/2026): Android 10, Chrome 158, pantalla 384×832 a 2,81×, app instalada,
  protección contra borrado activa, 2 proyectos.
- **Navisworks**: el usuario tiene **Navisworks Freedom** (no exporta; el .nwc tampoco lo abre). Opciones explicadas: pedir
  FBX/IFC a quien genera el modelo (recomendada) o conversión .nwc → GLB con **Autodesk Platform Services** (Model
  Derivative → SVF → `svf-utils`) + un servidor propio para las claves; no ha pedido montarla todavía.
- **Repositorio privado** (pregunta del usuario, 29/11/2026; no lo ha cambiado): con el plan gratuito GitHub Pages deja de
  funcionar en repos privados (con GitHub Pro sí, y la web sigue pública); si la app cambia de dirección (Cloudflare Pages,
  Netlify…) los datos de IndexedDB no pasan solos: copia .zip → instalar en la nueva dirección → restaurar. Claude no puede
  cambiar la visibilidad (lo hace él en Settings › Danger Zone).
- **Icono de la pantalla de inicio**: el teléfono del usuario aún mostraba «ObraPlan» con el icono viejo (la app instalada
  guarda nombre e icono del manifiesto al instalarse). La app no puede forzarlo: Chrome lo renueva al abrir la app (como
  mucho una vez al día, con aviso «Actualizar app») o al reinstalar. Se le explicó: copia en el dispositivo → desinstalar
  (sin borrar datos de Chrome) → instalar de nuevo desde Chrome → restaurar el .zip si faltara algo.
- Desde este contenedor **no se puede abrir `crisfervas.github.io`** (el proxy lo rechaza): para saber si GitHub Pages ya
  publicó, mirar las ejecuciones «pages build and deployment» con `gh api repos/CrisFerVas/juegos/actions/runs`.
- Al usuario se le dio (nº 60) un texto de contexto para que Gemini diseñara nombre e icono; eligió PlanMark y el icono
  del plano azul con casco, pin y regla.
- `docs/prompt-obraplan.txt`: prompt autocontenido con la especificación de la app para probar otras IA (actualizarlo si
  se añaden funciones importantes).
- Pruebas manuales puntuales: `serveApp/newPhone` de `tests/e2e/helpers.mjs`; servidor de equipo con `PORT=8124 DATA_DIR=<tmp> node server/index.js`; proyecto grande de prueba con
  `scripts/proyecto-prueba/` (nº 114).

## Respaldos (puntos a los que volver)
- **v206 = commit `fc02085e2fdea4ba8cd83d1cf3973eec966c4143`** (05/12/2026; **sustituye al respaldo anterior** —v185
  `207ce57`— por petición del usuario: «crea una copia de seguridad de esta versión»). Es la versión estable de referencia: si un
  experimento sale mal y el usuario pide volver, restaurar el código de ese commit (`git checkout fc02085 -- .` y quitar los
  archivos añadidos después, luego `npm run release` y publicar como versión nueva; **no** reescribir el historial de
  la rama). Se le envió también un zip del código (`PlanMark-v206-codigo.zip`, `git archive`; en el contenedor en `respaldos/`,
  carpeta ignorada por git; el zip de la v185 sigue ahí porque borrarlo no se permitió). Las etiquetas de git no se pueden subir
  desde aquí (el proxy solo deja subir a la rama). Cuando pida «reemplazar la copia de seguridad»: nuevo zip del último commit y
  actualizar este apartado.
- Los datos del usuario (proyectos, planos…) no están en el repo: viven en su teléfono; para eso está ⚙ › Copia de seguridad.

## Pendiente / ideas
- **Motorola G17 (nº 260-262)**: el usuario lo usa ahora y lo notaba menos fluido que su Samsung; con la v265 y la v266 aún notaba lag al ampliar, y Fieldwire le va bien (con algo menos de resolución); pendiente de que confirme la v268 (pedirle la línea «Rendimiento» de Diagnóstico).
- **Plano que empezaba en negro (nº 264)**: en su Samsung con la v269; pendiente de que confirme la v270.
- **Abrir planos (nº 256)**: el usuario los notaba menos fluidos que en Fieldwire; pendiente de que confirme la mejora en su teléfono.
- **Máxima resolución (nº 268)**: pendiente de que confirme en su teléfono con la v274 que aparece enseguida y que ya no hay partes del dibujo que no encajan; si no, pedirle la línea «Nitidez del último plano» de Diagnóstico.
- **Nitidez y pellizco (nº 257-258)**: con la v261 aún notaba «lag breves» al ampliar; pendiente de que confirme la v264 en su teléfono. El plano que envió (`…PL-7001-02`, A1, 364 000 instrucciones) **no va al repo**.
- **Deslizar entre planos (nº 243)**: el usuario dice que mejoró (v249); pendiente de confirmar que ya no parpadean el nombre (nº 244) ni el plano al empezar a ampliar (nº 245). No volver a montar el visor durante la animación. Toda capa nueva del plano va también en `neighborOverlay` (nº 265), o aparece tarde.
- ⚠️ **Antes de publicar el servidor** (auditoría nº 237): verificar el email ya está (nº 251), pero **solo se exige con `SMTP_URL`**: contratar un
  servicio de correo y probarlo de verdad. El límite de espacio por proyecto ya está (nº 267; falta que dependa del plan). Antes de publicar la app: política de privacidad (Ley 29733) y licencia.
- **Compartir proyecto en modo cooperativo** (recordatorio pedido por el usuario el 30/11/2026): hecho en el nº 251. Con servidor, el menú del proyecto
  invita al mismo proyecto; en local no se comparte nada (nº 299).
- **Play Store (demo), lo que queda** (lista dada al usuario el 30/11/2026; el punto 3, la app, está hecho en el nº 110): elegir un
  **dominio propio** antes de publicar (assetlinks.json en la raíz; cambiar de dirección después pierde los datos de IndexedDB),
  cuenta de Play Console (25 USD; cuentas personales nuevas: prueba cerrada con 12 personas durante 14 días), política de
  privacidad, formulario de seguridad de datos, ficha (imagen 1024×500, capturas de teléfono y tablet), empaquetar con
  Bubblewrap/PWABuilder (TWA) y probar cámara, avisos, descargas y Atrás dentro de la TWA. Poner `FEEDBACK_EMAIL` si el usuario
  quiere recibir los comentarios en un correo fijo.
- **Paso 2 del recorte**: dentro del recuadro, detectar automáticamente los bordes del ducto (render del PDF de
  esa zona, relleno desde el trazo hasta las líneas, cerrar huecos, ignorar textos) y recortar a esa forma.
  El usuario compartió un plano real para probarlo (`1.- ANDÉN ESTACIÓN 02`, A0 girado 270°); **no está en el
  repo** (pedírselo de nuevo si hace falta).
- **Ideas nuevas dadas al usuario (01/12/2026)**, por hacer: (3) avance por zonas pintado en el plano con % por estado;
  (5) qué cambió entre versiones de un plano (texto añadido/quitado); (6) fotos antes/después en una tarea. Hechas: (1) equipos
  (nº 141, 144, 145) y, a petición suya, el OCR del texto dibujado (nº 142-144); (4) informe fotográfico en PDF o Word (nº 212).
- **OCR, posibles mejoras** si sigue pareciendo lento: reconocer solo la pasada girada en los trozos donde haya rótulos verticales,
  bajar la escala en hojas A0, o un OCR con WebGPU (no sirve en su Android 10). El modelo `tessdata_fast` se probó y lee peor (nº 143).
  Imágenes sueltas (planos subidos como foto) aún no se pueden reconocer: `hasText` exige PDF.
- **Lista de mejoras del sector dada al usuario (30/11/2026)**, lo que queda: **código QR por zona o equipo** (el usuario dijo
  «todavía no»); **parte diario más completo** (clima automático, personal por empresa y horas, equipos, incidencias, informe
  semanal en PDF); **exportar mediciones a Excel** (metrados de ducto, tubería y áreas; reutilizar `buildXlsx` de `js/core/xlsx.js`); resumen con IA. Hechas también las notas de voz (nº 212). Los protocolos desde Excel se hicieron (nº 213) y el usuario los quitó por poco prácticos (nº 214): no volver a proponerlos. Hechos: registro de equipos con OCR, ubicación en planos, exportación a Excel y lista por carpeta (nº 141-169), verificación en dos pasos (nº 131), citas a
  otros planos (nº 132), nombres del cajetín (nº 133) y fecha/hora en las fotos (nº 136).
- Presupuestos y horas por tarea; diagrama de Gantt.
- Avisos fiables con la app cerrada: Web Push desde el servidor (VAPID) cuando se publique; inicio de sesión con Google.
- Publicar el servidor (Render/Railway/Fly.io o VPS con disco persistente) cuando el usuario quiera modo equipo real.
- **Visor 3D, siguientes ideas**: caja de corte (varios planos), detección de
  interferencias entre capas (como Clash Detective), conversión de .nwc con Autodesk Platform Services, ver un modelo 3D y
  un plano lado a lado.

## Preferencias del usuario
- Responder en español, de forma directa. Usa la app sobre todo en el **móvil** (Android, Chrome; Samsung) y también en PC.
- Quiere una interfaz **sobria** pero con carácter, que no parezca «hecha por IA»: los colores del nº 292, 295 y 296. El vidrio en capas del nº 273 sí lo aprobó; la foto de portada (nº 271), no. Quiere ver una propuesta con imágenes y dar el visto bueno **antes** de cambios grandes de diseño.
- Le importa mucho la **calidad de los planos** al hacer zoom (planos de climatización A0/A1).
- Su plano de prueba es `E-01 VENTILACIÓN VESTÍBULO` (PDF 1414×1000 mm); **no está en el repo**.
- Está en **Perú** (UTC−5): si pide algo «a tal hora», es hora de Perú (`America/Lima`).
- Para errores, copia el **informe de ⚙ › Diagnóstico** («Copiar informe»): reproducir el fallo, arreglar en origen y
  añadir una prueba que falle sin el arreglo.
- Cuando dice «actualiza tu memoria» se refiere a este archivo (CLAUDE.md).
- Tras cada cambio: commit + push a la rama y actualizar la vista previa publicada.
- **Todo cambio debe valer en Android (táctil, vertical y horizontal) y en PC (ratón y teclado)**, adaptado a cada uno
  (p. ej. atajos de teclado y efectos al pasar el ratón en PC; gestos y tamaños táctiles en el móvil). Comprobar ambos.
- Suele pedir cambios con una **captura de su teléfono** marcada en rojo; responder con lo que se cambió y la versión.
- Quiere que lo pesado **pase solo y en segundo plano** (p. ej. el OCR al subir planos, nº 144) y que se le explique con
  franqueza lo que la plataforma no permite (una web no trabaja con la app cerrada; sin WebGPU en su teléfono).
- Prefiere interfaces **simples**: rechazó el panel de ajustes dentro de la cámara, la vista previa del sello y la tira de
  miniaturas (nº 136-137). Ante la duda, menos botones y menús, y que las cosas pasen solas.

## Lecciones y trampas conocidas
- **Clics fantasma en táctil**: tras un toque que abre un diálogo, el clic siguiente puede cerrarlo
  (los diálogos ignoran el fondo 400 ms). Tras un trazo, el primer clic puede perderse: los botones
  críticos responden también a `pointerup` con antiduplicado (inicializar a `-Infinity`, no a 0).
- Capas del plano (z-index): imagen base < `.hires` < comparación < `.markups` < `.pins`. Encima del lienzo: barras
  `.tool-rail`/`.markup-layer`/`.version-chip` (z 4) y menús de la barra superior (z 10).
- Librerías externas: todas en `vendor/` (nº 110); al cambiar una versión, `npm install` + `npm run vendor`. El SW solo guarda
  el propio origen. El wasm de web-ifc y el idioma del OCR (`.wasm`) también van ahí.
- En la vista previa de Claude: no se pueden publicar archivos `.gz` ni tipos genéricos (por eso el idioma del OCR va como `.wasm`, nº 150);
  sin cámara, sin descargas, sin `window.open`/imprimir y **sin conexión a otras webs** (p. ej.
  `raw.githubusercontent.com`: «Failed to fetch»). Los informes cuya dirección es `*.claudeusercontent.com` vienen de ahí.
- Nombres de descarga solo en ASCII (`safeName` en `exportplan.js`): Chrome sin interfaz descarta el nombre
  si lleva tildes o «–» y guarda como «download». La fuente del PDF exportado es Helvetica estándar (WinAnsi):
  símbolos fuera de ese juego se sustituyen (→ por ->) o salen como «?».
- Cámara simulada de Chromium (`--use-fake-device-for-media-stream`): `getPhotoCapabilities` dice 1920×1080 pero
  `takePhoto` da 3840×2160; por eso la etiqueta de Mpx usa el mayor de ambos y luego el tamaño real.
- pdf-lib usa nombres propios en sus enumeraciones (`TextRenderingMode.Outline`, no `Stroke`).
- Toda capa nueva que tape la pantalla debe registrarse con `trackOverlay` (los `modal()` ya lo hacen). `history.back()` es asíncrono:
  una capa abierta antes de que llegue su `popstate` no debe cerrarse (nº 146, `pendingBack`), y si entretanto se cambia de pantalla el «atrás» deshace el cambio: lo repone `backing` (nº 259).
- Chromium sin interfaz (aun con `isMobile`) no aplica el zoom de página por pellizco: los problemas de
  zoom de página en Android no se pueden reproducir en las pruebas; hay que confirmarlos en el teléfono.
- Pruebas de pellizco en Playwright: usar CDP `Input.dispatchTouchEvent` con varios `touchPoints`
  (genera eventos pointer reales; los `PointerEvent` sintéticos fallan en `setPointerCapture`).
- **Pruebas e2e y la hora**: la copia automática diaria (21:00 de la hora del navegador; en el contenedor, UTC) descargaría un
  .zip en medio de las pruebas que se ejecutan después de esa hora (antes era una ventana que rompía 11 pruebas). `quietBackupPrompt(context)`
  de `helpers.mjs` (ya incluido en `newPhone`) la aplaza con `obraplan.driveBackup.snoozeUntil`; usarlo en contextos propios.
- `page.waitForFunction` de Playwright **no espera a las promesas** (las da por verdaderas): para esperar a IndexedDB usar
  `until(page, fn)` de `tests/e2e/helpers.mjs`.
- Tras un cambio de hash, el DOM nuevo no está al instante (en pruebas, `settle(page)`).
- **Abrir una ventana justo después de navegar**: `route()` vacía `#modal-root` al empezar, pero eso ocurre
  algo después del `hashchange`. Esperar al evento `obraplan:route` (lo emite `route()` tras
  cerrarlas) en vez de un tiempo fijo (nº 133).
- `#view` no se sustituye entre pantallas: para soltar escuchas globales (`keydown`…) de una pantalla, comprobar `isConnected`
  de un elemento propio de ese render (p. ej. el lienzo), no de `#view` (nº 160).
- En `pointerup`, la escucha del hijo (p. ej. `<video>`) corre antes que la del contenedor: un contador de dedos que se actualiza
  en el contenedor aún incluye el dedo que se levanta (usar `> 1`, nº 159).
- Desde este contenedor **no se pueden subir etiquetas de git** (el proxy corta el push): para marcar un punto de vuelta, anotar
  el hash del commit aquí (sección «Respaldos»).
- Vista previa publicada: si el Artifact rechaza publicar porque hay archivos cambiados fuera de esta sesión, leerlos con `read`
  + `path`, comparar su sha256 con versiones del repo y volver a publicar desde el archivo local.
- **Pruebas de carga** (nº 217): `npm run admin -- prueba-carga crear` escribe en la base de datos directamente, así que el servidor debe
  estar **parado** (`store.js` guarda en memoria el último `seq` al abrir; con el servidor en marcha, sus cambios nuevos tendrían un `seq`
  menor que los datos creados). k6 envía estadísticas de uso a Grafana salvo con `--no-usage-report`. En los informes, nada de
  `Math.max(...lista)` con cientos de miles de valores (desborda la pila).
- **Web Share en Chrome** solo comparte imágenes, audio, vídeo, texto y PDF, hasta 50 MB (nº 223-224). La app ya no lo usa (nº 299).
- `node --check` no detecta importaciones de nombres que no existen: por eso `scripts/check.mjs` las revisa aparte
  (análisis con expresiones regulares: `export const/function/class`, `export { }` y `export const { a, b } = obj`).
- **CI de GitHub** (verde desde el nº 215; antes fallaba desde la v216 sin que se viera): es más lenta y con otras fuentes que el
  contenedor. En pruebas: Enter con `page.press(<campo>, 'Enter')`, no `keyboard.press` (`modal()` enfoca su primer campo a los 30 ms;
  por lo mismo, en una ventana con varios campos esperar a que ese primero tenga el cursor antes del primer `fill`, o un texto acaba en otro campo, nº 267);
  medidas de diseño con margen (no igualdades al píxel); recargar tras usar el almacenamiento privado (`navigator.storage.getDirectory`)
  tumba su navegador. Tras subir, mirar el resultado: `gh api "repos/CrisFerVas/juegos/actions/runs?head_sha=<sha>"` (run «Pruebas»).
